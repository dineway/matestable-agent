import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { Window } from "happy-dom";
import {
 accountForm, firstMealForm, firstTasteForm, identityForm, renderOnboardingForm, rosterForm,
} from "../skills/matie-create/scripts/onboarding-form.mjs";

function mount(t, fragment, { host = {}, clipboard } = {}) {
 const window = new Window();
 t.after(() => window.happyDOM.close());
 const { document } = window;
 const replies = [], snapshots = [];
 window.openai = {
  async sendFollowUpMessage({ prompt }) { replies.push(prompt); },
  async setWidgetState(snapshot) { snapshots.push(structuredClone(snapshot)); },
  ...host,
 };
 document.body.innerHTML = fragment.html;
 runInNewContext(fragment.script, { window, document, navigator: { clipboard }, performance });
 const find = selector => document.querySelector(selector);
 const pick = (id, value) => find(`input[name="${id}"][value="${value}"]`).click();
 function fill(selector, value) {
  const input = find(selector);
  input.value = value;
  for (const type of ["input", "change"]) input.dispatchEvent(new window.Event(type, { bubbles: true }));
 }
 async function submit(action = "submit") {
  find(`[data-action="${action}"]`).click();
  await new Promise(resolve => setImmediate(resolve));
 }
 function globals(widgetState) {
  window.dispatchEvent(new window.CustomEvent("openai:set_globals", { detail: { globals: { widgetState } } }));
 }
 return { find, pick, fill, submit, globals, replies, snapshots };
}

const identity = {
 id: "identity", title: "Create your Matie",
 fields: [
  { id: "city", type: "text", label: "City", value: "Sydney", help: "Estimated", required: true, maxLength: 100 },
  { id: "name", type: "text", label: "Name", value: "Matie", required: true, maxLength: 60 },
  { id: "avatar", type: "radio", label: "Look", value: "bird/kopbit", required: true,
   options: [{ value: "bird/kopbit", label: "Kopbit" }, { value: "kawaii/skillbit", label: "Skillbit" }] },
 ],
};

test("a local draft survives remounts, ignores stale host values and sends only on request", async t => {
 const fragment = renderOnboardingForm(identity);
 const ui = mount(t, fragment);
 assert.equal(ui.snapshots.length, 0);
 assert.equal(ui.find("[data-preview] p").textContent, "Kopbit · Sydney");
 ui.fill("[name=name]", "Shadie <3");
 ui.fill("[name=city]", "Melbourne");
 ui.pick("avatar", "kawaii/skillbit");
 assert.equal(ui.find("[data-preview] h2").textContent, "Shadie <3");
 assert.equal(ui.find("[data-preview] p").textContent, "Skillbit · Melbourne");
 assert.equal(ui.find("[data-field=city] p").hidden, true);
 assert.deepEqual(ui.replies, []);
 const widgetState = ui.snapshots.at(-1);
 assert.equal(widgetState.modelContent, null);
 assert.deepEqual(Object.keys(widgetState.privateContent).sort(), ["avatar", "city", "id", "name"]);
 const resumed = mount(t, fragment, { host: { widgetState } });
 assert.equal(resumed.find("[name=name]").value, "Shadie <3");
 assert.equal(resumed.find("[data-preview] p").textContent, "Skillbit · Melbourne");
 assert.equal(resumed.snapshots.length, 0);
 resumed.fill("[name=name]", "Nori");
 resumed.globals(widgetState);
 assert.equal(resumed.find("[name=name]").value, "Nori");
 const unrelated = mount(t, renderOnboardingForm(identity), { host: { widgetState } });
 assert.equal(unrelated.find("[name=name]").value, "Matie");
 await resumed.submit();
 assert.equal(resumed.replies.length, 1);
 assert.match(resumed.replies[0], /clickable.*where to play/);
 assert.match(resumed.replies[0], /No defaults or extra images/);
 assert.match(resumed.replies[0], /only about Taste storage.*email code or X/);
 assert.ok(resumed.replies[0].endsWith("- City — Melbourne\n- Name — Nori\n- Look — Skillbit"));
});

