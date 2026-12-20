import type { PersonalSettings } from "@matestable/matie-contracts/personal";
import type { RunnerStatus } from "@matestable/matie-contracts/model-runner";
import { browserClient, browserEnvironment, errorMessage, readData } from "@matestable/matie-client-sdk/browser/environment";
import { recoverDraft, sameDraftShape, protectTabDraft, type Draft } from "../browser/drafts.js";
import { createMatieAvatar } from "../avatar/dom.js";

function option(label: string, value: string) {
 const element = document.createElement("option"); element.textContent = label; element.value = value; return element;
}

class MatiePersonalSettings extends HTMLElement {
 private lifecycle?: AbortController;
 private draft!: Draft<PersonalSettings>;
 private savedSettings = "";
 private runners?: RunnerStatus;
 private busy = false;
 private avatarBusy = false;
 private avatarPending = false;
 private canSave = false;
 private form?: HTMLFormElement;
 connectedCallback() {
  this.form = this.querySelector<HTMLFormElement>("[data-settings-form]") ?? undefined;
  if (!this.form) return;
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const environment = browserEnvironment(this);
  const { settings, runners } = readData<{ settings: PersonalSettings; runners?: RunnerStatus }>(this, ":scope > script[data-settings]");
  this.runners = runners; this.canSave = environment.writable || this.dataset.mode === "connections";
  this.draft = recoverDraft(environment.draftScope, "personal-settings", settings, (value): value is PersonalSettings => sameDraftShape(value, settings));
  this.savedSettings = JSON.stringify(settings);
  protectTabDraft(this.draft, () => this.avatarPending || JSON.stringify(this.draft.value) !== this.savedSettings, signal);
  this.fill();
  if (this.draft.restored) this.message("Restored unsaved settings");
  const changed = (event: Event) => {
   if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) || !this.form?.contains(event.target)) return;
   this.capture();
   if (event.target.name === "model.runnerId") this.renderRunners();
   this.renderMode(); this.message("Unsaved");
  };
  this.form.addEventListener("input", changed, { signal }); this.form.addEventListener("change", changed, { signal });
  this.form.addEventListener("submit", event => { event.preventDefault(); void this.save(); }, { signal });
  this.addEventListener("matie:avatar-pending", event => { this.avatarPending = Boolean((event as CustomEvent).detail); }, { signal });
  this.addEventListener("matie:avatar-saving", event => { this.avatarBusy = Boolean((event as CustomEvent).detail); this.renderMode(); }, { signal });
  const acceptAvatar = (event: Event) => {
   const saved = (event as CustomEvent<{ personal?: PersonalSettings }>).detail.personal;
   if (!saved) return;
   this.capture();
   const baseline = JSON.parse(this.savedSettings) as PersonalSettings, pending = this.draft.value, next = structuredClone(saved);
   for (const key of ["name", "personality", "instructions"] as const) if (pending.character[key] !== baseline.character[key]) Object.assign(next.character, { [key]: pending.character[key] });
   for (const key of Object.keys(pending.model) as Array<keyof PersonalSettings["model"]>) if (pending.model[key] !== baseline.model[key]) Object.assign(next.model, { [key]: pending.model[key] });
   this.savedSettings = JSON.stringify(saved); this.draft.save(next); this.fill();
   const preview = this.querySelector<HTMLElement>(".personal-avatar-preview");
   if (preview) preview.replaceChildren(createMatieAvatar(saved.character.avatar, 128));
   this.dispatchEvent(new CustomEvent("matie:character-saved", { bubbles: true, detail: saved.character }));
   if (event.type === "matie:settings-conflict") this.message("Saved settings changed. Your unsaved edits and avatar preview are kept; review them before trying again.");
  };
  this.addEventListener("matie:avatar-saved", acceptAvatar, { signal });
  this.addEventListener("matie:settings-conflict", acceptAvatar, { signal });
  this.addEventListener("matie:runners", event => { this.runners = (event as CustomEvent<RunnerStatus>).detail; this.renderRunners(); this.renderMode(); }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
 private message(text: string) { this.querySelector("[data-settings-status]")!.textContent = text; }
 private capture() {
  if (!this.canSave) return;
  const next = structuredClone(this.draft.value), data = new FormData(this.form!);
  const text = (name: string) => typeof data.get(name) === "string" ? String(data.get(name)) : undefined;
  if (this.dataset.mode === "character") {
   if (text("character.name") !== undefined) next.character.name = text("character.name")!;
   if (text("character.description") !== undefined) next.character.description = text("character.description")!;
   if (text("character.personality")) next.character.personality = text("character.personality") as PersonalSettings["character"]["personality"];
   if (text("character.instructions") !== undefined) next.character.instructions = text("character.instructions")!;
  } else {
   next.model.mode = text("model.mode") as PersonalSettings["model"]["mode"];
   if (next.model.mode === "openai-compatible") {
    next.model.baseUrl = this.form!.querySelector<HTMLInputElement>('[name="model.baseUrl"]')!.value;
    next.model.model = this.form!.querySelector<HTMLInputElement>("[data-api-model]")!.value;
    next.model.maxOutputTokens = Number(this.form!.querySelector<HTMLInputElement>('[name="model.maxOutputTokens"]')!.value);
    const reasoning = this.form!.querySelector<HTMLSelectElement>('[name="model.reasoningEffort"]');
    if (reasoning) next.model.reasoningEffort = (reasoning.value || undefined) as PersonalSettings["model"]["reasoningEffort"];
   } else {
    delete next.model.reasoningEffort;
    next.model.runnerId = text("model.runnerId") || undefined;
    const model = this.form!.querySelector<HTMLSelectElement>("[data-runner-model]")!;
    if (model.value) next.model.model = model.value;
   }
  }
  this.draft.save(next);
 }
 private fill() {
  const settings = this.draft.value;
  const values: Record<string, string> = { "character.name": settings.character.name, "character.personality": settings.character.personality,
   "character.description": settings.character.description ?? "", "character.instructions": settings.character.instructions, "model.mode": settings.model.mode, "model.baseUrl": settings.model.baseUrl, "model.model": settings.model.model,
   "model.runnerId": settings.model.runnerId ?? "", "model.maxOutputTokens": String(settings.model.maxOutputTokens), "model.reasoningEffort": settings.model.reasoningEffort ?? "" };
  for (const input of this.form!.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("[name]")) {
   if (!(input.name in values)) continue;
   if (input instanceof HTMLInputElement && input.type === "radio") input.checked = input.value === values[input.name];
   else input.value = values[input.name];
  }
  this.renderRunners(); this.renderMode();
 }
 private renderRunners() {
  if (this.dataset.mode !== "connections") return;
  const runner = this.form!.querySelector<HTMLSelectElement>('[name="model.runnerId"]')!;
  runner.replaceChildren(option("Choose a connected computer", ""), ...(this.runners?.connections.filter(item => !item.revoked) ?? []).map(item => option(`${item.label}${item.online && item.available ? "" : " (offline)"}`, item.id)));
  runner.value = this.draft.value.model.runnerId ?? "";
  const selected = this.runners?.connections.find(item => item.id === this.draft.value.model.runnerId && !item.revoked);
  const model = this.form!.querySelector<HTMLSelectElement>("[data-runner-model]")!;
  model.replaceChildren(...(selected?.models ?? []).map(item => option(item.name, item.id)));
  if (!selected?.models.some(item => item.id === this.draft.value.model.model)) {
   const placeholder = option("Choose a model from this connection", ""); placeholder.disabled = true; model.prepend(placeholder); model.value = "";
  } else model.value = this.draft.value.model.model;
 }
 private renderMode() {
  this.form!.querySelector<HTMLFieldSetElement>("fieldset")!.disabled = this.busy || this.avatarBusy || !this.canSave;
  const settings = this.draft.value;
  for (const group of this.form!.querySelectorAll<HTMLElement>("[data-api-mode], [data-codex-mode]")) {
   const visible = group.hasAttribute("data-api-mode") ? settings.model.mode === "openai-compatible" : settings.model.mode === "codex";
   group.hidden = !visible;
   for (const control of group.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input,select")) control.disabled = !visible;
  }
  const instructions = this.form!.querySelector<HTMLElement>("[data-personality-instructions]");
  if (instructions) instructions.hidden = settings.character.personality !== "custom";
  const validRunner = settings.model.mode !== "codex" || this.runners?.connections.some(connection => !connection.revoked && connection.id === settings.model.runnerId && connection.models.some(model => model.id === settings.model.model));
  this.querySelector<HTMLButtonElement>("[data-save-settings]")!.disabled = this.busy || this.avatarBusy || !this.canSave || this.dataset.mode === "connections" && !validRunner;
 }
 private async save() {
  if (this.busy || this.avatarBusy || !this.canSave) return;
  this.capture(); this.busy = true; this.renderMode(); this.message("Saving…");
  const modelOnly = this.dataset.mode === "connections" && !browserEnvironment(this).writable;
  try {
   const saved = await browserClient(this).request<PersonalSettings>(modelOnly ? "settings/model" : "settings", modelOnly ? { version: this.draft.value.version, model: this.draft.value.model } : this.draft.value);
   this.savedSettings = JSON.stringify(saved); this.draft.save(saved); this.draft.clear(); this.fill(); this.message("Saved");
   this.dispatchEvent(new CustomEvent("matie:personal-settings-saved", { detail: saved }));
   if (this.dataset.mode === "character") {
    const preview = this.querySelector<HTMLElement>(".personal-avatar-preview");
    if (preview) { preview.replaceChildren(createMatieAvatar(saved.character.avatar, 128)); preview.setAttribute("role", "img"); preview.setAttribute("aria-label", `${saved.character.name}, Taste Agent`); }
    this.dispatchEvent(new CustomEvent("matie:character-saved", { bubbles: true, detail: saved.character }));
   }
  } catch (reason) {
   this.message(modelOnly && reason instanceof Error && "code" in reason && reason.code === "MATIE_ACTION_NOT_FOUND"
    ? "Update this Site to change model access while Taste is read-only. Your edit is kept here." : errorMessage(reason));
  } finally { this.busy = false; this.renderMode(); }
 }
}
if (!customElements.get("matie-personal-settings")) customElements.define("matie-personal-settings", MatiePersonalSettings);
