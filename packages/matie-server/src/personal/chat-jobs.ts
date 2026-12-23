import { pendingFiles, turnSources, queuedFileNames } from "./chat-files.js";
import { requireActiveConversation } from "./chat-preferences.js";
import { branchConflict, selectedBranchGuard, touchPersonalBranch, personalBranchCommand, personalBranchWrite, personalTranscriptTables } from "../chat/branches.js";
import { randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { chatEventSchema, chatInput, type PersonalChatJob, type PersonalChatInput } from "@matestable/matie-contracts/chat";
import { sseData } from "@matestable/matie-contracts/stream";
import { personalChat, type PersonalChatContextOptions } from "./chat.ts";
import { PersonalChatStore, visibleTurn, type PersonalTurn } from "./chat-store.ts";
import type { PersonalDatabase } from "./database.ts";
import { personalTasteOwner } from "./taste-store.ts";

type JobState = PersonalChatJob["state"];
type Job = { id: string; chat_id: string; owner_id: string; payload_json: string; state: JobState; lease_id: string | null; partials_json: string; created_at: string; sequence: number };
type JobResult = { ack: true } | { retryAfter: number };
export type ChatJobQueue = { send(message: { id: string }): Promise<unknown> };
const activeStates = "'queued','running','waiting'";
const blockingStates = `${activeStates},'failed','stopped'`;
const writableOwner = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=? AND writable=1)";
const leaseDuration = 180_000;
const offlineErrors = new Set(["MATIE_RUNNER_OFFLINE", "MATIE_RUNNER_INTERRUPTED", "MATIE_RUNNER_BUSY"]);

function parseInput(input: unknown) {
	const parsed = chatInput.safeParse(input);
	if (!parsed.success) throw new ApiError(400, "MATIE_CHAT_INPUT_INVALID", "Write a message of up to 8,000 characters.");
	return parsed.data;
}

async function wake(queue: ChatJobQueue, id: string) {
	try { await queue.send({ id }); }
	catch { console.warn("[matie-personal-chat] Delivery will retry from storage", { id }); }
}

export class PersonalChatJobs {
	constructor(private db: PersonalDatabase, private ownerId: string, private queue: ChatJobQueue) {}

	async accept(input: unknown) {
		const value = parseInput(input);
		const owner = await personalTasteOwner(this.db, this.ownerId);
		if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This copy is read-only.");
		const { chatId, requestId, ...payload } = value;
		await requireActiveConversation(this.db,chatId);
		const encoded = JSON.stringify({ ...payload, retry: false });
		const existing = (await this.db.all<Job>({ sql: "SELECT * FROM matie_personal_chat_jobs WHERE id=? AND owner_id=?", values: [requestId, this.ownerId] }))[0];
		if (existing && (existing.chat_id !== chatId || existing.payload_json !== encoded))
			throw new ApiError(409, "MATIE_CHAT_REQUEST_REUSED", "That message was already saved with different content.");
		if (value.retry) {
			if (existing?.state === "failed") await this.action(chatId, requestId, "retry");
			else if (!existing) throw new ApiError(404, "MATIE_CHAT_NOT_FOUND", "This reply is unavailable.");
			return { chatId, requestId };
		}
		if (!existing) {
   await pendingFiles(this.db,value);
   const command = personalBranchCommand(value);
   const fork = command ? await personalBranchWrite(this.db,this.ownerId,chatId,command) : null;
   const selected = fork?.guard ?? (value.branchRevision !== undefined ? selectedBranchGuard("personal",chatId,value.branchRevision) : null);
   const guard = selected ? " AND " + selected.sql : "";
   const values = selected?.values ?? [];
			const now = Date.now(), at = new Date(now).toISOString();
			const savedBatch = await this.db.batch([...(fork?.statements ?? []),
				{ sql: `INSERT INTO matie_personal_chats(id,title,created_at,updated_at) SELECT ?,?,?,? WHERE ${writableOwner}${guard}
					AND NOT EXISTS (SELECT 1 FROM matie_personal_chat_jobs WHERE id=?)
					ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at`,
					values: [chatId, value.text.slice(0, 70), at, at, this.ownerId,...values, requestId] },
				{ sql: `INSERT INTO matie_personal_chat_jobs(id,chat_id,owner_id,payload_json,state,available_at,created_at)
					SELECT ?,?,?,?,'queued',?,? WHERE ${writableOwner}${guard} ON CONFLICT(id) DO NOTHING`,
					values: [requestId, chatId, this.ownerId, encoded, now, at, this.ownerId,...values] },
    ...(fork ? [touchPersonalBranch(this.ownerId,fork.guard)] : []),
			]);
   if (fork && !savedBatch[0].changes) throw branchConflict();
			const [saved] = await this.db.all<Job>({ sql: "SELECT * FROM matie_personal_chat_jobs WHERE id=? AND owner_id=?", values: [requestId, this.ownerId] });
			if (!saved || saved.chat_id !== chatId || saved.payload_json !== encoded)
				throw new ApiError(409, "MATIE_CHAT_CHANGED", "Matie changed before saving this message. Your draft is kept.");
		}
		await wake(this.queue, requestId);
		return { chatId, requestId };
	}

