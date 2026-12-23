import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { LocalChatGPTPlan } from "@matestable/matie-server-sdk/codex/local";
const serverRequire = createRequire(resolve("packages/matie-server/package.json"));
const { SignJWT, generateKeyPair, exportJWK } = await import(serverRequire.resolve("jose"));
const issuer = "https://auth.openai.com", planScope = "chatgpt.tokens.use.direct";

async function fixture() {
 const directory = await mkdtemp(join(tmpdir(), "matie-plan-test-")), keys = await generateKeyPair("RS256");
 const jwk = { ...await exportJWK(keys.publicKey), kid: "fixture", alg: "RS256", use: "sig" };
 let authorization, now = Date.now(), grants = 0, refreshes = 0;
 const controls = { subject: "owner", scope: `openid profile email offline_access resource.invoke ${planScope}`, refreshError: null, stream: "complete", badNonce: false, revocationStatus: 200, onResponse: null };
 const requests = [];
 const fetcher = async (url, init) => {
  const path = String(url); requests.push({ path, init }); assert.equal(init?.redirect, "manual");
  if (path.endsWith("/.well-known/jwks.json")) return Response.json({ keys: [jwk] });
  if (path.endsWith("/oauth/token")) {
   const params = new URLSearchParams(init.body);
   assert.equal(params.get("resource"), "https://api.openai.com/v1"); assert.equal(params.get("client_id"), "oaiapp_fixture");
   if (params.get("grant_type") === "refresh_token") {
    refreshes++; assert.equal(params.has("scope"), false);
    if (controls.refreshError) return Response.json({ error: controls.refreshError }, { status: controls.refreshError === "server_error" ? 503 : 400 });
    return Response.json({ access_token: `fixture-access-refreshed-${refreshes}`, refresh_token: `fixture-refresh-${refreshes}`, expires_in: 120 });
   }
   grants++; assert.equal(params.get("redirect_uri"), authorization.searchParams.get("redirect_uri"));
   assert.equal(createHash("sha256").update(params.get("code_verifier")).digest("base64url"), authorization.searchParams.get("code_challenge"));
   const idToken = await new SignJWT({ nonce: controls.badNonce ? "wrong-nonce" : authorization.searchParams.get("nonce"), email: "fixture@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "fixture" }).setIssuer(issuer).setAudience("oaiapp_fixture").setSubject(controls.subject).setExpirationTime("5m").setIssuedAt().sign(keys.privateKey);
   return Response.json({ access_token: `fixture-access-${grants}`, refresh_token: `fixture-refresh-${grants}`, id_token: idToken, expires_in: 120, scope: controls.scope });
  }
  if (path.endsWith("/oauth/revoke")) return new Response(null, { status: controls.revocationStatus });
  if (path === "https://api.openai.com/v1/models") return Response.json({ models: [{ slug: "owner-selected-model", display_name: "Owner selected", visibility: "list" }, { slug: "hidden", display_name: "Hidden", visibility: "hidden" }] });
  if (path === "https://api.openai.com/v1/responses") {
   await controls.onResponse?.();
   const body = JSON.parse(init.body);
   const keys = ["input", "instructions", "model", "store", "stream"];
   if (controls.format) {
    keys.push("text");
    const format = body.text.format;
    assert.equal(format.type, "json_schema");
    assert.equal(format.strict, true);
    assert.equal(format.name, "matie_" + controls.format);
    assert.equal(format.schema.additionalProperties, false);
    assert.deepEqual(format.schema.required, controls.fields);
    if (controls.format === "conversation") {
     const note = format.schema.properties.memories.items;
     assert.equal(note.additionalProperties, false);
     assert.deepEqual(note.required, Object.keys(note.properties));
    }
   }
   assert.deepEqual(Object.keys(body).sort(), keys);
   assert.equal(body.model, "owner-selected-model"); assert.equal(body.store, false); assert.equal(body.stream, true);
   assert.equal(body.instructions, "Use only the supplied culinary context.");
   assert.deepEqual(body.input, controls.expectedInput ?? [{ role: "user", content: "Balance sourness and richness." }]);
   const events = [{ type: "response.output_text.delta", delta: "A balanced fixture answer." }];
   if (controls.stream === "complete") events.push({ type: "response.completed", response: { status: "completed" } });
   if (controls.stream === "limit") events.push({ type: "response.failed", response: { error: { code: "subscription_sharing_usage_limit_exceeded" } } });
   return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } });
  }
  throw new Error(`Unexpected fixture destination: ${path}`);
 };
 const runtime = await LocalChatGPTPlan.open({ directory, fetch: fetcher, now: () => now });
 const signIn = (options = {}) => runtime.signIn({ ...options, openAuthorization: async value => {
  authorization = new URL(value);
  assert.equal(authorization.origin, issuer); assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  const callback = new URL(authorization.searchParams.get("redirect_uri")); assert.equal(callback.hostname, "127.0.0.1");
  const invalid = new URL(callback); invalid.searchParams.set("state", "wrong"); assert.equal((await fetch(invalid)).status, 400);
  callback.searchParams.set("state", authorization.searchParams.get("state")); callback.searchParams.set("code", "fixture-code"); callback.searchParams.set("client_id", "oaiapp_fixture");
  assert.equal((await fetch(callback)).status, 200);
 } });
 const infer = async () => { let text = ""; for await (const delta of runtime.model("owner-selected-model")({ instructions: "Use only the supplied culinary context.", messages: [{ role: "user", content: "Balance sourness and richness." }] }, new AbortController().signal)) text += delta; return text; };
 return { runtime, directory, controls, requests, fetcher, signIn, infer, authorization: () => authorization, advance: ms => now += ms, now: () => now, refreshes: () => refreshes, close: () => rm(directory, { recursive: true, force: true }) };
}

