import assert from "node:assert/strict";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { PersonalConsolidation } from "@matestable/matie-server-sdk/taste/consolidation/personal";
import { PersonalTasteMaintenance } from "@matestable/matie-server-sdk/maintenance";
import { planConsolidation, validateConsolidation } from "@matestable/matie-server-sdk/taste/consolidation";
import { culinaryContext, personalTasteHash } from "@matestable/matie-server-sdk/model/context";
import { culinaryHistoryEpoch } from "@matestable/matie-server-sdk/chat/context";
import { PersonalChatStore } from "@matestable/matie-server-sdk/chat/store";
import { ApiError } from "@matestable/matie-contracts/errors";
import { defaultPersonalModel } from "@matestable/matie-server-sdk/settings";
import { validateTasteArchive } from "@matestable/matie-server-sdk/archive";
import { PersonalMaintenanceKeys } from "@matestable/matie-server-sdk/maintenance/keys";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

async function notes(f: Awaited<ReturnType<typeof personalMatieFixture>>, count = 3) {
 for (let index = 0; index < count; index++) {
  const text = index % 2 ? `I enjoy rich broth for winter meals. Note ${index}.` : `I like clear broth for light lunches. Note ${index}.`;
  await f.store.remember({ reference: `owner:${index}`, kind: "owner", direct: true, title: "Food note", text: text + " PRIVATE_UNRELATED_PROFILE" }, [{ text, category: "Food & flavour", basis: "statement" }]);
 }
}
function connection(input: any) {
 const plan = JSON.parse(input.messages[0].content), evidence = [...plan.focus, ...plan.neighbors].slice(0, 2).map((memory: any) => ({ id: memory.id, version: memory.version, quote: memory.text }));
 return { kind: "connection", text: "Broth preferences depend on the meal and season.", evidence };
}
const model = async function* (input: any) { yield JSON.stringify({ connections: [connection(input)] }); };

test("private consolidation preserves originals, cites exact current evidence and reuses completed receipts", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f); const before = (await f.store.read()).memories; let calls = 0;
  const task = new PersonalConsolidation(f.db, "site-owner", { model: async function* (input) { calls++; assert.doesNotMatch(JSON.stringify(input), /PRIVATE_UNRELATED_PROFILE/); yield* model(input); } });
  assert.equal((await task.run()).state, "current"); assert.equal(calls, 1);
  assert.deepEqual((await f.store.read()).memories, before);
  const view = await task.view(); assert.equal(view.connections.length, 1); assert.equal(view.reviewed, 3);
  assert.equal(view.connections[0].evidence.length, 2);
  await task.run(); assert.equal(calls, 1);
  await assert.rejects(new PersonalConsolidation(f.db, "visitor").view(), { code: "TASTE_OWNER_REQUIRED" });
 } finally { f.sqlite.close(); }
});

test("correction withdraws dependent interpretations immediately; dismissal survives reprocessing unchanged evidence", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f); const task = new PersonalConsolidation(f.db, "site-owner", { model }); await task.run();
  const original = (await task.view()).connections[0]; await task.dismiss(original.id);
  assert.equal((await task.view()).connections.length, 0);
  f.sqlite.prepare("DELETE FROM matie_personal_consolidation_receipts").run();
  await task.run(); assert.equal((await task.view()).connections.length, 0);
  assert.equal((await f.store.read()).consolidation!.dismissals.length, 1);
  const memory = (await f.store.read()).memories.find(item => item.id === original.evidence[0].id)!;
  await f.store.edit(memory.id, { version: memory.version, text: "I prefer gently seasoned broth." });
  await task.run(); const current = (await task.view()).connections[0]; assert.ok(current); assert.notEqual(current.id, original.id);
  await f.store.edit(memory.id, { version: memory.version + 1, remove: true });
  assert.equal((await task.view()).connections.length, 0);
 } finally { f.sqlite.close(); }
});

test("failed evidence cannot publish or mark notes reviewed; retries are explicit and bounded", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f); let calls = 0;
  const bad = new PersonalConsolidation(f.db, "site-owner", { model: async function* (input) { calls++; const proposal = connection(input); proposal.evidence[0].quote = "Invented quote"; yield JSON.stringify({ connections: [proposal] }); } });
  assert.equal((await bad.run({ steps: 4 })).state, "needs-attention"); assert.equal(calls, 1);
  await bad.run(); assert.equal(calls, 1); assert.equal((await bad.view()).reviewed, 0);
  assert.equal((await new PersonalConsolidation(f.db, "site-owner", { model }).run({ retry: true })).state, "current");
 } finally { f.sqlite.close(); }
});

