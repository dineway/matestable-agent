import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { runnerJobSchema, runnerTokenPattern, type RunnerJob } from "@matestable/matie-contracts/model-runner";
import { planReplyFormats, type PlanReplyFormat, type PersonalTextModel } from "../personal/model.ts";
import { JsonReplyStream } from "../model/json-reply.ts";
import { LocalChatGPTPlan } from "./local-plan.ts";
import { boundedPlanJson } from "./oauth.ts";

export type RunnerAccess = { apiBaseUrl: string; token?: string; siteAccess?: { origin: string; token: string } };
const pairSchema = z.object({ token: z.string().regex(runnerTokenPattern), code: z.string(), expiresAt: z.number() });
async function pause(ms: number, signal: AbortSignal) {
 signal.throwIfAborted();
 await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
  const stop = () => { clearTimeout(timer); signal.removeEventListener("abort", stop); reject(signal.reason); };
  signal.addEventListener("abort", stop, { once: true });
 });
}
export class LocalRunnerTransport {
 private base: URL;
 constructor(private access: RunnerAccess, private options: { fetch?: typeof fetch; allowLocalHttp?: boolean } = {}) {
  this.base = new URL(access.apiBaseUrl.replace(/\/$/, "") + "/");
  const local = options.allowLocalHttp && this.base.protocol === "http:" && this.base.hostname === "127.0.0.1";
  if ((!local && this.base.protocol !== "https:") || this.base.username || this.base.password || this.base.search || this.base.hash || !/^\/[a-zA-Z0-9/_-]+\/$/.test(this.base.pathname))
   throw new ApiError(400, "MATIE_RUNNER_ADDRESS_INVALID", "Use this Site's HTTPS Matie API address without credentials or query parameters.");
  if (access.siteAccess && access.siteAccess.origin !== this.base.origin) throw new ApiError(403, "MATIE_RUNNER_SITE_MISMATCH", "This Sites access credential belongs to a different origin. It was not sent.");
  if (access.siteAccess && (!access.siteAccess.token || access.siteAccess.token.length > 20_000 || /[^\x21-\x7e]/.test(access.siteAccess.token)))
   throw new ApiError(400, "MATIE_RUNNER_SITE_KEY_INVALID", "Use the supported private service credential for this Site.");
  if (access.token && !runnerTokenPattern.test(access.token)) throw new ApiError(400, "MATIE_RUNNER_KEY_INVALID", "Use a model-runner connection approved in this Site.");
 }
 async call<T>(operation: "pair/start" | "pair/poll" | "runner/pulse" | "runner/claim" | "runner/publish", input: unknown, signal?: AbortSignal, waitForWork = false): Promise<T> {
  const url = new URL(`codex/${operation}`, this.base), headers = new Headers({ "Content-Type": "application/json", Accept: "application/json", "Matie-API-Version": "1" });
  if (operation === "runner/claim" && waitForWork) headers.set("Prefer", "wait=4");
  if (this.access.siteAccess) headers.set("OAI-Sites-Authorization", `Bearer ${this.access.siteAccess.token}`);
  if (this.access.token) headers.set("Matie-Runner-Key", this.access.token);
  let response;
  try { response = await (this.options.fetch ?? fetch)(url, { method: "POST", headers, redirect: "manual", body: JSON.stringify(input), signal: AbortSignal.any([AbortSignal.timeout(10_000), ...(signal ? [signal] : [])]) }); }
  catch { throw new ApiError(503, "MATIE_RUNNER_SITE_UNAVAILABLE", "This Site could not be reached. Check its address and private service access."); }
  if (response.status >= 300 && response.status < 400 || !response.headers.get("Content-Type")?.includes("application/json")) {
   await response.body?.cancel(); throw new ApiError(401, "MATIE_RUNNER_SITE_ACCESS_REQUIRED", "This Site requires its own supported service access or is unavailable. Keep its audience private; do not use a browser cookie or model token.");
  }
  let data;
  try { data = await boundedPlanJson(response, operation === "runner/claim" ? 13_000_000 : 350_000); } catch { throw new ApiError(502, "MATIE_RUNNER_RESPONSE_INVALID", "The Site returned an unreadable model-task response."); }
  if (!response.ok) {
   const code = typeof data.error === "string" && /^MATIE_RUNNER_[A-Z0-9_]{1,60}$/.test(data.error) ? data.error : "MATIE_RUNNER_REQUEST_FAILED";
   if (code === "MATIE_RUNNER_AUTH_REQUIRED") throw new ApiError(response.status, code, "This computer is no longer connected. Pair it again in your Playground to resume.");
   throw new ApiError(response.status, code, code === "MATIE_RUNNER_JOB_CLOSED" ? "This model task stopped or changed. Cancel stale local work." : "The Site could not finish this model-connection request. Check its connection status before retrying.");
  }
  return data as T;
 }
 async pair(label: string, present: (details: { code: string; expiresAt: number }) => void | Promise<void>, signal: AbortSignal) {
  const pending = pairSchema.parse(await this.call("pair/start", { label }, signal));
  await present({ code: pending.code, expiresAt: pending.expiresAt });
  while (Date.now() < pending.expiresAt) {
   const result = await this.call<{ state: "pending" | "approved"; connectionId?: string }>("pair/poll", { token: pending.token }, signal);
   if (result.state === "approved" && z.string().uuid().safeParse(result.connectionId).success) return { token: pending.token, connectionId: result.connectionId! };
   if (result.state !== "pending") throw new ApiError(502, "MATIE_RUNNER_PAIR_INVALID", "The Site returned an unexpected connection result.");
   await pause(2000, signal);
  }
  throw new ApiError(410, "MATIE_RUNNER_PAIR_CLOSED", "The connection code expired. Start a new local connection request.");
 }
}