test("loopback sign-in validates PKCE and identity, persists privately and performs stateless inference", async () => {
 const f = await fixture();
 try {
  const connected = await f.signIn(); assert.equal(connected.profiles[0].planUsage, true);
  assert.doesNotMatch(JSON.stringify(connected), /fixture-access|fixture-refresh|idToken|clientId/);
  assert.deepEqual(await f.runtime.models(), [{ id: "owner-selected-model", name: "Owner selected" }]);
  assert.equal(await f.infer(), "A balanced fixture answer.");
  assert.equal((await stat(join(f.directory, "connection.json"))).mode & 0o777, 0o600); assert.equal((await stat(f.directory)).mode & 0o777, 0o700);
  const first = JSON.parse(await readFile(join(f.directory, "connection.json"), "utf8"));
  await f.signIn({ profileId: connected.activeProfileId });
  assert.equal(f.authorization().searchParams.get("client_id"), "oaiapp_fixture"); assert.equal(f.authorization().searchParams.has("agent_name_hint"), false);
  assert.equal(f.authorization().searchParams.get("ext_agent_host_id"), first.hostId);
  const reopened = await LocalChatGPTPlan.open({ directory: f.directory, fetch: f.fetcher });
  assert.equal((await reopened.status()).activeProfileId, connected.activeProfileId);
 } finally { await f.close(); }
});

test("the Mac requests strict reply-first outputs only for recognized Matie chat formats", async () => {
 const f = await fixture();
 try {
  await f.signIn();
  const request = { instructions: "Use only the supplied culinary context.", messages: [{ role: "user", content: "Balance sourness and richness." }] };
  for (const [format, fields] of Object.entries({
   conversation: ["reply", "memories", "forget"], advice: ["reply"],
  })) {
   Object.assign(f.controls, { format, fields });
   for await (const text of f.runtime.model("owner-selected-model", undefined, format)(request, new AbortController().signal)) assert.ok(text);
  }
  f.controls.format = undefined;
  assert.equal(await f.infer(), "A balanced fixture answer.");
  assert.equal(f.requests.filter(request => request.path.endsWith("/responses")).length, 3);
 } finally { await f.close(); }
});

