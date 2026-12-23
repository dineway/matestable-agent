import { personalTranscriptTables } from "../chat/branches.js";
import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { historyCursorSchema, handoffResponseSchema, type ChatContext, type HistoryCursor, type HandoffEntry } from "@matestable/matie-contracts/chat-history";
import { bytePrefix, contextBytes, contextDigest, culinaryHistoryEpoch, emptyHistoryCursor, planHistorySpans, transcriptHash } from "../chat/context.ts";
import { validateHandoff, handoffInstructions } from "../chat/context.ts";
import type { PersonalDatabase, Statement } from "./database.ts";
import type { PersonalTurn } from "./chat-store.ts";
import { PersonalTasteStore, personalTasteOwner, type PersonalTasteSnapshot } from "./taste-store.ts";
import { personalTasteHash } from "./model-context.ts";
import { personalModelFailure, type ModelMessage, type PersonalTextModel } from "./model.ts";
import type { PersonalModel } from "./settings.ts";

type Meta = { id: string; sequence: number; transcript_hash: string | null; size: number };
type HandoffRow = { epoch: string; cursor_json: string; entries_json: string; source_seal: string; input_key: string; state: "ready" | "failed"; error_code: string | null; error_message: string | null };
const admitted = "chat_id=? AND status='completed' AND imported_from IS NULL AND (context_epoch=? OR (context_epoch IS NULL AND taste_hash=?)) AND (request_json IS NULL OR taste_hash=?)";
const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)";

export async function chatContinuityAvailable(db: PersonalDatabase) {
 const [row] = await db.all({ sql: "SELECT name FROM sqlite_master WHERE type='table' AND name='matie_personal_handoffs'" });
 return Boolean(row);
}

function recentMessages(rows: Pick<PersonalTurn, "prompt" | "reply">[], maximumBytes: number) {
 const messages: ModelMessage[] = [];
 for (const row of [...rows].reverse()) {
  const pair: ModelMessage[] = [{ role: "user", content: row.prompt }, { role: "assistant", content: row.reply }];
  if (contextBytes([...pair, ...messages]) <= maximumBytes) { messages.unshift(...pair); continue; }
  if (messages.length) break;
  for (const message of pair) {
   let text = message.content;
   const content = () => text === message.content ? text : `[Excerpt of an earlier ${message.role} message; the rest remains in saved history.]\n${text}`;
   while (text && contextBytes([...messages, { ...message, content: content() }]) > maximumBytes) text = bytePrefix(text, Math.floor(Buffer.byteLength(text) * 0.7));
   if (!text) break;
   messages.push({ ...message, content: content() });
  }
 }
 return messages;
}

export class PersonalChatContext {
 constructor(private db: PersonalDatabase, private ownerId: string) {}

 private async originals(ids: string[]) {
  if (!ids.length) return [];
  return this.db.all<PersonalTurn>({ sql: "SELECT * FROM matie_personal_turns WHERE id IN (SELECT value FROM json_each(?)) ORDER BY sequence", values: [JSON.stringify(ids)] });
 }

 private async seal(chatId: string, epoch: string, tasteHash: string, cursor: HistoryCursor, overrides = new Map<string, string>()) {
  const { turns } = await personalTranscriptTables(this.db);
  const hash = createHash("sha256"); hash.update(JSON.stringify([1, epoch, cursor])); let after = 0;
  while (after < cursor.sequence) {
   const rows = await this.db.all<Meta>({ sql: `SELECT id,sequence,transcript_hash FROM ${turns} WHERE ${admitted} AND sequence>? AND sequence<=? ORDER BY sequence LIMIT 500`, values: [chatId, epoch, tasteHash, tasteHash, after, cursor.sequence] });
   if (!rows.length) break;
   for (const row of rows) {
    const source = overrides.get(row.id) ?? row.transcript_hash;
    if (!source) return null;
    hash.update(JSON.stringify([row.id, row.sequence, source])); after = row.sequence;
   }
  }
  return hash.digest("hex");
 }

