import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir, writeFile, chmod, symlink, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { readRunnerConnection, saveRunnerConnection, readSitesServiceAccess, runnerSite } from "@matestable/matie-server-sdk/codex/runner/storage";

test("runner credentials remain private, origin-bound and atomically replaceable", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-runner-storage-"));
 try {
  const site = runnerSite("https://matie.example/"), input = { format: "matie-local-runner/1", site, apiBaseUrl: `${site}/api/personal`, connectionId: randomUUID(), token: `matie-run-${randomBytes(32).toString("base64url")}`, siteAccess: { origin: site, token: "fixture-platform-access" } };
  await saveRunnerConnection(directory, input);
  const [file] = await readdir(directory);
  assert.equal((await stat(join(directory, file))).mode & 0o777, 0o600);
  assert.deepEqual(await readRunnerConnection(directory, site), input);
  await assert.rejects(readRunnerConnection(directory, "https://other.example"), { code: "MATIE_RUNNER_PAIR_REQUIRED" });
  await assert.rejects(saveRunnerConnection(directory, { ...input, siteAccess: { ...input.siteAccess, origin: "https://other.example" } }), { code: "MATIE_RUNNER_SITE_MISMATCH" });
  assert.deepEqual(await readRunnerConnection(directory, site), input);
  const replacement = { ...input, token: `matie-run-${randomBytes(32).toString("base64url")}` };
  await saveRunnerConnection(directory, replacement);
  assert.deepEqual(await readRunnerConnection(directory, site), replacement);
  assert.equal((await readdir(directory)).length, 1);
  await chmod(join(directory, file), 0o644);
  await assert.rejects(readRunnerConnection(directory, site), { code: "MATIE_RUNNER_STORAGE_PRIVATE" });
 } finally { await rm(directory, { recursive: true, force: true }); }
});

test("platform access rejects public files, symlinks, another Site and malformed JSON without rewriting them", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-runner-platform-"));
 try {
  const file = join(directory, "access.json"), site = "https://matie.example", contents = JSON.stringify({ origin: site, token: "fixture-platform-access" });
  await writeFile(file, contents, { mode: 0o600 });
  assert.deepEqual(await readSitesServiceAccess(file, site), { origin: site, token: "fixture-platform-access" });
  await symlink(file, join(directory, "linked.json"));
  await assert.rejects(readSitesServiceAccess(join(directory, "linked.json"), site), { code: "MATIE_RUNNER_STORAGE_PRIVATE" });
  await assert.rejects(readSitesServiceAccess(file, "https://other.example"), { code: "MATIE_RUNNER_SITE_MISMATCH" });
  assert.equal(await readFile(file, "utf8"), contents);
  await writeFile(file, "unfinished JSON");
  await assert.rejects(readSitesServiceAccess(file, site), { code: "MATIE_RUNNER_STORAGE_INVALID" });
  assert.equal(await readFile(file, "utf8"), "unfinished JSON");
 } finally { await rm(directory, { recursive: true, force: true }); }
});
