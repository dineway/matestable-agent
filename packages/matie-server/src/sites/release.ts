import { z } from "zod";

const manifestUrl = "https://matestable.com/skills/matie-release.json";
const packages = {
 client: "@matestable/matie-client-sdk",
 server: "@matestable/matie-server-sdk",
 contracts: "@matestable/matie-contracts",
};
type Installed = Record<keyof typeof packages, string>;
const stable = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/);
const release = z.object({
 format: z.literal("matie-skills/1"),
 published: z.literal(true),
 packages: z.array(z.object({ name: z.string(), version: stable })).length(3),
});

export function availableUpdates(current: Installed, manifest: unknown) {
 const parsed = release.safeParse(manifest);
 if (!parsed.success) return [];
 const updates: { sdk: keyof Installed; version: string }[] = [];
 for (const sdk of Object.keys(packages) as (keyof Installed)[]) {
  const version = parsed.data.packages.find(item => item.name === packages[sdk])?.version;
  if (!version || !stable.safeParse(current[sdk]).success) return [];
  const installed = current[sdk].split(".").map(Number);
  const target = version.split(".").map(Number);
  const change = target.findIndex((value, i) => value !== installed[i]);
  if (change < 0) continue;
  // The three packages are released as one tested set. Never suggest a downgrade.
  if (target[change] < installed[change]) return [];
  updates.push({ sdk, version });
 }
 return updates;
}

/** Check a fixed public source without forwarding a Site request, credentials or user data. */
export async function playgroundRelease(current: Installed, send: typeof fetch = fetch) {
 const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
 try {
  const response = await send(manifestUrl, { credentials: "omit", redirect: "manual", signal: AbortSignal.timeout(5000) });
  if (!response.ok || !response.headers.get("Content-Type")?.includes("application/json")) throw new Error();
  const updates = availableUpdates(current, await response.json());
  return Response.json({ updates }, { headers });
 } catch {
  return new Response(null, { status: 503, headers });
 }
}
