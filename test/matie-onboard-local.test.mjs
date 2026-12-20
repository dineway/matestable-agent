import {createServer} from "node:http";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalMatiePreparation } from "@matestable/matie-server-sdk/onboarding/local";
import { PersonalTasteStore } from "@matestable/matie-server-sdk/taste";
import { defaultPersonalCharacter } from "@matestable/matie-contracts/personal-settings";
import { onboardProgressSchema, readOnboardProgress, onboardProgressUrl } from "@matestable/matie-contracts/onboarding";
import { publicTasteEligible } from "@matestable/matie-contracts/taste-cabinets";

const command = promisify(execFile);

test("local Matie and Taste exist before an account and survive restart without duplication", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-onboard-test-")); let local;
 try {
  local = await LocalMatiePreparation.open(directory, { city: "melbourne", character: { ...defaultPersonalCharacter, name: "Acorn" } });
  const first = await local.status("http://localhost:4322"); assert.equal(first.name, "Acorn"); assert.equal(first.memories, 0);
  assert.equal((await stat(join(directory, "taste.sqlite"))).mode & 0o777, 0o600);
  const source = { reference: "owner:dinner", kind: "owner", title: "My dinner preference", text: "I prefer balanced acidity.", direct: true };
  await local.request("taste/remember", { source, memories: [{ text: source.text, category: "Food & flavour", basis: "statement" }] });
  const state = await local.status("http://localhost:4322"); assert.equal(state.memories, 1);
  await local.choose({ playground: "self-hosted", custody: "independent" });
  const progress = await local.status("http://localhost:4322");
  assert.equal(progress.progress.stages.find(stage => stage.id === "account").status, "skipped");
  assert.deepEqual(readOnboardProgress(new URL(progress.progressUrl).hash), JSON.parse(JSON.stringify(progress.progress)));
  await local.close(); local = await LocalMatiePreparation.open(directory);
  const returned = await local.status("http://localhost:4322"); assert.equal(returned.id, first.id); assert.equal(returned.name, "Acorn"); assert.equal(returned.memories, 1);
  await assert.rejects(local.progress("verify", "complete"), /verified runtime/);
  assert.equal(onboardProgressSchema.safeParse({ ...returned.progress, destination: "https://example.com/" }).success, false);
  assert.equal(readOnboardProgress("#onboard=" + encodeURIComponent(JSON.stringify({ ...returned.progress, apiKey: "private" }))), null);
  assert.throws(() => onboardProgressUrl("http://remote.example", returned.progress), /canonical HTTPS/);
 } finally { await local?.close(); await rm(directory, { recursive: true, force: true }); }
});

test("owned local Avatar files survive preparation restart and signed export", async () => {
 const { readFile } = await import("node:fs/promises");
 const directory = await mkdtemp(join(tmpdir(), "matie-onboard-avatar-")); let local;
 try {
  local = await LocalMatiePreparation.open(directory, { city: "melbourne", character: defaultPersonalCharacter });
  const bytes = new Uint8Array(await readFile("packages/matie-client/assets/images/matie/avatar/bird/shadebird/spritesheet.webp"));
  const uploaded = await local.uploadAvatar(bytes, "image/webp", "My Matie.webp");
  const settings = await local.request("settings");
  await local.request("avatar", { version: settings.version, uploadId: uploaded.uploadId });
  await local.close(); local = await LocalMatiePreparation.open(directory);
  const prepared = await local.transfer().prepare("http://localhost:5178", "retain", 6);
  assert.equal(prepared.archive.avatars.length, 1);
  assert.equal(prepared.archive.avatars[0].id, uploaded.uploadId);
  assert.equal(prepared.archive.character.avatar.src, prepared.archive.avatars[0].image.src);
  assert.ok(prepared.archive.avatars[0].file.size > 0);
 } finally { await local?.close(); await rm(directory, { recursive: true, force: true }); }
});

