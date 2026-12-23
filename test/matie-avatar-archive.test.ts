import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { avatarPreset, presetSprite } from "@matestable/matie-contracts/avatar-catalog";
import { PersonalAvatars } from "@matestable/matie-server-sdk/avatar";
import { PersonalAvatarArchive } from "@matestable/matie-server-sdk/avatar/archive";
import { PersonalTasteTransfer } from "@matestable/matie-server-sdk/transfer";
import { PersonalSettingsStore } from "@matestable/matie-server-sdk/settings";
import { validateTasteArchive, tasteArchiveDigest } from "@matestable/matie-server-sdk/archive";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { normalizeGameImage } from "@matestable/matie-server-sdk/game/media/images";
import type { GameMediaObject } from "@matestable/matie-server-sdk/game/media/storage";
import type { PersonalDatabase } from "@matestable/matie-server-sdk/storage";

const atlas = new Uint8Array(await readFile("packages/matie-client/assets/images/matie/avatar/bird/shadebird/spritesheet.webp"));
const portrait = await normalizeGameImage(atlas, true);
function media() {
 const files = new Map<string, GameMediaObject>();
 return { files, put: async (key: string, image: GameMediaObject) => { files.set(key, image); }, get: async (key: string) => files.get(key) ?? null, delete: async (key: string) => { files.delete(key); } };
}
async function source() {
 const f = await personalMatieFixture(), storage = media(), avatars = new PersonalAvatars(f.db, "site-owner", { storage });
 const upload = await avatars.upload(new File([atlas], "Owner atlas.webp"));
 const job = await avatars.prepareIllustration({ version: 0, theme: "A curious companion" });
 await avatars.finishIllustration(job, async () => portrait);
 await avatars.choose({ version: 0, uploadId: upload.uploadId });
 const transfer = new PersonalTasteTransfer(f.db, "site-owner", "https://source.example", { storage });
 return { ...f, storage, avatars, transfer, upload };
}

test("v5 carries the complete owned library and rewrites selected animation to destination storage", async () => {
 const s = await source(), d = await personalMatieFixture(), target = media();
 try {
  const settings = new PersonalSettingsStore(s.db, "site-owner"), current = await settings.read();
  await settings.save({ ...current, character: { ...current.character, avatar: { ...current.character.avatar, alt: "My selected companion" } } });
  const move = await s.transfer.prepare("https://destination.example", "retain", 5);
  assert.deepEqual(await s.transfer.resume(move.transferId), move);
  assert.equal(move.archive.version, 5); if (move.archive.version !== 5) throw new Error("Wrong archive");
  assert.equal(move.archive.avatars.length, 2); assert.equal("history" in move.archive, false);
  const transfer = new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage: target, basePath: "/custom/matie" });
  const receipt = await transfer.restore(move.archive);
  assert.deepEqual(await transfer.restore(move.archive), receipt); assert.equal(target.files.size, 2);
  assert.equal((await d.store.read()).writable, false);
  const character = (await new PersonalSettingsStore(d.db, "site-owner").read()).character;
  assert.equal(character.avatar.src, `/custom/matie/avatar-file/${s.upload.uploadId}`);
  assert.equal(character.avatar.alt, "My selected companion");
  assert.equal(character.avatar.spriteVersionNumber, 1); assert.equal(character.avatar.height, 1872);
  const client = new PersonalAvatars(d.db, "site-owner", { storage: target, basePath: "/custom/matie" });
  assert.equal((await client.list()).length, 2);
  assert.ok(Buffer.from((await client.image(s.upload.uploadId)).bytes).equals(Buffer.from((await s.avatars.image(s.upload.uploadId)).bytes)));
  await assert.rejects(client.image(s.upload.uploadId, true), { code: "AVATAR_UNAVAILABLE" });
  await transfer.activate(await s.transfer.release(receipt));
  assert.equal((await d.store.read()).writable, true); assert.equal((await s.store.read()).writable, false);
  assert.equal(s.storage.files.size, 2);
  const reexport = await transfer.export(5);
  assert.deepEqual(reexport.version === 5 && reexport.avatars, move.archive.avatars);
  assert.equal(d.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_avatar_objects").get().n, 0);
 } finally { s.sqlite.close(); d.sqlite.close(); }
});

