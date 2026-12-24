import { browserEnvironment, errorMessage, readRegion } from "../browser/environment.js";
import { flushTasteFields } from "../taste/environment.js";
import { loadingPanel } from "../browser/panel-loading.js";
import "./game-panel-controller.js";

const taste = () => Promise.all([
 import("../taste/overview-controller.js"), import("../taste/field-controller.js"),
 import("../taste/document-controller.js"), import("../browser/region-controller.js"),
]);
const controllers = {
 chat: () => Promise.all([import("./chat-controller.js"), import("./meal-controller.js")]),
 taste,
 character: (tab: string | null) => tab === "writing" ? taste() : Promise.all([
  import("./settings-controller.js"), import("../avatar/avatar-picker-controller.js"), import("./avatar-settings-controller.js"), import("./pet-controller.js"),
 ]),
 connections: () => Promise.all([
  import("./settings-controller.js"), import("./runner-controller.js"), import("./client-connections-controller.js"),
  import("./game-media-settings-controller.js"), import("./hosted-chat-controller.js"),
 ]),
 data: () => import("./data-portability-controller.js"),
 world: () => import("./world-controller.js"),
};
type Panel = keyof typeof controllers;
function panelKind(url: URL) {
 const target = url.searchParams.get("worldSettings") === "1" ? "world" : url.searchParams.get("view");
 return target && Object.hasOwn(controllers, target) ? target as Panel : undefined;
}

