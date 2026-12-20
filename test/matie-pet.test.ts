import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm, mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPetBundle } from "@matestable/matie-client-sdk/avatar/pet";
import { personalPetIdentity, validatePetBundle } from "@matestable/matie-server-sdk/avatar/pet";
import { installMatiePet } from "@matestable/matie-server-sdk/pet/install";
import { defaultPersonalCharacter } from "@matestable/matie-contracts/personal-settings";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { PersonalSettingsStore } from "@matestable/matie-server-sdk/settings";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";
import { personalMatieFixture } from "./helpers/personal-matie.ts";

const bytes = await readFile("packages/matie-client/assets/images/matie/avatar/bird/shadebird/spritesheet.webp");
const identity = personalPetIdentity({ ...defaultPersonalCharacter, name: "My Matie", description: "A curious food companion", instructions: "Private voice must not travel" }, "https://personal.example");
const make = () => createPetBundle(identity, new Blob([bytes], { type: "image/webp" }));

test("Pet export and installation preserve real animation bytes and keep memory authorization separate", async () => {
 const root = await mkdtemp(join(tmpdir(), "matie-pet-test-"));
 try {
  const bundle = await make(), checked = await validatePetBundle(bundle), result = await installMatiePet({ bundle, petsDirectory: root });
  assert.deepEqual(Buffer.from(checked.bytes), bytes);
  assert.equal(result.memoryConnected, false); assert.equal(result.selected, false);
  assert.deepEqual(await readFile(join(result.directory, "spritesheet.webp")), bytes);
  assert.deepEqual(JSON.parse(await readFile(join(result.directory, "pet.json"), "utf8")), bundle.pet);
  assert.doesNotMatch(JSON.stringify(bundle), /Private voice|instructions|modelKey|memories|conversations/);
  await assert.rejects(installMatiePet({ bundle, petsDirectory: root }), /already installed/);
  await writeFile(join(result.directory, "owner-note.txt"), "Keep my customization");
  const updated = structuredClone(bundle); updated.pet.displayName = "Updated Matie";
  await installMatiePet({ bundle: updated, petsDirectory: root, update: true });
  assert.equal(await readFile(join(result.directory, "owner-note.txt"), "utf8"), "Keep my customization");
  const manifest = JSON.parse(await readFile(join(result.directory, "pet.json"), "utf8")); assert.equal(manifest.displayName, "Updated Matie");
  await writeFile(join(result.directory, "pet.json"), JSON.stringify({ ...manifest, displayName: "Owner edit" }));
  await assert.rejects(installMatiePet({ bundle, petsDirectory: root, update: true }), /customized/);
  assert.equal(JSON.parse(await readFile(join(result.directory, "pet.json"), "utf8")).displayName, "Owner edit");
 } finally { await rm(root, { recursive: true, force: true }); }
});

test("damaged, static, mismatched and path-injected Pet files fail before installation", async () => {
 const bundle = await make();
 await assert.rejects(createPetBundle({ ...identity, avatar: { src: "/portrait.png", width: 512, height: 512 } }, new Blob([bytes], { type: "image/webp" })), /still illustration/);
 const badHash = structuredClone(bundle); badHash.file.sha256 = "0".repeat(64);
 await assert.rejects(validatePetBundle(badHash), { code: "MATIE_PET_FILE_CHANGED" });
 const badVersion = structuredClone(bundle); badVersion.pet.spriteVersionNumber = 2;
 await assert.rejects(validatePetBundle(badVersion), { code: "MATIE_PET_VERSION_INVALID" });
 for (const changed of [ { ...bundle, pet: { ...bundle.pet, spritesheetPath: "../config.toml" } },
  { ...bundle, pet: { ...bundle.pet, id: "../someone" } }, { ...bundle, source: { ...bundle.source, mcpUrl: "https://foreign.example/mcp" } },
  { ...bundle, source: { ...bundle.source, origin: "https://secret@personal.example" } }, { ...bundle, token: "unwanted" } ])
  await assert.rejects(validatePetBundle(changed), { code: "MATIE_PET_INVALID" });
 const root = await mkdtemp(join(tmpdir(), "matie-pet-links-")), outside = await mkdtemp(join(tmpdir(), "matie-pet-outside-"));
 try { await symlink(outside, join(root, bundle.pet.id)); await assert.rejects(installMatiePet({ bundle, petsDirectory: root, update: true }), /regular directory/); }
 finally { await rm(root, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); }
});

test("existing installation locks preserve an interrupted previous Pet for deliberate recovery", async () => {
 const root = await mkdtemp(join(tmpdir(), "matie-pet-lock-")), bundle = await make();
 try {
  const lock = join(root, bundle.pet.id + ".install-lock"); await mkdir(join(lock, "previous"), { recursive: true });
  await writeFile(join(lock, "previous", "pet.json"), "old owner data");
  await assert.rejects(installMatiePet({ bundle, petsDirectory: root }), /may still be running/);
  assert.equal(await readFile(join(lock, "previous", "pet.json"), "utf8"), "old owner data");
 } finally { await rm(root, { recursive: true, force: true }); }
});

test("owner Pet HTTP and MCP expose only the saved appearance, with no visitor or foreign-owner access", async () => {
 const f = await personalMatieFixture(), context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false };
 try {
  const character = { ...defaultPersonalCharacter, name: "My private Matie", description: "A culinary companion", instructions: "Secret personal instructions" };
  const settings = new PersonalSettingsStore(f.db, "site-owner");
  await settings.save({ ...await settings.read(), character });
  const url = "https://personal.example/api/personal/pet";
  const response = await personalRequest(new Request(url), context); assert.equal(response.status, 200); assert.match(response.headers.get("Cache-Control")!, /no-store/);
  const value = await response.json(); assert.equal(value.name, character.name); assert.doesNotMatch(JSON.stringify(value), /Secret personal instructions|instructions/);
  assert.equal((await personalRequest(new Request(url), { ...context, userId: null })).status, 401);
  assert.equal((await personalRequest(new Request(url), { ...context, userId: "foreign" })).status, 403);
  const rpc = new Request("https://personal.example/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "matie_pet", arguments: {} } }) });
  const result = await (await personalMcp(rpc, context)).json(); assert.deepEqual(result.result.structuredContent, value);
  f.sqlite.prepare("UPDATE matie_personal_instance SET writable=0").run();
  assert.equal((await personalRequest(new Request(url), context)).status, 200, "A retained read-only owner can still take their appearance");
 } finally { f.sqlite.close(); }
});
