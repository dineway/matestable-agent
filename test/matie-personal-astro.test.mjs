import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { dev } from "astro";
import { Window } from "happy-dom";
import { createMatieClient } from "@matestable/matie-client-sdk";
import { connectBrowserRuntime } from "@matestable/matie-client-sdk/browser/environment";
import { watchTasteUpdates } from "../packages/matie-client/dist/taste/watch-updates.js";
import { defaultPersonalModel } from "@matestable/matie-contracts/personal-settings";

const nativeFetch = globalThis.fetch;
const server = await dev({ root: fileURLToPath(new URL("./fixtures/matie-astro/", import.meta.url)), server: { host: "127.0.0.1", port: 0 }, logLevel: "silent" });
const origin = `http://127.0.0.1:${server.address.port}`;
const window = new Window({ url: `${origin}/personal/?view=chat`, settings: { disableJavaScriptFileLoading: true, disableJavaScriptEvaluation: true } });
for (const name of ["document", "IntersectionObserver", "MutationObserver", "sessionStorage", "location", "history", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "HTMLAnchorElement", "HTMLFormElement", "FormData", "Option", "Element", "Event", "CustomEvent", "MouseEvent", "AbortController", "customElements", "ResizeObserver", "DOMParser", "CSS"]) {
 Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
}
Object.assign(globalThis, { window, requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window) });
await import("../packages/matie-client/dist/personal/chat-controller.js");
await import("../packages/matie-client/dist/personal/game-panel-controller.js");
await import("../packages/matie-client/dist/personal/meal-controller.js");
await import("../packages/matie-client/dist/personal/data-portability-controller.js");
await import("../packages/matie-client/dist/personal/settings-controller.js");
await import("../packages/matie-client/dist/personal/avatar-settings-controller.js");
await import("../packages/matie-client/dist/personal/pet-controller.js");
await import("../packages/matie-client/dist/avatar/avatar-picker-controller.js");
await import("../packages/matie-client/dist/browser/region-controller.js");

const owner = "native-personal-owner";
const draftKey = id => `matie-unsaved:v1:${owner}:personal-chat:${id || "new"}`;
async function page(query = {}) {
 const url = new URL("/personal/", origin);
 for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, typeof value === "string" ? value : JSON.stringify(value));
 const response = await nativeFetch(url); assert.equal(response.status, 200); return response.text();
}
function mount(html, runtime) {
 const parsed = new DOMParser().parseFromString(html, "text/html");
 const host = document.createElement("div");
 if (runtime) connectBrowserRuntime(host, runtime);
 host.append(...Array.from(parsed.body.children).map(node => document.importNode(node, true)));
 document.body.replaceChildren(host); return host;
}
function edit(input, value) { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); }
function submit(form) { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }
async function until(check) {
 for (let attempt = 0; attempt < 150; attempt++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
 assert.ok(check(), "The native interaction did not settle.");
}
function turn(input, overrides = {}) {
 const at = "2026-11-07T00:00:00.000Z";
 return { id: input.requestId, chat_id: input.chatId, prompt: input.text, reply: "", sequence: 1, status: "running", model: defaultPersonalModel.model, model_mode: "openai-compatible", created_at: at, updated_at: at, error_code: null, error_message: null, ...(input.meal ? { meal: input.meal } : {}), ...overrides };
}
function streaming(events) { return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } }); }
function runtime(transport, readPage = async () => { throw new Error("Unexpected page read"); }) {
 return { client: createMatieClient({ baseUrl: `${origin}/owner-api`, headers: () => ({ "X-Owner-Session": "ephemeral-fixture-session" }), fetch: transport }), readPage, navigate: async () => { throw new Error("Unexpected navigation"); } };
}
test.beforeEach(() => { globalThis.fetch = async () => { throw new Error("A component bypassed its supplied transport."); }; });
test.afterEach(() => { document.body.replaceChildren(); sessionStorage.clear(); history.replaceState(null, "", "/personal/?view=chat"); globalThis.fetch = nativeFetch; });
test.after(async () => { await window.happyDOM.close(); await server.stop(); });

test("native chat renders saved Taste changes and private navigation without hydration", async () => {
 const saved = turn({ chatId: "saved-chat", requestId: "saved-turn", text: "I prefer clear broth." }, { status: "completed", reply: "A useful standard.", taste: { saved: 1, tentative: 1, replaced: 0, forgotten: 1 } });
 const html = await page({ chat: saved.chat_id, turns: [saved] });
 assert.doesNotMatch(html, /<astro-island|react-dom|react\/jsx-runtime/);
 for (let visit = 0; visit < 2; visit++) {
  const host = mount(html);
  assert.match(host.textContent, /Taste updated: 1 saved · 1 awaiting confirmation · 1 forgotten/);
  assert.equal(host.querySelector('a[href="/personal/?view=taste"]').textContent, "View Taste");
  assert.equal(host.querySelector("small.personal-chat-status").textContent, "Conversation saved · deepseek/deepseek-v4.1-flash-1214");
 }
});

test("the personal chat entry registers message actions before the first transcript refresh", async () => {
 const host=mount(await page());
 assert.ok(host.querySelector("matie-personal-chat"));
 assert.ok(customElements.get("matie-message-actions"));
});

test("the selected first meal stays editable in a new chat and never replaces unsent work", async () => {
 const calls = [];
 const transport = runtime(async (url, init) => {
  calls.push([new URL(String(url)).pathname, JSON.parse(init.body)]);
  return Response.json({ received: true });
 });
 const fresh = await page({ firstMeal: "1" });
 const input = mount(fresh, transport).querySelector("#personal-chat-message");
 assert.equal(input.value, "Which noodles fit a short lunch?");
 await until(() => calls.length === 1);
 assert.deepEqual(calls, [["/owner-api/onboarding/first-meal", { id: "1f3a7994-1d32-4e65-a916-b5931f1c300e" }]]);
 edit(input, "How about a quick breakfast?");
 const returned = mount(fresh, transport).querySelector("#personal-chat-message");
 assert.equal(returned.value, "How about a quick breakfast?");
 assert.equal(calls.length, 1);
 for (const view of [{ chat: "saved" }, { readonly: "1" }, { search: "broth" }, { meal: "1" }]) {
  assert.doesNotMatch(await page({ firstMeal: "1", ...view }), /Which noodles fit a short lunch/);
 }
});

