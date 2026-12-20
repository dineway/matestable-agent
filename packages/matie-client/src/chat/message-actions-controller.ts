import type { QuestionBranch } from "@matestable/matie-contracts/chat";

export type QuestionBranchEvent = CustomEvent<{ command: QuestionBranch; complete: (error?: string) => void }>;

class MessageActions extends HTMLElement {
 private life?: AbortController;
 private timer?: ReturnType<typeof setTimeout>;
 connectedCallback() {
  this.life?.abort(); this.life = new AbortController();
  const { signal } = this.life;
  const { text, regenerate } = JSON.parse(this.querySelector("script")!.textContent!) as { text: string; regenerate?: { id: string; text: string } };
  const copy = this.querySelector<HTMLButtonElement>("[data-copy]")!;
  const status = this.querySelector<HTMLElement>("[data-action-status]")!;
  const copyStatus = this.querySelector<HTMLElement>("[data-copy-status]")!;
  copy.removeAttribute("data-copied");
  copyStatus.textContent = "";
  const form = this.querySelector<HTMLTemplateElement>("template")?.content.querySelector("form")?.cloneNode(true) as HTMLFormElement | undefined, field = form?.querySelector("textarea");
  const edit = this.querySelector<HTMLButtonElement>("[data-edit]"), toolbar = this.querySelector<HTMLElement>(".message-toolbar")!;
  let key: string | undefined, regenerateKey: string | undefined, working = false, copying = false;
  const close = () => { this.removeAttribute("data-editing"); form?.remove(); toolbar.hidden = false; status.textContent = ""; edit?.focus({preventScroll:true}); };
  const submit = (command: QuestionBranch) => {
   if (working) return;
   working = true; this.toggleAttribute("aria-busy", true);
   const event: QuestionBranchEvent = new CustomEvent("matie:question-branch", { bubbles:true, cancelable:true, detail:{ command, complete:(error?: string) => {
    working = false; this.removeAttribute("aria-busy");
    if (error) status.textContent = error;
    else {
     regenerateKey = undefined;
     if (form?.isConnected) close();
    }
   } } });
   if (this.dispatchEvent(event)) event.detail.complete("Reload this conversation to change versions.");
  };
  if (regenerate) this.querySelector("[data-regenerate]")?.addEventListener("click", () => {
   regenerateKey ??= crypto.randomUUID();
   submit({action:"regenerate",source:regenerate.id,target:regenerateKey,text:regenerate.text.trim(),revision:this.dataset.branchRevision ?? ""});
  }, { signal });
  copy.addEventListener("click", async () => {
   if (copying || copy.hasAttribute("data-copied")) return;
   const value = this.hasAttribute("data-live-copy") ? this.parentElement?.querySelector<HTMLElement & { sourceText?: string }>("matie-reply")?.sourceText ?? text : text;
   if (!value) return;
   copying = true;
   try {
    await navigator.clipboard.writeText(value);
    if (signal.aborted) return;
    status.textContent = "";
    copy.setAttribute("data-copied", "");
    copyStatus.textContent = "Copied";
    this.timer = setTimeout(() => { copy.removeAttribute("data-copied"); copyStatus.textContent = ""; }, 1000);
   } catch { if (!signal.aborted) status.textContent = "Copy failed. Select the message and copy it manually."; }
   finally { copying = false; }
  }, { signal });
  if (form && field && edit) {
   const save = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
   edit.addEventListener("click", () => { field.value = text; key = undefined; save.disabled = true; toolbar.hidden = true; this.setAttribute("data-editing",""); toolbar.after(form); field.focus(); field.setSelectionRange(text.length, text.length); }, { signal });
   field.addEventListener("input", () => { key = undefined; save.disabled = !field.value.trim() || field.value.trim() === text.trim(); }, { signal });
   field.addEventListener("keydown", e => {
    if (e.isComposing) return;
    if (e.key === "Escape" && !working) { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
   }, { signal });
   form.querySelector("[data-cancel]")!.addEventListener("click", () => { if (!working) close(); }, {signal});
   form.addEventListener("submit", e => { e.preventDefault(); e.stopPropagation(); if (save.disabled || !field.value.trim()) return;
    key ??= crypto.randomUUID(); submit({action:"edit",source:this.dataset.questionId!,target:key,text:field.value.trim(),revision:this.dataset.branchRevision ?? ""});
   }, {signal});
  }
  for (const button of this.querySelectorAll<HTMLButtonElement>("[data-version]")) button.addEventListener("click", () =>
   submit({action:"select",source:this.dataset.questionId!,target:button.dataset.version!,revision:this.dataset.branchRevision ?? ""}), {signal});
 }
 disconnectedCallback() { this.life?.abort(); clearTimeout(this.timer); }
}
if (!customElements.get("matie-message-actions")) customElements.define("matie-message-actions", MessageActions);
