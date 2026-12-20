import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { runnerTokenPattern } from "@matestable/matie-contracts/model-runner";
import { LocalRunnerTransport } from "./runner.ts";

const siteAccessSchema = z.object({ origin: z.url(), token: z.string().min(1).max(20_000) }).strict();
const connectionSchema = z.object({ format: z.literal("matie-local-runner/1"), site: z.url(), apiBaseUrl: z.url(), connectionId: z.string().uuid(), token: z.string().regex(runnerTokenPattern), siteAccess: siteAccessSchema.optional() }).strict();
export type SavedRunnerConnection = z.infer<typeof connectionSchema>;
export function runnerSite(value: string) {
 const site = new URL(value);
 if (site.protocol !== "https:" || site.pathname !== "/" || site.search || site.hash || site.username || site.password) throw new ApiError(400, "MATIE_RUNNER_SITE_INVALID", "Use the HTTPS origin of your personal Site, without a path or credentials.");
 return site.origin;
}
const filename = (directory: string, site: string) => join(directory, `runner-${createHash("sha256").update(site).digest("hex")}.json`);
async function privateJson(path: string) {
 const info = await lstat(path);
 if (!info.isFile() || info.isSymbolicLink() || info.size > 50_000 || process.platform !== "win32" && ((info.mode & 0o077) !== 0 || process.getuid && info.uid !== process.getuid()))
  throw new ApiError(403, "MATIE_RUNNER_STORAGE_PRIVATE", "Keep this connection file private to your user account before opening it.");
 try { return JSON.parse(await readFile(path, "utf8")); } catch { throw new ApiError(400, "MATIE_RUNNER_STORAGE_INVALID", "This local connection file could not be read. Keep it for recovery."); }
}
export async function readSitesServiceAccess(path: string, site: string) {
 const result = siteAccessSchema.safeParse(await privateJson(path));
 if (!result.success || result.data.origin !== site) throw new ApiError(403, "MATIE_RUNNER_SITE_MISMATCH", "Use a private Sites service-access file for this exact Site origin.");
 return result.data;
}
export async function saveRunnerConnection(directory: string, input: SavedRunnerConnection) {
 const value = connectionSchema.parse(input), site = runnerSite(value.site);
 if (new URL(value.apiBaseUrl).origin !== site) throw new ApiError(403, "MATIE_RUNNER_SITE_MISMATCH", "The Matie API and approved Site must have the same origin.");
 new LocalRunnerTransport(value);
 const temporary = join(directory, `.runner-${randomUUID()}.tmp`);
 try { await writeFile(temporary, JSON.stringify(value), { flag: "wx", mode: 0o600 }); await rename(temporary, filename(directory, site)); }
 finally { await rm(temporary, { force: true }); }
}
export async function readRunnerConnection(directory: string, site: string): Promise<SavedRunnerConnection> {
 let value: unknown;
 try { value = await privateJson(filename(directory, site)); }
 catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ApiError(401, "MATIE_RUNNER_PAIR_REQUIRED", "Connect this computer to the Site before starting its local runner."); throw error; }
 const result = connectionSchema.safeParse(value);
 if (!result.success || result.data.site !== site || new URL(result.data.apiBaseUrl).origin !== site) throw new ApiError(403, "MATIE_RUNNER_SITE_MISMATCH", "This local connection does not match the selected Site.");
 new LocalRunnerTransport(result.data);
 return result.data;
}
