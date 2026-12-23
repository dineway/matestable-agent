import { cityDirectory, fillCities } from "./city-options.js";
import { DINING_JOBS } from "@matestable/matie-contracts/dining/jobs";
import { mealPrompt, mealRequestSchema, type MealRequest } from "@matestable/matie-contracts/meal";
import type { PersonalChatInput } from "@matestable/matie-contracts/chat";
import { browserEnvironment, showError } from "@matestable/matie-client-sdk/browser/environment";
import { recoverDraft, sameDraftShape, protectTabDraft, type Draft } from "../browser/drafts.js";
import { initialMealDraft, initialGoal, initialConstraint, type MealFormDraft } from "./meal-form.js";

export interface MealRequestEvent { input: PersonalChatInput; complete: (saved: boolean) => void }
class MatieMealForm extends HTMLElement {
 private lifecycle?: AbortController;
 private draft!: Draft<MealFormDraft>;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.draft = recoverDraft(browserEnvironment(this).draftScope, "personal-meal", initialMealDraft, (value): value is MealFormDraft => sameDraftShape(value, initialMealDraft) && (value as MealFormDraft).goals.length > 0 && (value as MealFormDraft).goals.length <= 6 && (value as MealFormDraft).constraints.length <= 8);
  protectTabDraft(this.draft, () => JSON.stringify(this.draft.value) !== JSON.stringify(initialMealDraft), signal);
  this.fill();
  const city = this.querySelector<HTMLSelectElement>("[name=city]")!;
  if (this.draft.value.city && !city.value) city.add(new Option(this.draft.value.city,this.draft.value.city,true,true));
  void cityDirectory(this,"meal/cities").then(cities=>{
   if (!signal.aborted) fillCities(city,cities,city.value);
  }).catch(()=>{ if (!signal.aborted) this.querySelector<HTMLElement>("[data-city-note]")!.hidden=false; });
  this.addEventListener("input", () => this.capture(), { signal });
  this.addEventListener("change", event => {
   if (event.target instanceof HTMLSelectElement && event.target.name === "jobId") {
    const preset = DINING_JOBS[event.target.value as keyof typeof DINING_JOBS];
    if (preset) event.target.closest("[data-goal]")!.querySelector<HTMLTextAreaElement>("textarea")!.value = preset[2];
   }
   this.capture();
  }, { signal });
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || this.busy || button.disabled) return;
   if (button.hasAttribute("data-add-goal") && this.draft.value.goals.length < 6) {
    this.draft.save({ ...this.draft.value, goals: [...this.draft.value.goals, { ...initialGoal, id: crypto.randomUUID(), level: "secondary", essential: false }], requestId: "" }); this.fill();
   }
   if (button.hasAttribute("data-add-constraint") && this.draft.value.constraints.length < 8) {
    this.draft.save({ ...this.draft.value, constraints: [...this.draft.value.constraints, { ...initialConstraint, id: crypto.randomUUID() }], requestId: "" }); this.fill();
   }
   if (button.hasAttribute("data-remove-goal") || button.hasAttribute("data-remove-constraint")) { button.closest("[data-goal], [data-constraint]")?.remove(); this.capture(); }
  }, { signal });
  this.querySelector("form")!.addEventListener("submit", event => { event.preventDefault(); void this.submit(); }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
 private value(container: ParentNode, name: string) { return container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${name}"]`)?.value ?? ""; }
 private capture() {
  if (this.busy || !browserEnvironment(this).writable) return;
  const next = structuredClone(this.draft.value);
  for (const key of ["city", "query", "budget", "currency", "budgetOccasion", "mode", "language"] as const) Object.assign(next, { [key]: this.value(this, key) });
  next.currency = next.currency.toUpperCase(); next.partySize = Number(this.value(this, "partySize"));
  next.goals = Array.from(this.querySelectorAll<HTMLElement>("[data-goals] > [data-goal]")).map(row => ({
   id: row.dataset.id!, jobId: this.value(row, "jobId"), description: this.value(row, "successCriterion"), successCriterion: this.value(row, "successCriterion"),
   dimension: this.value(row, "dimension") as MealRequest["goals"][number]["dimension"], level: row.hasAttribute("data-primary") ? "primary" : this.value(row, "level") as "secondary" | "tertiary", essential: row.hasAttribute("data-primary"),
  }));
  next.constraints = Array.from(this.querySelectorAll<HTMLElement>("[data-constraints] > [data-constraint]")).map(row => ({ id: row.dataset.id!, description: this.value(row, "description"), kind: this.value(row, "kind") as MealRequest["constraints"][number]["kind"], hard: true, needsCurrentConfirmation: false }));
  if (JSON.stringify(next) !== JSON.stringify(this.draft.value)) next.requestId = ""; this.draft.save(next); this.showControls();
 }
 private setFields(container: ParentNode, values: Record<string, unknown>) {
  for (const [name, value] of Object.entries(values)) {
   const input = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[name="${name}"]`); if (input) input.value = String(value);
  }
 }
 private fill() {
  const value = this.draft.value; this.setFields(this, value);
  const primary = this.querySelector<HTMLElement>("[data-goal][data-primary]")!;
  this.setFields(primary, value.goals[0]); primary.dataset.id = value.goals[0].id;
  for (const row of this.querySelectorAll("[data-goals] > [data-goal]:not([data-primary])")) row.remove();
  const goalTemplate = this.querySelector<HTMLTemplateElement>("[data-goal-template]")!;
  for (const goal of value.goals.slice(1)) {
   const fragment = goalTemplate.content.cloneNode(true) as DocumentFragment;
   const row = fragment.firstElementChild as HTMLElement; row.dataset.id = goal.id; this.setFields(row, goal); this.querySelector("[data-goals]")!.append(fragment);
  }
  const constraints = this.querySelector("[data-constraints]")!; constraints.replaceChildren();
  const constraintTemplate = this.querySelector<HTMLTemplateElement>("[data-constraint-template]")!;
  for (const constraint of value.constraints) {
   const fragment = constraintTemplate.content.cloneNode(true) as DocumentFragment;
   const row = fragment.firstElementChild as HTMLElement; row.dataset.id = constraint.id; this.setFields(row, constraint); constraints.append(fragment);
  }
  this.showControls();
 }
 private showControls() {
  this.querySelector<HTMLElement>("[data-meal-currency]")!.hidden = !this.draft.value.budget;
  this.querySelector<HTMLButtonElement>("[data-add-goal]")!.hidden = this.draft.value.goals.length >= 6;
  this.querySelector<HTMLButtonElement>("[data-add-constraint]")!.hidden = this.draft.value.constraints.length >= 8;
 }
 private async submit() {
  if (this.busy || !browserEnvironment(this).writable) return;
  const value = this.draft.value;
  const parsed = mealRequestSchema.safeParse({ city: value.city, query: value.query, goals: value.goals, mode: value.mode, budgetOccasion: value.budgetOccasion, partySize: value.partySize, language: value.language,
   ...(value.budget ? { budget: { maxPerPerson: Number(value.budget), currency: value.currency, hard: true } } : {}), constraints: value.constraints.filter(item => item.description.trim()) });
  const error = this.querySelector<HTMLElement>("[data-meal-error]")!;
  if (!parsed.success) { showError(error, new Error("Choose a city, one primary goal, and valid meal details. Keep each requirement under 300 characters.")); return; }
  const chatId = this.dataset.chatId || value.chatId || crypto.randomUUID(), requestId = value.requestId && value.chatId === chatId ? value.requestId : crypto.randomUUID();
  this.draft.save({ ...value, chatId, requestId }); this.busy = true; this.querySelector("fieldset")!.disabled = true; error.hidden = true;
  const saved = await new Promise<boolean>(resolve => {
   const accepted = this.dispatchEvent(new CustomEvent<MealRequestEvent>("matie:meal-request", { bubbles: true, cancelable: true, detail: { input: { chatId, requestId, text: mealPrompt(parsed.data), meal: parsed.data, retry: false }, complete: resolve } }));
   if (accepted) { showError(error, new Error("Connect this form to a Matie chat before sending.")); resolve(false); }
  });
  if (saved) this.draft.clear();
  this.busy = false;
  if (this.isConnected) this.querySelector("fieldset")!.disabled = !browserEnvironment(this).writable;
 }
}
if (!customElements.get("matie-meal-form")) customElements.define("matie-meal-form", MatieMealForm);
