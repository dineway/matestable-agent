import type { TasteDocument, TasteField } from "@matestable/matie-contracts/taste-ui";
import { browserClient, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
import { flushTasteFields } from "./environment.js";
import { watchTasteUpdates } from "./watch-updates.js";
import type { MatieTasteField } from "./field-controller.js";

export class MatieTasteDocument extends HTMLElement {
 private lifecycle?: AbortController;
 private busy = false;
 private removing?: TasteField;

 private fields() { return Array.from(this.querySelectorAll<MatieTasteField>("matie-taste-field")); }
 private error() { return this.querySelector<HTMLElement>("[data-document-error]")!; }
 private dialog() { return this.querySelector<HTMLDialogElement>("[data-remove-dialog]")!; }

 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.addEventListener("click", event => { void this.handleClick(event); }, { signal });
  this.addEventListener("submit", event => {
   if (!(event.target instanceof HTMLFormElement) || !event.target.matches("[data-add-field]")) return;
   event.preventDefault(); const label = new FormData(event.target).get("label");
   void this.run(async () => {
    if (!await flushTasteFields(this)) return;
    await browserClient(this).request("taste/field/add", { cabinet: this.dataset.cabinet, label });
    await refreshRegion(this);
   });
  }, { signal });
  this.addEventListener("matie:document-saved", event => {
   const document = (event as CustomEvent<TasteDocument>).detail;
   for (const field of this.fields()) field.reconcile(document.fields.find(item => item.id === field.field.id));
  }, { signal });
  this.addEventListener("matie:remove-field", event => {
   this.removing = (event as CustomEvent<TasteField>).detail;
   this.querySelector("[data-remove-label]")!.textContent = this.removing.label;
   this.querySelector<HTMLElement>("[data-remove-error]")!.hidden = true;
   this.dialog().showModal();
  }, { signal });
  this.addEventListener("matie:refresh-document", () => { void this.run(async () => { if (await flushTasteFields(this)) await refreshRegion(this); }); }, { signal });
  window.addEventListener("matie:taste-saved", () => { void this.reload(); }, { signal });
  watchTasteUpdates(this, signal, () => !this.busy && this.canRefresh());
 }

 disconnectedCallback() { this.lifecycle?.abort(); }

 private canRefresh() {
  return !this.fields().some(field => field.dirty) && !this.querySelector("[data-add-field]:not([hidden]), dialog[open]") && !this.contains(document.activeElement);
 }

 private async run(operation: () => Promise<void>, errorTarget = this.error()) {
  if (this.busy) return;
  this.busy = true; this.setAttribute("aria-busy", "true"); errorTarget.hidden = true;
  try { await operation(); } catch (reason) { showError(errorTarget, reason); }
  finally { this.busy = false; this.removeAttribute("aria-busy"); }
 }

 private async reload() {
  await this.run(async () => {
   const next = await browserClient(this).getDocument(this.dataset.cabinet!);
   if (!this.isConnected) return;
   for (const field of this.fields()) field.reconcile(next.fields.find(item => item.id === field.field.id));
   if (this.canRefresh()) await refreshRegion(this, () => this.canRefresh());
  });
 }

 private async handleClick(event: MouseEvent) {
  const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>(".taste-field-shortcuts a");
  if (link) {
   const field = this.querySelector<HTMLElement>("#" + CSS.escape(link.hash.slice(1)));
   if (!field) return;
   event.preventDefault();
   this.querySelector<HTMLDetailsElement>(".taste-field-index")!.open = false;
   field.scrollIntoView({ block: "start" });
   field.querySelector<HTMLElement>("[data-field-input], [data-tag-input]")?.focus({ preventScroll: true });
   return;
  }
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
  if (!button || button.disabled) return;
  const form = this.querySelector<HTMLFormElement>("[data-add-field]");
  if (button.hasAttribute("data-add-note") && form) { form.hidden = false; button.hidden = true; form.querySelector("input")?.focus(); return; }
  if (button.hasAttribute("data-cancel-field") && form) { form.hidden = true; this.querySelector<HTMLElement>("[data-add-note]")!.hidden = false; return; }
  if (button.hasAttribute("data-keep-field")) { this.dialog().close(); this.removing = undefined; return; }
  if (button.hasAttribute("data-confirm-remove") && this.removing) {
   const target = this.fields().find(field => field.field.id === this.removing!.id);
   await this.run(async () => {
    if (!await flushTasteFields(this)) { this.dialog().close(); this.removing = undefined; return; }
    const field = target?.field ?? this.removing!;
    await browserClient(this).request("taste/field/remove", { cabinet: this.dataset.cabinet, field: field.id, version: field.version });
    this.dialog().close(); target?.reconcile(undefined); await refreshRegion(this);
   }, this.querySelector<HTMLElement>("[data-remove-error]")!);
  }
 }
}

if (!customElements.get("matie-taste-document")) customElements.define("matie-taste-document", MatieTasteDocument);
