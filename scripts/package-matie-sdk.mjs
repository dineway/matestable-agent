import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, readdir, copyFile, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";

// These local release candidates keep bootstrap installers reproducible before registry publication.
const directory = await mkdtemp(join(tmpdir(), "matie-sdk-pack-"));
try {
 const packages = [];
 for (const name of ["contracts", "server", "client"]) {
  const source = resolve("packages", `matie-${name}`), metadata = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
  execFileSync("pnpm", ["pack", "--pack-destination", directory], { cwd: source, stdio: "pipe" });
  const file = `${metadata.name.replace(/^@/, "").replace("/", "-")}-${metadata.version}.tgz`, bytes = await readFile(join(directory, file));
  packages.push({ name: metadata.name, version: metadata.version, file, sha256: createHash("sha256").update(bytes).digest("hex") });
 }
 const releasesPath = resolve("skills/matie-playground-build/assets/sdk-releases.json"), releases = JSON.parse(await readFile(releasesPath, "utf8"));
 for (const item of packages) {
  const existing = releases.packages.find(release => release.name === item.name && release.version === item.version);
  if (existing && existing.sha256 !== item.sha256) throw new Error(`Assign a new SDK version before changing an existing artifact: ${item.name}@${item.version}`);
  if (!existing) releases.packages.push(item);
 }
 for (const skill of ["matie-create", "matie-playground-build"]) {
  const root = resolve("skills", skill, "assets/starter"), vendor = join(root, "vendor"), metadata = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  await mkdir(vendor, { recursive: true });
  for (const file of await readdir(vendor)) if (/^(?:dineway-ai|matestable)-matie-.*\.tgz$/.test(file)) await rm(join(vendor, file));
  const required = packages.filter(item => item.name in metadata.dependencies);
  metadata.overrides ??= {};
  for (const item of required) {
   await copyFile(join(directory, item.file), join(vendor, item.file));
   const dependency = `file:vendor/${item.file}`;
   metadata.dependencies[item.name] = dependency;
   metadata.overrides[item.name] = dependency;
  }
  await writeFile(join(root, "package.json"), JSON.stringify(metadata, null, 2) + "\n");
  await writeFile(join(root, "sdk-artifacts.json"), JSON.stringify({ format: "matie-sdk-artifacts/1", published: false, packages: required }, null, 2) + "\n");
 }
 const wiringPath = resolve("skills/matie-create/assets/template-wiring.json"), wiring = JSON.parse(await readFile(wiringPath, "utf8"));
 wiring.files = [...wiring.files.filter(file => !file.startsWith("vendor/") && file !== "sdk-artifacts.json"), "sdk-artifacts.json", ...packages.map(item => `vendor/${item.file}`)].sort();
 await writeFile(wiringPath, JSON.stringify(wiring, null, 2) + "\n");
 await writeFile(releasesPath, JSON.stringify(releases, null, 2) + "\n");
 console.log("Packed SDK release candidates for both starters. Registry publication remains separate.");
} finally { await rm(directory, { recursive: true, force: true }); }
