import { readMatieImage } from "@matestable/matie-client-sdk/browser/environment";

export class MatieTravelPanel extends HTMLElement {
  // A private thumbnail and its full view use the same bytes, only while this dialog is open.
  private pictures = new Map<string, Promise<Blob>>();
  picture(src: string) {
   const cached = this.pictures.get(src);
   if (cached) return cached;
   const loading = readMatieImage(this, src, this.lifecycle?.signal);
   this.pictures.set(src, loading);
   if (this.pictures.size > 4) this.pictures.delete(this.pictures.keys().next().value!);
   loading.catch(() => { if (this.pictures.get(src) === loading) this.pictures.delete(src); });
   return loading;
  }
  forgetPicture(src: string) { this.pictures.delete(src); }

  private lifecycle?: AbortController;
  connectedCallback() {
   this.lifecycle?.abort(); this.lifecycle = new AbortController();
   const dialog = this.querySelector("dialog")!;
   this.querySelector("[data-close-panel]")?.addEventListener("click", () => dialog.close(), { signal: this.lifecycle.signal });
   dialog.addEventListener("close", () => {
    this.pictures.clear();
    this.dispatchEvent(new CustomEvent("matie:panel-closed", { bubbles: true, detail: dialog.id }));
   }, { signal: this.lifecycle.signal });
   if (this.hasAttribute("data-open")) {
    const parent = this.parentElement?.closest("dialog");
    if (parent && !parent.open) parent.showModal();
    if (!dialog.open) dialog.showModal();
   }
  }
  disconnectedCallback() { this.lifecycle?.abort(); this.pictures.clear(); }
 }
 if (!customElements.get("matie-travel-panel")) customElements.define("matie-travel-panel", MatieTravelPanel);
