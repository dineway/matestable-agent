import { readData } from "@matestable/matie-client-sdk/browser/environment";
import { createReplyRenderer } from "./markdown.js";

export class MatieReply extends HTMLElement {
 private renderer?: ReturnType<typeof createReplyRenderer>;
 private text = "";
 private finished = false;
 get sourceText() { return this.text; }
 connectedCallback() {
  const { text } = readData<{ text: string }>(this);
  this.update(text, this.hasAttribute("data-streaming"));
 }
 disconnectedCallback() { this.renderer?.destroy(); this.renderer = undefined; }
 update(text: string, streaming: boolean) {
  const content = this.querySelector<HTMLElement>("[data-reply-content]")!;
  if (!this.renderer || !text.startsWith(this.text) || this.finished && text !== this.text) {
   this.renderer?.destroy(); content.replaceChildren(); content.dataset.rendered = ""; this.finished = false;
   this.renderer = createReplyRenderer(content,
    () => this.dispatchEvent(new CustomEvent("matie:reply-progress", { bubbles: true })),
    () => { this.finished = true; this.dispatchEvent(new CustomEvent("matie:reply-finished", { bubbles: true, detail: this.text })); },
    !this.hasAttribute("data-immediate"));
  }
  this.toggleAttribute("data-streaming", streaming);
  this.text = text; this.renderer.update(text);
  if (!streaming) this.renderer.finish(this.hasAttribute("data-immediate"));
 }
}
if (!customElements.get("matie-reply")) customElements.define("matie-reply", MatieReply);
