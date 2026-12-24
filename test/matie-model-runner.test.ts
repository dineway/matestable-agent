import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { PersonalModelRunner } from "@matestable/matie-server-sdk/model/runner";
import { PersonalSettingsStore } from "@matestable/matie-server-sdk/settings";
import { PersonalTasteMaintenance } from "@matestable/matie-server-sdk/maintenance";
import { PersonalMaintenanceKeys } from "@matestable/matie-server-sdk/maintenance/keys";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMatieFixture } from "./helpers/personal-matie.ts";

const request = { instructions: "Use only culinary evidence.", messages: [{ role: "user" as const, content: "Balance acidity and richness." }] };
async function fixture() {
 const f = await personalMatieFixture(); let now = Date.now();
 const owner = new PersonalModelRunner(f.db, "site-owner", { now: () => now, pollMs: 1 });
 const pair = await owner.startPair({ label: "Fixture laptop" });
 await owner.decidePair({ code: pair.code, approve: true });
 const paired = await owner.pollPair({ token: pair.token }); assert.equal(paired.state, "approved");
 const id = (paired as { connectionId: string }).connectionId, session = randomUUID(), profile = randomUUID();
 const pulse = { session, profile, label: "Fixture account", available: true, models: [{ id: "fixture-model", name: "Fixture model" }] };
 await owner.pulse(pair.token, pulse);
 const settings = new PersonalSettingsStore(f.db, "site-owner"), current = await settings.read();
 const saved = await settings.save({ ...current, model: { ...current.model, mode: "codex", runnerId: id, model: "fixture-model" } });
 const controller = new AbortController();
 const begin = (scope: "taste" | "game" = "taste") => (async () => { let text = ""; for await (const delta of owner.model(saved.model, scope)(request, controller.signal)) text += delta; return text; })();
 const queued = async () => {
  for (let n = 0; n < 100; n++) { if (f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs WHERE state='queued'").get()!.n) return; await new Promise(resolve => setTimeout(resolve, 1)); }
  throw new Error("Fixture model job was not queued");
 };
 return { ...f, owner, pair, id, session, profile, pulse, settings, model: saved.model, controller, begin, queued, advance: (ms: number) => now += ms };
}

test("a paired computer returning online resumes blocked Taste work without a manual retry", async () => {
 const f = await fixture();
 const work: Promise<unknown>[] = [];
 try {
  const text = "I like citrus in fish dishes.";
  await f.store.remember({ reference: "note:runner", kind: "owner", direct: true, title: "Food note", text }, [{ text, category: "Food & flavour", basis: "statement" }]);
  await f.owner.pulse(f.pair.token, { ...f.pulse, available: false });
  const worker = new PersonalTasteMaintenance(f.db, "site-owner");
  const status = await worker.run({ background: "save", steps: 4 });
  assert.equal(status.error?.code, "MATIE_RUNNER_OFFLINE");
  const overview = async () => (await personalRequest(new Request("https://source.example/api/personal/taste?scope=playground"), {
   db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, defer: job => work.push(job),
  })).json();
  await overview(); assert.equal(work.length, 0);
  await f.owner.pulse(f.pair.token, f.pulse);
  assert.equal((await overview()).workspace.status.state, "pending");
  await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  assert.ok(job);
  await f.owner.publish(f.pair.token, { session: f.session, id: job.id, lease: job.lease, sequence: 1, state: "completed", text: '{"entries":[]}' });
  await Promise.all(work);
  assert.equal((await overview()).workspace.status.state, "current");
  assert.equal(work.length, 1);
  assert.equal((await f.store.read()).memories.length, 1);
 } finally { f.controller.abort(); f.sqlite.close(); }
});

test("structured model requests preserve the local runner wire contract and output instructions", async () => {
 const f = await fixture(); let output: Promise<string> | undefined;
 try {
  const input = { ...request, outputSchema: { name: "fixture", schema: { type: "object", properties: {}, additionalProperties: false } } };
  output = (async () => { let text = ""; for await (const part of f.owner.model(f.model)(input, f.controller.signal)) text += part; return text; })();
  await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  assert.ok(job);
  assert.deepEqual(Object.keys(job.request).sort(), ["instructions", "messages"]);
  assert.deepEqual(job.request.messages, request.messages);
  assert.match(job.request.instructions, /Return JSON matching this output schema:/);
  assert.ok(job.request.instructions.includes(JSON.stringify(input.outputSchema.schema)));
  await f.owner.publish(f.pair.token, { session: f.session, id: job.id, lease: job.lease, sequence: 1, state: "completed", text: "{}" });
  assert.equal(await output, "{}");
 } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
});

test("owner-approved pairing grants only model work and revoked pairing cannot be reused", async () => {
 const f = await fixture();
 try {
  const guest = new PersonalModelRunner(f.db, null), stranger = new PersonalModelRunner(f.db, "other-owner");
  await assert.rejects(guest.status(), { code: "MATIE_RUNNER_OWNER_REQUIRED" });
  await assert.rejects(stranger.decidePair({ code: f.pair.code, approve: true }), { code: "TASTE_OWNER_REQUIRED" });
  await assert.rejects(stranger.model(f.model)(request, f.controller.signal).next(), { code: "TASTE_OWNER_REQUIRED" });
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs").get()!.n, 0);
  const context = { db: f.db, userId: null, setupAllowed: false, modelKeyAvailable: false };
  const api = (path: string, body?: unknown, token = f.pair.token) => personalRequest(new Request(`https://source.example/api/personal/${path}`, {
   method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", "Matie-Runner-Key": token }, body: body ? JSON.stringify(body) : undefined,
  }), context);
  for (const path of ["state", "settings", "maintenance/keys", "codex/status"]) assert.equal((await api(path)).status, 401);
  const maintenance = await new PersonalMaintenanceKeys(f.db, "site-owner").create("Fixture maintenance");
  assert.equal((await api("codex/runner/claim", { session: f.session, claim: randomUUID() }, maintenance.token)).status, 401);
  await f.owner.revoke(f.id);
  await assert.rejects(f.owner.pulse(f.pair.token, f.pulse), { code: "MATIE_RUNNER_AUTH_REQUIRED" });
  await assert.rejects(f.owner.pollPair({ token: f.pair.token }), { code: "MATIE_RUNNER_PAIR_CLOSED" });
  await assert.rejects(f.owner.decidePair({ code: f.pair.code, approve: true }), { code: "MATIE_RUNNER_PAIR_UNAVAILABLE" });
 } finally { f.controller.abort(); f.sqlite.close(); }
});

test("prepared context streams through a single claim and duplicate completion survives reply cleanup", async () => {
 const f = await fixture(); let output: Promise<string> | undefined;
 try {
  output = f.begin(); await f.queued();
  const claim = randomUUID();
  const [one, two] = await Promise.all([f.owner.claim(f.pair.token, { session: f.session, claim }), f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() })]);
  assert.equal([one.job, two.job].filter(Boolean).length, 1);
  const job = one.job ?? two.job!; assert.deepEqual(job.request, request);
  assert.doesNotMatch(JSON.stringify(job), /owner_id|token_hash|apiKey|hostHistory/);
  assert.equal((await f.owner.claim(f.pair.token, { session: f.session, claim: job.lease })).job?.id, job.id);
  await f.owner.publish(f.pair.token, { session: f.session, id: job.id, lease: job.lease, sequence: 1, state: "running", text: "Balanced " });
  const done = { session: f.session, id: job.id, lease: job.lease, sequence: 2, state: "completed", text: "Balanced flavours." };
  await f.owner.publish(f.pair.token, done); assert.equal(await output, "Balanced flavours.");
  const row = f.sqlite.prepare("SELECT request_json,reply FROM matie_model_jobs WHERE id=?").get(job.id)!;
  assert.equal(row.request_json, null); assert.equal(row.reply, "");
  assert.equal((await f.owner.publish(f.pair.token, done)).saved, true);
  await assert.rejects(f.owner.publish(f.pair.token, { ...done, text: "Changed result" }), { code: "MATIE_RUNNER_JOB_CLOSED" });
  assert.equal((await f.owner.status()).connections[0].completedAt !== null, true);
 } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
});

