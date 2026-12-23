import type { ChatRestaurant } from "@matestable/matie-contracts/chat";
import { turnSources, prepareChatFiles, chatFilesAvailable } from "./chat-files.js";
import { assertActiveConversation, chatPreferencesAvailable, conversationArchived, preferenceColumns, preferenceJoin } from "./chat-preferences.js";
import { branchConflict, selectedBranchGuard, personalBranchCommand, personalBranchWrite, personalTranscriptTables, questionVersions } from "../chat/branches.js";
import { chatInput, type PersonalChatInput, type PersonalChat, type ChatTurn } from "@matestable/matie-contracts/chat";
export { chatInput, type PersonalChatInput, type PersonalChat, type ChatTurn } from "@matestable/matie-contracts/chat";
import { randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { personalTasteOwner } from "./taste-store.ts";
import { batchAndRead, type PersonalDatabase, type Statement } from "./database.ts";
import type { PersonalModel } from "./settings.ts";
import { type MealDecision, type MealRequest } from "@matestable/matie-contracts/meal";
import type { ConversationTasteReceipt } from "@matestable/matie-contracts/conversation-taste";
import type { ChatTasteCommit } from "./chat-memory.ts";
import { transcriptHash } from "../chat/context.ts";

export type PersonalTurn = { sequence: number; id: string; chat_id: string; prompt: string; reply: string; status: "running" | "completed" | "failed" | "interrupted";
	error_code: string | null; error_message: string | null; model: string; model_mode: string; taste_hash: string; original_taste_hash: string | null; attempt_id: string; lease_until: number; created_at: string; updated_at: string; request_json: string | null; result_json: string | null; taste_result_json: string | null; imported_from?: string | null; context_epoch?: string | null; transcript_hash?: string | null };
const mutationGuard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)";
const leaseMs = 150_000;
export type PersonalChatJobLease = { id: string; token: string };
type TurnChecks = {
	owner: Awaited<ReturnType<typeof personalTasteOwner>>;
	previous?: PersonalTurn;
	activeUntil: number;
	archived: boolean;
};
const activeJob = " AND EXISTS(SELECT 1 FROM matie_personal_chat_jobs WHERE id=? AND lease_id=? AND state='running')";

export function visibleTurn(turn: PersonalTurn, writable: boolean, now = Date.now()): ChatTurn {
	const { attempt_id: _attempt, lease_until: lease, taste_hash: _taste, original_taste_hash: _original, context_epoch: _epoch, transcript_hash: _transcript, imported_from: importedFrom, request_json: meal, result_json: decision, taste_result_json: taste, ...row } = turn;
	const visible = { ...row, ...(importedFrom ? { importedFrom } : {}), ...(meal ? { meal: JSON.parse(meal) as MealRequest } : {}), ...(decision ? { decision: JSON.parse(decision) as MealDecision } : {}), ...(taste ? { taste: JSON.parse(taste) as ConversationTasteReceipt } : {}) };
	return visible.status === "running" && (lease <= now || !writable) ? { ...visible, status: "interrupted", error_code: "MATIE_CHAT_INTERRUPTED",
		error_message: writable ? "The reply was interrupted. Your message and any saved text are kept; retry when ready." : "This instance is read-only. Continue in your current Matie." } : visible;
}