test("answers can populate all six Taste cabinets while retaining the owner's evidence and private constraints", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-guided-onboarding-")); let local;
 try {
  const choice = { playground: "self-hosted", custody: "independent" };
  const taste = {
   evidence: ["The skin stayed crisp and the lemon cut through the fat."],
   occasions: ["For solo dinners in Brisbane I prefer somewhere I can order a whole meal without sharing several plates."],
   flavours: ["On chargrilled mackerel I like crisp skin and acidity that balances its richness."],
   craft: ["I like how a squeeze of lemon cuts through the richness of chargrilled mackerel."],
   cuisinesAndDrinks: [{ field: "cuisines:pairings", text: "I usually choose dry white wine with grilled seafood." }],
   exploreNext: ["I want to compare lemon and pickled vegetables with oily grilled fish."],
   limits: ["For my usual solo dinners in Brisbane, keep the total at AUD 30 or less."],
   boundaries: "I avoid peanuts.",
  };
  const input = { city: "brisbane", name: "Acorn", choice, taste };
  local = await LocalMatiePreparation.open(directory, { city: input.city, character: defaultPersonalCharacter });
  await local.guidedSetup(input);
  await local.close(); local = await LocalMatiePreparation.open(directory);
  await local.guidedSetup(input);
  const state = await local.status("http://localhost:4322");
  assert.equal(state.name, "Acorn");
  assert.equal(state.memories, 7);
  const { memories, sources } = await new PersonalTasteStore(local.db, state.id).read();
  assert.deepEqual(Object.fromEntries(memories.map(item => [item.field_key, item.text])), {
   "occasions:rules": taste.occasions[0],
   "flavour:judgments": taste.flavours[0],
   "craft:understanding": taste.craft[0],
   "cuisines:pairings": taste.cuisinesAndDrinks[0].text,
   "exploration:goals": taste.exploreNext[0],
   "constraints:judgments": taste.limits[0],
   "constraints:dietary": taste.boundaries,
  });
  assert.equal(sources.length, 1);
  assert.ok(sources[0].text.includes(taste.evidence[0]));
  assert.ok(memories.every(item => item.source_id === sources[0].id && item.basis === "statement"));
  assert.ok(memories.filter(publicTasteEligible).every(item => !item.field_key.startsWith("constraints:")));
  assert.equal(state.progress.stages.find(item => item.id === "taste").status, "complete");
  assert.doesNotMatch(state.progressUrl, /mackerel|peanuts|AUD/);
 } finally { await local?.close(); await rm(directory, { recursive: true, force: true }); }
});

test("the verified official number is published while Playground setup is still in progress", async t => {
 const directory = await mkdtemp(join(tmpdir(), "matie-onboard-registration-"));
 const origin = "http://localhost:4322/";
 const local = await LocalMatiePreparation.open(directory, { city: "melbourne", character: defaultPersonalCharacter });
 try {
  await local.choose({ playground: "official", custody: "hosted" });
  await writeFile(join(directory, "account-connection.json"), JSON.stringify({ kind: "official", origin, key: "a".repeat(43), connectionId: randomUUID(), email: "owner@example.test" }));
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ ready: false, stage: "import", cityNumber: "MEL007" }));
  const initial = (await local.status(origin)).progress;
  assert.equal(initial.cityNumber, undefined);
  await local.remote("onboard/status");
  const assigned = (await local.status(origin)).progress;
  assert.equal(assigned.cityNumber, "MEL007");
  assert.equal(assigned.sequence, initial.sequence + 1);
  assert.equal(assigned.destination, undefined);
  await local.remote("onboard/status");
  assert.equal((await local.status(origin)).progress.sequence, assigned.sequence);
  assert.equal(fetch.mock.callCount(), 2);
 } finally { await local.close(); await rm(directory, { recursive: true, force: true }); }
});