test("the personal composer stops the displayed turn without submitting its draft", async () => {
 const active = turn({ chatId: "saved-chat", requestId: "saved-turn", text: "Compare two ways to cook rice." });
 const open = await page({ chat: active.chat_id, turns: [active] });
 const stopped = await page({ chat: active.chat_id, turns: [{ ...active, status: "stopped" }] });
 const calls = [];
 const host = mount(open, runtime(async (url, init) => {
  calls.push([new URL(String(url)).pathname, JSON.parse(init.body)]);
  return Response.json({});
 }, async () => new Response(stopped)));
 const button = host.querySelector("form [data-chat-primary]");
 assert.equal(button.type, "button");
 assert.equal(button.getAttribute("aria-label"), "Stop response");
 const input = host.querySelector("#personal-chat-message");
 edit(input, "Keep this separate draft.");
 button.click();
 await until(() => button.type === "submit" && !button.disabled);
 assert.deepEqual(calls, [["/owner-api/chat/stop", { id: active.id }]]);
 assert.equal(input.value, "Keep this separate draft.");
 assert.ok(host.querySelector(".personal-chat-reply .matie-reply-author [data-matie-avatar]"));
});

test("native original-history search links to the saved exchange and separates historical suggestions from Taste", async () => {
 const html = await page({ search: "broth" }), host = mount(html);
 assert.equal(host.querySelector('details[open] summary').textContent, "Search saved messages");
 assert.equal(host.querySelector("[data-chat-compose]").hidden, true); assert.equal(host.querySelector("[data-chat-empty]"), null);
 const result = host.querySelector('[aria-label="Search results"]');
 assert.match(result.textContent, /Current Taste remains separate/); assert.match(result.textContent, /Matie: Try broth/);
 assert.equal(result.querySelector("script"), null); assert.match(result.textContent, /<script>untrusted<\/script>/);
 const url = new URL(result.querySelector("a").href); assert.equal(url.searchParams.get("before"), "5"); assert.equal(url.hash, "#turn-saved-turn");
 const saved = turn({ chatId: "saved-chat", requestId: "saved-turn", text: "Broth?" }, { status: "completed", reply: "A suggestion", sequence: 4 });
 const opened = mount(await page({ chat: "saved-chat", before: "5", turns: [saved] }));
 assert.ok(opened.querySelector("#turn-saved-turn")); assert.match(opened.textContent, /Latest messages/);
 assert.equal(opened.querySelector("[data-chat-compose]").hidden, true);
 assert.match(opened.textContent, /3 saved exchanges are outside current model context/);
 assert.match(opened.textContent, /Your original message: “broth”/);
 const failedHistory = mount(await page({ chat: "saved-chat", before: "5", codex: "1", turns: [{ ...saved, status: "failed", error_code: "MATIE_MODEL_KEY_REQUIRED", error_message: "Saved failed attempt" }] }));
 assert.equal(failedHistory.querySelector("[data-retry-turn]"), null);
 assert.doesNotMatch(failedHistory.textContent, /Choose a connected computer and model/);
});

test("an empty imported-history list renders the normal chat without a stray numeric placeholder", async () => {
 const host = mount(await page({ emptyOriginals: "1" }));
 assert.equal(host.querySelector(".personal-originals"), null);
 assert.ok(host.querySelector("[data-chat-empty]"));
 const bareText = Array.from(host.querySelector("matie-personal-chat").childNodes).filter(node => node.nodeType === 3).map(node => node.textContent.trim()).filter(Boolean);
 assert.deepEqual(bareText, []);
});

test("private connection dismissal uses the owner transport and leaves source navigation in the existing Taste entry", async () => {
 const calls = [];
 const transport = runtime(async (url, options) => { calls.push({ url: String(url), body: JSON.parse(options.body) }); return Response.json({ dismissed: true }); },
  async () => new Response(await page({ component: "consolidation", dismissed: "1" })));
 const host = mount(await page({ component: "consolidation" }), transport);
 assert.equal(host.querySelector('[data-matie-region="personal-consolidation"]').hasAttribute("hidden"), false);
 assert.match(host.textContent, /Only you can see these suggestions/);
 const insights = host.querySelector("details.taste-insights");
 assert.equal(insights.open, false);
 insights.open = true;
 const suggestion = host.querySelector("details.taste-pattern");
 assert.equal(suggestion.open, false);
 assert.match(suggestion.querySelector("summary").textContent, /Different meal conditions may explain these judgments/);
 assert.equal(suggestion.querySelectorAll("blockquote").length, 2);
 assert.match(suggestion.textContent, /Clear broth for lunch/);
 suggestion.open = true;
 assert.equal(host.querySelector('a').getAttribute('href'), '/personal/?view=taste');
 host.querySelector('[data-region-action="taste/connections/dismiss"]').click();
 await until(() => host.querySelector('[data-matie-region="personal-consolidation"]').hidden);
 assert.equal(calls.length, 1); assert.equal(calls[0].body.id, "a".repeat(64));
 assert.match(calls[0].url, /owner-api\/taste\/connections\/dismiss$/);
 assert.equal(host.querySelectorAll('[data-region-action="taste/connections/dismiss"]').length, 0);
 const readonly = mount(await page({ component: "consolidation", readonly: "1" }));
 assert.equal(readonly.querySelector('[data-region-action="taste/connections/dismiss"]'), null);
 assert.ok(readonly.querySelector(".taste-pattern blockquote a"));
});

test("an unacknowledged message retains both request identities across a return and isolates other owners", async () => {
 const html = await page(), sent = [];
 const transport = runtime(async (_url, options) => { sent.push(JSON.parse(options.body)); throw new Error("Lost first acknowledgement"); });
 let host = mount(html, transport); edit(host.querySelector("textarea"), "Why did my broth turn cloudy?"); submit(host.querySelector("[data-chat-compose]"));
 await until(() => host.querySelector("[data-chat-error]").hidden === false);
 host = mount(html, transport); assert.equal(host.querySelector("textarea").value, sent[0].text); submit(host.querySelector("[data-chat-compose]"));
 await until(() => sent.length === 2 && !host.querySelector("textarea").disabled);
 assert.equal(sent[1].chatId, sent[0].chatId); assert.equal(sent[1].requestId, sent[0].requestId);
 assert.match(sent[0].chatId, /^[a-f0-9-]{36}$/);
 host = mount(await page({ owner: "another-owner" }), transport); assert.equal(host.querySelector("textarea").value, "");
});

