import { personalRequest, type PersonalRequestContext } from "./personal/http.js";
import { personalMcp } from "./personal/mcp.js";
import { ApiError } from "@matestable/matie-contracts/errors";

export type AstroMatieContext = { request: Request };
export type ResolveMatieRuntime = (request: Request) => PersonalRequestContext | Promise<PersonalRequestContext>;

/** Resolve identity and bindings for each request, never in a shared global. */
export function createAstroMatie(resolveRuntime: ResolveMatieRuntime) {
 async function run(request: Request, operation: (context: PersonalRequestContext) => Promise<Response>, resolve = resolveRuntime) {
  try { return await operation(await resolve(request)); }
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
   // Share only this render's bindings so independent component reads can enter one D1 batch.
   let context: ReturnType<ResolveMatieRuntime> | undefined;
   const forRender = () => context ??= resolveRuntime(request);
   return async (input, init) => {
    const target = input instanceof Request ? new Request(input, init) : new Request(new URL(String(input), origin), init);
    if (new URL(target.url).origin !== origin) throw new Error("The server-side Matie client only accepts same-origin API requests.");
    // The original request determines identity. A component cannot switch owners
    // by passing a different identity header in its internal read.
    return run(request, resolved => personalRequest(target, resolved), forRender);
   };
  },
 };
}
