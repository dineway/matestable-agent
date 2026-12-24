import { createMatieClient, MatieClientError, type MatieClient } from "../http.js";

/** Serializable browser configuration. Never include provider or bearer secrets. */
export interface BrowserEnvironment {
 apiBase: string;
 headers?: Record<string, string>;
 draftScope: string;
 writable: boolean;
}

/** Ephemeral host capabilities. They are never serialized into server HTML. */
export interface BrowserRuntime {
 client: MatieClient;
 readPage(href: string, signal?: AbortSignal): Promise<Response>;
 navigate(href: string): Promise<void>;
 image?(src: string, signal?: AbortSignal): Promise<Blob>;
}
const runtimes = new WeakMap<Element, BrowserRuntime>();
export function connectBrowserRuntime(element: Element, runtime: BrowserRuntime) {
 runtimes.set(element, runtime);
 return () => { if (runtimes.get(element) === runtime) runtimes.delete(element); };
}
function runtimeFor(element: Element): BrowserRuntime | undefined {
 for (let current: Element | null = element; current; current = current.parentElement) {
  const runtime = runtimes.get(current); if (runtime) return runtime;
 }
}
export async function navigateMatie(element: Element, href: string) {
 const runtime = runtimeFor(element);
 if (runtime) await runtime.navigate(href); else location.assign(href);
}
export async function readMatieImage(element: Element, src: string, signal?: AbortSignal) {
 const runtime = runtimeFor(element);
 if (runtime?.image) return runtime.image(src, signal);
 const source = new URL(src, location.href);
 if (source.origin !== location.origin) throw new Error("Use this instance's authenticated media endpoint.");
 const response = await fetch(source, { headers: browserEnvironment(element).headers, credentials: "same-origin", cache: "no-store", signal });
 if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Image unavailable");
 return response.blob();
}

export function jsonScript(value: unknown) {
 return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export function readData<T>(element: ParentNode, selector = ':scope > script[type="application/json"]'): T {
 const source = element.querySelector(selector);
 if (!source?.textContent) throw new Error("Matie configuration is missing. Reload the page.");
 return JSON.parse(source.textContent) as T;
}

export function browserEnvironment(element: Element): BrowserEnvironment {
 const boundary = element.closest("[data-matie-environment]");
 if (!boundary) throw new Error("Render this component inside a Matie environment.");
 return readData<BrowserEnvironment>(boundary, ':scope > script[data-matie-config]');
}

export function browserClient(element: Element) {
 const runtime = runtimeFor(element); if (runtime) return runtime.client;
 const environment = browserEnvironment(element);
 const endpoint = new URL(environment.apiBase, location.href);
 if (endpoint.origin !== location.origin) throw new Error("Browser requests must use a same-origin Matie API.");
 return createMatieClient({ baseUrl: endpoint.pathname, headers: () => environment.headers ?? {} });
}

export function errorMessage(reason: unknown) {
 return reason instanceof Error ? reason.message : "Your work could not be saved. Please retry.";
}

export function showError(element: HTMLElement, reason: unknown) {
 element.textContent = errorMessage(reason);
 element.hidden = false;
 element.dispatchEvent(new CustomEvent("matie:request-error", { bubbles: true, detail: reason }));
}

/** Fetch fresh server HTML rather than maintaining a second browser template. */
export async function readRegion(element: HTMLElement, href = element.closest<HTMLElement>("[data-matie-page]")?.dataset.matiePage ?? location.href, signal?: AbortSignal) {
 const id = element.dataset.matieRegion;
 if (!id) throw new Error("The Matie region has no identifier.");
 const url = new URL(href, location.href);
 if (url.origin !== location.origin) throw new Error("Page fragments must come from this Matie instance.");
 const boundary = element.closest("[data-matie-environment]");
 const headers = boundary ? browserEnvironment(element).headers : undefined;
 const runtime = runtimeFor(element);
 const response = runtime ? await runtime.readPage(url.href, signal) : await fetch(url, { signal, credentials: "same-origin", cache: "no-store", headers: { ...headers, Accept: "text/html", "X-Matie-Region": id } });
 if (!response.ok) {
  const failure = await response.json().catch(() => null);
  throw new MatieClientError(typeof failure?.message === "string" ? failure.message : "The page could not refresh. Your saved work is safe; please retry.", response.status, typeof failure?.error === "string" ? failure.error : undefined);
 }
 const page = new DOMParser().parseFromString(await response.text(), "text/html");
 const fresh = page.querySelector<HTMLElement>(`[data-matie-region="${CSS.escape(id)}"]`);
 if (!fresh) throw new Error("Your session may have expired. Sign in again and reload this page.");
 return document.importNode(fresh, true);
}

export async function refreshRegion(element: HTMLElement, accept?: (fresh: HTMLElement) => boolean, signal?: AbortSignal) {
 const fresh = await readRegion(element, undefined, signal);
 if (!element.isConnected || signal?.aborted || (accept && !accept(fresh))) return;
 const openDetails = new Set(Array.from(element.querySelectorAll("details[open][data-detail]")).map(item => item.getAttribute("data-detail")));
 for (const detail of fresh.querySelectorAll("details[data-detail]")) detail.toggleAttribute("open", openDetails.has(detail.getAttribute("data-detail")));
 element.replaceWith(fresh);
 fresh.dispatchEvent(new CustomEvent("matie:region-refreshed", { bubbles: true }));
}
