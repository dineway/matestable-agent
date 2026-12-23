import { isOwnerPanel, PLAYGROUND_PROTOCOL, type PlaygroundIdentity, type PlaygroundExtension } from "@matestable/matie-contracts/official-playground";
import { connectBrowserRuntime, readData, errorMessage } from "@matestable/matie-client-sdk/browser/environment";
import { observeMatieAvatars } from "@matestable/matie-client-sdk/avatar/dom";
import { PlaygroundClient } from "./client.js";
import "../travel/playground-controller.js";
import "../share-controller.js";
import "../playground/garden.js";

interface Config { officialOrigin: string; namespace: string; home: string; identity?: PlaygroundIdentity; owner: boolean; extension?: PlaygroundExtension }

export class MatieOfficialPlayground extends HTMLElement {
 private lifecycle?: AbortController;
 private loading?: AbortController;
 private disconnectRuntime?: () => void;
 private client!: PlaygroundClient;
 private config!: Config;
 private connecting = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  observeMatieAvatars();
  this.config = readData<Config>(this, ":scope > [data-official-config]");
  this.client = new PlaygroundClient(this.config.officialOrigin);
  this.client.onAccessLost = message => {
   this.loading?.abort(); this.querySelector("[data-official-view]")!.replaceChildren();
   this.config.owner = false; this.config.identity = undefined; this.config.extension = undefined;
   this.querySelector("[data-official-config]")!.textContent = JSON.stringify(this.config);
   const environment = this.querySelector("[data-matie-config]")!;
   environment.textContent = JSON.stringify({ ...JSON.parse(environment.textContent!), writable: false });
   this.feedback(message);
  };
  this.disconnectRuntime = connectBrowserRuntime(this, {
   client: this.client.nativeClient(), readPage: (href, signal) => this.client.document(href, signal),
   navigate: href => this.navigate(href), image: (src, signal) => this.client.image(src, signal),
  });
  this.addEventListener("click", event => {
   const target = event.target instanceof Element ? event.target : null;
   const button = target?.closest<HTMLButtonElement>("button");
   if (button?.disabled) return;
   if (button?.hasAttribute("data-sign-in-official")) void this.client.signIn().catch(reason => this.feedback(errorMessage(reason)));
   if (button?.hasAttribute("data-retry-official")) void this.connect();
   if (button?.hasAttribute("data-close-official")) this.client.close(this.config.identity?.shareHref ?? undefined);
   const link = target?.closest<HTMLAnchorElement>("a[href]");
   if (event.defaultPrevented || !link || link.target === "_blank" || link.hasAttribute("download") || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0) return;
   const destination = new URL(link.href);
   const panel = link.dataset.ownerPanel ?? (destination.searchParams.has("travelAsk") ? "chat" : undefined);
   if (this.config.owner && destination.origin === this.config.officialOrigin && isOwnerPanel(panel)) {
    event.preventDefault();
    if (window.parent !== window) {
     window.parent.postMessage({ protocol:PLAYGROUND_PROTOCOL, type:"owner-panel", panel,
      travelAsk:destination.searchParams.get("travelAsk") }, this.config.officialOrigin);
    } else {
     destination.searchParams.set("playgroundWindow","1");
     window.open(destination.href,"_blank","popup,noopener,noreferrer,width=760,height=840");
     window.addEventListener("focus", () => {
      if (this.isConnected && panel !== "chat") void this.navigate(location.href,false).catch(reason=>this.feedback(errorMessage(reason)));
     }, { once:true, signal });
    }
    return;
   }
   if (destination.origin === location.origin && destination.pathname === this.config.home) {
    event.preventDefault(); void this.navigate(destination.href).catch(reason => this.feedback(errorMessage(reason)));
   } else if (destination.origin === this.config.officialOrigin && window.parent !== window) {
    event.preventDefault(); window.open(destination.href, "_top");
   }
  }, { signal });
  window.addEventListener("message", event => {
   if (window.parent === window || event.origin !== this.config.officialOrigin || event.source !== window.parent
    || !this.config.owner || event.data?.protocol !== PLAYGROUND_PROTOCOL || event.data.type !== "owner-updated") return;
   void this.navigate(location.href,false).catch(reason=>this.feedback(errorMessage(reason)));
  },{signal});
  this.addEventListener("matie:travel-view", () => this.notifyParentView(), { signal });
  window.addEventListener("popstate", () => {
   if (!this.querySelector("matie-travel-playground")) void this.navigate(location.href, false).catch(reason => this.feedback(errorMessage(reason)));
  }, { signal });
  this.syncSignIn();
  // A second visitor render can replace the panel opened by the first tap.
  const signIn = new URLSearchParams(location.hash.slice(1)).has("matie-code");
  if (window.parent !== window || signIn || !this.config.identity || this.config.owner) void this.connect();
  else queueMicrotask(() => { if (!signal.aborted) this.ready(); });
 }
 disconnectedCallback() {
  this.lifecycle?.abort(); this.loading?.abort(); this.disconnectRuntime?.(); this.client.onAccessLost = undefined;
 }
 private ready() {
  this.dispatchEvent(new CustomEvent("matie:official-ready", {
   bubbles: true, detail: { owner: this.config.owner, extension: this.config.extension },
  }));
  this.notifyParentView();
 }
 private notifyParentView() {
  if (window.parent !== window) window.parent.postMessage({ protocol: PLAYGROUND_PROTOCOL, type: "view", search: location.search }, this.config.officialOrigin);
 }
 private syncSignIn() { for (const button of this.querySelectorAll<HTMLElement>("[data-sign-in-official]")) button.hidden = window.parent !== window; }
 private feedback(message: string, failed = true) {
  const panel = this.querySelector<HTMLElement>("[data-official-feedback]")!; panel.hidden = !message;
  const status = panel.querySelector("[data-official-status]")!; status.textContent = message; status.setAttribute("role", failed ? "alert" : "status");
  panel.querySelector<HTMLElement>("[data-retry-official]")!.hidden = !failed; this.syncSignIn();
 }
 private async connect() {
  if (this.connecting) return;
  this.connecting = true; this.setAttribute("aria-busy", "true");
  if (!this.config.identity) this.feedback("Connecting to Matie…", false);
  try { await this.client.connect(); if (this.isConnected) await this.navigate(location.href, false); }
  catch (reason) { if (this.isConnected) this.feedback(errorMessage(reason)); }
  finally { this.connecting = false; this.removeAttribute("aria-busy"); }
 }
 private async navigate(href: string, updateHistory = true) {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin || url.pathname !== this.config.home) throw new Error("Open a panel in this Playground.");
  this.loading?.abort(); const loading = new AbortController(); this.loading = loading; this.setAttribute("aria-busy", "true");
  try {
   const response = await this.client.document(url.href, loading.signal);
   if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new Error(typeof failure?.message === "string" ? failure.message : "The Playground could not refresh. Your saved game is kept.");
   }
   const page = new DOMParser().parseFromString(await response.text(), "text/html"), fresh = page.querySelector<HTMLElement>("matie-official-playground");
   if (!fresh) throw new Error("The Playground page is unavailable. Retry or open the official Playground.");
   if (loading.signal.aborted || !this.isConnected) return;
   const config = readData<Config>(fresh, ":scope > [data-official-config]");
   if (config.officialOrigin !== this.config.officialOrigin || config.home !== this.config.home) throw new Error("The Playground configuration changed. Reload to reconnect.");
   this.config = config;
   this.querySelector("[data-official-config]")!.textContent = fresh.querySelector("[data-official-config]")!.textContent;
   this.querySelector("[data-matie-config]")!.textContent = fresh.querySelector("[data-matie-config]")!.textContent;
   if (updateHistory && url.href !== location.href) history.pushState(history.state, "", url);
   this.querySelector("[data-official-view]")!.replaceChildren(...Array.from(fresh.querySelector("[data-official-view]")!.childNodes));
   this.feedback(""); this.syncSignIn();
   this.ready();
  } catch (reason) {
   if (loading.signal.aborted) return;
   throw reason;
  } finally { if (this.loading === loading) { this.loading = undefined; this.removeAttribute("aria-busy"); } }
 }
}
if (!customElements.get("matie-official-playground")) customElements.define("matie-official-playground", MatieOfficialPlayground);