test("verified account Taste completes its step and survives a compact final link", async t => {
 const directory = await mkdtemp(join(tmpdir(), "matie-owned-taste-"));
 const origin = "http://localhost:4322/";
 const local = await LocalMatiePreparation.open(directory, {city:"melbourne",character:defaultPersonalCharacter});
 try {
  await writeFile(join(directory,"account-connection.json"),JSON.stringify({kind:"official",origin,key:"b".repeat(43),connectionId:randomUUID(),email:"owner@example.test"}));
  await local.guidedSetup({city:"melbourne",name:"Kopo",taste:{},choice:{playground:"official",custody:"hosted"},account:{email:"owner@example.test"}});
  let identity = {hasAccountTaste:true,existingMatie:true,importState:"restored"};
  const fetch = t.mock.method(globalThis,"fetch",async () => Response.json(identity));
  await local.remote("identity");
  assert.equal((await local.status(origin)).progress.existingTaste,undefined);
  identity = {...identity,importState:null};
  assert.equal((await local.status(origin)).progress.stages.find(s=>s.id==="taste").status,"pending");
  await local.remote("identity");
  const verified=(await local.status(origin)).progress;
  assert.equal(verified.existingTaste,true);
  assert.equal(verified.stages.find(s=>s.id==="taste").status,"complete");
  await local.remote("identity");
  assert.equal((await local.status(origin)).progress.sequence,verified.sequence);
  const complete={...verified,note:"ready",destination:"https://matestable.com/matie/kopo/?playground=1&owner=1",stages:verified.stages.map(s=>({...s,status:"complete"}))};
  assert.deepEqual(readOnboardProgress(new URL(onboardProgressUrl(origin,complete)).hash),complete);
  assert.equal(fetch.mock.callCount(),3);
 } finally {await local.close();await rm(directory,{recursive:true,force:true});}
});

test("email setup returns one owner link for pairing and live progress; sharing stays read-only", async () => {
 const directory=await mkdtemp(join(tmpdir(),"matie-setup-link-"));
 const connectionId=randomUUID(), ticket="t".repeat(43);
 let emails=0;
 const server=createServer((req,res)=>{
  res.setHeader("Content-Type","application/json");
  if(req.url==="/api/matie/agent/connect") res.end(JSON.stringify({id:connectionId,verified:false,emailEndpoint:"/api/auth/mate/onboarding/agent-code"}));
  else if(req.url==="/api/auth/mate/onboarding/agent-code"){emails++;res.end(JSON.stringify({status:true,browserTicket:ticket}));}
  else {res.statusCode=404;res.end("{}");}
 });
 try {
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const origin="http://127.0.0.1:"+server.address().port;
  const input=join(directory,"input.json");
  await writeFile(input,JSON.stringify({city:"melbourne",name:"Kopo",choice:{playground:"official",custody:"hosted"},account:{method:"email",email:"new@example.test"}}));
  const run=async (action,...args)=>JSON.parse((await command(process.execPath,[
   "packages/matie-server/scripts/matie-onboard.mjs",action,"--directory",directory,"--origin",origin,...args
  ])).stdout);
  const opts=["--input",input,"--request-id",randomUUID()];
  for(let i=0;i<2;i++){
   const setup=await run("quick-setup",...opts);
   assert.equal(setup.progressUrl,undefined);
   const url=new URL(setup.result.privateBrowserUrl), fragment=new URLSearchParams(url.hash.slice(1));
   assert.equal(url.origin,origin);
   assert.equal(fragment.get("pair"),ticket);
   assert.match(fragment.get("watch"),/^[a-f0-9]{64}$/);
   assert.equal(readOnboardProgress(url.hash).name,"Kopo");
  }
  assert.equal(emails,1);
  const status=await run("status");
  assert.equal(new URLSearchParams(new URL(status.progressUrl).hash.slice(1)).has("pair"),false);
 } finally {await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true});}
});

