import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MAX_PACKAGE_BYTES, validatePackage, TEMPLATE_FORMAT } from "../skills/matie-playground-build/scripts/package-format.mjs";

const valid = () => ({ format: TEMPLATE_FORMAT, title: "Garden", files: [
	{ path: "package.json", encoding: "utf8", data: JSON.stringify({ scripts: { build: "vite build" } }) },
	{ path: "index.html", encoding: "utf8", data: "<main>Garden</main>" },
	{ path: "playground.config.json", encoding: "utf8", data: JSON.stringify({ officialOrigin: "https://matestable.com", namespace: "garden" }) },
] });
test("template validation rejects traversal, identity, credential and encoding attacks", () => {
	assert.equal(validatePackage(valid()).files.length, 3);
	for (const path of ["../outside.js", "/tmp/out.js", "src/../../out.js", ".openai/hosting.json", "src/.env.json", "node_modules/thing.js", "src//x.js"])
		assert.throws(() => validatePackage({ ...valid(), files: [...valid().files, { path, encoding: "utf8", data: "x" }] }));
	assert.throws(() => validatePackage({ ...valid(), files: [...valid().files, { path: "secret.js", encoding: "base64", data: "c2VjcmV0" }] }));
	assert.throws(() => validatePackage({ ...valid(), files: [...valid().files, { path: "config.json", encoding: "utf8", data: JSON.stringify({ proof: "a".repeat(43) }) }] }));
	const personal = valid(); personal.files[2].data = JSON.stringify({ officialOrigin: "https://matestable.com", namespace: "garden", coins: 999 }); assert.throws(() => validatePackage(personal));
	const hooks = valid(); hooks.files[0].data = JSON.stringify({ scripts: { postinstall: "run-unknown-code" } }); assert.throws(() => validatePackage(hooks));
});
async function useRegistryFixture(source) {
	// Exercise registry delivery even when the maintained checkout is testing a local candidate.
	const sdk = JSON.parse(await readFile(join(source, "sdk-artifacts.json"), "utf8"));
	const metadata = JSON.parse(await readFile(join(source, "package.json"), "utf8"));
	const lock = JSON.parse(await readFile(join(source, "package-lock.json"), "utf8"));
	for (const item of sdk.packages) {
		metadata.dependencies[item.name] = item.version;
		metadata.overrides[item.name] = item.version;
		lock.packages[""].dependencies[item.name] = item.version;
		lock.packages[`node_modules/${item.name}`].resolved = `https://registry.npmjs.org/${item.name}/-/${item.name.split("/")[1]}-${item.version}.tgz`;
	}
	await writeFile(join(source, "sdk-artifacts.json"), JSON.stringify({ ...sdk, published: true }));
	await writeFile(join(source, "package.json"), JSON.stringify(metadata));
	await writeFile(join(source, "package-lock.json"), JSON.stringify(lock));
	return sdk;
}

test("large base64 assets round-trip without a recursive expression", () => {
	const bundle = valid();
	const bytes = Buffer.alloc(3_500_000, 0x3c);
	const asset = { path: "public/look.webp", encoding: "base64", data: bytes.toString("base64") };
	bundle.files.push(asset);
	const validated = validatePackage(bundle);
	assert.ok(Buffer.from(validated.files.at(-1).data, "base64").equals(bytes));
	asset.data = asset.data.slice(0, -3) + "!";
	assert.throws(() => validatePackage(bundle), /Invalid asset encoding/);
});