test("background comparisons retry an interruption once, without reprocessing successful work", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f);
  let calls = 0, publicCalls = 0;
  const service = new PersonalTasteMaintenance(f.db, "site-owner", { model: async function* (request) {
   if (!JSON.parse(request.messages[0].content).focus) { publicCalls++; yield '{"entries":[]}'; return; }
   if (++calls === 1) throw new ApiError(503, "MATIE_MODEL_UNAVAILABLE", "Temporary interruption");
   yield* model(request);
  } });
  assert.equal((await service.run({ steps: 4, background: "save" })).state, "current");
  assert.equal(calls, 2); assert.equal(publicCalls, 1);
  await service.run({ steps: 4, background: "verified" });
  assert.equal(calls, 2); assert.equal(publicCalls, 1);
  assert.equal((await f.store.read()).memories.length, 3);
 } finally { f.sqlite.close(); }
});

test("an unavailable model has a bounded retry budget per input", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f);
  let time = Date.now(), calls = 0;
  const service = new PersonalConsolidation(f.db, "site-owner", { now: () => time, model: async function* () {
   calls++; throw new ApiError(503, "MATIE_MODEL_UNAVAILABLE", "Temporary interruption");
  } });
  await service.run();
  await service.run(); assert.equal(calls, 1);
  time += 1600;
  await service.run();
  time += 120_000;
  await service.run(); assert.equal(calls, 2);
  const first = (await f.store.read()).memories[0];
  await f.store.edit(first.id, { version: first.version, text: "I enjoy light stock." });
  await service.run();
  assert.equal(calls, 3);
 } finally { f.sqlite.close(); }
});

test("only a restored, matching model connection resumes owner work, without prompting for a retry", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f);
  const service = new PersonalTasteMaintenance(f.db, "site-owner");
  const blocked = await service.run({ steps: 4 });
  assert.equal(blocked.state, "needs-attention");
  assert.ok(blocked.tasks!.every(task => task.error?.code === "MATIE_MODEL_KEY_REQUIRED"));
  const work: Promise<unknown>[] = [];
  let calls = 0;
  const owner = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: true,
   defer: (task: Promise<unknown>) => { work.push(task); },
   modelConnection: { apiKey: "local-test-only", keyBaseUrl: "https://wrong.example/v1" },
   model: async function* (request: any) {
    calls++;
    if (JSON.parse(request.messages[0].content).focus) yield* model(request);
    else yield '{"entries":[]}';
   },
  };
  const get = async (path = "taste?scope=playground") => (await personalRequest(new Request("https://source.example/api/personal/" + path), owner)).json();
  assert.equal((await get()).workspace.status.state, "needs-attention");
  assert.equal(work.length, 0);
  owner.modelConnection.keyBaseUrl = defaultPersonalModel.baseUrl;
  await get("maintenance/status"); await get("taste");
  assert.equal(work.length, 0);
  const panel = await get();
  assert.equal(panel.workspace.status.state, "pending");
  assert.equal(work.length, 1); await Promise.all(work);
  assert.equal((await service.status()).state, "current");
  assert.equal(calls, 2);
  assert.equal((await get()).workspace.status.state, "current");
  assert.equal(work.length, 1);
 } finally { f.sqlite.close(); }
});

test("a source correction or transfer while a comparison runs fences its result", async () => {
 for (const action of ["correct", "transfer"]) {
  const f = await personalMatieFixture();
  try {
   await notes(f); const first = (await f.store.read()).memories[0];
   const task = new PersonalConsolidation(f.db, "site-owner", { model: async function* (input) {
    if (action === "correct") await f.store.edit(first.id, { version: first.version, text: "My clarified broth judgment." });
    else await f.transfer.prepare("https://destination.example", "retain");
    yield* model(input);
   } });
   await task.run(); assert.equal((await task.view()).connections.length, 0);
   assert.equal((await task.view()).reviewed, 0);
  } finally { f.sqlite.close(); }
 }
});

test("bounded planning preserves Unicode conditions and rejects cross-authority equivalence", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f, 30); const memories = (await f.store.read()).memories;
  const plan = planConsolidation(memories, []);
  assert.equal(plan.focus.length, 4); assert.equal(plan.supplied, 24); assert.equal(plan.considered, 30); assert.ok(plan.bytes <= 32_000);
  plan.focus[1].basis = "inference";
  assert.throws(() => validateConsolidation({ connections: [{ ...connection({ messages: [{ content: JSON.stringify(plan) }] }), kind: "equivalent" }] }, plan), { code: "TASTE_CONSOLIDATION_EVIDENCE_INVALID" });
  const unicode = [{ ...memories[0], text: "清汤🍲但冬天喜欢浓汤。".repeat(150) }, { ...memories[1], text: "冬天除外，平日只要清淡。".repeat(150) }];
  const bounded = planConsolidation(unicode, [], 15_000); assert.ok(bounded.bytes <= 15_000); assert.equal(bounded.focus[0].text, unicode[0].text);
 } finally { f.sqlite.close(); }
});

