import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const starter = resolve("skills/matie-create/assets/starter");
const manifest = JSON.parse(await readFile(join(starter, "sdk-artifacts.json"), "utf8"));
const directory = await mkdtemp(join(tmpdir(), "matie-sdk-consumer-"));
try {
 await mkdir(join(directory, "vendor"));
 const dependencies = { astro: "7.4.7" };
 for (const item of manifest.packages) {
  const source = join(starter, "vendor", item.file), bytes = await readFile(source);
  if (createHash("sha256").update(bytes).digest("hex") !== item.sha256) throw new Error(`SDK archive changed: ${item.name}`);
  await copyFile(source, join(directory, "vendor", item.file));
  dependencies[item.name] = `file:vendor/${item.file}`;
 }
 const overrides = Object.fromEntries(Object.entries(dependencies).filter(([name]) => name.startsWith("@matestable/")));
 await writeFile(join(directory, "sdk-artifacts.json"), JSON.stringify(manifest));
 await writeFile(join(directory, "package.json"), JSON.stringify({ private: true, type: "module", dependencies, overrides }));
 execFileSync("npm", ["install", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"], { cwd: directory, stdio: "inherit" });
 await copyFile(resolve("test/fixtures/matie-sdk-smoke.mjs"), join(directory, "smoke.mjs"));
 execFileSync(process.execPath, ["smoke.mjs"], { cwd: directory, stdio: "inherit" });
 // Compare installed artifacts to the current canonical package source, not just a self-consistent archive manifest.
 for (const name of ["client", "server", "contracts"]) {
  const canonical = resolve("packages", `matie-${name}`), installed = join(directory, "node_modules", JSON.parse(await readFile(join(canonical, "package.json"), "utf8")).name);
  for (const folder of ["src", "dist", "scripts", "docs", "examples"]) {
   let files;
   try { files = await readdir(join(canonical, folder), { recursive: true }); }
   catch (error) { if (error.code === "ENOENT") continue; throw error; }
   for (const file of files) {
    if (!/\.(ts|tsx|astro|js|mjs|mts|css|json|md)$/.test(file)) continue;
    const expected = await readFile(join(canonical, folder, file)), actual = await readFile(join(installed, folder, file));
    if (!expected.equals(actual)) throw new Error(`Packed SDK differs from canonical source: ${name}/${folder}/${file}. Repack before delivery.`);
   }
  }
  for (const file of ["README.md", "LICENSE"]) {
   if (!(await readFile(join(canonical, file))).equals(await readFile(join(installed, file)))) throw new Error(`Packed SDK differs from canonical documentation: ${name}/${file}`);
  }
 }
 console.log("Installed npm archives match canonical source and compiled output.");
} finally { await rm(directory, { recursive: true, force: true }); }