test("slow transcript reads do not block the first text, the next question or its stop button", async () => {
 const streams = [], reads = [];
 const transport = runtime(async (_url, options) => {
  if (options.method !== "POST") return Response.json({ chats: [] });
  const current = turn(JSON.parse(options.body), { sequence: streams.length + 1 });
  return new Response(new ReadableStream({
   start(output) {
    const send = event => output.enqueue(new TextEncoder().encode("data: " + JSON.stringify(event) + "\n\n"));
    send({ type: "saved", turn: current });
    streams.push({
     text: text => send({ type: "text", text }),
     finish: reply => { send({ type: "done", turn: { ...current, status: "completed", reply } }); output.close(); },
    });
   },
  }), { headers: { "Content-Type": "text/event-stream" } });
 }, (_href, signal) => new Promise(resolve => reads.push({ signal, resolve })));
 const host = mount(await page(), transport);
 const form = host.querySelector("[data-chat-compose]"), input = form.querySelector("textarea");
 const primary = form.querySelector("[data-chat-primary]");
 edit(input, "Broth <img src=x>"); submit(form);
 await until(() => primary.title === "Stop response");
 assert.equal(reads.length, 0);
 assert.equal(host.querySelector(".personal-chat-user p").textContent, "Broth <img src=x>");
 assert.equal(host.querySelector(".personal-chat-user img"), null);
 streams[0].text("First visible words ");
 await until(() => host.querySelector("[data-turn] [data-reply-content]")?.textContent.includes("First visible"));
 edit(input, "Keep the second draft.");
 streams[0].finish("First visible words and the last one.");
 await until(() => reads.length === 1 && primary.title === "Send message" && !primary.disabled);
 assert.match(host.querySelector("[data-turn] [data-reply-content]").textContent, /last one\./);
 assert.equal(input.value, "Keep the second draft.");
 submit(form);
 await until(() => streams.length === 2 && primary.title === "Stop response");
 assert.equal(reads[0].signal.aborted, true);
 reads[0].resolve(new Response('<div data-matie-region="personal-chat-messages">Stale view</div>'));
 streams[1].text("Second response ");
 await until(() => host.querySelectorAll("[data-turn] [data-reply-content]")[1]?.textContent.includes("Second response"));
 assert.equal(host.querySelectorAll("[data-turn]").length, 2);
 assert.doesNotMatch(host.textContent, /Stale view/);
 streams[1].finish("Second response complete.");
 await until(() => reads.length === 2 && primary.title === "Send message");
 reads[1].resolve(new Response('<div data-matie-region="personal-chat-messages">Saved view</div>'));
 await until(() => host.textContent.includes("Saved view"));
});

test("saved streaming replies use the supplied transport, update the meal link and clear only their acknowledged draft", async () => {
 const calls = []; let saved;
 const transport = runtime(async (url, options) => {
  const headers = new Headers(options.headers); assert.equal(headers.get("X-Owner-Session"), "ephemeral-fixture-session");
  assert.equal(headers.get("Matie-API-Version"), "1"); calls.push({ url: String(url), accept: headers.get("Accept") });
  if (options.method !== "POST") return Response.json({ chats: [{ id: saved.chat_id, title: "Broth" }] });
  const initial = turn(JSON.parse(options.body)); saved = { ...initial, status: "completed", reply: "Keep the simmer gentle." };
  return streaming([{ type: "saved", turn: initial }, { type: "text", text: saved.reply }, { type: "done", turn: saved }]);
 }, async () => new Response(await page({ chat: saved.chat_id, turns: [saved] })));
 const host = mount(await page(), transport); edit(host.querySelector("textarea"), "How do I keep broth clear?"); submit(host.querySelector("[data-chat-compose]"));
 await until(() => host.querySelector("[data-chat-announcement]").textContent.includes("Reply complete"));
 assert.equal(host.querySelectorAll("[data-turn]").length, 1); assert.match(host.textContent, /Keep the simmer gentle/);
 assert.equal(host.querySelector("textarea").value, ""); assert.equal(sessionStorage.getItem(draftKey()), null);
 const meal = new URL(host.querySelector("[data-open-meal]").href); assert.equal(meal.searchParams.get("chat"), saved.chat_id);
 assert.ok(calls.some(call => call.accept === "text/event-stream")); assert.ok(calls.some(call => call.accept === "application/json"));
 assert.ok(calls.every(call => call.url.startsWith(`${origin}/owner-api/`)));
});

test("meal failures preserve the separate unsent chat, retry the same structured request and render its saved evidence", async () => {
 const sent = []; let saved;
 const transport = runtime(async (_url, options) => {
  if (options.method !== "POST") return Response.json({ chats: [{ id: saved.chat_id, title: "Lunch" }] });
  const input = JSON.parse(options.body); sent.push(input); const initial = turn(input), complete = sent.length > 1;
  saved = { ...initial, status: complete ? "completed" : "failed", reply: complete ? "No published match in this fixture." : "", ...(complete ? { decision: { request: input.meal, retrievedAt: initial.created_at, assessedAt: initial.created_at, tasteHash: "fixture", sources: [], requirements: [], nextOffset: null, coverage: "Synthetic UI comparison", choices: [], comparisons: [] } } : { error_code: "MATIE_MODEL_KEY_REQUIRED", error_message: "Connect your model, then retry." }) };
  return streaming([{ type: "saved", turn: initial }, { type: "done", turn: saved }]);
 }, async () => new Response(await page({ chat: saved.chat_id, turns: [saved] })));
 sessionStorage.setItem(draftKey(), JSON.stringify({ text: "Keep this unsent food question.", requestId: "", chatId: "" }));
 const host = mount(await page({ meal: "1" }), transport);
 edit(host.querySelector('[name="city"]'), "sydney"); edit(host.querySelector('[name="query"]'), "An easy lunch");
 submit(host.querySelector("matie-meal-form form"));
 await until(() => host.querySelector("[data-chat-announcement]").textContent.includes("needs attention"));
 assert.equal(sent.length, 1); assert.equal(sent[0].meal.city, "sydney");
 assert.equal(host.querySelector("#personal-chat-message").value, "Keep this unsent food question.");
 assert.equal(host.querySelector("matie-meal-form"), null);
 host.querySelector("[data-retry-turn]").click();
 await until(() => host.querySelector("[data-chat-announcement]").textContent.includes("Reply complete"));
 assert.equal(sent.length, 2); assert.deepEqual(sent[1].meal, sent[0].meal); assert.equal(sent[1].requestId, sent[0].requestId); assert.equal(sent[1].retry, true);
 assert.match(host.textContent, /Saved comparison/); assert.match(host.textContent, /Synthetic UI comparison/); assert.equal(host.querySelectorAll("[data-turn]").length, 1);
});

