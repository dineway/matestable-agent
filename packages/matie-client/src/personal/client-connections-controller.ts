import { browserClient, showError } from "@matestable/matie-client-sdk/browser/environment";
type NewKey = { id: string; token: string; label: string; scope?: string; expiresAt?: string };
class MatieClientConnections extends HTMLElement {
 private maintenance = this.localName === "matie-maintenance-connections";
 private lifecycle?: AbortController;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const form = this.querySelector("form")!;
  const submit = form.querySelector("button")!;
  const writable = !form.querySelector("input")!.disabled;
  const list = this.querySelector<HTMLElement>("[data-matie-region]")!;
  form.addEventListener("submit", event => {
   event.preventDefault();
   if (!writable || this.busy) return;
   const data = new FormData(form);
   submit.disabled = true;
   void this.run(async () => {
    this.dismiss();
    const label = data.get("label");
    const created = await browserClient(this).request<NewKey>(this.maintenance ? "maintenance/keys" : "connections/keys",
     this.maintenance ? { label } : { label, scope: data.get("scope"), days: Number(data.get("days")) });
    if (signal.aborted) return;
    this.querySelector<HTMLInputElement>("[data-key]")!.value = created.token; this.querySelector<HTMLElement>("[data-new-key]")!.hidden = false; form.reset();
    this.querySelector<HTMLInputElement>("[data-key]")!.dataset.keyId = created.id;
    const item = document.createElement("div"), info = document.createElement("div"), revoke = document.createElement("button");
    item.className = "personal-maintenance-key";
    const title = document.createElement("strong");
    title.textContent = created.label;
    info.append(title);
    if (created.expiresAt) {
     const access = document.createElement("p");
     access.textContent = (created.scope === "taste" ? "Taste" : "Owner") + " · Expires " + new Date(created.expiresAt).toLocaleDateString("en-AU");
     info.append(access);
    }
    const usage = document.createElement("p");
    usage.textContent = "Not used yet";
    info.append(usage);
    revoke.type = "button"; revoke.textContent = "Revoke"; revoke.dataset.revokeKey = created.id;
    item.append(info,revoke); list.prepend(item);
    this.message("Key created.");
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
    if (!window.confirm("Revoke this key? The connected client will lose access.")) return;
    await browserClient(this).request(this.maintenance ? "maintenance/revoke" : "connections/keys/revoke", { id: button.dataset.revokeKey });
    if (this.querySelector<HTMLInputElement>("[data-key]")!.dataset.keyId === button.dataset.revokeKey) this.dismiss();
    button.closest(".personal-maintenance-key")?.remove();
    this.message("Connection revoked.");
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
if (!customElements.get("matie-maintenance-connections")) customElements.define("matie-maintenance-connections", class extends MatieClientConnections {});
if (!customElements.get("matie-client-connections")) customElements.define("matie-client-connections", MatieClientConnections);
