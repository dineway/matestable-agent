import { browserClient, browserEnvironment, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
import { cabinetHref, type TasteEnvironment } from "./environment.js";

export class MatieTasteOverview extends HTMLElement {
 private lifecycle?: AbortController;
 private polling?: ReturnType<typeof setInterval>;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const form = this.querySelector<HTMLFormElement>("[data-cabinet-form]")!;
  const add = this.querySelector<HTMLButtonElement>("[data-add-cabinet]")!;
  const showForm = (show: boolean) => { form.hidden = !show; add.hidden = show; if (show) form.querySelector("input")?.focus(); };
  this.addEventListener("click", event => {
   if (event.target instanceof Element && event.target.closest(".taste-review-update")) {
    const details = this.querySelector<HTMLDetailsElement>(".taste-update-status details");
    if (details) {
     details.open = true;
     details.querySelector("summary")?.focus({ preventScroll: true });
    }
   }
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || button.disabled) return;
   if (button.hasAttribute("data-add-cabinet")) showForm(true);
   if (button.hasAttribute("data-cancel-cabinet")) showForm(false);
   if (button.hasAttribute("data-retry-taste") || button.hasAttribute("data-retry-learning")) void this.run(async () => {
    await browserClient(this).request("taste", button.hasAttribute("data-retry-learning") ? { learning: true } : { retry: true });
    await refreshRegion(this);
   });
  }, { signal });
  form.addEventListener("submit", event => {
   event.preventDefault();
   const name = new FormData(form).get("name");
   void this.run(async () => {
    const cabinet = await browserClient(this).request<{ id: string }>("taste/cabinets", { name });
    const href = cabinetHref(browserEnvironment(this) as TasteEnvironment, cabinet.id);
    if (this.dispatchEvent(new CustomEvent("matie:open-cabinet", {bubbles:true,cancelable:true,detail:href}))) location.assign(href);
   });
  }, { signal });
  if (this.dataset.pending) this.polling = setInterval(() => {
   if (!document.hidden && form.hidden && !this.contains(document.activeElement)) void this.run(() => refreshRegion(this));
  }, 5000);
 }
 disconnectedCallback() { this.lifecycle?.abort(); clearInterval(this.polling); }
 private async run(operation: () => Promise<void>) {
  if (this.busy) return;
  this.busy = true; this.setAttribute("aria-busy", "true");
  const error = this.querySelector<HTMLElement>("[data-overview-error]")!; error.hidden = true;
  try { await operation(); } catch (reason) { showError(error, reason); }
  finally { this.busy = false; this.removeAttribute("aria-busy"); }
 }
}
if (!customElements.get("matie-taste-overview")) customElements.define("matie-taste-overview", MatieTasteOverview);
