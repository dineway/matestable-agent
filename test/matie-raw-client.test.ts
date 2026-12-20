import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtemp, copyFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createRawMatieClient } from "@matestable/matie-server-sdk/examples/raw-client";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { ApiError } from "@matestable/matie-contracts/errors";
import { chatEventSchema, conversationSchema } from "@matestable/matie-contracts/chat";
import { personalStateSchema } from "@matestable/matie-contracts/personal";
import { tasteDocumentSchema } from "@matestable/matie-contracts/taste-ui";
import { transferBundleSchema, transferReceiptSchema, transferStatusSchema } from "@matestable/matie-server-sdk/http/contracts";
import { tasteReleaseSchema } from "@matestable/matie-server-sdk/transfer";
import { personalMatieFixture } from "./helpers/personal-matie.ts";

async function fixture() {
 const f = await personalMatieFixture(); let calls = 0, mode = "success", aborted = false;
 const model = async function* (_request: unknown, signal: AbortSignal) {
  calls++; yield '{"reply":"酸味可以平衡浓郁。';
  if (mode === "failed") throw new ApiError(429, "MATIE_MODEL_LIMIT", "Fixture allowance reached.");
  if (mode === "wait") await new Promise<void>((_resolve, reject) => signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true }));
  yield ' Add it gradually.","memories":[],"forget":[]}';
 };
 const server = createServer(async (incoming, outgoing) => {
  const controller = new AbortController(); outgoing.once("close", () => { if (!outgoing.writableEnded) controller.abort(); });
  try {
   const chunks: Buffer[] = []; for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
   const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
   const request = new Request(origin + incoming.url, { method: incoming.method, headers: incoming.headers as HeadersInit,
    body: chunks.length ? Buffer.concat(chunks) : undefined, signal: controller.signal });
   const response = await personalRequest(request, { db: f.db, userId: incoming.headers.authorization === "Bearer fixture-owner" ? "site-owner" : null, setupAllowed: false, modelKeyAvailable: false, model });
   outgoing.writeHead(response.status, Object.fromEntries(response.headers));
   if (response.body) for await (const chunk of response.body) {
    if (outgoing.destroyed) break;
    for (let offset = 0; offset < chunk.length; offset += 7) outgoing.write(chunk.subarray(offset, offset + 7));
   }
   if (!outgoing.destroyed) outgoing.end();
  } catch { if (!outgoing.destroyed) { if (!outgoing.headersSent) outgoing.writeHead(500); outgoing.end(); } }
 });
 await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
 const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/personal`;
 return { ...f, baseUrl, client: createRawMatieClient({ baseUrl, headers: () => ({ Authorization: "Bearer fixture-owner" }) }),
  get calls() { return calls; }, get aborted() { return aborted; }, mode: (value: string) => { mode = value; },
  close: async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); f.sqlite.close(); } };
}

test("the Fetch-only client edits private Taste and consumes/replays a real fragmented UTF-8 chat", async () => {
 const f = await fixture();
 try {
  assert.equal(personalStateSchema.parse(await f.client.request("state")).writable, true);
  await assert.rejects(createRawMatieClient({ baseUrl: f.baseUrl }).document(), { status: 401 });
  const doc = tasteDocumentSchema.parse(await f.client.document()), field = doc.fields.find(item => item.id === "flavour:judgments")!;
  const change = { cabinet: "flavour", field: field.id, version: field.version, value: "I enjoy balanced broth." };
  const saved = tasteDocumentSchema.parse(await f.client.saveField(change)); assert.equal(saved.fields.find(item => item.id === field.id)!.value, change.value);
  await assert.rejects(f.client.saveField({ ...change, value: "An older competing edit" }), { status: 409 });
  const input = { chatId: randomUUID(), requestId: randomUUID(), text: "How can I balance my soup?" }, events: any[] = [];
  const completed = await f.client.chat(input, { onEvent: (event: unknown) => events.push(chatEventSchema.parse(event)) });
  assert.equal(completed.status, "completed"); assert.equal(completed.reply, "酸味可以平衡浓郁。 Add it gradually.");
  assert.equal(events[0].type, "saved"); assert.ok(events.some(event => event.type === "text")); assert.equal(events.at(-1).type, "done");
  const conversation = conversationSchema.parse(await f.client.conversation(input.chatId)); assert.equal(conversation.turns[0].reply, completed.reply);
  assert.equal((await f.client.chat(input)).reply, completed.reply); assert.equal(f.calls, 1);
 } finally { await f.close(); }
});

test("HTTP 200 with a failed terminal turn stays failed and only explicit retry runs the provider again", async () => {
 const f = await fixture();
 try {
  f.mode("failed"); const input = { chatId: randomUUID(), requestId: randomUUID(), text: "Balance this dish." };
  await assert.rejects(f.client.chat(input), (error: any) => error.code === "MATIE_MODEL_LIMIT" && error.turn.status === "failed" && error.turn.reply.includes("酸味"));
  await assert.rejects(f.client.chat(input), { code: "MATIE_MODEL_LIMIT" }); assert.equal(f.calls, 1);
  f.mode("success"); assert.equal((await f.client.chat({ ...input, retry: true })).status, "completed"); assert.equal(f.calls, 2);
 } finally { await f.close(); }
});

test("cancelling a raw client stops the underlying request and retains an interrupted message", { timeout: 10_000 }, async () => {
 const f = await fixture(), controller = new AbortController();
 try {
  f.mode("wait"); const input = { chatId: randomUUID(), requestId: randomUUID(), text: "Stop this test reply." };
  await assert.rejects(f.client.chat(input, { signal: controller.signal, onEvent: (event: any) => { if (event.type === "text") controller.abort(); } }));
  for (let n = 0; n < 100 && !f.aborted; n++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(f.aborted, true); await f.client.stop(input.requestId);
  const conversation = conversationSchema.parse(await f.client.conversation(input.chatId)); assert.equal(conversation.turns[0].status, "interrupted"); assert.equal(f.calls, 1);
 } finally { controller.abort(); await f.close(); }
});

test("a partial stream is never completion and credentials cannot escape the configured API", async () => {
 let calls = 0;
 const input = { chatId: randomUUID(), requestId: randomUUID(), text: "Fixture" };
 const client = createRawMatieClient({ baseUrl: "https://matie.example/api/personal", headers: () => ({ Authorization: "Bearer fixture-owner" }), fetch: async (_url: unknown, init: RequestInit) => {
  calls++; assert.equal(init.redirect, "manual");
  return new Response('data: {"type":"text","text":"unfinished"}\n\n', { headers: { "Content-Type": "text/event-stream", "Matie-API-Version": "1" } });
 } });
 await assert.rejects(client.chat(input), { code: "MATIE_STREAM_INTERRUPTED" }); assert.equal(calls, 1);
 for (const path of ["https://other.example/collect", "../../outside", "https://user:password@matie.example/api/personal/state"])
  await assert.rejects(client.request(path), { code: "MATIE_ADDRESS_INVALID" });
 assert.equal(calls, 1);
 const redirected = createRawMatieClient({ baseUrl: "https://matie.example/api/personal", fetch: async () => { calls++; return new Response(null, { status: 307, headers: { Location: "https://other.example" } }); } });
 await assert.rejects(redirected.document(), { status: 307 }); assert.equal(calls, 2);
});

test("the documented raw HTTP handoff preserves one writer and supports acknowledgement replay", async () => {
 const source = await fixture(), destination = await fixture();
 try {
  const doc = await source.client.document(), field = doc.fields.find((item: any) => item.id === "flavour:judgments");
  await source.client.saveField({ cabinet: "flavour", field: field.id, version: field.version, value: "I enjoy balanced broth." });
  const prepared = transferBundleSchema.parse(await source.client.request("transfer/prepare", { destination: new URL(destination.baseUrl).origin, retention: "retain" }));
  assert.equal(transferStatusSchema.parse(await source.client.request("transfer/status")).writable, false);
  assert.deepEqual(await source.client.request("transfer/resume", { id: prepared.transferId }), prepared);
  const receipt = transferReceiptSchema.parse(await destination.client.request("transfer/restore", { archive: prepared.archive }));
  assert.deepEqual(await destination.client.request("transfer/restore", { archive: prepared.archive }), receipt);
  assert.equal(transferStatusSchema.parse(await destination.client.request("transfer/status")).writable, false);
  const confirmation = { transferId: receipt.transferId, digest: receipt.digest, destination: receipt.destination };
  const release = tasteReleaseSchema.parse(await source.client.request("transfer/release", confirmation));
  assert.deepEqual(await source.client.request("transfer/release", confirmation), release);
  await assert.rejects(destination.client.request("transfer/activate", { ...release, signature: "A".repeat(86) }), { status: 403 });
  assert.deepEqual(await destination.client.request("transfer/activate", release), { activated: true });
  assert.deepEqual(await destination.client.request("transfer/activate", release), { activated: true });
  assert.equal(transferStatusSchema.parse(await destination.client.request("transfer/status")).writable, true);
  assert.equal(transferStatusSchema.parse(await source.client.request("transfer/status")).writable, false);
  assert.equal((await destination.client.document()).fields.find((item: any) => item.id === field.id).value, "I enjoy balanced broth.");
 } finally { await source.close(); await destination.close(); }
});

test("a copied raw client runs in a separate Node process with no installed SDK dependencies", async () => {
 const f = await fixture(), directory = await mkdtemp(join(tmpdir(), "matie-independent-client-"));
 try {
  await copyFile(fileURLToPath(import.meta.resolve("@matestable/matie-server-sdk/examples/raw-client")), join(directory, "raw-client.mjs"));
  await writeFile(join(directory, "use.mjs"), `import { createRawMatieClient } from './raw-client.mjs';
const client = createRawMatieClient({ baseUrl: process.argv[2], headers: () => ({Authorization:'Bearer fixture-owner'}) });
const document = await client.document();
const field = document.fields.find(item => item.id === 'flavour:judgments');
const saved = await client.saveField({cabinet:field.cabinet,field:field.id,version:field.version,value:'I enjoy balanced broth.'});
const turn = await client.chat({chatId:crypto.randomUUID(),requestId:crypto.randomUUID(),text:'How can I balance this soup?'});
console.log(JSON.stringify({saved:saved.fields.some(item => item.value==='I enjoy balanced broth.'),status:turn.status}));
`);
  const { stdout } = await promisify(execFile)(process.execPath, [join(directory, "use.mjs"), f.baseUrl], { cwd: directory });
  assert.deepEqual(JSON.parse(stdout), { saved: true, status: "completed" }); assert.equal(f.calls, 1);
 } finally { await f.close(); await rm(directory, { recursive: true, force: true }); }
});
