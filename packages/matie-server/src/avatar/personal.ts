import { avatarPreset, defaultPresetId, presetSprite } from "@matestable/matie-contracts/avatar-catalog";
import { presetLibraryId } from "./preset.js";
import type { AvatarArchiveOptions } from "./archive.js";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { avatarSelectionSchema, avatarCreationInputSchema, type PersonalAvatarView } from "@matestable/matie-contracts/avatar-settings";
import { ApiError } from "@matestable/matie-contracts/errors";
import { DEFAULT_MATIE_AVATAR, type MatieAvatar } from "@matestable/matie-contracts/avatar";
import type { PersonalDatabase } from "../personal/database.ts";
import { personalTasteOwner } from "../personal/taste-store.ts";
import { PersonalSettingsStore } from "../personal/settings.ts";
import { gameMediaR2Storage, type GameMediaStorage } from "../personal/game-media-storage.ts";
import { personalModelFailure } from "../personal/model.ts";
import type { AvatarIllustrationModel } from "./illustration.ts";
import { MAX_AVATAR_BYTES, normalizeAvatarUpload } from "./validation.ts";

type AvatarRow = { id: string; name: string; kind: "upload" | "illustration"; object_key: string; image_json: string; created_at: string }
export interface PersonalAvatarOptions extends AvatarArchiveOptions { deploymentPreset?: string; illustrate?: AvatarIllustrationModel }
type AvatarJob = { theme: string; state: "running" | "ready" | "failed" | "cancelled"; lease_token: string | null; lease_until: number; avatar_id: string | null; error_message: string | null; created_at: string; updated_at: string };
export async function personalAvatarsAvailable(db: PersonalDatabase) {
 const [row] = await db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('matie_personal_avatars','matie_personal_avatar_job')" });
 return row?.count === 2;
}

