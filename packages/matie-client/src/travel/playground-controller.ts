import { browserClient, browserEnvironment, readRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
import { loadingPanel } from "../browser/panel-loading.js";
import { travelHref, type TravelEnvironment } from "./native-environment.ts";
import type { TravelState } from "@matestable/matie-contracts/travel/types";
import type { MatiePrepareTrip } from "./prepare-controller.ts";
import type { TravelPanelName } from "./location.ts";
import type { MatieTripStatus } from "./status-controller.ts";
import { switchRewardPage } from "./reward-pages.js";
import { installTravelReader } from "./reader-controller.js";
import { localTripTimes, remainingTime } from "./presentation.js";

// A panel inserted from server-rendered HTML does not execute its Astro scripts.
import "./panel-controller.js";
import "./prepare-controller.js";
import "./status-controller.js";
import "./activity-controller.js";
import "./image-controller.js";
import "./venue-image-controller.js";
import "./takeaway/takeaway-controller.js";
import type { MatieTakeaway } from "./takeaway/takeaway-controller.js";
import "../browser/region-controller.js";

type HistoryMode = "push" | "replace" | "restore";

export class MatieTravelPlayground extends HTMLElement {
 private lifecycle?: AbortController;
 private loading?: AbortController;
 private clockStart = 0;
 private nextPoll = 0;
 private preparing = false;
 private packingPanel?: HTMLElement;
 private renderedHref = "";
 private gallery?: { id: string; top?: number };

 connectedCallback() {
  this.lifecycle?.abort();
  this.lifecycle = new AbortController();
  const { signal } = this.lifecycle;
  this.renderedHref = location.href;
  this.clockStart = Date.now();
  this.homecoming();
  this.addEventListener("matie:takeaway-closed", () => {
   if (new URL(location.href).searchParams.get("travel") === "takeaway") this.setAddress(this.href(null), "replace");
   this.querySelector<HTMLElement>("[data-open-takeaway]")?.focus({ preventScroll: true });
  }, { signal });
  this.addEventListener("matie:region-refreshed", event => {
   if (event.target instanceof HTMLElement) localTripTimes(event.target);
  }, { signal });
  installTravelReader(this, signal, page => {
   const url = new URL(location.href);
   url.searchParams.set("diaryPage", String(page));
   this.setAddress(url.href, "replace");
  });
  const openMenu = () => this.querySelector<HTMLDetailsElement>(".playground-owner-menu[open]");
  document.addEventListener("pointerdown", event => {
   const menu = openMenu();
   if (menu && !menu.contains(event.target as Node)) menu.open = false;
  }, {signal});
  this.addEventListener("keydown",event=>{
   const menu = openMenu();
   if (event.key !== "Escape" || !menu) return;
   event.preventDefault(); menu.open=false; menu.querySelector("summary")?.focus();
  },{signal});
  this.addEventListener("click", event => {
   const target = event.target instanceof Element ? event.target : null;
   const menu = target?.closest<HTMLDetailsElement>(".playground-owner-menu");
   if (menu && target?.closest("a")) {
    menu.open = false;
    menu.querySelector("summary")?.focus({ preventScroll: true });
   }
   if (target?.closest("[data-open-takeaway]")) {
    event.preventDefault();
    if (this.preparing) return;
    this.cancelRead();
    this.setAddress(this.href("takeaway"), "push");
    this.querySelector<MatieTakeaway>("matie-takeaway")?.openMenu();
    return;
   }
   if (target?.closest("[data-unpack-later]")) {
    this.homecoming(true);
    this.focusHome();
    return;
   }
   const pack = target?.closest<HTMLElement>("[data-open-packing]");
   if (pack) {
    event.preventDefault();
    void this.prepare(pack.dataset.packItem, pack.dataset).catch(reason => this.error(reason));
    return;
   }
   const link = target?.closest<HTMLAnchorElement>("a[href]");
   if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
    || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
   const url = new URL(link.href);
   if (url.origin !== location.origin || url.pathname !== location.pathname || !url.searchParams.has("travel")) return;
   event.preventDefault();
   if (link.dataset.rewardId) this.gallery = { id: link.dataset.rewardId, top: this.querySelector(".travel-panel__body")?.scrollTop ?? 0 };
   if (link.closest(".travel-object-nav") && url.searchParams.has("reward")) this.gallery = { id: url.searchParams.get("reward")! };
   if (link.closest(".travel-tabs,.travel-filters")) this.gallery = undefined;
   const unwrap = link.hasAttribute("data-unpack") || link.hasAttribute("data-highlight-link");
   void this.render(url.href, "push", undefined, link).then(() => {
    if (unwrap && this.querySelector("dialog[open]") && !this.querySelector("dialog[open] [role=alert]:not([hidden])")) this.homecoming(true);
   }).catch(reason => this.error(reason));
  }, { signal });
  this.addEventListener("matie:panel-closed", () => {
   const home = this.href(null);
   this.cancelRead();
   this.setAddress(home, "replace");
   this.focusHome();
   if (this.querySelector("matie-prepare-trip")) return;
   const panel = this.querySelector("matie-travel-panel");
   const needsRefresh = this.querySelector("[data-home-clock], [data-poll], [data-running]");
   panel?.remove();
   if (this.packingPanel) {
    this.append(this.packingPanel);
    this.packingPanel = undefined;
   }
   if (needsRefresh) void this.render(home, "restore").catch(reason => this.error(reason));
  }, { signal });
  window.addEventListener("popstate", () => {
   if (!this.closest("[hidden],[data-personal-panel]") && (location.href !== this.renderedHref || this.loading)) {
    const takeaway = this.querySelector<MatieTakeaway>("matie-takeaway");
    if (takeaway && new URL(location.href).searchParams.get("travel") === "takeaway") {
     this.cancelRead();
     this.setAddress(location.href, "restore");
     takeaway.openMenu();
     return;
    }
    if (takeaway?.querySelector("dialog[open]") && !new URL(location.href).searchParams.has("travel")) {
     takeaway.closeMenu();
     this.setAddress(location.href, "restore");
     return;
    }
    void this.render(location.href, "restore").catch(reason => this.error(reason));
   }
  }, { signal });
  if (this.querySelector("matie-takeaway dialog[open]") && !new URL(location.href).searchParams.has("travel"))
   this.setAddress(this.href("takeaway"), "push");
  this.schedulePoll();
  const tick = () => {
   if (this.closest("[hidden]") || document.hidden || this.preparing || this.loading || this.querySelector("dialog[open]")) return;
   const clock = this.querySelector<HTMLTimeElement>("[data-home-clock]");
   if (clock) {
    const left = Number(clock.dataset.homeClock) - (Date.now() - this.clockStart);
    if (left <= 0 && clock.textContent !== "· Checking…") this.nextPoll = 0;
    clock.textContent = left <= 0 ? "· Checking…" : "· " + remainingTime(left);
   }
   if (Date.now() < this.nextPoll || !this.canPoll()) return;
   this.schedulePoll();
   void this.render(location.href, "restore", "poll").catch(reason => this.error(reason));
  };
  const polling = setInterval(tick, 1000);
  document.addEventListener("visibilitychange", tick, { signal });
  signal.addEventListener("abort", () => clearInterval(polling));
 }

 disconnectedCallback() { this.lifecycle?.abort(); this.cancelRead(); }
 private error(reason: unknown) {
  if (!this.isConnected) return;
  const alert = this.querySelector<HTMLElement>("dialog[open] [data-panel-error]") ?? this.querySelector<HTMLElement>("[data-travel-error]")!;
  showError(alert, reason);
 }
 private homecoming(opened = false) {
  localTripTimes(this);
  const bag = this.querySelector<HTMLElement>("[data-returned]");
  const gift = this.querySelector<HTMLAnchorElement>('.travel-utilities a[aria-label="View rewards"]');
  if (!gift || this.dataset.owner !== "true") return;
  const scope = browserEnvironment(this).draftScope;
  const key = "matie-opened:" + scope;
  const remembered = "matie-gallery:" + scope;
  const current = new URL(location.href);
  const gallery = new URL(this.href("rewards"), location.href);
  for (const field of ["reward", "rewardCategory", "rewardFilter", "rewardCursor"]) gallery.searchParams.delete(field);
  let seen = opened;
  try {
   if (bag) {
    if (opened) localStorage.setItem(key, bag.dataset.returned!);
    else seen = localStorage.getItem(key) === bag.dataset.returned;
   }
   if (current.searchParams.get("travel") === "rewards" && !current.searchParams.has("reward")) {
    const category = current.searchParams.get("rewardCategory") ?? "collection";
    const filter = current.searchParams.get("rewardFilter") ?? "";
    localStorage.setItem(remembered, category + ":" + filter);
   }
   const [category, filter] = (localStorage.getItem(remembered) ?? "").split(":");
   if (["photo","diary","postcard","collection"].includes(category)) gallery.searchParams.set("rewardCategory",category);
   if (category === "collection" && ["lucky-item","specialty","collectible"].includes(filter)) gallery.searchParams.set("rewardFilter",filter);
  } catch { /* The bag remains accessible through the status icon. */ }
  if (bag) bag.hidden = seen;
  const highlight = !seen && bag?.dataset.highlight;
  gift.toggleAttribute("data-highlight-link", Boolean(highlight));
  gift.href = highlight || gallery.href;
 }
 private schedulePoll() {
  this.nextPoll = Date.now() + (this.hasAttribute("data-travel-updating") ? 15000 : 90000);
 }
 private canPoll() {
  const focused = this.contains(document.activeElement);
  return !this.closest("[hidden],[data-personal-panel]") && !document.hidden && !this.preparing && !this.querySelector("dialog[open], .travel-utilities details[open]")
   && (!focused || !!this.querySelector("[data-home-clock]") && !!document.activeElement?.closest(".travel-utilities"));
 }
 private href(panel: TravelPanelName | null, trip?: string) {
  return travelHref({ ...browserEnvironment(this), homeHref: location.href }, panel, trip);
 }
 private cancelRead() { this.loading?.abort(); this.loading = undefined; this.removeAttribute("aria-busy"); }
 private setAddress(href: string, mode: HistoryMode) {
  const url = new URL(href, location.href);
  if (mode !== "restore" && url.href !== location.href) {
   if (mode === "replace") history.replaceState(history.state, "", url);
   else history.pushState(history.state, "", url);
  }
  this.renderedHref = location.href;
  this.dispatchEvent(new CustomEvent("matie:travel-view", { bubbles: true }));
 }
 private focusHome() {
  const opener = this.querySelector<HTMLElement>("[data-open-packing]:not(:disabled)") ?? this.querySelector<HTMLElement>(".travel-utilities a");
  opener?.focus({ preventScroll: true });
 }
 private focusGallery() {
  const back = this.querySelector<HTMLElement>("[data-return-gallery]");
  if (back) back.focus({ preventScroll: true });
  if (this.gallery && this.querySelector(".travel-reward-grid")) {
   const card = this.querySelector<HTMLElement>(`[data-reward-id="${CSS.escape(this.gallery.id)}"]`);
   const panel = this.querySelector(".travel-panel__body");
   if (card && panel) {
    if (this.gallery.top !== undefined) panel.scrollTop = this.gallery.top;
    else card.scrollIntoView?.({ block: "nearest" });
    card.focus({ preventScroll: true });
   }
   this.gallery = undefined;
  } else if (!this.contains(document.activeElement)) {
   const link = this.querySelector<HTMLElement>(".travel-filters [aria-current]") ?? this.querySelector<HTMLElement>(".travel-tabs [aria-current]");
   link?.focus({ preventScroll: true });
  }
 }

 private async prepare(item?: string, request?: DOMStringMap) {
  if (this.preparing || this.dataset.owner !== "true") return;
  this.cancelRead();
  this.querySelector<HTMLElement>("[data-travel-error]")!.hidden = true;
  const button = this.querySelector<HTMLButtonElement>("[data-open-packing]")!;
  const environment = browserEnvironment(this) as TravelEnvironment;
  const packing = !request?.visitId && !item ? this.querySelector<MatiePrepareTrip>("matie-prepare-trip:not([data-character-changed])") : null;
  const dialog = packing?.closest("dialog");
  if (dialog && !environment.preparePath && !this.hasAttribute("data-wallet-changed")) {
   this.setAddress(this.href("prepare"), "push");
   if (!dialog.open) dialog.showModal();
   return;
  }
  this.preparing = true; button.disabled = true;
  const opening = new AbortController();
  const finish = !dialog && !this.querySelector("dialog[open]") ? loadingPanel(this, "Travel", opening) : undefined;
  this.loading = opening;
  try {
   if (environment.preparePath) {
    if (dialog && packing) {
     packing.beginOpening();
     dialog.setAttribute("aria-busy", "true");
     if (!dialog.open) dialog.showModal();
    }
    const state = await browserClient(this).request<TravelState>(environment.preparePath, {}, opening.signal);
    if (opening.signal.aborted || dialog && !dialog.open) return;
    if (packing?.applyOpening(state)) {
     this.querySelector("[data-wallet-coins]")!.textContent = String(state.coins);
     this.removeAttribute("data-wallet-changed");
     this.setAddress(this.href("prepare"), "push");
     return;
    }
   }
   if (opening.signal.aborted) return;
   this.loading = undefined;
   opening.signal.addEventListener("abort", () => this.cancelRead(), { once: true });
   await this.render(this.href("prepare"), "push");
   if (opening.signal.aborted) return;
   if (request?.visitId && request.visitMode) {
    this.querySelector("matie-prepare-trip")?.dispatchEvent(new CustomEvent("matie:visit", {
     detail: { id: request.visitId, label: request.visitName, mode: request.visitMode }
    }));
   }
   if (item) {
    const radio = this.querySelector<HTMLInputElement>(`input[name="luckyItem"][value="${CSS.escape(item)}"]`);
    if (radio?.disabled && radio.hasAttribute("data-expedition-only")) this.querySelector<HTMLButtonElement>('[data-kind="expedition"]')?.click();
    radio?.click();
    radio?.focus({ preventScroll: true });
   }
  } catch (reason) {
   if (!opening.signal.aborted) {
    if (dialog?.open) dialog.close();
    throw reason;
   }
  } finally {
   finish?.();
   dialog?.removeAttribute("aria-busy");
   if (this.loading === opening) this.loading = undefined;
   this.preparing = false; button.disabled = false;
  }
 }

 refreshCharacter() {
  this.querySelector("matie-prepare-trip")?.setAttribute("data-character-changed", "");
  void this.render(this.renderedHref, "restore", "character").catch(reason => this.error(reason));
 }

 async showDeparture(tripId: string) {
  const panel = this.querySelector("matie-prepare-trip")?.closest("dialog");
  await this.render(panel?.open ? this.href("status", tripId) : this.href(null), "replace");
 }

 private async render(href: string, mode: HistoryMode, background?: "poll" | "character", link?: HTMLAnchorElement) {
  this.cancelRead();
  const loading = new AbortController();
  this.loading = loading;
  if (!background) this.setAttribute("aria-busy", "true");
  try {
   const status = this.querySelector<MatieTripStatus>("dialog[open] matie-trip-status");
   const ticket = !background && status?.ticket(href);
   if (status && ticket) {
    const error = this.querySelector<HTMLElement>("[data-panel-error]");
    if (error) error.hidden = true;
    await status.select(ticket, loading.signal);
    if (!loading.signal.aborted && status.isConnected) this.setAddress(href, mode);
    return;
   }
   const rewards = !background && this.querySelector<HTMLElement>("dialog[open] .travel-rewards");
   if (rewards && switchRewardPage(rewards, this.renderedHref, href)) {
    this.setAddress(href, mode);
    this.homecoming();
    this.focusGallery();
    return;
   }
   if (link) {
    link.setAttribute("aria-busy", "true");
    loading.signal.addEventListener("abort", () => link.removeAttribute("aria-busy"), { once: true });
   }
   const pending = link && !this.querySelector("dialog[open]")
    ? loadingPanel(this, new URL(href).searchParams.get("travel") === "rewards" ? "rewards" : "trip", loading) : undefined;
   const fresh = await readRegion(this, href, loading.signal).finally(pending);
   if (loading.signal.aborted || !this.isConnected || (background === "poll" && !this.canPoll())) return;
   // A gallery replaces the panel slot. Keep the closed form only for the same owner
   // and only where opening it checks the latest balance and inventory before departure.
   const environment = browserEnvironment(this) as TravelEnvironment;
   const sameOwner = this.dataset.owner === "true" && fresh.dataset.owner === "true" && browserEnvironment(fresh).draftScope === environment.draftScope;
   if (environment.preparePath && sameOwner
    && fresh.querySelector("[data-open-packing]:not([disabled])") && !fresh.querySelector("matie-prepare-trip")) {
    const idle = this.querySelector("dialog:not([open]) matie-prepare-trip:not([data-character-changed])");
    this.packingPanel ??= idle?.closest<HTMLElement>("matie-travel-panel") ?? undefined;
    this.packingPanel?.removeAttribute("data-open");
   } else this.packingPanel = undefined;
   this.dataset.owner = fresh.dataset.owner;
   this.removeAttribute("data-wallet-changed");
   this.toggleAttribute("data-travel-updating", fresh.hasAttribute("data-travel-updating"));
   this.schedulePoll();
   const paused = this.querySelector('[data-pause-activity]')?.getAttribute("aria-label") === "Resume recent activity";
   // The owner may have reopened settings while a save was refreshing the scene.
   const controls = ".travel-utilities a, .travel-utilities summary";
   const preserve = sameOwner && mode === "restore";
   const menu = preserve && this.querySelector(".travel-utilities details[open]");
   if (menu) fresh.querySelector(".travel-utilities details")?.setAttribute("open", "");
   const focused = preserve ? Array.from(this.querySelectorAll(controls)).indexOf(document.activeElement!) : -1;
   if (!background) this.setAddress(href, mode);
   this.clockStart = Date.now();
   this.replaceChildren(...Array.from(fresh.childNodes));
   this.homecoming();
   if (focused >= 0) this.querySelectorAll<HTMLElement>(controls)[focused]?.focus({ preventScroll: true });
   if (paused) this.querySelector<HTMLButtonElement>("[data-pause-activity]")?.click();
   if (!background) this.focusGallery();
   if (!background && !menu && focused < 0 && !this.querySelector("dialog[open]")) this.focusHome();
  } catch (reason) { if (!loading.signal.aborted) throw reason; }
  finally {
   if (this.loading === loading) {
    this.loading = undefined;
    link?.removeAttribute("aria-busy");
    this.removeAttribute("aria-busy");
   }
  }
 }
}
if (!customElements.get("matie-travel-playground")) customElements.define("matie-travel-playground", MatieTravelPlayground);
