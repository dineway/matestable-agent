import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { PersonalChatStore, visibleTurn } from "@matestable/matie-server-sdk/chat/store";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { defaultPersonalModel } from "@matestable/matie-server-sdk/settings";
import { personalTextModel } from "@matestable/matie-server-sdk/model";
import { personalTasteHash } from "@matestable/matie-server-sdk/model/context";
import { sseData } from "@matestable/matie-contracts/stream";
import { ApiError } from "@matestable/matie-contracts/errors";
import { PersonalChatJobs, runPersonalChatJob } from "@matestable/matie-server-sdk/chat/jobs";

const input = () => ({ chatId: randomUUID(), requestId: randomUUID(), text: "Help me understand broth clarity.", retry: false });
const request = (body: unknown) => new Request("https://source.example/api/personal/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function events(response: Response) { const values: any[] = []; for await (const data of sseData(response.body!)) values.push(JSON.parse(data)); return values; }

test("accepted background questions survive a closed reader and execute once in conversation order", async () => {
	const f = await personalMatieFixture();
	const delivered: string[] = [], answers: string[] = [];
	const queue = { send: async ({ id }: { id: string }) => { delivered.push(id); } };
	const jobs = new PersonalChatJobs(f.db, "site-owner", queue);
	const first = input(), followup = { ...first, requestId: randomUUID(), text: "How long?" }, other = input();
	const complete = async function* () {
		answers.push("called");
		yield '{"reply":"Simmer gently.","memories":[],"forget":[]}';
	};
	try {
		await jobs.accept(first);
		await jobs.accept(first);
		await jobs.accept(followup);
		await jobs.accept(other);
		assert.equal((await jobs.rows(first.chatId)).length, 2);
		await assert.rejects(new PersonalChatJobs(f.db, "other-reader", queue).rows(first.chatId), { status: 403 });
		await runPersonalChatJob(f.db, followup.requestId, queue, { connection: {}, model: complete });
		assert.equal(answers.length, 0);
		await runPersonalChatJob(f.db, other.requestId, queue, { connection: {}, model: complete });
		await runPersonalChatJob(f.db, first.requestId, queue, { connection: {}, model: complete });
		assert.equal(delivered.at(-1), followup.requestId);
		await runPersonalChatJob(f.db, followup.requestId, queue, { connection: {}, model: complete });
		await runPersonalChatJob(f.db, first.requestId, queue, { connection: {}, model: complete });
		assert.equal(answers.length, 3);
		assert.deepEqual((await jobs.rows(first.chatId)).map(row => [row.state, row.turn?.reply]),
			[["completed", "Simmer gently."], ["completed", "Simmer gently."]]);
	} finally { f.sqlite.close(); }
});

test("personal background recovery preserves visible partial text and respects a paused failure", async () => {
	const f = await personalMatieFixture();
	const queue = { send: async () => {} };
	const jobs = new PersonalChatJobs(f.db, "site-owner", queue);
	const first = input(), followup = { ...first, requestId: randomUUID(), text: "How long?" };
	const reconnect = async function* () { yield '{"reply":"A complete answer.","memories":[],"forget":[]}'; };
	const interrupted = async function* () {
		yield '{"reply":"A partial answer';
		throw new ApiError(503, "MATIE_RUNNER_INTERRUPTED", "Disconnected");
	};
	try {
		await jobs.accept(first);
		await jobs.accept(followup);
		assert.deepEqual(await runPersonalChatJob(f.db, first.requestId, queue, { connection: {}, model: interrupted }), { retryAfter: 15 });
		assert.equal((await jobs.rows(first.chatId))[0].state, "waiting");
		f.sqlite.prepare("UPDATE matie_personal_chat_jobs SET available_at=0 WHERE id=?").run(first.requestId);
		await runPersonalChatJob(f.db, first.requestId, queue, { connection: {}, model: reconnect });
		const [restored, pending] = await jobs.rows(first.chatId);
		assert.deepEqual(restored.partials, ["A partial answer"]);
		assert.equal(restored.turn?.reply, "A complete answer.");
		assert.equal(pending.state, "queued");
		await runPersonalChatJob(f.db, followup.requestId, queue, { connection: {}, model: async function* () { throw new Error("Model failed"); } });
		assert.equal((await jobs.rows(first.chatId)).at(-1)?.state, "failed");
		await jobs.action(first.chatId, followup.requestId, "skip");
		assert.equal((await jobs.rows(first.chatId)).at(-1)?.state, "skipped");
	} finally { f.sqlite.close(); }
});

test("seeing a reply while it streams counts for that attempt only", async () => {
	const f = await personalMatieFixture(), queue = { send: async () => {} };
	const jobs = new PersonalChatJobs(f.db, "site-owner", queue), store = new PersonalChatStore(f.db, "site-owner");
	const first = input(), interrupted = input();
	const seen = async (chatId: string, id: string) => {
		const response = await personalRequest(new Request("https://source.example/api/personal/chat/seen", {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatId, id }),
		}), { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, chatQueue: queue });
		assert.equal(response.status, 200);
	};
	const status = async (chatId: string) => (await store.list(0, true)).find(chat => chat.id === chatId)?.status;
	const markLive = async (chatId: string) => {
		const turn = (await jobs.rows(chatId))[0].turn!;
		assert.equal(turn.status, "running");
		assert.ok(turn.replyKey);
		await seen(chatId, turn.replyKey);
		return turn.replyKey;
	};
	try {
		await jobs.accept(first);
		await runPersonalChatJob(f.db, first.requestId, queue, { connection: {}, model: async function* () {
			yield '{"reply":"First part';
			await markLive(first.chatId);
			yield ' and the end.","memories":[],"forget":[]}';
		} });
		assert.equal((await jobs.rows(first.chatId))[0].state, "completed");
		assert.equal(await status(first.chatId), null);

		await jobs.accept(interrupted);
		let previousKey = "";
		assert.deepEqual(await runPersonalChatJob(f.db, interrupted.requestId, queue, { connection: {}, model: async function* () {
			yield '{"reply":"First attempt';
			previousKey = await markLive(interrupted.chatId);
			throw new ApiError(503, "MATIE_RUNNER_INTERRUPTED", "Disconnected");
		} }), { retryAfter: 15 });
		f.sqlite.prepare("UPDATE matie_personal_chat_jobs SET available_at=0 WHERE id=?").run(interrupted.requestId);
		await runPersonalChatJob(f.db, interrupted.requestId, queue, { connection: {}, model: async function* () {
			yield '{"reply":"Replacement attempt.","memories":[],"forget":[]}';
		} });
		const replacementKey = (await jobs.rows(interrupted.chatId))[0].turn!.replyKey!;
		assert.notEqual(replacementKey, previousKey);
		await seen(interrupted.chatId, previousKey);
		assert.equal(await status(interrupted.chatId), "New reply");
		await seen(interrupted.chatId, replacementKey);
		assert.equal(await status(interrupted.chatId), null);
	} finally { f.sqlite.close(); }
});

