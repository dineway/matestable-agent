import type { TasteDocument, TasteField, TasteObservation } from "@matestable/matie-contracts/taste-ui";
import { browserClient, browserEnvironment, errorMessage, readData, readRegion } from "@matestable/matie-client-sdk/browser/environment";
import { recoverDraft, type Draft } from "../browser/drafts.js";
import type { TasteEnvironment } from "./environment.js";
import { identityIcon } from "../browser/icons.js";

type FieldDraft = { text: string; version: string };
const isFieldDraft = (value: unknown): value is FieldDraft => !!value && typeof value === "object" && "text" in value && typeof value.text === "string" && "version" in value && typeof value.version === "string";

export class MatieTasteField extends HTMLElement {
 field!: TasteField;
 private environment!: TasteEnvironment;
 private draft!: Draft<FieldDraft>;
 private baseline!: FieldDraft;
 private lifecycle?: AbortController;
 private timer?: ReturnType<typeof setTimeout>;
 private resizing?: ResizeObserver;
 private resizeFrame = 0;
 private inFlight?: Promise<boolean>;
 private conflict?: TasteField;
 private removed = false;
 private failed = false;
 private followingSavedLink = false;
 private evidenceKey = "";
 private evidenceGeneration = 0;

 private element<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = this.querySelector<T>(selector);
  if (!element) throw new Error(`Taste field is missing ${selector}. Reload the page.`);
  return element;
 }

 get dirty() {
  return !!this.draft && (this.draft.value.text !== this.baseline.text || !!this.querySelector<HTMLInputElement>("[data-tag-input]")?.value.trim());
 }

 connectedCallback() {
  this.lifecycle?.abort();
  this.lifecycle = new AbortController();
  const { signal } = this.lifecycle;
  this.field = readData<TasteField>(this);
  this.evidenceKey = this.evidenceSignature();
  this.environment = browserEnvironment(this) as TasteEnvironment;
  this.baseline = { text: this.field.value, version: this.field.version };
  this.draft = recoverDraft(this.environment.draftScope, `taste-field:${this.field.cabinet}:${this.field.id}`, this.baseline, isFieldDraft,
   this.environment.legacyDraftPrefix ? `${this.environment.legacyDraftPrefix}:${this.field.cabinet}:${this.field.id}` : undefined);
  this.renderValue();
  if (this.draft.restored && this.draft.value.version !== this.field.version && this.dirty) {
   this.conflict = this.field;
   this.failure(new Error("This field changed while you were away. Your unsaved edit is still here."));
  } else if (this.dirty) { this.status("Restored unsaved edit"); this.schedule(); }

  this.addEventListener("input", event => {
   const input = event.target;
   if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement) {
    if (input.matches("[data-field-input]")) this.change(input.value);
   }
  }, { signal });
  this.addEventListener("change", event => {
   if (event.target instanceof HTMLSelectElement) this.change(event.target.value);
  }, { signal });
  this.addEventListener("focusout", event => {
   if (!(event.target instanceof Element) || !event.target.matches("[data-field-input], [data-tag-input]")) return;
   this.addTag(); void this.flush();
  }, { signal });
  this.addEventListener("keydown", event => {
   if (event.target instanceof Element && event.target.matches("[data-tag-input]") && (event.key === "Enter" || event.key === ",")) {
    event.preventDefault(); this.addTag();
   }
  }, { signal });
  this.addEventListener("click", event => { void this.handleClick(event); }, { signal });
  document.addEventListener("click", event => {
   if (!this.dirty || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
   const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
   if (!link || link.hasAttribute("download") || link.target && link.target !== "_self" || link.origin !== location.origin) return;
   this.addTag(); this.followingSavedLink = this.draft.save(this.draft.value);
   setTimeout(() => { this.followingSavedLink = false; }, 0);
  }, { signal });
  window.addEventListener("beforeunload", event => {
   if (this.dirty && !this.followingSavedLink) { this.addTag(); event.preventDefault(); event.returnValue = ""; }
  }, { signal });
  const textarea = this.querySelector("textarea");
  if (textarea && typeof ResizeObserver !== "undefined") {
   let width = textarea.clientWidth;
   this.resizing = new ResizeObserver(() => {
    if (textarea.clientWidth === width) return;
    width = textarea.clientWidth; cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = requestAnimationFrame(() => this.fit());
   });
   this.resizing.observe(textarea);
  }
 }

 disconnectedCallback() {
  this.lifecycle?.abort(); ++this.evidenceGeneration; clearTimeout(this.timer); this.resizing?.disconnect(); cancelAnimationFrame(this.resizeFrame);
 }

 private status(text: string) { this.element("[data-field-status]").textContent = text; }
 private evidenceSignature(field = this.field) { return JSON.stringify([field.evidence, field.tentative]); }
 private async refreshEvidence(force = false) {
  const key = this.evidenceSignature();
  if (!force && key === this.evidenceKey) return;
  this.evidenceKey = key;
  const generation = ++this.evidenceGeneration;
  const target = this.element("[data-field-evidence]");
  const open = new Set(Array.from(target.querySelectorAll<HTMLDetailsElement>("details[open][data-detail]")).map(detail => detail.dataset.detail));
  // Retired observations must stop being actionable while fresh Astro markup loads.
  target.replaceChildren();
  const notice = this.element("[data-evidence-error]"); notice.hidden = true;
  if (!this.field.evidence.length && !this.field.tentative.length) return;
  try {
   const fresh = await readRegion(this);
   if (!this.isConnected || generation !== this.evidenceGeneration) return;
   if (this.evidenceSignature(readData<TasteField>(fresh)) !== key) throw new Error("The saved evidence changed. Refresh it to see the current judgments.");
   const evidence = fresh.querySelector<HTMLElement>("[data-field-evidence]");
   if (!evidence) throw new Error("Evidence could not load. Your saved wording is kept.");
   for (const detail of evidence.querySelectorAll<HTMLDetailsElement>("details[data-detail]")) detail.open = open.has(detail.dataset.detail);
   target.replaceChildren(...Array.from(evidence.childNodes));
  } catch (reason) {
   if (!this.isConnected || generation !== this.evidenceGeneration) return;
   this.element("[data-evidence-message]").textContent = errorMessage(reason);
   notice.hidden = false;
  }
 }
 private fit() {
  const input = this.querySelector("textarea");
  if (input) { input.style.height = "auto"; input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`; }
 }
 private renderValue() {
  const input = this.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("[data-field-input]");
  if (input) input.value = this.draft.value.text;
  const list = this.querySelector("[data-tags]");
  if (list) {
   const buttons = this.tags().map(value => {
    const button = document.createElement("button"); button.type = "button"; button.dataset.removeTag = value;
    button.textContent = value; button.disabled = !this.environment.writable; button.setAttribute("aria-label", `Remove ${value}`);
    button.append(identityIcon("close")); return button;
   });
   list.replaceChildren(...buttons);
  }
  this.fit();
 }
 private tags() { return this.draft.value.text.split(/[,\n]/).map(value => value.trim()).filter(Boolean); }
 private addTag() {
  const input = this.querySelector<HTMLInputElement>("[data-tag-input]");
  if (input?.value.trim() && this.environment.writable) {
   this.change([...new Set([...this.tags(), input.value.trim()])].join(", "));
   input.value = ""; this.renderValue();
  }
 }
 private change(text: string) {
  if (!this.environment.writable) return;
  this.draft.save({ text, version: this.draft.value.version });
  if (!this.conflict && !this.removed) this.clearError();
  this.status(this.removed || this.conflict ? "Not saved" : "Unsaved"); this.fit(); this.schedule();
 }
 private schedule() {
  clearTimeout(this.timer);
  if (this.dirty && !this.conflict && !this.removed && !this.failed && this.environment.writable) this.timer = setTimeout(() => { void this.flush(); }, 700);
 }
 private clearError() {
  this.failed = false; this.element("[data-field-error]").hidden = true;
 }
 private failure(reason: unknown) {
  this.failed = true; this.status("Not saved"); this.element("[data-field-error]").hidden = false;
  this.element("[data-error-message]").textContent = errorMessage(reason);
  this.element("[data-error-message]").dispatchEvent(new CustomEvent("matie:request-error", { bubbles: true, detail: reason }));
  this.element("[data-conflict]").hidden = !this.conflict;
  this.element("[data-conflict-value]").textContent = this.conflict?.value || "Empty";
  this.element("[data-removed]").hidden = !this.removed;
  this.element("[data-retry-field]").hidden = !!this.conflict || this.removed;
 }

 async flush(): Promise<boolean> {
  clearTimeout(this.timer); this.addTag();
  if (this.inFlight) { await this.inFlight; return this.flush(); }
  if (!this.dirty) return true;
  if (!this.environment.writable || this.conflict || this.removed || this.failed) return false;
  const sent = { ...this.draft.value };
  this.status("Saving…");
  this.inFlight = (async () => {
   try {
    const result = await browserClient(this).saveField({ cabinet: this.field.cabinet, field: this.field.id, value: sent.text, version: sent.version });
    const saved = result.fields.find(field => field.id === this.field.id);
    if (!saved) throw new Error("This field was removed. Your edit remains in this tab.");
    this.baseline = { text: sent.text, version: saved.version }; this.field = saved;
    const unchanged = this.draft.value.text === sent.text;
    this.draft.save({ text: this.draft.value.text, version: saved.version });
    if (!this.dirty) this.draft.clear();
    if (this.isConnected) {
     this.status(this.dirty ? "Unsaved" : "Saved"); this.clearError();
     if (unchanged) this.renderValue();
     void this.refreshEvidence();
     this.dispatchEvent(new CustomEvent<TasteDocument>("matie:document-saved", { bubbles: true, detail: result }));
    }
    return true;
   } catch (reason) {
    const code = reason instanceof Error && "code" in reason ? reason.code : undefined;
    if (code === "TASTE_FIELD_NOT_FOUND") this.removed = true;
    if (code === "TASTE_CHANGED" || code === "TASTE_FIELD_CHANGED") {
     try {
      const current = await browserClient(this).getDocument(this.field.cabinet);
      this.conflict = current.fields.find(field => field.id === this.field.id); this.removed = !this.conflict;
     } catch { /* Preserve the original error and local edit if refresh also fails. */ }
    }
    if (this.isConnected) this.failure(reason);
    return false;
   } finally { this.inFlight = undefined; if (this.isConnected) this.schedule(); }
  })();
  return this.inFlight;
 }

 reconcile(field: TasteField | undefined) {
  if (this.inFlight) return;
  if (!field) {
   if (this.dirty) { this.removed = true; this.failure(new Error("This field has been removed. Your unsaved text is still here.")); }
   else { this.draft.clear(); this.remove(); }
   return;
  }
  if (field.version === this.baseline.version) {
   this.field = field;
   this.element("[data-reset-field]").hidden = !field.manual;
   void this.refreshEvidence();
   return;
  }
  if (this.dirty && this.draft.value.text !== field.value) {
   this.conflict = field; this.failure(new Error("This field has a newer saved version. Choose which edit to keep.")); return;
  }
  this.field = field; this.baseline = { text: field.value, version: field.version };
  this.draft.save(this.baseline); this.draft.clear(); this.conflict = undefined; this.clearError(); this.renderValue();
  this.element("[data-reset-field]").hidden = !field.manual;
  void this.refreshEvidence();
 }

 private async handleClick(event: MouseEvent) {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
  if (!button || button.disabled) return;
  if (button.hasAttribute("data-retry-evidence")) {
   button.disabled = true;
   try {
    const current = await browserClient(this).getDocument(this.field.cabinet);
    this.reconcile(current.fields.find(field => field.id === this.field.id));
    if (this.isConnected) await this.refreshEvidence(true);
   } catch (reason) { this.element("[data-evidence-message]").textContent = errorMessage(reason); }
   finally { button.disabled = false; }
   return;
  }
  if (button.hasAttribute("data-remove-tag")) { this.change(this.tags().filter(value => value !== button.dataset.removeTag).join(", ")); this.renderValue(); return; }
  if (button.hasAttribute("data-retry-field")) { this.clearError(); await this.flush(); return; }
  if (button.hasAttribute("data-keep-change") && this.conflict) {
   this.baseline = { text: this.conflict.value, version: this.conflict.version };
   this.draft.save({ ...this.draft.value, version: this.conflict.version }); this.conflict = undefined; this.clearError(); await this.flush(); return;
  }
  if (button.hasAttribute("data-use-saved") && this.conflict) {
   this.baseline = { text: this.conflict.value, version: this.conflict.version }; this.field = this.conflict;
   this.draft.save(this.baseline); this.draft.clear(); this.conflict = undefined; this.clearError(); this.renderValue(); this.status("Saved"); return;
  }
  if (button.hasAttribute("data-close-removed")) { this.draft.clear(); this.remove(); return; }
  if (button.hasAttribute("data-remove-field")) { this.dispatchEvent(new CustomEvent("matie:remove-field", { bubbles: true, detail: this.field })); return; }
  if (!this.environment.writable) return;
  const id = button.dataset.confirmObservation ?? button.dataset.forgetObservation;
  const note = id ? [...this.field.evidence, ...this.field.tentative].find(item => item.id === id) : undefined;
  if (!note && !button.hasAttribute("data-reset-field")) return;
  button.disabled = true;
  try {
   if (!await this.flush()) return;
   const client = browserClient(this);
   if (button.hasAttribute("data-reset-field")) {
    const next = await client.request<TasteDocument>("taste/field/reset", { cabinet: this.field.cabinet, field: this.field.id, version: this.field.version });
    this.reconcile(next.fields.find(field => field.id === this.field.id)); this.status("Automatic updates enabled");
   } else {
    const current = [...this.field.evidence, ...this.field.tentative].find(item => item.id === id);
    if (current) await this.changeObservation(current, button.hasAttribute("data-confirm-observation"));
   }
   this.dispatchEvent(new CustomEvent("matie:refresh-document", { bubbles: true }));
  } catch (reason) { this.failure(reason); } finally { button.disabled = false; }
 }

 private async changeObservation(note: TasteObservation, confirm: boolean) {
  const client = browserClient(this);
  if (confirm) await client.request("memories", { id: note.id, version: note.version, category: note.category, text: note.text, fieldKey: this.field.id, cabinetId: note.cabinet_id });
  else if (this.environment.mode === "personal") await client.request("taste/edit", { id: note.id, change: { version: note.version, remove: true } });
  else await client.request("memories", { id: note.id, version: note.version, remove: true });
 }
}

if (!customElements.get("matie-taste-field")) customElements.define("matie-taste-field", MatieTasteField);
