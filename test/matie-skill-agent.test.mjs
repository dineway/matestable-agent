import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep, confirmedProfile } from "../skills/matie-create/scripts/prepare-agent.mjs";
import { identityForm } from "../skills/matie-create/scripts/onboarding-form.mjs";
import { avatarPreset } from "@matestable/matie-contracts/avatar-catalog";
import { independentHandoffSchema, readOnboardProgress } from "@matestable/matie-contracts/onboarding";

const profile = {
 format: "matie-agent/1", runId: crypto.randomUUID(), name: "Miso", city: "melbourne", avatar: "cat/dimo",
 choice: { playground: "self-hosted", custody: "independent" },
 taste: { flavours: ["I like lemon with mushrooms."], limits: ["Skip raw onion."] },
};
const privateWorkspace = async t => {
 const directory = await mkdtemp(join(tmpdir(), "matie-skill-"));
 t.after(() => rm(directory, { recursive: true, force: true }));
 return directory;
};

test("a chat can make a private Matie with no network or Site and expose only display progress", async t => {
 const directory = await privateWorkspace(t);
 t.mock.method(globalThis, "fetch", async () => { throw Error("Offline"); });
 const draft = await identityForm({ origin: "https://matestable.com", name: "Miso", city: "Melbourne", avatar: profile.avatar });
 assert.equal(draft.fields[0].value, "Melbourne");
 assert.equal(draft.fields[1].value, "Miso");
 assert.equal(draft.fields[2].value, profile.avatar);
 const options = draft.fields[2].options;
 assert.equal(new Set(options.map(({value}) => value.split("/")[0])).size, 5);
 for (const look of options) assert.equal(avatarPreset(look.value)?.name, look.label);
 const saved = await runStep("save", { directory }, profile);
 assert.ok(independentHandoffSchema.safeParse(confirmedProfile(profile)).success);
 assert.equal(saved.playgroundReady, false);
 const url = new URL(saved.progressUrl);
 assert.equal(url.pathname, "/matie/onboard/");
 assert.doesNotMatch(decodeURIComponent(url.href), /onion|lemon|mushrooms|account-connection|cookie|@/i);
 const progress = readOnboardProgress(url.hash);
 assert.equal(progress.preset, "cat/dimo");
 assert.equal(progress.stages.find(row => row.id === "account").status, "skipped");
 assert.equal(progress.stages.find(row => row.id === "verify").status, "pending");
 assert.equal(progress.destination, undefined);
 assert.equal((await runStep("status", { directory })).saved, true);
 await assert.rejects(runStep("connect", { directory }, { method: "x" }), /no Mate account/);
 await assert.rejects(runStep("local-playground", { directory, site: "https://other.example" }), /explicit local test/);
});

test("a private Site needs matching owner tool results before progress shows an entrance", async t => {
 const directory = await privateWorkspace(t);
 const site = "https://miso.example";
 const invoke = (data, target = site) => runStep("verify-playground", { directory, site: target }, data);
 const proof = {
  receipt: { runId: profile.runId, name: profile.name, city: profile.city, avatar: profile.avatar, playgroundReady: true, memoryCount: 2 },
  owner: { name: profile.name, writable: true, revision: 1, modelKeyAvailable: false },
  pet: { name: profile.name, origin: site, mcpUrl: site + "/mcp", avatar: { src: "/images/matie/avatar/cat/dimo/spritesheet.webp" } },
  game: { config: { city: profile.city, showcase: false } },
  recall: { revision: 1, total: 2, memories: [...profile.taste.limits, ...profile.taste.flavours].map(text => ({
   text, source: { reference: "owner:guided-onboarding" },
  })) },
 };
 t.mock.method(globalThis, "fetch", async () => { throw Error("Do not send the owner's answers to a URL."); });
 await runStep("save", { directory }, profile);
 await assert.rejects(invoke(proof, site + "/?profile=private"), /saved independent/);
 await assert.rejects(invoke(proof, "https://other.example"), /does not match/);
 await assert.rejects(invoke({ ...proof, receipt: { ...proof.receipt, runId: crypto.randomUUID() } }), /does not match/);
 await assert.rejects(invoke({ ...proof, owner: { ...proof.owner, writable: false } }), /does not match/);
 await assert.rejects(invoke({ ...proof, game: { config: { city: profile.city, showcase: true } } }), /does not match/);
 await assert.rejects(invoke({ ...proof, recall: { ...proof.recall, revision: 3 } }), /Read back/);
 const changed = structuredClone(proof);
 changed.recall.memories[0].text = "Something else";
 await assert.rejects(invoke(changed), /Read back/);
 assert.equal((await runStep("status", { directory })).playgroundReady, false);
 const result = await invoke(proof);
 assert.equal(result.memoryCount, 2);
 assert.equal(result.modelKeyAvailable, false);
 assert.equal(result.playgroundReady, true);
 assert.equal(readOnboardProgress(new URL(result.progressUrl).hash).destination, site + "/?playground=1");
 assert.doesNotMatch(decodeURIComponent(result.progressUrl), /onion|mushrooms|owner:guided|writable|modelKey/i);
 assert.equal((await invoke(proof)).destination, result.destination);
 await assert.rejects(invoke(proof, "https://other.example"), /saved independent/);
});

