import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";

export const issuer = "https://auth.openai.com", resource = "https://api.openai.com/v1";
export const planScope = "chatgpt.tokens.use.direct", scopes = `openid profile email offline_access resource.invoke ${planScope}`;
export const tokenUrl = `${issuer}/api/accounts/oauth/token`, revokeUrl = `${issuer}/api/accounts/oauth/revoke`;
export const registrationId = "dynamic_agent_client";
export const terminalRefresh = new Set(["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"]);
export type TokenResponse = { access_token: string; refresh_token?: string; id_token?: string; expires_in: number; scope?: string; earliest_refresh_at?: unknown };
const tokenSchema = z.object({ access_token: z.string().min(1).max(30_000), refresh_token: z.string().min(1).max(30_000).optional(), id_token: z.string().min(1).max(30_000).optional(), expires_in: z.number().positive().max(31_536_000), scope: z.string().max(4000).optional(), earliest_refresh_at: z.unknown().optional() });
export class PlanOAuthError extends ApiError {
 constructor(readonly providerCode: string, status: number) { super(status, "MATIE_PLAN_AUTH_FAILED", "The ChatGPT connection could not be completed. Try signing in again; no API-key fallback was used."); }
}
export async function boundedPlanJson(response: Response, limit: number): Promise<Record<string, unknown>> {
 if (!response.body) throw new PlanOAuthError("invalid_response", 502);
 const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
 try {
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) throw new PlanOAuthError("invalid_response", 502); chunks.push(value); }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PlanOAuthError("invalid_response", 502);
  return value as Record<string, unknown>;
 } catch (error) { if (error instanceof ApiError) throw error; throw new PlanOAuthError("invalid_response", 502); }
 finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
export async function tokenRequest(fetcher: typeof fetch, params: Record<string, string>, signal?: AbortSignal): Promise<TokenResponse> {
 const response = await fetcher(tokenUrl, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...params, resource }), signal: AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]) });
 const data = await boundedPlanJson(response, 100_000), nested = data.error && typeof data.error === "object" ? data.error as Record<string, unknown> : {};
 if (!response.ok) throw new PlanOAuthError(typeof data.error === "string" ? data.error : typeof nested.code === "string" ? nested.code : "oauth_unavailable", response.status);
 const parsed = tokenSchema.safeParse(data);
 if (!parsed.success) throw new PlanOAuthError("invalid_token_response", 502);
 return parsed.data;
}
export function identityVerifier(fetcher: typeof fetch) {
 const keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { timeoutDuration: 10_000, [customFetch]: (url, options) => fetcher(url, { ...options, redirect: "manual" }) });
 return async (token: string | undefined, clientId: string, nonce: string) => {
  try {
   if (!token) throw new Error("Missing ID token");
   const { payload } = await jwtVerify(token, keys, { issuer, audience: clientId, requiredClaims: ["sub", "exp", "nonce"] });
   if (payload.nonce !== nonce || !payload.sub) throw new Error("Mismatched identity");
   return { subject: payload.sub, email: typeof payload.email === "string" ? payload.email : null };
  } catch { throw new ApiError(403, "MATIE_PLAN_IDENTITY_INVALID", "The returned ChatGPT identity could not be verified. The previous connection has not been replaced."); }
 };
}
export async function authorizeLocally(options: { hostId: string; clientId: string | null; idToken?: string; email?: string | null; reconsent?: boolean; signal?: AbortSignal; open: (url: string) => void | Promise<void>; exchange: (code: string, clientId: string, verifier: string, redirectUri: string, nonce: string) => Promise<void> }) {
 options.signal?.throwIfAborted();
 const state = randomBytes(32).toString("base64url"), nonce = randomBytes(32).toString("base64url"), verifier = randomBytes(32).toString("base64url");
 let resolve!: (value: URLSearchParams) => void, reject!: (error: unknown) => void, settled = false, port = 0;
 const callback = new Promise<URLSearchParams>((yes, no) => { resolve = yes; reject = no; });
 // Register rejection handling before starting browser work so cancellation cannot become unhandled.
 void callback.catch(() => {});
 const server = createServer((request, response) => {
  const query = new URL(request.url ?? "/", "http://127.0.0.1");
  const valid = request.method === "GET" && request.headers.host === `127.0.0.1:${port}` && query.pathname === "/auth/callback" && query.searchParams.get("state") === state && ["state", "code", "client_id", "error"].every(key => query.searchParams.getAll(key).length <= 1);
  response.writeHead(valid && !settled ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'" });
  response.end(valid ? "Return to Matie to check your connection. You can close this page." : "This callback does not match a pending Matie sign-in.");
  if (valid && !settled) { settled = true; resolve(query.searchParams); }
 });
 const signal = AbortSignal.any([AbortSignal.timeout(300_000), ...(options.signal ? [options.signal] : [])]);
 const aborted = () => reject(new ApiError(409, "MATIE_PLAN_SIGN_IN_CANCELLED", "Sign-in stopped. Your previous connection is kept."));
 signal.addEventListener("abort", aborted, { once: true });
 try {
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  port = (server.address() as { port: number }).port;
  const redirectUri = `http://127.0.0.1:${port}/auth/callback`, url = new URL(`${issuer}/api/accounts/authorize`);
  url.search = new URLSearchParams({ response_type: "code", client_id: options.clientId ?? registrationId, redirect_uri: redirectUri, scope: scopes, resource, state, nonce,
   code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", ext_agent_host_id: options.hostId }).toString();
  if (!options.clientId) url.searchParams.set("agent_name_hint", "Matie");
  else { if (options.idToken) url.searchParams.set("id_token_hint", options.idToken); if (options.email) url.searchParams.set("login_hint", options.email); }
  if (options.reconsent) url.searchParams.set("prompt", "consent");
  signal.throwIfAborted(); await options.open(url.toString());
  const result = await callback;
  if (result.has("error")) throw new ApiError(403, "MATIE_PLAN_CONSENT_DECLINED", "ChatGPT sign-in was not approved. Your previous connection is kept.");
  const clientId = result.get("client_id") ?? options.clientId, code = result.get("code");
  if (!clientId || clientId === registrationId || !/^[a-zA-Z0-9_-]{1,200}$/.test(clientId) || (options.clientId && clientId !== options.clientId) || !code || code.length > 10_000)
   throw new ApiError(400, "MATIE_PLAN_CALLBACK_INVALID", "ChatGPT registration did not finish. Start a new sign-in; the previous account is unchanged.");
  await options.exchange(code, clientId, verifier, redirectUri, nonce);
 } finally { signal.removeEventListener("abort", aborted); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}