 async plan(chatId: string, before: number, snapshot: PersonalTasteSnapshot, pending?: { turn: PersonalTurn; signal: AbortSignal }) {
  const epoch = culinaryHistoryEpoch(snapshot.memories, snapshot.consolidation?.dismissals.map(item => item.id)), tasteHash = personalTasteHash(snapshot);
  const [owner, { turns }, [stored], [total], active] = await Promise.all([
   personalTasteOwner(this.db, this.ownerId),
   personalTranscriptTables(this.db),
   this.db.all<HandoffRow>({ sql: "SELECT * FROM matie_personal_handoffs WHERE chat_id=? AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=?)", values: [chatId, this.ownerId] }),
   this.db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM matie_personal_turns WHERE chat_id=? AND status='completed' AND sequence<?", values: [chatId, before] }),
   pending && this.db.all({ sql: "SELECT id FROM matie_personal_turns WHERE id=? AND chat_id=? AND attempt_id=? AND status='running' AND lease_until>?", values: [pending.turn.id, chatId, pending.turn.attempt_id, Date.now()] }),
  ]);
  if (pending && !owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Earlier conversation is prepared only in the current writable instance.");
  if (pending && (!active?.length || pending.signal.aborted)) throw new ApiError(409, "MATIE_CHAT_INTERRUPTED", "This message is no longer active. Saved conversation context is unchanged.");
  const values = [chatId, epoch, tasteHash, tasteHash];
  let cursor = { ...emptyHistoryCursor }, entries: HandoffEntry[] = [], valid = false;
  if (stored?.epoch === epoch) {
   const parsedCursor = historyCursorSchema.safeParse(JSON.parse(stored.cursor_json));
   const parsedEntries = handoffResponseSchema.safeParse({ entries: JSON.parse(stored.entries_json) });
   if (parsedCursor.success && parsedEntries.success && parsedCursor.data.sequence < before && stored.source_seal === await this.seal(chatId, epoch, tasteHash, parsedCursor.data)) {
    cursor = parsedCursor.data; entries = parsedEntries.data.entries; valid = true;
   }
  }
  // Carry short exchanges with the metadata (at most 25 × 1,920 bytes). Large
  // originals are fetched only after the existing history budget selects them.
  const latest = !total.count ? [] : await this.db.all<Meta & { prompt: string | null; reply: string | null }>({
   sql: `SELECT id,sequence,transcript_hash,size,CASE WHEN size<=1920 THEN prompt END AS prompt,CASE WHEN size<=1920 THEN reply END AS reply
    FROM (SELECT id,sequence,transcript_hash,prompt,reply,length(CAST(prompt AS BLOB))+length(CAST(reply AS BLOB)) AS size
     FROM ${turns} WHERE ${admitted} AND sequence>? AND sequence<? ORDER BY sequence DESC LIMIT 25) ORDER BY sequence DESC`,
   values: [...values, cursor.sequence, before],
  });
  const needsFold = !cursor.complete || latest.length > 24 || latest.reduce((total, row) => total + row.size, 0) > 48_000;
  const chosen: typeof latest = []; let size = 0;
  for (const row of latest) {
   if (chosen.length && (chosen.length >= (needsFold ? 8 : 24) || size + row.size > (needsFold ? 16_000 : 48_000))) break;
   chosen.push(row); size += row.size;
  }
  // The metadata is newest first. Its oldest selected sequence bounds the earlier history.
  const floor = chosen.at(-1)?.sequence ?? before;
  const earlier = `${admitted} AND sequence${cursor.complete ? ">" : ">="}? AND sequence<?`;
  const range = [...values, cursor.sequence, floor];
  const completeWindow = !needsFold && cursor.sequence === 0;
  const [recent, meta, [remaining], [eligible]] = await Promise.all([
   chosen.some(row => row.prompt === null || row.reply === null) ? this.originals(chosen.map(row => row.id)) :
    [...chosen].reverse().map(row => ({ prompt: row.prompt!, reply: row.reply! })),
   completeWindow ? [] : this.db.all<Meta>({ sql: `SELECT id,sequence,transcript_hash,length(CAST(prompt AS BLOB))+length(CAST(reply AS BLOB)) AS size FROM ${turns} WHERE ${earlier} ORDER BY sequence LIMIT 8`, values: range }),
   completeWindow ? [{ count: 0 }] : this.db.all<{ count: number }>({ sql: `SELECT count(*) AS count FROM ${turns} WHERE ${earlier}`, values: range }),
   completeWindow ? [{ count: latest.length }] : this.db.all<{ count: number }>({ sql: `SELECT count(*) AS count FROM ${turns} WHERE ${admitted} AND sequence<?`, values: [...values, before] }),
  ]);
  const sourceIds: string[] = []; size = 0;
  for (const row of meta) { if (sourceIds.length && size + row.size > 64_000) break; sourceIds.push(row.id); size += row.size; }
  const sources = await this.originals(sourceIds), batch = planHistorySpans(sources, cursor, floor);
  const status: ChatContext = { state: valid && stored.state === "failed" ? "failed" : remaining.count ? "partial" : valid ? "ready" : stored ? "outdated" : "recent",
   entries, cursor, remainingTurns: remaining.count, retiredTurns: total.count - eligible.count,
   error: valid && stored.state === "failed" ? { code: stored.error_code ?? "MATIE_HANDOFF_FAILED", message: stored.error_message ?? "Earlier conversation needs another attempt." } : null };
  return { epoch, tasteHash, stored: valid ? stored : undefined, status, batch, sources, messages: recentMessages(recent, needsFold ? 32_000 : 48_000) };
 }

 async status(chatId: string) {
  await personalTasteOwner(this.db, this.ownerId);
  const [chat] = await this.db.all({ sql: "SELECT id FROM matie_personal_chats WHERE id=?", values: [chatId] });
  if (!chat) throw new ApiError(404, "MATIE_CHAT_NOT_FOUND", "This conversation is unavailable.");
  return (await this.plan(chatId, Number.MAX_SAFE_INTEGER, await new PersonalTasteStore(this.db, this.ownerId).read())).status;
 }

 private async commit(turn: PersonalTurn, epoch: string, cursor: HistoryCursor, entries: HandoffEntry[], sourceSeal: string, inputKey: string,
  sources: PersonalTurn[], failure?: ApiError) {
  const snapshot = await new PersonalTasteStore(this.db, this.ownerId).read();
  if (culinaryHistoryEpoch(snapshot.memories, snapshot.consolidation?.dismissals.map(item => item.id)) !== epoch) throw new ApiError(409, "MATIE_TASTE_CHANGED", "Taste changed while preparing earlier conversation. Retry with current evidence.");
  const mutation = randomUUID(), at = new Date().toISOString();
  const statements: Statement[] = [
   { sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=? AND EXISTS(SELECT 1 FROM matie_personal_turns WHERE id=? AND attempt_id=? AND status='running' AND lease_until>?)`, values: [mutation, at, this.ownerId, snapshot.revision, turn.id, turn.attempt_id, Date.now()] },
   ...sources.filter(source => !source.transcript_hash || !source.context_epoch).map(source => ({ sql: `UPDATE matie_personal_turns SET context_epoch=?,transcript_hash=? WHERE id=? AND status='completed' AND updated_at=? AND ${guard}`, values: [epoch, transcriptHash(source), source.id, source.updated_at, mutation] })),
   { sql: `INSERT INTO matie_personal_handoffs(chat_id,epoch,cursor_json,entries_json,source_seal,input_key,state,error_code,error_message,updated_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${guard}
    ON CONFLICT(chat_id) DO UPDATE SET epoch=excluded.epoch,cursor_json=excluded.cursor_json,entries_json=excluded.entries_json,source_seal=excluded.source_seal,input_key=excluded.input_key,state=excluded.state,error_code=excluded.error_code,error_message=excluded.error_message,updated_at=excluded.updated_at`,
    values: [turn.chat_id, epoch, JSON.stringify(cursor), JSON.stringify(entries), sourceSeal, inputKey, failure ? "failed" : "ready", failure?.code ?? null, failure?.message ?? null, at, mutation] },
  ];
  if (!(await this.db.batch(statements))[0].changes) throw new ApiError(409, "MATIE_CHAT_INTERRUPTED", "This message is no longer active. Saved conversation context is unchanged.");
 }

 async prepare(turn: PersonalTurn, snapshot: PersonalTasteSnapshot, model: PersonalTextModel, settings: PersonalModel, signal: AbortSignal, retry: boolean, progress: (text: string) => void) {
  const plan = await this.plan(turn.chat_id, turn.sequence, snapshot, { turn, signal });
  if (!plan.batch.spans.length) return { messages: plan.messages, context: plan.status };
  const input = { previous: plan.status.entries, originals: plan.batch.spans, from: plan.status.cursor, to: plan.batch.cursor };
  const key = contextDigest([plan.epoch, input, settings]);
  if (plan.stored?.state === "failed" && plan.stored.input_key === key && !retry)
   throw new ApiError(409, "MATIE_HANDOFF_RETRY_REQUIRED", "Earlier conversation needs another attempt. Retry this message to prepare it; your original messages are kept.");
  progress("Preparing earlier conversation…");
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  try {
   let text = "";
   const instructions = handoffInstructions;
   for await (const part of model({ instructions, messages: [{ role: "user", content: JSON.stringify(input) }] }, bounded)) {
    text += part; if (Buffer.byteLength(text) > 24_000) throw new ApiError(502, "MATIE_HANDOFF_INVALID", "The earlier-conversation summary exceeded its limit. Your messages are kept.");
   }
   if (bounded.aborted) throw bounded.reason;
   let value: unknown; try { value = JSON.parse(text); } catch { throw new ApiError(502, "MATIE_HANDOFF_INVALID", "The model returned an incomplete conversation summary. Your messages are kept; retry when ready."); }
   const entries = validateHandoff(value, plan.batch.spans, plan.status.entries);
   const sourceSeal = await this.seal(turn.chat_id, plan.epoch, plan.tasteHash, plan.batch.cursor, new Map(plan.sources.map(source => [source.id, transcriptHash(source)])));
   if (!sourceSeal) throw new ApiError(409, "MATIE_HISTORY_CHANGED", "Earlier conversation evidence changed. Reload before trying again.");
   await this.commit(turn, plan.epoch, plan.batch.cursor, entries, sourceSeal, key, plan.sources);
   const next = await this.plan(turn.chat_id, turn.sequence, snapshot);
   return { messages: next.messages, context: next.status };
  } catch (reason) {
   const failure = bounded.aborted && !signal.aborted ? new ApiError(503, "MATIE_HANDOFF_TIMEOUT", "Preparing earlier conversation timed out. Retry this message when ready; no other model was used.") : personalModelFailure(reason, bounded);
   if (!signal.aborted && failure.code !== "MATIE_TASTE_CHANGED" && failure.code !== "MATIE_CHAT_INTERRUPTED") {
    const sourceSeal = plan.stored?.source_seal ?? await this.seal(turn.chat_id, plan.epoch, plan.tasteHash, plan.status.cursor);
    if (sourceSeal) await this.commit(turn, plan.epoch, plan.status.cursor, plan.status.entries, sourceSeal, key, [], failure);
   }
   throw failure;
  }
 }
}
