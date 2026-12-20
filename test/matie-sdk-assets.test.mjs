import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm, access, symlink } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { installMatieAssets } from "../packages/matie-client/scripts/install-assets.mjs";

test("installed map workers match their library version and preserve owner conflicts", async t => {
 const directory = await mkdtemp(join(tmpdir(), "matie-map-assets-"));
 t.after(() => rm(directory, { recursive: true, force: true }));
 const require = createRequire(new URL("../packages/matie-client/package.json", import.meta.url));
 const library = dirname(require.resolve("maplibre-gl/package.json"));
 const { version } = JSON.parse(await readFile(join(library, "package.json"), "utf8"));
 await installMatieAssets(directory);
 const root = join(directory, "vendor/matie-maplibre", version);
 for (const name of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"])
  assert.deepEqual(await readFile(join(root, name)), await readFile(join(library, "dist", name)));
 assert.deepEqual(await readFile(join(root, "LICENSE.txt")), await readFile(join(library, "LICENSE.txt")));
 assert.equal((await installMatieAssets(directory)).written, 0);
 await writeFile(join(root, "maplibre-gl-worker.mjs"), "owner worker customization");
 await assert.rejects(installMatieAssets(directory), /No files were changed/);
 assert.equal(await readFile(join(root, "maplibre-gl-worker.mjs"), "utf8"), "owner worker customization");
});

async function fixture(t) {
 const directory = await mkdtemp(join(tmpdir(), "matie-assets-")), sourceRoot = join(directory, "sdk"), target = join(directory, "public");
 t.after(() => rm(directory, { recursive: true, force: true }));
 const put = async (path, contents) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, contents); };
 const release = async (version, assets) => {
  await put(join(sourceRoot, "package.json"), JSON.stringify({ version }));
  for (const [path, value] of Object.entries(assets)) await put(join(sourceRoot, "assets", path), value);
  await put(join(sourceRoot, "asset-manifest.json"), JSON.stringify({ format: "matie-assets/1", files: Object.fromEntries(Object.entries(assets).map(([path, value]) => [path, createHash("sha256").update(value).digest("hex")])) }));
 };
 return { directory, sourceRoot, target, put, release, install: () => installMatieAssets(target, { sourceRoot }) };
}

test("SDK asset upgrades replace owned defaults while preserving custom themes and unrelated files", async t => {
 const f = await fixture(t);
 await f.release("1.0.0", { "images/matie/default.webp": "old", "images/matie/obsolete.webp": "obsolete" });
 await f.put(join(f.target, "custom/appearance.webp"), "owner artwork");
 assert.equal((await f.install()).written, 2); assert.equal((await f.install()).written, 0);
 await f.release("1.1.0", { "images/matie/default.webp": "new", "fonts/figtree/font.woff2": "font" });
 const next = await f.install(); assert.equal(next.written, 2); assert.equal(next.removed, 1);
 assert.equal(await readFile(join(f.target, "images/matie/default.webp"), "utf8"), "new");
 assert.equal(await readFile(join(f.target, "custom/appearance.webp"), "utf8"), "owner artwork");
 await assert.rejects(access(join(f.target, "images/matie/obsolete.webp")), { code: "ENOENT" });
});

test("a customized managed asset stops the whole upgrade before any file changes", async t => {
 const f = await fixture(t);
 await f.release("1.0.0", { "images/matie/default.webp": "old" }); await f.install();
 await f.put(join(f.target, "images/matie/default.webp"), "owner customization");
 const before = await readFile(join(f.target, ".matie-sdk-assets.json"), "utf8");
 await f.release("1.1.0", { "images/matie/new.webp": "new asset", "images/matie/default.webp": "new default" });
 await assert.rejects(f.install(), /No files were changed/);
 assert.equal(await readFile(join(f.target, "images/matie/default.webp"), "utf8"), "owner customization");
 assert.equal(await readFile(join(f.target, ".matie-sdk-assets.json"), "utf8"), before);
 await assert.rejects(access(join(f.target, "images/matie/new.webp")), { code: "ENOENT" });
});

test("retired custom assets survive and symlinked destinations cannot be overwritten", async t => {
 const f = await fixture(t);
 await f.release("1.0.0", { "images/matie/retired.webp": "old" }); await f.install();
 await f.put(join(f.target, "images/matie/retired.webp"), "customized");
 await f.release("1.1.0", {}); assert.deepEqual((await f.install()).preserved, ["images/matie/retired.webp"]);
 const outside = join(f.directory, "outside"); await mkdir(outside);
 await rm(join(f.target, "images"), { recursive: true }); await symlink(outside, join(f.target, "images"));
 await f.release("1.2.0", { "images/matie/default.webp": "new" });
 await assert.rejects(f.install(), /cannot replace or follow/);
 await assert.rejects(access(join(outside, "matie/default.webp")), { code: "ENOENT" });
});

test("the selected public look is verified, retained offline and never overwrites owner artwork", async t => {
 const directory = await mkdtemp(join(tmpdir(), "matie-look-assets-"));
 t.after(() => rm(directory, { recursive: true, force: true }));
 const preset = "bird/shadebird";
 const original = "images/matie/avatar/bird/shadebird/spritesheet.webp";
 const bytes = await readFile(join("packages/matie-client/assets", original));
 // An isolated empty manifest exercises the same path used for a non-default sprite.
 const fixtureRoot = join(directory, "package"), target = join(directory, "public");
 await mkdir(fixtureRoot);
 await writeFile(join(fixtureRoot, "package.json"), '{"version":"1.0.0"}');
 await writeFile(join(fixtureRoot, "asset-manifest.json"), '{"format":"matie-assets/1","files":{}}');
 const options = { sourceRoot: fixtureRoot, preset };
 await assert.rejects(installMatieAssets(target, { ...options, preset: "invalid/look" }), /known Matie/);
 await assert.rejects(installMatieAssets(target, { ...options, loadPreset: async () => Buffer.from("bad") }), /verify/);
 await assert.rejects(access(join(target, original)));
 assert.equal((await installMatieAssets(target, { ...options, loadPreset: async () => bytes })).written, 1);
 assert.deepEqual(await readFile(join(target, original)), bytes);
 assert.equal((await installMatieAssets(target, options)).written, 0);
 await writeFile(join(target, original), "owner art");
 await assert.rejects(installMatieAssets(target, options), /customized asset/);
 assert.equal(await readFile(join(target, original), "utf8"), "owner art");
});
