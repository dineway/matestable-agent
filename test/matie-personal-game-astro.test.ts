import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { dev } from "astro";
import { Window } from "happy-dom";
import { createMatieClient } from "@matestable/matie-client-sdk";
import { connectBrowserRuntime } from "@matestable/matie-client-sdk/browser/environment";
import { emptyTakeaway } from "@matestable/matie-server-sdk/travel/takeaway-game";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { MatestableContentClient } from "@matestable/matie-server-sdk/content";
import { ApiError } from "@matestable/matie-contracts/errors";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { planner, start, fixture as gameFixture, bag } from "./helpers/personal-game.ts";

const server = await dev({ root: resolve("test/fixtures/matie-astro"), server: { host: "127.0.0.1", port: 0 }, logLevel: "silent" });
const origin = `http://127.0.0.1:${server.address.port}`;
const window = new Window({ url: `${origin}/game/`, settings: { disableJavaScriptFileLoading: true, disableJavaScriptEvaluation: true } });
// Astro's server requests need the native AbortSignal produced by Node's AbortController.
for (const name of ["document", "sessionStorage", "location", "history", "HTMLElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLSelectElement", "HTMLAnchorElement", "HTMLButtonElement", "HTMLFormElement", "HTMLDialogElement", "FormData", "Option", "Element", "Event", "CustomEvent", "MouseEvent", "customElements", "DOMParser", "CSS"]) {
 Object.defineProperty(globalThis, name, { configurable: true, value: (window as any)[name] });
}
Object.assign(globalThis, { window, requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window) });
await import("../packages/matie-client/dist/personal/world-controller.js");
await import("../packages/matie-client/dist/personal/game-panel-controller.js");
const { installWorkspacePanels } = await import("../packages/matie-client/dist/personal/workspace-panels.js");
await import("../packages/matie-client/dist/travel/prepare-controller.js");
await import("../packages/matie-client/dist/travel/playground-controller.js");
await import("../packages/matie-client/dist/travel/panel-controller.js");
await import("../packages/matie-client/dist/browser/region-controller.js");
const { MatieTripStatus } = await import("../packages/matie-client/dist/travel/status-controller.js");

async function until(check: () => unknown) {
 for (let attempt = 0; attempt < 300; attempt++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
 assert.ok(check(), "The native game interaction did not settle.");
}
async function harness(handle: (request: Request) => Promise<Response>) {
 const api = createServer(async (request, response) => {
  try {
   const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk);
   const result = await handle(new Request(`https://source.example${request.url}`, { method: request.method, headers: request.headers as HeadersInit, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }));
   response.writeHead(result.status, Object.fromEntries(result.headers)); response.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) { response.writeHead(500); response.end(String(error)); }
 });
 await new Promise<void>(resolve => api.listen(0, "127.0.0.1", resolve));
 const upstream = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
 const home = `${origin}/game/?upstream=${encodeURIComponent(upstream)}`;
 let host: HTMLElement, navigations = 0, reads = 0;
 const client = createMatieClient({ baseUrl: `${upstream}/api/personal` });
 let failNextRead = false;
 const runtime = { client, readPage: (href: string) => {
  reads++;
  if (failNextRead) { failNextRead = false; return Promise.resolve(new Response(null, { status: 503 })); }
  return fetch(href);
 }, navigate: async (href: string) => { await load(href); navigations++; } };
 async function load(href = home) {
  const url = new URL(href, location.href), response = await fetch(url);
  assert.equal(response.status, 200); const html = await response.text();
  assert.doesNotMatch(html, /<astro-island|react-dom|react\/jsx-runtime/);
  history.replaceState(null, "", url); const parsed = new DOMParser().parseFromString(html, "text/html");
  host = document.createElement("div"); connectBrowserRuntime(host, runtime);
  host.append(...Array.from(parsed.body.children).map(node => document.importNode(node, true))); document.body.replaceChildren(host);
  return host;
 }
 return { load, home, failPageRead() { failNextRead = true; }, get host() { return host; }, get reads() { return reads; }, get navigations() { return navigations; }, close: async () => { document.body.replaceChildren(); api.closeAllConnections(); await new Promise<void>((resolve, reject) => api.close(error => error ? reject(error) : resolve())); } };
}
test.afterEach(() => { document.body.replaceChildren(); sessionStorage.clear(); });
test.after(async () => { await window.happyDOM.close(); await server.stop(); });