test("a long suggested name can be corrected without losing a choice whose image cannot load", async t => {
 const spec = structuredClone(identity);
 spec.fields[1].value = "M".repeat(61);
 spec.fields[2].options[0].image = "data:image/webp;base64,AA==";
 const ui = mount(t, renderOnboardingForm(spec));
 const image = ui.find(".matie-look img");
 if (image) image.dispatchEvent(new image.ownerDocument.defaultView.Event("error"));
 assert.equal(ui.find(".matie-look img"), null);
 assert.equal(ui.find(".matie-look [data-option]").textContent, "Kopbit");
 assert.equal(ui.find("[data-preview] img").hidden, true);
 await ui.submit();
 assert.deepEqual(ui.replies, []);
 assert.equal(ui.find("[name=name]").value, spec.fields[1].value);
 ui.fill("[name=name]", "Kopo");
 await ui.submit();
 assert.match(ui.replies[0], /Name — Kopo[\s\S]*Look — Kopbit/);
});

const webp = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQqir0rP+BiOh/AAA=";

test("one public lookup supplies inline pictures and keeps owner overrides local", async t => {
 const origin = "https://matestable.example";
 const requests = [];
 const options = ["kawaii/skillbit", "bird/kopbit", "dog/bellpup", "cat/fluff", "robot/clawdex"].map(value =>
  ({ value, label: value.split("/")[1], image: `${origin}/images/matie/avatar/${value}/avatar.webp`, imageData: webp }));
 t.mock.method(globalThis, "fetch", async url => {
  requests.push(url.href);
  assert.equal(url.pathname, "/api/matie/agent/first-choices");
  const batch = structuredClone(identity);
  batch.fields[2].options = options;
  return Response.json(batch);
 });
 const spec = await identityForm({ origin, avatar: "kawaii/skillbit", lang: "zh", name: "Owner choice", city: "Melbourne" });
 assert.equal(requests.length, 1);
 assert.equal(requests[0], origin + "/api/matie/agent/first-choices?lang=zh&include=kawaii%2Fskillbit");
 assert.doesNotMatch(requests.join("\n"), /Owner|Melbourne/);
 assert.equal(spec.fields[0].value, "Melbourne");
 assert.equal(spec.fields[0].help, undefined);
 assert.equal(spec.fields[1].value, "Owner choice");
 assert.equal(spec.fields[2].options.length, 5);
 assert.ok(spec.fields[2].options.every(option => option.image === webp && !("imageData" in option)));
 assert.doesNotMatch(renderOnboardingForm(spec).html, /(?:src|href)="https?:|fetch\(|XMLHttpRequest|localStorage|sessionStorage/);
 const original = structuredClone(identity);
 original.fields[2].options = options;
 const resumed = await identityForm({ origin, batch: original, avatar: "dog/bellpup", city: "Sydney" });
 assert.equal(requests.filter(item => item.includes("first-choices")).length, 1);
 assert.deepEqual(resumed.fields[2].options.map(option => option.value), options.map(option => option.value));
 assert.equal(resumed.fields[2].value, "dog/bellpup");
 assert.equal(original.fields[2].value, "bird/kopbit");
 assert.deepEqual(await identityForm({origin, batch: resumed}), resumed);
 assert.equal(requests.length, 1);
 await assert.rejects(identityForm({ origin, avatar: "owner@example.test" }), /preset|collection/);
 options[0].image = "https://other.example/portrait.webp";
 await assert.rejects(identityForm({ origin }), /Invalid avatar/);
 assert.ok(requests.every(url => new URL(url).origin === origin));
});

function identitySet(index = 1) {
 const spec = structuredClone(identity);
 const options = ["dog", "bird", "cat", "animal", "exotic"].map((collection, i) => {
  const value = collection + "/pet-" + index;
  return { value, label: "Look " + index + "-" + i, image: "https://matestable.com/images/matie/avatar/" + value + "/avatar.webp", imageData:webp };
 });
 Object.assign(spec.fields[2], { options, value: options[0].value });
 return spec;
}

test("Show 5 more requests a new set without submitting answers or disclosing draft values", async t => {
 const calls = [];
 t.mock.method(globalThis, "fetch", async (url, init) => {
  calls.push(url);
  assert.equal(init.credentials, "omit");
  assert.equal(url.pathname, "/api/matie/agent/first-choices");
  return Response.json(identitySet(calls.length));
 });
 const spec = await identityForm({ name: "Butter", city: "Dunedin" });
 const form = renderOnboardingForm(spec);
 assert.equal(calls.length, 1);
 assert.equal(calls[0].href, "https://matestable.com/api/matie/agent/first-choices?lang=en");
 assert.equal(form.html.split(webp).length - 1, 5);
 assert.doesNotMatch(form.html, /(?:src|href)="https?:|fetch\(|XMLHttpRequest|localStorage|sessionStorage/);
 const ui = mount(t, form);
 ui.fill("[name=city]", "");
 ui.pick("avatar", "bird/pet-1");
 const refresh = ui.find('[data-action="refresh"]');
 assert.equal(refresh.textContent.trim(), "Show 5 more");
 await ui.submit("refresh");
 assert.equal(ui.replies.length, 1);
 assert.doesNotMatch(ui.replies[0], /Dunedin|Butter|Look 1-1|data:image|answers/i);
 const next = new URL(ui.replies[0].split(" ").at(-1));
 assert.equal(next.origin + next.pathname, "https://matestable.com/skills/matie-create/");
 const exclude = spec.fields[2].options.map(o => o.value);
 assert.deepEqual([...next.searchParams], [["exclude",exclude.join(",")]]);
 assert.equal(ui.find(".matie-choice-fields").hidden, false);
 assert.equal(ui.find("[name=city]").value, "");
 assert.equal(ui.find("[name=name]").value, "Butter");
 assert.equal(ui.find('[name=avatar]:checked').value, "bird/pet-1");
 assert.equal(ui.find("[data-amend]").hidden, true);
 assert.equal(calls.length, 1, "the preview does not access the network");
 const snapshot = ui.snapshots.at(-1);
 assert.equal(snapshot.modelContent, null);
 assert.doesNotMatch(JSON.stringify(snapshot),/base64|imageData/);
 const resumed = mount(t, form, { host: {widgetState:snapshot} });
 assert.equal(resumed.find('[name=avatar]:checked').value, "bird/pet-1");
 const fresh = await identityForm({batch:spec,exclude,avatar:"bird/pet-1"});
 assert.equal(calls.length, 2);
 assert.deepEqual([...calls[1].searchParams],[["lang","en"],["exclude",exclude.join(",")]]);
 assert.doesNotMatch(calls.join(" "), /Dunedin|Butter/);
 assert.equal(fresh.fields[0].value,"Dunedin");
 assert.equal(fresh.fields[1].value,"Butter");
 assert.equal(fresh.fields[2].value,undefined);
 assert.ok(fresh.fields[2].options.every(o=>!exclude.includes(o.value)));
 const second=mount(t,renderOnboardingForm(fresh));
 second.pick("avatar","cat/pet-2");
 await second.submit();
 assert.match(second.replies[0],/City — Dunedin\n- Name — Butter\n- Look — Look 2-2$/);
 assert.doesNotMatch(second.replies[0],/base64|exclude|pet-2/);
});

test("a reviewable chat refresh carries only edited fields outside the public URL", async t => {
 const spec = await identityForm({ batch: identitySet(), name: "Original", city: "Sydney" });
 const form = renderOnboardingForm(spec, { reviewRefresh: true });
 const ui = mount(t, form);
 assert.equal(ui.find("[data-prefill]").hidden, true);
 await ui.submit("refresh");
 const request = ui.replies[0];
 assert.match(request, /^Use a network-enabled workspace .*Work in ChatGPT.*complete raw .*form file.*WebP/);
 assert.doesNotMatch(request, /Original|Sydney/);
 const name = 'Fig "$&" <3';
 ui.fill("[name=name]", name);
 ui.pick("avatar", "bird/pet-1");
 assert.equal(ui.find("[data-prefill]").hidden, false);
 assert.equal(ui.replies.length, 1);
 await ui.submit("refresh");
 const [lookup, draft] = ui.replies[1].split("\n\n");
 assert.equal(lookup, request);
 assert.ok(draft.includes(JSON.stringify(name)));
 assert.doesNotMatch(draft, /https?:\/\//);
 assert.doesNotMatch(ui.replies[1], /Sydney|Look 1-1|data:image|answers/i);
 ui.fill("[name=city]", "");
 await ui.submit("refresh");
 assert.match(ui.replies[2], /City ""/);
 assert.equal(ui.snapshots.at(-1).modelContent, null);
 assert.equal(ui.find("[data-amend]").hidden, true);
 const plain = mount(t, form, {host:{sendFollowUpMessage:undefined}});
 plain.fill("[name=name]", "Private");
 assert.equal(plain.find("[data-prefill]").hidden, true);
 await plain.submit("refresh");
 assert.equal(plain.find("[data-manual] textarea").value, request);
 const dismissed = mount(t, form, {host:{async sendFollowUpMessage() {}}});
 dismissed.pick("avatar", "bird/pet-1");
 await dismissed.submit("refresh");
 assert.equal(dismissed.find("[role=status]").textContent, "You can keep editing this draft.");
 assert.equal(dismissed.find("[name=avatar]:checked").value, "bird/pet-1");
 assert.equal(dismissed.find("[data-action=refresh]").disabled, false);
 assert.equal(dismissed.find("[data-amend]").hidden, true);
 const cancelled = mount(t, form, {host:{sendFollowUpMessage() { throw Error("Cancelled"); }}});
 cancelled.fill("[name=city]", "Hobart");
 await cancelled.submit("refresh");
 assert.equal(cancelled.find("[data-manual]").hidden, true);
 assert.equal(cancelled.find("[name=city]").value, "Hobart");
 assert.equal(cancelled.find("[data-action=refresh]").disabled, false);
 assert.match(cancelled.find("[role=status]").textContent, /draft/);
});

test("a failed or repeated refresh leaves the earlier set available", async t => {
 const initial = await identityForm({batch:identitySet(),name:"Finn",city:"Canberra"});
 const exclude=initial.fields[2].options.map(o=>o.value);
 const copy=structuredClone(initial);
 const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:503}));
 await assert.rejects(identityForm({batch:initial,exclude}), /unavailable/);
 fetch.mock.mockImplementation(async()=>Response.json(identitySet()));
 await assert.rejects(identityForm({batch:initial,exclude}), /repeat/);
 assert.deepEqual(initial,copy);
});

