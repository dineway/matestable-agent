import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { PersonalChatStore } from "@matestable/matie-server-sdk/chat/store";
import { PersonalChatContext } from "@matestable/matie-server-sdk/chat/continuity";
import { bytePrefix, contextBytes, culinaryHistoryEpoch, emptyHistoryCursor, planHistorySpans, validateHandoff } from "@matestable/matie-server-sdk/chat/context";
import { searchPersonalChat } from "@matestable/matie-server-sdk/chat/search";
import { personalTasteHash } from "@matestable/matie-server-sdk/model/context";
import { defaultPersonalModel } from "@matestable/matie-server-sdk/settings";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";
import { sseData } from "@matestable/matie-contracts/stream";

const owner = "site-owner", body = (chatId = randomUUID(), text = "What should we explore next?") => ({ chatId, requestId: randomUUID(), text, retry: false });
async function seed(f: Awaited<ReturnType<typeof personalMatieFixture>>, count = 25, make = (index: number) => `Broth question ${index}`) {
 const store = new PersonalChatStore(f.db, owner), snapshot = await f.store.read(), chatId = randomUUID();
 for (let index = 0; index < count; index++) {
  const { turn } = await store.begin(body(chatId, make(index)), defaultPersonalModel, personalTasteHash(snapshot), culinaryHistoryEpoch(snapshot.memories));
  await store.save(turn, `Assistant suggestion ${index}`, "completed");
 }
 return { chatId, store, context: new PersonalChatContext(f.db, owner) };
}
const handoff = async function* (input: any) {
 const source = JSON.parse(input.messages[0].content).originals[0];
 yield JSON.stringify({ entries: [{ text: "The user asked about broth.", sources: [{ sourceId: source.id, quote: source.text.slice(0, 50) }] }] });
};
async function run(f: Awaited<ReturnType<typeof personalMatieFixture>>, input: ReturnType<typeof body>, model: any) {
 const response = await personalRequest(new Request("https://source.example/api/personal/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }), { db: f.db, userId: owner, setupAllowed: false, modelKeyAvailable: true, model });
 const events: any[] = []; for await (const data of sseData(response.body!)) events.push(JSON.parse(data)); return events;
}

test("short history and large Unicode originals stay in order and exclude retired turns", async () => {
 const f = await personalMatieFixture();
 try {
  const prompts = ["First question", "Replaced", "A longer question " + "🍜".repeat(600), "Latest question"];
  const { chatId, context } = await seed(f, prompts.length, index => prompts[index]);
  f.sqlite.prepare("UPDATE matie_personal_turns SET context_epoch='retired' WHERE prompt=?").run(prompts[1]);
  const plan = await context.plan(chatId, Number.MAX_SAFE_INTEGER, await f.store.read());
  assert.deepEqual(plan.messages.map(message => message.content), [0, 2, 3].flatMap(i => [prompts[i], `Assistant suggestion ${i}`]));
  assert.equal(plan.status.retiredTurns, 1);
  assert.equal(plan.status.remainingTurns, 0);
  assert.deepEqual(plan.batch.spans, []);
 } finally { f.sqlite.close(); }
});

test("bounded Unicode spans cover every original character exactly and reject fabricated evidence", () => {
 const row = { id: randomUUID(), sequence: 1, prompt: '清汤 🍲 "\\\n'.repeat(2500), reply: "Assistant 🌶️ ".repeat(2000) };
 let cursor = { ...emptyHistoryCursor }, steps = 0; const text = { user: "", assistant: "" };
 while (!cursor.sequence || !cursor.complete) {
  const planned = planHistorySpans([row], cursor, 2, 4000);
  assert.ok(planned.spans.length); assert.ok(contextBytes(planned.spans) <= 4000);
  for (const span of planned.spans) { assert.equal(span.text.isWellFormed(), true); assert.equal(span.from, text[span.role].length); text[span.role] += span.text; }
  cursor = planned.cursor; assert.ok(++steps < 100);
 }
 assert.equal(text.user, row.prompt); assert.equal(text.assistant, row.reply);
 assert.equal(bytePrefix("🍲汤", 3), ""); assert.equal(bytePrefix("🍲汤", 4), "🍲");
 const spans = planHistorySpans([row], emptyHistoryCursor, 2).spans;
 assert.throws(() => validateHandoff({ entries: [{ text: "Fake", sources: [{ sourceId: spans[0].id, quote: "never said" }] }] }, spans, []), { code: "MATIE_HANDOFF_EVIDENCE_INVALID" });
 assert.throws(() => validateHandoff({ entries: [{ text: "Fake", sources: [{ sourceId: "invented", quote: spans[0].text.slice(0, 10) }] }] }, spans, []), { code: "MATIE_HANDOFF_EVIDENCE_INVALID" });
});

test("chat folds a bounded older batch once, reuses it, and preserves originals and source receipts", async () => {
 const f = await personalMatieFixture();
 try {
  const { chatId, context } = await seed(f); const seen: any[] = [];
  const model = async function* (input: any) { seen.push(input); if (input.instructions.startsWith("Prepare a culinary")) yield* handoff(input); else yield JSON.stringify({ reply: "A new reply.", memories: [], forget: [] }); };
  const first = await run(f, body(chatId), model);
  assert.equal(first.at(-1).turn.status, "completed"); assert.equal(seen.length, 2);
  assert.equal(JSON.parse(seen[0].messages[0].content).originals.length, 16);
  assert.match(seen[1].instructions, /The user asked about broth/);
  assert.equal((await context.status(chatId)).state, "ready");
  await run(f, body(chatId), model); assert.equal(seen.length, 3, "short follow-ups reuse the prepared handoff");
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_turns WHERE status='completed'").get().n, 27);
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_turns WHERE transcript_hash IS NULL").get().n, 0);
  assert.doesNotMatch(JSON.stringify(first), /context_epoch|transcript_hash|source_seal/);
 } finally { f.sqlite.close(); }
});

test("ordinary Taste additions retain context while corrections retire both handoff and recent messages", async () => {
 const f = await personalMatieFixture();
 try {
  const { chatId, context } = await seed(f); const seen: any[] = [];
  const model = async function* (input: any) { seen.push(input); if (input.instructions.startsWith("Prepare a culinary")) yield* handoff(input); else yield JSON.stringify({ reply: "A culinary reply.", memories: [], forget: [] }); };
  await run(f, body(chatId), model);
  await f.store.remember({ reference: "note:add", kind: "owner", title: "Shared note", direct: true, text: "I like gentle spices." }, [{ text: "I like gentle spices.", category: "Food & flavour", basis: "statement" }]);
  await run(f, body(chatId), model);
  assert.equal(seen.length, 3); assert.match(JSON.stringify(seen[2]), /Broth question 24/);
  const memory = (await f.store.read()).memories[0];
  await f.store.edit(memory.id, { version: memory.version, text: "I prefer mild spices." });
  await run(f, body(chatId), model);
  assert.equal(seen.length, 4); assert.doesNotMatch(JSON.stringify(seen[3]), /Broth question|user asked about broth|culinary reply/);
  assert.ok((await context.status(chatId)).retiredTurns >= 27);
  assert.ok((await searchPersonalChat(f.db, owner, { query: "Broth question 0" })).hits.length);
 } finally { f.sqlite.close(); }
});

test("failed preparation needs explicit retry and preserves the last valid handoff", async () => {
 const f = await personalMatieFixture();
 try {
  const { chatId } = await seed(f); let calls = 0;
  const bad = async function* () { calls++; yield "invalid JSON"; };
  assert.equal((await run(f, body(chatId), bad)).at(-1).turn.error_code, "MATIE_HANDOFF_INVALID");
  const next = body(chatId);
  assert.equal((await run(f, next, bad)).at(-1).turn.error_code, "MATIE_HANDOFF_RETRY_REQUIRED"); assert.equal(calls, 1);
  const model = async function* (input: any) { calls++; if (input.instructions.startsWith("Prepare a culinary")) yield* handoff(input); else yield '{"reply":"Recovered","memories":[],"forget":[]}'; };
  assert.equal((await run(f, { ...next, retry: true }, model)).at(-1).turn.status, "completed"); assert.equal(calls, 3);
  const ready = f.sqlite.prepare("SELECT * FROM matie_personal_handoffs").get();
  const snapshot = await f.store.read(), store = new PersonalChatStore(f.db, owner);
  for (let index = 0; index < 24; index++) { const { turn } = await store.begin(body(chatId), defaultPersonalModel, personalTasteHash(snapshot), culinaryHistoryEpoch(snapshot.memories)); await store.save(turn, "Later reply", "completed"); }
  await run(f, body(chatId), bad);
  const failed = f.sqlite.prepare("SELECT * FROM matie_personal_handoffs").get();
  assert.equal(failed.state, "failed"); assert.equal(failed.entries_json, ready.entries_json); assert.equal(failed.cursor_json, ready.cursor_json);
 } finally { f.sqlite.close(); }
});

test("cancelled, forgotten and transferred context cannot commit or silently call another model", async () => {
 for (const action of ["stop", "forget", "transfer"]) {
  const f = await personalMatieFixture();
  try {
   await f.store.remember({ reference: "note", kind: "owner", title: "Note", direct: true, text: "I like broth." }, [{ text: "I like broth.", category: "Food & flavour", basis: "statement" }]);
   const { chatId, store, context } = await seed(f), snapshot = await f.store.read();
   const { turn } = await store.begin(body(chatId), defaultPersonalModel, personalTasteHash(snapshot), culinaryHistoryEpoch(snapshot.memories));
   const model = async function* (input: any) {
    if (action === "stop") await store.stop(turn.id);
    else if (action === "forget") await f.store.edit(snapshot.memories[0].id, { version: snapshot.memories[0].version, remove: true });
    else await f.transfer.prepare("https://destination.example", "retain");
    yield* handoff(input);
   };
   await assert.rejects(context.prepare(turn, snapshot, model, defaultPersonalModel, new AbortController().signal, false, () => {}));
   assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_handoffs").get().n, 0, action);
  } finally { f.sqlite.close(); }
 }
});

test("search matches exact original Unicode, whitespace and literal punctuation; keyset pages stay independent and private", async () => {
 const f = await personalMatieFixture(), other = await personalMatieFixture();
 try {
  const { chatId } = await seed(f, 32, index => `${index}: 清汤 🍲 100%_test ÉCLAIR Kelvin K long ſ hot\n  broth`);
  for (const query of ["清汤 🍲", "100%_test", "éclair", "kelvin k", "long s", "hot broth"]) assert.equal((await searchPersonalChat(f.db, owner, { query })).hits.length, 20, query);
  assert.equal((await searchPersonalChat(f.db, owner, { query: "100xxtest" })).hits.length, 0);
  const first = await searchPersonalChat(f.db, owner, { query: "hot broth", limit: 20 });
  const second = await searchPersonalChat(f.db, owner, { query: "hot broth", before: first.before!, limit: 20 });
  assert.equal(second.hits.length, 12); assert.equal(second.before, null); assert.equal(new Set([...first.hits, ...second.hits].map(hit => hit.turnId)).size, 32);
  assert.equal(first.hits[0].matches[0].match, "hot\n  broth");
  assert.equal((await searchPersonalChat(other.db, owner, { query: "清汤", chatId })).hits.length, 0);
  await assert.rejects(searchPersonalChat(f.db, "visitor", { query: "清汤" }), { status: 403 });
  const context = { db: f.db, userId: owner, setupAllowed: false, modelKeyAvailable: false };
  const response = await personalRequest(new Request("https://source.example/api/personal/chat/search?query=" + encodeURIComponent("清汤")), context);
  assert.equal(response.status, 200); assert.equal((await response.json()).hits.length, 20);
  const rpc = await personalMcp(new Request("https://source.example/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "matie_chat_search", arguments: { query: "清汤" } } }) }), context);
  assert.equal((await rpc.json()).result.structuredContent.hits.length, 20);
 } finally { f.sqlite.close(); other.sqlite.close(); }
});

test("large backlogs disclose partial coverage and detect a changed source receipt", async () => {
 const f = await personalMatieFixture();
 try {
  const { chatId, store, context } = await seed(f, 80), snapshot = await f.store.read();
  const { turn } = await store.begin(body(chatId), defaultPersonalModel, personalTasteHash(snapshot), culinaryHistoryEpoch(snapshot.memories));
  const prepared = await context.prepare(turn, snapshot, handoff, defaultPersonalModel, new AbortController().signal, false, () => {});
  assert.equal(prepared.context.state, "partial"); assert.ok(prepared.context.remainingTurns > 0);
  assert.equal(prepared.context.cursor.sequence, 8);
  f.sqlite.prepare("UPDATE matie_personal_turns SET transcript_hash='changed' WHERE sequence=1").run();
  const status = await context.status(chatId);
  assert.equal(status.entries.length, 0); assert.equal(status.cursor.sequence, 0);
  await assert.rejects(new PersonalChatContext(f.db, "visitor").status(chatId), { status: 403 });
 } finally { f.sqlite.close(); }
});

test("a bounded empty search page has a continuation and folded source originals remain readable", async () => {
 const f = await personalMatieFixture();
 try {
  await seed(f, 1, () => "a b");
  await seed(f, 301, () => "a--b");
  const first = await searchPersonalChat(f.db, owner, { query: "a b" });
  assert.equal(first.hits.length, 0); assert.equal(first.scanned, 300); assert.ok(first.before);
  const next = await searchPersonalChat(f.db, owner, { query: "a b", before: first.before! });
  assert.equal(next.hits.length, 1); assert.equal(next.before, null);
 } finally { f.sqlite.close(); }
});

test("legacy chats upgrade conservatively and old databases retain ordinary chat without handoffs", async () => {
 const f = await personalMatieFixture();
 const old = await personalMatieFixture(owner, "https://source.example", true, "0014_personal_avatars.sql");
 try {
  const { chatId, context } = await seed(f);
  f.sqlite.prepare("UPDATE matie_personal_turns SET context_epoch=NULL,transcript_hash=NULL").run();
  const model = async function* (input: any) { if (input.instructions.startsWith("Prepare a culinary")) yield* handoff(input); else yield '{"reply":"Still here","memories":[],"forget":[]}'; };
  assert.equal((await run(f, body(chatId), model)).at(-1).turn.status, "completed");
  assert.equal((await context.status(chatId)).state, "ready");
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_turns WHERE sequence<=8 AND (context_epoch IS NULL OR transcript_hash IS NULL)").get().n, 0);
  assert.equal((await run(old, body(), model)).at(-1).turn.status, "completed");
 } finally { f.sqlite.close(); old.sqlite.close(); }
});
