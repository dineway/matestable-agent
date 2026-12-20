import { mkdir, readFile, copyFile, writeFile, stat } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve, join, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const [directory, flag] = process.argv.slice(2);
try {
 if (!directory || !isAbsolute(directory) || (flag !== undefined && flag !== "--install") || process.argv.length > 4) throw Error("Usage: prepare-agent.mjs <absolute-private-workspace> [--install]");
 const workspace = resolve(directory), tools = join(workspace, "tools"), starter = fileURLToPath(new URL("../assets/starter/", import.meta.url));
 const release = JSON.parse(await readFile(join(starter, "sdk-artifacts.json"), "utf8"));
 if (release.format !== "matie-sdk-artifacts/1") throw Error("Use a maintained SDK artifact manifest.");
 const packages = release.packages.filter(item => ["@matestable/matie-server-sdk", "@matestable/matie-contracts"].includes(item.name));
 if (packages.length !== 2) throw Error("The Agent tools require both server SDK and contracts.");
 for (const item of packages) {
  const bytes = await readFile(join(starter, "vendor", item.file));
  if (createHash("sha256").update(bytes).digest("hex") !== item.sha256) throw Error("The SDK archive changed. Restore the original Skill before installing.");
 }
 await mkdir(workspace, { recursive: true, mode: 0o700 });
 const metadata = { name: "private-matie-agent-tools", private: true, type: "module", dependencies: {}, overrides: {} };
 for (const item of packages) {
  const dependency = release.published ? item.version : `file:vendor/${item.file}`;
  metadata.dependencies[item.name] = dependency; metadata.overrides[item.name] = dependency;
 }
 const existing = await stat(tools).catch(error => { if (error.code === "ENOENT") return null; throw error; });
 if (existing) {
  const current = JSON.parse(await readFile(join(tools, "package.json"), "utf8"));
  if (JSON.stringify(current) !== JSON.stringify(metadata)) throw Error("Existing Agent tools use another release or customization. Reuse them or review an explicit tools upgrade; Taste was not changed.");
 } else {
  await mkdir(join(tools, "vendor"), { recursive: true, mode: 0o700 });
  for (const item of packages) await copyFile(join(starter, "vendor", item.file), join(tools, "vendor", item.file));
  await writeFile(join(tools, "package.json"), JSON.stringify(metadata, null, 2) + "\n", { mode: 0o600, flag: "wx" });
 }
 const args = ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"];
 const command = join(tools, "node_modules/.bin/matie-onboard");
 if (flag === "--install" && !await stat(command).catch(error => { if (error.code === "ENOENT") return null; throw error; })) {
  execFileSync("npm", args, { cwd: tools, stdio: ["ignore", 2, 2] });
 }
 console.log(JSON.stringify({ workspace, tools, published: release.published,
  install: { command: "npm", args, cwd: tools },
  command,
  next: flag === "--install" ? "Run matie-onboard quick-setup with the owner's guided answers." : "Install the pinned tools, then run matie-onboard quick-setup with the owner's guided answers." }));
} catch (error) { console.error(error.message); process.exitCode = 1; }
