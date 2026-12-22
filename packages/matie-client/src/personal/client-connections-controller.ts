import { browserClient, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
class MatieClientConnections extends HTMLElement {
 private lifecycle?: AbortController;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const form = this.querySelector("form")!;
  const submit = form.querySelector("button")!;
  const writable = !form.querySelector("input")!.disabled;
  form.addEventListener("submit", event => {
   event.preventDefault();
   if (!writable || this.busy) return;
   const data = new FormData(form);
   submit.disabled = true;
   void this.run(async () => {
    this.dismiss(); const created = await browserClient(this).request<{ token: string }>("connections/keys", { label: data.get("label"), scope: data.get("scope"), days: Number(data.get("days")) });
    this.querySelector<HTMLInputElement>("[data-key]")!.value = created.token; this.querySelector<HTMLElement>("[data-new-key]")!.hidden = false; form.reset();
    await refreshRegion(this.querySelector<HTMLElement>('[data-matie-region="client-key-list"]')!);
   }).finally(() => { if (!signal.aborted) submit.disabled = false; });
  }, { signal });
  submit.disabled = !writable || this.busy;
  signal.addEventListener("abort", () => { submit.disabled = true; });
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
    await browserClient(this).request("connections/keys/revoke", { id: button.dataset.revokeKey }); this.dismiss(); this.message("Connection revoked.");
    await refreshRegion(this.querySelector<HTMLElement>('[data-matie-region="client-key-list"]')!);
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
if (!customElements.get("matie-client-connections")) customElements.define("matie-client-connections", MatieClientConnections);