test("a waiting claim can be cancelled and progress wakes a reader with a long fallback interval", { timeout: 5000 }, async () => {
 const f = await fixture();
 const args = () => ({ session: f.session, claim: randomUUID() });
 const idle = new AbortController();
 const owner = new PersonalModelRunner(f.db, "site-owner", { pollMs: 60_000 });
 const output = owner.model(f.model)(request, AbortSignal.timeout(3000));
 try {
  const waiting = f.owner.claim(f.pair.token, args(), idle.signal);
  await wait(10);
  idle.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  assert.equal((await f.owner.claim(f.pair.token, args())).job, null);
  const next = f.owner.claim(f.pair.token, args(), f.controller.signal);
  await wait(10);
  const first = output.next(), { job } = await next;
  assert.ok(job);
  const attempt = { session: f.session, id: job.id, lease: job.lease };
  await f.owner.publish(f.pair.token, { ...attempt, sequence: 1, state: "running", text: "Warm" });
  assert.equal((await first).value, "Warm");
  const second = output.next();
  await wait(10);
  await f.owner.publish(f.pair.token, { ...attempt, sequence: 2, state: "completed", text: "Warm rice" });
  assert.equal((await second).value, " rice");
  assert.ok((await output.next()).done);
 } finally { idle.abort(); f.controller.abort(); await output.return(undefined).catch(() => {}); f.sqlite.close(); }
});

