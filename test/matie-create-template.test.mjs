import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import { prepareTemplate } from "../skills/matie-create/scripts/prepare-template.mjs";

async function fixture(t) {
	const root = await mkdtemp(resolve(tmpdir(), "matie-template-test-")), starter = resolve(root, "starter"), destination = resolve(root, "clean");
	t.after(() => rm(root, { recursive: true, force: true }));
	const put = async (path, text) => { await mkdir(dirname(resolve(starter, path)), { recursive: true }); await writeFile(resolve(starter, path), text); };
	await put("app/matie.tsx", "export const name = 'Matie';\n");
	await put("vendor/fixture.tgz", "SDK fixture");
	await put("sdk-artifacts.json", JSON.stringify({ format: "matie-sdk-artifacts/1", packages: [{ name: "@matestable/matie-client-sdk", file: "fixture.tgz", sha256: createHash("sha256").update("SDK fixture").digest("hex") }] }));
	await put(".openai/hosting.json", JSON.stringify({ d1: "DB", r2: null, capabilities: ["mcp"] }));
	await put(".gitignore", ".env*\n.dev.vars*\n.wrangler/\n");
	const wiring = resolve(root, "wiring.json"), files = [".openai/hosting.json", ".gitignore", "app/matie.tsx", "sdk-artifacts.json", "vendor/fixture.tgz"];
	await writeFile(wiring, JSON.stringify({ format: "matie-personal-template/2", files }));
	return { root, starter, destination, wiring, files, put };
}

test("a fresh personal template excludes credentials, identity and local saved state", async t => {
	const f = await fixture(t);
	for (const file of [".dev.vars", ".env.production", ".wrangler/state/local.sqlite", ".git/config", ".sites-runtime/source-access.json", "dist/client/private.json", "public/unreviewed-data.json"])
		await f.put(file, "private fixture material");
	const result = await prepareTemplate(f.destination, f);
	assert.equal(result.files, f.files.length);
	assert.equal(await readFile(resolve(f.destination, "app/matie.tsx"), "utf8"), "export const name = 'Matie';\n");
	assert.deepEqual(JSON.parse(await readFile(resolve(f.destination, ".openai/hosting.json"), "utf8")), { d1: "DB", r2: null, capabilities: [] });
	assert.deepEqual((await readdir(f.destination)).sort(), [".gitignore", ".openai", "app", "sdk-artifacts.json", "vendor"]);
	assert.deepEqual(JSON.parse(await readFile(resolve(f.starter, ".openai/hosting.json"), "utf8")).capabilities, ["mcp"]);
});

test("existing destination work and an existing Site identity are never overwritten", async t => {
	const f = await fixture(t);
	await mkdir(f.destination); await writeFile(resolve(f.destination, "important.txt"), "keep me");
	await assert.rejects(prepareTemplate(f.destination, f), /empty destination/);
	assert.equal(await readFile(resolve(f.destination, "important.txt"), "utf8"), "keep me");
	await f.put(".openai/hosting.json", JSON.stringify({ project_id: "existing-private-site", d1: "DB" }));
	await assert.rejects(prepareTemplate(resolve(f.root, "other"), f), /existing Site identity/);
	await assert.rejects(access(resolve(f.root, "other")), { code: "ENOENT" });
});

test("changed SDK archives and linked private files fail before any copy", async t => {
	const f = await fixture(t);
	await f.put("vendor/fixture.tgz", "changed SDK");
	await assert.rejects(prepareTemplate(f.destination, f), /differs from its manifest/);
	await assert.rejects(access(f.destination), { code: "ENOENT" });
	await f.put("vendor/fixture.tgz", "SDK fixture");
	await rm(resolve(f.starter, "app/matie.tsx"));
	await writeFile(resolve(f.root, "outside.txt"), "private data");
	await symlink(resolve(f.root, "outside.txt"), resolve(f.starter, "app/matie.tsx"));
	await assert.rejects(prepareTemplate(f.destination, f), /regular files/);
	await assert.rejects(access(f.destination), { code: "ENOENT" });
});

test("a malformed inventory cannot opt credentials or traversal into the package", async t => {
	const f = await fixture(t);
	for (const path of ["../outside.txt", ".env", ".dev.vars", ".openai/secret.json", "nested/.npmrc", "nested/.openai/hosting.json", "nested/db.sqlite", "/tmp/absolute", "src/../private.ts"]) {
		await writeFile(f.wiring, JSON.stringify({ format: "matie-personal-template/2", files: [...f.files, path] }));
		await assert.rejects(prepareTemplate(f.destination, f), /Not a reusable template file/);
		await assert.rejects(access(f.destination), { code: "ENOENT" });
	}
});

test("the actual maintained starter produces a complete clean project without its QA state", async t => {
	const root = await mkdtemp(resolve(tmpdir(), "matie-actual-template-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const destination = resolve(root, "clean");
	const prepared = await prepareTemplate(destination);
	assert.ok(prepared.files > 0);
	assert.equal(JSON.parse(await readFile(resolve(destination, "package.json"), "utf8")).scripts.build, "node scripts/run-framework.mjs build");
	for (const path of ["src/pages/api/personal/[...path].ts", "src/pages/mcp.ts", "drizzle/0002_meals.sql", "src/pages/index.astro", "astro.config.mjs", "theme.css", "scripts/prepare-matie.mjs"])
		await access(resolve(destination, path));
	for (const path of Object.keys(JSON.parse(await readFile(resolve(destination, "migration-sources.json"), "utf8"))))
		await access(resolve(destination, path));
	for (const path of [".dev.vars", ".wrangler", "node_modules", "dist", ".sites-runtime", "src/components/matie", "src/matie", "shared-source.json"])
		await assert.rejects(access(resolve(destination, path)), { code: "ENOENT" });
	const dependencies = JSON.parse(await readFile(resolve(destination, "package.json"), "utf8")).dependencies;
	for (const name of ["@matestable/matie-client-sdk", "@matestable/matie-server-sdk", "@matestable/matie-contracts"]) assert.ok(dependencies[name], "Core behavior is installed as SDK packages.");
	assert.equal(dependencies.react, undefined); assert.equal(dependencies["react-dom"], undefined); assert.ok(dependencies.astro);
	assert.equal(Object.hasOwn(JSON.parse(await readFile(resolve(destination, ".openai/hosting.json"), "utf8")), "project_id"), false);
});

test("registry credentials cannot travel in an otherwise allowed npm configuration", async t => {
	const f = await fixture(t);
	await f.put(".npmrc", "//registry.example/:_authToken=private-fixture-value\n");
	await writeFile(f.wiring, JSON.stringify({ format: "matie-personal-template/2", files: [...f.files, ".npmrc"] }));
	await assert.rejects(prepareTemplate(f.destination, f), /not registry credentials/);
	await assert.rejects(access(f.destination), { code: "ENOENT" });
});
