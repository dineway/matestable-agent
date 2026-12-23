import { MatieClientError } from "../../http.js";
import { browserClient, browserEnvironment, errorMessage } from "@matestable/matie-client-sdk/browser/environment";
import type { TakeawayMenu, TakeawayShop } from "@matestable/matie-contracts/content";
import { adjustServing, readOrders, serving, servingCount, shopCount, type Delivery, type Receipt, type Serving, type TakeawayState } from "./order.js";
import { dishKey, progress, pickDish, receiptLimit, type TakeawayView, type TakeawayAction } from "@matestable/matie-contracts/travel/takeaway";
import { TakeawayTable } from "./table.js";
import { fromTemplate, matches, MenuRows } from "./menu.js";
import { celebrate, clockText, trackDelivery } from "./delivery.js";

const titles = { market: "Takeaway", shop: "Menu", bag: "Your bag", ride: "Delivery", arrived: "Delivery", receipt: "Enjoy!", orders: "Orders", wallet: "Bucks", book: "Dish book" };
type Screen = keyof typeof titles;
const plural = (n: number, one: string, many = one + "s") => n + " " + (n === 1 ? one : many);
const dishes = (order: Receipt) => order.items.map(item => item.dish + (item.quantity > 1 ? " × " + item.quantity : "")).join(" · ");
const date = (order: Receipt) => new Date(order.placed).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const menuLifetime = 120_000;
// Travel refreshes replace the dialog. Retain only the public home menu for this Playground.
const homeMenus = new WeakMap<Element, { scope: string; city: string; page: TakeawayMenu; at: number }>();

export class MatieTakeaway extends HTMLElement {
 // Set on the server-rendered element before customElements.define upgrades it.
 declare firstMenu?: { city: string; at: number; page: Promise<TakeawayMenu | null> };
 private scope = "";
 private table!: TakeawayTable;
 private game?: TakeawayView;
 private writing = false;
 private refresh?: AbortController;
 private displayed?: Receipt;
 private returnScreen: Screen = "market";
 private offset = 0;
 private now = () => Date.now() + this.offset;
 private orders!: TakeawayState;
 private rows!: MenuRows;
 private opener!: HTMLButtonElement;
 private playground!: Element;
 private lifecycle?: AbortController;
 private loading?: AbortController;
 private stopTracking?: () => void;
 private badgeTimer = 0;
 private toastTimer = 0;
 private menu?: TakeawayMenu;
 private fetchedAt = 0;
 private remoteQuery = "";
 private nextAction?: () => void;
 private previous: Screen = "market";
 private marketTop = 0;
 private shopTop = 0;
 private lastShop?: TakeawayShop;
 private get dialog() { return this.querySelector("dialog")!; }
 private get screen() { return this.dialog.dataset.screen as Screen; }
 private get search() { return this.querySelector<HTMLInputElement>(".tk-search input")!; }
 private get exchangeField() { return this.querySelector<HTMLInputElement>("[data-exchange-amount]")!; }
 private get city() { return this.querySelector("select")!; }
 private get body() { return this.querySelector<HTMLElement>(".tk-body")!; }
 private find(selector: string) { return this.querySelector<HTMLElement>(selector)!; }

