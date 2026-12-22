import type { TravelBag, TravelOptions, TravelState } from "@matestable/matie-contracts/travel/types";
import { bagCost, defaultTravelWish, luckyItem, travelWishIntent, tripRadius } from "@matestable/matie-contracts/travel/catalog";
import { browserClient, browserEnvironment, readData, showError, navigateMatie } from "@matestable/matie-client-sdk/browser/environment";
import { budgetOptions, chooseWish, packingHint, packingState, wishSummary } from "./packing.js";
import { recoverDraft, sameDraftShape, type Draft } from "../browser/drafts.js";
import { travelHref, type TravelEnvironment } from "./native-environment.js";
import type { MatieTravelPlayground } from "./playground-controller.ts";

type PackingState = ReturnType<typeof packingState>;
type PackingDraft = { visitName?: string; bag: TravelBag; wishes: Record<string, string>; requestKey: string };
export class MatiePrepareTrip extends HTMLElement {
 private checking = false;
 private lifecycle?: AbortController;
 private state!: PackingState;
 private draft!: Draft<PackingDraft>;
 private busy = false;
 private catalogueOpen = false;
 private ranges: TravelOptions["ranges"] = {};
 private photosAvailable?: boolean;
 private checked = new Set<string>();
 private options?: AbortController;
 private previewTimer?: ReturnType<typeof setTimeout>;
 private inspected?: string;
 private startedTrip?: string;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const { state, bag } = readData<{ state: PackingState; bag: TravelBag }>(this); this.state = state;
  const initial = { bag, wishes: { ordinary: bag.wish }, requestKey: "" };
  this.draft = recoverDraft<PackingDraft>(browserEnvironment(this).draftScope, "travel-packing", initial, (value): value is PackingDraft => sameDraftShape(value, initial));
  if (!this.draft.value.requestKey && this.draft.value.bag.wish === "Find a welcoming local spot for a short food adventure." && !state.suggestedWish) {
   this.change({ wish: "" });
  } else this.fill();
  const dialog = this.closest("dialog");
  // Let a diary or dish-book visit fill the bag before requesting its ranges.
  if (dialog?.open || this.closest("matie-travel-panel[data-open]")) setTimeout(() => void this.loadOptions(), 0);
  dialog?.addEventListener("toggle", () => { if (dialog.open) void this.loadOptions(); }, { signal });
  this.addEventListener("matie:visit", event => {
   if (this.busy || this.startedTrip) return;
   const { mode, id, label } = (event as CustomEvent).detail;
   if (!id || !["again","similar","takeaway"].includes(mode)) return;
   this.change({ kind: "ordinary", followUp: { venueId: id, mode },
    ...(luckyItem(this.draft.value.bag.luckyItem)?.expeditionOnly ? { luckyItem:"pocket-compass" } : {}) }, label);
  }, { signal });
  this.addEventListener("click", event => {
   if (this.busy || this.startedTrip || !(event.target instanceof Element)) return;
   if (event.target.closest("[data-clear-visit]")) { this.change({ followUp: undefined }); return; }
   const wish = event.target.closest<HTMLElement>("[data-wish]")?.dataset.wish;
   if (wish) { this.change({ wish: chooseWish(this.draft.value.bag.wish, wish) }); return; }
   if (event.target.closest("[data-catalogue]")) {
    this.catalogueOpen = !this.catalogueOpen;
    this.inspected = undefined;
    this.fill();
    return;
   }
   const inspect = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-inspect]") : null;
   if (inspect?.dataset.inspect && !this.busy) {
    this.inspected = inspect.dataset.inspect;
    this.describeItem(this.inspected);
    this.querySelector(".travel-item-hint")?.scrollIntoView?.({ block: "nearest" });
    return;
   }
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-kind]") : null;
   if (!button || button.disabled || this.busy || this.startedTrip) return;
   const kind = button.dataset.kind as TravelBag["kind"];
   if (kind === "expedition" && !this.state.canExpedition) return;
   this.change({ kind, ...(kind === "ordinary" && luckyItem(this.draft.value.bag.luckyItem)?.expeditionOnly ? { luckyItem: "pocket-compass" } : {}) });
  }, { signal });
  this.addEventListener("input", event => {
   const input = event.target;
   if (this.busy || this.startedTrip || !(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
   if (input.name === "wish") this.change({ wish: input.value });
   else if (input instanceof HTMLInputElement && input.type === "radio" && input.checked) this.change({ [input.name]: ["food", "budget"].includes(input.name) ? Number(input.value) : input.value });
  }, { signal });
  this.querySelector("form")!.addEventListener("submit", event => { event.preventDefault(); void this.depart(); }, { signal });
 }
 disconnectedCallback() { clearTimeout(this.previewTimer); this.options?.abort(); this.lifecycle?.abort(); }
 beginOpening() {
  this.checking = true;
  this.options?.abort();
  this.options = new AbortController();
  this.checked.clear();
  this.fill();
 }
 applyOpening(state: TravelState) {
  if (this.hasAttribute("data-character-changed") || !state?.owner || state.status !== "at-home" || state.activeTrip || state.unavailableReason || typeof state.coins !== "number" || this.startedTrip) return false;
  const fresh = packingState(state);
  if (JSON.stringify({ ...this.state, coins: fresh.coins }) !== JSON.stringify(fresh)) return false;
  this.state = fresh;
  this.checking = false;
  this.querySelector("[data-packing-coins]")!.textContent = state.coins + " coins";
  this.fill();
  return true;
 }
 private get theme() {
  const { bag } = this.draft.value;
  return bag.kind === "ordinary" ? "ordinary" : bag.theme;
 }
 private get filters() {
  const { followUp, wish } = this.draft.value.bag;
  return { theme: this.theme, avoid: travelWishIntent(wish).avoid, followUp };
 }
 private get rangeKey() { return JSON.stringify(this.filters); }
 private async loadOptions() {
  const filters = this.filters, { theme } = filters, key = this.rangeKey;
  if (!this.isConnected || this.checked.has(key) || this.state.activeTrip || this.state.unavailableReason) return;
  this.checked.add(key);
  const signal = this.options?.signal ?? this.lifecycle!.signal;
  try {
   const filtered = filters.followUp || filters.avoid.length;
   const path = filtered ? "travel/options/" : "travel/options/?theme=" + encodeURIComponent(theme);
   const data = await browserClient(this).request<TravelOptions>(path, filtered ? filters : undefined, signal);
   if (signal.aborted || !data.ranges?.[theme]) return;
   this.ranges[key] = data.ranges[theme];
   this.photosAvailable = data.photosAvailable;
   const snack = this.querySelector<HTMLElement>("[data-snack]")!;
   snack.hidden = !data.snack;
   snack.querySelector("span")!.textContent = data.snack ? "Packed from Takeaway · " + data.snack : "";
   if (key !== this.rangeKey || this.busy || this.startedTrip) return;
   const { cheaper } = budgetOptions(this.draft.value.bag, this.ranges[key]);
   if (cheaper && !this.draft.value.requestKey && !this.draft.restored) this.change({ budget: cheaper.budget });
   else this.fill();
  } catch {
   // Older hosts can still check the selected range when the player confirms.
   if (!signal.aborted) this.checked.delete(key);
  }
 }
 private describeItem(id: string) {
  const item = luckyItem(id);
  if (!item) return;
  const owned = this.state.ownedItems?.includes(item.id);
  const hint = this.querySelector<HTMLElement>(".travel-item-hint")!;
  if (hint.dataset.itemId !== id) hint.querySelector("details")!.open = false;
  hint.dataset.itemId = id;
  hint.querySelector("img")!.src = `/images/matie/travel/${item.id}.webp`;
  hint.querySelector("[data-item-title]")!.textContent = (id !== this.draft.value.bag.luckyItem ? "Preview · " : "") + item.name;
  const range = this.ranges[this.rangeKey]?.find(r => r.budget === this.draft.value.bag.budget);
  hint.querySelector("[data-item-effect]")!.textContent = id === "pocket-camera" && this.photosAvailable === false
   ? "Photos are off in this world." : packingHint(id, range, this.draft.value.bag.followUp);
  hint.querySelector("[data-item-detail]")!.textContent = item.effect + ". " + item.detail;
  hint.querySelector("[data-item-unlock]")!.textContent = !owned
   ? item.id === "warm-thermos" ? `Yours after ${this.state.rules.expeditionUnlockTrips} ordinary trips.` : item.unlock
   : item.expeditionOnly && this.draft.value.bag.kind !== "expedition" ? "For grand expeditions only" : "";
  for (const slot of this.querySelectorAll<HTMLElement>("[data-item]")) slot.toggleAttribute("data-inspecting", slot.dataset.item === id && id !== this.draft.value.bag.luckyItem);
 }
 private change(update: Partial<TravelBag>, visitName?: string) {
  const previousKey = this.rangeKey;
  const previous = this.draft.value, bag = { ...previous.bag, ...update }, wishes = { ...previous.wishes };
  if (bag.kind === "expedition") delete bag.followUp;
  const key = bag.kind === "ordinary" ? "ordinary" : bag.theme;
  this.inspected = undefined;
  if (update.kind || update.theme) bag.wish = wishes[key] ?? "";
  if (update.wish !== undefined) wishes[key] = update.wish;
  this.draft.save({ bag, wishes, visitName: bag.followUp ? visitName ?? previous.visitName : undefined, requestKey: JSON.stringify(bag) === JSON.stringify(previous.bag) ? previous.requestKey : "" }); this.fill();
  if (previousKey !== this.rangeKey) {
   clearTimeout(this.previewTimer);
   if (update.wish !== undefined) this.previewTimer = setTimeout(() => void this.loadOptions(), 250);
   else void this.loadOptions();
  }
 }
 private duration(food: number, short = false) {
  const rules = this.state.rules, hours = food * rules.expeditionHoursPerFood, days = hours % 24 === 0;
  const ordinary = this.draft.value.bag.kind === "ordinary", value = ordinary ? food * rules.ordinaryMinutesPerFood : days ? hours / 24 : hours;
  const unit = ordinary ? "minutes" : days ? "days" : "hours";
  const label = short && ordinary ? "min" : short && unit === "hours" ? "hr" : value === 1 ? unit.slice(0, -1) : unit;
  return `${Number(value.toFixed(2))} ${label}`;
 }
 private fill() {
  const bag = this.draft.value.bag, expedition = bag.kind === "expedition", cost = bagCost(bag, this.state.rules);
  const plan = this.querySelector<HTMLElement>("[data-visit]")!;
  plan.hidden = !bag.followUp;
  plan.querySelector("span")!.textContent = bag.followUp ? (bag.followUp.mode === "takeaway" ? "From our bag to " : bag.followUp.mode === "again" ? "Back to " : "Somewhere like ") + (this.draft.value.visitName ?? "my last stop") : "";
  const budget = budgetOptions(bag, this.ranges[this.rangeKey]);
  const catalogue = this.querySelector<HTMLButtonElement>("[data-catalogue]")!;
  catalogue.setAttribute("aria-expanded", String(this.catalogueOpen));
  catalogue.textContent = this.catalogueOpen ? "Show available items" : "See all lucky items";
  catalogue.hidden = this.state.ownedItems?.length === this.querySelectorAll("[data-item]").length && expedition;
  this.querySelector("fieldset")!.disabled = this.busy || Boolean(this.startedTrip);
  for (const input of this.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
   input.checked = String(bag[input.name as keyof TravelBag]) === input.value;
   if (input.name === "budget") {
    input.disabled = Boolean(budget.useful && !budget.useful.some(r => r.budget === Number(input.value)));
    input.closest("label")?.toggleAttribute("data-unavailable", input.disabled);
   }
   if (input.name === "luckyItem") {
    input.disabled = input.dataset.owned !== "true" || input.hasAttribute("data-expedition-only") && !expedition;
    input.closest<HTMLElement>(".travel-gear")!.hidden = !this.catalogueOpen && input.disabled;
    input.closest(".travel-gear")!.querySelector<HTMLButtonElement>("[data-inspect]")!.hidden = !input.disabled;
   }
  }
  const textarea = this.querySelector("textarea")!;
  textarea.placeholder = defaultTravelWish(bag.kind, bag.theme);
  if (textarea.value !== bag.wish) textarea.value = bag.wish;
  for (const chip of this.querySelectorAll<HTMLButtonElement>("[data-wish]")) chip.setAttribute("aria-pressed", String(bag.wish.split(",").some(s => s.trim() === chip.dataset.wish)));
  this.querySelector("[data-wish-match]")!.textContent = wishSummary(bag.wish);
  const notice = this.querySelector<HTMLElement>("[data-range-notice]")!;
  notice.hidden = !budget.blocked || Boolean(this.draft.value.requestKey || this.startedTrip);
  notice.textContent = notice.hidden ? "" : budget.hint;
  this.querySelector("[data-range-info]")!.textContent = notice.hidden ? budget.hint : "";
  this.querySelector<HTMLElement>("[data-photo-setup]")!.hidden = this.photosAvailable !== false;
  this.querySelector("[data-trip-outlook]")!.textContent = expedition ? "We’ll check the whole route home before spending any coins." :
   ["One quick stop and a little clue.", "A story about the meal and a diary to keep.", "Time to linger, with an idea for our next outing."][bag.food - 1];
  for (const item of this.querySelectorAll<HTMLElement>("[data-food-name]")) {
   const n = Number(item.dataset.foodName);
   item.textContent = expedition ? "Up to " + (n + 1) + " stops" : ["A quick stop", "A meal", "Linger"][n - 1];
  }
  for (const button of this.querySelectorAll<HTMLButtonElement>("[data-kind]")) button.setAttribute("aria-pressed", String(button.dataset.kind === bag.kind));
  for (const item of this.querySelectorAll<HTMLElement>("[data-food-duration]")) item.textContent = this.duration(Number(item.dataset.foodDuration), true);
  this.querySelector("[data-travel-radius]")!.textContent = String(tripRadius(bag));
  this.querySelector<HTMLElement>("[data-expedition-themes]")!.hidden = !expedition;
  this.querySelector("[data-bag-cost]")!.textContent = String(cost);
  this.querySelector("[data-bag-duration]")!.textContent = this.duration(bag.food);
  this.describeItem(this.inspected ?? bag.luckyItem);
  if (document.activeElement instanceof HTMLInputElement && document.activeElement.name === "luckyItem") {
   this.querySelector(".travel-item-hint")?.scrollIntoView?.({ block: "nearest" });
  }
  this.querySelector("[data-bag-left]")!.textContent = cost <= (this.state.coins ?? 0) ? `${(this.state.coins ?? 0) - cost} coins left` : "";
  const objects = this.querySelectorAll<HTMLImageElement>(".travel-packed__objects img");
  [`food-${bag.food}`, bag.luckyItem].forEach((art, index) => {
   const src = `/images/matie/travel/${art}.webp`;
   if (objects[index].getAttribute("src") === src) return;
   objects[index].src = src;
   this.querySelectorAll<HTMLImageElement>(".travel-stow img")[index].src = src;
   if (window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches)
    objects[index].animate?.([{ transform: "translateY(-12px) rotate(12deg)" }, { transform: "none" }], { duration: 240, easing: "ease-out" });
  });
  this.querySelector<HTMLElement>("[data-insufficient-coins]")!.hidden = cost <= (this.state.coins ?? 0);
  this.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled = this.checking || this.busy || budget.blocked && !this.draft.value.requestKey && !this.startedTrip || !!this.state.unavailableReason || this.state.activeTrip || cost > (this.state.coins ?? 0) || expedition && !this.state.canExpedition;
  this.querySelector("[data-depart-label]")!.textContent = this.checking ? "Checking supplies…" : this.busy ? this.startedTrip ? "Opening trip…" : "Finding a route…" : this.startedTrip ? "View trip status" : "Let's go";
  this.querySelector<HTMLElement>("[data-departure]")!.hidden = !this.busy;
  this.toggleAttribute("data-departing", this.busy);
 }
 private async depart() {
  if (this.busy || this.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled) return;
  const playground = this.closest<MatieTravelPlayground>("matie-travel-playground");
  if (!this.startedTrip) this.draft.save({ ...this.draft.value, requestKey: this.draft.value.requestKey || crypto.randomUUID() });
  this.busy = true; this.fill(); const error = this.querySelector<HTMLElement>("[data-depart-error]")!; error.hidden = true;
  try {
   if (!this.startedTrip) {
    const result = await browserClient(this).request<{ tripId: string; state: TravelState }>("travel/start/", { ...this.draft.value.bag, requestKey: this.draft.value.requestKey });
    this.startedTrip = result.tripId; this.draft.clear();
    this.querySelector("[data-departure-title]")!.textContent = `${this.state.name} is off!`;
    this.querySelector("[data-departure-note]")!.textContent = result.state?.activeTrip?.plan.stops[0]?.venue.name ?? "Opening your saved route…";
    this.fill();
   }
   if (!this.isConnected) return;
   if (playground) await playground.showDeparture(this.startedTrip);
   else await navigateMatie(this, travelHref(browserEnvironment(this) as TravelEnvironment, "status", this.startedTrip));
  } catch (reason) { showError(error, this.startedTrip ? new Error("Your trip has started. Select View trip status to try opening it again.") : reason); }
  finally { this.busy = false; this.fill(); }
 }
}
if (!customElements.get("matie-prepare-trip")) customElements.define("matie-prepare-trip", MatiePrepareTrip);
