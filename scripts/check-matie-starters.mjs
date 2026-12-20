import { readFile, stat, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { createHash } from "node:crypto";
const names = process.argv.slice(2).length ? process.argv.slice(2) : ["matie-create", "matie-playground-build"];
for (const name of names) {
 if (!["matie-create", "matie-playground-build"].includes(name)) throw new Error("Choose a maintained Matie starter.");
 const root = resolve("skills", name, "assets/starter"), pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
 for (const path of ["src/components/matie", "src/matie", "shared-source.json"]) if (await stat(join(root, path)).catch(() => null)) throw new Error(`Remove copied core source from ${name}/${path}. Consume the SDK exports.`);
 for (const path of await readdir(join(root, "src"), { recursive: true })) {
  if (/\.(?:jsx|tsx)$/.test(path)) throw new Error(`The maintained starter must use native Astro: ${name}/src/${path}`);
 }
 const page = await readFile(join(root, "src/pages/index.astro"), "utf8");
 if (!page.includes("@matestable/matie-client-sdk/components/") || !pkg.dependencies["@matestable/matie-server-sdk"]) throw new Error(`The Astro host must consume the maintained SDK exports: ${name}`);
 const sdk = JSON.parse(await readFile(join(root, "sdk-artifacts.json"), "utf8"));
 if (sdk.format !== "matie-sdk-artifacts/1") throw new Error("Invalid SDK artifact manifest.");
 for (const item of sdk.packages) {
  const relative = `vendor/${item.file}`, bytes = await readFile(join(root, relative));
  const spec = sdk.published ? item.version : `file:${relative}`;
  if (pkg.dependencies[item.name] !== spec || pkg.overrides?.[item.name] !== spec || createHash("sha256").update(bytes).digest("hex") !== item.sha256) throw new Error(`SDK dependency differs from its locked artifact: ${name}/${item.name}`);
  if (sdk.published && (!item.integrity?.startsWith("sha512-") || !item.tarball?.startsWith("https://registry.npmjs.org/"))) throw new Error(`Published SDK lacks registry evidence: ${name}/${item.name}`);
  const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
  const installed = lock.packages?.[`node_modules/${item.name}`];
  if (lock.packages?.[""].dependencies?.[item.name] !== spec || installed?.version !== item.version || (sdk.published && (installed.integrity !== item.integrity || installed.resolved !== item.tarball))) throw new Error(`SDK lockfile differs from its selected release: ${name}/${item.name}`);
  const artifact = JSON.parse(execFileSync("tar", ["-xOf", join(root, relative), "package/package.json"], { encoding: "utf8" }));
  if (item.name === "@matestable/matie-client-sdk") {
   const assets = JSON.parse(execFileSync("tar", ["-xOf", join(root, relative), "package/asset-manifest.json"], { encoding: "utf8" }));
   for (const [path, hash] of Object.entries(assets.files)) {
    const file = join(root, "public", path);
    const copy = await readFile(file).catch(error => { if (error.code !== "ENOENT") throw error; });
    if (copy && createHash("sha256").update(copy).digest("hex") !== hash)
     throw new Error(`Move customized art outside the SDK asset path before building: ${file}`);
   }
  }
  if (artifact.name !== item.name || artifact.version !== item.version) throw new Error(`SDK package metadata mismatch: ${item.name}`);
 }
 if (name === "matie-create") {
  const server = sdk.packages.find(item => item.name === "@matestable/matie-server-sdk"), map = JSON.parse(await readFile(join(root, "migration-sources.json"), "utf8"));
  for (const [target, sources] of Object.entries(map)) {
   const commands = sources.flatMap(name => execFileSync("tar", ["-xOf", join(root, "vendor", server.file), `package/migrations/${name}`], { encoding: "utf8" }).split(";").map(value => value.trim()).filter(Boolean));
   if (await readFile(join(root, target), "utf8") !== commands.map(value => value + ";").join("\n--> statement-breakpoint\n") + "\n") throw new Error(`Applied migration differs from the pinned server SDK: ${target}`);
  }
 }
 console.log(`${name}: pinned SDK artifacts and deployment wiring are coherent; no copied core source.`);
}