test("combined maintenance shares its total step budget and reports private and public work separately", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f, 10); let privateCalls = 0, publicCalls = 0;
  const task = new PersonalTasteMaintenance(f.db, "site-owner", { model: async function* (input) {
   if (input.instructions.startsWith("Organize")) { privateCalls++; yield* model(input); }
   else { publicCalls++; const batch = JSON.parse(input.messages[0].content).batch; yield JSON.stringify({ entries: [{ field: "flavours", text: "Broth standards", sources: [batch[0].id] }] }); }
  } });
  const first = await task.run({ steps: 1 }); assert.equal(privateCalls + publicCalls, 1); assert.equal(first.tasks!.length, 2);
  const next = await task.run({ steps: 3 }); assert.equal(privateCalls + publicCalls, 4); assert.equal(next.state, "current");
  assert.equal(privateCalls, 3); assert.equal(publicCalls, 1);
  await task.run({ steps: 4 }); assert.equal(privateCalls + publicCalls, 4);
 } finally { f.sqlite.close(); }
});

test("derived wording retrieves its actual supporting judgments and cannot waive an explicit boundary", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f); await f.store.remember({ reference: "boundary", kind: "owner", direct: true, title: "Boundary", text: "No peanuts." }, [{ text: "No peanuts.", category: "Dietary boundaries", basis: "statement" }]);
  const task = new PersonalConsolidation(f.db, "site-owner", { model: async function* (input) {
   const proposal = connection(input); proposal.text = "A possible relationship with delicate consommé craftsmanship.";
   yield JSON.stringify({ connections: [proposal] });
  } });
  const before = await f.store.read(); await task.run(); const snapshot = await f.store.read(), context = culinaryContext(snapshot, "consommé craftsmanship");
  assert.equal(context.connections.length, 1); assert.equal(context.connections[0].basis, "interpretation");
  assert.ok(context.consolidation.addedJudgments >= 1); assert.equal(context.boundaries[0].text, "No peanuts.");
  for (const evidence of context.connections[0].evidence) assert.ok([...context.judgments, ...context.boundaries].some(memory => memory.id === evidence.id && memory.version === evidence.version));
  assert.equal(personalTasteHash(snapshot), personalTasteHash(before), "Derived work alone does not interrupt a response grounded in unchanged owner evidence");
  const epoch = culinaryHistoryEpoch(snapshot.memories, snapshot.consolidation!.dismissals.map(item => item.id));
  await task.dismiss(context.connections[0].id); const dismissed = await f.store.read();
  assert.equal(culinaryContext(dismissed, "consommé craftsmanship").connections.length, 0);
  assert.notEqual(personalTasteHash(dismissed), personalTasteHash(snapshot));
  assert.notEqual(culinaryHistoryEpoch(dismissed.memories, dismissed.consolidation!.dismissals.map(item => item.id)), epoch);
 } finally { f.sqlite.close(); }
});

test("version 4 carries ignored interpretations and optional original history through a signed resumable move", async () => {
 const source = await personalMatieFixture(), destination = await personalMatieFixture("other-owner", "https://destination.example");
 try {
  await notes(source); const task = new PersonalConsolidation(source.db, "site-owner", { model }); await task.run();
  const interpretation = (await task.view()).connections[0]; await task.dismiss(interpretation.id);
  const chat = new PersonalChatStore(source.db, "site-owner"), snapshot = await source.store.read();
  const { turn } = await chat.begin({ chatId: randomUUID(), requestId: randomUUID(), text: "An original conversation", retry: false }, defaultPersonalModel, personalTasteHash(snapshot)); await chat.save(turn, "Original answer", "completed");
  await assert.rejects(source.transfer.export(2), { code: "TASTE_ARCHIVE_CONSOLIDATION_REQUIRED" });
  const simple = await source.transfer.export(4); assert.equal("history" in simple, false);
  assert.equal(simple.version, 4); if (simple.version !== 4) throw new Error("Expected version 4");
  assert.equal(simple.consolidation.dismissals[0].id, interpretation.id); assert.doesNotMatch(JSON.stringify(simple), /connections"|receipts"|lease_token/);
  const forged = structuredClone(simple); forged.consolidation.dismissals[0].evidence[0].version = 999;
  assert.throws(() => validateTasteArchive(forged), { code: "TASTE_ARCHIVE_LINKS_INVALID" });
  const prepared = await source.transfer.prepare("https://destination.example", "retain", 4, true);
  assert.equal(prepared.archive.version, 4); assert.ok("history" in prepared.archive && prepared.archive.history?.turns.length === 1);
  assert.equal((await source.transfer.resume(prepared.transferId)).digest, prepared.digest);
  const receipt = await destination.transfer.restore(prepared.archive), release = await source.transfer.release(receipt); await destination.transfer.activate(release);
  const restored = new PersonalConsolidation(destination.db, "other-owner", { model }); await restored.run();
  assert.equal((await restored.view()).connections.length, 0, "The owner decision survives rebuilding derived data");
  assert.equal((await new PersonalChatStore(destination.db, "other-owner").read(turn.chat_id)).turns[0].reply, "Original answer");
 } finally { source.sqlite.close(); destination.sqlite.close(); }
});

