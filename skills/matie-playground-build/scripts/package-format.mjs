import { createHash } from "node:crypto";
import sdkReleases from "../assets/sdk-releases.json" with { type: "json" };

import { MAX_PACKAGE_BYTES, PACKAGE_SIZE_MESSAGE } from "./package-limits.mjs";

export const TEMPLATE_FORMAT = "matie-playground-template/1";
export { MAX_PACKAGE_BYTES };
export class PackageSizeError extends Error {
	constructor(archive) {
		super(archive ? `${PACKAGE_SIZE_MESSAGE} The required SDK archive ${archive} exceeds this limit. Use a starter with published SDK dependencies and its matching lockfile to share a template.` : PACKAGE_SIZE_MESSAGE);
	}
}
const sdkArchives = new Map(sdkReleases.packages.map(item => [`vendor/${item.file}`, item.sha256]));

function preparePackage(input) {
	if (!input || input.format !== TEMPLATE_FORMAT || typeof input.title !== "string" || input.title.length < 1 || input.title.length > 100 || !Array.isArray(input.files) || input.files.length > 400)
		throw Error("Choose a Matie Playground source package with a title and up to 400 files.");
	const seen = new Set();
	for (const file of input.files) {
		if (!file || typeof file.path !== "string" || typeof file.data !== "string" || !["utf8", "base64"].includes(file.encoding)) throw Error("Invalid source file.");
		const path = file.path;
		if (path.length > 220 || !/^[a-zA-Z0-9_./-]+$/.test(path) || path.startsWith("/") || path.split("/").some(part => !part || part === "." || part === ".." || part.startsWith("."))) throw Error(`Unsafe template path: ${path}`);
		if (/^(node_modules|dist|data|uploads|canvas|outputs|logs|coverage|scripts)(\/|$)/i.test(path) || /(^|\/)(env|credentials|secrets|sessions|hosting|playground-state)(\.|\/|$)/i.test(path)) throw Error(`Personal or generated data cannot be shared: ${path}`);
		if (!/\.(astro|tsx?|jsx?|mjs|css|html|json|svg|webp|png|jpe?g|woff2|md|txt)$/.test(path) && !/(^|\/)LICENSE$/.test(path) && !sdkArchives.has(path)) throw Error(`Unsupported template file: ${path}`);
		if (seen.has(path.toLowerCase())) throw Error(`Duplicate template path: ${path}`);
		seen.add(path.toLowerCase());
		if ((file.encoding === "base64") !== (/\.(webp|png|jpe?g|woff2)$/.test(path) || sdkArchives.has(path))) throw Error("Use text encoding for source and base64 only for binary art, fonts or maintained SDK archives.");
		if (file.data.length > MAX_PACKAGE_BYTES) throw new PackageSizeError(sdkArchives.has(path) ? path : undefined);
		if (file.encoding === "base64") {
			const bytes = Buffer.from(file.data, "base64");
			if (bytes.toString("base64") !== file.data) throw Error("Invalid asset encoding.");
			if (sdkArchives.has(path) && createHash("sha256").update(bytes).digest("hex") !== sdkArchives.get(path))
				throw Error(`SDK archive differs from the maintained release: ${path}. Share a published dependency or inspectable source for a custom fork.`);
		}
		if (file.encoding === "utf8" && /(?:sk-[A-Za-z0-9_-]{20,}|Bearer [A-Za-z0-9_.-]{25,}|"(?:proof|access_token|refresh_token|client_secret)"\s*:\s*"[^"]{12,}")/.test(file.data)) throw Error(`Remove credentials or connection proofs from ${path}.`);
	}
	for (const required of ["package.json", "playground.config.json", ...(seen.has("astro.config.mjs") ? ["src/pages/index.astro", "wrangler.json", "worker/index.ts"] : ["index.html"])]) if (!seen.has(required)) throw Error(`Missing ${required}.`);
	const configFile = input.files.find(file => file.path === "playground.config.json");
	if (configFile.encoding !== "utf8") throw Error("The default configuration must be text.");
	const config = JSON.parse(configFile.data);
	if (Object.keys(config).some(key => !["officialOrigin", "namespace", "appearance"].includes(key))) throw Error("Template configuration must contain defaults only.");
	if (config.appearance && (typeof config.appearance !== "string" || !config.appearance.startsWith("/") || config.appearance.startsWith("//") || config.appearance.includes("..") || !seen.has(`public${config.appearance}`.toLowerCase()))) throw Error("Share a local reusable appearance asset, not a private or remote image URL.");
	const packageFile = input.files.find(file => file.path === "package.json");
	if (packageFile.encoding !== "utf8") throw Error("The project manifest must be text.");
	const manifest = JSON.parse(packageFile.data);
	if (["preinstall", "install", "postinstall", "prepare"].some(key => manifest.scripts?.[key])) throw Error("Remove installation lifecycle scripts before sharing.");
	const bundle = { format: TEMPLATE_FORMAT, title: input.title, files: input.files.map(({ path, encoding, data }) => ({ path, encoding, data })) };
	const source = JSON.stringify(bundle);
	if (Buffer.byteLength(source) > MAX_PACKAGE_BYTES) throw new PackageSizeError();
	return { bundle, source };
}

export function validatePackage(input) { return preparePackage(input).bundle; }
export function serializePackage(input) { return preparePackage(input).source; }
