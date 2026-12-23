import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { sseData } from "@matestable/matie-contracts/stream";
import { LocalRunnerTransport, runLocalModelTasks } from "@matestable/matie-server-sdk/codex/runner";
import { PersonalModelRunner } from "@matestable/matie-server-sdk/model/runner";
import { PersonalSettingsStore } from "@matestable/matie-server-sdk/settings";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMatieFixture } from "./helpers/personal-matie.ts";

async function fixture() {
 const f = await personalMatieFixture(), calls: Array<{ path: string; identity: string | undefined }> = [];
 const context = { db: f.db, userId: null, setupAllowed: false, modelKeyAvailable: false };
 const server = createServer(async (incoming, outgoing) => {
  try {
   const body: Buffer[] = []; for await (const value of incoming) body.push(Buffer.from(value));
   calls.push({ path: incoming.url!, identity: incoming.headers["x-fixture-owner"] as string | undefined });
   if (incoming.headers["oai-sites-authorization"] !== "Bearer fixture-site-access") { outgoing.writeHead(401, { "Content-Type": "text/html" }); outgoing.end("Private Site sign-in required"); return; }
   const request = new Request(`http://127.0.0.1:${(server.address() as { port: number }).port}${incoming.url}`, { method: incoming.method, headers: incoming.headers as HeadersInit, body: body.length ? Buffer.concat(body) : undefined });
   const response = await personalRequest(request, context);
   outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch { outgoing.writeHead(500); outgoing.end(); }
 });
 await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
 const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`, access = { apiBaseUrl: `${origin}/api/personal`, siteAccess: { origin, token: "fixture-site-access" } };
 return { ...f, origin, access, calls, server, close: async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); f.sqlite.close(); } };
}

test("a real outbound HTTP runner pairs, executes the Site's prepared chat and returns a persisted result", async () => {
 const f = await fixture(), controller = new AbortController(); let running: Promise<unknown> | undefined;
 try {
  const owner = new PersonalModelRunner(f.db, "site-owner"), transport = new LocalRunnerTransport(f.access, { allowLocalHttp: true });
  const pairing = await transport.pair("Fixture computer", details => owner.decidePair({ code: details.code, approve: true }).then(() => {}), controller.signal);
  assert.equal((await owner.status()).connections[0].online, false);
  const settings = new PersonalSettingsStore(f.db, "site-owner"), before = await settings.read();
  await settings.save({ ...before, model: { ...before.model, mode: "codex", runnerId: pairing.connectionId, model: "fixture-local-model" } });
  const profile = randomUUID(); let modelCalls = 0;
  const plan = {
   status: async () => ({ activeProfileId: profile, profiles: [{ id: profile, label: "Fixture profile", email: "fixture@example.com", connected: true, planUsage: true }] }),
   models: async () => [{ id: "fixture-local-model", name: "Fixture local model" }],
   model: (model: string, account?: string, format?: string) => async function* (request: { instructions: string; messages: Array<{ role: string; content: string }> }) {
    modelCalls++; assert.equal(model, "fixture-local-model"); assert.equal(account, profile);
    assert.equal(format, "conversation");
    assert.deepEqual(Object.keys(request).sort(), ["instructions", "messages"]);
    assert.match(request.instructions, /independent culinary Taste Agent/); assert.doesNotMatch(JSON.stringify(request), /PROFESSION_SECRET|fixture-site-access|matie-run-/);
    assert.deepEqual(request.messages, [{ role: "user", content: "How should acidity balance a rich soup?" }]);
    yield JSON.stringify({ reply: "Fixture: acidity can balance richness without hiding the soup's flavour.", memories: [], forget: [] });
   },
  };
  let lostCompletionAck = false, lostPulses = 0;
  const retryTransport = new LocalRunnerTransport({ ...f.access, token: pairing.token }, { allowLocalHttp: true, fetch: async (url, init) => {
   const response = await fetch(url, init);
   if (String(url).endsWith("runner/pulse") && lostPulses < 2) {
    lostPulses++; await response.arrayBuffer(); throw new Error("Fixture lost heartbeat acknowledgement");
   }
   if (String(url).endsWith("runner/publish") && JSON.parse(String(init?.body)).state === "completed" && !lostCompletionAck) {
    lostCompletionAck = true; await response.arrayBuffer(); throw new Error("Fixture lost completion acknowledgement");
   }
   return response;
  } });
  running = runLocalModelTasks({ transport: retryTransport, plan, signal: controller.signal, maxJobs: 1, idleMs: 10, heartbeatMs: 100 });
  for (let i = 0; i < 100 && !(await owner.status()).connections[0].online; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal((await owner.status()).connections[0].online, true);
  const id = randomUUID(), chatId = randomUUID();
  const response = await personalRequest(new Request(`${f.origin}/api/personal/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: id, chatId, text: "How should acidity balance a rich soup?" }) }), { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false });
  const stream = await response.text(); assert.equal(response.status, 200); assert.match(stream, /Fixture: acidity/); assert.match(stream, /"status":"completed"/);
  assert.deepEqual(await running, { processed: 1 }); assert.equal(modelCalls, 1); assert.equal(lostPulses, 2); assert.equal(lostCompletionAck, true);
  const saved = f.sqlite.prepare("SELECT status,reply FROM matie_personal_turns WHERE id=?").get(id)!;
  assert.equal(saved.status, "completed"); assert.match(String(saved.reply), /Fixture: acidity/);
  assert.equal((await owner.status()).connections[0].available, false);
  assert.ok(f.calls.every(call => !call.identity));
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs WHERE request_json IS NOT NULL OR reply!=''").get()!.n, 0);
 } finally { controller.abort(); await running?.catch(() => {}); await f.close(); }
});

