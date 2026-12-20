import test from "node:test";
import assert from "node:assert/strict";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { initializePersonalX, learnPersonalXPost, personalXStatus } from "@matestable/matie-server-sdk/social/x";
import { culinaryContext } from "@matestable/matie-server-sdk/model/context";
import { PersonalTasteStore } from "@matestable/matie-server-sdk/taste";
import { personalPublicTaste } from "@matestable/matie-server-sdk/taste";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";
import { personalRequest } from "@matestable/matie-server-sdk/http";

const profileUrl = "https://x.com/fixture_diner";
const post = { profileUrl, postUrl: "https://x.com/fixture_diner/status/12345678901", intent: "initial-setup", original: true,
	text: "I like a clear broth. I want to understand gentle simmering.", memories: [{ category: "Food & flavour", basis: "statement", text: "I like a clear broth.", quote: "I like a clear broth." }] };
const setup = { profileUrl, framework: "craft-curious", access: "available", reason: "An interest in understanding broth preparation.", evidencePostIds: ["12345678901"] };

test("a starting framework is inspectable and portable without creating or projecting personal facts", async () => {
	const f = await personalMatieFixture(), destination = await personalMatieFixture("new-owner", "https://destination.example");
	try {
		const state = await initializePersonalX(f.store, { ...setup, access: "unavailable", evidencePostIds: [], reason: "No account content could be read. This is a provisional learning lens." });
		assert.equal(state.setups[0].access, "unavailable"); assert.equal(state.automaticPolling, false);
		const snapshot = await f.store.read();
		assert.equal(snapshot.memories.length, 0);
		assert.equal(culinaryContext(snapshot, "broth").judgments.length, 0);
		assert.ok(Object.values(personalPublicTaste(snapshot)).every(value => value === ""));
		const archive = await f.transfer.export();
		const restored = await destination.transfer.restore(archive);
		assert.equal(personalXStatus(await destination.store.read()).setups[0].framework.id, "craft-curious");
		assert.equal((await destination.store.read()).writable, false);
		assert.ok(restored);
	} finally { f.sqlite.close(); destination.sqlite.close(); }
});

test("original source quotes and captured post references support a truthful initial framework match", async () => {
	const f = await personalMatieFixture();
	try {
		await assert.rejects(initializePersonalX(f.store, setup), { code: "TASTE_X_EVIDENCE_MISSING" });
		await learnPersonalXPost(f.store, post);
		const state = await initializePersonalX(f.store, setup);
		assert.equal(state.setups[0].framework.id, "craft-curious"); assert.equal(state.totalPosts, 1);
		assert.equal(state.recentPosts[0].judgments, 1);
		const snapshot = await f.store.read();
		assert.equal(snapshot.memories[0].text, post.memories[0].text);
		assert.deepEqual(culinaryContext(snapshot, "broth").judgments.map(note => note.text), [post.memories[0].text]);
		await initializePersonalX(f.store, { ...setup, profileUrl: "https://twitter.com/FIXTURE_DINER?lang=en" });
		assert.equal((await f.store.read()).sources.length, 2);
	} finally { f.sqlite.close(); }
});

test("third-party posts, reposts and invented quotes cannot confirm the owner's Taste", async () => {
	const f = await personalMatieFixture();
	try {
		await assert.rejects(learnPersonalXPost(f.store, { ...post, postUrl: "https://x.com/other_author/status/23456789012" }), { code: "TASTE_X_AUTHOR_MISMATCH" });
		await assert.rejects(learnPersonalXPost(f.store, { ...post, original: false }), { code: "TASTE_X_AUTHOR_MISMATCH" });
		await assert.rejects(learnPersonalXPost(f.store, { ...post, memories: [{ ...post.memories[0], quote: "Not in the actual post." }] }), { code: "TASTE_X_QUOTE_INVALID" });
		await assert.rejects(learnPersonalXPost(f.store, { ...post, intent: "user-shared", postUrl: "https://x.com/other_author/status/23456789012" }), { code: "TASTE_X_CONFIRMATION_REQUIRED" });
		await learnPersonalXPost(f.store, { ...post, intent: "user-shared", postUrl: "https://x.com/other_author/status/23456789012", memories: [{ ...post.memories[0], basis: "inference", text: "The shared post may suggest an interest in broths." }] });
		assert.equal((await f.store.read()).memories[0].basis, "inference");
		assert.ok(Object.values(personalPublicTaste(await f.store.read())).every(value => value === ""));
	} finally { f.sqlite.close(); }
});

