import { readMatieImage } from "@matestable/matie-client-sdk/browser/environment";

import type { MatieTravelPanel } from "./panel-controller.js";

class MatieTravelImage extends HTMLElement {
 private lifecycle?: AbortController;
 private url?: string;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  const image = this.querySelector("img")!;
  const loaded = () => this.toggleAttribute("data-ready", image.naturalWidth > 0);
  image.addEventListener("load", loaded, { signal });
  image.addEventListener("error", () => {
   this.closest<MatieTravelPanel>("matie-travel-panel")?.forgetPicture?.(this.dataset.src!);
   this.failed();
  }, { signal });
  this.querySelector("[data-retry-image]")?.addEventListener("click", () => { void this.load(); }, { signal });
  this.querySelector<HTMLAnchorElement>("[data-image-link]")?.addEventListener("click", event => {
   if (!image.src || image.hidden || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
   event.preventDefault();
   const zoom = document.createElement("dialog");
   zoom.className = "travel-zoom"; zoom.setAttribute("aria-label", image.alt || "Travel photo");
   const close = document.createElement("button");
   close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", "Close photo");
   const large = new Image(); large.alt = image.alt; large.src = image.src;
   zoom.append(large, close);
   zoom.addEventListener("click", () => zoom.close());
   zoom.addEventListener("close", () => zoom.remove(), { once: true });
   this.append(zoom); zoom.showModal();
  }, { signal });
  if (this.hasAttribute("data-private")) {
   if (typeof IntersectionObserver === "undefined") { void this.load(); return; }
   const observer = new IntersectionObserver(entries => {
    if (!entries.some(item => item.isIntersecting)) return;
    observer.disconnect(); void this.load();
   }, { rootMargin: "250px" });
   // The custom element uses display:contents, and the private image starts hidden.
   observer.observe(this.querySelector("[data-image-loading]")!);
   signal.addEventListener("abort", () => observer.disconnect());
  } else if (image.complete) { if (image.naturalWidth) loaded(); else this.failed(); }
 }
 disconnectedCallback() {
  this.lifecycle?.abort();
  if (!this.url) return;
  URL.revokeObjectURL(this.url);
  this.url = undefined;
  const image = this.querySelector("img")!;
  image.hidden = true;
  image.removeAttribute("src");
  this.querySelector("[data-image-link]")?.removeAttribute("href");
  this.querySelector<HTMLElement>("[data-image-loading]")!.hidden = false;
  this.removeAttribute("data-ready");
 }
 private failed() {
  this.removeAttribute("data-ready");
  this.querySelector("img")!.hidden = true;
  this.querySelector<HTMLElement>("[data-image-loading]")!.hidden = true;
  this.querySelector<HTMLElement>("[data-image-error]")!.hidden = false;
 }
 private async load() {
  const image = this.querySelector("img")!;
  this.querySelector<HTMLElement>("[data-image-error]")!.hidden = true;
  if (!this.hasAttribute("data-private")) { image.src = this.dataset.src!; image.hidden = false; return; }
  const loading = this.querySelector<HTMLElement>("[data-image-loading]")!;
  loading.hidden = false;
  const signal = this.lifecycle?.signal;
  try {
   const panel = this.closest<MatieTravelPanel>("matie-travel-panel");
   const src = this.dataset.src!;
   const blob = await (panel?.picture?.(src) ?? readMatieImage(this, src, signal));
   if (!this.isConnected || signal?.aborted) return;
   if (this.url) URL.revokeObjectURL(this.url);
   this.url = URL.createObjectURL(blob); image.src = this.url; image.hidden = false;
   const link = this.querySelector<HTMLAnchorElement>("[data-image-link]"); if (link) link.href = this.url;
   loading.hidden = true;
  } catch { if (!signal?.aborted) this.failed(); }
 }
}
if (!customElements.get("matie-travel-image")) customElements.define("matie-travel-image", MatieTravelImage);
