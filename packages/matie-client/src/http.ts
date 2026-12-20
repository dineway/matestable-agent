import type { TasteDocument, TasteOverview } from "@matestable/matie-contracts/taste-ui";

export class MatieClientError extends Error {
 constructor(message: string, public status: number, public code?: string) { super(message); this.name = "MatieClientError"; }
}
export type MatieClientOptions = { baseUrl: string; fetch?: typeof fetch; headers?: () => HeadersInit };
export type MatieClient = ReturnType<typeof createMatieClient>;

export function createMatieClient(options: MatieClientOptions) {
 async function response(path: string, body?: unknown, signal?: AbortSignal, accept = "application/json"): Promise<Response> {
  const route = path.split("?", 1)[0];
  let safe = /^[a-z][a-z0-9/%_-]*(?:\?[^#]*)?$/i.test(path);
  try { safe &&= route.split("/").every(segment => !segment || /^[a-z0-9_:-]+$/i.test(decodeURIComponent(segment))); } catch { safe = false; }
  if (!safe) throw new Error("Use a relative Matie API operation.");
  const headers = new Headers(options.headers?.());
  headers.set("Accept", accept); headers.set("Matie-API-Version", "1");
  const multipart = typeof FormData !== "undefined" && body instanceof FormData;
  if (body !== undefined && !multipart) headers.set("Content-Type", "application/json");
  const requestBody = multipart ? body as FormData : body === undefined ? undefined : JSON.stringify(body);
  let result: Response;
  try {
   result = await (options.fetch ?? globalThis.fetch)(`${options.baseUrl.replace(/\/$/, "")}/${path}`, {
    method: body === undefined ? "GET" : "POST", headers, credentials: "same-origin", cache: "no-store", body: requestBody, signal,
   });
  } catch (error) {
   if (signal?.aborted || error instanceof MatieClientError || error instanceof Error && error.name === "AbortError") throw error;
   throw new MatieClientError("Could not connect to Matie. Check your connection and retry.", 0, "MATIE_NETWORK_ERROR");
  }
  if (!result.ok) {
   const failure = await result.json().catch(() => null) as {message?: unknown; error?: unknown} | null;
   throw new MatieClientError(typeof failure?.message === "string" ? failure.message : "This request could not finish. Try again.", result.status, typeof failure?.error === "string" ? failure.error : undefined);
  }
  return result;
 }
 async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const result = await response(path, body, signal);
  return result.json().catch(() => { throw new MatieClientError("Matie could not respond. Your edit is still here; try again.", result.status); }) as Promise<T>;
 }
 return {
  request, response,
  getTaste: () => request<TasteOverview>("taste"),
  getDocument: (cabinet: string) => request<TasteDocument>(`taste/document?cabinet=${encodeURIComponent(cabinet)}`),
  saveField: (input: { cabinet: string; field: string; value: string; version: string }) => request<TasteDocument>("taste/field", input),
 };
}