	async action(chatId: string, id: string, action: "stop" | "resume" | "withdraw" | "retry" | "skip") {
		await personalTasteOwner(this.db, this.ownerId);
		const updates = {
			stop: ["stopped", activeStates],
			resume: ["skipped", "'stopped'"],
			withdraw: ["withdrawn", "'queued'"],
			retry: ["queued", "'failed'"],
			skip: ["skipped", "'failed'"],
		} as const;
		const [state, allowed] = updates[action];
		const [result] = await this.db.batch([{
			sql: `UPDATE matie_personal_chat_jobs SET state=?,lease_id=NULL,lease_until=0,available_at=?
				WHERE id=? AND chat_id=? AND owner_id=? AND state IN (${allowed}) AND ${writableOwner}`,
			values: [state, Date.now(), id, chatId, this.ownerId, this.ownerId],
		}]);
		if (!result.changes) throw new ApiError(409, "MATIE_CHAT_CHANGED", "That reply already changed. Reopen the conversation for its current state.");
		if (action === "stop") await new PersonalChatStore(this.db, this.ownerId).stop(id, true);
		if (action === "retry") await wake(this.queue, id);
		if (action === "resume" || action === "skip") await this.wakeNext(chatId);
	}

	async rows(chatId: string): Promise<PersonalChatJob[]> {
		const owner = await personalTasteOwner(this.db, this.ownerId);
		const tables = await personalTranscriptTables(this.db);
		const jobs = await this.db.all<Job>({ sql: `SELECT * FROM ${tables.jobs} WHERE chat_id=? AND owner_id=?
			AND state<>'withdrawn' ORDER BY sequence DESC LIMIT 30`, values: [chatId, this.ownerId] });
		const turns = await this.db.all<PersonalTurn>({ sql: `SELECT turn.* FROM ${tables.turns} turn
			INNER JOIN ${tables.jobs} job ON job.id=turn.id
			WHERE job.chat_id=? AND job.owner_id=? ORDER BY job.sequence DESC LIMIT 30`, values: [chatId, this.ownerId] });
  const ids=turns.map(row=>row.id);
  const inputs = new Map(jobs.map(job => [job.id, JSON.parse(job.payload_json) as PersonalChatInput]));
  const pending = jobs.filter(job => !ids.includes(job.id) && inputs.get(job.id)?.attachmentIds?.length).map(job => job.id);
  const [sources,names]=await Promise.all([turnSources(this.db,ids),queuedFileNames(this.db,pending)]);
		const byId = new Map(turns.map(turn => [turn.id, { ...visibleTurn(turn, Boolean(owner.writable)), ...sources.get(turn.id), replyKey: `${turn.id}:${turn.attempt_id}` }]));
		return jobs.reverse().map(job => {
			const input = inputs.get(job.id)!;
			return { id: job.id, state: job.state, prompt: input.text, ...(names.has(job.id) ? {pendingFiles:names.get(job.id)} : {}), createdAt: job.created_at,
				partials: JSON.parse(job.partials_json) as string[], turn: byId.get(job.id) ?? null };
		});
	}

	private async wakeNext(chatId: string) {
		const [next] = await this.db.all<{ id: string; state: JobState }>({ sql: `SELECT id,state FROM matie_personal_chat_jobs
			WHERE chat_id=? AND owner_id=? AND state IN (${blockingStates}) ORDER BY sequence LIMIT 1`, values: [chatId, this.ownerId] });
		if (next?.state === "queued" || next?.state === "waiting") await wake(this.queue, next.id);
	}
}

export async function redeliverPersonalChatJobs(db: PersonalDatabase, queue: ChatJobQueue) {
	const now = Date.now();
	const jobs = await db.all<{ id: string }>({
		sql: `SELECT id FROM matie_personal_chat_jobs job WHERE ((state IN ('queued','waiting') AND available_at<=?)
			OR (state='running' AND lease_until<=?))
			AND NOT EXISTS (SELECT 1 FROM matie_personal_chat_jobs older WHERE older.chat_id=job.chat_id AND older.sequence<job.sequence AND older.state IN (${blockingStates}))
			ORDER BY available_at LIMIT 25`,
		values: [now, now],
	});
	await Promise.all(jobs.map(job => queue.send({ id: job.id })));
}

export async function personalChatForJob(db: PersonalDatabase, id: string) {
	const [job] = await db.all<{ chat_id: string }>({ sql: "SELECT chat_id FROM matie_personal_chat_jobs WHERE id=?", values: [id] });
	return job?.chat_id;
}

