import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import test from "node:test";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { PersonalChatStore } from "@matestable/matie-server-sdk/chat/store";
import { personalPublicTaste } from "@matestable/matie-server-sdk/taste";
import { sseData } from "@matestable/matie-contracts/stream";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { adviceOnly, conversationEvidenceText } from "@matestable/matie-server-sdk/taste/conversation";
import { defaultPersonalModel, PersonalSettingsStore } from "@matestable/matie-server-sdk/settings";

const statement = (text: string, replaces: string[] = []) => ({ text, quote: text, category: "Food & flavour", basis: "statement", sourceId: null, cabinetId: null, fieldKey: "flavour:judgments", tags: [], replaces });
const input = (text: string) => ({ chatId: randomUUID(), requestId: randomUUID(), text });
async function send(f: Awaited<ReturnType<typeof personalMatieFixture>>, body: any, model: any) {
 const response = await personalRequest(new Request("https://source.example/api/personal/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: true, model });
 assert.equal(response.status, 200); const events: any[] = [];
 for await (const data of sseData(response.body!)) events.push(JSON.parse(data));
 return { events, turn: events.at(-1)?.turn };
}
function modelReply(value: unknown) { return async function* () { const json = JSON.stringify(value); for (let i = 0; i < json.length; i += 7) yield json.slice(i, i + 7); }; }

test("a plan comparison streams the full answer in one field without adding a duplicated ending", async () => {
 const f = await personalMatieFixture();
 try {
  const settings = new PersonalSettingsStore(f.db, "site-owner"), before = await settings.read();
  await settings.save({ ...before, model: { ...before.model, mode: "codex", runnerId: randomUUID(), model: "local-test" } });
  const body = input("Compare three weekday lunches by flavour and give a quick-order tip. No changes to my preferences.");
  const result = await send(f, body, async function* (request: { planReplyFormat?: string; outputSchema?: { schema: { required: string[] } } }) {
   assert.equal(request.planReplyFormat, "advice");
   assert.deepEqual(request.outputSchema?.schema.required, ["reply"]);
   yield '{"reply":"Try a rice bowl.';
   yield ' The wrap is crisp.';
   yield ' Soup is lighter.","comparison":"Duplicate detail."}';
  });
  assert.equal(result.turn.status, "completed");
  assert.equal(result.turn.reply, "Try a rice bowl. The wrap is crisp. Soup is lighter.");
  assert.deepEqual(result.events.filter(e => e.type === "text").map(e => e.text),
   ["Try a rice bowl.", " The wrap is crisp.", " Soup is lighter."]);
  assert.equal((await f.store.read()).memories.length, 0);
 } finally { f.sqlite.close(); }
});

test("stopping immediately after the first text retains the prefix without changing Taste", async () => {
 const f = await personalMatieFixture(), body = input("A quick rice lunch?");
 const finish = Promise.withResolvers<void>();
 try {
  const model = async function* () {
   yield '{"reply":"Rice and';
   await finish.promise;
   yield ' mushrooms.","memories":[],"forget":[]}';
  };
  const response = await personalRequest(new Request("https://source.example/api/personal/chat", {
   method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }), { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: true, model });
  const stream = sseData(response.body!, AbortSignal.timeout(5000));
  const next = async () => JSON.parse((await stream.next()).value!);
  assert.equal((await next()).type, "saved");
  assert.deepEqual(await next(), { type: "text", text: "Rice and" });
  const store = new PersonalChatStore(f.db, "site-owner");
  await store.stop(body.requestId);
  finish.resolve();
  for await (const _event of stream) { /* Read the interrupted stream to its end. */ }
  const { turns } = await store.read(body.chatId);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].status, "interrupted");
  assert.equal(turns[0].reply, "Rice and");
  assert.equal((await f.store.read()).memories.length, 0);
 } finally { finish.resolve(); f.sqlite.close(); }
});