test("an unconfigured chat keeps the draft instead of writing a failed question", async () => {
 const calls = [];
 const transport = runtime(async url => { calls.push(String(url)); return Response.json({}); });
 for (const query of [{ missingKey: "1" }, { mismatch: "1" }, { codex: "1", revoked: "1", queue: "1" }]) {
  const host = mount(await page(query), transport);
  const input = host.querySelector("#personal-chat-message");
  edit(input,"What should I have for lunch?");
  assert.equal(host.querySelector("[data-chat-primary]").disabled, true);
  if (!query.codex) assert.match(host.querySelector(".personal-chat-privacy").textContent,/model provider.*files/);
  submit(host.querySelector("[data-chat-compose]"));
  assert.equal(document.activeElement,host.querySelector(".personal-chat-connect a"));
  assert.equal(input.value,"What should I have for lunch?");
 }
 assert.deepEqual(calls, []);
 const offline = mount(await page({codex:"1",queue:"1"}),transport);
 assert.match(offline.textContent,/Queued messages will run/);
 edit(offline.querySelector("#personal-chat-message"),"Send this when my computer reconnects.");
 assert.equal(offline.querySelector("[data-chat-primary]").disabled, false);
});

test("subscription chat derives readiness from its chosen connection without an API-key fallback", async () => {
 for (const online of [false, true]) {
  const host = mount(await page({ codex: "1", online: online ? "1" : "0" }));
  assert.doesNotMatch(host.textContent, /Connect your model to receive replies/);
  assert.match(host.querySelector(".personal-chat-privacy").textContent,/paired computer.*attached files/);
  assert.equal(host.textContent.includes("Your local model connection is offline"), !online);
 }
});

test("custom Astro slots preserve the instance routes and session links", async () => {
 let html = await page({ component: "workspace" }), host = mount(html);
 assert.doesNotMatch(html, /<astro-island|react-dom|react\/jsx-runtime/); assert.match(host.textContent, /My custom scene/);
 assert.equal(host.querySelector(".personal-header,.personal-navigation"), null);
 host = mount(await page({ component: "workspace", view: "taste" })); assert.match(host.textContent, /My custom Taste view/);
 assert.match(host.textContent, /My custom scene/);
 assert.equal(host.querySelector('dialog[aria-label="Taste"]').open, true);
 assert.equal(host.querySelector('[aria-label="Back to Playground"]').getAttribute("href"), "/personal/#matie-game-settings");
});

test("Escape keeps the focused game panel open when leaving is cancelled or fails", async () => {
 let destination = "";
 const host = mount(await page({ component: "workspace", view: "taste" }), {
  ...runtime(), navigate: async href => { destination = href; throw new Error("Navigation was cancelled. Your changes are still here."); },
 });
 const dialog = host.querySelector("dialog");
 const cancel = new Event("cancel", { cancelable: true });
 dialog.dispatchEvent(cancel);
 await until(() => dialog.querySelector('[role="alert"]'));
 assert.equal(cancel.defaultPrevented, true);
 assert.equal(dialog.open, true);
 assert.equal(destination, "/personal/#matie-game-settings");
 assert.match(dialog.textContent, /My custom Taste view/);
 assert.match(dialog.textContent, /Your changes are still here/);
});

test("offline model settings remain editable and never prevent saving Character", async () => {
 const saved = [];
 const transport = runtime(async (_url, options) => { const input = JSON.parse(options.body); saved.push(input); return Response.json({ ...input, version: input.version + 1 }); });
 for (const mode of ["character", "connections"]) {
  const host = mount(await page({ component: "settings", mode, codex: "1" }), transport);
  assert.equal(host.querySelector("[data-save-settings]").disabled, false);
  if (mode === "connections") assert.match(host.querySelector('[name="model.runnerId"]').textContent, /My computer \(offline\)/);
  submit(host.querySelector("[data-settings-form]"));
  await until(() => host.querySelector("[data-settings-status]").textContent === "Saved");
 }
 assert.equal(saved.length, 2); assert.ok(saved.every(input => input.model.mode === "codex"));
});

test("retained Taste locks Character while model repair stays confined to model settings", async () => {
 const calls = [], transport = runtime(async (url, options) => {
  const input = JSON.parse(options.body); calls.push({ url: String(url), input });
  const settings = JSON.parse(document.querySelector("[data-settings]").textContent).settings;
  return Response.json({ ...settings, version: input.version + 1, model: input.model });
 });
 let host = mount(await page({ component: "settings", mode: "character", readonly: "1" }), transport);
 assert.equal(host.querySelector("[data-save-settings]").disabled, true); submit(host.querySelector("form")); assert.equal(calls.length, 0);
 host = mount(await page({ component: "settings", readonly: "1" }), transport);
 edit(host.querySelector("[data-api-model]"), "game-model"); submit(host.querySelector("[data-settings-form]"));
 await until(() => host.querySelector("[data-settings-status]").textContent === "Saved");
 assert.equal(calls.length, 1); assert.ok(calls[0].url.endsWith("settings/model")); assert.deepEqual(Object.keys(calls[0].input).sort(), ["model", "version"]);
});

test("routine Taste work, unavailable jobs and read-only copies stay out of the owner UI", async () => {
 for (const options of [
  { maintenance: "current" }, { maintenance: "pending" }, { maintenance: "running" },
  { maintenance: "needs-attention", readonly: "1" }, { maintenance: "needs-attention", code: "TASTE_CONSOLIDATION_INVALID" },
  { maintenance: "needs-attention", code: "MATIE_MODEL_LIMIT" }, { maintenance: "needs-attention", code: "MATIE_MODEL_UNAVAILABLE" },
  { maintenance: "needs-attention", code: "UNKNOWN_PROVIDER_ERROR" },
 ]) {
  const host = mount(await page({ component: "maintenance", ...options }));
  assert.equal(host.querySelector("aside, [role=status], [role=alert], button, a, details, [data-refresh-region]"), null);
  assert.doesNotMatch(host.textContent, /Private diagnostic|Retry|Notes & updates|processed|paused|up to date/i);
 }
});

