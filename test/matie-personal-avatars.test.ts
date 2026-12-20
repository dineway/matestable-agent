import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { PersonalAvatars } from "@matestable/matie-server-sdk/avatar";
import { PersonalSettingsStore } from "@matestable/matie-server-sdk/settings";
import type { GameMediaObject } from "@matestable/matie-server-sdk/game/media/storage";
import { PersonalGame } from "@matestable/matie-server-sdk/game";

const atlas = new Uint8Array(await readFile("packages/matie-client/assets/images/matie/avatar/bird/shadebird/spritesheet.webp"));
function media() {
 const files = new Map<string, GameMediaObject>();
 return { files, put: async (key: string, image: GameMediaObject) => { files.set(key, image); }, get: async (key: string) => files.get(key) ?? null, delete: async (key: string) => { files.delete(key); } };
}
const uploadRequest = (bytes = atlas) => {
 const form = new FormData(); form.set("image", new File([bytes], "My Shadebird.webp", { type: "image/webp" }));
 return new Request("https://personal.example/api/personal/avatar-upload", { method: "POST", headers: { Origin: "https://personal.example" }, body: form });
};

test("independent avatar uploads stay local, preview before selection and survive store reload", async () => {
 const f = await personalMatieFixture(), storage = media();
 const options = { storage }, avatars = new PersonalAvatars(f.db, "site-owner", options), settings = new PersonalSettingsStore(f.db, "site-owner");
 const context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, avatars: options };
 try {
  const initial = await settings.read();
  const response = await personalRequest(uploadRequest(), context); assert.equal(response.status, 201);
  const uploaded = await response.json() as { uploadId: string; image: { src: string } };
  assert.deepEqual(await settings.read(), initial, "upload is not selection");
  assert.equal(storage.files.size, 1); assert.ok(uploaded.image.src.startsWith("/api/personal/avatar-file/"));
  const repeated = await personalRequest(uploadRequest(), context); assert.equal((await repeated.json() as any).uploadId, uploaded.uploadId);
  const saved = await avatars.choose({ version: initial.version, uploadId: uploaded.uploadId });
  assert.equal(saved.personal.character.avatar.src, uploaded.image.src);
  assert.deepEqual(saved.personal.model, initial.model); assert.equal(saved.personal.character.name, initial.character.name);
  const reopened = new PersonalAvatars(f.db, "site-owner", options);
  assert.equal((await reopened.list())[0].id, uploaded.uploadId);
  const image = await personalRequest(new Request("https://personal.example" + uploaded.image.src), context);
  assert.equal(image.status, 200); assert.equal(image.headers.get("Content-Type"), "image/png");
  assert.equal((await personalRequest(new Request("https://personal.example" + uploaded.image.src), { ...context, userId: null })).status, 404);
  await new PersonalGame(f.db, "site-owner").state();
  const row = f.sqlite.prepare("SELECT config_json FROM matie_game_account").get() as { config_json: string };
  f.sqlite.prepare("UPDATE matie_game_account SET config_json=?").run(JSON.stringify({ ...JSON.parse(row.config_json), showcase: true }));
  assert.equal((await personalRequest(new Request("https://personal.example" + uploaded.image.src), { ...context, userId: null })).status, 200);
  await avatars.choose({ version: saved.version, preset: true });
  assert.equal((await personalRequest(new Request("https://personal.example" + uploaded.image.src), { ...context, userId: null })).status, 404, "previous uploads remain private");
 } finally { f.sqlite.close(); }
});

test("avatar writes reject foreign accounts, invalid files, stale choices and frozen custody", async () => {
 const f = await personalMatieFixture(), storage = media(), avatars = new PersonalAvatars(f.db, "site-owner", { storage });
 const context = { db: f.db, userId: "site-owner", setupAllowed: false, modelKeyAvailable: false, avatars: { storage } };
 try {
  assert.equal((await personalRequest(uploadRequest(), { ...context, userId: "someone-else" })).status, 403);
  assert.equal((await personalRequest(uploadRequest(new Uint8Array([1, 2, 3])), context)).status, 400);
  assert.equal(storage.files.size, 0);
  const saved = await avatars.choose({ version: 0, preset: true });
  await assert.rejects(avatars.choose({ version: 0, preset: true }), { code: "MATIE_SETTINGS_CHANGED" });
  f.sqlite.prepare("UPDATE matie_personal_instance SET writable=0").run();
  assert.equal((await personalRequest(uploadRequest(), context)).status, 409);
  await assert.rejects(avatars.choose({ version: saved.version, preset: true }), { code: "TASTE_BACKUP_READ_ONLY" });
  assert.equal(storage.files.size, 0);
 } finally { f.sqlite.close(); }
});

test("generated illustrations recover after failure, require selection and fence late cancelled work", async () => {
 const f = await personalMatieFixture(), storage = media(), avatars = new PersonalAvatars(f.db, "site-owner", { storage });
 try {
  const initial = await new PersonalSettingsStore(f.db, "site-owner").read();
  const first = await avatars.prepareIllustration({ theme: "A curious bird", version: 0 });
  await assert.rejects(avatars.prepareIllustration({ theme: "Another bird", version: 0 }), { code: "CHARACTER_WORKING" });
  await avatars.finishIllustration(first, async () => { throw new Error("Synthetic provider interruption"); });
  assert.equal((await avatars.state()).creation?.state, "failed");
  assert.deepEqual((await avatars.state()).personal, initial);
  const retry = await avatars.prepareIllustration({ theme: "A curious bird", version: 0 });
  const image = { bytes: atlas, mime: "image/webp", width: 1536, height: 1872 };
  await avatars.finishIllustration(retry, async () => image);
  const preview = await avatars.state(); assert.equal(preview.creation?.state, "ready"); assert.ok(preview.illustration);
  assert.equal(preview.character.src, initial.character.avatar.src, "generation never selects itself");
  const choice = (await avatars.list())[0];
  const saved = await avatars.choose({ version: preview.version, illustrationId: choice.id });
  assert.equal(saved.character.src, preview.illustration!.src);
  const late = await avatars.prepareIllustration({ theme: "Another bird", version: saved.version });
  await avatars.cancelIllustration();
  await avatars.finishIllustration(late, async () => image);
  assert.equal((await avatars.state()).creation?.state, "cancelled"); assert.equal((await avatars.list()).length, 1); assert.equal(storage.files.size, 1);
  await assert.rejects(f.transfer.export(), { code: "TASTE_AVATAR_ASSET_REQUIRED" }, "do not emit a backup with a broken instance-local avatar URL");
 } finally { f.sqlite.close(); }
});
