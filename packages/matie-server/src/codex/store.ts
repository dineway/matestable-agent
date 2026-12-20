import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import lockfile from "proper-lockfile";
import { ApiError } from "@matestable/matie-contracts/errors";

const credentials = z.object({ accessToken: z.string(), refreshToken: z.string().nullable(), idToken: z.string(), scopes: z.array(z.string()), expiresAt: z.number(), earliestRefreshAt: z.number().nullable() }).strict();
const profile = z.object({ id: z.string().uuid(), label: z.string().min(1).max(80), clientId: z.string().nullable(), subject: z.string().nullable(), email: z.string().nullable(), pending: z.string().nullable(), credentials: credentials.nullable() }).strict();
const stateSchema = z.object({ format: z.literal("matie-chatgpt-plan/1"), hostId: z.string().startsWith("urn:uuid:"), active: z.string().nullable(), profiles: z.array(profile).max(20) }).strict();
export type PlanProfile = z.infer<typeof profile>;
export type PlanState = z.infer<typeof stateSchema>;

/** This directory belongs only to Matie; never point it at another application's credential store. */
export class LocalPlanStore {
 private constructor(readonly directory: string) {}
 static async open(directory: string) {
  if (!isAbsolute(directory)) throw new ApiError(400, "MATIE_PLAN_STORAGE_INVALID", "Use an absolute path for Matie's private local connection storage.");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || (process.getuid && info.uid !== process.getuid())) throw new ApiError(403, "MATIE_PLAN_STORAGE_INVALID", "Use a private local directory owned by the current user.");
  const names = await readdir(directory);
  if (names.length && !names.includes("connection.json")) throw new ApiError(409, "MATIE_PLAN_STORAGE_OCCUPIED", "Choose an empty directory for Matie's connection. Existing application files were not changed.");
  await chmod(directory, 0o700);
  const store = new LocalPlanStore(directory);
  await store.transaction(() => undefined);
  return store;
 }
 private async read(): Promise<PlanState> {
  const path = join(this.directory, "connection.json");
  try {
   const info = await lstat(path);
   if (!info.isFile() || info.isSymbolicLink() || info.size > 500_000 || (process.getuid && info.uid !== process.getuid())) throw new Error("Invalid private storage");
   await chmod(path, 0o600);
   return stateSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch (error) {
   if ((error as NodeJS.ErrnoException).code === "ENOENT") return { format: "matie-chatgpt-plan/1", hostId: `urn:uuid:${randomUUID()}`, active: null, profiles: [] };
   throw new ApiError(503, "MATIE_PLAN_STORAGE_INVALID", "Matie's local connection record could not be read. Keep it for recovery; do not replace another app's credentials.");
  }
 }
 async transaction<T>(update: (state: PlanState) => T | Promise<T>): Promise<T> {
  let release: () => Promise<void>;
  try { release = await lockfile.lock(this.directory, { stale: 120_000, retries: { retries: 100, minTimeout: 100, maxTimeout: 250 } }); }
  catch { throw new ApiError(503, "MATIE_PLAN_STORAGE_BUSY", "Another Matie process is updating this connection. Try again shortly."); }
  try {
   const state = await this.read(), result = await update(state), temporary = join(this.directory, `.connection-${randomUUID()}.tmp`);
   stateSchema.parse(state);
   try { await writeFile(temporary, JSON.stringify(state), { mode: 0o600, flag: "wx" }); await rename(temporary, join(this.directory, "connection.json")); }
   finally { await rm(temporary, { force: true }); }
   return result;
  } finally { await release(); }
 }
}