test("only an owner action shows a specific Taste link, never a model run control", async () => {
 for (const [code, link, message] of [
  ["MATIE_MODEL_KEY_REQUIRED", "connections", /Connect a working model/],
  ["MATIE_MODEL_AUTH_FAILED", "connections", /Connect a working model/],
  ["MATIE_RUNNER_OFFLINE", "connections", /Start your local Matie/],
  ["MATIE_PUBLIC_CONTEXT_TOO_LARGE", "taste", /Shorten your Public Taste/],
 ]) {
  const host = mount(await page({ component: "maintenance", maintenance: "needs-attention", code }));
  const action = host.querySelector("aside.taste-action");
  assert.match(action.textContent, message);
  assert.equal(action.querySelectorAll("a").length, 1);
  const target = new URL(action.querySelector("a").href);
  assert.equal(target.searchParams.get("view"), link);
  if (link === "taste") assert.equal(target.searchParams.get("cabinet"), "public");
  assert.equal(action.querySelector("button, [data-region-action], [data-refresh-region]"), null);
  assert.doesNotMatch(action.textContent, /Private diagnostic|retry|processed/i);
 }
});

test("an idle Taste view refreshes once and a late status read cannot replace an edit", async t => {
 const callbacks = [], realTimer = globalThis.setTimeout;
 t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => {
  if (ms === 2500 || ms === 5000) { callbacks.push(fn); return 0; }
  return realTimer(fn, ms, ...args);
 });
 let reads = 0, checks = 0;
 for (const editing of [false, true]) {
  const host = document.createElement("div"), lifetime = new AbortController();
  host.innerHTML = '<section data-pending="true" data-matie-region="overview"><input value="Original"></section>';
  document.body.replaceChildren(host);
  const region = host.firstElementChild;
  const client = { request: async (path, body) => {
   assert.equal(path, "maintenance/status"); assert.equal(body, undefined);
   checks++; return { state: checks % 2 === 1 ? "running" : "current" };
  } };
  connectBrowserRuntime(host, { client, readPage: async () => {
   reads++;
   if (editing) edit(region.querySelector("input"), "Keep my unsaved text");
   return new Response('<section data-matie-region="overview">New results</section>');
  } });
  watchTasteUpdates(region, lifetime.signal, () => true);
  await callbacks.shift()();
  assert.equal(host.firstElementChild, region);
  await callbacks.shift()();
  if (editing) assert.equal(host.querySelector("input").value, "Keep my unsaved text");
  else assert.equal(host.textContent, "New results");
  assert.equal(callbacks.length, 0);
  lifetime.abort();
 }
 assert.equal(checks, 4); assert.equal(reads, 2);
});

test("an unsent personal message is protected when tab storage is unavailable, and detaching removes its guard", async t => {
 t.mock.method(sessionStorage, "setItem", () => { throw new Error("Storage unavailable"); });
 const host = mount(await page()); edit(host.querySelector("textarea"), "Keep this unfinished food question.");
 const leaving = new window.Event("beforeunload", { cancelable: true }); window.dispatchEvent(leaving);
 assert.equal(leaving.defaultPrevented, true); assert.equal(host.querySelector("textarea").value, "Keep this unfinished food question.");
 document.body.replaceChildren();
 const after = new window.Event("beforeunload", { cancelable: true }); window.dispatchEvent(after); assert.equal(after.defaultPrevented, false);
});

test("a confirmed settings save releases the unsaved-work guard even when tab storage is blocked", async t => {
 t.mock.method(sessionStorage, "setItem", () => { throw new Error("Storage unavailable"); });
 const transport = runtime(async (_url, options) => { const input = JSON.parse(options.body); return Response.json({ ...input, version: input.version + 1 }); });
 const host = mount(await page({ component: "settings", mode: "character" }), transport);
 let character; host.addEventListener("matie:character-saved", event => { character = event.detail; });
 edit(host.querySelector('[name="character.name"]'), "My native Matie");
 const before = new window.Event("beforeunload", { cancelable: true }); window.dispatchEvent(before); assert.equal(before.defaultPrevented, true);
 submit(host.querySelector("form")); await until(() => host.querySelector("[data-settings-status]").textContent === "Saved");
 assert.equal(character.name, "My native Matie"); assert.equal(host.querySelector(".personal-avatar-preview").getAttribute("aria-label"), "My native Matie, Taste Agent");
 const after = new window.Event("beforeunload", { cancelable: true }); window.dispatchEvent(after); assert.equal(after.defaultPrevented, false);
});


test("history export and move choices are explicit and unchecked in native data controls", async () => {
 const host = mount(await page({ component: "data" }));
 assert.equal(host.querySelector('[data-include-history]').checked, false);
 assert.equal(host.querySelector('[name="includeHistory"]').checked, false);
 assert.equal(host.querySelectorAll('[data-download-backup]').length, 1);
 assert.match(host.textContent, /Include private conversations/);
});

test("an imported failed reply is readable with provenance and has no retry action", async () => {
 const saved = turn({ chatId: "imported-chat", requestId: "imported-turn", text: "A saved question" }, { status: "failed", reply: "Saved partial text", importedFrom: "https://previous.example", error_message: "The reply did not finish." });
 const host = mount(await page({ chat: saved.chat_id, turns: [saved] }));
 assert.match(host.textContent, /Imported conversation.*previous.example/);
 assert.match(host.textContent, /Saved partial text/);
 assert.equal(host.querySelector('[data-retry-turn]'), null);
 assert.equal(host.querySelector('[name="text"]').disabled, false);
});


test("read-only restored chat does not invite writing or reconnecting a model", async () => {
 const host = mount(await page({ readonly: "1", codex: "1" }));
 assert.equal(host.querySelector('[name="text"]').disabled, true);
 assert.doesNotMatch(host.textContent, /You can write a message now|Choose a connected computer|Start it on your computer/);
});


