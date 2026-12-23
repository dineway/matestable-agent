import { createHash, randomBytes, randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { runnerClaimSchema, runnerConnectionIdSchema, runnerContextSchema, runnerPairDecisionSchema, runnerPairPollSchema, runnerPairStartSchema, runnerPublishSchema, runnerPulseSchema, runnerTokenPattern, type RunnerJob, type RunnerStatus } from "@matestable/matie-contracts/model-runner";
import type { PersonalModel } from "./settings.ts";
import type { PersonalModelRequest, PersonalTextModel, PlanReplyFormat } from "./model.ts";
import { batchAndRead, type PersonalDatabase } from "./database.ts";
import { modelFiles } from "./chat-files.js";
import type { GameMediaStorage } from "./game-media-storage.js";
import { personalTasteOwner } from "./taste-store.ts";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const onlineMs = 20_000, leaseMs = 15_000, jobMs = 100_000;
const ownerGuard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=?)";
const selectedRunner = `FROM matie_model_runners r JOIN matie_personal_instance i ON i.id='personal' AND i.owner_id=r.owner_id
 JOIN matie_personal_settings s ON s.id='personal'
 WHERE r.revoked_at IS NULL AND json_extract(s.model_json,'$.mode')='codex' AND json_extract(s.model_json,'$.runnerId')=r.id`;
const jobConnection = `SELECT 1 ${selectedRunner} AND r.id=matie_model_jobs.runner_id AND i.owner_id=matie_model_jobs.owner_id
 AND r.session_id=matie_model_jobs.session_id AND r.profile_id=matie_model_jobs.profile_id AND (matie_model_jobs.scope='game' OR i.writable=1)
 AND json_extract(s.model_json,'$.model')=matie_model_jobs.model`;
const currentJob = `EXISTS(${jobConnection} AND (r.available=1 OR matie_model_jobs.state IN ('completed','failed')))`;
type Runner = { id: string; token_hash: string; owner_id: string; label: string; session_id: string | null; profile_id: string | null; profile_label: string | null;
 models_json: string; available: number; last_seen: number; created_at: string; completed_at: string | null; revoked_at: string | null };
type Job = { id: string; owner_id: string; runner_id: string; session_id: string; scope: string; model: string; request_json: string | null; reply: string; sequence: number; result_hash: string | null;
 lease_token: string | null; lease_until: number; state: string; error_code: string | null; error_message: string | null; deadline: number };
type JobProgress = Pick<Job, "state" | "deadline" | "lease_until" | "error_code" | "error_message" | "reply"> &
 Pick<Runner, "last_seen" | "available"> & { current: number };
function parsed<T>(schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } }, value: unknown): T {
 const result = schema.safeParse(value);
 if (!result.success) throw new ApiError(400, "MATIE_RUNNER_INPUT_INVALID", "Review this local model connection request.");
 return result.data;
}
// A local hint only shortens the wait. Every reader checks the database again,
// including when a write landed on another worker or while a read was in flight.
const listeners = new Map<string, Set<() => void>>();
function notify(key: string) {
 for (const wake of listeners.get(key) ?? []) wake();
}
function watch(key: string, signal: AbortSignal) {
 const group = listeners.get(key) ?? new Set<() => void>();
 let changed = false, resume: (() => void) | undefined;
 const wake = () => { changed = true; resume?.(); };
 const close = () => {
  signal.removeEventListener("abort", close);
  group.delete(wake);
  if (!group.size && listeners.get(key) === group) listeners.delete(key);
  wake();
 };
 group.add(wake);
 listeners.set(key, group);
 signal.addEventListener("abort", close, { once: true });
 return {
  close,
  async wait(ms: number) {
   signal.throwIfAborted();
   if (!changed) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>(resolve => {
     resume = resolve;
     timer = setTimeout(resolve, ms);
    });
    clearTimeout(timer);
    resume = undefined;
    signal.throwIfAborted();
   }
   changed = false;
  },
 };
}
export async function modelRunnerAvailable(db: PersonalDatabase) {
 const [row] = await db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('matie_model_pairs','matie_model_runners','matie_model_jobs')" });
 return row?.count === 3;
}