test("a private draft look reaches the registered Matie and a retry reuses the choice offline", async t => {
 const directory = await mkdtemp(join(tmpdir(), "matie-draft-look-"));
 const origin = "https://setup.example";
 let local;
 const calls = [];
 const relay = t.mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(new URL(url).origin, origin);
  const action = JSON.parse(options.body).action;
  calls.push(action);
  assert.match(options.headers.Authorization, /^Bearer agent\.[a-f0-9]{64}$/);
  return Response.json({preset: action === "open" ? "bird/quill" : "bird/shadebird"});
 });
 try {
  local = await LocalMatiePreparation.open(directory, {city:"sydney", character:defaultPersonalCharacter});
  await local.guidedSetup({city:"sydney", name:"Scout", avatar:"bird/quill", choice:{playground:"self-hosted",custody:"independent"}, taste:{}});
  const {progressUrl} = await local.status(origin);
  const link = new URL(await local.privateLookUrl(new URL(progressUrl)));
  assert.match(new URLSearchParams(link.hash.slice(1)).get("look"), /^[a-f0-9]{64}$/);
  assert.equal(new URLSearchParams(new URL(progressUrl).hash.slice(1)).has("look"), false);
  assert.equal(await local.sealLook(origin, true), "bird/shadebird");
  assert.equal((await local.status(origin)).progress.preset, "bird/shadebird");
  await local.close();
  local = await LocalMatiePreparation.open(directory);
  relay.mock.mockImplementation(() => { throw Error("Disconnected"); });
  assert.equal(await local.sealLook(origin, true), "bird/shadebird");
  assert.deepEqual(calls, ["open", "finish"]);
 } finally {
  await local?.close();
  await rm(directory, {recursive:true, force:true});
 }
});

test("X quick setup gives the browser the draft and waits for web verification without sending a chat code", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-x-setup-"));
 let id = randomUUID(), expiringDigest, expired = false;
 let verified = false;
 const routes = [];
 const server = createServer(async (req,res) => {
  routes.push(req.method+" "+req.url);
  res.setHeader("Content-Type","application/json");
  if (req.url === "/api/matie/agent/connect") {
   let expiredKey = false;
   if(req.method === "POST") {
    let body=""; for await(const chunk of req) body+=chunk;
    const start=JSON.parse(body);
    assert.equal(start.method,"x"); assert.equal(Object.hasOwn(start,"email"),false);
    const digest=start.keyDigest;
    if(!expiringDigest) expiringDigest=digest;
    expiredKey=expired && digest===expiringDigest;
    if(expired && !expiredKey) id=randomUUID();
   }
   res.end(JSON.stringify({id,verified,approvalExpired:expiredKey,xEndpoint:"/api/matie/agent/connect?method=x",callbackPath:"/matie/onboard/authorized/?connection="+id}));
  }
  else if (req.url === "/api/matie/agent/connect?method=x") res.end(JSON.stringify({url:`http://127.0.0.1:${server.address().port}/matie/onboard/x/?connection=${id}`}));
  else if (req.url === "/api/matie/onboard/look/") res.end(JSON.stringify({preset:"kawaii/skillbit"}));
  else {res.statusCode=404;res.end("{}");}
 });
 try {
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const origin = "http://127.0.0.1:"+server.address().port, input=join(directory,"input.json");
  await writeFile(input,JSON.stringify({city:"melbourne",name:"Skillbie",avatar:"kawaii/skillbit",choice:{playground:"official",custody:"hosted"},account:{method:"x"}}));
  const run=async(action,...args)=>JSON.parse((await command(process.execPath,["packages/matie-server/scripts/matie-onboard.mjs",action,"--directory",directory,"--origin",origin,...args])).stdout);
  const setup=await run("quick-setup","--input",input,"--request-id",randomUUID());
  const url=new URL(setup.result.authorizationUrl), checkpoint=readOnboardProgress(url.hash);
  assert.equal(url.pathname,"/matie/onboard/x/"); assert.equal(checkpoint.runId,setup.id);
  assert.equal(checkpoint.name,"Skillbie"); assert.equal(checkpoint.preset,"kawaii/skillbit");
  assert.equal(new URLSearchParams(url.hash.slice(1)).has("pair"),false);
  assert.equal((await run("complete-hosted","--request-id",randomUUID())).result.waiting,"browser-x-sign-in");
  const oldId=id;
  expired=true;
  const renewed=await run("quick-setup","--input",input,"--request-id",randomUUID());
  const fresh=new URL(renewed.result.authorizationUrl);
  assert.notEqual(fresh.searchParams.get("connection"),oldId);
  assert.equal(renewed.id,setup.id); assert.equal(readOnboardProgress(fresh.hash).preset,"kawaii/skillbit");
  verified=true;
  assert.equal((await run("account-status")).result.verified,true);
  assert.ok(routes.every(route=>!route.includes("agent-code") && !route.includes("agent-verify")));
 } finally {await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true});}
});