test("chat stores before model access, keeps failure private and retries the same message without duplicate turns", async () => {
	const f = await personalMatieFixture(), store = new PersonalChatStore(f.db, "site-owner"), body = input();
	const context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false };
	try {
		assert.equal((await personalRequest(request({ ...body, requestId: "invalid" }), context)).status, 400);
		const failed = await events(await personalRequest(request(body), context));
		assert.equal(failed[0].type, "saved");
		assert.equal(failed.at(-1).turn.error_code, "MATIE_MODEL_KEY_REQUIRED");
		assert.equal((await store.read(body.chatId)).turns[0].status, "failed");
		let calls = 0;
		const model = async function* () { calls++; yield '{"reply":"Skim gently. '; yield 'Avoid a rolling boil.","memories":[],"forget":[]}'; };
		await events(await personalRequest(request(body), { ...context, model }));
		assert.equal(calls, 0, "ambiguous replays do not automatically charge for another attempt");
		const retried = await events(await personalRequest(request({ ...body, retry: true }), { ...context, model }));
		assert.equal(retried.at(-1).turn.status, "completed");
		assert.equal(retried.at(-1).turn.reply, "Skim gently. Avoid a rolling boil.");
		await events(await personalRequest(request({ ...body, retry: true }), { ...context, model }));
		assert.equal(calls, 1); assert.equal((await store.read(body.chatId)).turns.length, 1);
		assert.doesNotMatch(JSON.stringify(retried), /attempt_id|lease_until|taste_hash/);
		assert.equal((await personalRequest(request(body), { ...context, userId: "visitor" })).status, 403);
	} finally { f.sqlite.close(); }
});

