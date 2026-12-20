import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { GameMediaStorage } from "../personal/game-media-storage.ts";

export function preparationStorage(directory: string): GameMediaStorage {
 const root = join(directory, "media");
 const path = (key: string) => join(root, createHash("sha256").update(key).digest("hex") + ".json");
 return {
  async put(key, image) {
   await mkdir(root, { recursive: true, mode: 0o700 });
   const target = path(key), temporary = target + ".tmp";
   await writeFile(temporary, JSON.stringify({ mime: image.mime, data: Buffer.from(image.bytes).toString("base64") }), { mode: 0o600 });
   await rename(temporary, target);
  },
  async get(key) {
   try { const image = JSON.parse(await readFile(path(key), "utf8")); return { mime: image.mime, bytes: new Uint8Array(Buffer.from(image.data, "base64")) }; }
   catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  },
  async delete(key) { await rm(path(key), { force: true }); },
 };
}