test("retry uses only public look IDs, marks backups only when needed and keeps the form editable", async t => {
 const urls = [];
 t.mock.method(globalThis, "fetch", async url => {
  urls.push(url);
  return urls.length === 4 ? Response.json(identitySet()) : new Response(null, {status: 503});
 });
 const input = { name: "Aya", city: "Brisbane", avatar: "dog/milo", lang: "zh" };
 const backup = await identityForm(input);
 assert.equal(urls.length, 2);
 assert.equal(backup.fields[2].source, "fallback");
 assert.equal(backup.fields[2].value, "dog/milo");
 const ui = mount(t, renderOnboardingForm(backup));
 assert.match(ui.find("[data-field=avatar]").textContent, /备用名字/);
 assert.equal(ui.find("[data-action=refresh]").textContent.trim(), "重试官网");
 assert.equal(ui.find("[data-more]"), null);
 await ui.submit("refresh");
 assert.match(ui.replies[0], /^请用联网工作区.*ChatGPT.*Work.*完整.*表单文件.*重试获取官网 Matie 头像.*WebP/);
 assert.equal(ui.find("[role=status]").textContent, "你可以继续编辑当前草稿。");
 assert.doesNotMatch(ui.replies[0], /Aya|Brisbane|Milo/);
 assert.equal(ui.find("[name=city]").value, "Brisbane");
 assert.equal(ui.find("[data-amend]").hidden, true);
 const exclude = backup.fields[2].options.map(option => option.value);
 const live = await identityForm({ ...input, avatar: undefined, exclude, batch: backup });
 assert.equal(live.fields[2].source, "first-choices");
 assert.equal(live.fields[2].options.length, 5);
 assert.equal(urls.length, 4);
 assert.equal(urls.at(-1).searchParams.get("exclude"), exclude.join(","));
 assert.doesNotMatch(urls.join("|"), /Brisbane|Aya/);
 await assert.rejects(identityForm({exclude:["email@example.test"]}), /public preset/);
 assert.equal(urls.length, 4);
});