test("v5 checks digests, source mapping, actual images and storage before changing destination custody", async () => {
 const s = await source(), d = await personalMatieFixture(), target = media();
 try {
  const archive = await s.transfer.export(5); if (archive.version !== 5) throw new Error("Wrong archive");
  for (const change of [
   (a: typeof archive) => { a.avatars[0].file.sha256 = "0".repeat(64); },
   (a: typeof archive) => { a.avatars.push(a.avatars[0]); },
   (a: typeof archive) => { a.avatars[0].image.src = "https://old.example/private-avatar"; },
   (a: typeof archive) => { a.character!.avatar.src = "https://old.example/not-carried"; },
   (a: typeof archive) => { a.avatars[0].image.width = 99_999; },
  ]) { const bad = structuredClone(archive); change(bad); assert.throws(() => validateTasteArchive(bad)); }
  await assert.rejects(d.transfer.restore(archive), { code: "TASTE_AVATAR_STORAGE_REQUIRED" });
  const bad = structuredClone(archive), bytes = Buffer.from("This is not a PNG file.");
  bad.avatars[0].file = { mime: "image/png", size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), data: bytes.toString("base64") };
  const transfer = new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage: target });
  await assert.rejects(transfer.restore(bad), { code: "TASTE_AVATAR_ARCHIVE_INVALID" });
  assert.equal(target.files.size, 0); assert.equal((await d.store.read()).writable, true);
  assert.equal(d.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_transfers").get().n, 0);
 } finally { s.sqlite.close(); d.sqlite.close(); }
});

test("failed staged writes and custody races retain the empty destination and clean only their objects", async () => {
 const s = await source(), d = await personalMatieFixture(), target = media();
 try {
  const archive = await s.transfer.export(5); let writes = 0;
  const failing = { ...target, put: async (key: string, image: GameMediaObject) => { await target.put(key, image); if (++writes === 2) throw new Error("Storage acknowledgement lost"); } };
  await assert.rejects(new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage: failing }).restore(archive));
  assert.equal(target.files.size, 0); assert.equal((await d.store.read()).writable, true);
  assert.equal(d.sqlite.prepare("SELECT count(*) AS n FROM matie_personal_avatars").get().n, 0);
  const racing = { ...target, put: async (key: string, image: GameMediaObject) => { await target.put(key, image); d.sqlite.prepare("UPDATE matie_personal_instance SET revision=revision+1").run(); } };
  await assert.rejects(new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage: racing }).restore(archive), { code: "TASTE_CHANGED" });
  assert.equal(target.files.size, 0); assert.equal((await d.store.read()).writable, true);
  const expired = { ...target, put: async (key: string, image: GameMediaObject) => {
   await target.put(key, image); d.sqlite.prepare("UPDATE matie_personal_avatar_objects SET lease_until=0").run();
  } };
  await assert.rejects(new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage: expired }).restore(archive), { code: "TASTE_CHANGED" });
  assert.equal(target.files.size, 0); assert.equal((await d.store.read()).writable, true);
  const ready = new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage: target });
  assert.equal((await ready.restore(archive)).state, "restored"); assert.equal(target.files.size, 2);
 } finally { s.sqlite.close(); d.sqlite.close(); }
});