 connectedCallback() {
  this.lifecycle?.abort();
  this.lifecycle = new AbortController();
  const { signal } = this.lifecycle;
  const environment = browserEnvironment(this);
  this.scope = "matie-takeaway:v1:" + environment.draftScope;
  this.playground = this.closest("matie-travel-playground")!;
  this.opener = this.playground.querySelector("[data-open-takeaway]")!;
  this.rows = new MenuRows(this, environment.apiBase === "/api/mate/matie/");
  this.table = new TakeawayTable(this, this.rows);
  this.orders = readOrders(this.scope);
  this.badge();
  // Touch screens often have no hover time. Wallet and order reads still wait for a tap.
  const previewMenu = () => {
   if (!signal.aborted && !this.orders.delivery && !this.loading && !this.menu && !this.dialog.open && !this.search.value)
    void this.load(this.city.value || this.dataset.city);
  };
  for (const type of ["pointerenter", "pointerdown", "focus"]) this.opener.addEventListener(type, previewMenu, { signal, once: true });
  const connection = (window.navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (this.firstMenu) previewMenu();
  else if (!connection?.saveData && !connection?.effectiveType?.includes("2g") && !this.hasAttribute("data-open")) {
   // Let the owner's first chat or settings request go ahead of a speculative catalogue read.
   const ownerControls = this.playground.querySelector("[data-owner-panel]");
   const warm = () => {
    if (document.hidden || !this.opener.getClientRects().length) return;
    const panel = document.querySelector("dialog[open]");
    if (panel) {
     panel.addEventListener("close", defer, { signal, once: true });
     return;
    }
    if (!this.playground.querySelector(".travel-utilities details[open]")) previewMenu();
   };
   const schedule = () => {
    if (window.requestIdleCallback) {
     const idle = window.requestIdleCallback(warm, { timeout: 900 });
     signal.addEventListener("abort", () => window.cancelIdleCallback(idle), { once: true });
    } else warm();
   };
   const defer = () => {
    const timeout = window.setTimeout(schedule, ownerControls ? 750 : 250);
    signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
   };
   if (ownerControls || !window.requestIdleCallback) defer();
   else schedule();
  }
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-action]") : null;
   if (event.target instanceof Element && event.target.closest("[data-gift]")) {
    this.closeMenu();
    return;
   }
   if (button?.dataset.action === "close") event.preventDefault();
   if (button && !button.disabled && (!this.writing || button.dataset.action === "close")) this.act(button);
  }, { signal });
  this.city.addEventListener("change", () => {
   this.search.value = "";
   void this.load(this.city.value);
  }, { signal });
  this.search.addEventListener("input", () => {
   if (!this.search.value && this.remoteQuery) void this.load(this.city.value);
   else this.list();
  }, { signal });
  const amount = this.exchangeField;
  amount.addEventListener("focus", () => amount.select(), { signal });
  const preview = () => {
   if (!this.game || this.writing) return;
   amount.value = amount.value.replace(/^\s*\$\s*/, "");
   this.table.exchange(this.game);
  };
  amount.addEventListener("input", preview, { signal });
  amount.addEventListener("blur", preview, { signal });
  this.querySelector("form")!.addEventListener("submit", event => {
   event.preventDefault();
   this.search.blur();
   const query = this.search.value.trim();
   if (this.menu && query.toLowerCase() === this.remoteQuery.toLowerCase()) this.list();
   else void this.load(this.city.value, query);
  }, { signal });
  this.dialog.addEventListener("cancel", event => {
   event.preventDefault();
   this.closeMenu();
  }, { signal });
  window.addEventListener("storage", event => {
   if (event.key !== this.scope || this.writing) return;
   this.orders = readOrders(this.scope);
   if (this.dialog.open) this.openMenu(); else this.badge();
  }, { signal });
  document.addEventListener("visibilitychange", () => {
   if (document.hidden) return;
   if (this.dialog.open) void this.sync();
   else this.badge();
  }, { signal });
  if (this.hasAttribute("data-open") || this.dialog.open) queueMicrotask(() => { if (this.isConnected) this.openMenu(); });
 }

 disconnectedCallback() {
  this.lifecycle?.abort();
  this.refresh?.abort();
  this.loading?.abort();
  this.loading = undefined;
  this.stopTracking?.();
  clearTimeout(this.badgeTimer);
  clearTimeout(this.toastTimer);
 }

 openMenu() {
  if (!this.dialog.open) {
   const parent = this.parentElement?.closest("dialog");
   if (parent && !parent.open) parent.showModal();
   this.dialog.showModal();
  }
  clearTimeout(this.badgeTimer);
  if (this.orders.delivery) this.ride(this.orders.delivery);
  else this.browse();
  void this.sync();
 }

 closeMenu() {
  this.loading?.abort();
  this.loading = undefined;
  this.stopTracking?.();
  this.stopTracking = undefined;
  this.refresh?.abort();
  this.dialog.close();
  this.badge();
  // The native close event runs in a later task, after a fast reload can read the old URL.
  this.dispatchEvent(new CustomEvent("matie:takeaway-closed", { bubbles: true }));
 }

 private save() {
  try { localStorage.setItem(this.scope, JSON.stringify(this.orders)); }
  catch { this.toast("Storage is unavailable. Keep this window open to finish."); }
  this.badge();
 }

 private badge() {
  clearTimeout(this.badgeTimer);
  const badge = this.opener.querySelector<HTMLElement>("[data-bag-badge]")!;
  const { bag, delivery } = this.orders;
  const left = delivery && progress(delivery, this.now()).remaining;
  badge.hidden = !bag.length && !delivery;
  badge.textContent = delivery ? left ? clockText(left) : "Ready!" : String(servingCount(bag));
  this.opener.toggleAttribute("data-arrived", Boolean(delivery && !left));
  if (left && !this.dialog.open) this.badgeTimer = window.setTimeout(() => this.badge(), 1000);
 }

 private show(next: Screen) {
  for (const piece of this.querySelectorAll(".tk-confetti,.tk-flying")) piece.remove();
  if (this.screen === "market") this.marketTop = this.body.scrollTop;
  if (this.screen === "shop") this.shopTop = this.body.scrollTop;
  this.stopTracking?.();
  this.stopTracking = undefined;
  this.dialog.dataset.screen = next;
  this.find("[data-title]").textContent = titles[next];
  for (const view of this.querySelectorAll<HTMLElement>("[data-view]")) view.hidden = view.dataset.view !== next;
  this.find(".tk-city").hidden = next !== "market";
  this.find("[data-action=orders]").hidden = !["market","shop"].includes(next);
  this.find("[data-action=back]").hidden = ["market","ride","arrived"].includes(next);
  this.find("[data-toast]").hidden = true;
  this.dock();
  this.body.scrollTop = next === "market" ? this.marketTop : next === "shop" ? this.shopTop : 0;
  this.find("h2").focus({ preventScroll: true });
 }

 private dock() {
  const bag = this.orders.bag;
  const checking = this.screen === "bag";
  this.find(".tk-dock").hidden = !bag.length || !["market","shop","bag"].includes(this.screen);
  this.find("[data-action=bag]").hidden = checking;
  this.find("[data-action=place]").hidden = !checking;
  this.find("[data-action=place]").toggleAttribute("disabled", this.writing || !this.game);
  if (checking) this.table.checkout(this.orders, this.game);
  this.find("[data-bag-count]").textContent = plural(servingCount(bag), "item");
  this.rows.quantities(bag);
 }

 private toast(message: string) {
  const toast = this.find("[data-toast]");
  toast.hidden = false;
  toast.textContent = message;
  clearTimeout(this.toastTimer);
  this.toastTimer = window.setTimeout(() => { toast.hidden = true; }, 2200);
 }

 private browse() {
  this.show("market");
  if (!this.loading && (!this.menu || Date.now() - this.fetchedAt > menuLifetime)) void this.load(this.city.value || this.dataset.city, this.search.value.trim());
 }

 private visible() {
  const text = this.search.value.trim().toLowerCase();
  return (this.menu?.shops ?? []).filter(shop => matches(shop, text));
 }

 private list() {
  const query = this.search.value.trim().toLowerCase();
  const shops = this.visible();
  this.find("[data-places]").replaceChildren(...shops.map(shop => this.rows.shopCard(shop, matches(shop,query) || shop.dishes[0])));
  this.rows.quantities(this.orders.bag);
  this.find("[data-market-heading]").textContent = query ? "Search results" : "Pick a place";
  this.find("[data-market-count]").textContent = shops.length ? plural(shops.length, "shop") : "";
  this.querySelector<HTMLButtonElement>("[data-action=lucky]")!.disabled = !shops.length;
  this.find(".tk-loading").hidden = !this.loading;
  const localFilter = query !== this.remoteQuery.toLowerCase();
  this.find("[data-action=more]").hidden = this.menu?.nextOffset == null || Boolean(this.loading) || localFilter;
  this.find(".tk-feedback").hidden = true;
  if (this.loading || shops.length) return;
  if (query && localFilter) {
   this.feedback("No match in these menus.", "Search more restaurants", () => void this.load(this.city.value, this.search.value.trim()));
  } else if (this.menu?.nextOffset != null) {
   this.find("[data-action=more]").hidden = false;
   this.find("[data-market-heading]").textContent = "No matches on this page";
  } else if (query) {
   this.feedback("No matching dishes or restaurants here.", "Clear search", () => { this.search.value = ""; void this.load(this.city.value); });
  } else {
   const next = this.menu?.cities.find(item => item.id !== this.city.value);
   if (next) this.feedback("No published dishes here yet.", "Try " + next.name, () => {
    this.city.value = next.id;
    void this.load(next.id);
   });
   else this.feedback("No published dishes here yet.", "Check again", () => void this.load(this.city.value));
  }
 }

 private feedback(message: string, label: string, action: () => void) {
  this.nextAction = action;
  this.find(".tk-feedback").hidden = false;
  this.find("[data-feedback]").textContent = message;
  const button = this.find("[data-recovery]");
  button.dataset.action = "recover";
  button.textContent = label;
 }

 private async load(city = "", query = "", offset = 0) {
  this.loading?.abort();
  const controller = this.loading = new AbortController();
  const params = new URLSearchParams({ city, query, offset: String(offset) });
  if (!offset) {
   this.remoteQuery = query;
   this.menu = undefined;
   this.fetchedAt = 0;
   this.marketTop = 0;
  }
  this.list();
  try {
   const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
   const home = !offset && !query && city === (this.dataset.city ?? "");
   const cached = home ? homeMenus.get(this.playground) : undefined;
   const fresh = cached && cached.city === city && cached.scope === this.scope && Date.now() - cached.at <= menuLifetime ? cached : undefined;
   const preview = this.firstMenu;
   this.firstMenu = undefined;
   const pending = !fresh && home && preview?.city === city && Date.now() - preview.at <= menuLifetime ? preview : undefined;
   const early = pending ? await pending.page : null;
   if (controller.signal.aborted || !this.isConnected) return;
   if (pending && (!early || early.city !== city || !Array.isArray(early.shops) || !Array.isArray(early.cities)))
    throw new Error("The first menu was unavailable.");
   const page = fresh?.page ?? early ?? await browserClient(this).request<TakeawayMenu>("travel/takeaway/?" + params.toString().replaceAll("+", "%20").replaceAll("*", "%2A").replaceAll(".", "%2E"), undefined, signal);
   if (controller.signal.aborted || !this.isConnected) return;
   if (offset && this.menu) {
    const existing = new Set(this.menu.shops.map(shop => shop.id));
    page.shops = [...this.menu.shops, ...page.shops.filter(shop => !existing.has(shop.id))];
   }
   this.menu = page;
   this.fetchedAt = fresh?.at ?? pending?.at ?? Date.now();
   if (home && !fresh && page.shops.length) homeMenus.set(this.playground, { scope: this.scope, city, page, at: this.fetchedAt });
   if (!offset) {
    this.city.replaceChildren(...page.cities.map(city => {
     const option = document.createElement("option");
     option.value = city.id;
     option.textContent = city.name;
     return option;
    }));
    this.city.value = page.city;
    this.city.disabled = false;
   }
   this.loading = undefined;
   this.list();
  } catch {
   if (controller.signal.aborted) return;
   this.loading = undefined;
   this.list();
   this.feedback("The menus didn’t arrive. Your bag is safe.", "Try again", () => void this.load(city,query,offset));
  }
 }

 private openShop(shop: TakeawayShop) {
  this.lastShop = shop;
  this.shopTop = 0;
  this.rows.menu(shop, this.search.value.trim().toLowerCase());
  this.show("shop");
  const matched = this.querySelector<HTMLElement>("[data-match]");
  if (matched) matched.scrollIntoView?.({ block: "nearest" });
 }

 private bag() {
  if (this.screen !== "bag") this.previous = this.screen;
  const { bag } = this.orders;
  if (!bag.length) { this.back(); return; }
  this.find("[data-bag-lines]").replaceChildren(...bag.map(item => this.rows.row(item,"bag")));
  this.find("[data-pickups]").textContent = plural(servingCount(bag),"item") + " from " + plural(shopCount(bag),"shop");
  if (this.screen !== "bag") this.show("bag"); else this.dock();
 }

 private adjust(button: HTMLButtonElement, item: Serving, change: 1 | -1, surprise = false) {
  if (this.orders.delivery) return;
  const issue = adjustServing(this.orders.bag,item,change);
  if (issue) { this.toast(issue); return; }
  delete this.orders.pending;
  this.save();
  if (surprise) this.toast(item.dish + " · " + item.shop);
  if (this.screen === "bag") {
   const position = Array.from(this.querySelectorAll("[data-bag-lines] .tk-row")).indexOf(button.closest(".tk-row")!);
   this.bag();
   const controls = this.querySelectorAll<HTMLElement>("[data-bag-lines] [data-action=" + button.dataset.action + "]");
   controls[Math.min(position,controls.length - 1)]?.focus({ preventScroll:true });
   return;
  }
  this.dock();
  const destination = this.find("[data-action=bag]");
  if (change < 0 || !button.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const start = button.getBoundingClientRect(), end = destination.getBoundingClientRect();
  const dot = document.createElement("i");
  navigator.vibrate?.(18);
  dot.className = "tk-flying";
  dot.append(this.rows.drawing(item.dish));
  destination.animate?.([{ scale: 1 }, { scale: 1.04 }, { scale: 1 }], { duration: 230, delay: 245 });
  const rect = this.dialog.getBoundingClientRect();
  dot.style.left = start.x - rect.x + start.width / 2 - 20 + "px";
  dot.style.top = start.y - rect.y + start.height / 2 - 20 + "px";
  this.dialog.append(dot);
  const dx = end.left + 24 - start.left - start.width / 2, dy = end.top + end.height / 2 - start.top - start.height / 2;
  const movement = dot.animate(Array.from({length:16}, (_, n) => {
   const t = n / 15;
   return { transform:"translate(" + dx*t + "px," + (dy*t - 275*t*(1-t)) + "px) scale(" + (1-t*.5) + ")" };
  }),{duration:390,easing:"ease-in"});
  movement.onfinish = () => dot.remove();
 }

 private ride(order: Delivery) {
  if (!progress(order,this.now()).remaining) { this.show("arrived"); return; }
  this.show("ride");
  this.find("[data-tracking-meta]").textContent = "Virtual delivery · " + plural(shopCount(order.items),"pickup");
  this.find("[data-contents]").textContent = dishes(order);
  this.find("[data-coming]").replaceChildren(...order.items.slice(0, 3).map(item => this.rows.drawing(item.dish)));
  this.stopTracking = trackDelivery(this,order,this.now,() => {
   this.show("arrived");
   this.badge();
   celebrate(this.dialog);
  });
 }

 private history() {
  const orders = this.orders.receipts;
  this.find("[data-no-orders]").hidden = Boolean(orders.length);
  this.find("[data-history]").replaceChildren(...orders.map((order,index) => {
   const row = fromTemplate(this,"receipt-row");
   row.dataset.index = String(index);
   row.querySelector("strong")!.textContent = dishes(order);
   row.querySelector("small")!.textContent = date(order) + " · " + order.items[0].shop;
   return row;
  }));
  this.show("orders");
 }

 private receipt(order: Receipt, fresh: boolean) {
  this.displayed = order;
  this.find("[data-receipt-date]").textContent = date(order);
  this.find("[data-receipt-title]").textContent = plural(servingCount(order.items),"item") + " · " + plural(shopCount(order.items),"shop");
  this.find("[data-meal]").replaceChildren(...order.items.map(item => this.rows.row(item,"receipt")));
  this.previous = fresh ? "market" : "orders";
  this.show("receipt");
  this.table.rewards(order, this.game);
  this.table.reaction(order, 0, true);
  if (fresh) celebrate(this.dialog);
 }

 private failure(reason: unknown) {
  this.find("[data-game-error] span").textContent = errorMessage(reason);
  this.find("[data-game-error]").hidden = false;
 }

 private update(game: TakeawayView) {
  this.offset = game.serverTime - Date.now();
  this.game = game;
  const draft = this.orders, prior = draft.delivery;
  const legacy = draft.receipts.filter(order => !("id" in order));
  draft.receipts = [...game.receipts, ...legacy].slice(0, receiptLimit);
  if (draft.pending && (game.active?.requestKey === draft.pending || game.receipts.some(row => row.requestKey === draft.pending))) {
   draft.bag = [];
   delete draft.note;
   delete draft.pending;
  }
  const same = prior && game.active && prior.id === game.active.id;
  draft.delivery = same ? Object.assign(prior!, game.active) : game.active;
  this.table.overview(game);
  this.find("[data-game-error]").hidden = true;
  const home = this.closest("matie-travel-playground");
  const wallet = home?.querySelector<HTMLElement>("[data-wallet-coins]");
  if (wallet && wallet.textContent !== String(game.coins)) {
   wallet.textContent = String(game.coins);
   home!.setAttribute("data-wallet-changed", "");
  }
  this.save();
  if (!this.dialog.open) return;
  if (draft.delivery) {
   this.loading?.abort();
   if (!same || (!this.stopTracking && (this.screen !== "arrived" || game.tracking?.remaining))) this.ride(draft.delivery);
   return;
  }
  if (prior) {
   const saved = game.receipts.find(entry => entry.id === prior.id);
   if (saved) this.receipt(saved,true); else this.browse();
  } else if (this.screen === "wallet") this.table.wallet(game);
  else if (this.screen === "book") this.table.book(game);
  else if (this.screen === "orders") this.history();
  else if (this.screen === "receipt" && this.displayed) this.table.rewards(this.displayed,game);
  else this.dock();
 }

 private async sync() {
  if (this.writing) return;
  this.refresh?.abort();
  const controller = this.refresh = new AbortController();
  try {
   const game = await browserClient(this).request<TakeawayView>("travel/takeaway-game/", undefined,
    AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]));
   if (!controller.signal.aborted) this.update(game);
  } catch (reason) { if (!controller.signal.aborted) this.failure(reason); }
 }

 private async submit(action: TakeawayAction) {
  const client = browserClient(this);
  try {
   return await client.request<TakeawayView>("travel/takeaway-game/", action, AbortSignal.timeout(20_000));
  } catch (reason) {
   if (action.action !== "exchange" || !this.isConnected) throw reason;
   if (reason instanceof MatieClientError && reason.status >= 400 && reason.status < 500 && reason.status !== 409) throw reason;
   // The server may have saved the exchange before the response was lost. Only read back the ledger.
   return client.request<TakeawayView>("travel/takeaway-game/", undefined, AbortSignal.timeout(12_000));
  }
 }

 private async change(action: TakeawayAction) {
  if (this.writing) return;
  this.writing = true;
  this.refresh?.abort();
  this.find("[data-game-error]").hidden = true;
  this.dialog.setAttribute("aria-busy","true");
  this.find("[data-action=place]").toggleAttribute("disabled",true);
  if (action.action === "exchange") {
   this.exchangeField.disabled = true;
   const button = this.find("[data-action=exchange]");
   button.setAttribute("disabled", "");
   button.textContent = "Exchanging…";
  }
  if (action.action === "order") {
   this.find("[data-pay]").textContent = "Tapping card…";
   this.find("[data-card]").toggleAttribute("data-paying",true);
   if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.([25,35,25]);
  }
  try {
   const game = await this.submit(action);
   if (!this.isConnected) return;
   this.update(game);
   if (action.action === "cheer" && game.tracking?.remaining) {
    this.toast("Half the wait! " + clockText(game.tracking.remaining) + " to go");
   }
   if (action.action === "exchange") {
    const entry = game.exchanges.find(item => item.requestKey === action.requestKey);
    if (!entry) {
     this.toast("Balance refreshed. This exchange wasn't recorded.");
     return;
    }
    this.find("[data-transfer]").setAttribute("data-complete", "");
    this.find("[data-transfer]").textContent = "Added " + plural(entry.coins, "Travel coin") + " to your wallet.";
    this.table.wallet(game);
    celebrate(this.dialog);
   }
  } catch (reason) {
   if (this.isConnected) {
    this.failure(reason);
    if (action.action === "exchange" && this.game) this.table.exchange(this.game);
   }
  } finally {
   this.writing = false;
   this.dialog.removeAttribute("aria-busy");
   this.find("[data-card]").removeAttribute("data-paying");
   if (action.action === "exchange") this.exchangeField.disabled = false;
   if (action.action === "order") this.find("[data-pay]").textContent = "Tap card · Free";
   this.find("[data-action=place]").toggleAttribute("disabled", !this.game);
  }
 }

 private async revisit(button: HTMLButtonElement) {
  const city = button.dataset.city!;
  this.search.value = button.textContent!.slice(0,80);
  await this.load(city, this.search.value);
  const shop = this.menu?.shops.find(row => row.id === button.dataset.shop);
  if (shop) this.openShop(shop);
  else if (!this.loading) this.toast("I couldn’t find a current menu for that stop.");
 }

 private back() {
  if (this.screen === "book" || this.screen === "wallet") {
   if (this.returnScreen === "receipt" && this.displayed) {
    this.show("receipt");
    this.table.rewards(this.displayed,this.game);
   } else this.browse();
  } else if (this.screen === "receipt" && this.previous === "orders") this.history();
  else if ((this.screen === "bag" || this.screen === "orders") && this.previous === "shop" && this.lastShop) this.show("shop");
  else this.browse();
 }

 private act(button: HTMLButtonElement) {
  switch (button.dataset.action) {
   case "close": this.closeMenu(); break;
   case "back": this.back(); break;
   case "browse": this.browse(); break;
   case "orders": this.previous = this.screen; this.history(); break;
   case "receipt": this.receipt(this.orders.receipts[Number(button.dataset.index)],false); break;
   case "taste": {
    const item = this.rows.choices.get(button.closest(".tk-row")!);
    if (item && this.displayed) {
     this.table.reaction(this.displayed, this.displayed.items.indexOf(item), false);
     this.body.scrollTop = 0;
    }
    break;
   }
   case "sync": void this.sync(); break;
   case "visit": this.closeMenu(); break;
   case "revisit": void this.revisit(button); break;
   case "book": case "wallet": case "again": {
    if (!this.game) { void this.sync(); this.toast("Checking your table…"); break; }
    if (this.screen !== "wallet") this.returnScreen = this.screen;
    if (button.dataset.action === "book") {
     this.table.book(this.game);
     this.show("book");
    } else {
     this.find("[data-transfer]").removeAttribute("data-complete");
     this.find("[data-transfer]").textContent = "";
     this.table.wallet(this.game,true);
     this.show("wallet");
    }
    break;
   }
   case "less": case "more-coins": case "maximum":
    if (this.game) this.table.exchange(this.game, button.dataset.action);
    break;
   case "exchange": {
    if (!this.game || this.screen !== "wallet" || this.find("[data-exchange-controls]").hidden) return;
    const coins = this.table.exchange(this.game);
    if (coins) void this.change({ action: "exchange", coins, version: this.game.version, requestKey: crypto.randomUUID() });
    break;
   }
   case "mood":
    this.orders.note = this.orders.note === button.dataset.mood ? undefined : button.dataset.mood as Delivery["note"];
    delete this.orders.pending;
    this.save();
    this.table.checkout(this.orders, this.game);
    break;
   case "recover": this.nextAction?.(); break;
   case "more": if (this.menu?.nextOffset != null) void this.load(this.menu.city,this.remoteQuery,this.menu.nextOffset); break;
   case "shop": this.openShop(this.rows.shops.get(button)!); break;
   case "plus": case "minus": {
    const row = button.closest(".tk-row")!;
    this.adjust(button,this.rows.choices.get(row)!,button.dataset.action === "plus" ? 1 : -1);
    break;
   }
   case "lucky": {
    const shops = this.visible();
    if (!shops.length) return;
    const term = this.search.value.trim().toLowerCase();
    const choices = shops.flatMap(shop => {
     const matches = shop.dishes.filter(dish => dish.name.toLowerCase().includes(term));
     return (matches.length ? matches : shop.dishes).map(dish => serving(shop,dish));
    });
    const fresh = choices.filter(item => !this.orders.bag.some(row => dishKey(row) === dishKey(item)));
    const item = pickDish(fresh.length ? fresh : choices, this.game?.book ?? [], this.game?.flavours ?? { likes: [], dislikes: [] }, new Date().getHours());
    if (item) this.adjust(button,item,1,true);
    break;
   }
   case "bag": this.bag(); break;
   case "place": {
    if (this.screen !== "bag" || !this.game || this.orders.delivery || !this.orders.bag.length) return;
    this.orders.pending ??= crypto.randomUUID();
    this.save();
    void this.change({ action: "order", requestKey: this.orders.pending, version: this.game.version, note: this.orders.note,
     items: this.orders.bag.map(({shopId,dish,quantity}) => ({shopId,dish,quantity})) });
    break;
   }
   case "answer": case "decline": {
    const active = this.orders.delivery;
    if (active && !active.call) void this.change({ action: "call", orderId: active.id, reply: button.dataset.action });
    break;
   }
   case "cheer": case "unpack": {
    const active = this.orders.delivery;
    if (active && this.game) {
     if (button.dataset.action === "cheer") void this.change({ action: "cheer", orderId: active.id, version: this.game.version });
     else void this.change({ action: "unpack", orderId: active.id });
    }
    break;
   }
  }
 }
}

if (!customElements.get("matie-takeaway")) customElements.define("matie-takeaway", MatieTakeaway);