test("a waiting computer streams a readable prefix before the provider finishes, even with a lost upload acknowledgement", { timeout: 10_000 }, async () => {
 const f = await fixture(), controller = new AbortController();
 const finish = Promise.withResolvers<void>(), firstUpload = Promise.withResolvers<void>();
 const updates: Array<{sequence: number; text: string; state: string}> = [];
 let running: Promise<unknown> | undefined;
 try {
  const owner = new PersonalModelRunner(f.db, "site-owner");
  const pair = await new LocalRunnerTransport(f.access, { allowLocalHttp: true }).pair("Streaming computer",
   details => owner.decidePair({ code: details.code, approve: true }).then(() => {}), controller.signal);
  const settings = new PersonalSettingsStore(f.db, "site-owner"), before = await settings.read();
  await settings.save({ ...before, model: { ...before.model, mode: "codex", runnerId: pair.connectionId, model: "fixture-model" } });
  const profile = randomUUID();
  let claims = 0, calls = 0, uploads = 0, peak = 0;
  const plan = {
   status: async () => ({ activeProfileId: profile, profiles: [{ id: profile, label: "Fixture", email: null, connected: true, planUsage: true }] }),
   models: async () => [{ id: "fixture-model", name: "Fixture" }],
   model: () => async function* () {
    calls++;
    yield '{"'; yield 'reply":"';
    await wait(25);
    yield "**W";
    await wait(25);
    yield "arm rice**";
    await firstUpload.promise;
    yield " with";
    yield " tea";
    await finish.promise;
    yield '.","memories":[],"forget":[]}';
   },
  };
  const transport = new LocalRunnerTransport({ ...f.access, token: pair.token }, { allowLocalHttp: true, fetch: async (url, init) => {
   if (String(url).endsWith("runner/claim")) {
    claims++;
    assert.equal(new Headers(init?.headers).get("Prefer"), "wait=4");
   }
   if (!String(url).endsWith("runner/publish")) return fetch(url, init);
   const { sequence, text, state } = JSON.parse(String(init?.body));
   updates.push({ sequence, text, state });
   peak = Math.max(peak, ++uploads);
   try {
    const result = await fetch(url, init);
    if (updates.length === 1) {
     firstUpload.resolve();
     await result.arrayBuffer();
     throw new Error("Lost partial acknowledgement");
    }
    return result;
   } finally { uploads--; }
  } });
  running = runLocalModelTasks({ transport, plan, signal: controller.signal, maxJobs: 1 });
  for (let i = 0; i < 100 && !f.calls.some(c => c.path.endsWith("/runner/claim")); i++) await wait(5);
  assert.equal(claims, 1);
  const id = randomUUID();
  const response = await personalRequest(new Request(f.origin + "/api/personal/chat", { method: "POST", headers: { "Content-Type": "application/json" },
   body: JSON.stringify({ requestId: id, chatId: randomUUID(), text: "What is a quick lunch?" }) }),
   { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false });
  const stream = sseData(response.body!, AbortSignal.timeout(5000));
  const event = async () => JSON.parse((await stream.next()).value!);
  assert.equal((await event()).type, "saved");
  assert.deepEqual(await event(), { type: "text", text: "**Warm rice**" });
  assert.equal(f.sqlite.prepare("SELECT reply FROM matie_personal_turns WHERE id=?").get(id)!.reply, "**Warm rice**");
  assert.deepEqual(await event(), { type: "text", text: " with tea" });
  assert.equal(f.sqlite.prepare("SELECT reply FROM matie_personal_turns WHERE id=?").get(id)!.reply, "**Warm rice** with tea");
  assert.equal(f.sqlite.prepare("SELECT status FROM matie_personal_turns WHERE id=?").get(id)!.status, "running");
  finish.resolve();
  assert.deepEqual(await event(), { type: "text", text: "." });
  const done = await event();
  assert.equal(done.type, "done");
  assert.equal(done.turn.reply, "**Warm rice** with tea.");
  assert.equal(done.turn.status, "completed");
  assert.ok((await stream.next()).done);
  assert.deepEqual(await running, { processed: 1 });
  assert.equal(peak, 1);
  assert.equal(calls, 1);
  assert.equal(claims, 1);
  assert.deepEqual(updates.map(u => u.sequence), [1, 1, 2, 3]);
  assert.deepEqual(updates[0], updates[1]);
  assert.equal(updates[0].text, '{"reply":"**Warm rice**');
  assert.equal(updates.at(-1)!.state, "completed");
 } finally {
  firstUpload.resolve(); finish.resolve(); controller.abort();
  await running?.catch(() => {}); await f.close();
 }
});