export function installWorkspacePanels(workspace: HTMLElement, signal: AbortSignal) {
 const links = "#matie-game-chat, .personal-game-menu a:not(.personal-game-signout)";
 const main = workspace.querySelector<HTMLElement>(".personal-main")!;
 const error = workspace.querySelector<HTMLElement>("[data-workspace-error]")!;
 const control = (kind?: Panel) => workspace.querySelector<HTMLElement>(kind === "chat" ? "#matie-game-chat" : "#matie-game-settings");
 let active = main.querySelector<HTMLElement>("matie-personal-game-panel");
 let home = new URL((browserEnvironment(workspace) as { homeHref?: string }).homeHref ?? location.pathname, location.href).href;
 let opener = control(panelKind(new URL(location.href)));
 let loading: AbortController | undefined;
 let returnChat: string | undefined;
 function dismiss() {
  loading?.abort(); loading = undefined;
  active?.querySelector("dialog")?.close();
  active?.remove(); active = null; returnChat = undefined;
  workspace.removeAttribute("data-personal-panel");
  (opener?.isConnected ? opener : control())?.focus({ preventScroll: true });
 }
 function close() {
  if (history.state?.matiePanel === home) history.back();
  else { history.replaceState(history.state, "", home); dismiss(); }
 }
 workspace.addEventListener("matie:open-cabinet", event => {
  const url = new URL((event as CustomEvent<string>).detail,location.href);
  if (url.origin !== location.origin || panelKind(url) !== "taste") return;
  event.preventDefault(); void open(url,"taste");
 }, {signal});
 function track(panel: HTMLElement) {
  panel.querySelector("dialog")!.addEventListener("cancel", event => {
   if (event.defaultPrevented || event.target !== event.currentTarget) return;
   event.preventDefault(); close();
  }, { capture: true });
 }
 if (active) {
  workspace.dataset.personalPanel = panelKind(new URL(location.href)) ?? "world";
  if (history.state?.matiePanel) home = history.state.matiePanel;
  track(active);
 }
 async function open(url: URL, kind: Panel, link?: HTMLElement, restore = false) {
  if (loading) loading.abort();
  if (!active) {
   const menu = link?.closest("details");
   opener = menu?.querySelector("summary") ?? link ?? control(kind);
   if (menu) menu.open = false;
   if (!restore) home = location.href;
   workspace.dataset.personalPanel = kind;
  }
  const request = loading = new AbortController();
  error.hidden = true;
  const template = kind === "world" && workspace.querySelector<HTMLTemplateElement>("template[data-world-panel]");
  const current = active?.querySelector("dialog");
  const finish = template || current ? undefined : loadingPanel(workspace, link?.textContent?.trim() || kind, request);
  current?.setAttribute("aria-busy", "true");
  try {
   if (active && !await flushTasteFields(active)) return;
   if (request.signal.aborted) return;
   const [source] = await Promise.all([
    template ? document.importNode(template.content, true) : readRegion(workspace, url.href, request.signal),
    controllers[kind](url.searchParams.get("tab")),
   ]);
   if (request.signal.aborted || !workspace.isConnected) return;
   const panel = source.querySelector<HTMLElement>("matie-personal-game-panel");
   if (source instanceof HTMLElement && browserEnvironment(source).draftScope !== browserEnvironment(workspace).draftScope) {
    location.replace(url.href); return;
   }
   if (!panel) throw new Error("This panel could not open. Please try again.");
   finish?.();
   if (kind === "connections" && active) {
    const back = panel.querySelector<HTMLAnchorElement>("[data-return-chat]");
    if (workspace.dataset.personalPanel === "chat") returnChat = location.href;
    if (back && returnChat) { back.href = returnChat; back.hidden = false; }
   } else returnChat = undefined;
   if (!restore) {
    if (active) history.replaceState(history.state, "", url);
    else history.pushState({ ...history.state, matiePanel: home }, "", url);
   }
   active?.remove();
   active = panel;
   workspace.dataset.personalPanel = kind;
   track(panel);
   main.append(panel);
   if (url.hash) panel.querySelector<HTMLElement>("#" + CSS.escape(url.hash.slice(1)))?.scrollIntoView({ block:"center" });
  } catch (reason) {
   if (request.signal.aborted) return;
   const message = active?.querySelector<HTMLElement>("[data-panel-error]") ?? error;
   message.querySelector("p")!.textContent = errorMessage(reason);
   message.querySelector("a")!.href = url.href;
   message.hidden = false;
  } finally {
   finish?.();
   if (loading === request) {
    current?.removeAttribute("aria-busy");
    loading = undefined;
    if (!active) {
     dismiss();
     if (restore && location.href === url.href) history.replaceState(history.state, "", home);
    }
   }
  }
 }
 workspace.addEventListener("click", event => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || link.target || link.hasAttribute("download")) return;
  if (active?.contains(link) && link.hash && link.getAttribute("href")?.startsWith("#")) {
   const section = active.querySelector<HTMLElement>("#"+CSS.escape(link.hash.slice(1)));
   if (section) {event.preventDefault();section.scrollIntoView({block:"start"});}
   return;
  }
  if (link.matches('.settings-tabs a[aria-current="page"]')) {event.preventDefault(); return;}
  if (active?.contains(link) && link.matches(".personal-game-panel__close")) { event.preventDefault(); close(); return; }
  const url = new URL(link.href), kind = panelKind(url);
  if (!kind || url.origin !== location.origin || url.pathname !== location.pathname) return;
  if (!active?.contains(link) && !link.matches(links) && !link.closest("[data-workspace-error],matie-travel-playground")) return;
  event.preventDefault();
  void open(url, kind, link);
 }, { signal });
 workspace.addEventListener("submit", event => {
  const form = event.target;
  if (event.defaultPrevented || !(form instanceof HTMLFormElement) || !active?.contains(form) || form.method !== "get" || !form.hasAttribute("action")) return;
  const url = new URL(form.action);
  if (url.origin !== location.origin || url.pathname !== location.pathname) return;
  for (const [name, value] of new FormData(form)) if (typeof value === "string") url.searchParams.set(name, value);
  const kind = panelKind(url);
  if (!kind) return;
  event.preventDefault();
  void open(url, kind);
 }, { signal });
 workspace.addEventListener("matie:world-saved", event => {
  event.preventDefault();
  const config = (event as CustomEvent).detail;
  const template = workspace.querySelector<HTMLTemplateElement>("template[data-world-panel]");
  const script = template?.content.querySelector("[data-world-config]");
  if (script) script.textContent = JSON.stringify(config);
  workspace.querySelector<HTMLElement & { refreshCharacter(): void }>("matie-travel-playground")?.refreshCharacter();
 }, { signal });
 window.addEventListener("popstate", () => {
  const url = new URL(location.href), kind = panelKind(url);
  if (active && kind === workspace.dataset.personalPanel) return;
  if (active || loading) dismiss();
  if (kind) void open(url, kind, undefined, true);
 }, { signal });
 signal.addEventListener("abort", () => loading?.abort(), { once: true });
}
