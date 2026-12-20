#!/usr/bin/env node
import { readFile, writeFile, mkdir, mkdtemp, rm, lstat, realpath, chmod, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { parseArgs, isDeepStrictEqual } from "node:util";

const sdkNames = ["@matestable/matie-contracts", "@matestable/matie-server-sdk", "@matestable/matie-client-sdk"];
const previousNames = ["@dineway-ai/matie-contracts", "@dineway-ai/matie-server", "@dineway-ai/matie-client"];
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + "\n");
const hash = bytes => bytes === null ? null : createHash("sha256").update(bytes).digest("hex");
const same = (a, b) => a === null || b === null ? a === b : a.equals(b);
const safe = path => typeof path === "string" && /^[a-zA-Z0-9_.\[\]/-]+$/.test(path) && !path.startsWith("/") && !path.split("/").some(part => !part || part === "." || part === "..");
const within = (root, path) => { const part = relative(root, path); return !part || (!part.startsWith("../") && part !== ".." && !part.startsWith("/")); };

async function read(root, path) {
 if (!safe(path)) throw new Error(`Unsafe upgrade path: ${path}`);
 let current = root;
 try {
  for (const part of path.split("/")) {
   current = join(current, part);
   const stat = await lstat(current);
   if (stat.isSymbolicLink() || (current === join(root, path) ? !stat.isFile() : !stat.isDirectory()))
    throw new Error(`Upgrade requires a regular file and directories: ${path}`);
  }
  return await readFile(current);
 } catch (error) { if (error.code === "ENOENT") return null; throw error; }
}
async function readJson(root, path, optional = false) {
 const bytes = await read(root, path);
 if (!bytes) { if (optional) return null; throw new Error(`Missing upgrade input: ${path}`); }
 return JSON.parse(bytes.toString());
}
async function save(root, path, bytes, mode = 0o644) {
 await mkdir(dirname(join(root, path)), { recursive: true });
 await writeFile(join(root, path), bytes, { mode });
 await chmod(join(root, path), mode);
}

async function releaseInfo(root) {
 const manifest = await readJson(root, "sdk-artifacts.json"), metadata = await readJson(root, "package.json");
 if (manifest.format !== "matie-sdk-artifacts/1" || typeof manifest.published !== "boolean" || !Array.isArray(manifest.packages)) throw new Error("Unsupported SDK release manifest.");
 const names = manifest.packages.map(item => item.name);
 const acceptedNames = names.some(name => sdkNames.includes(name)) ? sdkNames : previousNames;
 if (new Set(names).size !== names.length || names.some(name => !acceptedNames.includes(name)) || !names.includes(acceptedNames[0]) || !names.includes(acceptedNames[2])) throw new Error("Incomplete or duplicate SDK release packages.");
 for (const item of manifest.packages) {
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(item.version)) throw new Error(`Pin an exact SDK version: ${item.name}`);
  const spec = manifest.published ? item.version : `file:vendor/${item.file}`;
  if (metadata.dependencies?.[item.name] !== spec || metadata.overrides?.[item.name] !== spec) throw new Error(`Release dependency and override must match its manifest: ${item.name}`);
  if (!manifest.published) {
   if (!safe(item.file) || item.file.includes("/") || !item.file.endsWith(".tgz")) throw new Error("Invalid SDK archive path.");
   if (hash(await read(root, `vendor/${item.file}`)) !== item.sha256 || !/^[a-f0-9]{64}$/.test(item.sha256)) throw new Error(`SDK archive fingerprint failed: ${item.name}`);
  }
 }
 return { manifest, metadata, personal: Boolean(await read(root, "migration-sources.json")) };
}

async function wiringFiles(root) {
 const files = ["astro.config.mjs", "vite.config.ts", "next.config.ts", "postcss.config.mjs", "components.json", "eslint.config.mjs", "main.tsx", "index.html", "tsconfig.json", "cloudflare-env.d.ts", "wrangler.json", "src/env.d.ts", "src/styles.css"];
 for (const directory of ["app", "components", "lib", "hooks", "src/pages", "src/lib", "worker", "scripts", "examples"]) {
  try { for (const path of await readdir(join(root, directory), { recursive: true })) {
   const name = `${directory}/${path}`;
   if ((await lstat(join(root, name))).isDirectory()) continue;
   await read(root, name); files.push(name);
  } } catch (error) { if (error.code !== "ENOENT") throw error; }
 }
 return files;
}