test("native world setup and packing use the real API, settle one trip and expose only the public showcase to visitors", async () => {
 const f = await personalMatieFixture(); let now = new Date(start), userId: string | null = "site-owner"; const paths: string[] = [];
 const content = new MatestableContentClient(async (_url, options) => { const input = JSON.parse(String(options?.body)); return Response.json({ jsonrpc: "2.0", id: input.id, result: { isError: false, structuredContent: { retrievedAt: now.toISOString(), cities: [{ id: "sydney", name: "Sydney", region: "NSW", country: "Australia" }] } } }); });
 const h = await harness(request => { paths.push(new URL(request.url).pathname); return personalRequest(request, { db: f.db, userId, setupAllowed: false, modelKeyAvailable: false, content, game: { planner, now: () => now } }); });
 try {
  await h.load(); assert.match(h.host.textContent!, /Choose a city for your virtual world/);
  assert.equal(h.host.querySelector("dialog[open]"), null, "optional game setup must not block the independent Agent");
  assert.ok(h.host.querySelector(".personal-world .personal-game-menu"));
  assert.ok(h.host.querySelector("matie-pendant button"));
  assert.equal(h.host.querySelector(".matie-nameplate dd")?.textContent, h.host.querySelector(".pendant-name")?.textContent);
  assert.equal(h.host.querySelector(".matie-nameplate__number"), null);
  assert.equal(h.host.querySelector("#matie-game-settings")!.tagName, "SUMMARY", "settings return link must target the keyboard control");
  assert.equal(h.host.querySelector(".personal-header,.personal-navigation"), null);
  assert.equal(h.host.querySelector<HTMLAnchorElement>(".personal-game-signout")!.getAttribute("href"), "/logout");
  assert.equal(h.host.querySelectorAll("#matie-game-taste").length, 1);
  assert.equal(h.host.querySelector(".matie-viewer__controls #matie-game-taste"), null);
  const tasteHref = h.host.querySelector<HTMLAnchorElement>(".personal-game-menu #matie-game-taste")!.href;
  await h.load(tasteHref);
  assert.ok(h.host.querySelector(".personal-world"));
  assert.equal(h.host.querySelector("#world-settings"), null, "world setup must not open another modal over Taste");
  assert.equal(h.host.querySelector<HTMLDialogElement>('dialog[aria-label="Taste"]')!.open, true);
  await h.load();
  assert.equal(h.host.querySelector<HTMLButtonElement>("[data-open-packing]")!.disabled, true);
  await h.load(h.host.querySelector<HTMLAnchorElement>('.personal-game-menu a[href*="worldSettings"]')!.href);
  const city = h.host.querySelector<HTMLSelectElement>("#world-settings select")!; city.value = "sydney"; city.dispatchEvent(new Event("change", { bubbles: true }));
  h.host.querySelector("#world-settings form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await until(() => h.navigations === 1); assert.equal(h.host.querySelector<HTMLButtonElement>("[data-open-packing]")!.disabled, false);
  assert.equal(new URL(h.host.querySelector<HTMLAnchorElement>('.personal-game-menu a[href*="worldSettings"]')!.href).searchParams.get("worldSettings"), "1");
  const pendant = h.host.querySelector("matie-pendant");
  h.host.querySelector<HTMLButtonElement>("[data-open-packing]")!.click();
  const form = h.host.querySelector("dialog[open] form.travel-prepare");
  assert.ok(form, "packing opens before daily supplies arrive");
  const departure = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  assert.equal(departure.disabled, true, "the old balance cannot be spent");
  await until(() => !departure.disabled);
  assert.equal(h.host.querySelector("dialog[open] form.travel-prepare"), form);
  assert.equal(h.reads, 0, "opening supplies does not fetch the page again");
  assert.equal(h.navigations, 1);
  assert.equal(h.host.querySelector("matie-pendant"), pendant);
  assert.ok(h.host.querySelector("dialog[open]"));
  assert.equal(h.host.querySelectorAll(".travel-gear").length, 10);
  const facts = h.host.querySelector<HTMLDetailsElement>(".travel-item-hint details")!;
  assert.equal(facts.open, false);
  assert.match(facts.textContent!, /15% → 30%/);
  facts.open = true;
  assert.equal(h.host.querySelectorAll(".travel-gear input:not(:disabled)").length, 2);
  h.host.querySelector<HTMLButtonElement>('[data-inspect="pocket-camera"]')!.click();
  assert.match(h.host.querySelector("[data-item-unlock]")!.textContent!, /might find this from your first trip/);
  assert.equal(facts.open, false);
  assert.match(facts.textContent!, /third saves a photo/);
  assert.match(h.host.querySelector("[data-item-title]")!.textContent!, /Preview.*Pocket Camera/);
  assert.equal(h.host.querySelector<HTMLInputElement>(".travel-gear input:checked")!.value, "four-leaf-charm");
  assert.equal(h.host.querySelector("[data-bag-left]")!.textContent, "92 coins left");
  const submit = () => h.host.querySelector("form.travel-prepare")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  h.failPageRead(); submit();
  assert.ok(h.host.querySelector("[data-departure]:not([hidden])"), "show feedback before the network responds");
  const runner = h.host.querySelector("[data-departure] .travel-scene__traveller")!;
  assert.ok(runner.querySelector(".travel-scene__pack + [data-state=running-right]"), "the running Matie paints in front of the satchel");
  assert.ok(runner.querySelector('.travel-scene__pack > img[src$="/collectors-satchel.webp"]'));
  assert.equal(runner.querySelectorAll(".travel-scene__pack .travel-stow img").length, 2, "supplies follow the moving satchel");
  submit();
  await until(() => h.host.querySelector("[data-depart-error]:not([hidden])")?.textContent?.includes("Your trip has started"));
  submit();
  await until(() => !!h.host.querySelector("dialog[open] matie-trip-status"));
  assert.equal(paths.filter(path => path.replace(/\/$/, "").endsWith("/travel/start")).length, 1);
  assert.equal(h.navigations, 1);
  assert.equal(h.host.querySelector("matie-pendant"), pendant);
  assert.match(new URL(location.href).searchParams.get("travel")!, /^[a-f0-9-]{36}$/);
  assert.equal(f.sqlite.prepare("SELECT coins FROM matie_game_account").get()!.coins, 92);
  assert.equal(h.host.querySelectorAll(".travel-roamer").length, 0, "the travelling pet stays on the pendant");
  assert.equal(h.host.querySelectorAll("matie-pendant [data-swing-pet] [data-matie-avatar]").length, 1);
  assert.equal(h.host.querySelectorAll(".travel-follow").length, 1);
  assert.match(h.host.querySelector(".travel-home-status")!.textContent!, /Out exploring/);
  assert.ok(h.host.querySelector("[data-home-clock]"));
  assert.equal(h.host.querySelector("[data-open-packing]"), null);
  const status = h.host.querySelector("matie-trip-status") as InstanceType<typeof MatieTripStatus>;
  assert.equal(status.querySelectorAll(".travel-ticket").length, 1);
  assert.match(status.querySelector(".travel-ticket[aria-current]")!.textContent!, /Current trip/);
  assert.equal(status.querySelector("[data-countdown]")!.textContent, "10:00");
  assert.ok(status.querySelector("[data-route-preview] svg polyline"));
  const map = h.host.querySelector("matie-travel-map") as HTMLElement & { update: (trip: any, time: string) => void };
  let mapStage = ""; map.update = trip => { mapStage = trip.stage; };
  const about = status.querySelector("details")!; about.open = true;
  const panel = status.closest(".travel-panel__body")!; panel.scrollTop = 120;
  now = new Date(start.getTime() + 10 * 60_000); await status.refresh();
  assert.equal(h.host.querySelector("matie-travel-map"), map, "status refresh must preserve the map and its zoom");
  assert.equal(mapStage, "completed"); assert.equal(panel.scrollTop, 120); assert.equal(status.querySelector("details")!.open, true);
  assert.equal(status.querySelector("[data-countdown]"), null);
  assert.ok(status.querySelector('.travel-journey-heading a[href*="travel=diary"]'));
  assert.ok(h.host.querySelector("dialog[open]")); assert.match(status.textContent!, /Welcome home/); assert.equal(status.hasAttribute("data-running"), false);
  assert.doesNotMatch(status.querySelector(".travel-journeys")!.textContent!, /Away|Current trip/); assert.match(status.querySelector(".travel-journeys")!.textContent!, /At home/);
  assert.equal(f.sqlite.prepare("SELECT state FROM matie_game_trips").get()!.state, "completed");
  assert.equal(f.sqlite.prepare("SELECT coins FROM matie_game_account").get()!.coins, 108);
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_trips").get()!.n, 1); assert.equal((await f.store.read()).memories.length, 0);
  h.host.querySelector<HTMLButtonElement>("dialog[open] [data-close-panel]")!.click();
  await until(() => !new URL(location.href).searchParams.has("travel") && h.host.querySelector<HTMLButtonElement>("[data-open-packing]")?.disabled === false);
  assert.equal(h.host.querySelector("matie-pendant"), pendant);
  assert.equal(h.navigations, 1);
  assert.ok(h.host.querySelector("[data-returned] [data-unpack]"));
  assert.equal(h.host.querySelector(".travel-roamer"), null);
  const config = JSON.parse(f.sqlite.prepare("SELECT config_json FROM matie_game_account").get()!.config_json as string);
  f.sqlite.prepare("UPDATE matie_game_account SET config_json=?").run(JSON.stringify({ ...config, showcase: true }));
  userId = null; paths.length = 0; await h.load();
  assert.ok(h.host.querySelector(".personal-world[aria-label]")); assert.equal(h.host.querySelector(".personal-game-menu"), null); assert.equal(h.host.querySelector("[data-open-packing]"), null); assert.equal(h.host.querySelector(".personal-navigation"), null);
  assert.ok(paths.every(path => /\/(status|travel\/showcase)$/.test(path)), paths.join("\n"));
 } finally { await h.close(); f.sqlite.close(); }
});

test("a delayed scene update keeps the owner's open settings menu and keyboard focus", async () => {
 const f = await gameFixture();
 const h = await harness(request => personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, game: { now: f.now } }));
 try {
  await h.load();
  const playground = h.host.querySelector<HTMLElement & { refreshCharacter(): void }>("matie-travel-playground")!;
  const menu = playground.querySelector<HTMLDetailsElement>(".personal-game-menu")!;
  playground.refreshCharacter();
  menu.open = true;
  menu.querySelector("summary")!.focus();
  await until(() => !menu.isConnected);
  assert.ok(playground.querySelector(".personal-game-menu[open]"));
  assert.equal(document.activeElement?.id, "matie-game-settings");
  assert.equal(h.navigations, 0);
 } finally { await h.close(); f.sqlite.close(); }
});