test("a lost database acknowledgement keeps the committed Avatar files and returns its durable receipt", async () => {
 const s = await source(), d = await personalMatieFixture(), target = media();
 try {
  const db: PersonalDatabase = { ...d.db, batch: async statements => {
   const result = await d.db.batch(statements);
   if (statements.some(item => item.sql.startsWith("INSERT INTO matie_personal_transfers"))) throw new Error("Commit response lost");
   return result;
  } };
  const transfer = new PersonalTasteTransfer(db, "site-owner", "https://destination.example", { storage: target });
  const archive = await s.transfer.export(5), receipt = await transfer.restore(archive);
  assert.deepEqual(await transfer.restore(archive), receipt); assert.equal(target.files.size, 2);
  assert.equal((await d.store.read()).writable, false);
  assert.equal((await new PersonalAvatars(d.db, "site-owner", { storage: target }).image(s.upload.uploadId)).mime, "image/png");
 } finally { s.sqlite.close(); d.sqlite.close(); }
});

test("overlapping restores converge on one receipt without deleting the winning files", async () => {
 const s = await source(), d = await personalMatieFixture(), target = media();
 try {
  const archive = await s.transfer.export(5), attempts = new Set<string>();
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const storage = { ...target, put: async (key: string, image: GameMediaObject) => {
   await target.put(key, image); attempts.add(key.split("/")[1]);
   if (attempts.size === 2) release();
   await barrier;
  } };
  const transfer = () => new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage });
  const receipts = await Promise.all([transfer().restore(archive), transfer().restore(archive)]);
  assert.deepEqual(receipts[0], receipts[1]); assert.equal(target.files.size, 2);
  for (const row of d.sqlite.prepare("SELECT object_key FROM matie_personal_avatars").all() as Array<{ object_key: string }>) assert.ok(target.files.has(row.object_key));
 } finally { s.sqlite.close(); d.sqlite.close(); }
});

test("delete retention retires old Avatar routes and retries failed object cleanup without changing the release", async () => {
 const s = await source(), d = await personalMatieFixture(), target = media();
 try {
  let failDelete = true;
  const storage = { ...s.storage, delete: async (key: string) => { if (failDelete) throw new Error("Storage temporarily unavailable"); await s.storage.delete(key); } };
  const sourceTransfer = new PersonalTasteTransfer(s.db, "site-owner", "https://source.example", { storage });
  const move = await sourceTransfer.prepare("https://destination.example", "delete", 5, true);
  const destination = new PersonalTasteTransfer(d.db, "site-owner", "https://destination.example", { storage: target });
  const receipt = await destination.restore(move.archive), release = await sourceTransfer.release(receipt);
  await assert.rejects(s.avatars.image(s.upload.uploadId), { code: "AVATAR_UNAVAILABLE" });
  assert.equal((await s.avatars.list()).length, 0); assert.equal(s.storage.files.size, 2);
  failDelete = false; assert.deepEqual(await sourceTransfer.release(receipt), release); assert.equal(s.storage.files.size, 0);
  await destination.activate(release); assert.equal(target.files.size, 2);
  assert.equal((await d.store.read()).writable, true);
 } finally { s.sqlite.close(); d.sqlite.close(); }
});

test("interrupted staging is reclaimed while referenced library objects are protected", async () => {
 const f = await source();
 try {
  const existing = [...f.storage.files.keys()][0], orphan = "matie-avatar-restores/abandoned/file";
  await f.storage.put(orphan, portrait);
  for (const key of [existing, orphan]) f.sqlite.prepare("INSERT INTO matie_personal_avatar_objects VALUES(?,0)").run(key);
  await new PersonalAvatarArchive(f.db, { storage: f.storage }).cleanup();
  assert.equal(f.storage.files.has(orphan), false); assert.equal(f.storage.files.has(existing), true);
  f.storage.files.delete(existing);
  await assert.rejects(f.transfer.export(5), { code: "TASTE_AVATAR_FILE_UNAVAILABLE" });
  assert.equal((await f.store.read()).writable, true);
 } finally { f.sqlite.close(); }
});