export class PersonalChatStore {
	constructor(private db: PersonalDatabase, private ownerId: string, private jobLease?: PersonalChatJobLease) {}
	async list(offset = 0, background = false, archived = false, query = "") {
		await personalTasteOwner(this.db, this.ownerId);
  const [tables, preferences] = await Promise.all([personalTranscriptTables(this.db),chatPreferencesAvailable(this.db)]);
  if (!preferences && archived) return [];
  const columns = preferences ? preferenceColumns : "", join = preferences ? preferenceJoin : "";
  const filter = (preferences ? "WHERE pref.archived_at IS " + (archived ? "NOT NULL" : "NULL") : "WHERE 1=1")
   + (query ? " AND instr(lower(chat.title),lower(?))>0" : "");
  const args = [...(query ? [query] : []),offset];
  const order = "ORDER BY " + (preferences ? "pref.pinned_at DESC," : "") + "chat.updated_at DESC,chat.id LIMIT 30 OFFSET ?";
  if (background) return this.db.all<PersonalChat>({
			sql: `SELECT chat.*${columns}, CASE
				WHEN job.state='failed' THEN 'Needs retry'
				WHEN job.state='stopped' THEN 'Paused'
				WHEN job.state='waiting' THEN 'Waiting for model'
				WHEN job.state IN ('queued','running') THEN 'Replying'
				WHEN reply.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM matie_chat_seen seen
					WHERE seen.chat_id=chat.id AND seen.reader_id=?
					AND seen.message_id IN (reply.id,reply.id||':'||turn.attempt_id)) THEN 'New reply' END AS status
			FROM matie_personal_chats chat${join}
			LEFT JOIN matie_personal_chat_jobs job ON job.id=(SELECT id FROM matie_personal_chat_jobs candidate
				WHERE candidate.chat_id=chat.id AND candidate.owner_id=? AND candidate.state IN ('queued','running','waiting','failed','stopped')
				ORDER BY candidate.sequence LIMIT 1)
			LEFT JOIN matie_personal_chat_jobs reply ON reply.id=(SELECT id FROM ${tables.jobs} completed
				WHERE completed.chat_id=chat.id AND completed.owner_id=? AND completed.state='completed' ORDER BY completed.sequence DESC LIMIT 1)
			LEFT JOIN matie_personal_turns turn ON turn.id=reply.id
			${filter} ${order}`, values: [this.ownerId, this.ownerId, this.ownerId, ...args],
		});
		return this.db.all<PersonalChat>({ sql: `SELECT chat.*${columns} FROM matie_personal_chats chat${join} ${filter} ${order}`, values: args });
	}
	async read(chatId: string, before?: number) {
		const [owner, prefs, tables, files] = await Promise.all([
			personalTasteOwner(this.db, this.ownerId), chatPreferencesAvailable(this.db),
			personalTranscriptTables(this.db), chatFilesAvailable(this.db),
		]);
		const [[chat], rows, versions] = await Promise.all([
			this.db.all<PersonalChat>({ sql: `SELECT chat.*${prefs ? preferenceColumns : ""} FROM matie_personal_chats chat${prefs ? preferenceJoin : ""} WHERE chat.id=?`, values: [chatId] }),
			this.db.all<PersonalTurn>({ sql: `SELECT * FROM ${tables.turns} WHERE chat_id=? AND sequence<? ORDER BY sequence DESC LIMIT 31`, values: [chatId, before ?? Number.MAX_SAFE_INTEGER] }),
			tables.enabled ? questionVersions(this.db, "personal", chatId) : undefined,
		]);
		if (!chat) throw new ApiError(404, "MATIE_CHAT_NOT_FOUND", "This conversation is unavailable.");
		const page = rows.slice(0, 30).reverse();
		const sources = await turnSources(this.db, page.map(row => row.id), files);
		return { chat, ...(versions && { questionVersions: versions }),
			turns: page.map(turn => ({ ...visibleTurn(turn, Boolean(owner.writable)), ...sources.get(turn.id) })),
			before: rows.length > 30 ? rows[29].sequence : null };
	}
	async history(chatId: string, before: number, tasteHash: string) {
		await personalTasteOwner(this.db, this.ownerId);
		return (await this.db.all<PersonalTurn>({ sql: `SELECT * FROM ${(await personalTranscriptTables(this.db)).turns} WHERE chat_id=? AND sequence<? AND status='completed' AND taste_hash=? ORDER BY sequence DESC LIMIT 10`,
			values: [chatId, before, tasteHash] })).reverse();
	}
	private async turn(id: string) {
		return (await this.db.all<PersonalTurn>({ sql: "SELECT * FROM matie_personal_turns WHERE id=?", values: [id] }))[0];
	}
	async begin(input: PersonalChatInput, model: PersonalModel, tasteHash: string, contextEpoch?: string, venues?:{origin:string;items:ChatRestaurant[]}) {
		const begin = await this.prepareBegin(input);
		return begin(model, tasteHash, contextEpoch, venues);
	}
	// These checks can run alongside Taste loading. The write below still requires
	// the same writable owner revision, branch and job lease.
	async prepareBegin(input: PersonalChatInput) {
		const [owner, preferences] = await Promise.all([personalTasteOwner(this.db, this.ownerId), chatPreferencesAvailable(this.db)]);
		const [previous, [active], archived] = await Promise.all([
			this.turn(input.requestId),
			this.db.all<{ lease_until: number }>({ sql: "SELECT lease_until FROM matie_personal_turns WHERE chat_id=? AND status='running' AND lease_until>? LIMIT 1", values: [input.chatId, Date.now()] }),
			preferences && conversationArchived(this.db, input.chatId),
		]);
		return this.beginChecked.bind(this, input, { owner, previous, activeUntil: active?.lease_until ?? 0, archived });
	}
	private async beginChecked(input: PersonalChatInput, checks: TurnChecks, model: PersonalModel, tasteHash: string, contextEpoch?: string, venues?: { origin: string; items: ChatRestaurant[] }) {
		const { owner, previous, activeUntil, archived } = checks;
		const now = Date.now();
		if (previous) {
			if (previous.chat_id !== input.chatId || previous.prompt !== input.text || previous.request_json !== (input.meal ? JSON.stringify(input.meal) : null)) throw new ApiError(409, "MATIE_CHAT_REQUEST_CHANGED", "This message ID already belongs to another message. Start a new message.");
			if (previous.imported_from && input.retry) throw new ApiError(409, "MATIE_IMPORTED_REPLY", "This reply was imported from another instance. Send a new message to continue; imported requests are never rerun.");
			if (previous.status === "completed" || (!input.retry && (previous.status !== "running" || previous.lease_until <= now))) return { turn: previous, started: false };
			if (previous.status === "running" && previous.lease_until > now) throw new ApiError(409, "MATIE_CHAT_BUSY", "Matie is already replying. Reopen this conversation to see its progress.");
			const [later] = await this.db.all({ sql: `SELECT id FROM ${(await personalTranscriptTables(this.db)).turns} WHERE chat_id=? AND sequence>? LIMIT 1`, values: [input.chatId, previous.sequence] });
			if (later) throw new ApiError(409, "MATIE_CHAT_RETRY_OLD", "Newer messages follow this one. Ask again in a new message.");
		}
		if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This copy is read-only. Continue in your current Matie.");
		assertActiveConversation(archived);
		if (activeUntil > now) throw new ApiError(409, "MATIE_CHAT_BUSY", "Matie is already replying in this conversation.");
		const attempt = randomUUID(), mutation = randomUUID(), at = new Date(now).toISOString();
		const command = !this.jobLease && !previous ? personalBranchCommand(input) : null;
		const fork = command ? await personalBranchWrite(this.db,this.ownerId,input.chatId,command,owner.revision) : null;
  const branchGuard = fork?.guard ?? (!this.jobLease && !previous && input.branchRevision !== undefined ? selectedBranchGuard("personal",input.chatId,input.branchRevision) : null);
  const statements: Statement[] = [
   ...(fork?.statements ?? []),
			{ sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?${this.jobLease ? activeJob : ""}${branchGuard ? " AND " + branchGuard.sql : ""}`,
				values: [mutation, at, this.ownerId, owner.revision, ...(this.jobLease ? [this.jobLease.id, this.jobLease.token] : []), ...(branchGuard?.values ?? [])] },
			{ sql: `UPDATE matie_personal_turns SET status='interrupted',error_code='MATIE_CHAT_INTERRUPTED',error_message='The reply was interrupted. Retry when ready.' WHERE chat_id=? AND status='running' AND lease_until<=? AND ${mutationGuard}`, values: [input.chatId, now, mutation] },
			{ sql: `INSERT INTO matie_personal_chats(id,title,created_at,updated_at) SELECT ?,?,?,? WHERE ${mutationGuard} ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at`, values: [input.chatId, input.text.slice(0, 70), at, at, mutation] },
		];
		if (previous) statements.push({ sql: `UPDATE matie_personal_turns SET status='running',reply='',result_json=NULL,error_code=NULL,error_message=NULL,model=?,model_mode=?,original_taste_hash=COALESCE(original_taste_hash,taste_hash),taste_hash=?,attempt_id=?,lease_until=?,updated_at=? WHERE id=? AND ${mutationGuard}`,
			values: [model.model, model.mode, tasteHash, attempt, now + leaseMs, at, input.requestId, mutation] });
		else statements.push({ sql: `INSERT INTO matie_personal_turns(id,chat_id,prompt,status,model,model_mode,taste_hash,original_taste_hash,attempt_id,lease_until,created_at,updated_at,request_json) SELECT ?,?,?,'running',?,?,?,?,?,?,?,?,? WHERE ${mutationGuard}`,
			values: [input.requestId, input.chatId, input.text, model.model, model.mode, tasteHash, tasteHash, attempt, now + leaseMs, at, at, input.meal ? JSON.stringify(input.meal) : null, mutation] });
  if (!previous) statements.push(...await prepareChatFiles(this.db,input,mutation,at,venues));
		if (contextEpoch) statements.push({ sql: `UPDATE matie_personal_turns SET context_epoch=?,transcript_hash=NULL WHERE id=? AND ${mutationGuard}`, values: [contextEpoch, input.requestId, mutation] });
		const { writes: result, rows: [turn] } = await this.writeTurn(statements, input.requestId, attempt);
		if (fork && !result[0].changes) throw branchConflict();
		if (result[fork?.statements.length ?? 0].changes !== 1 || !turn) throw new ApiError(409, "MATIE_CHAT_CHANGED", "Matie changed before this message was saved. Try again.");
		return { turn, started: true };
	}
	private writeTurn(statements: Statement[], id: string, attempt: string) {
		return batchAndRead<PersonalTurn>(this.db, statements, {
			sql: "SELECT * FROM matie_personal_turns WHERE id=? AND attempt_id=? AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=?)",
			values: [id, attempt, this.ownerId],
		});
	}
	async save(turn: PersonalTurn, reply: string, status: PersonalTurn["status"], failure?: { code: string; message: string }, expectedRevision?: number, decision?: MealDecision, taste?: ChatTasteCommit | "unchanged") {
		if (taste && (status !== "completed" || expectedRevision === undefined)) throw new Error("Taste changes require a completed reply and its current revision.");
		const receipt = taste === "unchanged" ? { saved: 0, tentative: 0, replaced: 0, forgotten: 0 } : taste?.receipt;
		const now = Date.now(), at = new Date(now).toISOString(), mutation = randomUUID();
		try {
			const { writes: result, rows: [saved] } = await this.writeTurn([
				{ sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1
					AND (? IS NULL OR revision=?) AND EXISTS(SELECT 1 FROM matie_personal_turns WHERE id=? AND attempt_id=? AND status='running' AND lease_until>?)${this.jobLease ? activeJob : ""}`,
					values: [mutation, at, this.ownerId, expectedRevision ?? null, expectedRevision ?? null, turn.id, turn.attempt_id, now, ...(this.jobLease ? [this.jobLease.id, this.jobLease.token] : [])] },
				...(taste && taste !== "unchanged" ? taste.statements(mutation) : []),
				// A checkpoint can commit between Stop's read and write. Keep that newer text.
				{ sql: `UPDATE matie_personal_turns SET reply=COALESCE(?,reply),status=?,result_json=?,taste_result_json=?,error_code=?,error_message=?,lease_until=?,updated_at=? WHERE id=? AND ${mutationGuard}`,
					values: [failure?.code === "MATIE_CHAT_STOPPED" ? null : reply, status, decision ? JSON.stringify(decision) : null, receipt ? JSON.stringify(receipt) : null, failure?.code ?? null, failure?.message ?? null, now + leaseMs, at, turn.id, mutation] },
				...("transcript_hash" in turn && status === "completed" ? [{ sql: `UPDATE matie_personal_turns SET transcript_hash=? WHERE id=? AND ${mutationGuard}`, values: [transcriptHash({ ...turn, reply }), turn.id, mutation] }] : []),
			], turn.id, turn.attempt_id);
			if (result[0].changes !== 1 || !saved) throw new ApiError(409, "MATIE_CHAT_INTERRUPTED", "This reply is no longer active. Reload to see the saved conversation.");
			return saved;
		} catch (error) {
			if (error instanceof ApiError) throw error;
			throw new ApiError(503, "MATIE_CHAT_SAVE_FAILED", "Matie could not confirm saving this reply. Reload this conversation before retrying.");
		}
	}
	async checkpoint(turn: PersonalTurn, reply: string) {
		const now = Date.now();
		const [result] = await this.db.batch([{
			sql: `UPDATE matie_personal_turns SET reply=?,lease_until=?,updated_at=?
				WHERE id=? AND attempt_id=? AND status='running' AND lease_until>?
				AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=? AND writable=1)${this.jobLease ? activeJob : ""}`,
			values: [reply, now + leaseMs, new Date(now).toISOString(), turn.id, turn.attempt_id, now, this.ownerId,
				...(this.jobLease ? [this.jobLease.id, this.jobLease.token] : [])],
		}]);
		if (!result.changes) throw new ApiError(409, "MATIE_CHAT_INTERRUPTED", "This reply is no longer active.");
	}
	async active(turn: PersonalTurn) {
		const now = Date.now();
		const [row] = await this.db.all({
			sql: `SELECT id FROM matie_personal_turns WHERE id=? AND attempt_id=? AND status='running' AND lease_until>?${this.jobLease ? activeJob : ""}`,
			values: [turn.id, turn.attempt_id, now, ...(this.jobLease ? [this.jobLease.id, this.jobLease.token] : [])],
		});
		return Boolean(row);
	}
	async stop(id: string, ignoreMissing = false) {
		const owner = await personalTasteOwner(this.db, this.ownerId);
		if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This copy is read-only.");
		const turn = await this.turn(id);
		if (!turn && ignoreMissing) return;
		if (!turn) throw new ApiError(404, "MATIE_CHAT_NOT_FOUND", "This message is unavailable.");
		if (turn.status === "running" && turn.lease_until > Date.now()) await this.save(turn, turn.reply, "interrupted", { code: "MATIE_CHAT_STOPPED", message: "You stopped this reply. Saved text is kept." });
	}
}