test("shared avatar selection preserves unsaved identity edits and the independent model connection", async () => {
 const writes = []; let current;
 const transport = runtime(async (url, options) => {
  const path = new URL(url).pathname.split("/").at(-1);
  if (path === "avatars") return Response.json([]);
  if (path === "avatar") {
   if (options.method === "POST") { const input = JSON.parse(options.body); writes.push({ path, input }); current = { ...current, version: current.version + 1 }; }
   return Response.json({ version: current.version, character: current.character.avatar, personal: current, creation: null });
  }
  if (path === "settings") { const input = JSON.parse(options.body); writes.push({ path, input }); current = { ...input, version: input.version + 1 }; return Response.json(current); }
  throw new Error(`Unexpected avatar operation ${path}`);
 });
 const host = mount(await page({ component: "settings", mode: "character", avatars: "1" }), transport);
 current = JSON.parse(host.querySelector("[data-settings]").textContent).settings;
 const model = structuredClone(current.model);
 edit(host.querySelector('[name="character.name"]'), "My own Matie");
 host.querySelector('[data-choice="default"]').click();
 assert.equal(host.querySelector('[data-preview]').hidden, false, host.querySelector("matie-avatar-picker").constructor.name);
 assert.equal(host.querySelector('[data-use-avatar]').disabled, false);
 host.querySelector('[data-use-avatar]').click();
 await until(() => host.querySelector('[data-avatar-notice]').textContent.includes("Avatar saved") || host.querySelector('[data-avatar-error]').textContent);
 assert.match(host.querySelector('[data-avatar-notice]').textContent, /Avatar saved/, host.querySelector('[data-avatar-error]').textContent);
 assert.equal(host.querySelector('[name="character.name"]').value, "My own Matie");
 submit(host.querySelector('[data-settings-form]'));
 await until(() => host.querySelector('[data-settings-status]').textContent === "Saved");
 assert.equal(writes[1].input.version, 2); assert.equal(writes[1].input.character.name, "My own Matie"); assert.deepEqual(writes[1].input.model, model);
 assert.equal(host.querySelector('[name="character.avatar.src"]'), null, "the personal Site uses the maintained picker rather than an address-only editor");
});

test("refresh finds an avatar uploaded by another client without selecting it", async () => {
 let current, reads = 0;
 const transport = runtime(async (url, options) => {
  assert.notEqual(options.method, "POST");
  const path = new URL(url).pathname.split("/").at(-1);
  if (path === "avatar") return Response.json({ version: current.version, character: current.character.avatar, personal: current, creation: null });
  if (path === "avatars") { reads++; return Response.json([{ id: "another-client", name: "New local upload", image: { src: "/api/personal/avatar-file/another-client", uploadId: "another-client" } }]); }
  throw new Error(`Unexpected avatar operation ${path}`);
 });
 const host = mount(await page({ component: "settings", mode: "character", avatars: "1" }), transport);
 current = JSON.parse(host.querySelector("[data-settings]").textContent).settings;
 host.querySelector('[data-refresh-avatar]').click();
 await until(() => host.querySelector('[data-choice="another-client"]'));
 assert.equal(reads, 1);
 assert.equal(host.querySelector('[data-preview]').hidden, true);
 assert.equal(host.querySelector('[data-choice="default"]').getAttribute("aria-pressed"), "true");
});

test("an avatar conflict keeps owner edits and refreshes the version used for creation", async () => {
 let current, generatedVersion;
 const illustration = { src: "/api/personal/avatar-file/saved-illustration" };
 const view = () => ({ version: current.version, character: current.character.avatar, personal: current, illustration, creation: null });
 const transport = runtime(async (url, options) => {
  const path = new URL(url).pathname;
  if (path.endsWith("/avatars")) return Response.json([]);
  if (path.endsWith("/avatar")) {
   if (options.method === "POST") { current = { ...current, version: 7 }; return Response.json({ error: "MATIE_SETTINGS_CHANGED", message: "Changed elsewhere" }, { status: 409 }); }
   return Response.json(view());
  }
  if (path.endsWith("/avatar/create")) { generatedVersion = JSON.parse(options.body).version; return Response.json(view()); }
  throw new Error(`Unexpected avatar operation ${path}`);
 });
 const host = mount(await page({ component: "settings", mode: "character", avatars: "1" }), transport);
 current = JSON.parse(host.querySelector("[data-settings]").textContent).settings;
 edit(host.querySelector('[name="character.name"]'), "Keep my draft");
 host.querySelector('[data-choice="default"]').click();
 host.querySelector('[data-use-avatar]').click();
 await until(() => host.querySelector('[data-settings-status]').textContent.includes("changed"));
 assert.equal(host.querySelector('[name="character.name"]').value, "Keep my draft");
 assert.equal(host.querySelector('[data-preview]').hidden, false);
 host.querySelector('[data-avatar-mode="create"]').click();
 host.querySelector('[data-generate-illustration]').click();
 await until(() => generatedVersion !== undefined);
 assert.equal(generatedVersion, 7);
});


test("native imported originals keep unpaired roles, archived context and local attachment links", async () => {
 const host = mount(await page({ transcript: "original-chat" }));
 const originals = host.querySelector('[aria-label="Original imported conversations"]');
 assert.match(originals.textContent, /Archived at the source/);
 assert.equal(originals.querySelectorAll(".personal-original-message").length, 2);
 assert.equal(originals.querySelector(".personal-original-message strong").textContent, "Matie");
 assert.match(originals.textContent, /My recipe <script>untrusted<\/script>/);
 assert.equal(Boolean(originals.querySelector('script:not([type="application/json"])')), false);
 assert.equal(originals.querySelector("a[download]").getAttribute("href"), "/owner-api/chat/original-file/original-file");
 assert.equal(host.querySelector("[data-chat-compose]").hidden, true);
 assert.equal(host.querySelector("[data-retry-turn]"), null);
 assert.equal(Array.from(host.querySelectorAll('input[type="search"]')).filter(input => !input.closest(".chat-dining")).length, 1, "one search covers both current and imported messages");
});

test("native transfer panels expose interrupted-move recovery and original receipt activation", async () => {
 const record = { id: "01234567-0123-4567-8901-012345678901", digest: "a".repeat(64), origin: "https://old.example", destination: "https://new.example", retention: "retain" };
 let host = mount(await page({ component: "data", transfers: [{ ...record, direction: "outbound", state: "prepared" }] }));
 assert.ok(host.querySelector("[data-resume-transfer]")); assert.ok(host.querySelector("[data-cancel-transfer]")); assert.ok(host.querySelector("[data-release-source]"));
 host = mount(await page({ component: "data", transfers: [{ ...record, direction: "inbound", state: "restored" }] }));
 assert.ok(host.querySelector("[data-download-receipt]")); assert.ok(host.querySelector("[data-activate-release]"));
 assert.equal(host.querySelector("[data-recover-backup]"), null, "prepared handoffs must never expose disaster-recovery activation");
});


