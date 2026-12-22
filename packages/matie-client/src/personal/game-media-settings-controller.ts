import type { GameMediaSettings } from "@matestable/matie-contracts/travel/media";
import { browserClient, browserEnvironment, readData, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
import { recoverDraft, type Draft } from "../browser/drafts.js";
class MatieGameMediaSettings extends HTMLElement {
 private lifecycle?: AbortController;
 private busy = false;
 private draft?: Draft<GameMediaSettings>;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const form = this.querySelector("form");
  if (form) {
   const baseline = readData<GameMediaSettings>(this);
   this.draft = recoverDraft(browserEnvironment(this).draftScope, "personal-game-image", baseline, (value): value is GameMediaSettings => {
    if (!value || typeof value !== "object" || !("version" in value) || typeof value.version !== "number" || !("image" in value)) return false;
    return value.image === null || !!value.image && typeof value.image === "object" && "model" in value.image && typeof value.image.model === "string" && "baseUrl" in value.image && typeof value.image.baseUrl === "string";
   });
   this.fill();
   form.addEventListener("input", () => {
    const enabled = form.querySelector<HTMLInputElement>("[name=enabled]")!.checked;
    this.draft!.save({ ...this.draft!.value, image: enabled ? { baseUrl: form.querySelector<HTMLInputElement>("[name=baseUrl]")!.value, model: form.querySelector<HTMLInputElement>("[name=model]")!.value } : null });
    this.showFields();
   }, { signal });
   form.addEventListener("submit", event => { event.preventDefault(); void this.run(async () => {
    const saved = await browserClient(this).request<GameMediaSettings>("travel/media/settings", this.draft!.value);
    this.draft!.save(saved); this.draft!.clear(); this.fill(); this.querySelector("[data-media-status]")!.textContent = "Image settings saved.";
   }); }, { signal });
  }
  this.querySelector("[data-reload-media]")?.addEventListener("click", () => { void this.run(async () => {
   if (!this.draft) { await refreshRegion(this); return; }
   this.draft.save(await browserClient(this).request<GameMediaSettings>("travel/media/settings")); this.draft.clear(); this.fill();
  }); }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
 private fill() {
  if (!this.draft) return;
  this.querySelector<HTMLInputElement>("[name=enabled]")!.checked = !!this.draft.value.image;
  this.querySelector<HTMLInputElement>("[name=baseUrl]")!.value = this.draft.value.image?.baseUrl ?? "";
  this.querySelector<HTMLInputElement>("[name=model]")!.value = this.draft.value.image?.model ?? ""; this.showFields();
 }
 private showFields() {
  const fields = this.querySelector<HTMLElement>("[data-image-fields]")!; fields.hidden = !this.draft?.value.image;
  for (const input of fields.querySelectorAll("input")) input.required = !fields.hidden;
 }
 private async run(operation: () => Promise<void>) {
  if (this.busy) return; this.busy = true;
  const fieldset = this.querySelector("fieldset"); if (fieldset) fieldset.disabled = true;
  const error = this.querySelector<HTMLElement>("[data-media-error]")!; error.hidden = true;
  try { await operation(); } catch (reason) { showError(error, reason); }
  finally { this.busy = false; if (fieldset) fieldset.disabled = false; }
 }
}
if (!customElements.get("matie-game-media-settings")) customElements.define("matie-game-media-settings", MatieGameMediaSettings);
