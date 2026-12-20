import { personalRequest, type PersonalRequestContext } from "./personal/http.js";
import { personalMcp } from "./personal/mcp.js";
import { ApiError } from "@matestable/matie-contracts/errors";

export type AstroMatieContext = { request: Request };
export type ResolveMatieRuntime = (request: Request) => PersonalRequestContext | Promise<PersonalRequestContext>;

/** Resolve identity and bindings for each request, never in a shared global. */
export function createAstroMatie(resolveRuntime: ResolveMatieRuntime) {
 async function run(request: Request, operation: (context: PersonalRequestContext) => Promise<Response>) {
  try { return await operation(await resolveRuntime(request)); }
  catch (reason) {
   if (!(reason instanceof ApiError)) throw reason;
   return Response.json({ error: reason.code, message: reason.message }, { status: reason.status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Matie-API-Version": "1" } });
  }
 }
 return {
  api: async ({ request }: AstroMatieContext) => run(request, context => personalRequest(request, context)),
  mcp: async ({ request }: AstroMatieContext) => run(request, context => personalMcp(request, context)),
  serverFetch(request: Request): typeof fetch {
   const origin = new URL(request.url).origin;
   return async (input, init) => {
    const target = input instanceof Request ? new Request(input, init) : new Request(new URL(String(input), origin), init);
    if (new URL(target.url).origin !== origin) throw new Error("The server-side Matie client only accepts same-origin API requests.");
    // The original request determines identity. A component cannot switch owners
    // by passing a different identity header in its internal read.
    return run(request, context => personalRequest(target, context));
   };
  },
 };
}
