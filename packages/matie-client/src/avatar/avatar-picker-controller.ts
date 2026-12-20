import { createMatieAvatar } from "@matestable/matie-client-sdk/avatar/dom";
import { isDefaultAvatarSource, spriteVersion } from "@matestable/matie-contracts/avatar";
import { MatieClientError } from "../http.js";
import { browserClient, showError } from "../browser/environment.js";
import { avatarChoices, type AvatarChoice, type AvatarPickerSettings } from "./picker.js";

function renderMatieError(container: HTMLElement, error?: unknown) {
 container.replaceChildren(); container.hidden = !error;
 if (error) showError(container, typeof error === "string" ? new Error(error) : error);
}

export class MatieAvatarPicker extends HTMLElement {
 private lifecycle?: AbortController;
 private saved!: AvatarPickerSettings;
 private statePath = "settings";
 private library: AvatarChoice[] = [];
 private disabled = false;
 private busy = false;
 private loading = false;
 private choice?: AvatarChoice;
 private file?: File;
 private previewUrl?: string;
 private sequence = 0;
 private selectedControl?: HTMLElement;

 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const config = JSON.parse(this.querySelector("[data-avatar-config]")!.textContent!);
  this.statePath = config.statePath || "settings";
  this.saved = config.saved; this.library = config.library; this.disabled = config.disabled;
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null; if (!button || button.disabled) return;
   if (button.dataset.choice) {
    const choice = avatarChoices(this.saved, this.library).find(item => item.id === button.dataset.choice);
    if (choice) { this.selectedControl = button; this.sequence++; this.releasePreview(); this.file = undefined; this.choose(choice); }
   }
   if (button.hasAttribute("data-reload-library")) void this.refreshLibrary();
   if (button.hasAttribute("data-use-avatar")) void this.save();
   if (button.hasAttribute("data-cancel-avatar")) this.cancel();
  }, { signal });
  this.querySelector("input")!.addEventListener("change", event => { void this.preview((event.target as HTMLInputElement).files?.[0]); }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); this.sequence++; this.releasePreview(); }
 update(saved: AvatarPickerSettings, disabled = this.disabled) {
  const previous = this.saved.illustration?.src;
  this.saved = saved; this.disabled = disabled;
  if (saved.illustration?.src && saved.illustration.src !== previous) {
   if (!this.choice) this.choose({ id: "illustration", name: "Latest illustration", image: saved.illustration });
   void this.refreshLibrary();
  }
  this.render();
 }
 setMode(mode: "library" | "upload") {
  if (this.busy) return;
  if (mode !== this.dataset.mode) this.cancel();
  this.dataset.mode = mode; this.render();
 }
 private releasePreview() { if (this.previewUrl) URL.revokeObjectURL(this.previewUrl); this.previewUrl = undefined; }
 private notice(text = "") { const notice = this.querySelector<HTMLElement>("[data-avatar-notice]")!; notice.textContent = text; notice.hidden = !text; }
 private choose(choice: AvatarChoice) {
  this.choice = choice; renderMatieError(this.querySelector("[data-avatar-error]")!); this.notice();
  this.querySelector("[data-preview-art]")!.replaceChildren(createMatieAvatar(choice.image, 112));
  this.querySelector("[data-preview-name]")!.textContent = choice.name;
  const preview = this.querySelector<HTMLElement>("[data-preview]")!; preview.setAttribute("aria-label", `${choice.name} preview · not saved yet`);
  this.render(); preview.scrollIntoView({ block: "center", behavior: "instant" }); preview.focus({ preventScroll: true });
  this.dispatchEvent(new CustomEvent("matie:avatar-pending", { bubbles: true, detail: true }));
 }
 cancel() {
  this.sequence++; this.releasePreview(); this.choice = undefined; this.file = undefined;
  this.querySelector("input")!.value = ""; renderMatieError(this.querySelector("[data-avatar-error]")!); this.render();
  this.selectedControl?.focus(); this.selectedControl = undefined;
  this.dispatchEvent(new CustomEvent("matie:avatar-pending", { bubbles: true, detail: false }));
 }
 private render() {
  this.querySelector<HTMLElement>("[data-library]")!.hidden = this.dataset.mode !== "library";
  this.querySelector<HTMLElement>("[data-upload]")!.hidden = this.dataset.mode !== "upload";
  this.querySelector<HTMLElement>("[data-preview]")!.hidden = !this.choice;
  this.querySelector<HTMLInputElement>("input")!.disabled = this.disabled || this.busy;
  for (const button of this.querySelectorAll<HTMLButtonElement>("[data-choice], [data-use-avatar]")) button.disabled = this.disabled || this.busy;
  this.querySelector<HTMLButtonElement>("[data-cancel-avatar]")!.disabled = this.busy;
  this.querySelector<HTMLButtonElement>("[data-use-avatar]")!.textContent = this.busy ? "Saving avatar…" : "Use this avatar";
  this.querySelector<HTMLButtonElement>("[data-reload-library]")!.disabled = this.loading;
  for (const button of this.querySelectorAll<HTMLButtonElement>("[data-choice]")) {
   const item = avatarChoices(this.saved, this.library).find(item => item.id === button.dataset.choice)!;
   const current = item.id === "default" ? !this.saved.character || isDefaultAvatarSource(this.saved.character.src) : this.saved.character?.src === item.image.src;
   button.setAttribute("aria-pressed", String(this.choice ? this.choice.id === item.id : current));
  }
 }
 async refreshLibrary() {
  if (this.loading) return;
  this.loading = true; this.querySelector<HTMLElement>("[data-library-loading]")!.hidden = false;
  this.querySelector<HTMLElement>("[data-library-error]")!.hidden = true;
  try {
   const items = await browserClient(this).request<AvatarChoice[]>("avatars");
   if (!Array.isArray(items)) throw new Error("The avatar library could not be loaded. Please retry.");
   if (!this.isConnected) return;
   this.library = items;
   this.querySelector("[data-library]")!.replaceChildren(...avatarChoices(this.saved, this.library).map(item => {
    const button = document.createElement("button"), label = document.createElement("span"); button.type = "button"; button.dataset.choice = item.id; label.textContent = item.name;
    button.append(createMatieAvatar(item.image, 76), label);
    if (item.image.uploadId) { const note = document.createElement("small"); note.textContent = "Your upload"; button.append(note); }
    if (this.saved.character?.src === item.image.src || item.id === "default" && !this.saved.character) { const note = document.createElement("small"); note.textContent = "Current"; button.append(note); }
    return button;
   }));
  } catch (error) {
   const target = this.querySelector<HTMLElement>("[data-library-error]")!; target.hidden = false;
   target.querySelector("span")!.textContent = error instanceof Error ? error.message : "The avatar library could not be loaded.";
  } finally { this.loading = false; this.querySelector<HTMLElement>("[data-library-loading]")!.hidden = true; this.render(); }
 }
 private async preview(file?: File) {
  if (!file || this.busy || this.disabled) return;
  const ticket = ++this.sequence;
  renderMatieError(this.querySelector("[data-avatar-error]")!); this.notice();
  if (!["image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) { renderMatieError(this.querySelector("[data-avatar-error]")!, "Choose a PNG or WebP spritesheet up to 10 MB."); return; }
  const url = URL.createObjectURL(file), image = new Image();
  try {
   image.src = url; await image.decode(); const version = spriteVersion(image.naturalWidth, image.naturalHeight);
   if (!version) throw new Error("Use a Codex Pets sheet: 1536 × 1872 (v1) or 1536 × 2288 (v2). A regular portrait will not animate correctly.");
   if (ticket !== this.sequence || !this.isConnected) { URL.revokeObjectURL(url); return; }
   this.releasePreview(); this.previewUrl = url; this.file = file; this.selectedControl = this.querySelector("input")!;
   this.choose({ id: "upload", name: file.name, image: { src: url, width: image.naturalWidth, height: image.naturalHeight, spriteVersionNumber: version } });
  } catch (error) {
   URL.revokeObjectURL(url);
   if (ticket === this.sequence) renderMatieError(this.querySelector("[data-avatar-error]")!, error instanceof DOMException ? "This image could not be opened. Choose a valid PNG or WebP spritesheet and try again." : error);
  }
 }
 private async save() {
  const choice = this.choice; if (!choice || this.busy || this.disabled) return;
  this.busy = true; renderMatieError(this.querySelector("[data-avatar-error]")!); this.notice(); this.render();
  this.dispatchEvent(new CustomEvent("matie:avatar-saving", { bubbles: true, detail: true }));
  try {
   let selection: Record<string, unknown>;
   if (choice.id === "upload" && this.file) {
    const body = new FormData(); body.set("image", this.file);
    const result = await browserClient(this).request<{ uploadId: string }>("avatar-upload", body, AbortSignal.timeout(60_000));
    selection = { uploadId: result.uploadId };
   } else if (choice.illustrationId) selection = { illustrationId: choice.illustrationId };
   else if (choice.image.uploadId) selection = { uploadId: choice.image.uploadId };
   else selection = choice.id === "default" ? { preset: true } : choice.id === "illustration" ? { illustration: true } : { avatarId: choice.id };
   const next = await browserClient(this).request<AvatarPickerSettings>("avatar", { ...selection, version: this.saved.version });
   this.saved = next;
   this.dispatchEvent(new CustomEvent("matie:avatar-saved", { bubbles: true, detail: next }));
   this.cancel(); await this.refreshLibrary();
   this.notice("Avatar saved. Your name, personality and sharing settings are unchanged.");
  } catch (error) {
   renderMatieError(this.querySelector("[data-avatar-error]")!, error instanceof DOMException && ["TimeoutError", "AbortError"].includes(error.name)
    ? "The upload took too long. Your current avatar and this preview are kept. Try again when your connection is ready." : error);
   if (error instanceof MatieClientError && ["MATIE_CHANGED", "MATIE_SETTINGS_CHANGED"].includes(error.code ?? "")) {
    try { this.dispatchEvent(new CustomEvent("matie:settings-conflict", { bubbles: true, detail: await browserClient(this).request<AvatarPickerSettings>(this.statePath) })); } catch { /* Keep the pending preview while reconnecting. */ }
   }
   if (error instanceof MatieClientError && error.code === "AVATAR_UNAVAILABLE") { this.cancel(); await this.refreshLibrary(); }
  } finally { this.busy = false; this.dispatchEvent(new CustomEvent("matie:avatar-saving", { bubbles: true, detail: false })); this.render(); }
 }
}
if (!customElements.get("matie-avatar-picker")) customElements.define("matie-avatar-picker", MatieAvatarPicker);