test("sending while the conversation is archived cannot commit stale preflight checks", async () => {
	const f = await personalMatieFixture(), store = new PersonalChatStore(f.db, "site-owner"), body = input();
	try {
		const { turn } = await store.begin(body, defaultPersonalModel, "taste");
		await store.save(turn, "Simmer gently.", "completed");
		const next = { ...body, requestId: randomUUID(), text: "What about salt?" };
		const begin = await store.prepareBegin(next);
		const archived = await personalRequest(new Request("https://source.example/api/personal/chat/preferences", {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ chatId: body.chatId, action: "archive", revision: 0 }),
		}), { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false });
		assert.equal(archived.status, 200);
		await assert.rejects(begin(defaultPersonalModel, "taste"), { code: "MATIE_CHAT_CHANGED" });
		await assert.rejects(store.begin(next, defaultPersonalModel, "taste"), { code: "MATIE_CHAT_ARCHIVED" });
		assert.equal((await store.begin(body, defaultPersonalModel, "taste")).started, false);
		assert.equal(f.sqlite.prepare("SELECT count(*) AS count FROM matie_personal_turns").get()!.count, 1);
	} finally { f.sqlite.close(); }
});

test("Stop cannot overwrite a checkpoint that arrived after it read the turn", async () => {
	const f = await personalMatieFixture(), store = new PersonalChatStore(f.db, "site-owner");
	try {
		const { turn } = await store.begin(input(), defaultPersonalModel, "taste");
		await store.checkpoint(turn, "Warm");
		const stopper = new PersonalChatStore({
			all: f.db.all,
			batch: async statements => {
				await store.checkpoint(turn, "Warm rice with tea");
				return f.db.batch(statements);
			},
		}, "site-owner");
		await stopper.stop(turn.id);
		const saved = (await store.read(turn.chat_id)).turns[0];
		assert.equal(saved.status, "interrupted");
		assert.equal(saved.reply, "Warm rice with tea");
		await assert.rejects(store.checkpoint(turn, "Late reply"), { code: "MATIE_CHAT_INTERRUPTED" });
	} finally { f.sqlite.close(); }
});

test("chat leases prevent simultaneous replies, recover abandoned turns and fence old writers", async () => {
	const f = await personalMatieFixture(), store = new PersonalChatStore(f.db, "site-owner"), body = input();
	try {
		const first = await store.begin(body, defaultPersonalModel, "taste");
		assert.equal((await personalRequest(request(body), { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false })).status, 409);
		await assert.rejects(store.begin({ ...body, requestId: randomUUID() }, defaultPersonalModel, "taste"), { code: "MATIE_CHAT_BUSY" });
		f.sqlite.prepare("UPDATE matie_personal_turns SET lease_until=0 WHERE id=?").run(first.turn.id);
		assert.equal((await store.read(body.chatId)).turns[0].status, "interrupted");
		const resumed = await store.begin({ ...body, retry: true }, defaultPersonalModel, "taste");
		assert.notEqual(resumed.turn.attempt_id, first.turn.attempt_id);
		await assert.rejects(store.save(first.turn, "Late old reply", "completed"), { code: "MATIE_CHAT_INTERRUPTED" });
		await store.save(resumed.turn, "Current reply", "completed");
		assert.equal((await store.read(body.chatId)).turns[0].reply, "Current reply");
		assert.equal(visibleTurn(resumed.turn, false).status, "interrupted");
	} finally { f.sqlite.close(); }
});

test("forgotten evidence and old conversations stay out of later model context, and changed Taste invalidates an active answer", async () => {
	const f = await personalMatieFixture(), body = input(), seen: any[] = [];
	const context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: true };
	try {
		await f.store.remember({ reference: "profile:one", kind: "x-post", title: "Shared food note", direct: true, text: "I enjoy smoky broth. UNRELATED_PRIVATE_BIOGRAPHY" }, [{ text: "I enjoy smoky broth.", category: "Food & flavour", basis: "statement" }]);
		const model = async function* (value: unknown) { seen.push(value); yield JSON.stringify({ reply: "A first culinary answer.", memories: [], forget: [] }); };
		await events(await personalRequest(request({ ...body, text: "Consider my smoky broth preference." }), { ...context, model }));
		const memory = (await f.store.read()).memories[0];
		await f.store.edit(memory.id, { version: memory.version, remove: true });
		await events(await personalRequest(request({ ...body, requestId: randomUUID(), text: "What technique should I explore?" }), { ...context, model }));
		assert.doesNotMatch(JSON.stringify(seen), /UNRELATED_PRIVATE_BIOGRAPHY/);
		assert.doesNotMatch(JSON.stringify(seen[1]), /smoky broth|first culinary answer/i);
		const changes = async function* () {
			yield JSON.stringify({ reply: "A partial answer.", memories: [], forget: [] });
			await f.store.remember({ reference: "new:boundary", kind: "owner", title: "New boundary", direct: true, text: "Avoid peanuts." }, [{ text: "Avoid peanuts.", category: "Dietary boundaries", basis: "statement" }]);
		};
		const result = await events(await personalRequest(request({ ...body, requestId: randomUUID() }), { ...context, model: changes }));
		assert.equal(result.at(-1).turn.status, "interrupted");
		assert.equal(result.at(-1).turn.error_code, "MATIE_TASTE_CHANGED");
	} finally { f.sqlite.close(); }
});

