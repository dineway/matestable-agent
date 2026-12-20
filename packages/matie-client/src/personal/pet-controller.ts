import { petIdentitySchema } from "@matestable/matie-contracts/pet";
import { createPetBundle, petSetupRequest } from "../avatar/pet.ts";
import { browserClient, errorMessage, readMatieImage } from "../browser/environment.ts";

class MatiePersonalPet extends HTMLElement {
 private lifecycle?: AbortController;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController();
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest("button") : null;
   if (button?.hasAttribute("data-download-pet")) void this.download();
   if (button?.hasAttribute("data-copy-pet")) void this.copy();
  }, { signal: this.lifecycle.signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
 private message(text: string) { const status = this.querySelector<HTMLElement>("[data-pet-status]")!; status.textContent = text; status.hidden = !text; }
 private failure(reason?: unknown) { const error = this.querySelector<HTMLElement>("[data-pet-error]")!; error.textContent = reason ? errorMessage(reason) : ""; error.hidden = !reason; }
 private async download() {
  if (this.busy) return;
  this.busy = true; this.failure(); this.message("Preparing your saved Matie…");
  const button = this.querySelector<HTMLButtonElement>("[data-download-pet]")!; button.disabled = true;
  try {
   const identity = petIdentitySchema.parse(await browserClient(this).request("pet"));
   if (!identity.avatar.spriteVersionNumber) throw new Error("Your saved avatar is a still illustration. Copy the setup request to create an animated Pet from it in Codex.");
   const file = await readMatieImage(this, identity.avatar.src, this.lifecycle?.signal);
   const bundle = await createPetBundle(identity, file);
   const url = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: "application/json" }));
   const link = document.createElement("a"); link.href = url; link.download = "matie-codex-pet.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
   this.message("Matie Pet downloaded. Copy the setup request and use it in Codex to install this appearance and check your separate memory connection.");
  } catch (error) { this.message(""); this.failure(error); }
  finally { this.busy = false; button.disabled = false; }
 }
 private async copy() {
  const request = petSetupRequest(location.origin);
  this.failure();
  try { await navigator.clipboard.writeText(request); this.message("Setup request copied. Paste it in Codex with your downloaded Matie Pet file."); }
  catch {
   const manual = this.querySelector<HTMLElement>("[data-pet-manual]")!; manual.hidden = false;
   const field = manual.querySelector("textarea")!; field.value = request; field.focus(); field.select();
   this.message("Copy the setup request below and paste it in Codex.");
  }
 }
}
if (!customElements.get("matie-personal-pet")) customElements.define("matie-personal-pet", MatiePersonalPet);