test("a reply committed on another worker arrives without a local notification", { timeout: 5000 }, async () => {
 const f = await fixture();
 const owner = new PersonalModelRunner(f.db, "site-owner");
 const output = owner.model(f.model)(request, AbortSignal.timeout(3000));
 try {
  const first = output.next();
  await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  assert.ok(job);
  f.sqlite.prepare("UPDATE matie_model_jobs SET reply=?, sequence=1, state='completed' WHERE id=?").run("Fresh soup", job.id);
  assert.equal((await first).value, "Fresh soup");
  assert.ok((await output.next()).done);
 } finally { f.controller.abort(); await output.return(undefined).catch(() => {}); f.sqlite.close(); }
});

test("a changed model is not queued, and a lost claim is replayed ahead of other jobs", async () => {
 const f = await fixture(); const pending: Array<Promise<string>> = [];
 try {
  const stale = f.owner.model({ ...f.model, model: "unlisted" })(request, f.controller.signal);
  await assert.rejects(stale.next(), { code: "MATIE_RUNNER_MODEL_UNAVAILABLE" });
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs").get()!.n, 0);
  pending.push(f.begin()); await f.queued();
  const claim = { session: f.session, claim: randomUUID() };
  const first = await f.owner.claim(f.pair.token, claim);
  pending.push(f.begin()); await f.queued();
  assert.deepEqual(await f.owner.claim(f.pair.token, claim), first);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs WHERE state='queued'").get()!.n, 1);
 } finally { f.controller.abort(); await Promise.allSettled(pending); f.sqlite.close(); }
});

test("an upload checks the exact paired computer in the write, even with a matching session and lease", async () => {
 const f = await fixture(); let output: Promise<string> | undefined;
 try {
  const another = await f.owner.startPair({ label: "Second computer" });
  await f.owner.decidePair({ code: another.code, approve: true });
  await f.owner.pulse(another.token, f.pulse);
  output = f.begin(); await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  const packet = { session: f.session, id: job!.id, lease: job!.lease, sequence: 1, state: "running", text: "Rice" };
  await assert.rejects(f.owner.publish(another.token, packet), { code: "MATIE_RUNNER_JOB_CLOSED" });
  assert.equal(f.sqlite.prepare("SELECT sequence FROM matie_model_jobs WHERE id=?").get(job!.id)!.sequence, 0);
  const runner = new PersonalModelRunner({
   all: async () => { throw new Error("A valid prefix should not require a separate read"); }, batch: f.db.batch,
  }, null);
  await runner.publish(f.pair.token, packet);
  await f.owner.publish(f.pair.token, { ...packet, sequence: 2, state: "completed", text: "Rice and egg" });
  assert.equal(await output, "Rice and egg");
 } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
});

test("revocation stops pending work and stale results", async () => {
 const f = await fixture(); let output: Promise<string> | undefined;
 try {
  output = f.begin(); const failed = assert.rejects(output, { code: "MATIE_RUNNER_JOB_CLOSED" }); await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  await f.owner.revoke(f.id); await failed;
  await assert.rejects(f.owner.publish(f.pair.token, { session: f.session, id: job!.id, lease: job!.lease, sequence: 1, state: "completed", text: "stale" }), { code: "MATIE_RUNNER_AUTH_REQUIRED" });
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs WHERE request_json IS NOT NULL").get()!.n, 0);
 } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
});

test("a stopped caller cannot be resumed by another runner and read-only Taste does not stop game text", async () => {
 const f = await fixture(); let output: Promise<string> | undefined;
 try {
  output = f.begin(); const failed = assert.rejects(output); await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  f.controller.abort(); await failed;
  await assert.rejects(f.owner.publish(f.pair.token, { session: f.session, id: job!.id, lease: job!.lease, sequence: 1, state: "completed", text: "late" }), { code: "MATIE_RUNNER_JOB_CLOSED" });
  f.sqlite.exec("UPDATE matie_personal_instance SET writable=0");
  const readOnly = f.owner.model(f.model)(request, new AbortController().signal);
  await assert.rejects(async () => { for await (const text of readOnly) void text; }, { code: "MATIE_RUNNER_JOB_CLOSED" });
  const game = (async () => { let text = ""; for await (const part of f.owner.model(f.model, "game")(request, new AbortController().signal)) text += part; return text; })();
  await f.queued(); const next = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  await f.owner.publish(f.pair.token, { session: f.session, id: next.job!.id, lease: next.job!.lease, sequence: 1, state: "completed", text: "A fictional journey." });
  assert.equal(await game, "A fictional journey.");
 } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
});