test("Pet controls use fresh saved identity and the supplied private image transport, with no settings write", async () => {
 const { readFile } = await import("node:fs/promises");
 const atlas = await readFile("packages/matie-client/assets/images/matie/avatar/bird/shadebird/spritesheet.webp");
 const identity = { id: "matie-" + "a".repeat(24), name: "Fresh saved Matie", description: "Culinary companion", origin: "https://personal.example", mcpUrl: "https://personal.example/mcp", avatar: { src: "/owner-only/avatar.webp", width: 1536, height: 1872, spriteVersionNumber: 1 } };
 const calls = [], transport = runtime(async (url, options) => { calls.push([new URL(url).pathname, options?.method]); return Response.json(identity); });
 let imageReads = 0, downloaded;
 transport.image = async src => { imageReads++; assert.equal(src, identity.avatar.src); return new Blob([atlas], { type: "image/webp" }); };
 const create = URL.createObjectURL, revoke = URL.revokeObjectURL, click = window.HTMLAnchorElement.prototype.click;
 URL.createObjectURL = blob => { downloaded = blob; return "blob:local-pet-test"; }; URL.revokeObjectURL = () => {};
 window.HTMLAnchorElement.prototype.click = function () { assert.equal(this.download, "matie-codex-pet.json"); };
 try {
  const host = mount(await page({ component: "settings", mode: "character", avatars: "1" }), transport);
  host.querySelector("[data-download-pet]").click();
  await until(() => host.querySelector("[data-pet-status]").textContent.includes("downloaded"));
  const bundle = JSON.parse(await downloaded.text());
  assert.equal(bundle.pet.displayName, identity.name); assert.equal(imageReads, 1);
  assert.deepEqual(calls, [["/owner-api/pet", "GET"]]);
  assert.equal(bundle.source.mcpUrl, identity.mcpUrl); assert.equal(bundle.file.size, atlas.length);
  assert.deepEqual(Object.keys(bundle).sort(), ["file", "format", "pet", "source"]);
 } finally { URL.createObjectURL = create; URL.revokeObjectURL = revoke; window.HTMLAnchorElement.prototype.click = click; }
});

test("a static Pet avatar explains genuine animation setup without downloading or exposing it", async () => {
 const identity = { id: "matie-" + "a".repeat(24), name: "Portrait Matie", description: "", origin: "https://personal.example", mcpUrl: "https://personal.example/mcp", avatar: { src: "/private/portrait.png", width: 512, height: 512 } };
 const transport = runtime(async () => Response.json(identity));
 transport.image = async () => { throw new Error("A portrait must not be fetched for an animated Pet export"); };
 const host = mount(await page({ component: "settings", mode: "character", avatars: "1" }), transport);
 host.querySelector("[data-download-pet]").click();
 await until(() => !host.querySelector("[data-pet-error]").hidden);
 assert.match(host.querySelector("[data-pet-error]").textContent, /still illustration/);
 assert.equal(host.querySelector("[data-download-pet]").disabled, false);
});

test("the dialog scrolls only the transcript and loads conversation context separately", async () => {
 const url = new URL("/personal/?component=workspace&view=chat&chat=example", origin);
 const region = async name => {
  const res = await nativeFetch(url, { headers: { "X-Matie-Region": name } });
  assert.equal(res.status, 200);
  return new DOMParser().parseFromString(await res.text(), "text/html");
 };
 const doc = await region("personal-chat");
 const header = doc.querySelector(".personal-chat-heading"), dock = doc.querySelector(".personal-chat-dock");
 const scroll = doc.querySelector("[data-chat-scroll]");
 assert.equal(header.parentElement, scroll.parentElement);
 assert.equal(dock.parentElement, scroll.parentElement);
 assert.ok(scroll.querySelector('[data-matie-region="personal-chat-messages"]'));
 assert.ok(scroll.querySelector('[data-matie-region="personal-chat-context"][hidden]'));
 assert.equal(doc.querySelector(".matie-conversation-context-summary"), null);
 const context = await region("personal-chat-context");
 assert.equal(context.querySelector("matie-personal-chat"), null);
 const summary = context.querySelector('[data-context-chat="example"]');
 assert.equal(summary.dataset.contextScope, owner);
 assert.match(summary.textContent, /asked about broth/);
});

test("a fast switch discards a late selection and reuses only the intended preloaded conversation", async () => {
 const a = await page({chat:"original"}), b = await page({chat:"second"}), c = await page({chat:"third"});
 const responses = new Map([["second", Promise.withResolvers()], ["third", Promise.withResolvers()]]);
 const reads = [];
 const host = mount(a, runtime(async () => Response.json({chats:[]}), async href => {
  const id = new URL(href).searchParams.get("chat");
  reads.push(id); return responses.get(id).promise;
 }));
 const chat = host.querySelector("matie-personal-chat");
 const menu = chat.querySelector("[data-personal-chat-menu]");
 const link = id => {
  const row = document.createElement("a");
  row.href = "/personal/?view=chat&chat=" + id;
  row.dataset.chatLink = id;
  menu.append(row); return row;
 };
 const second = link("second"), third = link("third");
 edit(chat.querySelector("textarea"), "Draft for original only");
 menu.open = true;
 second.dispatchEvent(new Event("pointerover", {bubbles:true}));
 second.click();
 third.click();
 await until(() => reads.includes("third"));
 responses.get("third").resolve(new Response(c));
 await until(() => host.querySelector("matie-personal-chat").dataset.chatId === "third");
 responses.get("second").resolve(new Response(b));
 await new Promise(resolve => setTimeout(resolve, 0));
 assert.deepEqual(reads, ["second", "third"]);
 assert.equal(new URL(location.href).searchParams.get("chat"), "third");
 assert.equal(host.querySelector("textarea").value, "");
 assert.equal(host.querySelector("matie-personal-chat").dataset.chatId, "third");
});

test("opening a personal conversation replaces its panel and restores the draft for its URL", async () => {
 const chat = "saved-chat";
 const url = new URL("/personal/?view=chat&chat=saved-chat", origin);
 history.replaceState(null, "", url);
 const full = await page({ view: "chat", chat });
 const blank = await page({ view: "chat" });
 const reads = [];
 const host = mount(full, runtime(async () => Response.json({ chats: [] }), async href => {
  reads.push(href); return new Response(new URL(href).searchParams.get("chat") ? full : blank);
 }));
 const input = () => host.querySelector("[data-chat-compose] textarea");
 edit(input(), "My saved draft");
 const before = host.querySelector("matie-personal-chat");
 host.querySelector("[data-personal-new-chat]").click();
 await until(() => host.querySelector("matie-personal-chat") !== before);
 assert.equal(location.search, "?view=chat");
 assert.equal(input().value, "");
 history.replaceState(null, "", url);
 window.dispatchEvent(new Event("popstate"));
 await until(() => host.querySelector("matie-personal-chat").dataset.chatId === chat);
 assert.equal(input().value, "My saved draft");
 assert.equal(reads.length, 2);
 history.replaceState(null, "", origin + "/personal/?view=chat");
});

