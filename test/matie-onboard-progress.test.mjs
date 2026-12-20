import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { emptyOnboardProgress, onboardProgressSchema, onboardProgressUrl, readOnboardProgress } from "@matestable/matie-contracts/onboarding";
import { randomUUID } from "node:crypto";

test("same-page progress preserves the pet, ignores stale events and restores after return", async () => {
 const window = new Window({ url: "http://localhost:4322/matie/onboard/" });
 for (const name of ["window", "document", "HTMLElement", "customElements", "localStorage", "location", "CustomEvent"]) globalThis[name] = window[name];
 try {
  await import("@matestable/matie-client-sdk/onboarding");
  const markup = `<div class="pendant-name" aria-label="Matie"></div><div class="matie-nameplate"><span data-character-name>Matie</span><span data-character-number-row><span data-character-number>???</span></span><p data-browser-account></p></div><button data-swing-pet></button><p data-onboard-note></p><h1 data-onboard-title></h1><section data-onboard-preview></section><section data-onboard-tracker hidden></section><a data-onboard-destination hidden></a>`;
  const progress = emptyOnboardProgress(randomUUID(), "Acorn");
  const create = () => { const page = document.createElement("matie-onboard"); page.innerHTML = markup + progress.stages.map(stage => `<li data-onboard-stage="${stage.id}"><span data-stage-status></span></li>`).join(""); document.body.append(page); return page; };
  const page = create(), pet = page.querySelector("[data-swing-pet]");
  assert.equal(page.querySelector("[data-character-number]").textContent, "???");
  assert.equal(page.querySelector("[data-onboard-preview]").hidden, false);
  const updated = { ...progress, cityNumber: "MEL002", sequence: 2, note: "connection-required", stages: progress.stages.map(stage => ({ ...stage, status: stage.id === "runtime" ? "waiting" : "complete" })) };
  window.dispatchEvent(new window.CustomEvent("matie:onboard-progress", { detail: updated }));
  assert.equal(page.querySelector(".pendant-name").getAttribute("aria-label"), "Acorn");
  assert.equal(page.querySelector('[data-onboard-stage="runtime"]').dataset.status, "waiting");
  assert.equal(page.querySelector("[data-onboard-preview]").hidden, true);
  assert.equal(page.querySelector("[data-onboard-tracker]").hidden, false);
  assert.equal(page.querySelector("[data-character-number]").textContent, "MEL002");
  window.dispatchEvent(new window.CustomEvent("matie:onboard-progress", { detail: progress }));
  assert.equal(page.querySelector('[data-onboard-stage="runtime"]').dataset.status, "waiting");
  assert.equal(page.querySelector("[data-character-number]").textContent, "MEL002");
  assert.equal(page.querySelector("[data-swing-pet]"), pet);
  window.dispatchEvent(new window.CustomEvent("matie:onboard-progress", { detail: { ...updated, privateKey: "never display" } }));
  assert.ok(!page.textContent.includes("never display"));
  const standalone = { ...progress, sequence:3, name:"Nori", note:"model-test", custody:"independent", stages:progress.stages.map(row=>({...row,status:row.id==="account"?"skipped":row.id==="verify"?"pending":"complete"})), runId:randomUUID() };
  window.dispatchEvent(new window.CustomEvent("matie:onboard-progress", { detail: standalone }));
  assert.equal(page.querySelector("[data-character-number-row]").hidden, true);
  assert.equal(page.querySelector("[data-browser-account]").hidden, true);
  assert.equal(page.querySelector('[data-onboard-stage="account"]').hidden, true);
  assert.match(page.querySelector("[data-onboard-note]").textContent, /preferences are saved.*model is configured/);
  assert.equal(page.querySelector("[data-onboard-destination]").hidden, true);
  const other = { ...emptyOnboardProgress(randomUUID(), "Banksia"), sequence: 1 };
  window.dispatchEvent(new window.CustomEvent("matie:onboard-progress", { detail: other }));
  assert.equal(page.querySelector(".pendant-name").getAttribute("aria-label"), "Banksia");
  assert.equal(page.querySelector("[data-character-number-row]").hidden,false);
  assert.equal(page.querySelector("[data-browser-account]").hidden,false);
  assert.equal(page.querySelector('[data-onboard-stage="account"]').hidden,false);
  assert.equal(page.querySelector("[data-character-number]").textContent, "???");
  assert.equal(JSON.parse(localStorage.getItem(`matie:onboard:${other.runId}`)).name, "Banksia");
  page.remove(); window.history.replaceState(null,"",onboardProgressUrl("http://localhost:4322",progress));
  const returned = create();
  assert.equal(returned.querySelector(".pendant-name").getAttribute("aria-label"), "Acorn");
  assert.equal(returned.querySelector('[data-onboard-stage="runtime"]').dataset.status, "waiting");
  assert.equal(returned.querySelector("[data-character-number]").textContent, "MEL002");
  assert.equal(returned.querySelector("[data-onboard-destination]").hidden, true);
 } finally { await window.happyDOM.close(); }
});