test("an oversized required SDK cannot be silently dropped or replace an existing package", async t => {
	const directory = await mkdtemp(join(tmpdir(), "matie-local-sdk-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const helper = resolve("skills/matie-playground-build/scripts/project.mjs");
	const source = join(directory, "source"), archive = join(directory, "shared.json");
	execFileSync(process.execPath, [helper, "create", source]);
	const sdk = JSON.parse(await readFile(join(source, "sdk-artifacts.json"), "utf8"));
	const client = sdk.packages.find(item => item.name === "@matestable/matie-client-sdk");
	await writeFile(join(source, "sdk-artifacts.json"), JSON.stringify({ ...sdk, published: false }));
	const file = join(source, "vendor", client.file);
	if ((await readFile(file)).length < MAX_PACKAGE_BYTES) await writeFile(file, Buffer.alloc(MAX_PACKAGE_BYTES));
	await writeFile(archive, "previous");
	assert.throws(() => execFileSync(process.execPath, [helper, "export", source, archive], { stdio: "pipe" }), /complete template JSON.*SDK/);
	assert.equal(await readFile(archive, "utf8"), "previous");
});

test("source export/import preserves a runnable project and excludes connection identity", async () => {
	const directory = await mkdtemp(join(tmpdir(), "matie-template-")), helper = resolve("skills/matie-playground-build/scripts/project.mjs");
	try {
		const source = join(directory, "source"), target = join(directory, "target"), archive = join(directory, "template.json");
		execFileSync(process.execPath, [helper, "create", source]);
		const sdk = await useRegistryFixture(source);
		await writeFile(join(source, ".env"), "SECRET=private");
		execFileSync(process.execPath, [helper, "export", source, archive]);
		const bundle = JSON.parse(await readFile(archive, "utf8"));
		assert.ok(bundle.files.some(file => file.path === "src/pages/index.astro"));
		assert.ok(bundle.files.some(file => file.path === "sdk-artifacts.json"));
		assert.equal(bundle.files.find(file => file.path === "package-lock.json")?.data, await readFile(join(source, "package-lock.json"), "utf8"));
		assert.ok(bundle.files.every(file => !file.path.startsWith("src/components/matie/")), "Core interface code comes from the SDK dependency.");
		assert.match(bundle.files.find(file => file.path === "src/pages/index.astro").data, /@matestable\/matie-client-sdk\/components\/StandalonePlayground\.astro/);
		assert.ok(bundle.files.every(file => !file.path.startsWith(".")));
		assert.ok(bundle.files.every(file => !file.path.endsWith(".tgz")), "Registry dependencies do not duplicate SDK archives in a shared template.");
		const tampered = structuredClone(bundle);
		tampered.files.push({ path: `vendor/${sdk.packages[0].file}`, encoding: "base64", data: Buffer.from("not the maintained SDK").toString("base64") });
		assert.throws(() => validatePackage(tampered), /differs from the maintained release/);
		execFileSync(process.execPath, [helper, "import", archive, target]);
		assert.equal(await readFile(join(target, "src/pages/index.astro"), "utf8"), await readFile(join(source, "src/pages/index.astro"), "utf8"));
		assert.throws(() => execFileSync(process.execPath, [helper, "import", archive, target], { stdio: "pipe" }));
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test("export and import agree on exact JSON bytes including Unicode, escaping and metadata", async t => {
	const directory = await mkdtemp(join(tmpdir(), "matie-template-byte-limit-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const helper = resolve("skills/matie-playground-build/scripts/project.mjs");
	const source = join(directory, "source"), target = join(directory, "target"), archive = join(directory, "package.json");
	execFileSync(process.execPath, [helper, "create", source]);
	await useRegistryFixture(source);
	const padding = join(source, "custom.txt");
	const escaped = '茶 "garden"\n\\';
	await writeFile(padding, escaped);
	const pack = () => execFileSync(process.execPath, [helper, "export", source, archive], { stdio: "pipe" });
	pack();
	const exact = escaped + "x".repeat(MAX_PACKAGE_BYTES - (await readFile(archive)).length);
	await writeFile(padding, exact);
	pack();
	const accepted = await readFile(archive);
	assert.equal(accepted.length, MAX_PACKAGE_BYTES);
	execFileSync(process.execPath, [helper, "import", archive, target]);
	assert.equal(await readFile(join(target, "custom.txt"), "utf8"), exact);
	assert.deepEqual(await readFile(join(target, "package-lock.json")), await readFile(join(source, "package-lock.json")));
	await writeFile(padding, exact + "x");
	assert.throws(pack, /complete template JSON/);
	assert.deepEqual(await readFile(archive), accepted, "Rejected exports preserve the last usable package");
	await writeFile(archive, Buffer.concat([accepted, Buffer.from(" ")]));
	assert.throws(() => execFileSync(process.execPath, [helper, "import", archive, join(directory, "too-large")], { stdio: "pipe" }), /complete template JSON/);
});