test("model discovery, save and diagnostics are separate, explicit owner actions", async () => {
 const actions = [];
 const host = mount(await page({ component:"settings" }),runtime(async (url,options)=>{
  const path = new URL(url).pathname.split("/").pop();
  const body = JSON.parse(options.body);
  actions.push({path,body});
  if (path==="models") return Response.json({models:["quick","menu-reader","long-form"]});
  if (path==="model") return Response.json({version:body.version+1,model:body.model});
  if (path==="test") return Response.json({model:"menu-reader",latencyMs:123});
  throw Error("Unexpected route");
 }));
 const testButton = host.querySelector("[data-test-model]");
 assert.equal(actions.length,0);
 host.querySelector("[data-load-models]").click();
 await until(()=>host.querySelectorAll(".model-picker li").length===3);
 edit(host.querySelector(".model-picker input"),"menu");
 assert.equal(host.querySelectorAll(".model-picker li").length,1);
 host.querySelector(".model-picker button").click();
 assert.equal(host.querySelector("[data-api-model]").value,"menu-reader");
 assert.equal(testButton.disabled,true);
 submit(host.querySelector("[data-settings-form]"));
 await until(()=>!testButton.disabled);
 assert.deepEqual(actions.map(item=>item.path),["models","model"]);
 testButton.click();
 await until(()=>host.querySelector("[data-settings-status]").textContent.includes("replied in"));
 assert.deepEqual(actions[2],{path:"test",body:{version:2}});
 edit(host.querySelector('[name="model.baseUrl"]'),"https://new-host.example/v1");
 assert.equal(testButton.disabled,true);
 assert.match(host.querySelector("[data-connection-state]").textContent,/Check this address/);
});

test("switching avatar and profile keeps pending edits local to the owner", async () => {
 const host = mount(await page({component:"settings",mode:"character",avatars:"1"}),runtime(async()=>{throw Error("Unexpected write")}));
 const name = host.querySelector('[name="character.name"]');
 edit(name,"Juniper");
 host.querySelector(".settings-look").click();
 assert.equal(host.querySelector("[data-task-content=avatar]").hidden,false);
 assert.equal(host.querySelector("[data-settings-form]").hidden,true);
 host.querySelector("[data-choice]").click();
 assert.equal(host.querySelector("[data-preview]").hidden,false);
 host.querySelector("[data-cancel-avatar]").click();
 host.querySelector(".settings-tabs [data-task=identity]").click();
 assert.equal(name.value,"Juniper");
 assert.equal(host.querySelector("[data-settings-form]").hidden,false);
});

test("a revoked computer calls for pairing instead of waiting for an old connection", async () => {
 const host = mount(await page({codex:"1",online:"1",revoked:"1"}),runtime(async()=>{throw Error("Unexpected request")}));
 assert.match(host.querySelector(".personal-chat-connect").textContent,/no longer paired/);
});

test("the server can reject receiving a move even with no Taste memories", async () => {
 const host = mount(await page({component:"data",occupied:"1"}));
 assert.equal(host.querySelector("[data-restore-backup]"),null);
 assert.match(host.querySelector("[data-task-content=restore]").textContent,/empty Playground/);
});

test("moving by file keeps the Codex address separate and validates the receiver before any write", async () => {
 const calls = [];
 const host = mount(await page({component:"data"}), runtime(async url => { calls.push(String(url));throw Error("Not expected"); }));
 host.querySelector("[data-task=move]").click();
 const address = host.querySelector("[name=destination]"), file = host.querySelector("[data-destination-file]");
 const prepare = host.querySelector("[data-prepare-transfer]"), copy = host.querySelector("[data-copy-move]");
 edit(address, "https://codex.example");
 host.querySelector('[value="files"]').click();
 assert.ok(address.disabled && copy.hidden && prepare.disabled && !file.disabled);
 const choose = origin => {
  const text = JSON.stringify({format:"matie-destination", origin, archiveVersions:[6]});
  Object.defineProperty(file, "files", { configurable:true, value:[new window.File([text], "destination.json")] });
  file.dispatchEvent(new Event("change", { bubbles:true }));
 };
 choose(location.origin);
 await until(()=>!host.querySelector("[data-data-error]").hidden);
 assert.equal(prepare.disabled,true);
 choose("https://receiver.example");
 await until(()=>!prepare.disabled);
 assert.match(host.querySelector("[data-file-target]").textContent,/receiver.example/);
 assert.equal(address.value,"https://codex.example");
 host.querySelector('[value="codex"]').click();
 assert.ok(file.disabled && prepare.disabled && !address.disabled && !copy.hidden);
 assert.deepEqual(calls,[]);
});

test("a paused transfer exposes only the next action and backup for that copy", async () => {
 for (const [state,direction,tab,action] of [
  ["restored","inbound","restore","data-download-receipt"],
  ["prepared","outbound","move","data-release-source"],
  ["released","outbound","move","data-download-release"],
 ]) {
  const transfers = [{state,direction,id:"transfer-1",destination:"https://target.example",origin:"https://source.example"}];
  const host = mount(await page({component:"data",readonly:"1",transfers}));
  assert.deepEqual(Array.from(host.querySelectorAll("[data-task]"),b=>b.dataset.task),["export",tab]);
  assert.equal(host.querySelector('[aria-pressed="true"]').dataset.task,tab);
  assert.ok(host.querySelector("["+action+"]"));
  assert.equal(host.querySelector("[data-move-form]"),null);
  assert.ok(host.querySelector("[data-download-backup]"));
 }
});

test("transfer status can be retried in the open panel without blocking a backup", async () => {
 const ready = await page({component:"data"});
 let requests = 0;
 const host = mount(await page({component:"data",unavailable:"1"}),runtime(async()=>{throw Error("Unexpected write");},async()=>{
  requests++;return new Response(ready,{headers:{"Content-Type":"text/html"}});
 }));
 assert.ok(host.querySelector("[data-download-backup]"));
 assert.equal(host.querySelector("[data-task=move]"),null);
 host.querySelector("[data-retry-transfer]").click();
 await until(()=>host.querySelector("[data-task=move]"));
 assert.equal(host.querySelector("[data-transfer-unavailable]"),null);
 assert.equal(requests,1);
});
