import { readFile, writeFile, mkdir, readdir, lstat, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const bundledStarter = fileURLToPath(new URL("../assets/starter/", import.meta.url));
const bundledWiring = fileURLToPath(new URL("../assets/template-wiring.json", import.meta.url));
const blocked = /^(?:node_modules|dist|out|coverage|work|outputs|data|uploads|\.env.*|\.dev\.vars.*|\.git|\.wrangler|\.sites-runtime|\.next|\.vinext|\.codex|\.agents)$/i;

function checkedPath(path) {
	if (typeof path !== "string" || !path || path.includes("\\") || path.includes("\0") || isAbsolute(path)
		|| path.split("/").some(part => !part || part === "." || part === ".." || blocked.test(part))
		|| /\.(?:pem|key|sqlite|sqlite3|db|log|tsbuildinfo)$/i.test(path)
		|| path.split("/").some(part => part.startsWith(".")) && ![".gitignore", ".npmrc", ".openai/hosting.json"].includes(path))
		throw Error(`Not a reusable template file: ${path}`);
	return path;
}

async function regularFile(root, path) {
	let current = root;
	const parts = checkedPath(path).split("/");
	for (let i = 0; i < parts.length; i++) {
		current = resolve(current, parts[i]);
		const entry = await lstat(current);
		if (entry.isSymbolicLink() || (i === parts.length - 1 ? !entry.isFile() : !entry.isDirectory()))
			throw Error(`Template paths must be regular files and directories: ${path}`);
	}
	return readFile(current);
}

export async function prepareTemplate(destination, { starter = bundledStarter, wiring = bundledWiring, preset } = {}) {
	if (!isAbsolute(destination)) throw Error("Use an absolute empty destination directory.");
	if ((await lstat(starter)).isSymbolicLink()) throw Error("The template source cannot be a symbolic link.");
	const source = await realpath(starter), manifest = JSON.parse(await readFile(wiring, "utf8"));
	if (manifest.format !== "matie-personal-template/2" || !Array.isArray(manifest.files)) throw Error("The template manifest is invalid.");
	const paths = manifest.files;
	if (new Set(paths).size !== paths.length) throw Error("The template manifests contain duplicate paths.");
	const files = new Map();
	for (const path of paths) files.set(path, await regularFile(source, path));
	if (files.has(".npmrc") && files.get(".npmrc").toString("utf8").split(/\r?\n/).some(line => line.trim() && !/^(audit|fund|update-notifier)=(true|false)$/.test(line.trim())))
		throw Error("The template npm configuration must contain only reusable installer preferences, not registry credentials.");
	if (files.has("sdk-artifacts.json")) {
		const sdk = JSON.parse(files.get("sdk-artifacts.json").toString("utf8"));
		if (sdk.format !== "matie-sdk-artifacts/1" || !Array.isArray(sdk.packages)) throw Error("The SDK artifact manifest is invalid.");
		for (const item of sdk.packages) {
			const bytes = files.get(`vendor/${item.file}`);
			if (!bytes || createHash("sha256").update(bytes).digest("hex") !== item.sha256)
				throw Error(`SDK package differs from its manifest: ${item.name}. Rebuild the release candidate before creating a Site.`);
		}
	}
	const hosting = JSON.parse(files.get(".openai/hosting.json").toString("utf8"));
	if (Object.hasOwn(hosting, "project_id")) throw Error("The reusable template must not contain an existing Site identity.");
	if (hosting.d1 !== "DB") throw Error("The personal template requires its DB storage binding.");
	// Only an owner-private Agent deployment can connect a confirmed profile before the first visit.
	const capabilities = new Set(hosting.capabilities ?? []);
	if (preset !== undefined) {
		if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(preset)) throw Error("Use the selected public collection/slug.");
		capabilities.add("mcp");
		files.set("matie-preset.json", Buffer.from(JSON.stringify({ preset }, null, 2) + "\n"));
	}
	else capabilities.delete("mcp");
	files.set(".openai/hosting.json", Buffer.from(JSON.stringify({ ...hosting, capabilities: [...capabilities] }, null, 2) + "\n"));
	const target = resolve(destination);
	let existing;
	try { existing = await lstat(target); } catch (error) { if (error.code !== "ENOENT") throw error; }
	if (existing && (existing.isSymbolicLink() || !existing.isDirectory() || (await readdir(target)).length))
		throw Error("Use an empty destination directory. Existing work was not changed.");
	const parent = await realpath(existing ? target : dirname(target));
	const resolvedTarget = existing ? parent : resolve(parent, target.split(sep).at(-1));
	const inside = relative(source, resolvedTarget);
	if (!inside || inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)) throw Error("Create the sanitized template outside the bundled starter.");
	await mkdir(target, { recursive: true });
	for (const [path, data] of files) {
		const file = resolve(target, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, data, { flag: "wx" });
	}
	return { template: target, files: files.size, next: preset ? "Publish owner-private with MATIE_SETUP_OPEN=agent, then connect the confirmed profile using matie_connect_playground." : "Bind the owner before enabling MCP." };
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(resolve(process.argv[1]))).href) {
	try {
		if (process.argv.length !== 3 && !(process.argv.length === 5 && process.argv[3] === "--agent")) throw Error("Usage: prepare-template.mjs <absolute-empty-directory> [--agent <collection/slug>]");
		console.log(JSON.stringify(await prepareTemplate(process.argv[2], { preset: process.argv[4] })));
	} catch (error) { console.error(error.message); process.exitCode = 1; }
}