test("validate the embedded set before using any image and preserve the public response", async t => {
 t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected network access"); });
 const batch = identitySet();
 const look = batch.fields[2];
 const retained = await identityForm({ batch });
 assert.deepEqual(retained.fields[2].options, look.options.map(({value, label, imageData}) => ({value, label, image:imageData})));
 assert.equal(look.source, undefined);
 for (const invalid of [undefined, "https://example.test/1.webp", "data:image/svg+xml;base64,AA==", "data:image/webp;base64,AA==", webp + "AAAA", webp + '" onerror="bad']) {
  const broken = structuredClone(batch);
  broken.fields[2].options[4].imageData = invalid;
  await assert.rejects(identityForm({batch:broken}), /WebP/);
 }
 look.options[4].image = "https://other.example/a.webp";
 await assert.rejects(identityForm({batch}), /Invalid avatar/);
 look.options[4] = look.options[0];
 await assert.rejects(identityForm({batch}), /distinct/);
 look.options.pop();
 await assert.rejects(identityForm({batch}), /five available looks/);
 assert.equal(globalThis.fetch.mock.callCount(), 0);
});

test("a destination reveals only its required choices and can be submitted with sign-in", async t => {
 const spec = accountForm({ name: "Nori" });
 assert.deepEqual(spec.fields[0].options.map(item => item.value), ["official", "connected", "self-hosted"]);
 const ui = mount(t, renderOnboardingForm(spec));
 await ui.submit();
 assert.deepEqual(ui.replies, []);
 assert.equal(ui.find("[name=email]").disabled, true);
 assert.equal(ui.find("[data-field=setup]").hidden, true);
 ui.pick("playground", "connected");
 ui.pick("custody", "hosted");
 ui.pick("setup", "email");
 await ui.submit();
 assert.deepEqual(ui.replies, []);
 ui.fill("[name=email]", "owner@example.test");
 await ui.submit();
 assert.match(ui.replies[0], /connected to Mate’s Table[\s\S]*My Mate’s Table account[\s\S]*Email code[\s\S]*owner@example.test/);
 assert.equal(ui.find(".matie-choice-fields").hidden, true);
 assert.equal(ui.find("[data-action=submit]").parentElement.hidden, true);
 assert.equal(ui.find("[data-action=submit]").disabled, true);
 await ui.submit();
 assert.equal(ui.replies.length, 1);
 ui.find("[data-amend]").click();
 assert.equal(ui.find(".matie-choice-fields").hidden, false);
 ui.pick("playground", "self-hosted");
 for (const name of ["setup", "email", "custody"]) {
  assert.equal(ui.find(`[data-field=${name}]`).hidden, true);
  assert.equal(ui.find(`[name=${name}]`).disabled, true);
 }
 await ui.submit();
 assert.match(ui.replies[1], /Run everything on my site/);
 assert.doesNotMatch(ui.replies[1], /My Mate’s Table account|owner@example|email|sign in/i);
 ui.find("[data-amend]").click();
 ui.pick("playground", "official");
 assert.equal(ui.find("[name=custody]:checked").value, "hosted");
 assert.equal(ui.find("[name=email]").value, "owner@example.test");
 ui.pick("custody", "independent");
 ui.pick("setup", "x");
 assert.equal(ui.find("[name=email]").disabled, true);
 await ui.submit();
 assert.match(ui.replies[2], /Play on Mate’s Table[\s\S]*My own site[\s\S]*Continue with X/);
 assert.doesNotMatch(ui.replies[2], /example|email|website/);
 assert.deepEqual(ui.snapshots, []);
 const signIn = accountForm({ name: "Nori", playground: "connected", custody: "hosted" });
 assert.deepEqual(signIn.fields.map(field => field.id), ["setup", "email"]);
 assert.deepEqual(signIn.fields[0].options.map(option => option.value), ["email", "x"]);
 assert.throws(() => accountForm({ name: "Nori", playground: "self-hosted" }), /no sign-in/);
});