test("canonical post identity preserves corrections and forgetting across aliases and interrupted replay", async () => {
	const f = await personalMatieFixture();
	try {
		await learnPersonalXPost(f.store, post);
		const memory = (await f.store.read()).memories[0];
		await f.store.edit(memory.id, { version: 1, remove: true });
		await learnPersonalXPost(f.store, { ...post, intent: "user-shared", postUrl: "https://mobile.twitter.com/FIXTURE_DINER/status/12345678901/photo/1?s=20" });
		const snapshot = await f.store.read();
		assert.equal(snapshot.sources.length, 1); assert.equal(snapshot.memories.length, 1);
		assert.ok(snapshot.memories[0].deleted_at); assert.equal(personalXStatus(snapshot).recentPosts[0].judgments, 0);
		await f.transfer.prepare("https://destination.example", "retain");
		await assert.rejects(learnPersonalXPost(f.store, { ...post, postUrl: "https://x.com/fixture_diner/status/34567890123" }), { code: "TASTE_BACKUP_READ_ONLY" });
	} finally { f.sqlite.close(); }
});

test("X learning rejects non-X sources and keeps private setup consistent through MCP and HTTP", async () => {
	const f = await personalMatieFixture(), context = { db: f.db, userId: "site-owner", modelKeyAvailable: false, setupAllowed: false };
	const invoke = async (name: string, args: unknown = {}) => (await personalMcp(new Request("https://source.example/mcp", { method: "POST", headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }), context)).json();
	const call = async (name: string, args: unknown = {}) => (await invoke(name, args)).result;
	try {
		for (const url of ["https://instagram.com/fixture_diner", "https://x.com.evil.example/fixture_diner", "https://x.com/home", "http://x.com/fixture_diner", "https://key@x.com/fixture_diner"])
			await assert.rejects(initializePersonalX(f.store, { ...setup, profileUrl: url, evidencePostIds: [] }), { code: "TASTE_X_URL_INVALID" });
		assert.equal((await call("matie_taste_frameworks")).structuredContent.frameworks.length, 4);
		assert.equal((await call("matie_learn_x_post", post)).isError, false);
		assert.equal((await call("matie_initialize_x", setup)).isError, false);
		const web = await (await personalRequest(new Request("https://source.example/api/personal/x"), context)).json();
		assert.equal(web.totalPosts, 1); assert.equal(web.setups[0].framework.id, "craft-curious");
		for (const userId of [null, "visitor"]) assert.equal((await personalRequest(new Request("https://source.example/api/personal/x"), { ...context, userId })).status, userId ? 403 : 401);
		const rejected = await invoke("matie_learn_x_post", { ...post, intent: "scheduled-poll" });
		assert.equal(rejected.error.code, -32602);
	} finally { f.sqlite.close(); }
});

test("an unavailable X setup can recover with versioned evidence while identical retries preserve its history", async () => {
 const f = await personalMatieFixture(), destination = await personalMatieFixture("new-owner", "https://destination.example");
 try {
  const provisional = await initializePersonalX(f.store, { ...setup, framework: "everyday-local", access: "unavailable", evidencePostIds: [], reason: "Account content could not be read." });
  assert.equal(provisional.setups[0].version, 1);
  assert.equal(provisional.setups[0].initialCaptureOpen, true);
  await learnPersonalXPost(f.store, post);
  await assert.rejects(initializePersonalX(f.store, setup), { code: "TASTE_X_CHANGED" });
  const recovered = await initializePersonalX(f.store, { ...setup, version: 1 });
  assert.equal(recovered.setups[0].access, "available"); assert.equal(recovered.setups[0].version, 2);
  assert.equal(recovered.setups[0].initialCaptureOpen, false); assert.equal(recovered.totalSetups, 1);
  assert.equal(recovered.history[0].access, "unavailable");
  const snapshot = await f.store.read();
  await initializePersonalX(f.store, { ...setup, version: 1, profileUrl: "https://twitter.com/FIXTURE_DINER" });
  assert.equal((await f.store.read()).revision, snapshot.revision);
  await assert.rejects(initializePersonalX(f.store, { ...setup, version: 1, reason: "A competing assessment" }), { code: "TASTE_X_CHANGED" });
  const archive = await f.transfer.export(); await destination.transfer.restore(archive);
  const restored = personalXStatus(await destination.store.read());
  assert.equal(restored.setups[0].version, 2); assert.equal(restored.history[0].access, "unavailable");
  assert.deepEqual(culinaryContext(await destination.store.read(), "broth").judgments.map(note => note.text), [post.memories[0].text]);
 } finally { f.sqlite.close(); destination.sqlite.close(); }
});