test("packing stays instant after the gallery and a failed balance check can be retried", async () => {
 const f = await gameFixture();
 let fail = true, openings = 0;
 const h = await harness(async request => {
  if (new URL(request.url).pathname.endsWith("/travel/open")) {
   openings++;
   if (fail) return Response.json({ message: "Try checking supplies again." }, { status: 503 });
  }
  return personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, game: { now: f.now } });
 });
 try {
  await h.load();
  assert.ok(h.host.querySelector("matie-prepare-trip"), "an idle form is available on the home view");
  h.host.querySelector<HTMLAnchorElement>('[aria-label="View rewards"]')!.click();
  await until(() => !!h.host.querySelector("dialog[open] .travel-rewards"));
  h.host.querySelector<HTMLButtonElement>("dialog[open] [data-close-panel]")!.click();
  await until(() => !h.host.querySelector("dialog[open]") && !new URL(location.href).searchParams.has("travel"));
  const reads = h.reads;
  assert.ok(h.host.querySelector("matie-prepare-trip"), "the idle form is available again after closing the gallery");
  h.host.querySelector<HTMLButtonElement>("[data-open-packing]")!.click();
  assert.ok(h.host.querySelector("dialog[open] form.travel-prepare"), "a retry can open the existing form");
  await until(() => !!h.host.querySelector("[data-travel-error]:not([hidden])"));
  assert.equal(h.host.querySelector("dialog[open]"), null);
  fail = false;
  h.host.querySelector<HTMLButtonElement>("[data-open-packing]")!.click();
  await until(() => !!h.host.querySelector('dialog[open] form.travel-prepare button[type="submit"]:not([disabled])'));
  assert.equal(h.host.querySelector("[data-travel-error]:not([hidden])"), null);
  assert.equal(h.reads, reads);
  assert.equal(openings, 2);
  assert.equal(h.host.querySelectorAll("matie-travel-panel").length, 1);
 } finally { await h.close(); f.sqlite.close(); }
});

