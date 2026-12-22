import { browserClient, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
class MatieMaintenanceConnections extends HTMLElement {
 private lifecycle?: AbortController;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const form = this.querySelector("form")!;
  form.addEventListener("submit", event => {
   event.preventDefault(); const label = new FormData(form).get("label");
   void this.run(async () => {
    this.dismiss(); const created = await browserClient(this).request<{ token: string }>("maintenance/keys", { label });
    this.querySelector<HTMLInputElement>("[data-key]")!.value = created.token; this.querySelector<HTMLElement>("[data-new-key]")!.hidden = false; form.reset();
    await refreshRegion(this.querySelector<HTMLElement>('[data-matie-region="maintenance-key-list"]')!);
   });
  }, { signal });
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || button.disabled) return;
   if (button.hasAttribute("data-dismiss-key")) this.dismiss();
   if (button.hasAttribute("data-copy-key")) void this.run(async () => {
    const input = this.querySelector<HTMLInputElement>("[data-key]")!;
    try { await navigator.clipboard.writeText(input.value); this.message("Key copied. Save it in your client’s secure settings."); }
    catch { input.select(); this.message("Select the key and copy it into your client’s secure settings."); }
   });
   if (button.dataset.revokeKey) void this.run(async () => {
    await browserClient(this).request("maintenance/revoke", { id: button.dataset.revokeKey }); this.dismiss(); this.message("Connection revoked.");
    await refreshRegion(this.querySelector<HTMLElement>('[data-matie-region="maintenance-key-list"]')!);
   });
  }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); this.dismiss(); }
 private dismiss() { this.querySelector<HTMLInputElement>("[data-key]")!.value = ""; this.querySelector<HTMLElement>("[data-new-key]")!.hidden = true; }
 private message(text: string) { this.querySelector("[data-maintenance-status]")!.textContent = text; }
 private async run(operation: () => Promise<void>) {
  if (this.busy) return; this.busy = true; this.setAttribute("aria-busy", "true");
  const error = this.querySelector<HTMLElement>("[data-maintenance-error]")!; error.hidden = true;
  try { await operation(); } catch (reason) { showError(error, reason); }
  finally { this.busy = false; this.removeAttribute("aria-busy"); }
 }
}
if (!customElements.get("matie-maintenance-connections")) customElements.define("matie-maintenance-connections", MatieMaintenanceConnections);