test("completed setup closes timeline capture but accepts deliberate posts and unchanged original retries", async () => {
 const f = await personalMatieFixture();
 try {
  await learnPersonalXPost(f.store, post); await initializePersonalX(f.store, setup);
  const repeat = await learnPersonalXPost(f.store, post); assert.equal(repeat.capture, "already-captured");
  const later = { ...post, postUrl: "https://x.com/fixture_diner/status/34567890123" };
  await assert.rejects(learnPersonalXPost(f.store, later), { code: "TASTE_X_SETUP_COMPLETE" });
  const shared = await learnPersonalXPost(f.store, { ...later, intent: "user-shared" }); assert.equal(shared.capture, "created");
  await initializePersonalX(f.store, { ...setup, version: 1, access: "unavailable", evidencePostIds: [], reason: "An explicit later reading was unavailable." });
  assert.equal(personalXStatus(await f.store.read()).setups[0].initialCaptureOpen, false, "A failed later reading cannot reopen initial account capture");
  await assert.rejects(learnPersonalXPost(f.store, { ...later, postUrl: "https://x.com/fixture_diner/status/45678901234" }), { code: "TASTE_X_SETUP_COMPLETE" });
 } finally { f.sqlite.close(); }
});

test("changed post text and indirect originals cannot masquerade as accepted source evidence", async () => {
 const f = await personalMatieFixture();
 try {
  await learnPersonalXPost(f.store, post);
  const before = await f.store.read();
  await assert.rejects(learnPersonalXPost(f.store, { ...post, text: post.text + " Changed ending." }), { code: "TASTE_X_POST_CHANGED" });
  assert.equal((await f.store.read()).revision, before.revision);
  await learnPersonalXPost(f.store, { ...post, postUrl: "https://x.com/fixture_diner/status/23456789012", original: false, intent: "user-shared", memories: [] });
  await assert.rejects(initializePersonalX(f.store, { ...setup, evidencePostIds: ["23456789012"] }), { code: "TASTE_X_EVIDENCE_MISSING" });
 } finally { f.sqlite.close(); }
});


test("legacy unavailable observations remain readable and can resume without rewriting their source", async () => {
 const f = await personalMatieFixture();
 try {
  const original = { ...setup, access: "unavailable", evidencePostIds: [], reason: "Original unavailable reading" };
  await f.store.remember({ reference: "x-framework:fixture_diner", kind: "persona", title: "Old framework", url: profileUrl,
   text: JSON.stringify({ format: "matie-x-framework/1", setup: original }) }, []);
  const before = await f.store.read();
  assert.equal(personalXStatus(before).setups[0].version, 1);
  await learnPersonalXPost(f.store, post);
  const result = await initializePersonalX(f.store, { ...setup, version: 1 });
  assert.equal(result.setups[0].version, 2); assert.equal(result.history[0].reason, original.reason);
  assert.deepEqual((await f.store.read()).sources.find(source => source.id === before.sources[0].id), before.sources[0]);
 } finally { f.sqlite.close(); }
});

test("concurrent framework revisions cannot silently overwrite one another", async () => {
 const f = await personalMatieFixture();
 try {
  await initializePersonalX(f.store, { ...setup, access: "unavailable", evidencePostIds: [] });
  const results = await Promise.allSettled(["First observation", "Competing observation"].map(reason => initializePersonalX(f.store,
   { ...setup, version: 1, access: "partial", evidencePostIds: [], reason })));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const failure = results.find(result => result.status === "rejected") as PromiseRejectedResult;
  assert.equal(failure.reason.status, 409);
  const state = personalXStatus(await f.store.read()); assert.equal(state.setups[0].version, 2); assert.equal(state.totalHistory, 1);
 } finally { f.sqlite.close(); }
});

test("closing setup between post validation and commit prevents late timeline capture", async t => {
 const f = await personalMatieFixture();
 try {
  const remember = f.store.remember.bind(f.store), other = new PersonalTasteStore(f.db, "site-owner");
  t.mock.method(f.store, "remember", async (source: unknown, memories: unknown, revision?: number) => {
   await initializePersonalX(other, { ...setup, access: "available", evidencePostIds: [], reason: "Account reading completed without culinary posts." });
   return remember(source, memories, revision);
  });
  await assert.rejects(learnPersonalXPost(f.store, post), { code: "TASTE_CHANGED" });
  const state = personalXStatus(await f.store.read()); assert.equal(state.totalPosts, 0); assert.equal(state.setups[0].initialCaptureOpen, false);
 } finally { f.sqlite.close(); }
});