test("panel requests can be cancelled and restored without replacing the Playground", async () => {
 const f = await personalMatieFixture();
 const h = await harness(request => personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false }));
 const lifecycle = new AbortController();
 try {
  await h.load();
  const workspace = h.host.querySelector<HTMLElement>("matie-personal-workspace[data-native-panels]")!;
  installWorkspacePanels(workspace, lifecycle.signal);
  const pendant = workspace.querySelector("matie-pendant");
  const menu = workspace.querySelector<HTMLDetailsElement>(".personal-game-menu")!;
  const taste = menu.querySelector<HTMLAnchorElement>("#matie-game-taste")!;
  menu.open = true;
  taste.click();
  assert.equal(menu.open, false);
  const cancel = workspace.querySelector<HTMLButtonElement>("[data-panel-loading] button")!;
  assert.ok(cancel);
  cancel.click();
  assert.equal(workspace.querySelector("dialog[open]"), null);
  await until(() => !workspace.hasAttribute("data-personal-panel"));
  assert.equal(location.href, h.home);
  h.failPageRead();
  menu.open = true;
  taste.click();
  await until(() => !!workspace.querySelector("[data-workspace-error]:not([hidden])"));
  assert.equal(workspace.querySelector<HTMLAnchorElement>("[data-workspace-error] a")!.href, taste.href);
  menu.open = true;
  taste.click();
  await until(() => !!workspace.querySelector("dialog[open] matie-taste-overview"));
  assert.equal(location.href, taste.href);
  assert.equal(workspace.querySelector("[data-panel-loading]"), null);
  const dialog = workspace.querySelector("dialog[open]")!;
  workspace.querySelector<HTMLAnchorElement>(".taste-cabinet")!.click();
  assert.equal(dialog.getAttribute("aria-busy"), "true");
  assert.equal(workspace.querySelectorAll("dialog[open]").length, 1, "an open sheet must not flash a smaller loading window");
  assert.equal(workspace.querySelector("[data-panel-loading]"), null);
  await until(() => !!workspace.querySelector("dialog[open] matie-taste-document"));
  workspace.querySelector<HTMLAnchorElement>('[aria-label="Back to Taste"]')!.click();
  await until(() => !!workspace.querySelector("dialog[open] matie-taste-overview"));
  const reads = h.reads;
  workspace.querySelector<HTMLAnchorElement>(".personal-game-panel__close")!.click();
  await until(() => !workspace.querySelector("dialog[open]"));
  assert.equal(h.reads, reads);
  assert.equal(location.href, h.home);
  assert.equal(workspace.querySelector("matie-pendant"), pendant);
  assert.equal(document.activeElement, menu.querySelector("summary"));
 } finally { lifecycle.abort(); await h.close(); f.sqlite.close(); }
});

test("a city-service outage does not trap a new owner in world setup or hide Chat and Taste", async () => {
 const f = await personalMatieFixture(); let cityReads = 0;
 const content = new MatestableContentClient(async () => { cityReads++; return new Response("Unavailable", { status: 503 }); });
 const h = await harness(request => personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, content }));
 try {
  await h.load(); assert.equal(cityReads, 0); assert.equal(h.host.querySelector("dialog[open]"), null);
  await h.load(h.host.querySelector<HTMLAnchorElement>('.personal-game-menu a[href*="worldSettings"]')!.href);
  assert.ok(cityReads > 0); assert.match(h.host.textContent!, /could not be reached/);
  assert.match(h.host.textContent!, /Travel needs the live directory/);
  assert.ok(h.host.querySelector('option[value="melbourne"]'));
  const close = h.host.querySelector<HTMLAnchorElement>('a[aria-label="Back to Playground"]')!;
  await h.load(close.href);
  assert.equal(h.host.querySelector("dialog[open]"), null);
  assert.ok(h.host.querySelector("#matie-game-chat")); assert.ok(h.host.querySelector("#matie-game-taste"));
  await h.load(h.host.querySelector<HTMLAnchorElement>("#matie-game-chat")!.href);
  assert.ok(h.host.querySelector('dialog[aria-label="Chat"]'));
 } finally { await h.close(); f.sqlite.close(); }
});

test("an older server retains native Taste and Chat entry points while local travel requires an update", async () => {
 const f = await personalMatieFixture();
 const h = await harness(request => new URL(request.url).pathname.endsWith("capabilities") ? Promise.resolve(Response.json({ apiVersion: "1", capabilities: ["taste", "chat"] })) : personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false }));
 try {
  await h.load(); assert.match(h.host.textContent!, /update your Matie Site/);
  assert.ok(h.host.querySelector(".personal-game-menu #matie-game-taste"));
  assert.equal(h.host.querySelector(".matie-viewer__controls #matie-game-taste"), null);
  const chat = Array.from(h.host.querySelectorAll<HTMLAnchorElement>("a")).find(link => link.textContent === "Chat")!;
  assert.ok(chat); assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_account").get()!.n, 0);
  await h.load(chat.href); assert.match(h.host.textContent!, /Chat with Matie/);
 } finally { await h.close(); f.sqlite.close(); }
});

test("ticket changes retain the map, restore the running clock and reuse a visited trip", async () => {
 const f = await gameFixture();
 const h = await harness(request => personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, game: { now: f.now } }));
 try {
  const earlier = await f.game.start(bag(), planner);
  f.setNow(new Date(start.getTime() + 300_000)); await f.game.settle();
  const current = await f.game.start(bag(), planner);
  await h.load(h.home + "&playground=1&travel=" + current.tripId);
  const panel = h.host.querySelector("dialog[open]")!, map = panel.querySelector("matie-travel-map")!;
  const ticket = (id: string) => panel.querySelector<HTMLAnchorElement>(`.travel-ticket[href*="${id}"]`)!;
  const selected = (id: string) => new URL(location.href).searchParams.get("travel") === id;
  ticket(earlier.tripId).click();
  assert.equal(ticket(earlier.tripId).getAttribute("aria-busy"), "true");
  await until(() => selected(earlier.tripId));
  const reads = h.reads;
  assert.equal(panel.querySelector("[data-countdown]"), null);
  ticket(current.tripId).click(); await until(() => selected(current.tripId));
  assert.ok(panel.querySelector("[data-countdown]"));
  ticket(earlier.tripId).click(); await until(() => selected(earlier.tripId));
  assert.equal(h.reads, reads);
  assert.equal(h.host.querySelector("dialog[open] matie-travel-map"), map);
  assert.equal(panel.querySelectorAll(".travel-ticket[aria-current]").length, 1);
  assert.ok(panel.querySelector(`.travel-journey-heading a[href*="${earlier.tripId}"]`));
 } finally { await h.close(); f.sqlite.close(); }
});