test("hosted verification preserves the run, rejects hidden email and never publishes Taste or credentials", async t => {
 const directory = await privateWorkspace(t);
 const origin = "https://matestable.com";
 const invoke = (action, input, id = crypto.randomUUID()) => runStep(action, { directory, "request-id": id }, input);
 const draft = { ...profile, choice: { playground: "official", custody: "hosted" }, taste: {} };
 const connection = crypto.randomUUID(), id = crypto.randomUUID();
 let writes = 0, authorizations = 0;
 t.mock.method(globalThis, "fetch", async (target, init) => {
  const url = new URL(target);
  assert.equal(url.origin, origin);
  assert.equal(init.redirect, "error");
  const body = init.body ? JSON.parse(init.body) : null;
  if (url.pathname.endsWith("/connect") && url.search) {
   assert.equal(body.provider, "twitter");
   authorizations++;
   return Response.json({ url: origin + "/matie/onboard/x/?connection=" + connection });
  }
  if (url.pathname.endsWith("/connect") && body) {
   assert.equal(body.email, undefined);
   assert.equal(body.preparationId, draft.runId);
   assert.ok(!body.taste);
   return Response.json({ id: connection, verified: false, callbackPath: "/matie/onboard/authorized/?connection=" + connection });
  }
  assert.match(init.headers.Authorization, /^Bearer [A-Za-z0-9_-]{43}$/);
  if (url.pathname.endsWith("/connect")) return Response.json({ verified: true, preparationId: draft.runId });
  if (url.pathname.endsWith("/identity")) return Response.json({ signup: {stage: "complete"}, hasAccountTaste: true, existingMatie: true });
  if (url.pathname.endsWith("/pets") && !body) return Response.json({ pets: [{id:"pet",active:true,name:"Ollie",city:"sydney",number:"SYD123"}] });
  if (url.pathname.endsWith("/pets")) {
   writes++;
   assert.deepEqual(body, {action:"use",petId:"pet",expectedActive:"pet",playground:"official"});
   return Response.json({petId:"pet"});
  }
  if (url.pathname.endsWith("/status")) return Response.json({ ...draft.choice, ready:true, name:"Ollie", city:"sydney", preset:"dog/milo", cityNumber:"SYD123",
   chatUrl:origin+"/matie/ollie/?chat=1",destination:origin+"/matie/ollie/?playground=1&owner=1",existingTaste:true });
  throw Error("Unexpected request");
 });
 await assert.rejects(invoke("save", {...draft, taste:profile.taste}), /verified account/);
 await invoke("save", draft);
 await assert.rejects(invoke("connect", {method:"x",email:"hidden@example.test"}), /visible/);
 const login = await invoke("connect", {method:"x"}, id);
 assert.deepEqual(await invoke("connect", {method:"x"}, id), login);
 assert.equal(authorizations, 1);
 assert.equal(readOnboardProgress(new URL(login.authorizationUrl).hash).name, "Miso");
 await assert.rejects(invoke("verify-code", {code:"123456"}), /only for email/);
 const review = await invoke("account-status");
 assert.equal(review.reuse, true);
 assert.equal(review.current.name, "Ollie");
 await assert.rejects(invoke("confirm", {action:"use",taste:profile.taste}), /Reuse/);
 const ready = await invoke("confirm", {action:"use"});
 assert.equal(ready.name, "Ollie");
 assert.equal(ready.city, "sydney");
 assert.equal((await invoke("confirm", {action:"use"})).destination, ready.destination);
 assert.equal(writes, 1);
 const progress = readOnboardProgress(new URL(ready.progressUrl).hash);
 assert.equal(progress.cityNumber, "SYD123");
 assert.equal(progress.existingTaste, true);
 assert.doesNotMatch(decodeURIComponent(ready.progressUrl), /connect\?|email|Bearer|@example|cookie|onion|Miso/);
});
