import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { tasteArchiveDigest, canonicalTasteArchive, validateTasteArchive } from "@matestable/matie-server-sdk/archive";
import { personalRequest } from "@matestable/matie-server-sdk/http";

const legacy = JSON.parse(await readFile("test/fixtures/matie-archive-v1.json", "utf8"));
const vectors = JSON.parse(await readFile("packages/matie-server/docs/archive-vectors.json", "utf8"));
const migration = await readFile("packages/matie-server/migrations/0010_archive_version.sql", "utf8");

test("legacy minute timestamps retain their exact archive bytes and survive an owner handoff", async () => {
 const source = await personalMatieFixture(), destination = await personalMatieFixture("restored-owner", "https://destination.example");
 const at = "2026-01-02T03:04Z", text = "Layer seasoning gradually.";
 try {
  await source.store.remember({ kind: "owner", direct: true, reference: "legacy-minute", title: "Old source", text, occurredAt: at }, [{ text, category: "Ingredients & techniques", basis: "statement" }]);
  for (const version of [1, 2] as const) {
   const archive = await source.transfer.export(version);
   assert.equal(archive.sources[0].occurred_at, at); assert.equal(archive.memories[0].updated_at, at);
   assert.equal(tasteArchiveDigest(validateTasteArchive(JSON.parse(JSON.stringify(archive)))), tasteArchiveDigest(archive));
  }
  const prepared = await source.transfer.prepare("https://destination.example", "retain"), receipt = await destination.transfer.restore(prepared.archive);
  const release = await source.transfer.release(receipt); await destination.transfer.activate(release);
  assert.equal((await source.store.read()).writable, false); assert.equal((await destination.store.read()).writable, true);
  assert.equal((await destination.transfer.export()).sources[0].occurred_at, at);
 } finally { source.sqlite.close(); destination.sqlite.close(); }
});

test("v2/v3/v4/v5/v6 canonical bytes are stable across locale, property order and independent saved vectors", () => {
 for (const vector of vectors.vectors) {
  const archive = validateTasteArchive(vector.archive);
  assert.ok([2, 3, 4, 5, 6].includes(archive.version)); assert.equal(canonicalTasteArchive(archive), vector.canonical);
  assert.equal(tasteArchiveDigest(archive), vector.digest);
  const reordered = Object.fromEntries(Object.entries(archive).reverse());
  assert.equal(tasteArchiveDigest(validateTasteArchive(reordered)), vector.digest);
  for (const locale of ["en_US.UTF-8", "sv_SE.UTF-8", "tr_TR.UTF-8"]) {
   const code = `import {tasteArchiveDigest} from '@matestable/matie-server-sdk/archive'; let text=''; for await(const chunk of process.stdin) text+=chunk; console.log(JSON.stringify({digest:tasteArchiveDigest(JSON.parse(text)),locale:new Intl.Collator().resolvedOptions().locale}));`;
   const result = execFileSync(process.execPath, ["--input-type=module", "-e", code], { input: JSON.stringify(archive), encoding: "utf8", env: { ...process.env, LANG: locale, LC_ALL: locale } });
   assert.equal(JSON.parse(result).digest, vector.digest);
   assert.equal(JSON.parse(result).locale.split("-")[0], locale.slice(0, 2));
  }
 }
});

test("a preview.19 frozen source resumes and releases the identical v1 handoff after migration", async () => {
 const f = await personalMatieFixture("legacy-test-owner", "https://legacy-source.example", false, "0009_model_runner.sql");
 try {
  f.sqlite.pragma("foreign_keys = OFF");
  for (const [table, rows] of Object.entries(legacy.tables) as Array<[string, any[]]>) {
   f.sqlite.exec(`DELETE FROM ${table}`);
   for (const row of rows) { const columns = Object.keys(row); f.sqlite.prepare(`INSERT INTO ${table}(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})`).run(...Object.values(row)); }
  }
  f.sqlite.pragma("foreign_keys = ON");
  assert.deepEqual(f.sqlite.pragma("foreign_key_check"), []);
  f.sqlite.exec(migration);
  assert.equal(f.sqlite.prepare("SELECT archive_version FROM matie_personal_transfers").get().archive_version, 1);
  assert.deepEqual(await f.transfer.resume(legacy.prepared.transferId), legacy.prepared);
  assert.equal(tasteArchiveDigest(validateTasteArchive(legacy.prepared.archive)), legacy.prepared.digest);
  const release = await f.transfer.release(legacy.receipt);
  assert.equal(release.digest, legacy.release.digest);
  assert.deepEqual(await f.transfer.release(legacy.receipt), release);
  assert.equal((await f.store.read()).writable, false);
 } finally { f.sqlite.close(); }
});

test("a restored v1 destination upgrades and accepts the old runtime's signed release", async () => {
 const f = await personalMatieFixture("legacy-new-owner", "https://legacy-destination.example");
 try {
  assert.deepEqual(await f.transfer.restore(legacy.prepared.archive), legacy.receipt);
  f.sqlite.exec("ALTER TABLE matie_personal_transfers DROP COLUMN archive_version");
  f.sqlite.exec(migration);
  await f.transfer.activate(legacy.release); await f.transfer.activate(legacy.release);
  assert.equal((await f.store.read()).writable, true);
  assert.equal((await f.transfer.export()).version, 2);
  assert.deepEqual((await f.transfer.export()).memories, legacy.prepared.archive.memories);
 } finally { f.sqlite.close(); }
});

test("v1 disaster backups remain readable and new transfers can explicitly target a v1 receiver", async () => {
 const f = await personalMatieFixture();
 try {
  const receipt = await f.transfer.restore(legacy.backup);
  await f.transfer.recoverBackup(receipt.transferId, "replace-unavailable-source");
  assert.equal((await f.transfer.export(1)).version, 1);
  const prepared = await f.transfer.prepare("https://legacy-destination.example", "retain", 1);
  assert.equal(prepared.archive.version, 1);
  assert.deepEqual(await f.transfer.resume(prepared.transferId), prepared);
  await f.transfer.cancel(prepared.transferId);
  assert.equal((await f.store.read()).writable, true);
 } finally { f.sqlite.close(); }
});

test("version negotiation and invalid Unicode fail before freezing or restoring owner data", async () => {
 const f = await personalMatieFixture();
 try {
  const context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false };
  const call = (path: string, body?: unknown) => personalRequest(new Request(`https://source.example/api/personal/${path}`, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), context);
  const capabilities = await (await call("capabilities")).json();
  assert.deepEqual(capabilities.archiveVersions, [1, 2, 3, 4, 5, 6]); assert.equal(capabilities.defaultArchiveVersion, 2);
  assert.equal((await (await call("export")).json()).version, 2);
  assert.equal((await (await call("export?archiveVersion=1")).json()).version, 1);
  const before = await f.store.read();
  for (const archiveVersion of [0, 7, "2", null]) {
   const response = await call("transfer/prepare", { destination: "https://destination.example", retention: "retain", archiveVersion });
   assert.equal(response.status, 400); assert.equal((await response.json()).error, "TASTE_ARCHIVE_VERSION_UNSUPPORTED");
  }
  const invalid = structuredClone(vectors.vectors[0].archive); invalid.sources[0].text = "bad\ud800";
  await assert.rejects(f.transfer.restore(invalid), { code: "TASTE_ARCHIVE_ENCODING_INVALID" });
  assert.deepEqual(await f.store.read(), before);
  assert.equal((await f.transfer.status()).transfers.length, 0);
 } finally { f.sqlite.close(); }
});