test("each gallery has its own scene and an empty album can pack only an owned camera", async () => {
 const f = await gameFixture();
 const h = await harness(request => personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, game: { now: f.now } }));
 try {
  await h.load();
  const gallery = new URL(h.host.querySelector<HTMLAnchorElement>('[aria-label="View rewards"]')!.href);
  for (const [category, art] of Object.entries({ collection: "collectors-satchel", diary: "diary", postcard: "postmark-stamp", photo: "pocket-camera" })) {
   gallery.searchParams.set("rewardCategory", category);
   await h.load(gallery.href);
   const shelf = h.host.querySelector(`.travel-rewards[data-category="${category}"] div[data-reward-view]`)!;
   const scene = shelf.firstElementChild;
   assert.ok(scene?.matches(".travel-scene"), "each gallery opens with the same banner before its filters and empty state");
   assert.equal(shelf.querySelectorAll(".travel-scene").length, 1);
   assert.ok(scene?.querySelector(`img[src$="/${art}.webp"]`), category);
   assert.equal(h.host.querySelector(".travel-empty [data-pack-item]"), null);
  }
  f.sqlite.prepare("INSERT INTO matie_game_rewards(id,kind,item_id,title,text,created_at) VALUES ('camera','lucky-item','pocket-camera','Pocket Camera','',?)").run(start.toISOString());
  await h.load(gallery.href);
  h.host.querySelector<HTMLButtonElement>('.travel-empty [data-pack-item="pocket-camera"]')!.click();
  await until(() => !!h.host.querySelector('input[name="luckyItem"][value="pocket-camera"]:checked'));
  assert.equal(f.sqlite.prepare("SELECT count(*) AS n FROM matie_game_trips").get()!.n, 0);
 } finally { await h.close(); f.sqlite.close(); }
});

test("native keepsakes report a real model failure, retry one diary and reopen its saved result", async () => {
 const f = await gameFixture(); let calls = 0;
 await f.game.start(bag(), planner); f.setNow(new Date(start.getTime() + 300_000)); await f.game.settle();
 const diary = f.sqlite.prepare("SELECT id FROM matie_game_rewards WHERE kind='diary'").get()!;
 f.sqlite.prepare(`INSERT OR IGNORE INTO matie_game_rewards(id,trip_id,window_index,kind,title,text,status,context_json,created_at)
  SELECT ?,trip_id,window_index,'postcard',title,text,'pending',context_json,created_at FROM matie_game_rewards WHERE id=?`).run(String(diary.id).replace(/:diary$/, ":postcard"), diary.id);
 const h = await harness(request => personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, game: { now: f.now }, model: async function* () {
  if (++calls === 1) throw new ApiError(503, "MATIE_MODEL_AUTH_FAILED", "Fixture model key is unavailable.");
  yield JSON.stringify({ title: "A saved virtual story", text: "Matie remembered this imagined stop at Fixture Cafe. This is a fictional game story, not the owner's visit." });
 } }));
 try {
  await h.load(); await h.load(h.host.querySelector<HTMLAnchorElement>('[aria-label="View rewards"]')!.href);
  await h.load(Array.from(h.host.querySelectorAll<HTMLAnchorElement>("a")).find(link => link.textContent?.trim() === "Diaries")!.href);
  assert.match(h.host.textContent!, /Trip notes ready · Story to come/);
  assert.equal(h.host.querySelector(".travel-notebook-preview h3")?.textContent, "Fixture Cafe");
  assert.match(h.host.querySelector(".travel-notebook-open")!.textContent!, /Read trip notes/);
  h.host.querySelector<HTMLButtonElement>('[data-region-action="travel/media/run"]')!.click();
  await until(() => h.host.querySelector(".travel-reward--diary .travel-reward-state")?.textContent?.includes("Trip notes saved · Story needs another try"));
  assert.equal(calls, 2);
  assert.equal(f.sqlite.prepare("SELECT status FROM matie_game_rewards WHERE kind='postcard'").get()!.status, "ready");
  const diaries = location.href;
  const baseline = h.reads;
  const open = (selector: string) => h.host.querySelector<HTMLAnchorElement>(selector)!.click();
  open('.travel-tabs a[href*="rewardCategory=postcard"]');
  assert.equal(new URL(location.href).searchParams.get("rewardCategory"), "postcard");
  assert.ok(h.host.querySelector('div[data-reward-view="postcard"] > .travel-scene:first-child'));
  assert.ok(h.host.querySelector(".travel-postcard-scene .travel-postcard-mark"));
  assert.equal(h.host.querySelector(".travel-postcard-scene > matie-travel-image"), null);
  open(".travel-reward--postcard a");
  assert.equal(h.host.querySelector("div[data-reward-view] > .travel-scene"), null, "details keep their own artwork");
  const flip = h.host.querySelector<HTMLButtonElement>("[data-flip-postcard]")!;
  const picture = h.host.querySelector<HTMLElement>("[data-postcard-picture]")!;
  const message = h.host.querySelector<HTMLElement>("[data-message]")!;
  assert.equal(picture.hidden, false);
  assert.equal(message.hidden, true);
  assert.ok(picture.querySelector(".travel-postcard-art .travel-postcard-sketch svg"));
  assert.equal(picture.querySelector('img[src*="/travel/postcard-"]'), null);
  assert.ok(picture.querySelector(".travel-postcard-stamp [data-matie-avatar]"));
  assert.equal(picture.querySelector(".travel-postcard-note p")!.textContent, message.querySelector("p")!.textContent);
  flip.click();
  assert.equal(picture.hidden, true);
  assert.equal(message.hidden, false);
  assert.match(flip.textContent!, /See front/);
  flip.click();
  assert.equal(picture.hidden, false);
  flip.click();
  open("[data-return-gallery]");
  open(".travel-reward--postcard a");
  assert.equal(h.host.querySelector<HTMLElement>("[data-postcard-picture]")!.hidden, false);
  open('[data-reward-tab="collection"]');
  open('.travel-filters a[href*="rewardFilter=lucky-item"]');
  assert.ok(h.host.querySelector(".travel-reward--lucky-item"));
  assert.ok(h.host.querySelector('div[data-reward-view="lucky-item"] > .travel-scene:first-child + .travel-filters'));
  assert.equal(h.host.querySelector<HTMLElement>(".travel-collection-slot .travel-treasure")!.style.getPropertyValue("--treasure-size"), "72px");
  assert.equal(h.host.querySelector(".travel-reward--postcard"), null);
  open('.travel-filters a[href*="rewardFilter=collectible"]');
  assert.equal(h.host.querySelectorAll("div[data-reward-view] > .travel-scene:first-child").length, 1);
  assert.ok(h.host.querySelector(".travel-sets"));
  assert.equal(h.host.querySelector(".travel-reward--lucky-item"), null);
  assert.equal(h.reads, baseline, "Switching finds, filters and tabs uses the open collection");
  await h.load(diaries);
  await h.load(h.host.querySelector<HTMLAnchorElement>('[aria-label^="Open diary:"]')!.href); assert.match(h.host.textContent!, /Fixture model key is unavailable/);
  h.host.querySelector<HTMLButtonElement>("[data-region-action]")!.click();
  await until(() => h.host.textContent!.includes("A saved virtual story")); assert.equal(calls, 3);
  await h.load(location.href); assert.match(h.host.textContent!, /A saved virtual story/); assert.equal(calls, 3);
 } finally { await h.close(); f.sqlite.close(); }
});