test("the local plan transmits only explicitly attached user file data", async () => {
 const f=await fixture();
 try {
  await f.signIn();
  const data=Buffer.from("%PDF-1.4\nfixture\n%%EOF").toString("base64");
  const attachments=[{id:crypto.randomUUID(),mime:"application/pdf",name:"Menu.pdf",size:Buffer.from(data,"base64").length,data}];
  f.controls.expectedInput=[{role:"user",content:[{type:"input_text",text:"Read the menu."},{type:"input_file",filename:"Menu.pdf",file_data:"data:application/pdf;base64,"+data}]}];
  let result="";
  const run=f.runtime.model("owner-selected-model");
  for await (const text of run({instructions:"Use only the supplied culinary context.",messages:[{role:"user",content:"Read the menu.",attachments}]},new AbortController().signal)) result+=text;
  assert.equal(result,"A balanced fixture answer.");
  const invalid=run({instructions:"No file on assistant turns.",messages:[{role:"assistant",content:"Reply",attachments}]},new AbortController().signal);
  await assert.rejects(invalid.next(),{code:"MATIE_PLAN_CONTEXT_INVALID"});
 }finally{await f.close();}
});

test("declined permission and invalid identity cannot silently enable plan usage or replace another account", async () => {
 const f = await fixture();
 try {
  f.controls.scope = "openid profile email"; const status = await f.signIn();
  assert.equal(status.profiles[0].connected, true); assert.equal(status.profiles[0].planUsage, false);
  await assert.rejects(f.infer(), { code: "MATIE_PLAN_CONSENT_REQUIRED" });
  f.controls.scope += ` ${planScope}`; f.controls.badNonce = true;
  await assert.rejects(f.signIn({ profileId: status.activeProfileId }), { code: "MATIE_PLAN_IDENTITY_INVALID" });
  assert.equal((await f.runtime.status()).profiles[0].planUsage, false);
  f.controls.badNonce = false; f.controls.subject = "another-owner";
  await assert.rejects(f.signIn({ profileId: status.activeProfileId }), { code: "MATIE_PLAN_ACCOUNT_CHANGED" });
  assert.equal((await f.runtime.status()).profiles.length, 1);
  assert.equal(f.requests.some(request => request.path.endsWith("/responses")), false);
 } finally { await f.close(); }
});

test("two local runtimes serialize rotating refresh; temporary errors preserve credentials and terminal errors clear them", async () => {
 const f = await fixture();
 try {
  await f.signIn(); f.advance(70_000);
  const second = await LocalChatGPTPlan.open({ directory: f.directory, fetch: f.fetcher, now: f.now });
  await Promise.all([f.runtime.models(), second.models()]); assert.equal(f.refreshes(), 1);
  f.advance(70_000); f.controls.refreshError = "server_error";
  await assert.rejects(f.runtime.models(), { code: "MATIE_PLAN_REFRESH_UNAVAILABLE" }); assert.equal((await f.runtime.status()).profiles[0].connected, true);
  f.controls.refreshError = "refresh_token_reused";
  await assert.rejects(f.runtime.models(), { code: "MATIE_PLAN_SIGN_IN_REQUIRED" }); assert.equal((await f.runtime.status()).profiles[0].connected, false);
  const saved = JSON.parse(await readFile(join(f.directory, "connection.json"), "utf8")); assert.equal(saved.profiles[0].clientId, "oaiapp_fixture"); assert.equal(saved.profiles[0].credentials, null);
 } finally { await f.close(); }
});