test("evidence keeps only selected passages and merges overlaps within the archive source limit", () => {
 const passage = "清鲜的汤🍜".repeat(300), latest = `UNRELATED_BIOGRAPHY\n${passage}\nMORE_PRIVATE_CONTEXT`;
 const quotes = Array.from({ length: 10 }, (_, index) => passage.slice(index * 2, index * 2 + 1200));
 const evidence = conversationEvidenceText(latest, quotes);
 assert.ok(evidence.length <= latest.length); assert.doesNotMatch(evidence, /UNRELATED|PRIVATE/);
 assert.ok(quotes.every(quote => evidence.includes(quote)));
});

test("one streamed call saves grounded culinary evidence and an honest receipt; replay does not duplicate", async () => {
 const f = await personalMatieFixture(), text = "I enjoy clean broth.";
 try {
  let calls = 0; const body = input(`UNRELATED_WORK_BIOGRAPHY. ${text}`);
  const response = { reply: "That gives us a useful standard for broth 🍜.", memories: [statement(text)], forget: [] };
  const model = async function* (request: any) { calls++; assert.match(request.instructions, /latest owner message only/); yield* modelReply(response)(); };
  const result = await send(f, body, model);
  assert.equal(result.turn.status, "completed"); assert.deepEqual(result.turn.taste, { saved: 1, tentative: 0, replaced: 0, forgotten: 0 });
  assert.equal(result.events.filter(event => event.type === "text").map(event => event.text).join(""), response.reply);
  const state = await f.store.read(); assert.equal(state.memories[0].text, text); assert.equal(state.sources[0].text, text);
  assert.doesNotMatch(JSON.stringify(state), /UNRELATED_WORK_BIOGRAPHY/);
  const saved = await new PersonalChatStore(f.db, "site-owner").read(body.chatId); assert.deepEqual(saved.turns[0].taste, result.turn.taste);
  assert.deepEqual((await send(f, body, model)).turn, result.turn); assert.equal(calls, 1); assert.equal((await f.store.read()).memories.length, 1);
 } finally { f.sqlite.close(); }
});