async function appendMigrations({ project, baseline, release, change, issues }) {
 const sourceMap = await readJson(baseline, "migration-sources.json"), targetMap = await readJson(release, "migration-sources.json"), currentMap = await readJson(project, "migration-sources.json");
 const journal = await readJson(project, "drizzle/meta/_journal.json"), targetJournal = await readJson(release, "drizzle/meta/_journal.json");
 const key = sources => JSON.stringify(sources);
 const groups = map => {
  const found = new Map(), identities = new Set();
  for (const [path, sources] of Object.entries(map)) {
   if (!/^drizzle\/\d{4,}_[a-zA-Z0-9_]+\.sql$/.test(path) || !Array.isArray(sources) || !sources.length) throw new Error("Invalid SDK migration map.");
   for (const source of sources) {
    if (!/^\d{4}_[a-zA-Z0-9_]+\.sql$/.test(source) || identities.has(source)) throw new Error("Duplicate or invalid SDK migration identity.");
    identities.add(source);
   }
   found.set(key(sources), path);
  }
  return found;
 };
 const original = groups(sourceMap), target = groups(targetMap), installed = groups(currentMap);
 if (journal.dialect !== "sqlite" || journal.version !== targetJournal.version || !Array.isArray(journal.entries)) throw new Error("Unsupported migration journal.");
 if (targetJournal.dialect !== "sqlite" || !Array.isArray(targetJournal.entries) || targetJournal.entries.length !== target.size) throw new Error("Target migration map and journal disagree.");
 for (const [index, entry] of targetJournal.entries.entries()) {
  if (entry.idx !== index || !Number.isSafeInteger(entry.when) || entry.when <= (targetJournal.entries[index - 1]?.when ?? -1) || !targetMap[`drizzle/${entry.tag}.sql`]) throw new Error("Target migration journal order or identity is invalid.");
 }
 const tags = new Set();
 let previousTime = -1;
 for (const [index, entry] of journal.entries.entries()) {
  if (entry.idx !== index || !Number.isSafeInteger(entry.when) || entry.when <= previousTime || !/^\d{4,}_[a-zA-Z0-9_]+$/.test(entry.tag) || tags.has(entry.tag)) throw new Error("Migration journal order or identity is invalid.");
  if (!await read(project, `drizzle/${entry.tag}.sql`)) throw new Error(`Recorded migration is missing: ${entry.tag}`);
  tags.add(entry.tag); previousTime = entry.when;
 }
 for (const [identity, path] of original) {
  const current = installed.get(identity), next = target.get(identity);
  if (!current || !next || !same(await read(baseline, path), await read(release, next)) || !same(await read(baseline, path), await read(project, current)) || !tags.has(current.slice(8, -4)))
   issues.push({ path: current ?? path, reason: "An existing SDK migration changed or is missing. Preserve applied SQL and reconcile its history before upgrading." });
 }
 for (const [identity, path] of installed) if (!original.has(identity)) issues.push({ path, reason: "The selected baseline does not describe the installed SDK migration history." });
 const added = [];
 for (const entry of targetJournal.entries) {
  const path = `drizzle/${entry.tag}.sql`, sources = targetMap[path];
  if (!sources || installed.has(key(sources))) continue;
  if (!original.has(key(sources))) {
   const index = journal.entries.length;
   const tag = `${String(index).padStart(4, "0")}_${entry.tag.replace(/^\d+_/, "")}`;
   const destination = `drizzle/${tag}.sql`;
   if (await read(project, destination)) { issues.push({ path: destination, reason: "A local migration already occupies the next migration identity." }); continue; }
   const sql = await read(release, path);
   if (!sql) throw new Error(`Target migration is missing: ${path}`);
   await change(destination, sql);
   currentMap[destination] = sources;
   journal.entries.push({ ...entry, idx: index, tag, when: Math.max(previousTime + 1, entry.when) });
   previousTime = journal.entries.at(-1).when;
   added.push({ path: destination, sources });
  }
 }
 if (added.length) {
  await change("migration-sources.json", jsonBytes(currentMap));
  await change("drizzle/meta/_journal.json", jsonBytes(journal));
 }
 return added;
}

