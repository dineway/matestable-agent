import { installTaskTabs } from "./task-tabs.js";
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
 private keyPresent = false;
 private boundAddress = "";
 private form?: HTMLFormElement;
 connectedCallback() {
  this.form = this.querySelector<HTMLFormElement>("[data-settings-form]") ?? undefined;
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  installTaskTabs(this, signal);
  if (!this.form) return;
  const environment = browserEnvironment(this);
  const { settings, runners } = readData<{ settings: PersonalSettings; runners?: RunnerStatus }>(this, ":scope > script[data-settings]");
  this.keyPresent = this.querySelector<HTMLElement>("[data-connection-state]")?.dataset.key === "present";
  this.boundAddress = this.querySelector("[data-unbound]") ? "" : settings.model.baseUrl.replace(/\/+$/, "");
  this.runners = runners; this.canSave = environment.writable || this.dataset.mode === "connections";
  const area = this.dataset.mode === "connections" ? "model" : this.dataset.tab === "personality" ? "voice" : "identity";
  this.draft = recoverDraft(environment.draftScope, "personal-settings:" + area, settings, (value): value is PersonalSettings => sameDraftShape(value, settings));
  if (this.draft.restored) {
   // A restored draft may predate changes made from a different task.
   const pending = this.draft.value, merged = structuredClone(settings);
   if (area === "model") merged.model = pending.model;
   else if (area === "voice") Object.assign(merged.character, { personality:pending.character.personality, instructions:pending.character.instructions });
   else Object.assign(merged.character, { name:pending.character.name, description:pending.character.description });
   this.draft.save(merged);
  }
  this.savedSettings = JSON.stringify(settings);
  protectTabDraft(this.draft, () => this.avatarPending || JSON.stringify(this.draft.value) !== this.savedSettings, signal);
  this.fill();
  if (area === "model") this.installModelTools(signal);
  if (this.draft.restored) this.message("Restored unsaved settings");
  const changed = (event: Event) => {
   if (event.target instanceof Element && event.target.closest(".model-picker")) return;
   if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) || !this.form?.contains(event.target)) return;
   this.capture();

   if (event.target.name === "model.runnerId" || event.target.name === "model.mode") this.renderRunners();
   this.renderMode(); this.message(area === "model" && this.draft.value.model.mode === "codex" && !this.draft.value.model.runnerId
    ? "" : JSON.stringify(this.draft.value)!==this.savedSettings ? "Unsaved changes" : "");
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
   for (const key of ["name", "description", "personality", "instructions"] as const) if (pending.character[key] !== baseline.character[key]) Object.assign(next.character, { [key]: pending.character[key] });
   for (const key of Object.keys(pending.model) as Array<keyof PersonalSettings["model"]>) if (pending.model[key] !== baseline.model[key]) Object.assign(next.model, { [key]: pending.model[key] });
   this.savedSettings = JSON.stringify(saved); this.draft.save(next); this.fill();
   const preview = this.querySelector<HTMLElement>(".personal-avatar-preview");
   if (preview) preview.replaceChildren(createMatieAvatar(saved.character.avatar, 86));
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
    delete next.model.runnerId;
    next.model.baseUrl = this.form!.querySelector<HTMLInputElement>('[name="model.baseUrl"]')!.value;
    next.model.model = this.form!.querySelector<HTMLInputElement>("[data-api-model]")!.value;
    next.model.maxOutputTokens = Number(this.form!.querySelector<HTMLInputElement>('[name="model.maxOutputTokens"]')!.value);
    const reasoning = this.form!.querySelector<HTMLSelectElement>('[name="model.reasoningEffort"]');
    if (reasoning) next.model.reasoningEffort = (reasoning.value || undefined) as PersonalSettings["model"]["reasoningEffort"];
   } else {
    delete next.model.reasoningEffort;
    next.model.runnerId = text("model.runnerId") || undefined;
    const model = this.form!.querySelector<HTMLSelectElement>("[data-runner-model]")!;
    next.model.model = model.value;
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
   else if (!input.hasAttribute("data-api-model") || settings.model.mode !== "codex") input.value = values[input.name];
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
  const devices = this.querySelector<HTMLElement>("[data-runner-panel]");
  if (devices) devices.hidden = settings.model.mode !== "codex";
  const check = this.querySelector<HTMLButtonElement>("[data-test-model]");
  if (check) {
   const dirty = JSON.stringify(settings) !== this.savedSettings;
   const online = settings.model.mode === "codex"
    ? this.runners?.connections.some(item=>item.id===settings.model.runnerId && !item.revoked && item.online && item.available && item.models.some(model=>model.id===settings.model.model))
    : this.keyPresent && this.boundAddress === settings.model.baseUrl.trim().replace(/\/+$/,"");
   check.disabled = dirty || this.busy || !online;
   check.title = dirty ? "Save changes before testing" : online ? "Send a short test" : "Connect the selected model first";
  }
  const paired = Boolean(this.runners?.connections.some(connection=>!connection.revoked));
  const local = settings.model.mode==="codex";
  const key = this.querySelector<HTMLElement>("[data-connection-state]");
  if (key) {
   const same = this.boundAddress === settings.model.baseUrl.trim().replace(/\/+$/,"");
   key.dataset.key = this.keyPresent && same ? "present" : "missing";
   key.textContent = !this.keyPresent ? "API key needed" : same ? "Key configured" : "Check this address on the host";
   const list = this.querySelector<HTMLButtonElement>("[data-load-models]");
   if(list)list.disabled=this.busy||!this.keyPresent;
  }
  for (const footer of this.querySelectorAll<HTMLElement>("[data-model-footer],[data-test-note]")) footer.hidden=local&&!paired;
  for (const group of this.form!.querySelectorAll<HTMLElement>("[data-api-mode], [data-codex-mode]")) {
   const visible = group.hasAttribute("data-api-mode") ? settings.model.mode === "openai-compatible" : local && paired;
   group.hidden = !visible;
   for (const control of group.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input,select")) control.disabled = !visible;
  }
  const instructions = this.form!.querySelector<HTMLElement>("[data-personality-instructions]");
  if (instructions) instructions.hidden = settings.character.personality !== "custom";
  const validRunner = settings.model.mode !== "codex" || this.runners?.connections.some(connection => !connection.revoked && connection.id === settings.model.runnerId && connection.models.some(model => model.id === settings.model.model));
  this.querySelector<HTMLButtonElement>("[data-save-settings]")!.disabled = this.busy || this.avatarBusy || !this.canSave || this.dataset.mode === "connections" && !validRunner;
 }
 private installModelTools(signal: AbortSignal) {
  const form = this.form!;
  const commands = this.querySelector("[data-local-commands]");
  const site = location.origin;
  const cli = "npx --package=@matestable/matie-server-sdk matie-plan";
  const steps = [cli + " connect", cli + " pair --site " + site, cli + " serve --site " + site];
  if (commands) commands.textContent = steps.join("\n");
  const base = form.querySelector<HTMLInputElement>("[name='model.baseUrl']")!;
  const model = form.querySelector<HTMLInputElement>("[data-api-model]")!;
  const status = this.querySelector<HTMLElement>("[data-settings-status]")!;
  const notify = (message: string) => { status.textContent = message; };
  const picker = form.querySelector<HTMLElement>(".model-picker")!;
  const filter = picker.querySelector("input")!;
  const list = picker.querySelector("ul")!;
  const button = form.querySelector<HTMLButtonElement>("[data-load-models]");
  const hide=()=>{ picker.hidden=true;button?.setAttribute("aria-expanded","false"); };
  const select=(id:string)=>{
   model.value=id;hide();model.focus();
   model.dispatchEvent(new Event("input",{bubbles:true}));
  };
  let available:string[]=[];
  const show=()=>{
   const query=filter.value.trim().toLowerCase();
   const choices=available.filter(id=>id.toLowerCase().includes(query));
   list.replaceChildren(...choices.map(id=>{
    const option=document.createElement("button");
    option.type="button";option.textContent=id;
    option.setAttribute("aria-pressed",String(id===model.value));
    option.onclick=()=>select(id);
    const row=document.createElement("li");row.append(option);return row;
   }));
   picker.querySelector("p")!.hidden=Boolean(choices.length);
  };
  filter.addEventListener("input",show,{signal});
  picker.addEventListener("keydown",event=>{
   if(event.key==="Escape"){event.preventDefault();event.stopPropagation();hide();button?.focus();}
   if(event.target===filter && event.key==="Enter"&&!event.isComposing) {event.preventDefault();list.querySelector("button")?.click();}
  },{signal});
  base.addEventListener("input",()=>{hide();available=[];},{signal});
  model.addEventListener("input",hide,{signal});
  this.addEventListener("click", async event => {
   const action = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-copy-setup],[data-load-models],[data-test-model]") : null;
   if (!action || action.disabled || this.busy) return;
   const local = action.dataset.copySetup === "local";
   if (action.hasAttribute("data-copy-setup")) {
    let request: string;
    if (local) request = "Connect my ChatGPT plan to my existing Matie at " + site + " using the official local matie-plan runner. Check current status first. Let me sign in on this computer and approve the pairing code in Settings. Start the runner, let me choose the model and verify a short reply. Keep all credentials local. Do not change my API key or create another Site.";
    else {
     const address = URL.canParse(base.value) ? new URL(base.value) : null;
     if (!address || address.protocol !== "https:" || address.username || address.password || address.search || address.hash) { notify("Enter the HTTPS base address without credentials or a query."); return; }
     request = "Configure the existing Matie at " + site + " with the OpenAI-compatible provider at " + address.href + ". Use the host’s private secrets interface for AI_GATEWAY_API_KEY and AI_GATEWAY_BASE_URL. Let me enter the key securely. Never ask for it in chat. Preserve the existing data and access settings.";
    }
    const feedback = local ? this.querySelector<HTMLElement>("[data-runner-status]")! : status;
    const fallback = form.querySelector<HTMLElement>("[data-setup-fallback]")!;
    try { await navigator.clipboard.writeText(request); fallback.hidden = true; feedback.textContent = "Copied. Paste into Codex."; }
    catch { fallback.hidden = false; const text = fallback.querySelector("textarea")!; text.value = request; text.select(); feedback.textContent = "Select and copy the setup request."; }
    return;
   }
   if(action===button && !picker.hidden){hide();notify("");return;}
   if(action===button && available.length){picker.hidden=false;button.setAttribute("aria-expanded","true");filter.value="";show();filter.focus();return;}
   this.busy = true; this.renderMode();
   const client = browserClient(this);
   try {
    if (action.hasAttribute("data-load-models")) {
     notify("Getting models…");
     const { models } = await client.request<{ models:string[] }>("settings/models", {baseUrl:base.value.trim()}, signal);
     if (signal.aborted) return;
     this.boundAddress = base.value.trim().replace(/\/+$/, "");
     available=models;
     picker.hidden=false;button?.setAttribute("aria-expanded","true");filter.value="";show();
     notify("");
    } else {
     notify("Testing the saved model…");
     const result = await client.request<{model:string;latencyMs:number}>("settings/test", {version:this.draft.value.version}, signal);
     if (!signal.aborted) notify(result.model + " replied in " + (result.latencyMs / 1000).toFixed(1) + " s.");
    }
   } catch (reason) { if (!signal.aborted) notify(errorMessage(reason)); }
   finally {
    this.busy = false; this.renderMode();
    if (!signal.aborted && action===button && !picker.hidden) filter.focus();
   }
  }, { signal });
 }
 private async save() {
  if (this.busy || this.avatarBusy || !this.canSave) return;
  this.capture(); this.busy = true; this.renderMode(); this.message("Saving…");
  const modelOnly = this.dataset.mode === "connections";
  try {
   const response = await browserClient(this).request<PersonalSettings>(modelOnly ? "settings/model" : "settings", modelOnly ? { version: this.draft.value.version, model: this.draft.value.model } : this.draft.value);
   const saved = { ...this.draft.value, ...response };
   this.savedSettings = JSON.stringify(saved); this.draft.save(saved); this.draft.clear(); this.fill(); this.message("Saved");
   this.dispatchEvent(new CustomEvent("matie:personal-settings-saved", { detail: saved }));
   if (modelOnly && saved.model.mode === "openai-compatible" && this.keyPresent && this.boundAddress !== saved.model.baseUrl.replace(/\/+$/, "")) {
    const state = await browserClient(this).request<{modelKeyMatches?:boolean;settings:PersonalSettings}>("state?scope=playground",undefined,this.lifecycle?.signal).catch(()=>null);
    if (state?.modelKeyMatches && state.settings.model.baseUrl === saved.model.baseUrl) this.boundAddress = saved.model.baseUrl.replace(/\/+$/, "");
    else this.message(state ? "Saved. Connect a key for this address before testing." : "Saved. Reopen model settings to check the key.");
   }
   if (this.dataset.mode === "character") {
    const preview = this.querySelector<HTMLElement>(".personal-avatar-preview");
    if (preview) { if (preview.querySelector("img")?.getAttribute("src") !== saved.character.avatar.src) preview.replaceChildren(createMatieAvatar(saved.character.avatar, 86)); preview.setAttribute("role", "img"); preview.setAttribute("aria-label", `${saved.character.name}, Taste Agent`); }
    this.dispatchEvent(new CustomEvent("matie:character-saved", { bubbles: true, detail: saved.character }));
   }
  } catch (reason) {
   this.message(modelOnly && reason instanceof Error && "code" in reason && reason.code === "MATIE_ACTION_NOT_FOUND"
    ? "Update this Site to change model access while Taste is read-only. Your edit is kept here." : errorMessage(reason));
  } finally { this.busy = false; this.renderMode(); }
 }
}
if (!customElements.get("matie-personal-settings")) customElements.define("matie-personal-settings", MatiePersonalSettings);
