import { presetFromSprite, presetSprite } from "@matestable/matie-contracts/avatar-catalog";
import { fetchPresetSheet, presetLibraryId } from "./preset.js";
import { createHash, randomUUID } from "node:crypto";
import { imageSize } from "image-size";
import { ApiError } from "@matestable/matie-contracts/errors";
import { DEFAULT_MATIE_AVATAR, isDefaultAvatarSource, spriteVersion } from "@matestable/matie-contracts/avatar";
import { portableAvatarLibrarySchema, portableAvatarPath, MAX_TASTE_ASSET_ARCHIVE_BYTES, MAX_PORTABLE_AVATAR_BYTES, type PortableAvatar } from "@matestable/matie-contracts/avatar-archive";
import type { PersonalCharacter } from "@matestable/matie-contracts/personal-settings";
import type { PersonalDatabase, Statement } from "../personal/database.ts";
import type { GameMediaStorage } from "../personal/game-media-storage.ts";

type AvatarRow = { id: string; name: string; kind: "upload" | "illustration"; object_key: string; image_json: string; created_at: string };
const fail = () => new ApiError(400, "TASTE_AVATAR_ARCHIVE_INVALID", "An avatar file or its metadata does not match this backup. Existing data is unchanged.");
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export function portableAvatarBytes(avatar: PortableAvatar) {
 const bytes = Buffer.from(avatar.file.data, "base64");
 if (bytes.length !== avatar.file.size || bytes.toString("base64") !== avatar.file.data || digest(bytes) !== avatar.file.sha256) throw fail();
 return bytes;
}

export function validateAvatarManifest(avatars: PortableAvatar[], character: PersonalCharacter | null) {
 if (new Set(avatars.map(item => item.id)).size !== avatars.length) throw fail();
 for (const avatar of avatars) {
  if (avatar.image.src !== portableAvatarPath(avatar.id) || !avatar.image.width || !avatar.image.height || avatar.image.width * avatar.image.height > 4_000_000) throw fail();
  if (avatar.kind === "upload" ? spriteVersion(avatar.image.width, avatar.image.height) !== avatar.image.spriteVersionNumber : Boolean(avatar.image.spriteVersionNumber)) throw fail();
  portableAvatarBytes(avatar);
 }
 if (!character) return;
 const selected = avatars.find(item => item.image.src === character.avatar.src)?.image;
 const expected = isDefaultAvatarSource(character.avatar.src) ? DEFAULT_MATIE_AVATAR : selected;
 if (!expected || ["width", "height", "spriteVersionNumber"].some(key => character.avatar[key as keyof typeof character.avatar] !== expected[key as keyof typeof expected])) throw fail();
}

export async function validateAvatarFiles(avatars: PortableAvatar[]) {
 if (!avatars.length) return;
 const photon = await import("@cf-wasm/photon");
 for (const avatar of avatars) {
  const bytes = portableAvatarBytes(avatar);
  let decoded: InstanceType<typeof photon.PhotonImage> | undefined;
  try {
   const dimensions = imageSize(bytes);
   if (({ png: "image/png", jpg: "image/jpeg", webp: "image/webp" }[dimensions.type ?? ""] !== avatar.file.mime) || dimensions.width !== avatar.image.width || dimensions.height !== avatar.image.height) throw fail();
   decoded = photon.PhotonImage.new_from_byteslice(bytes);
   if (decoded.get_width() !== dimensions.width || decoded.get_height() !== dimensions.height) throw fail();
  } catch { throw fail(); }
  finally { decoded?.free(); }
 }
}