test("one completion restores the named pet and the account storage mode without earlier updates",()=>{
 const original=emptyOnboardProgress(randomUUID(),"Kobie");
 const finished={...original,sequence:19,note:"ready",destination:"https://matestable.com/matie/kobie/?playground=1&owner=1",chatUrl:"https://matestable.com/matie/kobie/",cityNumber:"MEL001",custody:"hosted",stages:original.stages.map(stage=>({...stage,status:stage.id==="taste"?"skipped":"complete"}))};
 const url=new URL(onboardProgressUrl("https://matestable.com",finished,{...original,sequence:18}));
 assert.deepEqual([...new URLSearchParams(url.hash.slice(1)).keys()],["ready"]);
 assert.deepEqual(readOnboardProgress(url.hash),finished);
});

test("a direct chat link survives progress updates without accepting extra parameters or changing Playground links", () => {
 const origin = "https://matestable.com";
 const previous = emptyOnboardProgress(randomUUID(), "Nori");
 const chatUrl = origin + "/matie/nori/?chat=1";
 const updated = { ...previous, sequence: 1, chatUrl };
 assert.equal(readOnboardProgress(new URL(onboardProgressUrl(origin, updated, previous)).hash, previous).chatUrl, chatUrl);
 const complete = { ...updated, sequence: 2, note: "ready", destination: origin + "/matie/nori/?playground=1&owner=1",
  stages: updated.stages.map(step => ({...step, status: "complete"})) };
 assert.deepEqual(readOnboardProgress(new URL(onboardProgressUrl(origin, complete)).hash), complete);
 assert.equal(onboardProgressSchema.safeParse({ ...complete, destination: chatUrl }).success, false);
 for (const link of ["broken", chatUrl + "&code=123456", chatUrl + "#key", origin + "/login/?chat=1", "http://example.com/matie/nori/?chat=1", "https://name@example.com/matie/nori/?chat=1"]) {
  assert.equal(onboardProgressSchema.safeParse({ ...complete, chatUrl: link }).success, false);
 }
});

test("X sign-in remembers only its own draft and discards edit access", async () => {
 const win = new Window();
 globalThis.localStorage = win.localStorage;
 globalThis.sessionStorage = win.sessionStorage;
 try {
  const { rememberSignInCheckpoint, takeSignInCheckpoint } = await import("@matestable/matie-client-sdk/onboarding/checkpoint");
  const run = randomUUID(), other = randomUUID();
  const progress = {...emptyOnboardProgress(run, "Skillbie"), sequence:5, preset:"kawaii/skillbit"};
  const url = new URL(onboardProgressUrl("https://matestable.com",progress));
  const fragment = new URLSearchParams(url.hash.slice(1));
  fragment.set("look","a".repeat(64)); fragment.set("watch","b".repeat(64));
  rememberSignInCheckpoint(other,"#"+fragment.toString());
  assert.equal(localStorage.length,0);
  rememberSignInCheckpoint(run,"#"+fragment.toString());
  const key="matie:onboard:"+run, raw=localStorage.getItem(key);
  assert.equal(JSON.parse(raw).name,"Skillbie");assert.equal(JSON.parse(raw).preset,"kawaii/skillbit");
  assert.ok(!raw.includes("a".repeat(64)) && !raw.includes("b".repeat(64)));
  assert.equal(sessionStorage.getItem("matie:look-key:"+run),null);
  assert.equal(sessionStorage.getItem("matie:relay:"+run),"watch="+"b".repeat(64));
  assert.equal(takeSignInCheckpoint(run).runId,run);assert.equal(takeSignInCheckpoint(run),null);
  localStorage.setItem(key,JSON.stringify({...progress,sequence:7,name:"Newer"}));
  rememberSignInCheckpoint(run,url.hash);
  assert.equal(JSON.parse(localStorage.getItem(key)).name,"Newer");
 } finally {delete globalThis.localStorage;delete globalThis.sessionStorage;await win.happyDOM.close();}
});