/** The runner sees only prepared jobs. Its credential never authorizes Taste APIs or settings. */
export class PersonalModelRunner {
 constructor(private db: PersonalDatabase, private ownerId: string | null, private options: { now?: () => number; pollMs?: number; storage?:GameMediaStorage } = {}) {}
 private now() { return this.options.now?.() ?? Date.now(); }
 private async ready() { if (!await modelRunnerAvailable(this.db)) throw new ApiError(503, "MATIE_RUNNER_UPDATE_REQUIRED", "Update this Site before connecting a local model runner. Your saved data is kept."); }
 // Probe an older installation for missing tables on failure, not on every chunk.
 private async databaseError(error: unknown): Promise<never> { await this.ready(); throw error; }
 private async owner() {
  if (!this.ownerId) throw new ApiError(401, "MATIE_RUNNER_OWNER_REQUIRED", "Sign in to your Matie to manage model connections.");
  await Promise.all([this.ready(), personalTasteOwner(this.db, this.ownerId)]);
  return this.ownerId;
 }
 private async authenticated(token: string, session?: string): Promise<Runner> {
  if (!runnerTokenPattern.test(token)) throw new ApiError(401, "MATIE_RUNNER_AUTH_REQUIRED", "Connect this local runner to its own Matie Site first.");
  const [runner] = await this.db.all<Runner>({ sql: "SELECT r.* FROM matie_model_runners r JOIN matie_personal_instance i ON i.owner_id=r.owner_id AND i.id='personal' WHERE r.token_hash=? AND r.revoked_at IS NULL", values: [digest(token)] })
   .catch(error => this.databaseError(error));
  if (!runner) throw new ApiError(401, "MATIE_RUNNER_AUTH_REQUIRED", "This local model connection is unavailable or revoked.");
  if (session && runner.session_id !== session) throw new ApiError(409, "MATIE_RUNNER_SESSION_CHANGED", "Another runner session owns this connection. Reconnect locally before accepting more work.");
  return runner;
 }
 async status(): Promise<RunnerStatus> {
  const owner = await this.owner(), now = this.now();
  const [rows, pairs] = await Promise.all([
   this.db.all<Runner>({ sql: "SELECT * FROM matie_model_runners WHERE owner_id=? ORDER BY created_at DESC LIMIT 30", values: [owner] }),
   this.db.all<{ code: string; label: string; expires_at: number }>({ sql: "SELECT code,label,expires_at FROM matie_model_pairs WHERE owner_id=? AND state='pending' AND expires_at>? ORDER BY expires_at", values: [owner, now] }),
  ]);
  return { connections: rows.map(row => ({ id: row.id, label: row.label, profileLabel: row.profile_label, createdAt: row.created_at, lastSeen: row.last_seen,
   online: !row.revoked_at && Boolean(row.session_id) && row.last_seen > now - onlineMs, available: !row.revoked_at && Boolean(row.available), revoked: Boolean(row.revoked_at), models: JSON.parse(row.models_json), completedAt: row.completed_at })),
   pairs: pairs.map(row => ({ code: row.code, label: row.label, expiresAt: row.expires_at })) };
 }
 async startPair(input: unknown) {
  await this.ready(); const args = parsed(runnerPairStartSchema, input), now = this.now();
  const [instance] = await this.db.all<{ owner_id: string }>({ sql: "SELECT owner_id FROM matie_personal_instance WHERE id='personal'" });
  if (!instance) throw new ApiError(409, "MATIE_RUNNER_SETUP_REQUIRED", "Create this personal Matie before connecting a model runner.");
  const token = `matie-run-${randomBytes(32).toString("base64url")}`, alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const letters = [...randomBytes(8)].map(value => alphabet[value % alphabet.length]).join(""), code = `${letters.slice(0,4)}-${letters.slice(4)}`, expiresAt = now + 300_000;
  const result = await this.db.batch([
   { sql: "DELETE FROM matie_model_pairs WHERE expires_at<=?", values: [now] },
   { sql: `INSERT INTO matie_model_pairs(token_hash,code,owner_id,label,expires_at) SELECT ?,?,?,?,? WHERE ${ownerGuard}
    AND (SELECT count(*) FROM matie_model_pairs WHERE owner_id=? AND state='pending' AND expires_at>?)<5`, values: [digest(token), code, instance.owner_id, args.label, expiresAt, instance.owner_id, instance.owner_id, now] },
  ]);
  if (!result[1].changes) throw new ApiError(429, "MATIE_RUNNER_PAIR_LIMIT", "Review pending connections in your Site before starting another one.");
  return { token, code, expiresAt };
 }
 async pollPair(input: unknown) {
  await this.ready(); const { token } = parsed(runnerPairPollSchema, input), hash = digest(token);
  const [runner] = await this.db.all<Runner>({ sql: "SELECT * FROM matie_model_runners WHERE token_hash=? AND revoked_at IS NULL", values: [hash] });
  if (runner) return { state: "approved" as const, connectionId: runner.id };
  const [pair] = await this.db.all<{ state: string; expires_at: number }>({ sql: "SELECT state,expires_at FROM matie_model_pairs WHERE token_hash=?", values: [hash] });
  if (!pair || pair.expires_at <= this.now() || pair.state !== "pending") throw new ApiError(410, "MATIE_RUNNER_PAIR_CLOSED", "This connection request expired, was declined or was revoked. Start a new one locally.");
  return { state: "pending" as const };
 }
 async decidePair(input: unknown) {
  const owner = await this.owner(), { code, approve } = parsed(runnerPairDecisionSchema, input), now = this.now(), id = randomUUID();
  if (!approve) {
   await this.db.batch([{ sql: "UPDATE matie_model_pairs SET state='denied' WHERE code=? AND owner_id=? AND state='pending'", values: [code, owner] }]); return this.status();
  }
  const result = await this.db.batch([
   { sql: `INSERT OR IGNORE INTO matie_model_runners(id,token_hash,owner_id,label,created_at)
    SELECT ?,token_hash,owner_id,label,? FROM matie_model_pairs WHERE code=? AND owner_id=? AND state='pending' AND expires_at>? AND ${ownerGuard}
    AND (SELECT count(*) FROM matie_model_runners WHERE owner_id=? AND revoked_at IS NULL)<5`, values: [id, new Date(now).toISOString(), code, owner, now, owner, owner] },
   { sql: "UPDATE matie_model_pairs SET state='approved' WHERE code=? AND owner_id=? AND EXISTS(SELECT 1 FROM matie_model_runners WHERE token_hash=matie_model_pairs.token_hash AND revoked_at IS NULL)", values: [code, owner] },
  ]);
  if (!result[0].changes && !result[1].changes) throw new ApiError(409, "MATIE_RUNNER_PAIR_UNAVAILABLE", "This connection request is unavailable or five runners are already connected. Refresh and review your connections.");
  return this.status();
 }
 async revoke(id: string) {
  const owner = await this.owner(), at = new Date(this.now()).toISOString();
  parsed(runnerConnectionIdSchema, id);
  await this.db.batch([
   { sql: "UPDATE matie_model_runners SET revoked_at=COALESCE(revoked_at,?),available=0 WHERE id=? AND owner_id=?", values: [at, id, owner] },
   { sql: "UPDATE matie_model_jobs SET state='cancelled',request_json=NULL,reply='',updated_at=? WHERE runner_id=? AND owner_id=? AND state IN ('queued','running')", values: [at, id, owner] },
  ]); return this.status();
 }
 async pulse(token: string, input: unknown) {
  const args = parsed(runnerPulseSchema, input), runner = await this.authenticated(token), now = this.now();
  if (runner.session_id && runner.session_id !== args.session && runner.last_seen > now - onlineMs) throw new ApiError(409, "MATIE_RUNNER_ALREADY_ONLINE", "This connection already has a running local process. Stop it before starting another.");
  const result = await this.db.batch([
   { sql: `UPDATE matie_model_runners SET session_id=?,profile_id=?,profile_label=?,models_json=?,available=?,last_seen=? WHERE id=? AND revoked_at IS NULL
    AND (session_id IS NULL OR session_id=? OR last_seen<=?) AND ${ownerGuard}`,
    values: [args.session, args.profile, args.label, JSON.stringify(args.models), Number(args.available), now, runner.id, args.session, now - onlineMs, runner.owner_id] },
   { sql: "UPDATE matie_model_jobs SET state='cancelled',request_json=NULL,reply='' WHERE runner_id=? AND session_id!=? AND state IN ('queued','running') AND EXISTS(SELECT 1 FROM matie_model_runners WHERE id=? AND session_id=?)", values: [runner.id, args.session, runner.id, args.session] },
  ]);
  if (!result[0].changes) throw new ApiError(409, "MATIE_RUNNER_SESSION_CHANGED", "The model connection changed. Reconnect locally.");
  if (args.job && args.available) {
   const renewed = await this.db.batch([{ sql: `UPDATE matie_model_jobs SET lease_until=min(deadline,?) WHERE id=? AND runner_id=? AND session_id=? AND lease_token=? AND state='running' AND lease_until>? AND deadline>? AND ${currentJob}`,
    values: [now + leaseMs, args.job.id, runner.id, args.session, args.job.lease, now, now] }]);
   if (!renewed[0].changes) throw new ApiError(409, "MATIE_RUNNER_JOB_CLOSED", "This model task stopped or changed. Cancel its local inference.");
  }
  return { connected: true };
 }
 async claim(token: string, input: unknown, waitForWork?: AbortSignal): Promise<{ job: RunnerJob | null; replyFormat?: PlanReplyFormat }> {
  const args = parsed(runnerClaimSchema, input), runner = await this.authenticated(token, args.session);
  let now = this.now();
  if (!runner.available || runner.last_seen <= now - onlineMs) throw new ApiError(409, "MATIE_RUNNER_OFFLINE", "Report the current local model connection before accepting work.");
  const queue = waitForWork && watch(runner.id, waitForWork);
  const until = Date.now() + Math.min(4000, runner.last_seen + onlineMs - now);
  let job: Job | undefined;
  try {
   // If a claim response was lost, replay its lease before offering new work.
   const lookup = () => ({
    sql: `SELECT * FROM matie_model_jobs WHERE runner_id=? AND session_id=? AND deadline>?
     AND (state='queued' OR (state='running' AND lease_token=? AND lease_until>?)) AND ${currentJob}
     ORDER BY (state='running') DESC,created_at,id LIMIT 1`,
    values: [runner.id, args.session, now, args.claim, now],
   });
   [job] = (await batchAndRead<Job>(this.db, [{
    sql: "UPDATE matie_model_jobs SET state='failed',error_code='MATIE_RUNNER_INTERRUPTED',error_message='The local model task was interrupted. Retry when connected.',request_json=NULL,reply='' WHERE runner_id=? AND state IN ('queued','running') AND (deadline<=? OR (state='running' AND lease_until<=?))",
    values: [runner.id, now, now],
   }], lookup())).rows;
   while (!job) {
    const remaining = until - Date.now();
    if (!queue || remaining <= 0) return { job: null };
    await queue.wait(Math.min(650, remaining));
    now = this.now();
    [job] = await this.db.all<Job>(lookup());
   }
  } finally { queue?.close(); }
  waitForWork?.throwIfAborted();
  if (job.state === "queued") {
   now = this.now();
   const claimed = await this.db.batch([{ sql: `UPDATE matie_model_jobs SET state='running',lease_token=?,lease_until=min(deadline,?) WHERE id=? AND state='queued' AND deadline>?
    AND EXISTS(${jobConnection} AND r.available=1 AND r.last_seen>?)`,
    values: [args.claim, now + leaseMs, job.id, now, now - onlineMs] }]);
   if (!claimed[0].changes) return { job: null };
   job.lease_token = args.claim;
  }
  const { planReplyFormat, ...prepared } = JSON.parse(job.request_json!) as PersonalModelRequest;
  for (const message of prepared.messages) {
   if (message.attachments) message.attachments = await modelFiles(this.db,this.options.storage,message.attachments.map(file=>file.id));
  }
  // Older runners strictly validate the job and ignore optional claim metadata.
  return { job: { id: job.id, lease: job.lease_token!, model: job.model, deadline: job.deadline, request: runnerContextSchema.parse(prepared) },
   ...(planReplyFormat && { replyFormat: planReplyFormat }) };
 }
 async publish(token: string, input: unknown) {
  const args = parsed(runnerPublishSchema, input);
  if (!runnerTokenPattern.test(token)) throw new ApiError(401, "MATIE_RUNNER_AUTH_REQUIRED", "Connect this local runner to its own Matie Site first.");
  const now = this.now(), resultHash = digest(JSON.stringify(args)), tokenHash = digest(token);
  // Authenticate the token against the current owner, runner and session in
  // the same write as the delta. A revoked connection cannot win a read/write race.
  const result = await this.db.batch([{ sql: `UPDATE matie_model_jobs SET reply=?,sequence=?,result_hash=?,state=?,error_code=?,error_message=?,lease_until=min(deadline,?),updated_at=?
   WHERE id=? AND session_id=? AND lease_token=? AND sequence=? AND state='running' AND lease_until>? AND deadline>?
    AND EXISTS(${jobConnection} AND r.available=1 AND r.token_hash=?)`,
   values: [args.text, args.sequence, resultHash, args.state, args.error?.code ?? null, args.error?.message ?? null, now + leaseMs, new Date(now).toISOString(), args.id, args.session, args.lease, args.sequence - 1, now, now, tokenHash] }])
   .catch(error => this.databaseError(error));
  if (!result[0].changes) {
   const runner = await this.authenticated(token, args.session);
   const [saved] = await this.db.all<Job>({ sql: `SELECT * FROM matie_model_jobs WHERE id=? AND runner_id=? AND session_id=? AND lease_token=? AND sequence=? AND deadline>? AND ${currentJob}`, values: [args.id, runner.id, args.session, args.lease, args.sequence, now] });
   if (!saved || saved.result_hash !== resultHash || saved.state !== args.state)
    throw new ApiError(409, "MATIE_RUNNER_JOB_CLOSED", "This model task stopped, changed or already advanced. Cancel stale local work.");
  }
  if (result[0].changes) notify(args.id);
  if (args.state === "completed") await this.db.batch([{ sql: "UPDATE matie_model_runners SET completed_at=? WHERE token_hash=? AND session_id=? AND revoked_at IS NULL", values: [new Date(now).toISOString(), tokenHash, args.session] }]);
  return { saved: true, sequence: args.sequence };
 }
 model(config: PersonalModel, scope: "taste" | "game" = "taste"): PersonalTextModel {
  return async function* (this: PersonalModelRunner, request: PersonalModelRequest, caller: AbortSignal) {
   caller.throwIfAborted();
   const { outputSchema, planReplyFormat, ...prepared } = request;
   if (outputSchema) prepared.instructions += `\nReturn JSON matching this output schema: ${JSON.stringify(outputSchema.schema)}`;
   const owner = this.ownerId;
   if (!owner) throw new ApiError(401, "MATIE_RUNNER_OWNER_REQUIRED", "Sign in to your Matie to manage model connections.");
   if (!config.runnerId) throw new ApiError(503, "MATIE_CODEX_AUTH_REQUIRED", "Connect and choose a local model runner in Connections & models first.");
   parsed(runnerContextSchema, prepared);
   // Persist only references. Read their bytes after an approved runner has claimed this job.
   const payload = JSON.stringify({ ...prepared, planReplyFormat },(key,value)=>key==="attachments" && Array.isArray(value) ? value.map(file=>({id:file.id})) : value);
   if (Buffer.byteLength(payload, "utf8") > 250_000) throw new ApiError(413, "MATIE_RUNNER_CONTEXT_TOO_LARGE", "This dining context is too large for one local model request.");
   caller.throwIfAborted();
   const id = randomUUID(), now = this.now(), deadline = now + jobMs, at = new Date(now).toISOString();
   // Create work only for the current owner, selected model and live session.
   // Neither a prior settings read nor a cached connection authorizes a job.
   const [started] = await this.db.batch([
    { sql: `INSERT INTO matie_model_jobs(id,owner_id,runner_id,session_id,profile_id,scope,model,request_json,deadline,created_at,updated_at)
     SELECT ?,r.owner_id,r.id,r.session_id,r.profile_id,?,?,?,?,?,? ${selectedRunner}
      AND r.id=? AND r.owner_id=? AND r.available=1 AND r.last_seen>? AND r.session_id IS NOT NULL
      AND (?='game' OR i.writable=1) AND json_extract(s.model_json,'$.model')=?
      AND EXISTS(SELECT 1 FROM json_each(r.models_json) WHERE json_extract(value,'$.id')=?)
      AND (SELECT count(*) FROM matie_model_jobs WHERE runner_id=r.id AND state IN ('queued','running') AND deadline>?)<3`,
     values: [id, scope, config.model, payload, deadline, at, at, config.runnerId, owner, now - onlineMs, scope, config.model, config.model, now] },
    { sql: `DELETE FROM matie_model_jobs WHERE id IN (SELECT id FROM matie_model_jobs WHERE deadline<? LIMIT 100)
     AND EXISTS(SELECT 1 FROM matie_model_jobs WHERE id=? AND owner_id=?)`, values: [now - 3_600_000, id, owner] },
   ]).catch(error => this.databaseError(error));
   if (!started.changes) {
    await this.owner();
    const [runner] = await this.db.all<Runner & { selected: number }>({
     sql: `SELECT session_id,available,last_seen,models_json,EXISTS(SELECT 1 ${selectedRunner} AND r.id=? AND r.owner_id=?
      AND (?='game' OR i.writable=1) AND json_extract(s.model_json,'$.model')=?) AS selected
      FROM matie_model_runners WHERE id=? AND owner_id=? AND revoked_at IS NULL`,
     values: [config.runnerId, owner, scope, config.model, config.runnerId, owner],
    });
    if (!runner?.session_id || !runner.available || runner.last_seen <= this.now() - onlineMs) throw new ApiError(503, "MATIE_RUNNER_OFFLINE", "Start your local Matie model connection, then retry. Your saved work is kept.");
    if (!(JSON.parse(runner.models_json) as Array<{ id: string }>).some(model => model.id === config.model)) throw new ApiError(409, "MATIE_RUNNER_MODEL_UNAVAILABLE", "Choose a model offered by this local connection. No fallback model was used.");
    if (!runner.selected) throw new ApiError(409, "MATIE_RUNNER_JOB_CLOSED", "This model connection or request changed. Retry with the current connection.");
    throw new ApiError(429, "MATIE_RUNNER_BUSY", "Your local runner is handling other requests. Keep this saved request and retry shortly.");
   }
   const signal = AbortSignal.any([caller, AbortSignal.timeout(jobMs)]);
   const reply = watch(id, signal);
   notify(config.runnerId);
   let text = "", completed = false, lastProgress = now;
   try {
    for (;;) {
     signal.throwIfAborted();
     const [job] = await this.db.all<JobProgress>({
      sql: `SELECT state,deadline,lease_until,error_code,error_message,reply,r.last_seen,r.available,EXISTS(${jobConnection}) AS current FROM matie_model_jobs
       JOIN matie_model_runners r ON r.id=matie_model_jobs.runner_id WHERE matie_model_jobs.id=?`, values: [id],
     });
     if (!job || !job.current || job.state === "cancelled") throw new ApiError(409, "MATIE_RUNNER_JOB_CLOSED", "This model connection or request changed. Retry with the current connection.");
     if (job.state === "failed") throw new ApiError(503, job.error_code ?? "MATIE_RUNNER_FAILED", job.error_message ?? "The local model could not finish. Your saved work is kept.");
     if (job.deadline <= this.now() || job.state !== "completed" && (!job.available || job.last_seen <= this.now() - onlineMs || job.state === "running" && job.lease_until <= this.now())) throw new ApiError(503, "MATIE_RUNNER_INTERRUPTED", "The local model connection stopped responding. Your saved work is kept; retry when connected.");
     if (!job.reply.startsWith(text)) throw new ApiError(409, "MATIE_RUNNER_OUTPUT_CHANGED", "The local reply changed unexpectedly. Retry this saved request.");
     if (job.reply.length > text.length) {
      const delta = job.reply.slice(text.length);
      text = job.reply;
      lastProgress = this.now();
      yield delta;
     }
     if (job.state === "completed") { if (!text.trim()) throw new ApiError(502, "MATIE_RUNNER_REPLY_EMPTY", "The local model returned no text."); completed = true; return; }
     // Back off only during silence, so slow first tokens do not slow down later ones.
     const quiet = this.now() - lastProgress;
     const interval = text && quiet < 600 ? 180 : quiet < 5000 ? 300 : quiet < 15_000 ? 800 : 2400;
     await reply.wait(this.options.pollMs ?? interval);
    }
   } finally {
    reply.close();
    await this.db.batch([{ sql: "UPDATE matie_model_jobs SET state=?,request_json=NULL,reply='',updated_at=? WHERE id=?", values: [completed ? "completed" : "cancelled", new Date(this.now()).toISOString(), id] }]);
   }
  }.bind(this);
 }
}
