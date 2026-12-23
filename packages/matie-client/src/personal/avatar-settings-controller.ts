import type { PersonalSettings } from "@matestable/matie-contracts/personal";
import type { PersonalAvatarView } from "../avatar/picker.js";
import type { MatieAvatarPicker } from "../avatar/avatar-picker-controller.js";
import { browserClient, readData, showError } from "../browser/environment.js";

class MatiePersonalAvatar extends HTMLElement {
 private lifecycle?: AbortController;
 private timer?: ReturnType<typeof setInterval>;
 private saved?: PersonalAvatarView;
 private busy = false;
 private pickerBusy = false;
 private mode = "library";
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.saved = readData<PersonalAvatarView | null>(this, ":scope > script[data-avatar-view]") ?? undefined;
  if (!this.saved) return;
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || button.disabled) return;
   if (button.dataset.avatarMode) { this.mode = button.dataset.avatarMode; if (this.mode !== "create") this.picker()?.setMode(this.mode as "library" | "upload"); else this.picker()?.cancel(); this.render(); }
   if (button.hasAttribute("data-generate-illustration")) void this.run(async () => {
    const theme = this.querySelector<HTMLTextAreaElement>("[name=theme]")!.value;
    this.accept(await browserClient(this).request<PersonalAvatarView>("avatar/create", { theme, version: this.saved!.version }));
   });
   if (button.hasAttribute("data-stop-illustration")) void this.run(async () => this.accept(await browserClient(this).request<PersonalAvatarView>("avatar/cancel", {})));
   if (button.hasAttribute("data-refresh-avatar")) void this.refresh(true);
  }, { signal });
  this.addEventListener("matie:avatar-saving", event => { this.pickerBusy = Boolean((event as CustomEvent).detail); this.render(); }, { signal });
  this.addEventListener("matie:avatar-saved", event => { this.saved = (event as CustomEvent<PersonalAvatarView>).detail; this.render(); }, { signal });
  this.addEventListener("matie:settings-conflict", event => { this.accept((event as CustomEvent<PersonalAvatarView>).detail); }, { signal });
  this.closest("matie-personal-settings")?.addEventListener("matie:personal-settings-saved", event => {
   const personal = (event as CustomEvent<PersonalSettings>).detail;
   if (this.saved) this.accept({ ...this.saved, personal, version: personal.version, character: personal.character.avatar });
  }, { signal });
  this.timer = setInterval(() => { if (!document.hidden && this.saved?.creation?.state === "running") void this.refresh(); }, 4000);
  this.render();
 }
 disconnectedCallback() { this.lifecycle?.abort(); clearInterval(this.timer); }
 private picker() { return this.querySelector<MatieAvatarPicker>("matie-avatar-picker"); }
 private accept(next: PersonalAvatarView) {
  const finished = next.creation?.state === "ready" && next.illustration?.src !== this.saved?.illustration?.src;
  if (finished && this.mode === "create") { this.mode = "library"; this.picker()?.setMode("library"); }
  this.saved = next; this.picker()?.update(next, this.dataset.writable !== "true");
  this.render();
 }
 private async refresh(library = false) {
  await this.run(async () => {
   this.accept(await browserClient(this).request<PersonalAvatarView>("avatar"));
   if (library) await this.picker()?.refreshLibrary();
  });
 }
 private async run(action: () => Promise<unknown>) {
  if (this.busy || this.pickerBusy) return;
  this.busy = true; this.render(); const error = this.querySelector<HTMLElement>("[data-personal-avatar-error]")!; error.hidden = true;
  try { await action(); } catch (reason) { if (this.isConnected) showError(error, reason); }
  finally { this.busy = false; if (this.isConnected) this.render(); }
 }
 private render() {
  if (!this.saved) return;
  const running = this.saved.creation?.state === "running", writable = this.dataset.writable === "true";
  this.querySelector<HTMLElement>("[data-avatar-picker]")!.hidden = this.mode === "create";
  this.querySelector<HTMLElement>("[data-avatar-create]")!.hidden = this.mode !== "create";
  for (const button of this.querySelectorAll<HTMLButtonElement>("[data-avatar-mode]")) { button.setAttribute("aria-pressed", String(button.dataset.avatarMode === this.mode)); button.disabled = this.busy || this.pickerBusy; }
  const create = this.querySelector<HTMLButtonElement>("[data-generate-illustration]")!, stop = this.querySelector<HTMLButtonElement>("[data-stop-illustration]")!;
  create.hidden = running; create.disabled = this.busy || this.pickerBusy || !writable; stop.hidden = !running; stop.disabled = this.busy || !writable;
  create.textContent = this.saved.creation?.state === "failed" ? "Retry illustration" : "Generate illustration";
  this.querySelector<HTMLTextAreaElement>("[name=theme]")!.disabled = running || this.busy || !writable;
  this.querySelector("[data-character-status]")!.textContent = this.saved.creation?.error || (running ? "Your illustration is being generated. You can return here later." : this.saved.illustration ? "Your illustration is ready to preview in the avatar library. Your current avatar is unchanged." : "Your current avatar is ready to use.");
 }
}
if (!customElements.get("matie-personal-avatar")) customElements.define("matie-personal-avatar", MatiePersonalAvatar);