test("a stopped or frozen chat cannot complete and deletion retention removes the old private conversation", async () => {
	const f = await personalMatieFixture(), destination = await personalMatieFixture("new-owner", "https://destination.example"), store = new PersonalChatStore(f.db, "site-owner");
	try {
		const stopped = await store.begin(input(), defaultPersonalModel, personalTasteHash(await f.store.read()));
		await store.stop(stopped.turn.id);
		await assert.rejects(store.save(stopped.turn, "Too late", "completed"), { code: "MATIE_CHAT_INTERRUPTED" });
		const active = await store.begin(input(), defaultPersonalModel, "current");
		const prepared = await f.transfer.prepare("https://destination.example", "delete");
		await assert.rejects(store.save(active.turn, "After transfer", "completed"), { code: "MATIE_CHAT_INTERRUPTED" });
		const receipt = await destination.transfer.restore(prepared.archive);
		await f.transfer.release(receipt);
		assert.equal((await store.list()).length, 0);
	} finally { f.sqlite.close(); destination.sqlite.close(); }
});

test("the compatible SDK adapter uses only the selected endpoint/model, streams content, and never retries or forwards a key across addresses", async () => {
	const sent: Array<{ url: string; body: any; headers: Headers }> = [];
	const fakeFetch: typeof fetch = async (url, options) => {
		sent.push({ url: String(url), body: JSON.parse(String(options?.body)), headers: new Headers(options?.headers) });
		return new Response(['data: {"choices":[{"delta":{"content":"A useful "},"finish_reason":null}]}\n\n',
			'data: {"choices":[{"delta":{"content":"reply."},"finish_reason":"stop"}]}\n\n', 'data: [DONE]\n\n'].join(""), { headers: { "Content-Type": "text/event-stream" } });
	};
	const model = personalTextModel({ ...defaultPersonalModel, reasoningEffort: "low" }, { apiKey: "synthetic-test-key", keyBaseUrl: defaultPersonalModel.baseUrl, fetch: fakeFetch });
	const outputSchema = { name: "fixture", schema: { type: "object", properties: {}, additionalProperties: false } };
	let reply = ""; for await (const part of model({ instructions: "Culinary context", messages: [{ role: "user", content: "Lunch?" }], outputSchema }, new AbortController().signal)) reply += part;
	assert.equal(reply, "A useful reply."); assert.equal(sent.length, 1);
	assert.equal(sent[0].url, "https://openrouter.ai/api/v1/chat/completions");
	assert.equal(sent[0].body.model, "deepseek/deepseek-v4.1-flash-1214");
	assert.deepEqual(sent[0].body.reasoning, { effort: "low" });
	assert.equal("reasoning_effort" in sent[0].body, false);
	assert.deepEqual(sent[0].body.response_format, { type: "json_schema", json_schema: { ...outputSchema, strict: true } });
	assert.deepEqual(sent[0].body.provider, { require_parameters: true });
	assert.equal(sent[0].headers.get("authorization"), "Bearer synthetic-test-key");
	const providerDefault = personalTextModel({ ...defaultPersonalModel, reasoningEffort: undefined }, { apiKey: "synthetic-test-key", keyBaseUrl: defaultPersonalModel.baseUrl, fetch: fakeFetch });
	for await (const _ of providerDefault({ instructions: "", messages: [] }, new AbortController().signal)) {}
	assert.equal("reasoning_effort" in sent[1].body, false);
	assert.equal("reasoning" in sent[1].body, false);
	assert.equal("response_format" in sent[1].body, false);
	const compatible = personalTextModel({ ...defaultPersonalModel, baseUrl: "https://gateway.example/v1" }, { apiKey: "synthetic-test-key", keyBaseUrl: "https://gateway.example/v1", fetch: fakeFetch });
	for await (const _ of compatible({ instructions: "", messages: [] }, new AbortController().signal)) {}
	assert.equal(sent[2].body.reasoning_effort, defaultPersonalModel.reasoningEffort);
	assert.equal("reasoning" in sent[2].body, false);
	assert.throws(() => personalTextModel({ ...defaultPersonalModel, baseUrl: "https://elsewhere.example/v1" }, { apiKey: "secret", keyBaseUrl: defaultPersonalModel.baseUrl }), { code: "MATIE_MODEL_KEY_ADDRESS_CHANGED" });
	assert.throws(() => personalTextModel({ ...defaultPersonalModel, mode: "codex" }, { apiKey: "secret" }), { code: "MATIE_CODEX_AUTH_REQUIRED" });
	let attempts = 0;
	const limited = personalTextModel(defaultPersonalModel, { apiKey: "synthetic-test-key", keyBaseUrl: defaultPersonalModel.baseUrl, fetch: async () => { attempts++; return Response.json({ error: { message: "PRIVATE_UPSTREAM_DETAIL" } }, { status: 429 }); } });
	await assert.rejects(async () => { for await (const _ of limited({ instructions: "", messages: [] }, new AbortController().signal)) { /* Consume through failure. */ } }, { code: "MATIE_MODEL_LIMIT" });
	assert.equal(attempts, 1);
});

