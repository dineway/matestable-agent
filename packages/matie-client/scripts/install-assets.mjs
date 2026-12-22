#!/usr/bin/env node
import { readFile, writeFile, mkdir, lstat, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { avatarPreset, presetFolder } from "@matestable/matie-contracts/avatar-catalog";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const safePath = path => typeof path === "string" && /^(fonts\/figtree|images\/matie|vendor\/matie-maplibre)\/[a-zA-Z0-9_./-]+$/.test(path) && !path.split("/").some(part => !part || part === "." || part === "..");
async function existing(path) {
 try { const stat = await lstat(path); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Expected a regular SDK asset: ${path}`); return await readFile(path); }
 catch (error) { if (error.code === "ENOENT") return null; throw error; }
}
async function checkParents(root, relative) {
 let current = root;
 for (const part of ["", ...relative.split("/").slice(0, -1)]) {
  if (part) current = join(current, part);
  try { const stat = await lstat(current); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`SDK assets cannot replace or follow this directory: ${current}`); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
 }
}
/** A lossless first frame for the selected preset while its full animation is in flight. */
export async function presetPreview(publicDirectory, preset, sharp) {
 const look = avatarPreset(preset);
 if (!look) return null;
 const src = presetFolder(look) + "/" + look.sheet;
 await checkParents(publicDirectory, src.slice(1));
 const sheet = await existing(join(publicDirectory, src.slice(1)));
 if (!sheet || digest(sheet) !== look.sha256) return null;
 const bytes = await sharp(sheet).extract({ left: 0, top: 0, width: 192, height: 208 }).webp({ lossless: true }).toBuffer();
 return { src, poster: "data:image/webp;base64," + bytes.toString("base64") };
}

export async function installMatieAssets(publicDirectory, { sourceRoot = packageRoot, preset, loadPreset } = {}) {
 const target = resolve(publicDirectory), manifest = JSON.parse(await readFile(join(sourceRoot, "asset-manifest.json"), "utf8"));
 const metadata = JSON.parse(await readFile(join(sourceRoot, "package.json"), "utf8"));
 if (manifest.format !== "matie-assets/1" || !manifest.files || Object.keys(manifest.files).some(path => !safePath(path))) throw new Error("Invalid Matie asset manifest.");
 const generated = new Map();
 if (metadata.dependencies?.["maplibre-gl"]) {
  const library = dirname(createRequire(join(sourceRoot, "package.json")).resolve("maplibre-gl/package.json"));
  const { version } = JSON.parse(await readFile(join(library, "package.json"), "utf8"));
  if (version !== metadata.dependencies["maplibre-gl"] || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Install the MapLibre version pinned by this Matie SDK before preparing assets.");
  // Raw module workers avoid dev-server transforms that inject window-only code.
  for (const name of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs", "LICENSE.txt"]) {
   const path = `vendor/matie-maplibre/${version}/${name}`;
   const bytes = await readFile(join(library, name === "LICENSE.txt" ? name : `dist/${name}`));
   generated.set(path, bytes); manifest.files[path] = digest(bytes);
  }
 }
 const recordPath = join(target, ".matie-sdk-assets.json"), recordBytes = await existing(recordPath);
 const previous = recordBytes ? JSON.parse(recordBytes.toString()) : { files: {} };
 if (!previous.files || Object.keys(previous.files).some(path => !safePath(path))) throw new Error("Invalid installed Matie asset manifest.");
 // The deployment retains only the selected public sprite. A rebuild can use its verified local copy.
 if (preset) {
  const look = avatarPreset(preset);
  if (!look) throw new Error("Choose a known Matie preset before building.");
  const path = presetFolder(look).slice(1) + "/" + look.sheet;
  if (!(path in manifest.files)) {
   await checkParents(target, path);
   const current = await existing(join(target, path));
   if (current && digest(current) !== look.sha256 && digest(current) !== previous.files[path])
    throw new Error(`Keep your customized asset outside SDK-owned paths before upgrading: ${path}. No files were changed.`);
   const bytes = current && digest(current) === look.sha256 ? current : await loadPreset?.(look);
   if (!bytes || bytes.length !== look.bytes || digest(bytes) !== look.sha256)
    throw new Error("Could not verify the selected Matie sprite. No files were changed.");
   generated.set(path, bytes);
   manifest.files[path] = look.sha256;
  }
 }
 const writes = [], removals = [], preserved = [];
 for (const [path, hash] of Object.entries(manifest.files)) {
  await checkParents(target, path);
  const bytes = generated.get(path) ?? await readFile(join(sourceRoot, "assets", path));
  if (digest(bytes) !== hash) throw new Error(`Installed SDK asset is damaged: ${path}`);
  const current = await existing(join(target, path));
  if (current && digest(current) !== hash && digest(current) !== previous.files[path])
   throw new Error(`Keep your customized asset outside SDK-owned paths before upgrading: ${path}. No files were changed.`);
  if (!current || digest(current) !== hash) writes.push({ path, bytes });
 }
 for (const [path, hash] of Object.entries(previous.files)) {
  if (path in manifest.files) continue;
  await checkParents(target, path);
  const current = await existing(join(target, path));
  if (current && digest(current) === hash) removals.push(path);
  else if (current) preserved.push(path);
 }
 // Validate every destination before replacing any known package-owned assets.
 for (const { path, bytes } of writes) { await mkdir(dirname(join(target, path)), { recursive: true }); await writeFile(join(target, path), bytes); }
 for (const path of removals) await rm(join(target, path));
 await mkdir(target, { recursive: true });
 await writeFile(recordPath, JSON.stringify({ format: manifest.format, version: metadata.version, files: manifest.files }, null, 2) + "\n");
 return { version: metadata.version, written: writes.length, removed: removals.length, preserved };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
 try { console.log(JSON.stringify(await installMatieAssets(process.argv[2] ?? "public"))); }
 catch (error) { console.error(error.message); process.exitCode = 1; }
}
