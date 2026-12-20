import { PLAYGROUND_PROTOCOL, officialPlaygroundLinks, type PlaygroundExtension, type PlaygroundIdentity } from "@matestable/matie-contracts/official-playground";

import { createMatieClient, MatieClientError } from "../http.js";

type Grant = { token: string; expiresAt: string };
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

export class PlaygroundClient {
	readonly officialOrigin: string;
	onAccessLost?: (message: string) => void;
	private grant: Grant | null = null;
	private renewing: Promise<void> | null = null;
	constructor(officialOrigin: string) {
		const origin = new URL(officialOrigin);
		if (origin.origin !== officialOrigin || !["https:", "http:"].includes(origin.protocol)) throw Error("Choose a valid Matestable origin.");
		this.officialOrigin = officialOrigin;
	}
	private async response(path: string, data?: unknown, token = this.grant?.token, signal?: AbortSignal) {
		if (!/^[a-z][a-z0-9\-/?:%=&._]*$/i.test(path) || path.includes("..")) throw Error("Invalid Playground request.");
		let response: Response;
		try {
			response = await fetch(`${this.officialOrigin}/api/matie/playground/${path}`, { method: data === undefined ? "GET" : "POST", credentials: "omit", cache: "no-store",
				headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data === undefined ? {} : { "Content-Type": "application/json" }) }, body: data === undefined ? undefined : JSON.stringify(data), signal: signal ?? AbortSignal.timeout(140_000) });
		} catch (error) {
			if (error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError"))
				throw new Error("Your Playground could not reach Matestable. Check your connection and retry.", { cause: error });
			throw error;
		}
		if (!response.ok) {
			const error = await response.json().catch(() => null);
			const message = error?.message || "Your Playground could not connect. Retry or open the official Playground.";
			if ([401, 403].includes(response.status)) { this.grant = null; this.onAccessLost?.(message); }
			throw new MatieClientError(message, response.status, error?.error);
		}
		return response;
	}
	private async renew() {
		if (!this.grant || Date.parse(this.grant.expiresAt) > Date.now() + 30_000) return;
		if (!this.renewing) this.renewing = this.response("renew", {}).then(response => response.json()).then(grant => { this.grant = grant; }).finally(() => { this.renewing = null; });
		await this.renewing;
	}
 async request<T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  await this.renew();
  const result = await (await this.response(path, data, this.grant?.token, signal)).json();
  return (path.startsWith("extensions/") ? result : officialPlaygroundLinks(result, this.officialOrigin)) as T;
 }
 /** A same-origin Astro read uses the current in-memory grant, without serializing it. */
 async document(href: string, signal?: AbortSignal) {
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin || url.username || url.password) throw new Error("Read Playground pages from this Site only.");
  await this.renew();
  const response = await fetch(url, { credentials: "omit", cache: "no-store", redirect: "error", signal,
   headers: { Accept: "text/html", ...(this.grant ? { Authorization: `Bearer ${this.grant.token}` } : {}) } });
  if ([401, 403].includes(response.status)) {
   this.grant = null; this.onAccessLost?.("Reconnect your Playground to continue. Your game is kept on Matestable.");
  }
  return response;
 }
 /** Adapt authenticated official JSON operations to the native SDK controls. */
 nativeClient() {
  const prefix = "/__matie-official/";
  return createMatieClient({ baseUrl: prefix, fetch: async (input, init) => {
   const path = String(input);
   if (!path.startsWith(prefix)) throw new Error("Use an official Playground operation.");
   const body = init?.body === undefined ? undefined : JSON.parse(String(init.body));
   return Response.json(await this.request(path.slice(prefix.length), body, init?.signal ?? undefined));
  } });
 }
	async image(src: string, signal?: AbortSignal): Promise<Blob> {
		const url = new URL(src, this.officialOrigin);
		if (url.origin !== this.officialOrigin || !/^\/api\/mate\/matie\/travel\/rewards\/[^/]+\/image\/?$/.test(url.pathname)) throw Error("This private picture is unavailable.");
		await this.renew();
		return (await this.response(url.pathname.replace("/api/mate/matie/", ""), undefined, this.grant?.token, signal)).blob();
	}
	readTheme(namespace: string) { return this.request<PlaygroundExtension>(`extensions/${namespace}`); }
	saveTheme(namespace: string, data: PlaygroundExtension) { return this.request<PlaygroundExtension>(`extensions/${namespace}`, data); }
	async signIn() {
		const verifier = random(), state = random();
		const challenge = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
		sessionStorage.setItem("matie-playground-login", JSON.stringify({ verifier, state, at: Date.now() }));
		const url = new URL("/matie/playground/connect/", this.officialOrigin);
		url.search = new URLSearchParams({ site: window.location.origin + "/", challenge, state }).toString();
		window.location.assign(url);
	}
	async connect(): Promise<{ identity: PlaygroundIdentity; owner: boolean }> {
		if (window.parent !== window) {
			const requestId = random();
			await new Promise<void>((resolve, reject) => {
				const stop = () => { clearInterval(interval); clearTimeout(timeout); window.removeEventListener("message", receive); };
				const receive = (event: MessageEvent) => {
					if (event.origin !== this.officialOrigin || event.source !== window.parent || event.data?.protocol !== PLAYGROUND_PROTOCOL || event.data?.type !== "connect" || event.data.requestId !== requestId) return;
					this.grant = event.data.grant; stop(); resolve();
				};
				window.addEventListener("message", receive);
				const send = () => window.parent.postMessage({ protocol: PLAYGROUND_PROTOCOL, type: "ready", requestId }, this.officialOrigin);
				const interval = setInterval(send, 1000), timeout = setTimeout(() => { stop(); reject(Error("The Matestable connection did not respond.")); }, 15_000);
				send();
			});
		} else {
			const hash = new URLSearchParams(window.location.hash.slice(1)), code = hash.get("matie-code");
			if (code) {
				history.replaceState(history.state, "", window.location.pathname + window.location.search);
				let saved;
				try { saved = JSON.parse(sessionStorage.getItem("matie-playground-login") || "null"); } catch { /* An invalid login must be restarted. */ }
				sessionStorage.removeItem("matie-playground-login");
				if (!saved || saved.state !== hash.get("state") || Date.now() - saved.at > 15 * 60_000) throw Error("This sign-in has expired. Connect again from your Playground.");
				this.grant = await (await this.response("exchange", { code, verifier: saved.verifier }, undefined)).json();
			}
		}
		const result = await this.request<{ identity: PlaygroundIdentity; owner: boolean }>("identity");
		if (window.parent !== window) window.parent.postMessage({ protocol: PLAYGROUND_PROTOCOL, type: "loaded" }, this.officialOrigin);
		return result;
	}
	close(returnHref?: string) {
		if (window.parent !== window) window.parent.postMessage({ protocol: PLAYGROUND_PROTOCOL, type: "close" }, this.officialOrigin);
		else {
			const destination = new URL(returnHref ?? "/profile/matie/settings/", this.officialOrigin);
			if (destination.origin !== this.officialOrigin) throw Error("Return to your Matie on Matestable.");
			window.location.assign(destination);
		}
	}
}