test("offline runners do not queue work and an expired lease requires a new explicit model attempt", async () => {
 const f = await fixture(); let output: Promise<string> | undefined;
 try {
  f.advance(21_000); await assert.rejects(f.begin(), { code: "MATIE_RUNNER_OFFLINE" });
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs").get()!.n, 0);
  await f.owner.pulse(f.pair.token, f.pulse); output = f.begin(); const failed = assert.rejects(output); await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  f.advance(16_000); await f.owner.pulse(f.pair.token, f.pulse);
  assert.equal((await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() })).job, null);
  await failed;
  await assert.rejects(f.owner.publish(f.pair.token, { session: f.session, id: job!.id, lease: job!.lease, sequence: 1, state: "completed", text: "late" }), { code: "MATIE_RUNNER_JOB_CLOSED" });
 } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
});

test("a graceful runner disconnect interrupts a streaming reply and the connection can serve a new attempt", async () => {
 const f = await fixture();
 const response = f.owner.model(f.model)(request, f.controller.signal);
 let replacement: Promise<string> | undefined;
 try {
  const firstText = response.next(); await f.queued();
  const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
  assert.ok(job);
  const attempt = { session: f.session, id: job.id, lease: job.lease };
  await f.owner.publish(f.pair.token, { ...attempt, sequence: 1, state: "running", text: "A first passage" });
  assert.deepEqual(await firstText, { done: false, value: "A first passage" });
  await f.owner.pulse(f.pair.token, { ...f.pulse, available: false, job: { id: job.id, lease: job.lease } });
  await assert.rejects(response.next(), { code: "MATIE_RUNNER_INTERRUPTED" });
  await assert.rejects(f.begin(), { code: "MATIE_RUNNER_OFFLINE" });
  await assert.rejects(f.owner.publish(f.pair.token, { ...attempt, sequence: 2, state: "completed", text: "Stale answer" }), { code: "MATIE_RUNNER_JOB_CLOSED" });
  await f.owner.pulse(f.pair.token, f.pulse);
  replacement = f.begin(); await f.queued();
  const next = (await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() })).job;
  assert.ok(next);
  await f.owner.publish(f.pair.token, { session: f.session, id: next.id, lease: next.lease, sequence: 1, state: "completed", text: "A complete replacement" });
  assert.equal(await replacement, "A complete replacement");
 } finally {
  f.controller.abort(); await response.return(undefined).catch(() => {}); await replacement?.catch(() => {}); f.sqlite.close();
 }
});

test("a changed model or account cannot consume or finish the old prepared context", async () => {
 for (const change of ["model", "profile"] as const) {
  const f = await fixture(); let output: Promise<string> | undefined;
  try {
   output = f.begin(); const failed = assert.rejects(output, { code: "MATIE_RUNNER_JOB_CLOSED" }); await f.queued();
   const { job } = await f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() });
   if (change === "model") {
    const current = await f.settings.read(); await f.settings.save({ ...current, model: { ...current.model, model: "different-model" } });
   } else await f.owner.pulse(f.pair.token, { ...f.pulse, profile: randomUUID() });
   await assert.rejects(f.owner.publish(f.pair.token, { session: f.session, id: job!.id, lease: job!.lease, sequence: 1, state: "completed", text: "old account result" }), { code: "MATIE_RUNNER_JOB_CLOSED" });
   await failed;
   assert.equal((await f.owner.claim(f.pair.token, { session: f.session, claim: job!.lease })).job, null);
   assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs WHERE request_json IS NOT NULL").get()!.n, 0);
  } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
 }
});

test("session takeover requires an expired heartbeat and fences the previous process", async () => {
 const f = await fixture(); let output: Promise<string> | undefined;
 try {
  const next = { ...f.pulse, session: randomUUID() };
  await assert.rejects(f.owner.pulse(f.pair.token, next), { code: "MATIE_RUNNER_ALREADY_ONLINE" });
  output = f.begin(); const failed = assert.rejects(output); await f.queued();
  f.advance(21_000); await f.owner.pulse(f.pair.token, next); await failed;
  await assert.rejects(f.owner.claim(f.pair.token, { session: f.session, claim: randomUUID() }), { code: "MATIE_RUNNER_SESSION_CHANGED" });
  assert.equal((await f.owner.claim(f.pair.token, { session: next.session, claim: randomUUID() })).job, null);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs WHERE request_json IS NOT NULL").get()!.n, 0);
 } finally { f.controller.abort(); await output?.catch(() => {}); f.sqlite.close(); }
});