test("the HTTP adapter transfers local assets without granting visitor access or carrying credentials", async () => {
 const s = await source(), d = await personalMatieFixture(), target = media();
 try {
  const context = { db: s.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, avatars: { storage: s.storage } };
  const response = await personalRequest(new Request("https://source.example/api/personal/export?archiveVersion=5"), context);
  assert.equal(response.status, 200); const archive: any = await response.json();
  const destination = { ...context, db: d.db, avatars: { storage: target } };
  const restore = () => new Request("https://destination.example/api/personal/transfer/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archive }) });
  assert.equal((await personalRequest(restore(), { ...destination, userId: null })).status, 401);
  assert.equal((await personalRequest(restore(), destination)).status, 200);
  const selected = (await new PersonalSettingsStore(d.db, "site-owner").read()).character.avatar.src;
  assert.equal((await personalRequest(new Request("https://destination.example" + selected), destination)).status, 200);
  assert.equal((await personalRequest(new Request("https://destination.example" + selected), { ...destination, userId: null })).status, 404);
  assert.equal(JSON.stringify(archive).includes("token_hash"), false);
 } finally { s.sqlite.close(); d.sqlite.close(); }
});

test("a frozen v4 transfer retains identical bytes after the Avatar migration", async () => {
 const f = await personalMatieFixture("site-owner", "https://source.example", true, "0016_private_consolidation.sql");
 try {
  const before = await f.transfer.prepare("https://destination.example", "retain", 4, true);
  f.sqlite.exec(await readFile("packages/matie-server/migrations/0017_avatar_archive.sql", "utf8"));
  assert.deepEqual(await f.transfer.resume(before.transferId), before);
  assert.equal(tasteArchiveDigest(before.archive), before.digest);
 } finally { f.sqlite.close(); }
});

test("a bundled non-default look must be verified before a portable backup is made", async()=>{
 const f=await personalMatieFixture();
 try {
  const settings=await new PersonalSettingsStore(f.db,"site-owner").read();
  const avatar=presetSprite(avatarPreset("cat/pondbyte")!);
  const character={...settings.character,avatar:{...avatar,alt:"PondByte"}};
  let reads=0;
  const archives=new PersonalAvatarArchive(f.db,{assets:{fetch:async request=>{
   reads++;
   assert.equal(new URL(request.url).pathname,avatar.src);
   assert.equal(request.redirect,"manual");
   return new Response(new Uint8Array(atlas));
  }}});
  await assert.rejects(archives.export(character),{code:"TASTE_AVATAR_FILE_UNAVAILABLE"});
  await assert.rejects(archives.export({...character,avatar:{...character.avatar,src:"https://example.test/untrusted.webp"}}),{code:"TASTE_AVATAR_ARCHIVE_INVALID"});
  await assert.rejects(archives.export({...character,avatar:{...character.avatar,height:2}}),{code:"TASTE_AVATAR_ARCHIVE_INVALID"});
  assert.equal(reads,1);
 }finally{f.sqlite.close();}
});

test("the installed preset remains selectable and transfer readiness follows the server guard", async () => {
 const f = await personalMatieFixture();
 try {
  const transfer = new PersonalTasteTransfer(f.db, "site-owner", "https://receiver.example");
  const installed = new PersonalAvatars(f.db, "site-owner", { deploymentPreset: "cat/pondbyte" });
  const other = new PersonalAvatars(f.db, "site-owner", { deploymentPreset: "bird/shadebird" });
  const [choice] = await installed.list();
  assert.equal(choice.name, "PondByte");
  assert.deepEqual(await other.list(), []);
  assert.equal((await transfer.status()).canReceive, true);
  await assert.rejects(other.choose({ version: 0, avatarId: choice.id }), { code: "AVATAR_UNAVAILABLE" });
  assert.equal((await installed.choose({ version: 0, avatarId: choice.id })).character?.src, choice.image.src);
  await installed.choose({ version: 1, preset: true });
  assert.equal((await installed.choose({ version: 2, avatarId: choice.id })).character?.src, choice.image.src);
  assert.equal((await transfer.status()).canReceive, false);
  await assert.rejects(transfer.destination(), { code: "TASTE_RESTORE_REQUIRES_EMPTY_INSTANCE" });
 } finally { f.sqlite.close(); }
});
