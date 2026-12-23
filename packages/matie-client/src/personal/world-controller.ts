import { cityDirectory, fillCities } from "./city-options.js";
import type { PersonalGameState } from "@matestable/matie-contracts/travel/personal-game";
import { browserClient, browserEnvironment, errorMessage, readData, navigateMatie } from "@matestable/matie-client-sdk/browser/environment";
import { recoverDraft, sameDraftShape, protectTabDraft, type Draft } from "../browser/drafts.js";
class MatieWorldSettings extends HTMLElement {
 private lifecycle?: AbortController;
 private draft!: Draft<PersonalGameState["config"]>;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const config = readData<PersonalGameState["config"]>(this, ":scope > script[data-world-config]");
  this.draft = recoverDraft(browserEnvironment(this).draftScope, "personal-world", config, (value): value is PersonalGameState["config"] => {
   return !!value && typeof value === "object" && sameDraftShape({ ...value, city: null }, { ...config, city: null }) && "city" in value && (value.city === null || typeof value.city === "string");
  }); this.fill();
  if (this.hasAttribute("data-load-cities")) void this.loadCities(signal);
  let savedConfig = JSON.stringify(config);
  protectTabDraft(this.draft, () => JSON.stringify(this.draft.value) !== savedConfig, signal);
  const form = this.querySelector("form")!;
  form.addEventListener("change", () => { this.message("Unsaved"); this.draft.save({ ...this.draft.value, city: this.querySelector("select")!.value || null, showcase: this.querySelector<HTMLInputElement>("[name=showcase]")!.checked }); this.fill(); }, { signal });
  form.addEventListener("submit", event => { event.preventDefault(); void this.run(async () => {
   const saved = await browserClient(this).request<PersonalGameState["config"]>("travel/config", this.draft.value);
   savedConfig = JSON.stringify(saved); this.draft.save(saved); this.draft.clear(); this.message("World settings saved.");
   this.fill();
   if (this.dispatchEvent(new CustomEvent("matie:world-saved", { bubbles:true, cancelable:true, detail:saved }))) {
    const url = new URL(location.href); url.searchParams.delete("worldSettings"); url.hash = ""; await navigateMatie(this, url.href);
   }
  }); }, { signal });
  this.querySelector("[data-reload-world]")?.addEventListener("click", () => { void this.run(async () => {
   const state = await browserClient(this).request<PersonalGameState>("travel/state"); savedConfig = JSON.stringify(state.config); this.draft.save(state.config); this.draft.clear(); this.fill(); this.message("Loaded the saved world settings.");
  }); }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
 private async loadCities(signal: AbortSignal) {
  const select = this.querySelector("select")!;
  select.setAttribute("aria-busy", "true");
  try {
   const cities = await cityDirectory(this,"travel/cities");
   if (!signal.aborted) fillCities(select, cities, this.draft.value.city ?? "");
  } catch (reason) {
   if (signal.aborted) return;
   const error = this.querySelector<HTMLElement>("[data-city-error]")!;
   error.querySelector("span")!.textContent = errorMessage(reason) + " The saved city list is available. Travel needs the live directory.";
   error.hidden = false;
  } finally { select.removeAttribute("aria-busy"); }
 }
 private fill() {
  this.querySelector("select")!.value = this.draft.value.city ?? "";
  this.querySelector<HTMLInputElement>("[name=showcase]")!.checked = this.draft.value.showcase;
  this.querySelector<HTMLButtonElement>("[data-save-world]")!.disabled = this.busy || !this.draft.value.city;
 }
 private message(text: string) { this.querySelector("[data-world-status]")!.textContent = text; }
 private async run(operation: () => Promise<void>) {
  if (this.busy) return; this.busy = true; this.message("Working…");
  const controls = Array.from(this.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input,select,button")); controls.forEach(input => { input.disabled = true; });
  try { await operation(); } catch (reason) { this.message(errorMessage(reason)); }
  finally { this.busy = false; controls.forEach(input => { input.disabled = false; }); this.fill(); }
 }
}
if (!customElements.get("matie-world-settings")) customElements.define("matie-world-settings", MatieWorldSettings);