test("partial and usage-limit streams are failures; unconfirmed revocation clears only Matie's own credentials", async () => {
 const f = await fixture();
 try {
  await f.signIn(); f.controls.stream = "partial"; await assert.rejects(f.infer(), { code: "MATIE_PLAN_INCOMPLETE" });
  f.controls.stream = "limit"; await assert.rejects(f.infer(), { code: "MATIE_PLAN_LIMIT" });
  f.controls.revocationStatus = 503;
  const result = await f.runtime.signOut(); assert.equal(result.revocationConfirmed, false); assert.equal(result.activeProfileId, null); assert.equal(result.profiles[0].connected, false);
  assert.equal(f.requests.filter(request => request.path.endsWith("/responses")).length, 2);
 } finally { await f.close(); }
});

test("Matie refuses an occupied directory without changing the existing application's files", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-existing-app-"));
 try {
  await writeFile(join(directory, "auth.json"), "existing application fixture");
  await assert.rejects(LocalChatGPTPlan.open({ directory }), { code: "MATIE_PLAN_STORAGE_OCCUPIED" });
  assert.equal(await readFile(join(directory, "auth.json"), "utf8"), "existing application fixture");
 } finally { await rm(directory, { recursive: true, force: true }); }
});

test("sign-out during inference rejects the completed result and cancellation closes the loopback listener", async () => {
 const f = await fixture();
 try {
  await f.signIn(); f.controls.onResponse = () => f.runtime.signOut();
  await assert.rejects(f.infer(), { code: "MATIE_PLAN_CONNECTION_CHANGED" });
  const controller = new AbortController(); let redirect;
  await assert.rejects(f.runtime.signIn({ signal: controller.signal, openAuthorization: value => {
   redirect = new URL(value).searchParams.get("redirect_uri"); controller.abort();
  } }), { code: "MATIE_PLAN_SIGN_IN_CANCELLED" });
  await assert.rejects(fetch(redirect));
  assert.equal((await f.runtime.status()).activeProfileId, null);
 } finally { await f.close(); }
});

test("the shipped command reports local state and refuses implicit models or extra context fields", async () => {
 const f = await fixture();
 try {
  const cli = resolve("packages/matie-server/scripts/matie-plan.mjs");
  const result = spawnSync(process.execPath, [cli, "status", "--directory", f.directory], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr); assert.deepEqual(JSON.parse(result.stdout), { activeProfileId: null, profiles: [] });
  const implicit = spawnSync(process.execPath, [cli, "verify", "--directory", f.directory], { encoding: "utf8" });
  assert.equal(implicit.status, 1); assert.match(implicit.stderr, /Choose --model explicitly/);
  const invalid = f.runtime.model("owner-selected-model")({ instructions: "Only culinary context.", messages: [{ role: "user", content: "Food" }], previous_response_id: "host-history" }, new AbortController().signal);
  await assert.rejects(async () => { for await (const text of invalid) void text; }, { code: "MATIE_PLAN_CONTEXT_INVALID" });
  assert.equal(f.requests.length, 0);
 } finally { await f.close(); }
});

test("the command can be cancelled while waiting for its input without starting inference", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-plan-cli-")); let child;
 try {
  const storage = join(directory, "connection");
  child = spawn(process.execPath, [resolve("packages/matie-server/scripts/matie-plan.mjs"), "run", "--model", "explicit-fixture-model", "--directory", storage], { stdio: ["pipe", "pipe", "pipe"] });
  let stderr = ""; child.stderr.on("data", value => { stderr += value; });
  const exited = new Promise(resolve => child.once("exit", (code, signal) => resolve({ code, signal })));
  let ready = false;
  for (let attempt = 0; attempt < 100 && !ready; attempt++) {
   try { await stat(join(storage, "connection.json")); ready = true; } catch { await new Promise(resolve => setTimeout(resolve, 10)); }
  }
  assert.equal(ready, true); child.kill("SIGINT");
  const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
  try { assert.deepEqual(await exited, { code: 1, signal: null }); assert.equal(JSON.parse(stderr).error, "MATIE_PLAN_COMMAND_CANCELLED"); }
  finally { clearTimeout(timer); }
 } finally { if (child?.exitCode === null) child.kill("SIGKILL"); await rm(directory, { recursive: true, force: true }); }
});