test("the paired runner overlaps model tasks and a failed reply leaves the other running", { timeout: 10_000 }, async () => {
 const f = await fixture(), controller = new AbortController();
 let running: Promise<unknown> | undefined;
 try {
  const owner = new PersonalModelRunner(f.db, "site-owner", { pollMs: 5 });
  const transport = new LocalRunnerTransport(f.access, { allowLocalHttp: true });
  const pair = await transport.pair("Parallel fixture", details => owner.decidePair({ code: details.code, approve: true }).then(() => {}), controller.signal);
  const settings = new PersonalSettingsStore(f.db, "site-owner"), before = await settings.read();
  const saved = await settings.save({ ...before, model: { ...before.model, mode: "codex", runnerId: pair.connectionId, model: "fixture-model" } });
  const profile = randomUUID();
  let active = 0, peak = 0;
  const plan = {
   status: async () => ({ activeProfileId: profile, profiles: [{ id: profile, label: "Fixture", email: null, connected: true, planUsage: true }] }),
   models: async () => [{ id: "fixture-model", name: "Fixture" }],
   model: () => async function* (request: { messages: Array<{ content: string }> }, signal: AbortSignal) {
    peak = Math.max(peak, ++active);
    try {
     while (peak < 2) await wait(5, undefined, { signal });
     if (request.messages[0].content === "First") throw new Error("Fixture model failure");
     await wait(80, undefined, { signal });
     yield "Second reply completed";
    } finally { active--; }
   },
  };
  running = runLocalModelTasks({ transport: new LocalRunnerTransport({ ...f.access, token: pair.token }, { allowLocalHttp: true }),
   plan, signal: controller.signal, maxJobs: 2, idleMs: 5, heartbeatMs: 30 });
  for (let n = 0; n < 100 && !(await owner.status()).connections[0].online; n++) await wait(5);
  const until = AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]);
  const read = async (content: string) => {
   let answer = "";
   for await (const part of owner.model(saved.model)({ instructions: "Culinary context only", messages: [{ role: "user", content }] }, until)) answer += part;
   return answer;
  };
  const [, answer] = await Promise.all([assert.rejects(read("First"), { code: "MATIE_RUNNER_MODEL_FAILED" }), read("Second")]);
  assert.equal(answer, "Second reply completed");
  assert.equal(peak, 2);
  assert.deepEqual(await running, { processed: 1 });
 } finally { controller.abort(); await running?.catch(() => {}); await f.close(); }
});

