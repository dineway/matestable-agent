import { browserEnvironment, errorMessage, readRegion } from "@matestable/matie-client-sdk/browser/environment";
import { loadingPanel } from "../browser/panel-loading.js";
import "./game-panel-controller.js";

// Imported HTML doesn't run Astro scripts. Only load the controllers for the requested view.
const controllers = {
 chat: () => import("./chat-controller.js"),
 taste: () => Promise.all([import("../taste/overview-controller.js"), import("../browser/region-controller.js")]),
 character: () => Promise.all([import("./settings-controller.js"), import("./avatar-settings-controller.js"), import("./pet-controller.js"), import("../avatar/avatar-picker-controller.js")]),
 connections: () => Promise.all([
  import("./settings-controller.js"), import("./runner-controller.js"), import("./client-connections-controller.js"),
  import("./game-media-settings-controller.js"), import("./hosted-chat-controller.js"), import("./maintenance-connections-controller.js"),
 ]),
 data: () => import("./data-portability-controller.js"),
 world: () => import("./world-controller.js"),
};
function panelKind(url: URL) {
 const target = url.searchParams.get("worldSettings") === "1" ? "world" : url.searchParams.get("view");
 return target && Object.hasOwn(controllers, target) ? target as keyof typeof controllers : undefined;
}

export function installWorkspacePanels(workspace: HTMLElement, signal: AbortSignal) {
 const links = "#matie-game-chat, #matie-game-taste, .personal-game-menu a:not(.personal-game-signout)";
 let loading: AbortController | undefined;
 let active: HTMLElement | undefined, opener: HTMLElement | undefined;
 let home = location.href, opened = "";
 const dismiss = () => {
  loading?.abort();
  active?.querySelector("dialog")?.close();
  active?.remove(); active = undefined;
  workspace.removeAttribute("data-personal-panel");
  const control = opener?.isConnected ? opener : workspace.querySelector<HTMLElement>("#matie-game-settings");
  control?.focus({ preventScroll: true });
 };
 const close = () => {
  if (location.href === opened && history.state?.matiePanel === opened) history.back();
  else { history.replaceState(history.state, "", home); dismiss(); }
 };
 async function open(link: HTMLAnchorElement, url: URL, kind: keyof typeof controllers, restore = false) {
  if (loading || active) return;
  const menu = link.closest("details");
  opener = menu?.querySelector("summary") ?? link;
  if (menu) menu.open = false;
  if (!restore) home = location.href;
  workspace.dataset.personalPanel = kind;
  const request = loading = new AbortController();
  const error = workspace.querySelector<HTMLElement>("[data-workspace-error]")!;
  error.hidden = true;
  const template = kind === "world" && workspace.querySelector<HTMLTemplateElement>("template[data-world-panel]");
  const finish = template ? undefined : loadingPanel(workspace, link.textContent!.trim(), request);
  try {
   const [source] = await Promise.all([
    template ? document.importNode(template.content, true) : readRegion(workspace, url.href, request.signal),
    controllers[kind](),
   ]);
   if (request.signal.aborted || !workspace.isConnected) return;
   const panel = source.querySelector<HTMLElement>("matie-personal-game-panel");
   if (!panel || source instanceof HTMLElement && browserEnvironment(source).draftScope !== browserEnvironment(workspace).draftScope) {
    location.assign(url.href); return;
   }
   finish?.();
   opened = url.href;
   if (!restore) history.pushState({ ...history.state, matiePanel: opened }, "", url);
   active = panel;
   panel.querySelector("dialog")!.addEventListener("cancel", event => { event.preventDefault(); close(); }, { capture: true });
   workspace.querySelector(".personal-main")!.append(panel);
  } catch (reason) {
   if (request.signal.aborted) return;
   error.querySelector("p")!.textContent = errorMessage(reason);
   error.querySelector("a")!.href = url.href;
   error.hidden = false;
  } finally {
   finish?.();
   if (loading === request) {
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
  if (active?.contains(link) && link.matches(".personal-game-panel__close")) { event.preventDefault(); close(); return; }
  if (!link.matches(links)) return;
  const url = new URL(link.href), kind = panelKind(url);
  if (!kind || url.origin !== location.origin || url.pathname !== location.pathname) return;
  event.preventDefault();
  void open(link, url, kind);
 }, { signal });
 window.addEventListener("popstate", () => {
  const url = new URL(location.href), kind = panelKind(url);
  if (active && kind === workspace.dataset.personalPanel) return;
  if (active || loading) dismiss();
  if (!kind) return;
  const link = Array.from(workspace.querySelectorAll<HTMLAnchorElement>(links)).find(a => panelKind(new URL(a.href)) === kind);
  if (link) void open(link, url, kind, true);
 }, { signal });
 signal.addEventListener("abort", () => loading?.abort(), { once: true });
}