export async function nextPersonalChatJob(db: PersonalDatabase, chatId: string) {
	const [job] = await db.all<{ id: string; state: JobState; ready_at: number }>({
		sql: `SELECT id,state,CASE WHEN state='running' THEN lease_until ELSE available_at END AS ready_at
			FROM matie_personal_chat_jobs WHERE chat_id=? AND state IN (${blockingStates}) ORDER BY sequence LIMIT 1`,
		values: [chatId],
	});
	if (!job || job.state === "failed" || job.state === "stopped") return;
	return { id: job.id, readyAt: job.ready_at };
}

export async function runPersonalChatJob(db: PersonalDatabase, id: string, queue: ChatJobQueue, options: Omit<PersonalChatContextOptions, "db" | "userId" | "jobLease">): Promise<JobResult> {
	const token = randomUUID(), now = Date.now();
	const [claim] = await db.batch([{
		sql: `UPDATE matie_personal_chat_jobs AS job SET state='running',lease_id=?,lease_until=?
			WHERE id=? AND ((state IN ('queued','waiting') AND available_at<=?) OR (state='running' AND lease_until<=?))
			AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=job.owner_id AND writable=1)
			AND NOT EXISTS(SELECT 1 FROM matie_personal_chat_jobs older WHERE older.chat_id=job.chat_id AND older.sequence<job.sequence AND older.state IN (${blockingStates}))`,
		values: [token, now + leaseDuration, id, now, now],
	}]);
	if (!claim.changes) return { ack: true };
	const [job] = await db.all<Job>({ sql: "SELECT * FROM matie_personal_chat_jobs WHERE id=? AND lease_id=?", values: [id, token] });
	if (!job) return { ack: true };
	const [previous] = await db.all<PersonalTurn>({ sql: "SELECT * FROM matie_personal_turns WHERE id=? AND chat_id=?", values: [id, job.chat_id] });
	if (previous?.status === "running" && previous.lease_until > now) {
		await db.batch([{ sql: "UPDATE matie_personal_chat_jobs SET state='waiting',lease_id=NULL,lease_until=0,available_at=? WHERE id=? AND lease_id=?",
			values: [previous.lease_until, id, token] }]);
		return { retryAfter: Math.max(1, Math.ceil((previous.lease_until - now) / 1000)) };
	}
	if (previous?.reply && previous.status !== "completed") {
		const partials: string[] = JSON.parse(job.partials_json);
		if (partials.at(-1) !== previous.reply) await db.batch([{ sql: "UPDATE matie_personal_chat_jobs SET partials_json=? WHERE id=? AND lease_id=?",
			values: [JSON.stringify([...partials, previous.reply]), id, token] }]);
	}
	const signal = new AbortController();
	let checking = false;
	const timer = setInterval(async () => {
		if (checking) return;
		checking = true;
		try { if (!(await db.all({ sql: "SELECT id FROM matie_personal_chat_jobs WHERE id=? AND lease_id=? AND state='running'", values: [id, token] })).length) signal.abort(); }
		catch { signal.abort(); }
		finally { checking = false; }
	}, 750);
	let result = previous?.status === "completed" ? visibleTurn(previous, true) : undefined;
	let code: string | undefined;
	try {
		if (!result) {
			const response = await personalChat(new Request("https://matie.invalid/chat", { signal: signal.signal }),
				{ ...JSON.parse(job.payload_json), chatId: job.chat_id, requestId: id, retry: Boolean(previous) },
				{ ...options, db, userId: job.owner_id, jobLease: { id, token } });
			if (response.body) for await (const data of sseData(response.body, signal.signal)) {
				const event = chatEventSchema.parse(JSON.parse(data));
				if (event.type === "done") result = event.turn;
			}
		}
		code = result?.error_code ?? undefined;
	} catch (error) {
		if (error instanceof ApiError) code = error.code;
	} finally { clearInterval(timer); }
	const retry = Boolean(code && (offlineErrors.has(code) || code === "MATIE_CHAT_CHANGED" || code === "MATIE_CHAT_BUSY"));
	const state: JobState = result?.status === "completed" ? "completed" : retry ? "waiting" : "failed";
	const [saved] = await db.batch([{ sql: "UPDATE matie_personal_chat_jobs SET state=?,lease_id=NULL,lease_until=0,available_at=? WHERE id=? AND lease_id=?",
		values: [state, Date.now() + (retry ? 15_000 : 0), id, token] }]);
	if (!saved.changes) return { ack: true };
	if (state === "completed") {
		const [next] = await db.all<{ id: string }>({ sql: "SELECT id FROM matie_personal_chat_jobs WHERE chat_id=? AND owner_id=? AND state='queued' ORDER BY sequence LIMIT 1",
			values: [job.chat_id, job.owner_id] });
		if (next) await wake(queue, next.id);
	}
	return retry ? { retryAfter: 15 } : { ack: true };
}