test("an open panel shares private photo reads, discards failures and releases pictures on close", async () => {
 const host = document.createElement("div");
 const panel = document.createElement("matie-travel-panel") as HTMLElement & { picture(src: string): Promise<Blob> };
 const dialog = document.createElement("dialog");
 panel.append(dialog);
 let requests = 0;
 const disconnect = connectBrowserRuntime(host, {
  client: createMatieClient({ baseUrl: origin }),
  readPage: () => { throw new Error("Unexpected page load"); },
  navigate: () => { throw new Error("Unexpected navigation"); },
  image: async src => {
   requests++;
   if (requests === 1) throw new Error("First download failed");
   return new Blob([src], { type: "image/webp" });
  },
 });
 try {
  host.append(panel); document.body.append(host);
  const path = "/api/personal/travel/media/test-image";
  await assert.rejects(panel.picture(path), /First download failed/);
  const [thumb, full] = await Promise.all([panel.picture(path), panel.picture(path)]);
  assert.equal(thumb, full);
  assert.equal(requests, 2);
  dialog.dispatchEvent(new Event("close"));
  assert.notEqual(await panel.picture(path), full);
  assert.equal(requests, 3);
 } finally { host.remove(); disconnect(); }
});

test("partial reward lists fetch the requested page and never treat unseen finds as missing", async () => {
 const f = await gameFixture();
 const paths: URL[] = [];
 const h = await harness(async request => {
  const url = new URL(request.url);
  if (url.pathname.endsWith("/travel/state/")) return Response.json({ ...await f.game.state(), rewardCursor: "more" });
  if (url.pathname.includes("/travel/rewards/")) {
   paths.push(url);
   return Response.json({ items: [], cursor: null, pins: ["curry"] });
  }
  return personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed:false, modelKeyAvailable:false, game: { now:f.now } });
 });
 try {
  await h.load(h.home + "&playground=1&travel=rewards&rewardCategory=collection&rewardFilter=collectible&rewardCursor=older");
  assert.equal(paths.length, 1);
  assert.equal(paths[0].searchParams.get("cursor"), "older");
  assert.equal(paths[0].searchParams.get("kind"), "collectible");
  assert.ok(h.host.querySelector('.travel-sets [data-motif="curry"]')?.parentElement?.matches(":not([data-missing])"));
  assert.ok(h.host.querySelector(".travel-page-turns a"));
  const back = h.host.querySelector<HTMLAnchorElement>(".travel-page-turns a")!;
  back.click();
  await until(() => paths.length === 2 && !new URL(location.href).searchParams.has("rewardCursor"));
  assert.equal(h.reads, 1);
 } finally { await h.close(); f.sqlite.close(); }
});

