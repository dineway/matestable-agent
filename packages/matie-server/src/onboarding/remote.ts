import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { onboardDestinationSchema } from "@matestable/matie-contracts/onboarding";

const originSchema = onboardDestinationSchema.refine(value => new URL(value).href === new URL(value).origin + "/");
export const onboardCredentialSchema = z.discriminatedUnion("kind", [
 z.object({ kind: z.literal("official"), origin: originSchema, key: z.string().regex(/^[A-Za-z0-9_-]{43}$/), connectionId: z.uuid(), email: z.email().optional(), method: z.enum(["email", "x"]).optional() }).strict(),
 z.object({ kind: z.literal("personal"), origin: originSchema, clientKey: z.string().regex(/^matie-client-[A-Za-z0-9_-]{43}$/), siteAccess: z.string().min(1).max(12000).optional() }).strict(),
]).refine(value => value.kind !== "official" || value.method === "x" || Boolean(value.email),
 "An email-code connection requires its saved address.");
export type OnboardCredential = z.infer<typeof onboardCredentialSchema>;

export async function onboardFetch(origin: string, path: string, options: { credential?: OnboardCredential; input?: unknown; requestId?: string; fetch?: typeof fetch } = {}) {
 if (!originSchema.safeParse(origin).success || !/^\/[a-z][a-zA-Z0-9/_-]*(?:\?[a-zA-Z0-9%=&_.-]*)?$/.test(path))
  throw new ApiError(400, "MATIE_AGENT_DESTINATION_INVALID", "Choose the saved canonical runtime and a documented API path.");
 const headers: Record<string, string> = { Accept: "application/json", "Matie-API-Version": "1" };
 const credential = options.credential;
 if (credential && credential.origin !== origin) throw new ApiError(403, "MATIE_AGENT_ORIGIN_CHANGED", "Never send a saved credential to a different runtime.");
 if (credential?.kind === "official") headers.Authorization = `Bearer ${credential.key}`;
 if (credential?.kind === "personal") {
  headers["Matie-Client-Key"] = credential.clientKey;
  if (credential.siteAccess) headers.Authorization = `Bearer ${credential.siteAccess}`;
 }
 if (options.input !== undefined) {
  if (!z.uuid().safeParse(options.requestId).success) throw new ApiError(400, "MATIE_OWNER_REQUEST_REQUIRED", "Supply the UUID for this explicit owner request; reuse it on retry.");
  headers.Origin = new URL(origin).origin;
  headers["Content-Type"] = "application/json"; headers["Matie-Owner-Request"] = options.requestId!;
 }
 let response: Response;
 try { response = await (options.fetch ?? fetch)(new URL(path, origin), { method: options.input === undefined ? "GET" : "POST", headers,
  ...(options.input === undefined ? {} : { body: JSON.stringify(options.input) }), redirect: "manual", signal: AbortSignal.timeout(180_000) }); }
 catch { throw new ApiError(503, "MATIE_AGENT_RUNTIME_UNAVAILABLE", "The runtime could not be reached. Keep the saved workspace and retry its status."); }
 if (response.status >= 300 && response.status < 400) throw new ApiError(403, "MATIE_AGENT_HOST_ACCESS_REQUIRED", "Sign in through the runtime's supported private hosting flow. Redirects never receive the private Matie credential.");
 const reader = response.body?.getReader();
 let size = 0; const chunks: Uint8Array[] = [];
 if (reader) try {
  for (;;) { const { value, done } = await reader.read(); if (done) break;
   size += value.length; if (size > 34_000_000) throw new ApiError(413, "MATIE_AGENT_RESPONSE_TOO_LARGE", "Read a smaller part of the saved runtime result."); chunks.push(value);
  }
 } finally { await reader.cancel(); }
 const text = Buffer.concat(chunks).toString("utf8");
 const contentType = response.headers.get("Content-Type") ?? "";
 if (!contentType.includes("application/json")) {
  if (!response.ok) throw new ApiError(response.status, "MATIE_AGENT_RESPONSE_INVALID", "The runtime did not return an API response. Check its hosting access and status.");
  return { contentType, stream: text };
 }
 let result: any;
 try { result = JSON.parse(text); } catch { throw new ApiError(503, "MATIE_AGENT_RESPONSE_INVALID", "The runtime returned an incomplete response. Read its saved status before retrying."); }
 if (!response.ok) throw new ApiError(response.status, typeof result.error === "string" ? result.error : typeof result.code === "string" ? result.code : "MATIE_AGENT_REQUEST_FAILED", typeof result.message === "string" ? result.message : "Read the saved runtime status before retrying.");
 return result;
}