test("the selected OpenAI-compatible SDK connection streams JSON and commits Taste in one model call", async () => {
 const f = await personalMatieFixture(), text = "I prefer gentle acidity.", body = input("I prefer gentle acidity."); let calls = 0;
 try {
  const result = JSON.stringify({ reply: "Gentle acidity can be a useful standard.", memories: [statement(text)], forget: [] });
  const connection = { apiKey: "fixture-key", keyBaseUrl: defaultPersonalModel.baseUrl, fetch: async (_url: unknown, init?: RequestInit) => {
   calls++; const request = JSON.parse(String(init?.body)); assert.equal(request.model, "deepseek/deepseek-v4.1-flash-1214"); assert.match(request.messages[0].content, /latest owner message only/);
   const frames = [...result].map(content => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: null }] })}\n\n`).join("");
   return new Response(frames + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "Content-Type": "text/event-stream" } });
  } };
  const request = () => new Request("https://source.example/api/personal/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: true, modelConnection: connection };
  const events: any[] = []; for await (const data of sseData((await personalRequest(request(), context)).body!)) events.push(JSON.parse(data));
  assert.equal(events.at(-1).turn.status, "completed"); assert.equal(events.at(-1).turn.taste.saved, 1); assert.equal(calls, 1);
  await (await personalRequest(request(), context)).text(); assert.equal(calls, 1);
  assert.equal((await f.store.read()).memories[0].text, text);
 } finally { f.sqlite.close(); }
});

test("a correction and forgetting retain revisions, withdraw public evidence and remove old chat from later model context", async () => {
 const f = await personalMatieFixture();
 try {
  let state = await f.store.remember({ reference: "owner:old", kind: "owner", title: "Earlier note", text: "I enjoy smoky broth.", direct: true }, [{ text: "I enjoy smoky broth.", category: "Food & flavour", basis: "statement" }]);
  const old = state.memories[0]; await f.store.project({ entries: [{ field: "flavours", text: "Smoky broth", sources: [old.id] }] }, state.revision);
  const text = "I now prefer a clean broth.", body = input(`Replace that smoky preference: ${text}`);
  const result = await send(f, body, modelReply({ reply: "I will use that clearer standard.", memories: [statement(text, [old.id])], forget: [] }));
  assert.equal(result.turn.status, "completed"); assert.deepEqual(result.turn.taste, { saved: 1, tentative: 0, replaced: 1, forgotten: 0 });
  state = await f.store.read(); assert.ok(state.memories.find(memory => memory.id === old.id)!.deleted_at); assert.equal(personalPublicTaste(state).flavours, "");
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM matie_personal_memory_revisions").get()!.n, 1);
  const current = state.memories.find(memory => !memory.deleted_at)!;
  const forgetText = "Forget my clean broth preference.";
  const forgot = await send(f, { ...body, requestId: randomUUID(), text: forgetText }, modelReply({ reply: "I can remove that judgment.", memories: [], forget: [{ id: current.id, version: current.version, quote: forgetText }] }));
  assert.equal(forgot.turn.taste.forgotten, 1); assert.equal((await f.store.read()).memories.filter(memory => !memory.deleted_at).length, 0);
  let seen: any;
  await send(f, { ...body, requestId: randomUUID(), text: "What technique could I explore?" }, async function* (request: unknown) { seen = request; yield* modelReply({ reply: "Try comparing simmering techniques.", memories: [], forget: [] })(); });
  assert.doesNotMatch(JSON.stringify(seen), /smoky broth|clean broth|clearer standard/);
  assert.equal((await f.store.read()).memories.filter(memory => !memory.deleted_at).length, 0);
 } finally { f.sqlite.close(); }
});

test("interpretations remain tentative, duplicates are skipped and invented quotes or destructive inferences cannot write", async () => {
 const f = await personalMatieFixture(), text = "I enjoyed the contrast in that soup.";
 try {
  const note = { ...statement(text), text: "May appreciate contrasting textures.", basis: "inference" };
  const first = await send(f, input(text), modelReply({ reply: "That may be an interesting pattern.", memories: [note], forget: [] }));
  assert.equal(first.turn.taste.tentative, 1); let state = await f.store.read(); assert.equal(state.memories[0].basis, "inference");
  const repeated = await send(f, input(text), modelReply({ reply: "That is already a tentative observation.", memories: [note], forget: [] }));
  assert.equal(repeated.turn.taste, undefined); assert.equal((await f.store.read()).memories.length, 1);
  const before = JSON.stringify((await f.store.read()).memories);
  for (const invalid of [{ ...note, quote: "Invented source" }, { ...note, replaces: [state.memories[0].id] }, { ...statement(text), fieldKey: "invented:field" }]) {
   const result = await send(f, input(text), modelReply({ reply: "A proposed change.", memories: [invalid], forget: [] }));
   assert.equal(result.turn.status, "failed"); assert.equal(result.turn.taste, undefined);
   assert.equal(JSON.stringify((await f.store.read()).memories), before);
  }
  const invalidForget = await send(f, input("Forget that observation."), modelReply({ reply: "A proposal.", memories: [], forget: [{ id: state.memories[0].id, version: 99, quote: "Forget that observation." }] }));
  assert.equal(invalidForget.turn.error_code, "TASTE_EVIDENCE_INVALID");
 } finally { f.sqlite.close(); }
});

test("storage failure rolls back reply memory changes and explicit retry commits exactly once", async () => {
 const f = await personalMatieFixture(), text = "I prefer gentle acidity.", body = input("I prefer gentle acidity.");
 try {
  const model = modelReply({ reply: "That is a useful balance preference.", memories: [statement(text)], forget: [] });
  f.sqlite.exec("CREATE TRIGGER refuse_chat_memory BEFORE INSERT ON matie_personal_memories BEGIN SELECT RAISE(ABORT,'fixture disk failure'); END;");
  const failed = await send(f, body, model); assert.equal(failed.turn.status, "failed"); assert.equal(failed.turn.taste, undefined);
  assert.equal(failed.turn.error_code, "MATIE_CHAT_SAVE_FAILED");
  assert.match(failed.turn.error_message, /Reload this conversation/);
  assert.equal((await f.store.read()).sources.length, 0); assert.equal((await f.store.read()).memories.length, 0);
  f.sqlite.exec("DROP TRIGGER refuse_chat_memory");
  const completed = await send(f, { ...body, retry: true }, model); assert.equal(completed.turn.taste.saved, 1);
  await send(f, body, model); assert.equal((await f.store.read()).memories.length, 1);
 } finally { f.sqlite.close(); }
});

test("a lost commit acknowledgement reloads the completed reply without repeating its model or memory writes", async () => {
 const f = await personalMatieFixture(), text = "I prefer clear broth.", body = input("I prefer clear broth.");
 try {
  let lost = false, calls = 0;
  const db = { all: f.db.all.bind(f.db), batch: async (statements: Parameters<typeof f.db.batch>[0]) => {
   const result = await f.db.batch(statements);
   if (!lost && statements.some(statement => statement.sql.startsWith("UPDATE matie_personal_turns SET reply=") && statement.values?.[1] === "completed")) {
    lost = true; throw new Error("Fixture lost acknowledgement after commit");
   }
   return result;
  } };
  const model = async function* () { calls++; yield* modelReply({ reply: "That is a clear broth preference.", memories: [statement(text)], forget: [] })(); };
  const result = await send({ ...f, db }, body, model);
  assert.equal(result.events.at(-1).type, "error");
  assert.match(result.events.at(-1).message, /Reload/);
  const saved = await new PersonalChatStore(f.db, "site-owner").read(body.chatId);
  assert.equal(saved.turns[0].status, "completed"); assert.equal(saved.turns[0].taste!.saved, 1);
  assert.equal((await send(f, { ...body, retry: true }, model)).turn.status, "completed");
  assert.equal(calls, 1); assert.equal((await f.store.read()).memories.length, 1);
 } finally { f.sqlite.close(); }
});

test("repeated retries of an old failed message cannot restore a subsequently forgotten judgment", async () => {
 const f = await personalMatieFixture(), text = "I prefer clear soup.", body = input("I prefer clear soup.");
 try {
  const before = await f.store.remember({ reference: "before-message", kind: "owner", title: "Earlier preference", text, direct: true }, [{ text, category: "Food & flavour", basis: "statement" }]);
  await send(f, body, async function* () { throw new Error("Fixture unavailable"); });
  f.sqlite.prepare("UPDATE matie_personal_turns SET original_taste_hash=NULL WHERE id=?").run(body.requestId);
  await f.store.edit(before.memories[0].id, { version: before.memories[0].version, remove: true });
  for (let attempt = 0; attempt < 2; attempt++) {
   const result = await send(f, { ...body, retry: true }, modelReply({ reply: "An old proposal.", memories: [statement(text)], forget: [] }));
   assert.equal(result.turn.error_code, "MATIE_CHAT_MEMORY_STALE"); assert.equal(result.turn.taste, undefined);
   assert.equal((await f.store.read()).memories.filter(memory => !memory.deleted_at).length, 0);
  }
  const fresh = await send(f, input(text), modelReply({ reply: "A new explicit statement.", memories: [statement(text)], forget: [] }));
  assert.equal(fresh.turn.taste.saved, 1, "A new owner statement can deliberately establish a preference again.");
 } finally { f.sqlite.close(); }
});

test("stopped, changed and truncated replies cannot leave memory actions behind", async () => {
 for (const mode of ["stop", "change", "truncate"]) {
  const f = await personalMatieFixture(), body = input("I prefer clear soup.");
  try {
   const value = JSON.stringify({ reply: "I can use that standard.", memories: [statement(body.text)], forget: [] });
   const model = async function* () {
    yield mode === "truncate" ? value.slice(0, -1) : value;
    if (mode === "stop") await new PersonalChatStore(f.db, "site-owner").stop(body.requestId);
    if (mode === "change") await f.store.remember({ reference: "concurrent", kind: "owner", title: "New boundary", text: "Avoid peanuts.", direct: true }, [{ text: "Avoid peanuts.", category: "Dietary boundaries", basis: "statement" }]);
   };
   await send(f, body, model);
   assert.equal((await f.store.read()).memories.some(memory => memory.text === body.text), false);
   assert.equal((await new PersonalChatStore(f.db, "site-owner").read(body.chatId)).turns[0].taste, undefined);
  } finally { f.sqlite.close(); }
 }
});

test("meal advice saves once without accepting model changes, including a valid quote or a malformed proposal", async () => {
 const f = await personalMatieFixture();
 try {
  const text = "I need a seat immediately and lunch within ten minutes.";
  const original = await f.store.remember({ reference: "owner:lunch", kind: "owner", title: "Work lunch", text, direct: true },
   [{ text, category: "Dietary boundaries", basis: "statement" }]);
  const note = original.memories[0];
  const prompts = [
   "What should I order for lunch? When should I switch?",
   "请解释一个点餐方法，怎样比较两道菜？不修改记忆。",
   "I like soup. Do not save any changes.",
   "Compare three weekday lunches by flavour and give a quick-order tip. No changes to my preferences.",
  ];
  for (const [index, prompt] of prompts.entries()) {
   const body = input(prompt);
   const reply = "Switch if there is a queue or lunch would take over ten minutes.";
   const result = await send(f, body, async function* (request: { instructions: string }) {
    assert.match(request.instructions, /Answer only/);
    assert.ok(request.instructions.includes(text));
    assert.doesNotMatch(request.instructions, /Existing fields:|Return at most five memories/);
    yield JSON.stringify({ reply, memories: [index === 1 ? { unexpected: true } : statement(index ? prompt : "Unsigned statement")],
     forget: [{ id: note.id, version: note.version, quote: prompt }] });
   });
   assert.equal(result.turn.status, "completed");
   assert.equal(result.turn.reply, reply);
   assert.deepEqual(result.turn.taste, { saved: 0, tentative: 0, replaced: 0, forgotten: 0 });
   const saved = await new PersonalChatStore(f.db, "site-owner").read(body.chatId);
   assert.equal(saved.turns.length, 1);
   assert.deepEqual(saved.turns[0].taste, result.turn.taste);
   assert.deepEqual((await f.store.read()).memories, original.memories);
  }
  const edit = "Remember that I prefer clear soup. What should I order for lunch?";
  const changed = await send(f, input(edit), modelReply({ reply: "I suggest broth.", memories: [statement("I prefer clear soup.")], forget: [] }));
  assert.equal(changed.turn.taste.saved, 1);
 } finally { f.sqlite.close(); }
});

test("a private decision carries its exact rule, preserves a separate comparison and keeps unrelated limits out", async () => {
 const f = await personalMatieFixture();
 try {
  const rule = "工作日午休时我要马上入座、十分钟内上桌。";
  await f.store.remember({ reference:"owner:rule", kind:"owner", title:"Lunch", text:rule, direct:true },
   [{text:rule,category:"Dietary boundaries",basis:"statement"}]);
  const goal = "周末想比较两种清汤的口感。";
  await f.store.remember({ reference:"owner:broth", kind:"owner", title:"Soup", text:goal, direct:true },
   [{text:goal, category:"Exploration goals",basis:"statement"}]);
  const body = input("我的工作日午休只有半小时，什么情况换一家？周末比较两种清汤怎么点？");
  const response = await send(f, body, async function* (request: any) {
   assert.deepEqual(request.outputSchema.schema.required, ["reply"]);
   assert.ok(request.instructions.includes(rule));
   yield JSON.stringify({reply:"我会先点清汤。",comparison:"周末各点小份，配料另放。"});
  });
  assert.equal(response.turn.status, "completed");
  assert.ok(response.turn.reply.startsWith(`你保存的条件是「${rule}」`));
  assert.match(response.turn.reply,/换一家。[\s\S]*周末想比较[\s\S]*配料另放[\s\S]*相同份量/);
  const method = "各点一小份，配料另放，先尝相同份量的清汤。";
  const complete = await send(f, input("怎样比较两种清汤的口感？不改记忆。"), modelReply({ reply: method }));
  assert.equal(complete.turn.reply, method);
  const concise = "两份清汤分量相同，配料分开。";
  const alternate = await send(f, input("怎样公平比较清汤口感？不改记忆。"), modelReply({ reply: concise }));
  assert.equal(alternate.turn.reply, concise);
  const partial = await send(f, input("怎样比较两种清汤的口感？不改记忆。"), modelReply({ reply: "各点一小份，先尝相同份量的清汤。" }));
  assert.equal(partial.turn.reply, "各点一小份，先尝相同份量的清汤。\n\n配料另放，先尝原味。");
  const empty = await send(f, input("工作日午休什么情况换一家？不改记忆。"), modelReply({ reply: "   " }));
  assert.equal(empty.turn.status, "failed");
  assert.equal(empty.turn.reply, "");
  const price = await send(f, input("怎样比较套餐价格？只要点餐建议。"),modelReply({reply:"先问是否含税。",comparison:"按同样人数比较。"}));
  assert.equal(price.turn.reply, "先问是否含税。\n\n按同样人数比较。");
  assert.equal(response.events.filter((event: any)=>event.type==="text").map((event:any)=>event.text).join(""), response.turn.reply);
  const saved = await new PersonalChatStore(f.db, "site-owner").read(body.chatId);
  assert.equal(saved.turns[0].reply,response.turn.reply);
  const unrelated = await send(f, input("周末吃什么？请不要保存偏好。"), modelReply({reply:"试试小份的汤。"}));
  assert.equal(unrelated.turn.reply,"试试小份的汤。");
 } finally { f.sqlite.close(); }
});

test("meal recall can match a personal statement without disabling its explicit memory change", () => {
 assert.equal(adviceOnly("I always choose a spicy lunch."), false);
 assert.equal(adviceOnly("Please remember my lunch preference. Which dish should I order?"), false);
 assert.equal(adviceOnly("我喜欢面条，请记住。今天午饭吃什么？"), false);
 assert.equal(adviceOnly("可以推荐我吃什么？不要修改记忆。"), true);
 assert.equal(adviceOnly("我喜欢海鲜，这次别记下来。"), true);
 assert.equal(adviceOnly("What should I order for lunch?"), true);
});

test("read-only answers can use a model without schema support and never restart an interrupted stream", async () => {
 const f = await personalMatieFixture();
 try {
  const rejection = new ApiError(502,"MATIE_MODEL_REQUEST_REJECTED","Unsupported output schema.");
  const formats: boolean[] = [];
  const result = await send(f, input("What should I order for lunch?"), async function* (request: { outputSchema?: unknown }) {
   formats.push(Boolean(request.outputSchema));
   if (request.outputSchema) throw rejection;
   yield JSON.stringify({reply:"Try a small soup."});
  });
  assert.deepEqual(formats,[true,false]);
  assert.equal(result.turn.status,"completed");
  let attempts = 0;
  const stopped = await send(f, input("What should I order for lunch?"), async function* () {
   attempts++; yield '{"reply":"Only part'; throw rejection;
  });
  assert.equal(attempts,1);
  assert.equal(stopped.turn.status,"failed");
  assert.equal(stopped.turn.taste,undefined);
 } finally { f.sqlite.close(); }
});