test("Takeaway maps an owner pickup on demand during an independent trip without sending private data", async () => {
 const f = await gameFixture();
 const calls: unknown[] = [], paths: string[] = [];
 const content = new MatestableContentClient(async (_url, options) => {
  const body = JSON.parse(String(options?.body));
  calls.push(body.params);
  assert.equal(new Headers(options?.headers).has("Authorization"), false);
  assert.equal(options?.credentials, "omit");
  if (body.params.name === "matie_takeaway_dishes") return Response.json({ jsonrpc: "2.0", id: body.id, result: { isError: false, structuredContent: {
   retrievedAt: start.toISOString(), choices: [{ shopId: "kitchen", shop: "Neighbourhood Kitchen", dish: "Pineapple bun",
    href: "https://matestable.com/restaurant/australia/sydney/kitchen/" }],
  } } });
  if (body.params.name === "matie_takeaway_stops") return Response.json({ jsonrpc: "2.0", id: body.id, result: { isError: false, structuredContent: {
   retrievedAt: start.toISOString(), stops: [{ id: "kitchen", name: "Neighbourhood Kitchen", city: "sydney", coordinates: [151.4, -33.8] }],
  } } });
  return Response.json({ jsonrpc: "2.0", id: body.id, result: { isError: false, structuredContent: {
   retrievedAt: start.toISOString(), city: "sydney", cities: [{ id: "sydney", name: "Sydney" }], nextOffset: null,
   shops: [{ id: "kitchen", name: "Neighbourhood Kitchen", cuisine: "Cafe", suburb: "Sydney", href: "https://matestable.com/restaurant/australia/sydney/kitchen/",
    image: null, dishes: [{ name: "Pineapple bun", category: "Bakery" }] }],
  } } });
 });
 let userId: string | null = "site-owner";
 const h = await harness(request => {
  paths.push(request.method + " " + new URL(request.url).pathname);
  return personalRequest(request, { db: f.db, userId, setupAllowed: false, modelKeyAvailable: false, content, game: { now: f.now, fetch: async input => {
   const payload = JSON.parse(new URL(String(input)).searchParams.get("json")!);
   assert.equal(payload.costing, "pedestrian");
   assert.ok(payload.locations[0].lon < 151.31, "the router receives the handoff point");
   assert.deepEqual(payload.locations[1], { lon: 151.2, lat: -33.8 });
   return Response.json({ routes: [{ distance: 1000, geometry: { coordinates: [[151.3,-33.8],[151.22,-33.81],[151.2,-33.8]] } }] });
  } } });
 });
 try {
  await f.game.start(bag(), planner);
  const before = await f.game.state();
  await h.load(h.home + "&playground=1");
  assert.deepEqual(calls, []);
  const button = (selector: string) => h.host.querySelector<HTMLButtonElement>(selector)!;
  assert.equal(button(".travel-follow")?.nextElementSibling, button("[data-open-takeaway]"), "Takeaway follows the active trip link");
  paths.length = 0;
  button("[data-open-takeaway]").dispatchEvent(new Event("pointerenter"));
  await until(() => paths.length > 0);
  assert.deepEqual(paths, ["GET /api/personal/travel/takeaway/"], "preview requests just the public menu");
  assert.equal(h.host.querySelector("dialog[open]"), null);
  button("[data-open-takeaway]").click();
  assert.ok(h.host.querySelector("matie-takeaway dialog[open]"), "Open the game before fetching a menu");
  await until(() => h.host.querySelector(".tk-card [data-action=plus]"));
  assert.deepEqual(calls, [{ name: "matie_takeaway_menu", arguments: { city: "sydney", query: "", offset: 0 } }]);
  button(".tk-card [data-action=plus]").click();
  button("matie-takeaway [data-action=bag]").click();
  await until(() => h.host.querySelector("matie-takeaway [data-action=place]:not([disabled])"));
  assert.match(h.host.querySelector("[data-view=bag]")!.textContent!, /Pineapple bun.*Matie Card/s);
  assert.match(button("[data-action=place]").textContent!, /Tap card · Free/);
  button("matie-takeaway [data-action=place]").click();
  await until(() => h.host.querySelector("matie-takeaway [data-view=ride]:not([hidden])"));
  await until(() => h.host.querySelector("[data-delivery-map] [data-route-preview] polyline"));
  const ride = h.host.querySelector("[data-view=ride]")!;
  assert.match(ride.querySelector("[data-pickup-names]")!.textContent!, /Handoff.*Neighbourhood Kitchen/);
  assert.equal(ride.querySelectorAll(".travel-map__matie").length, 1);
  assert.equal(ride.querySelector(".travel-map__matie img")?.getAttribute("src"), h.host.querySelector(".pendant-pet img")?.getAttribute("src"));
  assert.equal(ride.querySelector(".travel-attribution")?.hasAttribute("hidden"), false);
  assert.match(ride.querySelector("[data-action=cheer]")!.textContent!, new RegExp(before.name));
  assert.deepEqual(paths, ["GET /api/personal/travel/takeaway/", "GET /api/personal/travel/takeaway-game/",
   "POST /api/personal/travel/takeaway-game/", "GET /api/personal/travel/takeaway-route/"]);
  assert.deepEqual(calls[1], { name: "matie_takeaway_dishes", arguments: { choices: [{ shopId: "kitchen", dish: "Pineapple bun" }] } });
  assert.deepEqual(calls[2], { name: "matie_takeaway_stops", arguments: { ids: ["kitchen"] } });
  button("matie-takeaway [data-action=close]").click();
  assert.equal(h.host.querySelector("[data-delivery-map] matie-travel-map"), null);
  button("[data-open-takeaway]").click();
  await until(() => h.host.querySelector("[data-delivery-map] [data-route-preview] polyline"));
  assert.equal(h.host.querySelectorAll("[data-delivery-map] matie-travel-map").length, 1);
  await until(() => paths.length >= 5);
  assert.deepEqual(paths.slice(4), ["GET /api/personal/travel/takeaway-game/"], "reopening refreshes state without fetching the road again");
  button("matie-takeaway [data-action=close]").click();
  assert.deepEqual(await f.game.state(), before);
  userId = null;
  await h.load(h.home + "&playground=1&travel=takeaway");
  assert.equal(h.host.querySelector("matie-takeaway, [data-open-takeaway]"), null);
  assert.equal(calls.length, 3);
 } finally { await h.close(); f.sqlite.close(); }
});