test("hosting access remains independent and neither credential follows a redirect", async () => {
 const f = await fixture();
 try {
  await assert.rejects(new LocalRunnerTransport({ apiBaseUrl: f.access.apiBaseUrl }, { allowLocalHttp: true }).call("pair/start", { label: "Fixture" }), { code: "MATIE_RUNNER_SITE_ACCESS_REQUIRED" });
  assert.throws(() => new LocalRunnerTransport({ apiBaseUrl: "https://site.example/api/personal", siteAccess: { origin: "https://other.example", token: "fixture" } }), { code: "MATIE_RUNNER_SITE_MISMATCH" });
  let calls = 0;
  const redirect = new LocalRunnerTransport({ apiBaseUrl: "https://site.example/api/personal", siteAccess: { origin: "https://site.example", token: "fixture-secret" } }, { fetch: async (url, init) => {
   calls++; assert.equal(new URL(String(url)).origin, "https://site.example"); assert.equal(init?.redirect, "manual");
   return new Response(null, { status: 307, headers: { Location: "https://other.example/collect" } });
  } });
  await assert.rejects(redirect.call("pair/start", { label: "Fixture" }), { code: "MATIE_RUNNER_SITE_ACCESS_REQUIRED" }); assert.equal(calls, 1);
 } finally { await f.close(); }
});

test("revoking the Site connection aborts active local inference without another provider attempt", { timeout: 10_000 }, async () => {
 const f = await fixture(), controller = new AbortController();
 let running: Promise<unknown> | undefined, output: Promise<string> | undefined;
 try {
  const owner = new PersonalModelRunner(f.db, "site-owner", { pollMs: 1 }), transport = new LocalRunnerTransport(f.access, { allowLocalHttp: true });
  const pair = await transport.pair("Revocation fixture", details => owner.decidePair({ code: details.code, approve: true }).then(() => {}), controller.signal);
  const settings = new PersonalSettingsStore(f.db, "site-owner"), before = await settings.read();
  const saved = await settings.save({ ...before, model: { ...before.model, mode: "codex", runnerId: pair.connectionId, model: "fixture-model" } });
  const profile = randomUUID(); let started!: () => void, modelCalls = 0, aborted = false;
  const active = new Promise<void>(resolve => { started = resolve; });
  const plan = {
   status: async () => ({ activeProfileId: profile, profiles: [{ id: profile, label: "Fixture", email: null, connected: true, planUsage: true }] }),
   models: async () => [{ id: "fixture-model", name: "Fixture" }],
   model: () => async function* (_request: unknown, signal: AbortSignal) {
    modelCalls++; started(); yield '{"reply":"Unfinished fixture reply';
    await new Promise<void>((_resolve, reject) => signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true }));
   },
  };
  running = runLocalModelTasks({ transport: new LocalRunnerTransport({ ...f.access, token: pair.token }, { allowLocalHttp: true }), plan, signal: controller.signal, idleMs: 5, heartbeatMs: 30 });
  const rejectedRunner = assert.rejects(running, { code: "MATIE_RUNNER_AUTH_REQUIRED" });
  for (let n = 0; n < 100 && !(await owner.status()).connections[0].online; n++) await new Promise(resolve => setTimeout(resolve, 5));
  output = (async () => { let text = ""; for await (const part of owner.model(saved.model)({ instructions: "Culinary context only", messages: [{ role: "user", content: "Balance this soup." }] }, controller.signal)) text += part; return text; })();
  const rejectedOutput = assert.rejects(output, { code: "MATIE_RUNNER_JOB_CLOSED" });
  await active; await owner.revoke(pair.connectionId); await rejectedRunner; await rejectedOutput;
  assert.equal(modelCalls, 1); assert.equal(aborted, true);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_model_jobs WHERE request_json IS NOT NULL OR reply!=''").get()!.n, 0);
 } finally { controller.abort(); await running?.catch(() => {}); await output?.catch(() => {}); await f.close(); }
});