test("fresh scheduled access maintains both tasks but cannot read private connections; owner MCP can inspect and dismiss", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f); const key = await new PersonalMaintenanceKeys(f.db, "site-owner").create("Scheduled agent");
  const model = async function* (input: any) {
   if (input.instructions.startsWith("Organize")) yield JSON.stringify({ connections: [connection(input)] });
   else yield JSON.stringify({ entries: [] });
  };
  const context = { db: f.db, userId: null as string | null, setupAllowed: false, modelKeyAvailable: true, model };
  const response = await personalRequest(new Request("https://source.example/api/personal/maintenance/run", { method: "POST", headers: { "Content-Type": "application/json", "Matie-Maintenance-Key": key.token }, body: JSON.stringify({ steps: 4 }) }), context);
  const status = await response.json(); assert.equal(status.state, "current"); assert.equal(status.tasks.length, 2);
  assert.doesNotMatch(JSON.stringify(status), /broth|PRIVATE_UNRELATED_PROFILE/);
  const rejected = await personalRequest(new Request("https://source.example/api/personal/taste/connections", { headers: { "Matie-Maintenance-Key": key.token } }), context); assert.equal(rejected.status, 401);
  const call = async (name: string, args: unknown) => (await (await personalMcp(new Request("https://source.example/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }), { ...context, userId: "site-owner" })).json()).result;
  const found = await call("matie_taste_connections", {}); assert.equal(found.structuredContent.connections.length, 1);
  const recall = await call("matie_recall", { query: "season" });
  assert.equal(recall.structuredContent.selection.matched, 0); assert.equal(recall.structuredContent.selection.derivedConnections, 1);
  assert.equal(recall.structuredContent.memories.length, 2); assert.equal(recall.structuredContent.connections.length, 1);
  assert.equal((await call("matie_dismiss_connection", { id: found.structuredContent.connections[0].id })).structuredContent.dismissed, true);
  assert.equal((await call("matie_taste_connections", {})).structuredContent.connections.length, 0);
  await new PersonalMaintenanceKeys(f.db, "site-owner").revoke(key.id);
  assert.equal((await personalRequest(new Request("https://source.example/api/personal/maintenance/status", { headers: { "Matie-Maintenance-Key": key.token } }), context)).status, 401);
 } finally { f.sqlite.close(); }
});

test("overlapping and expired comparisons cannot publish a late result", async () => {
 const f = await personalMatieFixture();
 try {
  await notes(f); let now = Date.now(), started!: () => void, finish!: () => void;
  const entered = new Promise<void>(resolve => { started = resolve; }), waiting = new Promise<void>(resolve => { finish = resolve; });
  const first = new PersonalConsolidation(f.db, "site-owner", { now: () => now, model: async function* (input) { started(); await waiting; const proposal = connection(input); proposal.text = "Late old result"; yield JSON.stringify({ connections: [proposal] }); } });
  const running = first.run(); await entered;
  const current = new PersonalConsolidation(f.db, "site-owner", { now: () => now, model });
  assert.equal((await current.run()).state, "running"); now += 41_000;
  assert.equal((await current.status()).state, "pending");
  assert.equal((await current.run()).state, "current"); finish(); await running;
  assert.doesNotMatch(JSON.stringify(await current.view()), /Late old result/);
 } finally { f.sqlite.close(); }
});

test("the migration preserves a frozen version-3 conversation transfer and its exact digest", async () => {
 const f = await personalMatieFixture("site-owner", "https://source.example", true, "0015_chat_context.sql");
 try {
  await notes(f); const prepared = await f.transfer.prepare("https://destination.example", "retain", 3);
  const before = f.sqlite.prepare("SELECT * FROM matie_personal_transfers").get();
  f.sqlite.exec(await readFile("packages/matie-server/migrations/0016_private_consolidation.sql", "utf8"));
  const { history_included, ...after } = f.sqlite.prepare("SELECT * FROM matie_personal_transfers").get();
  assert.deepEqual(after, before); assert.equal(history_included, 0);
  assert.equal((await f.transfer.resume(prepared.transferId)).digest, prepared.digest);
 } finally { f.sqlite.close(); }
});
