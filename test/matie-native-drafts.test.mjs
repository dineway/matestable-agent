import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import { recoverDraft, sameDraftShape, protectTabDraft } from "@matestable/matie-client-sdk/browser/drafts";
const window = new Window({ url: "https://matie.example/" });
for (const name of ["document", "sessionStorage", "location", "Element", "AbortController"]) Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
Object.assign(globalThis, { window });
const empty = { text: "", requestId: "" };
const read = (owner, field = "message") => recoverDraft(owner, field, empty, value => sameDraftShape(value, empty));
test.afterEach(() => { sessionStorage.clear(); document.body.replaceChildren(); });
test.after(async () => window.happyDOM.close());

test("native drafts survive a return with their retry identity and stay isolated by owner and field", () => {
 read("owner-a").save({ text: "Private unfinished note", requestId: "original-request" });
 assert.deepEqual(read("owner-b").value, empty); assert.deepEqual(read("owner-a", "other").value, empty);
 assert.deepEqual(read("owner-a").value, { text: "Private unfinished note", requestId: "original-request" });
 read("owner-a").clear(); assert.deepEqual(read("owner-a").value, empty);
});

test("drafts require explicit ownership and discard invalid stored values without preventing editing", () => {
 assert.equal(read("").save({ text: "No owner", requestId: "" }), false); assert.equal(sessionStorage.length, 0);
 sessionStorage.setItem("matie-unsaved:v1:owner-a:message", JSON.stringify({ text: 12 })); assert.deepEqual(read("owner-a").value, empty);
 const draft = read("owner-a"); assert.equal(draft.save({ text: "Valid new note", requestId: "" }), true);
});

test("closing unsaved work is guarded, while saved same-tab navigation and committed work can leave", () => {
 const draft = read("owner-a"), lifecycle = new AbortController(); let dirty = true;
 draft.save({ text: "Private unfinished note", requestId: "original-request" }); protectTabDraft(draft, () => dirty, lifecycle.signal);
 const beforeClose = () => { const event = new window.Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
 assert.equal(beforeClose(), true);
 const link = document.createElement("a"); link.href = "/taste"; document.body.append(link); link.click(); assert.equal(beforeClose(), false);
 dirty = false; draft.clear(); assert.equal(beforeClose(), false); lifecycle.abort();
});

test("explicit site origins can be visited with a saved draft without allowing unrelated origins", () => {
 for (const [href, options, warning] of [
  ["https://matestable.com/profile/mate/theo/", {}, true],
  ["https://matestable.com/profile/mate/theo/", { navigationOrigins: ["https://matestable.com"] }, false],
  ["https://matestable.com.example/profile/", { navigationOrigins: ["https://matestable.com"] }, true],
  ["http://matestable.com/profile/", { navigationOrigins: ["https://matestable.com"] }, true],
 ]) {
  const draft = read("owner-a"), lifecycle = new AbortController();
  draft.save({ text: "My unfinished comment", requestId: "saved-request" });
  protectTabDraft(draft, () => true, lifecycle.signal, options);
  const link = document.createElement("a"); link.href = href; document.body.append(link); link.click();
  const event = new window.Event("beforeunload", { cancelable: true }); window.dispatchEvent(event);
  assert.equal(event.defaultPrevented, warning, href);
  assert.deepEqual(read("owner-a").value, { text: "My unfinished comment", requestId: "saved-request" });
  lifecycle.abort(); link.remove();
 }
});

test("cross-origin navigation still warns when the draft cannot be saved", () => {
 const lifecycle = new AbortController();
 const draft = { value: empty, restored: false, save: () => false, clear() {} };
 protectTabDraft(draft, () => true, lifecycle.signal, { navigationOrigins: ["https://matestable.com"] });
 const link = document.createElement("a"); link.href = "https://matestable.com/profile/"; document.body.append(link); link.click();
 const event = new window.Event("beforeunload", { cancelable: true }); window.dispatchEvent(event);
 assert.equal(event.defaultPrevented, true); lifecycle.abort();
});