export class PersonalAvatars {
 constructor(private db: PersonalDatabase, private ownerId: string, private options: PersonalAvatarOptions = {}) {}
 private async owner(writable = false) {
  const owner = await personalTasteOwner(this.db, this.ownerId);
  if (!await personalAvatarsAvailable(this.db)) throw new ApiError(503, "MATIE_AVATAR_STORAGE_REQUIRED", "Update this Site's avatar storage. Your current character is kept.");
  if (writable && !owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "Choose an avatar in the current Taste instance. This copy is read-only.");
  return owner;
 }
 async state(): Promise<PersonalAvatarView> {
  await this.owner();
  const personal = await new PersonalSettingsStore(this.db, this.ownerId).read();
  const [latest] = await this.db.all<AvatarRow>({ sql: "SELECT * FROM matie_personal_avatars WHERE kind='illustration' ORDER BY created_at DESC,id DESC LIMIT 1" });
  const [job] = await this.db.all<AvatarJob>({ sql: "SELECT * FROM matie_personal_avatar_job WHERE id='personal'" });
  const expired = job?.state === "running" && job.lease_until <= Date.now();
  return { version: personal.version, character: personal.character.avatar, illustration: latest ? JSON.parse(latest.image_json) as MatieAvatar : null, personal,
   creation: job ? { theme: job.theme, state: expired ? "failed" : job.state, error: expired ? "Illustration generation was interrupted. Your current avatar is kept. Retry when ready; the previous request may have used model allowance." : job.error_message } : null };

 }
 private installedPreset() {
  const preset = avatarPreset(this.options.deploymentPreset);
  if (!preset || preset.id === defaultPresetId) return;
  return { id: presetLibraryId(preset), name: preset.name, image: presetSprite(preset) };
 }
 async list() {
  await this.owner();
  const rows = await this.db.all<AvatarRow>({ sql: "SELECT * FROM matie_personal_avatars ORDER BY created_at DESC,id DESC" });
  const preset = this.installedPreset();
  const library = rows.map(row => ({ id: row.id, name: row.name, image: { ...JSON.parse(row.image_json), ...(row.kind === "upload" ? { uploadId: row.id } : {}) },
   ...(row.kind === "illustration" ? { illustrationId: row.id } : {}) }));
  return preset && !rows.some(row => row.id === preset.id) ? [preset, ...library] : library;
 }
 async upload(file: File) {
  const owner = await this.owner(true);
  if (!this.options.storage) throw new ApiError(503, "MATIE_AVATAR_STORAGE_REQUIRED", "Connect this Site's media storage to upload avatars.");
  const image = await normalizeAvatarUpload(new Uint8Array(await file.arrayBuffer()));
  const digest = createHash("sha256").update(image.bytes).digest("hex"), objectKey = `matie-avatars/${digest}`;
  const [existing] = await this.db.all<AvatarRow>({ sql: "SELECT * FROM matie_personal_avatars WHERE object_key=?", values: [objectKey] });
  if (existing) return { uploadId: existing.id, image: JSON.parse(existing.image_json) as MatieAvatar };
  const id = randomUUID(), at = new Date().toISOString(), mutation = randomUUID();
  const avatar = { src: `${(this.options.basePath ?? "/api/personal").replace(/\/$/, "")}/avatar-file/${id}`, alt: file.name.replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 180), width: image.width, height: image.height, spriteVersionNumber: image.spriteVersionNumber };
  await this.options.storage.put(objectKey, image);
  const results = await this.db.batch([
   { sql: "UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?", values: [mutation, at, this.ownerId, owner.revision] },
   { sql: `INSERT OR IGNORE INTO matie_personal_avatars(id,name,kind,object_key,image_json,created_at) SELECT ?,?,'upload',?,?,? WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)`, values: [id, avatar.alt || "Your uploaded avatar", objectKey, JSON.stringify(avatar), at, mutation] },
  ]);
  if (!results[0].changes) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Your Matie changed during upload. Your selected avatar is unchanged; retry when ready.");
  const [saved] = await this.db.all<AvatarRow>({ sql: "SELECT * FROM matie_personal_avatars WHERE object_key=?", values: [objectKey] });
  return { uploadId: saved.id, image: JSON.parse(saved.image_json) as MatieAvatar };
 }
 async choose(input: unknown) {
  await this.owner(true);
  const parsed = avatarSelectionSchema.refine(value => [value.preset, value.uploadId, value.illustrationId, value.illustration, value.avatarId].filter(Boolean).length === 1).safeParse(input);
  if (!parsed.success) throw new ApiError(400, "INVALID_MATIE_AVATAR", "Choose one avatar from this Site's library.");
  const value = parsed.data, settings = new PersonalSettingsStore(this.db, this.ownerId), current = await settings.read();
  if (current.version !== value.version) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Your character changed elsewhere. Reload its saved settings before choosing.");
  let avatar = DEFAULT_MATIE_AVATAR;
  if (!value.preset) {
   const [row] = await this.db.all<AvatarRow>(value.illustration ? { sql: "SELECT * FROM matie_personal_avatars WHERE kind='illustration' ORDER BY created_at DESC,id DESC LIMIT 1" }
    : { sql: "SELECT * FROM matie_personal_avatars WHERE id=?", values: [value.uploadId ?? value.illustrationId ?? value.avatarId!] });
   const preset = this.installedPreset();
   if (!row && preset && value.avatarId === preset.id) avatar = preset.image;
   else {
    if (!row || value.uploadId && row.kind !== "upload" || value.illustrationId && row.kind !== "illustration") throw new ApiError(404, "AVATAR_UNAVAILABLE", "This avatar is not in your Site's library. Choose another.");
    if (!this.options.storage || !await this.options.storage.get(row.object_key)) throw new ApiError(404, "AVATAR_UNAVAILABLE", "This avatar's file is unavailable. Upload it again.");
    avatar = JSON.parse(row.image_json);
   }
  }
  await settings.save({ ...current, character: { ...current.character, avatar } });
  return this.state();
 }
 async prepareIllustration(input: unknown) {
  const owner = await this.owner(true);
  if (!this.options.storage) throw new ApiError(503, "MATIE_AVATAR_STORAGE_REQUIRED", "Connect this Site's media storage before creating an illustration.");
  const parsed = avatarCreationInputSchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "INVALID_CHARACTER_THEME", "Describe a character in up to 500 characters.");
  const settings = await new PersonalSettingsStore(this.db, this.ownerId).read();
  if (settings.version !== parsed.data.version) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Your character changed elsewhere. Reload it before generating.");
  const [job] = await this.db.all<AvatarJob>({ sql: "SELECT * FROM matie_personal_avatar_job WHERE id='personal'" });
  const now = Date.now();
  if (job?.state === "running" && job.lease_until > now) throw new ApiError(409, "CHARACTER_WORKING", "Your illustration is still being created. You can return here later.");
  const token = randomUUID(), at = new Date(now).toISOString(), mutation = randomUUID();
  const result = await this.db.batch([
   { sql: "UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?", values: [mutation, at, this.ownerId, owner.revision] },
   { sql: `INSERT INTO matie_personal_avatar_job(id,theme,state,lease_token,lease_until,created_at,updated_at)
    SELECT 'personal',?,'running',?,?,?,? WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)
    ON CONFLICT(id) DO UPDATE SET theme=excluded.theme,state='running',lease_token=excluded.lease_token,lease_until=excluded.lease_until,avatar_id=NULL,error_message=NULL,created_at=excluded.created_at,updated_at=excluded.updated_at`, values: [parsed.data.theme, token, now + 150_000, at, at, mutation] },
  ]);
  if (!result[0].changes) throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Your Matie changed. Review its saved settings before generating.");
  return { token, theme: parsed.data.theme };
 }
 async finishIllustration(job: { token: string; theme: string }, model: AvatarIllustrationModel) {
  const signal = AbortSignal.timeout(110_000);
  try {
   const image = await model(job.theme, signal);
   if (signal.aborted) throw signal.reason;
   const id = randomUUID(), objectKey = `matie-illustrations/${id}`, at = new Date().toISOString(), mutation = randomUUID();
   await this.options.storage!.put(objectKey, image);
   const avatar = { src: `${(this.options.basePath ?? "/api/personal").replace(/\/$/, "")}/avatar-file/${id}`, alt: job.theme.slice(0, 200), width: image.width, height: image.height };
   const result = await this.db.batch([
    { sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1
     AND EXISTS(SELECT 1 FROM matie_personal_avatar_job WHERE id='personal' AND state='running' AND lease_token=? AND lease_until>?)`, values: [mutation, at, this.ownerId, job.token, Date.now()] },
    { sql: `INSERT INTO matie_personal_avatars(id,name,kind,object_key,image_json,created_at) SELECT ?,?,'illustration',?,?,? WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)`, values: [id, job.theme.slice(0, 180), objectKey, JSON.stringify(avatar), at, mutation] },
    { sql: `UPDATE matie_personal_avatar_job SET state='ready',lease_token=NULL,lease_until=0,avatar_id=?,updated_at=? WHERE id='personal' AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)`, values: [id, at, mutation] },
   ]);
   if (!result[0].changes) await this.options.storage!.delete(objectKey);
  } catch (reason) {
   const error = personalModelFailure(reason, signal);
   const mutation = randomUUID(), at = new Date().toISOString();
   await this.db.batch([
    { sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1
     AND EXISTS(SELECT 1 FROM matie_personal_avatar_job WHERE id='personal' AND state='running' AND lease_token=?)`, values: [mutation, at, this.ownerId, job.token] },
    { sql: `UPDATE matie_personal_avatar_job SET state='failed',lease_token=NULL,lease_until=0,error_message=?,updated_at=? WHERE id='personal' AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)`, values: [error.message, at, mutation] },
   ]);
  }
 }
 async cancelIllustration() {
  const owner = await this.owner(true), at = new Date().toISOString(), mutation = randomUUID();
  await this.db.batch([
   { sql: "UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND revision=?", values: [mutation, at, this.ownerId, owner.revision] },
   { sql: `UPDATE matie_personal_avatar_job SET state='cancelled',lease_token=NULL,lease_until=0,updated_at=? WHERE id='personal' AND state='running' AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)`, values: [at, mutation] },
  ]);
  return this.state();
 }
 async image(id: string, visitor = false) {
  if (!await personalAvatarsAvailable(this.db)) throw new ApiError(404, "AVATAR_UNAVAILABLE", "This avatar is unavailable.");
  if (!z.uuid().safeParse(id).success) throw new ApiError(404, "AVATAR_UNAVAILABLE", "This avatar is unavailable.");
  if (visitor) {
   const [settings] = await this.db.all<{ character_json: string }>({ sql: "SELECT character_json FROM matie_personal_settings WHERE id='personal'" });
   const [game] = await this.db.all<{ config_json: string }>({ sql: "SELECT config_json FROM matie_game_account WHERE id='personal'" });
   const selected = settings ? JSON.parse(settings.character_json).avatar?.src : null;
   if (!game || !JSON.parse(game.config_json).showcase || selected !== `${(this.options.basePath ?? "/api/personal").replace(/\/$/, "")}/avatar-file/${id}`) throw new ApiError(404, "AVATAR_UNAVAILABLE", "This avatar is private.");
  } else await this.owner();
  const [row] = await this.db.all<AvatarRow>({ sql: "SELECT * FROM matie_personal_avatars WHERE id=?", values: [id] });
  const image = row && this.options.storage ? await this.options.storage.get(row.object_key) : null;
  if (!image) throw new ApiError(404, "AVATAR_UNAVAILABLE", "This avatar's file is unavailable.");
  return image;
 }
}

export function avatarR2Storage(bucket: Parameters<typeof gameMediaR2Storage>[0]) {
 return gameMediaR2Storage(bucket, { maxBytes: MAX_AVATAR_BYTES });
}