/** Prepare a source-only Git patch. This never installs, migrates data, or deploys. */
export async function prepareMatieUpgrade({ projectDirectory, baselineDirectory, releaseDirectory, outputDirectory, allowUnpublished = false }) {
 const [project, baseline, release] = await Promise.all([projectDirectory, baselineDirectory, releaseDirectory].map(path => realpath(resolve(path))));
 const output = resolve(outputDirectory);
 const outputParent = await realpath(dirname(output));
 if ([project, baseline, release].some(root => within(root, join(outputParent, output.split("/").at(-1)))) || new Set([project, baseline, release]).size !== 3)
  throw new Error("Use distinct project, clean baseline, release, and an output directory outside those inputs.");
 const target = await releaseInfo(release);
 if (!target.manifest.published && !allowUnpublished) throw new Error("This target is an unpublished candidate. Use --allow-unpublished only for candidate verification.");
 const legacy = await readJson(baseline, "shared-source.json", true);
 const old = legacy ? null : await releaseInfo(baseline);
 if (old && old.personal !== target.personal || legacy && legacy.format !== (target.personal ? "matie-personal-source/1" : "matie-playground-shared-source/1")) throw new Error("The baseline and target describe different Site types.");
 const baselineRecord = legacy ? "shared-source.json" : "sdk-artifacts.json";
 if (!isDeepStrictEqual(await readJson(project, baselineRecord), await readJson(baseline, baselineRecord))) throw new Error("The selected baseline does not match the instance's recorded release.");
 const scratch = await mkdtemp(join(tmpdir(), "matie-upgrade-"));
 const changes = new Map(), issues = [], preserved = [];
 const git = (args, cwd = scratch) => execFileSync("git", ["-c", "core.attributesFile=/dev/null", "-c", "core.autocrlf=false", ...args], { cwd, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
 async function change(path, after) {
  const before = await read(project, path);
  if (same(before, after)) return;
  const mode = before === null ? 0o644 : (await lstat(join(project, path))).mode & 0o777;
  changes.set(path, { before, after, mode });
 }
 async function merge(path) {
  const [base, owner, next] = await Promise.all([read(baseline, path), read(project, path), read(release, path)]);
  if (same(base, next) || same(owner, next)) return;
  if (same(base, owner)) { await change(path, next); return; }
  if (base === null || owner === null || next === null) { issues.push({ path, reason: "Both the owner and release changed this wiring file. Reconcile it without replacing the owner's version." }); return; }
  for (const [name, bytes] of [["owner", owner], ["base", base], ["next", next]]) await writeFile(join(scratch, name), bytes);
  try { await change(path, git(["merge-file", "-p", "owner", "base", "next"])); }
  catch (error) { if (!(error.status > 0 && error.status < 128)) throw error; issues.push({ path, reason: "The three-way merge conflicts. Move or reconcile the customization through documented SDK exports." }); }
 }
 try {
  const wiring = new Set([...(await wiringFiles(baseline)), ...(await wiringFiles(release))]);
  for (const path of wiring) await merge(path);
  for (const path of target.personal ? ["theme.css", "matie.config.ts"] : ["theme.css", "playground.config.json"]) {
   if (await read(project, path) === null) { const bytes = await read(release, path); if (bytes) await change(path, bytes); }
   else preserved.push(path);
  }
  const [metadata, baseMetadata] = await Promise.all([readJson(project, "package.json"), readJson(baseline, "package.json")]);
  for (const section of ["dependencies", "devDependencies", "overrides", "scripts", "engines"]) {
   metadata[section] ??= {};
   for (const name of new Set([...Object.keys(baseMetadata[section] ?? {}), ...Object.keys(target.metadata[section] ?? {})])) {
    const owner = metadata[section][name], base = baseMetadata[section]?.[name], next = target.metadata[section]?.[name];
    if (isDeepStrictEqual(base, next)) continue;
    if (!isDeepStrictEqual(owner, base) && !isDeepStrictEqual(owner, next)) { issues.push({ path: "package.json", reason: `Preserve the owner's ${section} override for ${name}; select its compatible release explicitly.` }); continue; }
    if (next !== undefined) metadata[section][name] = next;
    else delete metadata[section][name];
   }
  }
  await change("package.json", jsonBytes(metadata));
  await change("sdk-artifacts.json", jsonBytes(target.manifest));
  for (const item of target.manifest.packages) if (!target.manifest.published) {
   const path = `vendor/${item.file}`, bytes = await read(release, path), owner = await read(project, path);
   if (owner && !same(owner, bytes)) issues.push({ path, reason: "An existing archive has different bytes under the same release identity." });
   else await change(path, bytes);
  }
  if (legacy) {
   if (!Array.isArray(legacy.files)) throw new Error("Invalid source-copy manifest.");
   const assets = {}, paths = new Set();
   for (const item of legacy.files) {
    if (!safe(item.path) || paths.has(item.path) || !/^[a-f0-9]{64}$/.test(item.sha256) || hash(await read(baseline, item.path)) !== item.sha256) throw new Error("The clean source-copy baseline failed its fingerprint check.");
    paths.add(item.path);
    const owner = await read(project, item.path);
    if (item.path.startsWith("src/")) {
     if (owner && hash(owner) !== item.sha256) issues.push({ path: item.path, reason: "Copied core was customized. Preserve it and port the customization to an SDK extension before adoption." });
     else await change(item.path, null);
    } else if (/^public\/(fonts\/figtree|images\/matie)\//.test(item.path)) {
     assets[item.path.slice(7)] = item.sha256;
     if (owner && hash(owner) !== item.sha256) issues.push({ path: item.path, reason: "Move customized SDK artwork to an owner asset path and update its reference before adoption." });
    } else throw new Error(`Unknown source-copy ownership path: ${item.path}`);
   }
   const assetRecord = "public/.matie-sdk-assets.json";
   if (await read(project, assetRecord)) issues.push({ path: assetRecord, reason: "The source-copy Site already has an asset ownership record; reconcile it before adoption." });
   else await change(assetRecord, jsonBytes({ format: "matie-assets/1", files: assets }));
   await change("shared-source.json", null);
  }
  let migrations = [];
  if (target.personal) {
   migrations = await appendMigrations({ project, baseline, release, change, issues });
   const config = await readJson(project, ".openai/hosting.json"), base = await readJson(baseline, ".openai/hosting.json"), next = await readJson(release, ".openai/hosting.json");
   for (const field of ["d1", "r2"]) {
    if (base[field] === next[field]) continue;
    if (config[field] !== base[field] && config[field] !== next[field]) issues.push({ path: ".openai/hosting.json", reason: `Keep the custom ${field} binding and adapt the new release wiring before upgrading.` });
    else config[field] = next[field];
   }
   await change(".openai/hosting.json", jsonBytes(config));
  }
  const report = {
   format: "matie-upgrade/1", ready: issues.length === 0, source: legacy ? "source-copy" : "sdk", published: target.manifest.published,
   from: old?.manifest.packages.map(({ name, version }) => ({ name, version })) ?? null,
   to: target.manifest.packages.map(({ name, version }) => ({ name, version })), issues, preserved, migrations,
   changes: [...changes].map(([path, { before, after }]) => ({ path, before: hash(before), after: hash(after) })),
   next: ["Review the patch and reconcile all reported conflicts.", "Back up the existing lockfile and source; obtain and verify a private data backup before migrations.", "Use git apply --check, then git apply in the existing Sites source checkout.", "Regenerate the npm lockfile, install using the Sites helper, and verify the build and appended migrations in an isolated copy.", "Keep the same Site identity, audience, storage and owner; use the Sites workflow and verify the normal saved user journey.", "A reverse source patch does not undo database migrations. Restore or repair data only through the documented recovery procedure."]
  };
  await mkdir(output, { mode: 0o700 });
  if (report.ready) {
   const tree = join(scratch, "patch"); await mkdir(tree);
   git(["init", "-q"], tree);
   for (const [path, { before, mode }] of changes) if (before !== null) await save(tree, path, before, mode);
   git(["add", "--all", "--force"], tree);
   for (const [path, { after, mode }] of changes) {
    if (after === null) await rm(join(tree, path));
    else await save(tree, path, after, mode);
   }
   const additions = [...changes].filter(([, { before, after }]) => before === null && after !== null).map(([path]) => path);
   if (additions.length) git(["add", "--intent-to-add", "--force", "--", ...additions], tree);
   await writeFile(join(output, "upgrade.patch"), git(["diff", "--binary", "--full-index", "--no-ext-diff", "--no-color"], tree), { mode: 0o600 });
  }
  await writeFile(join(output, "report.json"), jsonBytes(report), { mode: 0o600 });
  return report;
 } finally { await rm(scratch, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
 try {
  const { values } = parseArgs({ options: { project: { type: "string" }, baseline: { type: "string" }, release: { type: "string" }, output: { type: "string" }, "allow-unpublished": { type: "boolean", default: false } } });
  if (!["project", "baseline", "release", "output"].every(key => values[key])) throw new Error("Usage: matie-upgrade --project <existing-site> --baseline <clean-old-template> --release <clean-new-template> --output <new-directory> [--allow-unpublished]");
  const report = await prepareMatieUpgrade({ projectDirectory: values.project, baselineDirectory: values.baseline, releaseDirectory: values.release, outputDirectory: values.output, allowUnpublished: values["allow-unpublished"] });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ready) process.exitCode = 2;
 } catch (error) { console.error(error.message); process.exitCode = 1; }
}
