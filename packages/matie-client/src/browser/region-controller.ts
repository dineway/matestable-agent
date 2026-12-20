import { browserClient, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";

/** Small server-rendered panels can refresh without a client-side view template. */
export class MatieRegion extends HTMLElement {
 private lifecycle?: AbortController;
 private timer?: ReturnType<typeof setInterval>;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-refresh-region], [data-region-action]") : null;
   if (!button || button.disabled || button.closest("matie-region") !== this) return;
   void this.run(async () => {
    if (button.dataset.regionAction) await browserClient(this).request(button.dataset.regionAction, JSON.parse(button.dataset.payload ?? "{}"));
    await refreshRegion(this.refreshTarget());
   });
  }, { signal });
  const interval = Number(this.dataset.poll);
  let polls = 0;
  if (interval >= 1000) this.timer = setInterval(() => {
   if (++polls > 15) { clearInterval(this.timer); return; }
   const target = this.refreshTarget();
   if (!document.hidden && !target.contains(document.activeElement)) void this.run(() => refreshRegion(target));
  }, interval);
 }
 disconnectedCallback() { this.lifecycle?.abort(); clearInterval(this.timer); }
 private refreshTarget() { return this.dataset.refreshParent ? this.closest<HTMLElement>(`[data-matie-region="${CSS.escape(this.dataset.refreshParent)}"]`) ?? this : this; }
 private async run(action: () => Promise<void>) {
  if (this.busy) return;
  this.busy = true; this.setAttribute("aria-busy", "true");
  const error = this.querySelector<HTMLElement>(":scope > [data-region-error]")!;
  error.hidden = true;
  try { await action(); } catch (reason) { showError(error, reason); }
  finally { this.busy = false; this.removeAttribute("aria-busy"); }
 }
}
if (!customElements.get("matie-region")) customElements.define("matie-region", MatieRegion);