export type RunnerModelProvider = Pick<LocalChatGPTPlan, "status" | "models" | "model">;

// Coalesce deltas during an upload. Only one sequence can be in flight, and a
// pause in generation must not strand the last partial reply on the computer.
function streamSnapshots(send: () => Promise<unknown>, cancel: AbortController, format?: PlanReplyFormat) {
 const prefix = format && new JsonReplyStream(240_000, 60_000);
 let timer: ReturnType<typeof setTimeout> | undefined;
 let pending: Promise<void> | undefined;
 let dirty = false, closed = false, nextAt = 0, count = 0;
 function schedule() {
  if (closed || pending || timer || !dirty || cancel.signal.aborted) return;
  timer = setTimeout(() => {
   timer = undefined;
   if (cancel.signal.aborted) return;
   dirty = false;
   count++;
   nextAt = Date.now() + (count <= 8 ? 60 : count <= 32 ? 180 : 400);
   pending = send().then(() => {
    pending = undefined;
    schedule();
   }, reason => cancel.abort(reason));
  }, Math.max(0, nextAt - Date.now()));
 }
 return {
  update(text: string, delta: string) {
   // The Markdown reader holds one code point for lookahead. An opening marker
   // and one letter (e.g. "**R") would block the first visible text for a full upload.
   if (!count && text.length < 128) {
    if (prefix) {
     const start = prefix.push(delta).replace(/^(?:\d+\.\s|[\s#*_`>~-])+/u, "");
     if (!/^../su.test(start)) return;
    } else if ('{"reply":"'.startsWith(text.replace(/\s/g, ""))) return;
   }
   dirty = true;
   schedule();
  },
  async finish() {
   closed = true;
   clearTimeout(timer);
   await pending;
   cancel.signal.throwIfAborted();
  },
 };
}

export async function runLocalModelTasks(options: { transport: LocalRunnerTransport; plan: RunnerModelProvider; profileId?: string; signal: AbortSignal; maxJobs?: number; idleMs?: number; heartbeatMs?: number; idleLimitMs?: number }) {
 const initial = await options.plan.status(), profile = initial.profiles.find(item => item.id === (options.profileId ?? initial.activeProfileId));
 if (!profile?.connected || !profile.planUsage) throw new ApiError(401, "MATIE_PLAN_SIGN_IN_REQUIRED", "Continue with ChatGPT and enable plan usage in the local Matie connection first.");
 const models = await options.plan.models(profile.id), session = randomUUID(), stop = new AbortController();
 const signal = AbortSignal.any([options.signal, stop.signal]);
 const active = new Map<RunnerJob, AbortController>();
 const tasks = new Set<Promise<void>>();
 const limit = Math.min(2, options.maxJobs ?? 2);
 let processed = 0, started = 0, idleSince = Date.now();
 const pulse = (available: boolean, job?: RunnerJob) => ({ session, profile: profile.id, label: profile.label, available, models, ...(job ? { job: { id: job.id, lease: job.lease } } : {}) });
 const retrySame = async <T>(operation: "runner/claim" | "runner/publish" | "runner/pulse", input: unknown): Promise<T> => {
  const waitForWork = operation === "runner/claim" && options.idleMs === undefined &&
   (!options.idleLimitMs || options.idleLimitMs - (Date.now() - idleSince) >= 4000);
  for (let attempt = 0; ; attempt++) {
   try { return await options.transport.call<T>(operation, input, signal, waitForWork); }
   catch (error) {
    if (!(error instanceof ApiError) || error.status < 500 || signal.aborted) throw error;
    // A brief network drop while idle should not leave a paired computer offline.
    // Never replay generation or extend retries for a job with a live lease.
    const idle = operation !== "runner/publish" && !tasks.size && error.code === "MATIE_RUNNER_SITE_UNAVAILABLE";
    const delay = (idle ? [200, 600, 1500, 3000] : [200])[attempt];
    if (delay === undefined) throw error;
    await pause(delay, signal);
   }
  }
 };
 await retrySame("runner/pulse", pulse(true));
 const heartbeat = (async () => {
  try {
   while (!signal.aborted) {
    await pause(options.heartbeatMs ?? 5000, signal);
    const current = (await options.plan.status()).profiles.find(item => item.id === profile.id);
    if (!current?.connected || !current.planUsage) throw new ApiError(401, "MATIE_PLAN_SIGN_IN_REQUIRED", "The local ChatGPT connection was disconnected. Sign in before accepting more tasks.");
    if (!active.size) await retrySame("runner/pulse", pulse(true));
    else await Promise.all([...active].map(async ([job, cancel]) => {
     try { await retrySame("runner/pulse", pulse(true, job)); }
     catch (error) {
      if (!(error instanceof ApiError && error.code === "MATIE_RUNNER_JOB_CLOSED")) throw error;
      if (active.has(job)) cancel.abort(error);
     }
    }));
   }
  } catch (error) { if (!signal.aborted) stop.abort(error); }
 })();
 const execute = async (job: RunnerJob, replyFormat?: PlanReplyFormat) => {
  const cancel = new AbortController();
  active.set(job, cancel);
  let text = "", sequence = 0;
  const publish = (state: "running" | "completed" | "failed", error?: { code: string; message: string }) => retrySame("runner/publish", { session, id: job.id, lease: job.lease, sequence: ++sequence, text, state, ...(error ? { error } : {}) });
  try {
   if (!models.some(model => model.id === job.model)) throw new ApiError(409, "MATIE_RUNNER_MODEL_UNAVAILABLE", "The Site selected a model outside this connection's offered catalogue.");
   const remaining = job.deadline - Date.now();
   if (remaining <= 0) throw new ApiError(409, "MATIE_RUNNER_JOB_CLOSED", "This prepared model task expired before execution.");
   const jobSignal = AbortSignal.any([signal, cancel.signal, AbortSignal.timeout(Math.min(remaining, 110_000))]);
   const model: PersonalTextModel = options.plan.model(job.model, profile.id, replyFormat);
   const snapshots = streamSnapshots(() => publish("running"), cancel, replyFormat);
   try {
    for await (const delta of model(job.request, jobSignal)) {
     jobSignal.throwIfAborted();
     if (text.length + delta.length > 60_000) throw new ApiError(502, "MATIE_RUNNER_REPLY_TOO_LARGE", "The model reply exceeded this task's output limit.");
     text += delta;
     snapshots.update(text, delta);
    }
   } finally { await snapshots.finish(); }
   jobSignal.throwIfAborted();
   active.delete(job);
   await publish("completed");
   processed++;
  } catch (failure) {
   active.delete(job);
   if (signal.aborted) throw failure;
   if (failure instanceof ApiError && failure.code === "MATIE_RUNNER_JOB_CLOSED") return;
   // A failed upload has an uncertain sequence. Never skip it or restart inference.
   if (cancel.signal.aborted) throw cancel.signal.reason;
   const error = failure instanceof ApiError ? { code: failure.code, message: failure.message.slice(0, 400) } : { code: "MATIE_RUNNER_MODEL_FAILED", message: "The local model could not finish. Its previous attempt may have used allowance; retry when connected." };
   try { await publish("failed", error); }
   catch (closed) { if (!(closed instanceof ApiError && closed.code === "MATIE_RUNNER_JOB_CLOSED")) throw closed; }
   if (options.maxJobs === 1) throw failure;
  }
 };
 try {
  while (!signal.aborted && (tasks.size || started < (options.maxJobs ?? Infinity))) {
   if (tasks.size >= limit || started >= (options.maxJobs ?? Infinity)) { await Promise.race(tasks); continue; }
   const requested = Date.now();
   if (!tasks.size && options.idleLimitMs && requested - idleSince >= options.idleLimitMs) break;
   const claim = randomUUID(), result = await retrySame<{ job: unknown; replyFormat?: unknown }>("runner/claim", { session, claim });
   if (!result.job) {
    // Older Sites answer empty claims immediately. Keep their idle request rate bounded.
    const interval = options.idleMs ?? (Date.now() - idleSince < 15_000 ? 500 : 2000);
    const next = !tasks.size && options.idleLimitMs ? Math.min(requested + interval, idleSince + options.idleLimitMs) : requested + interval;
    const remaining = next - Date.now();
    if (remaining > 0) await pause(remaining, signal);
    continue;
   }
   started++;
   const replyFormat = z.enum(planReplyFormats).safeParse(result.replyFormat);
   const task = execute(runnerJobSchema.parse(result.job), replyFormat.data).catch(error => { if (!signal.aborted) stop.abort(error); })
    .finally(() => { tasks.delete(task); idleSince = Date.now(); });
   tasks.add(task);
  }
  signal.throwIfAborted();
  return { processed };
 } catch (error) {
  if (options.signal.aborted) return { processed };
  throw stop.signal.reason ?? error;
 } finally {
  stop.abort();
  await Promise.all([...tasks, heartbeat]);
  try { await options.transport.call("runner/pulse", pulse(false)); } catch { /* Offline status expires even when the Site cannot be reached. */ }
 }
}
