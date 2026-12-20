import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createNodeMatieServer, openNodeTasteDatabase } from "../packages/matie-server/examples/node-host.mjs";
import { verifyMatieHttpContract } from "../packages/matie-server/examples/conformance.mjs";
import { createRawMatieClient } from "../packages/matie-server/examples/raw-client.mjs";
import { PersonalTasteStore } from "@matestable/matie-server-sdk/taste";

async function fixture() {
 const storage = openNodeTasteDatabase(":memory:");
 const migrations = new URL("./migrations/", import.meta.resolve("@matestable/matie-server-sdk/package.json"));
 for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) storage.sqlite.exec(await readFile(new URL(file, migrations), "utf8"));
 await new PersonalTasteStore(storage.db, "conformance-owner").initialize();
 const port = await new Promise((resolve, reject) => { const probe = createServer(); probe.once("error", reject); probe.listen(0, "127.0.0.1", () => { const port = probe.address().port; probe.close(() => resolve(port)); }); });
 const origin = `http://127.0.0.1:${port}`; let calls = 0, wait = false, aborted = false;
 const model = async function* (_input, signal) {
  calls++; yield '{"reply":"酸味 balances richness';
  if (wait) await new Promise((_, reject) => { const stop = () => { aborted = true; reject(signal.reason); }; if (signal.aborted) stop(); else signal.addEventListener("abort", stop, { once: true }); });
  yield '.","memories":[],"forget":[]}';
 };
 const headers = () => ({ Authorization: "Bearer isolated-conformance-token" });
 const server = createNodeMatieServer({ origin, db: storage.db, authenticate: request => request.headers.get("Authorization") === headers().Authorization ? "conformance-owner" : null, setupAllowed: false, modelKeyAvailable: false, model });
 await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
 return { origin, baseUrl: `${origin}/api/personal`, headers, storage, server, get calls() { return calls; }, get aborted() { return aborted; }, wait: () => { wait = true; },
  close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); storage.close(); } };
}

test("a custom Node host passes the SDK-independent probe and keeps replay inference singular", async () => {
 const f = await fixture();
 try {
  const result = await verifyMatieHttpContract({ baseUrl: f.baseUrl, headers: () => new Headers(f.headers()), expectedReply: "酸味 balances richness." });
  assert.ok(Object.values(result).every(Boolean)); assert.equal(f.calls, 1);
  const mcp = await fetch(f.origin + "/mcp", { method: "POST", headers: { ...f.headers(), "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
  assert.equal(mcp.status, 200); assert.ok((await mcp.json()).result.tools.some(tool => tool.name === "matie_recall"));
 } finally { await f.close(); }
});

test("a request target cannot replace the configured origin to bypass the SDK's origin check", async () => {
 const f = await fixture();
 try {
  const response = await fetch(f.origin + "//attacker.invalid/api/personal/taste/field", { method: "POST", headers: { ...f.headers(), Origin: "http://attacker.invalid", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(response.status, 400);
  const direct = await fetch(f.baseUrl + "/taste/field", { method: "POST", headers: { ...f.headers(), Origin: "http://attacker.invalid", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(direct.status, 403);
  assert.equal(f.storage.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_memories").get().n, 0);
 } finally { await f.close(); }
});

test("disconnecting the Node stream aborts the model and retains an interrupted turn", { timeout: 10_000 }, async () => {
 const f = await fixture(), controller = new AbortController();
 const client = createRawMatieClient({ baseUrl: f.baseUrl, headers: f.headers });
 try {
  f.wait(); const input = { chatId: randomUUID(), requestId: randomUUID(), text: "Stop this isolated fixture." };
  await assert.rejects(client.chat(input, { signal: controller.signal, onEvent: event => { if (event.type === "text") controller.abort(); } }));
  for (let i = 0; i < 100 && !f.aborted; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.aborted, true); await client.stop(input.requestId);
  assert.equal((await client.conversation(input.chatId)).turns[0].status, "interrupted"); assert.equal(f.calls, 1);
 } finally { controller.abort(); await f.close(); }
});