test("matching account and conversation IDs never bridge independent chat histories", async () => {
 const first = await personalMatieFixture("same-owner"), second = await personalMatieFixture("same-owner"), body = input();
 const seen: string[] = [];
 const run = async (f: typeof first, text: string) => events(await personalRequest(request({ ...body, text }), {
  db: f.db, userId: "same-owner", setupAllowed: false, modelKeyAvailable: true,
  model: async function* (context) { seen.push(JSON.stringify(context)); yield JSON.stringify({ reply: "This instance's own reply.", memories: [], forget: [] }); },
 }));
 try {
  await run(first, "The first instance keeps my broth conversation.");
  const empty = await personalRequest(new Request(`https://second.example/api/personal/chat?id=${body.chatId}`), { db: second.db, userId: "same-owner", setupAllowed: false, modelKeyAvailable: true });
  assert.equal(empty.status, 404);
  await run(second, "The second instance starts its own tea conversation.");
  assert.doesNotMatch(seen[1], /first instance|broth conversation/);
  assert.doesNotMatch(JSON.stringify(await new PersonalChatStore(first.db, "same-owner").read(body.chatId)), /tea conversation/);
  assert.doesNotMatch(JSON.stringify(await new PersonalChatStore(second.db, "same-owner").read(body.chatId)), /broth conversation/);
 } finally { first.sqlite.close(); second.sqlite.close(); }
});

