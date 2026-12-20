import { mkdir, readFile, writeFile, lstat, mkdtemp, rename, rm, cp, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { validatePetBundle } from "../dist/avatar/pet.js";

const json = value => Buffer.from(JSON.stringify(value, null, 2) + "\n");
const hash = value => createHash("sha256").update(value).digest("hex");
const receiptName = ".matie-pet.json";
async function regular(path) {
 const stat = await lstat(path);
 if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Keep managed Pet files as regular local files. Existing files are unchanged.");
 return readFile(path);
}
async function exists(path) { try { await lstat(path); return true; } catch (error) { if (error.code === "ENOENT") return false; throw error; } }

/** Installs local art only. It never changes Codex settings, MCP or model access. */
export async function installMatiePet({ bundle: input, petsDirectory, update = false }) {
 const { bundle, bytes } = await validatePetBundle(input);
 await mkdir(petsDirectory, { recursive: true });
 const root = await realpath(petsDirectory), target = join(root, bundle.pet.id), lock = `${target}.install-lock`;
 try { await mkdir(lock); } catch (error) { if (error.code === "EEXIST") throw new Error(`A Pet installation may still be running. Inspect ${lock} before retrying; no files were replaced.`); throw error; }
 let stage, backup, installed = false;
 try {
  const current = await exists(target);
  let receipt;
  if (current) {
   if (!(await lstat(target)).isDirectory() || (await lstat(target)).isSymbolicLink()) throw new Error("The existing Pet location is not a regular directory.");
   if (!update) throw new Error("This Matie is already installed. Use --update after reviewing the new file; the current Pet is unchanged.");
   receipt = JSON.parse((await regular(join(target, receiptName))).toString());
   if (receipt.format !== "matie-pet-install/1" || receipt.id !== bundle.pet.id || receipt.origin !== bundle.source.origin || !receipt.files || Object.keys(receipt.files).length !== 2
    || !Object.keys(receipt.files).every(name => ["pet.json", "spritesheet.png", "spritesheet.webp"].includes(name)) || !receipt.files["pet.json"])
    throw new Error("This Pet has no matching Matie installation record. Keep it and choose a separate destination.");
   for (const [name, expected] of Object.entries(receipt.files)) if (hash(await regular(join(target, name))) !== expected) throw new Error(`Your ${name} was customized. Keep it or resolve the changes before updating; no files were replaced.`);
   const nextImage = join(target, bundle.pet.spritesheetPath);
   if (!receipt.files[bundle.pet.spritesheetPath] && await exists(nextImage)) throw new Error("A custom image occupies the new sprite filename. Keep it before updating.");
  }
  stage = await mkdtemp(join(root, ".matie-pet-stage-"));
  if (current) await cp(target, stage, { recursive: true, dereference: false, verbatimSymlinks: true });
  if (receipt) for (const name of Object.keys(receipt.files)) await rm(join(stage, name));
  const manifest = json(bundle.pet);
  await writeFile(join(stage, "pet.json"), manifest, { mode: 0o600 });
  await writeFile(join(stage, bundle.pet.spritesheetPath), bytes, { mode: 0o600 });
  await writeFile(join(stage, receiptName), json({ format: "matie-pet-install/1", id: bundle.pet.id, origin: bundle.source.origin, mcpUrl: bundle.source.mcpUrl,
   files: { "pet.json": hash(manifest), [bundle.pet.spritesheetPath]: hash(bytes) } }), { mode: 0o600 });
  if (current) {
   backup = join(lock, "previous");
   await rename(target, backup);
  } else if (await exists(target)) throw new Error("Another Pet appeared at this location. Retry after reviewing it.");
  try { await rename(stage, target); installed = true; }
  catch (error) { if (backup) { await rename(backup, target); backup = undefined; } throw error; }
  return { directory: target, id: bundle.pet.id, displayName: bundle.pet.displayName, spriteVersionNumber: bundle.pet.spriteVersionNumber,
   source: bundle.source, memoryConnected: false, selected: false };
 } finally {
  if (stage && !installed) await rm(stage, { recursive: true, force: true });
  // A crash leaves the lock/previous copy for recovery rather than guessing which Pet won.
  if (!backup || installed) await rm(lock, { recursive: true, force: true });
 }
}
