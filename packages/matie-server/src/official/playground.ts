import { officialPlaygroundLinks, type PlaygroundExtension, type PlaygroundIdentity } from "@matestable/matie-contracts/official-playground";
import type { TravelState } from "@matestable/matie-contracts/travel/types";
import { ApiError } from "@matestable/matie-contracts/errors";

export const officialPlaygroundHeaders = {
 "Cache-Control": "private, no-store", Vary: "Authorization, Origin",
 "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex",
};
export interface OfficialPlaygroundConfig { officialOrigin: string; namespace: string; appearance?: string }

/** Bind reads to this request and its grant. Official APIs remain the authority. */
export function createOfficialPlayground(request: Request, config: OfficialPlaygroundConfig, fetcher: typeof fetch = fetch) {
 const official = new URL(config.officialOrigin), site = new URL(request.url);
 if (official.origin !== config.officialOrigin || official.protocol !== "https:" && !(official.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(official.hostname))) throw new Error("Use a secure official Matestable origin.");
 if (!/^[a-z][a-z0-9-]{0,63}$/.test(config.namespace)) throw new Error("Choose a valid Playground theme namespace.");
 const authorization = request.headers.get("Authorization");
 if (authorization && !/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization)) throw new ApiError(401, "PLAYGROUND_GRANT_INVALID", "Reconnect your Playground to continue.");
 const headers = new Headers({ Origin: site.origin, Accept: "application/json" });
 if (authorization) headers.set("Authorization", authorization);
 const read = async <T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> => {
  const url = new URL(path, `${official.origin}/api/matie/playground/`);
  const operation = url.pathname.replace(/^\/api\/matie\/playground\//, "").replace(/\/$/, "");
  if (data !== undefined || url.origin !== official.origin || !url.pathname.startsWith("/api/matie/playground/") ||
   !/^(?:identity(?:\/image)?|travel\/(?:state|rewards|trips\/[a-f0-9-]{36}(?:\/diary)?)|extensions\/[a-z][a-z0-9-]{0,63})$/.test(operation)) throw new Error("Astro rendering only reads official Playground projections.");
  let response: Response;
  // Workerd supports manual redirects, so reject them before any grant can be forwarded.
  try { response = await fetcher(url, { headers, method: "GET", credentials: "omit", cache: "no-store", redirect: "manual", signal: signal ?? AbortSignal.timeout(30_000) }); }
  catch (cause) {
   const failure = new ApiError(503, "PLAYGROUND_UNREACHABLE", "Your Playground could not reach Matestable. Check your connection and retry.");
   failure.cause = cause; throw failure;
  }
  if (response.status >= 300 && response.status < 400) throw new ApiError(502, "PLAYGROUND_REDIRECT_UNEXPECTED", "The official Playground address redirected unexpectedly. Check its configuration before reconnecting.");
  if (!response.ok) {
   const failure = await response.json().catch(() => null);
   throw new ApiError(response.status, typeof failure?.error === "string" ? failure.error : "PLAYGROUND_UNAVAILABLE", typeof failure?.message === "string" ? failure.message : "Your Playground is temporarily unavailable. Your saved game is kept.");
  }
  const value = await response.json();
  return (operation.startsWith("extensions/") ? value : officialPlaygroundLinks(value, official.origin)) as T;
 };
 return {
  client: { request: read },
  async snapshot() {
   const access = await read<{ identity: PlaygroundIdentity; owner: boolean }>("identity");
   const [state, extension] = await Promise.all([read<TravelState>("travel/state/"), read<PlaygroundExtension>(`extensions/${config.namespace}`)]);
   return { ...access, state, extension };
  },
 };
}