test("a personal question edit selects its own model context and preserves the other path after reopening", async () => {
 const f=await personalMatieFixture(), queue={send:async()=>{}};
 const owner="site-owner", jobs=new PersonalChatJobs(f.db,owner,queue), store=new PersonalChatStore(f.db,owner);
 const first=input(), second={...first,requestId:randomUUID(),text:"original-only phrase"};
 const bodies:string[]=[];
 const model=async function* (body: unknown) { bodies.push(JSON.stringify(body)); yield '{"reply":"A saved answer.","memories":[],"forget":[]}'; };
 async function finish(id:string) { await runPersonalChatJob(f.db,id,queue,{connection:{},model}); }
 try {
  await jobs.accept(first); await finish(first.requestId);
  await jobs.accept(second); await finish(second.requestId);
  const edited={...first,requestId:randomUUID(),text:"alternative-only phrase",editOf:{source:first.requestId,revision:""}};
  await jobs.accept(edited); await jobs.accept(edited); await finish(edited.requestId);
  assert.ok(bodies.at(-1)!.includes(edited.text)); assert.ok(!bodies.at(-1)!.includes(second.text)); assert.ok(!bodies.at(-1)!.includes(first.text));
  const selected=await store.read(first.chatId); assert.deepEqual(selected.turns.map(turn=>turn.id),[edited.requestId]);
  const command={action:"select",source:edited.requestId,target:first.requestId,revision:selected.questionVersions!.revision};
  const response=await personalRequest(new Request("https://source.example/api/personal/chat/branch",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chatId:first.chatId,command})}),
   {db:f.db,userId:owner,setupAllowed:false,modelKeyAvailable:true,chatQueue:queue});
  assert.equal(response.status,200);
  assert.deepEqual((await store.read(first.chatId)).turns.map(t=>t.id),[first.requestId,second.requestId]);
  assert.deepEqual((await jobs.rows(first.chatId)).map(j=>j.id),[first.requestId,second.requestId]);
  const from = (await store.read(first.chatId)).questionVersions!.revision;
  const regenerated = {...first,requestId:randomUUID(),editOf:{source:first.requestId,revision:from,regenerate:true}};
  await assert.rejects(jobs.accept({...regenerated,text:"Different prompt"}),{code:"MATIE_BRANCH_CHANGED"});
  await jobs.accept(regenerated); await jobs.accept(regenerated); await finish(regenerated.requestId);
  const alternative = await store.read(first.chatId);
  assert.deepEqual(alternative.turns.map(t=>[t.id,t.prompt]),[[regenerated.requestId,first.text]]);
  assert.ok(bodies.at(-1)!.includes(first.text)); assert.ok(!bodies.at(-1)!.includes(second.text));
  const restore = {...command,source:regenerated.requestId,revision:alternative.questionVersions!.revision};
  assert.equal((await personalRequest(new Request("https://source.example/api/personal/chat/branch",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chatId:first.chatId,command:restore})}),
   {db:f.db,userId:owner,setupAllowed:false,modelKeyAvailable:true,chatQueue:queue})).status,200);
  const archive=await f.transfer.export(6,true);
  const target=await personalMatieFixture("restored-owner","https://restored.example");
  try {
   await target.transfer.restore(archive);
   const restored=await new PersonalChatStore(target.db,"restored-owner").read(first.chatId);
   assert.deepEqual(restored.turns.map(turn=>turn.id),[first.requestId,second.requestId]);
   assert.deepEqual(restored.questionVersions?.groups[first.requestId],[first.requestId,edited.requestId,regenerated.requestId]);
  } finally { target.sqlite.close(); }
 } finally { f.sqlite.close(); }
});

test("a foreground personal edit atomically starts the edited turn on the selected path", async () => {
 const f=await personalMatieFixture(), first=input(), edited={...first,requestId:randomUUID(),text:"Could I steam it instead?",editOf:{source:first.requestId,revision:""}};
 const context={db:f.db,userId:"site-owner",setupAllowed:false,modelKeyAvailable:true,
  model:async function* () { yield '{"reply":"Steam gently.","memories":[],"forget":[]}'; }};
 try {
  assert.equal((await events(await personalRequest(request(first),context))).at(-1).turn.status,"completed");
  assert.equal((await events(await personalRequest(request(edited),context))).at(-1).turn.status,"completed");
  const selected=await new PersonalChatStore(f.db,"site-owner").read(first.chatId);
  assert.deepEqual(selected.turns.map(t=>t.prompt),[edited.text]);
  assert.deepEqual(selected.questionVersions!.groups[first.requestId],[first.requestId,edited.requestId]);
  const regenerated = {...edited,requestId:randomUUID(),editOf:{source:edited.requestId,revision:selected.questionVersions!.revision,regenerate:true}};
  assert.equal((await events(await personalRequest(request(regenerated),context))).at(-1).turn.status,"completed");
  assert.deepEqual((await new PersonalChatStore(f.db,"site-owner").read(first.chatId)).turns.map(t=>[t.id,t.prompt]),[[regenerated.requestId,edited.text]]);
 } finally { f.sqlite.close(); }
});

test("owner questions can recall a trip without disclosing routes or adding human preferences", async () => {
 const { fixture, bag, planner, start } = await import("./helpers/personal-game.ts");
 const f = await fixture();
 try {
  await f.game.start(bag(), planner);
  f.setNow(new Date(start.getTime()+300_000));
  await f.game.settle();
  let instructions="";
  const model=async function* (options:{instructions:string}) {
   instructions=options.instructions;
   yield JSON.stringify({reply:"I remember my little adventure.",memories:[],forget:[]});
  };
  const context={ db:f.db,userId:"site-owner",setupAllowed:false,modelKeyAvailable:false,model };
  await events(await personalRequest(request({...input(),text:"What do you remember most about your virtual trip to Fixture Cafe?"}),context));
  assert.match(instructions,/Fixture Cafe/);
  assert.doesNotMatch(instructions,/PRIVATE_WISH_SENTINEL|Synthetic route fixture|151\.21/);
  assert.equal((await f.store.read()).memories.length,0);
  await events(await personalRequest(request(input()),context));
  assert.doesNotMatch(instructions,/Fixture Cafe/);
 } finally { f.sqlite.close(); }
});