test("Takeaway separates receipt rewards from payment and exchanges only the chosen Bucks", async () => {
 const f = await gameFixture();
 const at = f.now().getTime();
 const save = emptyTakeaway();
 Object.assign(save, { bucks: 4932, earned: 932, today: 2, day: f.now().toISOString().slice(0,10) });
 save.receipts.push({
  id: crypto.randomUUID(), requestKey: crypto.randomUUID(), placed: at - 240000, duration: 240, cheers: [],
  items: [{ shopId: "kitchen", shop: "Neighbourhood Kitchen", dish: "Olive Rice", quantity: 1, href: "https://matestable.com/restaurant/australia/sydney/kitchen/" }],
  opened: at, scores: [80], counts: [1], award: 525, number: 2, event: "meal",
 });
 f.sqlite.prepare("INSERT INTO matie_takeaway_state (pet_id, version, state_json) VALUES ('personal', 1, ?)").run(JSON.stringify(save));
 const writes: number[] = [];
 const h = await harness(async request => {
  if (new URL(request.url).pathname.endsWith("/travel/takeaway/"))
   return Response.json({ city: "sydney", cities: [{ id: "sydney", name: "Sydney" }], shops: [], nextOffset: null });
  if (request.method === "POST") writes.push((await request.clone().json()).coins);
  const result = await personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, game: { now: f.now } });
  // Drop the second response after the database commits. The UI must identify the saved exchange by its key.
  if (request.method === "POST" && writes.length === 2 && result.ok) return new Response(null, { status: 502 });
  return result;
 });
 try {
  const find = (selector: string) => h.host.querySelector<HTMLElement>("matie-takeaway " + selector)!;
  const tap = (action: string) => find(`[data-action=${action}]`).click();
  const amount = () => find("[data-exchange-amount]") as HTMLInputElement;
  const submit = () => find("[data-action=exchange]") as HTMLButtonElement;
  const enter = (value: string) => { amount().value = value; amount().dispatchEvent(new Event("input")); };
  await h.load(h.home + "&playground=1");
  h.host.querySelector<HTMLButtonElement>("[data-open-takeaway]")!.click();
  await until(() => find("[data-earnings]").textContent === "$4,932");
  tap("orders");
  tap("receipt");
  assert.match(find(".tk-payment").textContent!, /Matie Card.*Covered in full/s);
  assert.doesNotMatch(find("[data-view=receipt]").textContent!, /0 coins/);
  assert.equal(find("[data-receipt-award]").textContent, "+$525");
  find(".tk-earned").click();
  assert.equal(find("[data-today]").textContent, "$932 earned today");
  assert.doesNotMatch(find(".tk-faq").textContent!, /\$8,?000|\$1\b(?!,000)/);
  assert.match(find(".tk-faq").textContent!, /exchange Bucks.*\$1,000.*1 Travel coin.*Max.*Exchange/s);
  assert.equal(amount().value, "1,000");
  tap("maximum");
  assert.equal(amount().value, "4,000");
  tap("less");
  assert.equal(amount().value, "3,000");
  tap("more-coins");
  assert.equal(amount().value, "4,000");
  for (const value of ["", "-1000", "0", "1000.5", "2,50", "1e3", "2500", "5000"]) {
   enter(value);
   assert.equal(submit().disabled, true, value);
   submit().click();
  }
  enter("$2,000");
  assert.equal(amount().value, "2,000");
  assert.match(find("[data-rate]").textContent!, /\$2,932 left.*122 Travel coins/);
  assert.equal(submit().textContent, "Exchange $2,000 for 2 coins");
  assert.deepEqual(writes, []);
  submit().click();
  submit().click();
  await until(() => find("[data-transfer]").hasAttribute("data-complete"));
  assert.deepEqual(writes, [2]);
  assert.equal(find("[data-balance]").textContent, "$2,932");
  assert.equal(h.host.querySelector("[data-wallet-coins]")!.textContent, "122");
  tap("again");
  assert.equal(amount().value, "1,000");
  tap("maximum");
  submit().click();
  await until(() => find("[data-balance]").textContent === "$932");
  assert.deepEqual(writes, [2,2]);
  assert.match(find("[data-transfer]").textContent!, /Added 2 Travel coins/);
  tap("back");
  assert.equal(find("[data-view=receipt]").hidden, false);
  find(".tk-earned").click();
  assert.equal(find("[data-exchange-controls]").hidden, false);
  assert.match(find("[data-rate]").textContent!, /\$68 more/);
  assert.equal(submit().disabled, true);
  assert.equal(find("[data-coins]").textContent, "124");
  assert.equal(find("[data-transfers]").childElementCount, 2);
 } finally { await h.close(); f.sqlite.close(); }
});

test("idle Takeaway prepares only the visible home menu and reuses it across travel refreshes", async () => {
 const f = await gameFixture();
 const requests: string[] = [];
 const h = await harness(request => {
  const url = new URL(request.url);
  if (url.pathname.endsWith("/travel/takeaway/")) {
   requests.push(request.method + " " + url.searchParams.toString());
   return Promise.resolve(Response.json({ city: "sydney", cities: [{ id: "sydney", name: "Sydney" }], nextOffset: null,
    shops: [{ id: "kitchen", name: "Neighbourhood Kitchen", cuisine: "Cafe", suburb: "Sydney", href: "https://matestable.com/restaurant/australia/sydney/kitchen/",
     image: null, dishes: [{ name: "Fresh pasta", category: "Lunch" }] }] }));
  }
  if (url.pathname.endsWith("/travel/takeaway-game/")) requests.push("wallet");
  return personalRequest(request, { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, game: { now: f.now } });
 });
 const scheduler = Object.getOwnPropertyDescriptor(window, "requestIdleCallback");
 const cancel = Object.getOwnPropertyDescriptor(window, "cancelIdleCallback");
 const connection = Object.getOwnPropertyDescriptor(window.navigator, "connection");
 const callbacks: (() => void)[] = [];
 Object.defineProperty(window, "requestIdleCallback", { configurable: true, value: (fn: () => void) => callbacks.push(fn) });
 Object.defineProperty(window, "cancelIdleCallback", { configurable: true, value: () => {} });
 try {
  Object.defineProperty(window.navigator, "connection", { configurable: true, value: { saveData: true } });
  await h.load(h.home + "&playground=1");
  assert.equal(callbacks.length, 0, "honor data saver");
  Object.defineProperty(window.navigator, "connection", { configurable: true, value: {} });
  await h.load(h.home + "&playground=1");
  const open = h.host.querySelector<HTMLButtonElement>("[data-open-takeaway]")!;
  const dialog = () => h.host.querySelector("matie-takeaway")!;
  const pristine = dialog().cloneNode(true);
  Object.defineProperty(open, "getClientRects", { value: () => [{}] });
  assert.deepEqual(requests, []);
  callbacks.shift()!();
  open.dispatchEvent(new Event("pointerdown"));
  await until(() => dialog().querySelector(".tk-card"));
  assert.deepEqual(requests, ["GET city=sydney&query=&offset=0"]);
  assert.equal(dialog().querySelector("dialog[open]"), null);
  dialog().replaceWith(pristine);
  open.click();
  assert.ok(dialog().querySelector("dialog[open] .tk-card"), "the first card is immediately usable");
  await until(() => requests.includes("wallet"));
  assert.deepEqual(requests, ["GET city=sydney&query=&offset=0", "wallet"]);
  callbacks.shift()!();
  assert.equal(requests.length, 2);
 } finally {
  await h.close(); f.sqlite.close();
  if (cancel) Object.defineProperty(window, "cancelIdleCallback", cancel); else Reflect.deleteProperty(window, "cancelIdleCallback");
  if (scheduler) Object.defineProperty(window, "requestIdleCallback", scheduler); else Reflect.deleteProperty(window, "requestIdleCallback");
  if (connection) Object.defineProperty(window.navigator, "connection", connection); else Reflect.deleteProperty(window.navigator, "connection");
 }
});