test("a resumed official choice collects method and storage without requesting email in an unconnected host", async t => {
 const spec = accountForm({name:"Figgy", playground:"official", collectEmail:false});
 assert.deepEqual(spec.fields.map(f=>f.id),["custody","setup"]);
 const ui = mount(t, renderOnboardingForm(spec));
 assert.equal(ui.find("input:checked"),null);
 ui.pick("setup","email");
 await ui.submit();
 assert.deepEqual(ui.replies, []);
 ui.pick("custody","hosted");
 await ui.submit();
 assert.match(ui.replies[0], /clickable[\s\S]*My Mate’s Table account[\s\S]*Email code/);
 assert.doesNotMatch(ui.replies[0], /@|Your email address|2A|Continue with X/);
 assert.equal(ui.find("[data-action=submit]").parentElement.hidden, true);
 ui.find("[data-amend]").click();
 assert.equal(ui.find("[name=setup]:checked").value, "email");
 assert.equal(ui.find("[data-action=submit]").parentElement.hidden, false);
});

test("a private interview keeps later decisions interactive and an unconnected meal stays in this chat", async t => {
 const taste = firstTasteForm({title:"First Taste",lang:"zh",questions:[
  {label:"午餐想吃什么？",options:["热汤","凉面","烤蔬菜"].map(label=>({label}))},
 ]});
 const ui = mount(t, renderOnboardingForm(taste));
 await ui.submit("skip");
 assert.match(ui.replies[0], /跳过/);
 assert.match(ui.replies[0], /点选/);
 assert.doesNotMatch(ui.replies[0], /热汤|凉面|烤蔬菜/);
 const context = {name:"Figgy",questions:["What should I have for lunch?","Which soup travels well?"]};
 const meal = firstMealForm(context);
 assert.equal(meal.summary, undefined);
 assert.equal(mount(t, renderOnboardingForm(meal)).find("[data-action=playground]"), null);
 assert.match(firstMealForm({...context,chatDraft:true}).summary[0], /unsent draft/);
 const pick = mount(t,renderOnboardingForm(meal));
 pick.pick("meal","2");
 await pick.submit();
 assert.match(pick.replies[0], /Which soup travels well/);
 assert.doesNotMatch(pick.replies[0], /clickable|where to play|unsent draft/);
});

