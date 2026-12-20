import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { dev } from "astro";
import { Window } from "happy-dom";

const server = await dev({ root: resolve("test/fixtures/matie-astro"), server: { host: "127.0.0.1", port: 0 }, logLevel: "silent" });
const response = await fetch(`http://127.0.0.1:${server.address.port}/reply/`); assert.equal(response.status, 200);
const html = await response.text(); await server.stop();
const window = new Window({ url: "https://matestable.com/", settings: { disableJavaScriptFileLoading: true, disableJavaScriptEvaluation: true } });
for (const name of ["document", "location", "HTMLElement", "CustomEvent", "customElements", "DOMParser"]) Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
Object.defineProperty(document, "hidden", { configurable: true, value: false });
let reduced = false, nextFrame = 1;
const frames = new Map();
Object.assign(globalThis, { window, requestAnimationFrame: callback => { const id = nextFrame++; frames.set(id, callback); return id; }, cancelAnimationFrame: id => frames.delete(id) });
window.matchMedia = query => ({ matches: query.includes("reduced-motion") && reduced, addEventListener() {}, removeEventListener() {} });
await import("../packages/matie-client/dist/chat/reply-controller.js");
function mount() {
 const page = new DOMParser().parseFromString(html, "text/html"), element = document.importNode(page.querySelector("matie-reply"), true);
 document.body.replaceChildren(element); return element;
}
function advance(count = 40) { for (let index = 0; index < count; index++) { const pending = [...frames]; frames.clear(); for (const [, callback] of pending) callback(index * 16); } }
test.afterEach(() => { document.body.replaceChildren(); frames.clear(); reduced = false; });
test.after(async () => window.happyDOM.close());

test("native streaming holds partial words, preserves formatted DOM and announces completion once", () => {
 const reply = mount(), announcements = []; reply.addEventListener("matie:reply-finished", event => announcements.push(event.detail));
 reply.update("Hel", true); advance(); assert.equal(reply.querySelector("[data-reply-content]").textContent, "");
 reply.update("Hello **meal** ", true); advance(); const strong = reply.querySelector("strong"); assert.equal(strong.textContent, "meal");
 assert.equal(announcements.length, 0); reply.update("Hello **meal** together.", false); advance(100);
 assert.equal(reply.querySelector("strong"), strong); assert.equal(announcements.length, 1);
 reply.update("Hello **meal** together.", false); advance(); assert.equal(announcements.length, 1);
 assert.equal(reply.querySelector("[data-reply-content]").getAttribute("aria-live"), "off");
});

test("reduced motion displays incoming text immediately without queuing an animation", () => {
 reduced = true; const reply = mount(), announcements = []; reply.addEventListener("matie:reply-finished", event => announcements.push(event.detail));
 reply.update("**Direct text** ", true); assert.equal(reply.querySelector("strong").textContent, "Direct text"); assert.equal(frames.size, 0);
 assert.equal(announcements.length, 0); reply.update("**Direct text** finished", false); assert.equal(announcements.length, 1);
});

test("native reply formatting never executes generated HTML, image URLs or script links", () => {
 reduced = true; const reply = mount(); reply.update('<script>alert(1)</script> [unsafe](javascript:alert) ![tracking](https://tracker.invalid/pixel) [evidence](https://example.com/source)', false);
 assert.equal(reply.querySelector("script:not([type='application/json'])"), null);
 assert.equal(reply.querySelector("[src]"), null); assert.equal(reply.querySelector('[href^="javascript:"]'), null);
 assert.equal(reply.querySelector('a[href="https://example.com/source"]').getAttribute("rel"), "noopener noreferrer");
});

test("refreshing the personal conversation switcher preserves the active link and its focus", async () => {
 const { connectBrowserRuntime } = await import("@matestable/matie-client-sdk/browser/environment");
 await import("../packages/matie-client/dist/personal/chat-controller.js");
 const template = document.createElement("template");
 template.innerHTML = `<matie-personal-chat data-matie-environment data-chat-id="saved">
  <script type="application/json" data-matie-config>{"apiBase":"/api/personal","writable":true,"draftScope":""}</script>
  <details data-personal-chat-menu open><summary data-personal-chat-title>Saved conversation</summary>
   <ul data-personal-chat-list><li><a href="/?view=chat&amp;chat=saved" data-chat-link="saved"><span>Saved conversation</span><small></small></a></li>
    <li><a href="/?view=chat&amp;chat=retired" data-chat-link="retired"><span>Retired</span><small></small></a></li></ul>
   <p data-personal-chat-list-empty hidden></p><button data-more-chats></button>
  </details>
  <form data-chat-compose><textarea></textarea><button data-chat-primary>Send</button><button data-queue-draft hidden>Queue message</button></form>
  <p data-chat-draft-status hidden></p>
  <p data-chat-error hidden><span data-chat-error-text></span><button data-reload-chat></button></p>
 </matie-personal-chat>`;
 const chat = template.content.firstElementChild;
 const active = chat.querySelector('[data-chat-link="saved"]');
 const response = Promise.withResolvers();
 const disconnect = connectBrowserRuntime(chat, { client: { request: () => response.promise } });
 try {
  document.body.replaceChildren(chat);
  const refreshing = chat.moreChats(true);
  active.focus();
  response.resolve({ chats: [{ id: "saved", title: "Saved conversation", status: "New reply" }, { id: "new", title: "New conversation" }] });
  await refreshing;
  assert.equal(chat.querySelector('[data-chat-link="saved"]'), active);
  assert.equal(document.activeElement, active);
  assert.equal(active.querySelector("small").textContent, "New reply");
  assert.deepEqual([...chat.querySelectorAll("[data-chat-link]")].map(link => link.dataset.chatLink), ["saved", "new"]);
 } finally { disconnect(); }
});
