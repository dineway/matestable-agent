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
 assert.deepEqual(resumed.replies, ["Create your Matie\n\nHere are my answers.\n\n- City — Melbourne\n- Name — Nori\n- Look — Skillbit"]);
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

test("the identity renderer makes a single public lookup, keeps owner overrides local and tolerates a missing portrait", async t => {
 const origin = "https://matestable.example";
 const requests = [];
 const options = ["kawaii/skillbit", "bird/kopbit", "dog/bellpup", "cat/fluff", "robot/clawdex"].map(value =>
  ({ value, label: value.split("/")[1], image: `${origin}/images/matie/avatar/${value}/avatar.webp` }));
 t.mock.method(globalThis, "fetch", async url => {
  requests.push(url.href);
  if (url.pathname.endsWith("first-choices")) {
   const batch = structuredClone(identity);
   batch.fields[2].options = options;
   return Response.json(batch);
  }
  if (url.href === options[1].image) throw Error("Picture unavailable");
  return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/webp" } });
 });
 const spec = await identityForm({ origin, avatar: "kawaii/skillbit", lang: "zh", name: "Owner choice", city: "Melbourne" });
 assert.equal(requests.length, 6);
 assert.equal(requests[0], origin + "/api/matie/agent/first-choices?lang=zh&include=kawaii%2Fskillbit");
 assert.doesNotMatch(requests.join("\n"), /Owner|Melbourne/);
 assert.equal(spec.fields[0].value, "Melbourne");
 assert.equal(spec.fields[0].help, undefined);
 assert.equal(spec.fields[1].value, "Owner choice");
 assert.equal(spec.fields[2].options.length, 5);
 assert.equal(spec.fields[2].options[1].image, undefined);
 assert.match(spec.fields[2].options[0].image, /^data:image\/webp;base64,/);
 assert.doesNotMatch(renderOnboardingForm(spec).html, /https?:\/\/|fetch\(|XMLHttpRequest|localStorage|sessionStorage/);
 const original = structuredClone(identity);
 original.fields[2].options = options;
 const resumed = await identityForm({ origin, batch: original, avatar: "dog/bellpup", city: "Sydney" });
 assert.equal(requests.filter(item => item.includes("first-choices")).length, 1);
 assert.deepEqual(resumed.fields[2].options.map(option => option.value), options.map(option => option.value));
 assert.equal(resumed.fields[2].value, "dog/bellpup");
 assert.equal(original.fields[2].value, "bird/kopbit");
 await assert.rejects(identityForm({ origin, avatar: "owner@example.test" }), /preset|collection/);
 options[0].image = "https://other.example/portrait.webp";
 await assert.rejects(identityForm({ origin }), /Invalid avatar/);
 assert.ok(requests.every(url => new URL(url).origin === origin));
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
