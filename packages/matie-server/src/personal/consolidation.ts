import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { consolidationQuerySchema, type ConsolidatedTaste } from "@matestable/matie-contracts/taste-consolidation";
import type { MaintenanceStatus } from "@matestable/matie-contracts/maintenance";
import { consolidationFingerprint, consolidationIdentity, planConsolidation, generateConsolidation } from "../taste/consolidation.ts";
import type { PersonalDatabase, Statement } from "./database.ts";
import { PersonalTasteStore, type PersonalTasteSnapshot } from "./taste-store.ts";
import { PersonalSettingsStore } from "./settings.ts";
import { personalRuntimeModel } from "./model-selection.ts";
import { nextAttempt, pausedAttempt } from "./maintenance-recovery.ts";
import { personalModelFailure, type ModelConnection, type PersonalTextModel } from "./model.ts";
import { rankTasteRecall } from "../taste/recall.ts";
export { consolidationAvailable } from "./consolidation-data.ts";

type Options = { connection?: ModelConnection; model?: PersonalTextModel; now?: () => number };
type Row = { input_key: string; state: string; lease_token: string | null; lease_until: number; attempts: number; error_code: string | null; error_message: string | null; updated_at: string };
const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)";


export class PersonalConsolidation {
 constructor(private db: PersonalDatabase, private ownerId: string, private options: Options = {}) {}
 private time() { return this.options.now?.() ?? Date.now(); }
 private async input(current?: PersonalTasteSnapshot) {
  const [snapshot, { model }] = await Promise.all([
   current ?? new PersonalTasteStore(this.db, this.ownerId).read(), new PersonalSettingsStore(this.db, this.ownerId).read(),
  ]);
  if (!snapshot.consolidation) throw new ApiError(426, "TASTE_CONSOLIDATION_UNAVAILABLE", "Update this Site to enable private Taste organization.");
  const plan = planConsolidation(snapshot.memories, snapshot.consolidation.receipts);
  const key = createHash("sha256").update(JSON.stringify([plan.focus, plan.neighbors, model, snapshot.consolidation.dismissals.map(item => item.id)])).digest("hex");
  return { snapshot, model, plan, key };
 }
 private async row(): Promise<Row> {
  return (await this.db.all<Row>({ sql: "SELECT * FROM matie_personal_consolidation WHERE id='private-taste'" }))[0]
   ?? { input_key: "", state: "idle", lease_token: null, lease_until: 0, attempts: 0, error_code: null, error_message: null, updated_at: "" };
 }
 async status(current?: PersonalTasteSnapshot): Promise<MaintenanceStatus> {
  const { snapshot, plan, key } = await this.input(current), row = await this.row(), matching = row.input_key === key;
  const failed = matching && pausedAttempt(row, this.time());
  return { task: "private-taste", state: !snapshot.writable ? "read-only" : !plan.pending ? "current" : failed ? "needs-attention"
   : row.state === "running" && row.lease_until > this.time() ? "running" : "pending", processed: plan.reviewed, total: plan.total,
   updatedAt: row.updated_at || null, error: failed ? { code: row.error_code ?? "TASTE_CONSOLIDATION_INTERRUPTED", message: row.error_message ?? "The earlier comparison stopped. Retry when ready; your original judgments are kept." } : null };
 }
 async view(input: unknown = {}, current?: PersonalTasteSnapshot) {
  const args = consolidationQuerySchema.safeParse(input);
  if (!args.success) throw new ApiError(400, "TASTE_CONNECTION_QUERY_INVALID", "Choose a valid page of Taste connections.");
  const snapshot = current ?? await new PersonalTasteStore(this.db, this.ownerId).read();
  if (!snapshot.consolidation) throw new ApiError(426, "TASTE_CONSOLIDATION_UNAVAILABLE", "Update this Site to enable private Taste organization.");
  const plan = planConsolidation(snapshot.memories, snapshot.consolidation.receipts);
  const ranked = rankTasteRecall(snapshot.consolidation.connections.map(item => ({ ...item, version: 1, basis: "inference", updatedAt: item.createdAt })), args.data.query).matches;
  return { connections: ranked.slice(args.data.offset, args.data.offset + args.data.limit).map(({ record: { version: _version, basis: _basis, updatedAt: _updated, ...item } }) => item), reviewed: plan.reviewed, total: plan.total,
   totalConnections: ranked.length, nextOffset: args.data.offset + args.data.limit < ranked.length ? args.data.offset + args.data.limit : null };
 }
 async dismiss(id: string) {
  const { snapshot } = await this.input();
  if (!snapshot.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Make changes in your current Taste instance.");
  if (snapshot.consolidation!.dismissals.some(item => item.id === id)) return { dismissed: true };
  const connection = snapshot.consolidation!.connections.find(item => item.id === id);
  if (!connection) throw new ApiError(409, "TASTE_CONNECTION_CHANGED", "This interpretation has changed. Reload Taste before dismissing it.");
  const mutation = randomUUID(), at = new Date(this.time()).toISOString();
  const results = await this.db.batch([
   { sql: "UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?", values: [mutation, at, this.ownerId, snapshot.revision] },
   { sql: `INSERT INTO matie_personal_taste_dismissals(id,kind,evidence_json,dismissed_at) SELECT ?,?,?,? WHERE ${guard}`, values: [connection.id, connection.kind, JSON.stringify(connection.evidence.map(({ id, version }) => ({ id, version }))), at, mutation] },
  ]);
  if (!results[0].changes) throw new ApiError(409, "TASTE_CHANGED", "Taste changed before this interpretation was dismissed. Reload and try again.");
  return { dismissed: true };
 }
 async run({ retry = false, steps = 1, signal }: { retry?: boolean; steps?: number; signal?: AbortSignal } = {}) {
  if (!Number.isInteger(steps) || steps < 1 || steps > 4) throw new ApiError(400, "MATIE_MAINTENANCE_STEPS", "Run one to four bounded maintenance steps.");
  for (let step = 0; step < steps; step++) {
   if (signal?.aborted || !await this.step(step === 0 && retry, signal)) break;
  }
  return this.status();
 }
 private async step(retry: boolean, callerSignal?: AbortSignal) {
  const input = await this.input(), row = await this.row(), now = this.time();
  if (!input.snapshot.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Maintain Taste only in its current writable instance.");
  if (!input.plan.pending || row.state === "running" && row.lease_until > now
   || row.input_key === input.key && pausedAttempt(row, now) && !retry) return false;
  const token = randomUUID(), at = new Date(now).toISOString();
  const claimed = await this.db.batch([
   { sql: "INSERT OR IGNORE INTO matie_personal_consolidation(id) SELECT 'private-taste' WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE owner_id=? AND writable=1)", values: [this.ownerId] },
   { sql: `UPDATE matie_personal_consolidation SET input_key=?,state='running',lease_token=?,lease_until=?,attempts=?,error_code=NULL,error_message=NULL,updated_at=?
    WHERE id='private-taste' AND attempts=? AND input_key=? AND state=? AND updated_at=? AND NOT(state='running' AND lease_until>?) AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE owner_id=? AND writable=1)`,
    values: [input.key, token, now + 40_000, nextAttempt(row, row.input_key === input.key), at, row.attempts, row.input_key, row.state, row.updated_at, now, this.ownerId] },
  ]);
  if (!claimed[1].changes) return false;
  const signal = callerSignal ? AbortSignal.any([callerSignal, AbortSignal.timeout(25_000)]) : AbortSignal.timeout(25_000);
  try {
   let connections: ConsolidatedTaste[] = [];
   if (input.plan.supplied > 1) {
    const generate = this.options.model ?? personalRuntimeModel(this.db, this.ownerId, input.model, this.options.connection ?? {});
    connections = (await generateConsolidation(input.plan, generate, signal)).map(proposal => ({ ...proposal, id: consolidationIdentity(proposal), createdAt: new Date(this.time()).toISOString() }));
   }
   if (signal.aborted) throw signal.reason;
   const current = await this.input();
   if (current.key !== input.key) { await this.release(token, "idle"); return true; }
   const mutation = randomUUID(), completedAt = new Date(this.time()).toISOString();
   const statements: Statement[] = [{ sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?
    AND EXISTS(SELECT 1 FROM matie_personal_consolidation WHERE id='private-taste' AND lease_token=? AND lease_until>? AND input_key=?)`, values: [mutation, completedAt, this.ownerId, current.snapshot.revision, token, this.time(), input.key] }];
   statements.push({ sql: `DELETE FROM matie_personal_taste_connections WHERE id NOT IN (SELECT value FROM json_each(?)) AND ${guard}`, values: [JSON.stringify(current.snapshot.consolidation!.connections.map(item => item.id)), mutation] });
   const dismissed = new Set(current.snapshot.consolidation!.dismissals.map(item => item.id));
   for (const connection of connections.filter(item => !dismissed.has(item.id))) statements.push({ sql: `INSERT INTO matie_personal_taste_connections(id,kind,text,evidence_json,created_at) SELECT ?,?,?,?,? WHERE ${guard}
    ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,text=excluded.text,evidence_json=excluded.evidence_json,created_at=excluded.created_at`, values: [connection.id, connection.kind, connection.text, JSON.stringify(connection.evidence), connection.createdAt, mutation] });
   for (const focus of input.plan.focus) {
    const memory = current.snapshot.memories.find(memory => memory.id === focus.id)!;
    statements.push({ sql: `INSERT INTO matie_personal_consolidation_receipts(memory_id,fingerprint,reviewed_at,considered,supplied) SELECT ?,?,?,?,? WHERE ${guard}
     ON CONFLICT(memory_id) DO UPDATE SET fingerprint=excluded.fingerprint,reviewed_at=excluded.reviewed_at,considered=excluded.considered,supplied=excluded.supplied`, values: [memory.id, consolidationFingerprint(memory), completedAt, input.plan.considered, input.plan.supplied, mutation] });
   }
   statements.push({ sql: `UPDATE matie_personal_consolidation SET state='idle',lease_token=NULL,lease_until=0,error_code=NULL,error_message=NULL,updated_at=? WHERE id='private-taste' AND lease_token=? AND ${guard}`, values: [completedAt, token, mutation] });
   if (!(await this.db.batch(statements))[0].changes) throw new ApiError(409, "TASTE_CHANGED", "Taste or its maintenance lease changed before saving. Newer evidence is kept.");
   return true;
  } catch (reason) {
   const error = personalModelFailure(reason, signal);
   await this.release(token, error.code === "TASTE_CHANGED" ? "idle" : "failed", error);
   return false;
  }
 }
 private release(token: string, state: string, error?: ApiError) {
  return this.db.batch([{ sql: "UPDATE matie_personal_consolidation SET state=?,lease_token=NULL,lease_until=0,error_code=?,error_message=?,updated_at=? WHERE id='private-taste' AND lease_token=?", values: [state, error?.code ?? null, error?.message ?? null, new Date(this.time()).toISOString(), token] }]);
 }
}