test("a pending Playground has a separate action that never submits the meal draft", async t => {
 for (const lang of ["en", "zh"]) {
  const form = firstMealForm({ name:"Cedar", lang, pendingPlayground:true,
   questions:["Noodles or rice?", "How much time do I need?"] });
  assert.equal(form.pendingPlayground, true);
  const ui = mount(t, renderOnboardingForm(form));
  ui.pick("meal","__other__");
  ui.fill("[data-other] input","Private lunch note");
  await ui.submit("playground");
  assert.equal(ui.replies.length, 1);
  assert.match(ui.replies[0], lang === "zh" ? /私密游乐场/ : /private Playground/);
  assert.doesNotMatch(ui.replies[0], /Private lunch note|Noodles|https?:|A\$|@/);
  assert.equal(ui.find("[data-other] input").value, "Private lunch note");
  assert.equal(ui.find("[data-amend]").hidden, true);
  await ui.submit();
  assert.equal(ui.replies.length, 2);
  assert.ok(ui.replies[1].endsWith("Private lunch note"));
 }
});

test("same-name portraits use their visible position without revealing a catalogue path", async t => {
 const spec = structuredClone(identity);
 spec.fields[2].options[1].label = "Kopbit";
 const ui = mount(t, renderOnboardingForm(spec));
 ui.pick("avatar", "kawaii/skillbit");
 await ui.submit();
 assert.match(ui.replies[0], /Look — B\. Kopbit/);
 assert.doesNotMatch(ui.replies[0], /kawaii|bird\//);
});

test("the roster explains only the selected action and never submits a pet key", async t => {
 const ui = mount(t, renderOnboardingForm(rosterForm({ name: "Nori", city: "tokyo", pets: [
  { id: "active-pet", active: true, city: "sydney", number: "SYD100", name: "Milo" },
  { id: "old-pet", active: false, city: "sydney", name: "Ollie" },
 ] })));
 assert.equal(ui.find("[data-effect]").textContent, "");
 assert.equal(ui.find("input:checked"), null);
 ui.pick("pet", "create");
 assert.match(ui.find("[data-effect]").textContent, /Milo, will become inactive/);
 ui.pick("pet", "active-pet");
 assert.match(ui.find("[data-effect]").textContent, /Nori won’t be created/);
 await ui.submit();
 assert.match(ui.replies[0], /Keep using Milo · Sydney · SYD100/);
 assert.doesNotMatch(ui.replies[0], /Ollie|active-pet|inactive|Nori/);
 assert.deepEqual(ui.snapshots, []);
});

test("First Taste offers only the Agent's questions, keeps previews out of evidence and supports partial replies", async t => {
 const first = { label: "Which would you order before the train?", options: [
  {label: "Soup", detail: "I’ll look for a counter seat."}, {label: "Rice ball"}, {label: "Sandwich"},
 ] };
 const second = { label: "When would you change your order?", options: [{label:"Rain"}, {label:"A queue"}, {label:"A call"}] };
 const spec = firstTasteForm({ title: "Lunch", summary: ["A recalled habit"], questions:[first,second] });
 const ui = mount(t, renderOnboardingForm(spec));
 assert.equal(ui.find("input:checked"), null);
 ui.pick("q1", "1");
 assert.equal(ui.find("[data-effect]").textContent, first.options[0].detail);
 ui.pick("q2", "__other__");
 await ui.submit();
 assert.equal(ui.replies.length, 0);
 ui.fill("[data-field=q2] [data-other] input", "When I can stay longer");
 ui.pick("q2", "2");
 ui.pick("q2", "__other__");
 ui.find("[data-field=q1] [data-clear]").click();
 assert.equal(ui.find("[data-effect]").textContent, "");
 await ui.submit();
 assert.match(ui.replies[0], /Q2\. When would you change your order\? — When I can stay longer/);
 assert.doesNotMatch(ui.replies[0], /Q1|queue|Soup|counter seat|recalled|__other__/);
 ui.find("[data-amend]").click();
 await ui.submit("skip");
 assert.doesNotMatch(ui.replies[1], /longer/);
 assert.match(ui.replies[1], /skip/);
 assert.deepEqual(ui.snapshots, []);
 assert.throws(() => firstTasteForm({ questions: [] }));
 assert.throws(() => firstTasteForm({ questions: [first,second,first,second] }));
 assert.throws(() => firstTasteForm({ questions: [{ ...first, options: first.options.slice(1) }] }));
});

test("a Taste follow-up follows the selected meal without resetting or submitting a hidden branch", async t => {
 const options = (...labels) => labels.map(label => ({ label }));
 const ui = mount(t, renderOnboardingForm(firstTasteForm({ title: "Station lunch", questions: [
  {label:"Lunch?", options:options("Soup", "Sandwich", "Coffee")},
  {label:"Which broth?", options:options("Clear", "Rich", "Spicy"), when:{field:"q1",value:"1"}},
  {label:"Which bread?", options:options("Rye", "Sourdough", "White"), when:{field:"q1",value:"2"}},
 ] })));
 assert.equal(ui.find("[data-field=q2]").hidden, true);
 assert.equal(ui.find("[data-field=q3]").hidden, true);
 ui.pick("q1", "1");
 ui.pick("q2", "3");
 ui.pick("q1", "2");
 assert.equal(ui.find("[data-field=q2]").hidden, true);
 assert.equal(ui.find("[data-field=q3] legend").textContent, "Q2. Which bread?");
 ui.pick("q3", "1");
 await ui.submit();
 assert.match(ui.replies[0], /Q2\. Which bread\? — Rye/);
 assert.doesNotMatch(ui.replies[0], /broth|Spicy|Q3/);
 ui.find("[data-amend]").click();
 ui.pick("q1", "1");
 assert.equal(ui.find("[name=q2]:checked").value, "3");
 await ui.submit();
 assert.match(ui.replies[1], /Which broth\? — Spicy/);
 assert.doesNotMatch(ui.replies[1], /bread|Rye/);
});

test("First Taste keeps native arrow selection open until Tab and folds pointer choices", async t => {
 const options = ["Soup", "Rice", "Noodles"].map(label => ({ label }));
 const ui = mount(t, renderOnboardingForm(firstTasteForm({ title: "Lunch", questions: [{ label: "Meal?", options }] })));
 const group = ui.find("[data-field=q1] .matie-options");
 const { KeyboardEvent, FocusEvent } = group.ownerDocument.defaultView;
 const move = (from, to) => {
  ui.find(`[name=q1][value="${from}"]`).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  ui.pick("q1", to);
  assert.equal(group.hidden, false);
  assert.equal(ui.find(`[name=q1][value="${to}"]`).checked, true);
 };
 move("1", "2");
 move("2", "3");
 const last = ui.find('[name=q1][value="3"]');
 last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
 last.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
 assert.equal(group.hidden, true);
 assert.equal(ui.find("[data-answer]").textContent, "Noodles");
 ui.find("[data-edit]").click();
 ui.pick("q1", "1");
 assert.equal(group.hidden, true);
 assert.equal(ui.find("[data-answer]").textContent, "Soup");
 assert.equal(ui.replies.length, 0);
 await ui.submit();
 assert.match(ui.replies[0], /Meal\? — Soup/);
});

test("clearing the first answer keeps independent question numbers stable", async t => {
 const options = ["One", "Two", "Three"].map(label => ({ label }));
 const ui = mount(t, renderOnboardingForm(firstTasteForm({ title: "Lunch", questions: [
  { label: "Meal?", options }, { label: "Broth?", options, when: { field: "q1", value: "2" } },
  { label: "Other occasions?", options },
 ] })));
 ui.pick("q1", "2");
 ui.pick("q2", "1");
 ui.pick("q3", "3");
 ui.find("[data-field=q1] [data-clear]").click();
 assert.equal(ui.find("[data-field=q2]").hidden, true);
 assert.equal(ui.find("[data-field=q1] .matie-options").hidden, false);
 await ui.submit();
 assert.match(ui.replies[0], /Q3\. Other occasions\? — Three/);
 assert.doesNotMatch(ui.replies[0], /Broth|Meal\?/);
});

test("a private reply remains selectable when copying fails, and goes away after editing", async t => {
 const spec = firstMealForm({ name: "Milo", lang: "zh", questions: ["晚饭选什么？","午饭去哪吃？"] });
 const ui = mount(t, renderOnboardingForm(spec), { host: { sendFollowUpMessage: undefined } });
 assert.equal(ui.find("[data-action=submit]").textContent, "复制回复");
 ui.pick("meal", "2");
 await ui.submit();
 assert.equal(ui.find("[data-manual]").hidden, false);
 assert.match(ui.find("[data-manual] textarea").value, /午饭去哪吃/);
 ui.pick("meal", "1");
 assert.equal(ui.find("[data-manual]").hidden, true);
 assert.equal(ui.find("[data-manual] textarea").value, "");
});

test("a slow host receives only one reply and a late failure cannot reveal answers from another branch", async t => {
 let reject, calls = 0;
 const ui = mount(t, renderOnboardingForm(accountForm({name:"Kopo",signInOnly:true})), {host: {
  sendFollowUpMessage() { calls++; return new Promise((_, fail) => { reject = fail; }); },
 }});
 ui.pick("setup", "email");
 ui.fill("[name=email]", "owner@example.test");
 await ui.submit();
 await ui.submit();
 assert.equal(calls, 1);
 ui.pick("setup", "x");
 reject(Error("Unavailable"));
 await new Promise(resolve => setImmediate(resolve));
 assert.equal(ui.find("[data-manual]").hidden, true);
 assert.equal(ui.find("[data-manual] textarea").value, "");
 assert.equal(ui.find("[data-action=submit]").disabled, false);
});

test("branch rules require an earlier single choice and all dynamic text stays escaped", () => {
 const spec = accountForm({name:'<img src=x onerror="alert(1)">'});
 spec.fields[0].options[0].detail = '"><script>alert(1)</script>';
 const fragment = renderOnboardingForm(spec);
 assert.doesNotMatch(fragment.html, /<img src=x|<script>alert/);
 spec.fields[1].when.value = "unknown";
 assert.throws(() => renderOnboardingForm(spec), /earlier single choice/);
 spec.fields.reverse();
 assert.throws(() => renderOnboardingForm(spec), /earlier single choice/);
});
