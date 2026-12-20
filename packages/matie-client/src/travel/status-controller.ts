import { localTripTimes } from "./presentation.ts";
import type { TravelTrip } from "@matestable/matie-contracts/travel/types";
import { readData, readRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
import type { MatieTravelMap } from "./map-controller.js";
import "./map-controller.js";
import { remainingTime } from "./presentation.js";

export class MatieTripStatus extends HTMLElement {
 private lifecycle?: AbortController;
 private refreshing?: AbortController;
 private switching?: HTMLAnchorElement;
 private pages = new Map<string, HTMLElement>();
 private nextRead = 0;
 private offset = 0;
 private clock?: { start: number; end: number };

 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController();
  const { signal } = this.lifecycle;
  this.offset = Date.parse(this.dataset.serverTime!) - Date.now();
  this.querySelector("[data-refresh-status]")?.addEventListener("click", () => { void this.refresh(); }, { signal });
  for (const template of this.querySelectorAll<HTMLTemplateElement>("template[data-trip-snapshot]")) {
   const page = template.content.querySelector<HTMLElement>("[data-trip-page]");
   if (page) {
    this.remember(page);
    // Template images are inert. Warm only the first visible Venue cover per nearby ticket.
    const cover = page.querySelector(".travel-venue-image")?.getAttribute("src");
    if (cover && !(window.navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) {
     const image = document.createElement("img");
     image.fetchPriority = "low";
     image.src = cover;
    }
   }
   template.remove();
  }
  const page = this.querySelector<HTMLElement>("[data-trip-page]");
  if (page) this.activate(page);
  const timer = setInterval(this.tick, 1000);
  document.addEventListener("visibilitychange", this.tick, { signal });
  signal.addEventListener("abort", () => clearInterval(timer));
 }

 disconnectedCallback() {
  this.lifecycle?.abort();
  this.refreshing?.abort();
  this.pages.clear();
 }

 private tick = () => {
  if (!this.clock || document.hidden || this.switching) return;
  const { start, end } = this.clock;
  const now = Date.now() + this.offset;
  const progress = Math.max(0, Math.min(1, (now - start) / (end - start)));
  const clock = this.querySelector("time[data-countdown]");
  if (clock) clock.textContent = now < end ? remainingTime(end - now) : "Checking…";
  const bar = this.querySelector("progress");
  if (bar) bar.value = progress;
  const runner = this.querySelector<HTMLElement>(".travel-progress__runner");
  if (runner) runner.style.left = `${progress * 100}%`;
  if (Date.now() >= this.nextRead) void this.refresh();
 };

 private activate(page: HTMLElement) {
  const trip = readData<TravelTrip>(page);
  const now = Date.now() + this.offset;
  this.toggleAttribute("data-running", !trip.completedAt);
  this.clock = undefined;
  if (!trip.completedAt) {
   const start = Date.parse(trip.plan.departedAt), end = Date.parse(trip.plan.returnsAt);
   this.clock = { start, end };
   const dates = trip.plan.stops.flatMap(stop => [stop.arrivalAt, stop.leaveAt]).map(at => Date.parse(at));
   const boundaries = [...dates, end].filter(at => at > now);
   this.nextRead = Math.min(Date.parse(this.dataset.serverTime!) + 15000, ...boundaries) - this.offset;
  }
  this.querySelector<MatieTravelMap>("matie-travel-map")?.update?.(trip, new Date(now).toISOString());
  this.tick();
 }

 // Keep previously opened tickets only for the lifetime of this owner panel.
 private remember(page: HTMLElement) {
  const id = page.dataset.tripPage!;
  this.pages.delete(id);
  this.pages.set(id, page);
  if (this.pages.size > 5) this.pages.delete(this.pages.keys().next().value!);
 }

 ticket(href: string) {
  const url = new URL(href, location.href);
  url.searchParams.sort();
  const tickets = Array.from(this.querySelectorAll<HTMLAnchorElement>(".travel-ticket"));
  return tickets.find((link, index) => {
   const candidate = new URL(link.href);
   if (!index && url.searchParams.get("travel") === "status") candidate.searchParams.set("travel", "status");
   candidate.searchParams.sort();
   return candidate.href === url.href;
  });
 }

 async select(ticket: HTMLAnchorElement, signal: AbortSignal) {
  this.refreshing?.abort();
  this.switching?.removeAttribute("aria-busy");
  this.switching = undefined;
  this.querySelector<HTMLElement>("[data-status-error]")!.hidden = true;
  if (ticket.hasAttribute("aria-current") && !this.querySelector("[data-trip-error]")) { this.tick(); return; }
  const id = new URL(ticket.href).searchParams.get("travel")!;
  const home = this.querySelector<HTMLElement>("[data-live=home]");
  let page = this.pages.get(id);
  if (!page && id !== "status") {
   this.switching = ticket;
   ticket.setAttribute("aria-busy", "true");
   try {
    const fresh = await readRegion(this, ticket.href, signal);
    if (signal.aborted || !this.isConnected) return;
    page = fresh.querySelector<HTMLElement>("[data-trip-page]") ?? undefined;
    if (!page || page.dataset.tripPage !== id) throw new Error("Couldn’t open this trip. Please try again.");
   } finally {
    if (this.switching === ticket) { ticket.removeAttribute("aria-busy"); this.switching = undefined; }
   }
  }
  if (signal.aborted || !this.isConnected) return;
  const current = this.querySelector<HTMLElement>("[data-trip-page]");
  const stage = this.querySelector<HTMLElement>(".travel-journey")!;
  this.querySelector("[data-trip-error]")?.remove();
  this.pages.delete(id);
  if (current) { current.remove(); this.remember(current); }
  this.dataset.tripHref = ticket.href;
  this.querySelector(".travel-ticket[aria-current]")?.removeAttribute("aria-current");
  ticket.setAttribute("aria-current", "page");
  if (home) home.hidden = !!page;
  stage.hidden = !page;
  if (page) {
   stage.prepend(page);
   this.activate(page);
  } else {
   this.clock = undefined;
   this.removeAttribute("data-running");
  }
  ticket.focus({ preventScroll: true });
  ticket.scrollIntoView?.({ block: "nearest", inline: "nearest" });
 }

 async refresh() {
  if (this.refreshing || this.switching) return;
  const reading = this.refreshing = new AbortController();
  this.nextRead = Date.now() + 15000;
  const error = this.querySelector<HTMLElement>("[data-status-error]")!, button = this.querySelector<HTMLButtonElement>("[data-refresh-status]")!;
  error.hidden = true; button.disabled = true;
  try {
   const fresh = await readRegion(this, this.dataset.tripHref, reading.signal);
   if (!this.isConnected || reading.signal.aborted) return;
   const current = this.querySelector<HTMLElement>("[data-trip-page]"), page = fresh.querySelector<HTMLElement>("[data-trip-page]");
   if (current?.dataset.tripPage !== page?.dataset.tripPage || !current || !page) {
    const restoreFocus = document.activeElement === button;
    this.replaceWith(fresh);
    if (restoreFocus) fresh.querySelector<HTMLButtonElement>("[data-refresh-status]")?.focus();
    return;
   }
   const scrolling = this.closest(".travel-panel__body"), scrollTop = scrolling?.scrollTop;
   for (const target of this.querySelectorAll<HTMLElement>("[data-live]")) {
    const next = fresh.querySelector<HTMLElement>(`[data-live="${CSS.escape(target.dataset.live!)}"]`);
    if (!next || target.isEqualNode(next)) continue;
    const opened = Array.from(target.querySelectorAll("details")).map(item => item.open);
    Array.from(next.querySelectorAll("details")).forEach((item, index) => { item.open = opened[index] ?? false; });
    const links = "summary,button,a";
    const focus = [...target.querySelectorAll(links)].indexOf(document.activeElement!);
    const left = target.querySelector(".travel-journeys")?.scrollLeft;
    target.replaceWith(next);
    if (left) next.querySelector(".travel-journeys")!.scrollLeft = left;
    if (focus >= 0) next.querySelectorAll<HTMLElement>(links)[focus]?.focus({ preventScroll: true });
   }
   const home = fresh.querySelector("[data-live=home]");
   if (home && !this.querySelector("[data-live=home]")) this.querySelector(".travel-journey")!.after(home);
   this.dataset.serverTime = fresh.dataset.serverTime!;
   this.offset = Date.parse(this.dataset.serverTime) - Date.now();
   current.querySelector("script")!.replaceWith(page.querySelector("script")!);
   this.activate(current);
   localTripTimes(this);
   if (scrolling && scrollTop !== undefined) scrolling.scrollTop = scrollTop;
  } catch (reason) { if (this.isConnected && !reading.signal.aborted) showError(error, reason); }
  finally { if (this.refreshing === reading) { this.refreshing = undefined; button.disabled = false; } }
 }
}
if (!customElements.get("matie-trip-status")) customElements.define("matie-trip-status", MatieTripStatus);
