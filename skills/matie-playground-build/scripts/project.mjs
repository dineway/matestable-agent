import { readFile, writeFile, mkdir, cp, readdir, lstat } from "node:fs/promises";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { serializePackage, validatePackage, TEMPLATE_FORMAT, MAX_PACKAGE_BYTES, PackageSizeError } from "./package-format.mjs";

const [command, input, output] = process.argv.slice(2);
const starter = fileURLToPath(new URL("../assets/starter/", import.meta.url));
async function empty(path) { await mkdir(path, { recursive: true }); if ((await readdir(path)).length) throw Error("Use an empty destination directory."); }
async function walk(path, root, files, managed = {}, registryArchives = new Set()) {
	for (const entry of await readdir(path, { withFileTypes: true })) {
		if (entry.name.startsWith(".") || ["node_modules", "dist", "data", "uploads", "outputs"].includes(entry.name)) continue;
		const full = resolve(path, entry.name), local = relative(root, full);
		if (registryArchives.has(local)) continue;
		const info = await lstat(full);
		if (info.isSymbolicLink()) throw Error(`Do not package symbolic links: ${local}`);
		if (entry.isDirectory()) { await walk(full, root, files, managed, registryArchives); continue; }
		if (local === "pnpm-lock.yaml") continue;
		if (/^vendor\/matestable-matie-.*\.tgz$/.test(local) && 4 * Math.ceil(info.size / 3) > MAX_PACKAGE_BYTES) throw new PackageSizeError(local);
		const bytes = await readFile(full);
		if (managed[local] && createHash("sha256").update(bytes).digest("hex") === managed[local]) continue;
		const encoding = /\.(webp|png|jpe?g|woff2|tgz)$/.test(local) ? "base64" : "utf8";
		files.push({ path: local, encoding, data: bytes.toString(encoding) });
	}
}
try {
	if (command === "create" && input) {
		const destination = resolve(input); await empty(destination); for (const file of ["package.json", "package-lock.json", "src", "worker", "theme.css", "playground.config.json", "astro.config.mjs", "wrangler.json", "tsconfig.json", "sdk-artifacts.json", "vendor"])
   await cp(resolve(starter, file), resolve(destination, file), { recursive: true });
		await writeFile(resolve(destination, ".gitignore"), await readFile(resolve(starter, ".gitignore"), "utf8"));
		console.log(destination);
	} else if (command === "export" && input && output) {
		const files = [];
  const installed = JSON.parse(await readFile(resolve(input, "public/.matie-sdk-assets.json"), "utf8").catch(() => "{}"));
  const managed = Object.fromEntries(Object.entries(installed.files ?? {}).map(([path, hash]) => [`public/${path}`, hash]));
  const metadata = JSON.parse(await readFile(resolve(input, "package.json"), "utf8"));
  const lock = JSON.parse(await readFile(resolve(input, "package-lock.json"), "utf8").catch(() => "{}"));
  const sdk = JSON.parse(await readFile(resolve(input, "sdk-artifacts.json"), "utf8").catch(() => "{}"));
  const registryArchives = new Set(sdk.published === true ? (sdk.packages ?? [])
   .filter(item => metadata.dependencies?.[item.name] === item.version && metadata.overrides?.[item.name] === item.version
    && lock.packages?.[""]?.dependencies?.[item.name] === item.version
    && lock.packages?.[`node_modules/${item.name}`]?.version === item.version
    && lock.packages?.[`node_modules/${item.name}`]?.resolved?.startsWith("https://"))
   .map(item => `vendor/${item.file}`) : []);
  await walk(resolve(input), resolve(input), files, managed, registryArchives);
		const source = serializePackage({ format: TEMPLATE_FORMAT, title: "Personal Matie Playground", files });
		await writeFile(resolve(output), source); console.log(`Packaged ${files.length} files. Review code, assets and defaults before sharing.`);
	} else if (command === "import" && input && output) {
		const bytes = await readFile(resolve(input)); if (bytes.length > MAX_PACKAGE_BYTES) throw new PackageSizeError();
		const bundle = validatePackage(JSON.parse(bytes.toString("utf8"))), destination = resolve(output);
		await empty(destination);
		for (const file of bundle.files) { const path = resolve(destination, file.path); await mkdir(dirname(path), { recursive: true }); await writeFile(path, Buffer.from(file.data, file.encoding)); }
		await writeFile(resolve(destination, ".gitignore"), await readFile(resolve(starter, ".gitignore"), "utf8"));
		console.log(`Imported ${bundle.files.length} files. Inspect source/dependencies before installing; create your own connection file and Site.`);
	} else throw Error("Usage: project.mjs create <empty-directory> | export <project> <package.json> | import <package.json> <empty-directory>");
} catch (error) { console.error(error.message); process.exitCode = 1; }