export interface AvatarArchiveOptions { storage?: GameMediaStorage; basePath?: string; assets?:{ fetch(request:Request):Promise<Response> } }
export class PersonalAvatarArchive {
 constructor(private db: PersonalDatabase, private options: AvatarArchiveOptions = {}) {}
 async available() {
  return Boolean((await this.db.all({ sql: "SELECT name FROM sqlite_master WHERE name='matie_personal_avatar_objects'" })).length);
 }
 private storage() {
  if (!this.options.storage) throw new ApiError(503, "TASTE_AVATAR_STORAGE_REQUIRED", "Connect this instance's media storage before copying its avatar library. Existing data is unchanged.");
  return this.options.storage;
 }
 async export(character: PersonalCharacter) {
  const rows = await this.db.all<AvatarRow>({ sql: "SELECT * FROM matie_personal_avatars ORDER BY id" });
  const avatars: PortableAvatar[] = [];
  let encodedBytes = 0;
  if (rows.length > 64) throw new ApiError(413, "TASTE_AVATAR_ARCHIVE_TOO_LARGE", "This backup supports at most 64 avatar files. No partial backup was created.");
  for (const row of rows) {
   const image = await this.storage().get(row.object_key);
   if (!image || !(image.mime === "image/png" || image.mime === "image/jpeg" || image.mime === "image/webp") || image.bytes.length > MAX_PORTABLE_AVATAR_BYTES) throw new ApiError(409, "TASTE_AVATAR_FILE_UNAVAILABLE", "An avatar file is missing or unsupported. Restore that file before creating a complete backup.");
   encodedBytes += Math.ceil(image.bytes.length / 3) * 4;
   if (encodedBytes > MAX_TASTE_ASSET_ARCHIVE_BYTES) throw new ApiError(413, "TASTE_AVATAR_ARCHIVE_TOO_LARGE", "The avatar files exceed the 32 MB backup limit. No partial backup was created.");
   avatars.push({ id: row.id, name: row.name, kind: row.kind, createdAt: row.created_at,
    image: { ...JSON.parse(row.image_json), src: portableAvatarPath(row.id) },
    file: { mime: image.mime, size: image.bytes.length, sha256: digest(image.bytes), data: Buffer.from(image.bytes).toString("base64") } });
  }
  let selected = rows.find(row => JSON.parse(row.image_json).src === character.avatar.src)?.id;
  const preset = !selected && !isDefaultAvatarSource(character.avatar.src) && presetFromSprite(character.avatar.src);
  if (preset) {
   // A destination may bundle a different single preset. Carry these verified bytes just like an uploaded sheet.
   const expected=presetSprite(preset),assets=this.options.assets;
   if (character.avatar.width!==expected.width || character.avatar.height!==expected.height || character.avatar.spriteVersionNumber!==expected.spriteVersionNumber) throw fail();
   const bytes=await fetchPresetSheet("https://matestable.com",preset,assets ? (url,init)=>assets.fetch(new Request(url,init)) : fetch)
    .catch(()=>{throw new ApiError(409,"TASTE_AVATAR_FILE_UNAVAILABLE","The installed avatar could not be verified. Restore its original sprite before exporting.");});
   const [instance]=await this.db.all<{created_at:string}>({sql:"SELECT created_at FROM matie_personal_instance WHERE id='personal'"});
   const hash=preset.sha256;
   selected = presetLibraryId(preset);
   if (avatars.length>=64 || encodedBytes + Math.ceil(bytes.length/3)*4 > MAX_TASTE_ASSET_ARCHIVE_BYTES)
    throw new ApiError(413,"TASTE_AVATAR_ARCHIVE_TOO_LARGE","The selected avatar and library exceed the backup limit. No partial backup was created.");
   avatars.push({id:selected,name:preset.name,kind:"upload",createdAt:instance.created_at,
    image:{...expected,alt:expected.alt ?? preset.name,src:portableAvatarPath(selected)},
    file:{mime:preset.sheet.endsWith(".png")?"image/png":"image/webp",size:bytes.length,sha256:hash,data:bytes.toString("base64")}});
  }
  const portable = { ...character, avatar: { ...character.avatar, ...(selected ? { src: portableAvatarPath(selected) } : {}) } };
  const parsed = portableAvatarLibrarySchema.safeParse(avatars);
  if (!parsed.success) throw fail();
  validateAvatarManifest(parsed.data, portable); await validateAvatarFiles(parsed.data);
  return { avatars: parsed.data, character: portable };
 }
 async stage(avatars: PortableAvatar[], character: PersonalCharacter | null, ownerId: string, revision: number) {
  if (avatars.length && !await this.available()) throw new ApiError(426, "TASTE_AVATAR_MIGRATION_REQUIRED", "Update this instance before restoring avatar files.");
  if (avatars.length) this.storage();
  await validateAvatarFiles(avatars);
  const attempt = randomUUID(), expires = Date.now() + 10 * 60_000;
  const rows = avatars.map(item => ({ id: item.id, name: item.name, kind: item.kind, object_key: `matie-avatar-restores/${attempt}/${item.id}`,
   image_json: JSON.stringify({ ...item.image, src: `${(this.options.basePath ?? "/api/personal").replace(/\/$/, "")}/avatar-file/${item.id}` }), created_at: item.createdAt }));
  const keys = rows.map(row => row.object_key);
  try {
   if (keys.length) {
    const result = await this.db.batch([{ sql: "INSERT INTO matie_personal_avatar_objects(object_key,lease_until) SELECT value,? FROM json_each(?) WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE owner_id=? AND revision=?)", values: [expires, JSON.stringify(keys), ownerId, revision] }]);
    if (result[0].changes !== keys.length) throw new ApiError(409, "TASTE_CHANGED", "The destination changed while preparing its avatar files. Retry in an empty instance.");
   }
   for (let i = 0; i < rows.length; i++) await this.storage().put(rows[i].object_key, { bytes: portableAvatarBytes(avatars[i]), mime: avatars[i].file.mime });
  } catch (error) { await this.cleanup(keys); throw error; }
  const selected = rows.find(row => portableAvatarPath(row.id) === character?.avatar.src);
  return { rows, keys, expires, character: character ? { ...character, ...(selected ? { avatar: { ...character.avatar, src: JSON.parse(selected.image_json).src } } : {}) } : null };
 }
 /** Only unique staged keys or retired source keys are eligible; referenced winners are kept. */
 async cleanup(keys?: string[]) {
  if (!this.options.storage || !await this.available()) return;
  const originals = Boolean((await this.db.all({ sql: "SELECT name FROM sqlite_master WHERE name='matie_personal_transcript_files'" })).length);
  const rows = await this.db.all<{ object_key: string; referenced: string | null }>({ sql: `SELECT objects.object_key,${originals ? "coalesce(avatars.id,files.id)" : "avatars.id"} AS referenced FROM matie_personal_avatar_objects objects LEFT JOIN matie_personal_avatars avatars ON avatars.object_key=objects.object_key ${originals ? "LEFT JOIN matie_personal_transcript_files files ON files.object_key=objects.object_key" : ""} WHERE ${keys ? "objects.object_key IN (SELECT value FROM json_each(?))" : "objects.lease_until<=?"} ORDER BY objects.lease_until LIMIT 64`, values: [keys ? JSON.stringify(keys) : Date.now()] });
  const cleaned: string[] = [];
  for (const row of rows) {
   try {
    if (!row.referenced) await this.options.storage.delete(row.object_key);
    cleaned.push(row.object_key);
   } catch { /* Keep failed object deletions in the durable cleanup queue. */ }
  }
  if (cleaned.length) {
   try { await this.db.batch([{ sql: "DELETE FROM matie_personal_avatar_objects WHERE object_key IN (SELECT value FROM json_each(?))", values: [JSON.stringify(cleaned)] }]); }
   catch { /* A missing acknowledgement is safe to retry with the same keys. */ }
  }
 }
 retirement(mutation: string): Statement[] {
  const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)";
  return [
   { sql: `INSERT OR IGNORE INTO matie_personal_avatar_objects(object_key,lease_until) SELECT object_key,0 FROM matie_personal_avatars WHERE ${guard}`, values: [mutation] },
   { sql: `DELETE FROM matie_personal_avatars WHERE ${guard}`, values: [mutation] },
   { sql: `DELETE FROM matie_personal_avatar_job WHERE ${guard}`, values: [mutation] },
   { sql: `UPDATE matie_personal_settings SET character_json=json_set(character_json,'$.avatar',json(?)),version=version+1 WHERE ${guard}`, values: [JSON.stringify(DEFAULT_MATIE_AVATAR), mutation] },
  ];
 }
}
