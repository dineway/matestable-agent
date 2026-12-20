import { personalRuntimeModel } from "./model-selection.ts";
import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { MatieAvatar } from "@matestable/matie-contracts/avatar";
import { presetCatalog } from "@matestable/matie-contracts/avatar-catalog";
import { gameMediaIdSchema, gameMediaRunSchema, gameMediaSettingsSchema, type GameMediaKind, type GameMediaProgress, type GameMediaSettings, type GameMediaStatus } from "@matestable/matie-contracts/travel/media";
import type { TravelEvent, TravelPlan, TravelVenue, TravelWeather } from "@matestable/matie-contracts/travel/types";
import { parseTravelStory, travelPhotoDirection, travelPostcardPrompt, travelStoryInstructions } from "../travel/media-prompts.ts";
import { personalTasteOwner } from "./taste-store.ts";
import { PersonalSettingsStore } from "./settings.ts";
import { personalModelFailure, type ModelConnection, type PersonalTextModel } from "./model.ts";
import { personalGamePhoto, personalGamePostcard, type GameImage, type GamePhotoModel, type GamePostcardModel, type GameImageOptions } from "./game-images.ts";
import type { GameMediaStorage } from "./game-media-storage.ts";
import type { PersonalDatabase, SqlValue } from "./database.ts";

type Reward = { id: string; kind: GameMediaKind; title: string; text: string; status: string; context_json: string; image_json: string | null; created_at: string;
 lease_token: string | null; lease_until: number; attempts: number; error_code: string | null; error_message: string | null };
type Context = Pick<TravelPlan, "name" | "personality" | "character"> & { venues: TravelVenue[]; weather: TravelWeather | null; activity: string; wish: string; at: string; events: TravelEvent[]; photoIndex?: number; photoAt?: string };
export type PersonalGameMediaOptions = { connection?: ModelConnection; model?: PersonalTextModel; imageConnection?: ModelConnection; photo?: GamePhotoModel; postcard?: GamePostcardModel;
 storage?: GameMediaStorage; images?: GameImageOptions; now?: () => number };
const ownerGuard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=?)";
const leaseMs = 150_000, jobMs = 110_000;
const interrupted = { code: "MATIE_MEDIA_INTERRUPTED", message: "Generation was interrupted. Your journey is saved. Retry when ready; the previous provider request may have used allowance." };
const mediaModelMessages: Record<string, string> = {
 MATIE_MODEL_KEY_REQUIRED: "Connect your model key in Connections & models. Your journey is saved.",
 MATIE_CODEX_AUTH_REQUIRED: "Connect Codex model access before finishing keepsakes. Site sign-in alone does not grant model access. Your journey is saved.",
 MATIE_MODEL_UNAVAILABLE: "The model connection could not finish this keepsake. Your journey is saved; retry when ready.",
 MATIE_REPLY_TOO_LARGE: "The generated story was too long. Your journey is saved; check your model settings before retrying.",
 MATIE_REPLY_INCOMPLETE: "The model did not finish this keepsake. Your journey is saved; check your model and output limit before retrying.",
};

export async function personalGameMediaAvailable(db: PersonalDatabase) {
 const [row] = await db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('matie_game_media_settings','matie_game_media_objects')" });
 if (row?.count !== 2) return false;
 const columns = await db.all<{ name: string }>({ sql: "PRAGMA table_info(matie_game_rewards)" });
 return ["lease_token", "lease_until", "attempts", "error_code", "error_message", "updated_at"].every(name => columns.some(column => column.name === name));
}

export function gameMediaProgress(row: Pick<Reward, "status" | "attempts" | "lease_token" | "lease_until" | "error_code" | "error_message">, now: number): GameMediaProgress | undefined {
 if (row.status === "ready" || row.attempts === undefined) return undefined;
 const expired = Boolean(row.lease_token && row.lease_until <= now);
 return { state: expired || row.status === "failed" ? "failed" : row.lease_token ? "running" : "pending", attempts: row.attempts,
  error: expired ? interrupted : row.error_code ? { code: row.error_code, message: row.error_message ?? "This keepsake needs another try." } : null };
}

export class PersonalGameMedia {
 constructor(private db: PersonalDatabase, private ownerId: string, private options: PersonalGameMediaOptions = {}) {}
 private now() { return this.options.now?.() ?? Date.now(); }
 private async authorize() {
  await personalTasteOwner(this.db, this.ownerId);
  if (!await personalGameMediaAvailable(this.db)) throw new ApiError(503, "TRAVEL_MEDIA_STORAGE_REQUIRED", "Ask Codex to finish updating this Site's keepsake storage. Existing journeys are kept.");
 }
 async photosAvailable() {
  if (!this.options.storage || !await personalGameMediaAvailable(this.db)) return false;
  if (this.options.photo) return true;
  const { image } = await this.settings(), connection = this.options.imageConnection;
  return Boolean(image && connection?.apiKey && connection.keyBaseUrl?.replace(/\/+$/, "") === image.baseUrl.replace(/\/+$/, ""));
 }
 async settings(): Promise<GameMediaSettings> {
  await this.authorize();
  const [row] = await this.db.all<{ version: number; image_model_json: string | null }>({ sql: "SELECT version,image_model_json FROM matie_game_media_settings WHERE id='personal'" });
  return row ? { version: row.version, image: row.image_model_json ? JSON.parse(row.image_model_json) : null } : { version: 0, image: null };
 }
 async configure(input: unknown) {
  await this.authorize();
  const parsed = gameMediaSettingsSchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "MATIE_IMAGE_SETTINGS_INVALID", "Choose an HTTPS image API address and model, or turn off photo generation. Enter keys only through secure setup.");
  const settings = parsed.data;
  const at = new Date(this.now()).toISOString();
  const result = await this.db.batch([
   { sql: `INSERT OR IGNORE INTO matie_game_media_settings(id,version,updated_at) SELECT 'personal',0,? WHERE ?=0 AND ${ownerGuard}`, values: [at, settings.version, this.ownerId] },
   { sql: `UPDATE matie_game_media_settings SET version=version+1,image_model_json=?,updated_at=? WHERE id='personal' AND version=? AND ${ownerGuard}`,
    values: [settings.image ? JSON.stringify(settings.image) : null, at, settings.version, this.ownerId] },
  ]);
  if (!result[1].changes) throw new ApiError(409, "MATIE_IMAGE_SETTINGS_CHANGED", "Image settings changed elsewhere. Reload them before saving.");
  return this.settings();
 }
 async status(): Promise<GameMediaStatus> {
  const settings = await this.settings();
  const now = this.now();
  const [counts, rows] = await Promise.all([
   this.db.all<{ state: "pending" | "running" | "failed" | "ready"; count: number }>({ sql: `SELECT CASE
    WHEN status='ready' THEN 'ready' WHEN status='failed' OR (lease_token IS NOT NULL AND lease_until<=?) THEN 'failed'
    WHEN lease_token IS NOT NULL THEN 'running' ELSE 'pending' END AS state,count(*) AS count
    FROM matie_game_rewards WHERE kind IN ('diary','postcard','photo') GROUP BY state`, values: [now] }),
   this.db.all<Reward>({ sql: `SELECT id,kind,title,status,lease_token,lease_until,attempts,error_code,error_message FROM matie_game_rewards
    WHERE kind IN ('diary','postcard','photo') AND status!='ready' AND (status='failed' OR (lease_token IS NOT NULL AND lease_until<=?)) ORDER BY created_at DESC,id DESC LIMIT 20`, values: [now] }),
  ]);
  return { settings, storageAvailable: Boolean(this.options.storage), imageKeyAvailable: Boolean(this.options.imageConnection?.apiKey),
   pending: counts.find(row => row.state === "pending")?.count ?? 0, running: counts.find(row => row.state === "running")?.count ?? 0,
   failed: counts.find(row => row.state === "failed")?.count ?? 0, ready: counts.find(row => row.state === "ready")?.count ?? 0,
   attention: rows.map(row => ({ id: row.id, kind: row.kind, title: row.title, progress: gameMediaProgress(row, now)! })) };
 }
 async run(input: unknown = {}, signal?: AbortSignal) {
  await this.authorize();
  const parsed = gameMediaRunSchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "MATIE_MEDIA_RUN_INVALID", "Run one to three keepsakes, using a saved reward ID when retrying one.");
  const deadline = Date.now() + jobMs;
  const runSignal = AbortSignal.any([AbortSignal.timeout(jobMs), ...(signal ? [signal] : [])]);
  await this.cleanup();
  const attempted: string[] = [];
  for (let index = 0; index < parsed.data.steps; index++) {
   if (runSignal.aborted) break;
   const id = await this.step(parsed.data, attempted, runSignal, deadline);
   if (!id) break;
   attempted.push(id);
  }
  return this.status();
 }
 private async firstSoloPortrait(reward: Reward, character: MatieAvatar) {
  // A group shot would introduce a different traveller when the original avatar is unavailable.
  const [first] = await this.db.all<{ id: string }>({ sql: `SELECT id FROM matie_game_rewards
   WHERE kind='photo' AND status='ready' AND image_json IS NOT NULL AND created_at<?
   AND json_extract(context_json,'$.character.src')=?
   AND coalesce(json_extract(context_json,'$.character.uploadId'),json_extract(context_json,'$.character.id'),json_extract(context_json,'$.character.libraryId'),'')=?
   AND NOT EXISTS (SELECT 1 FROM json_each(context_json,'$.events') e WHERE json_extract(e.value,'$.kind')='encounter')
   ORDER BY created_at,id LIMIT 1`, values: [reward.created_at, character.src, character.uploadId ?? character.id ?? character.libraryId ?? ""] });
  if (!first) return;
  try { return await this.image(first.id); }
  catch (error) {
   if (!(error instanceof ApiError && error.code === "MATIE_MEDIA_NOT_FOUND")) throw error;
  }
 }
 private async photoCharacter(character: MatieAvatar) {
  // The personal Site imports catalogue sprites as private files with local URLs.
  const upload = character.spriteVersionNumber && character.src.startsWith("/") && /\/avatar-file\/([a-f0-9-]{36})$/.exec(character.src);
  if (!upload || character.libraryId) return character;
  const [row] = await this.db.all<{ object_key: string }>({ sql: "SELECT object_key FROM matie_personal_avatars WHERE id=? AND kind='upload'", values: [upload[1]] });
  const preset = row && presetCatalog.find(item => row.object_key === `matie-avatars/${item.normalizedSha256}`);
  return preset ? { ...character, libraryId: preset.id } : character;
 }
 private async step(input: { id?: string; retry: boolean }, attempted: string[], signal: AbortSignal, deadline: number) {
  const now = this.now(), values: SqlValue[] = [now];
  let where = "kind IN ('diary','postcard','photo') AND status!='ready' AND (lease_token IS NULL OR lease_until<=?)";
  if (!input.retry) where += " AND status='pending' AND lease_token IS NULL";
  // Let the first portrait finish before a concurrent runner prepares the next photo.
  where += ` AND (kind<>'photo' OR NOT EXISTS (SELECT 1 FROM matie_game_rewards earlier
   WHERE earlier.kind='photo' AND earlier.status='pending' AND (earlier.lease_token IS NULL OR earlier.lease_until>?)
   AND earlier.created_at<matie_game_rewards.created_at))`;
  values.push(now);
  if (input.id) { where += " AND id=?"; values.push(input.id); }
  if (attempted.length) { where += ` AND id NOT IN (${attempted.map(() => "?").join(",")})`; values.push(...attempted); }
  const [reward] = await this.db.all<Reward>({ sql: `SELECT * FROM matie_game_rewards WHERE ${where} ORDER BY created_at,CASE kind WHEN 'diary' THEN 0 WHEN 'postcard' THEN 1 ELSE 2 END,id LIMIT 1`, values });
  if (!reward) return false;
  const token = randomUUID(), at = new Date(now).toISOString();
  const claimed = await this.db.batch([{ sql: `UPDATE matie_game_rewards SET status='pending',lease_token=?,lease_until=?,attempts=attempts+1,error_code=NULL,error_message=NULL,updated_at=?
   WHERE id=? AND attempts=? AND status!='ready' AND (lease_token IS NULL OR lease_until<=?) AND ${ownerGuard}`,
   values: [token, now + leaseMs, at, reward.id, reward.attempts, now, this.ownerId] }]);
  if (claimed[0].changes !== 1) return false;
  let objectKey: string | undefined;
  try {
   signal.throwIfAborted();
   const settings = await new PersonalSettingsStore(this.db, this.ownerId).read(), mediaSettings = await this.settings();
   const context: Context = JSON.parse(reward.context_json);
   if (!context.venues?.length || !context.name || JSON.stringify(context).length > 120_000)
    throw new ApiError(422, "MATIE_MEDIA_CONTEXT_INVALID", "This saved journey has no usable generation context. Its progress is kept.");
   let title = reward.title, text = reward.text, image: string | null = null;
   const saveImage = async (generated: GameImage) => {
    signal.throwIfAborted();
    objectKey = `matie-game/${createHash("sha256").update(reward.id).digest("hex")}/${token}.png`;
    const staged = await this.db.batch([{ sql: `INSERT INTO matie_game_media_objects(key,reward_id,lease_token,created_at)
     SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM matie_game_rewards WHERE id=? AND lease_token=? AND lease_until>?) AND ${ownerGuard}`,
     values: [objectKey, reward.id, token, this.now(), reward.id, token, this.now(), this.ownerId] }]);
    if (!staged[0].changes) return reward.id;
    try { await this.options.storage!.put(objectKey, generated); }
    catch { throw new ApiError(503, "MATIE_MEDIA_SAVE_FAILED", "The generated picture could not be saved. Check this Site's private file storage before retrying; the model attempt may have used allowance."); }
    return JSON.stringify({ storageKey: objectKey, mime: generated.mime, width: generated.width, height: generated.height });
   };
   if (reward.kind === "photo") {
    if (!this.options.storage) throw new ApiError(503, "MATIE_MEDIA_FILES_REQUIRED", "Ask Codex to connect this Site's private file storage before generating photos.");
    const venue = context.venues.at(-1)!;
    if (!venue.image?.src || !context.character?.src) throw new ApiError(422, "MATIE_IMAGE_REFERENCE_UNAVAILABLE", "The saved venue or character picture is unavailable. Your journey is kept.");
    const original = context.character;
    const fallbackPortrait = () => this.firstSoloPortrait(reward, original);
    const generate = this.options.photo ?? personalGamePhoto(mediaSettings.image, this.options.imageConnection ?? {}, { ...this.options.images, fallbackPortrait });
    // Custom renderers receive the optional portrait directly. The built-in renderer only reads it on failure.
    const portrait = this.options.photo && await fallbackPortrait();
    const character = await this.photoCharacter(original);
    if (context.photoIndex == null) {
     const [prior] = await this.db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM matie_game_rewards WHERE kind='photo' AND created_at<?", values: [reward.created_at] });
     context.photoIndex = prior.count;
    }
    const generated = await generate({ name: context.name, venueName: venue.name, venueImage: venue.image, sceneImage: venue.sceneImage, character, portrait,
     ...travelPhotoDirection({ ...context, character }, venue.coordinates?.[1], Boolean(portrait)) }, signal);
    image = await saveImage(generated);
   } else {
    const generate = this.options.model ?? personalRuntimeModel(this.db, this.ownerId, settings.model, this.options.connection ?? {}, "game");
    let output = "";
    for await (const part of generate({ instructions: travelStoryInstructions(reward.kind), messages: [{ role: "user", content: JSON.stringify(context) }] }, signal)) {
     output += part; if (output.length > 10_000) throw new ApiError(502, "MATIE_TRAVEL_STORY_INVALID", "The generated story was too long. Your journey is kept.");
    }
    let parsed;
    try { parsed = parseTravelStory(output); } catch { throw new ApiError(502, "MATIE_TRAVEL_STORY_INVALID", "The model returned an unfinished story. Your journey is kept for retry."); }
    title = parsed.title; text = parsed.text;
    if (reward.kind === "postcard" && this.options.storage) {
     const available = deadline - Date.now() - 5_000;
     const connection = this.options.imageConnection, config = mediaSettings.image;
     if (available > 0 && (this.options.postcard || (config && connection?.apiKey))) {
      const drawing = AbortSignal.any([signal, AbortSignal.timeout(available)]);
      try {
       const render = this.options.postcard ?? personalGamePostcard(config!, connection!, this.options.images);
       const picture = await render(travelPostcardPrompt(context, reward.id, parsed), drawing);
       drawing.throwIfAborted();
       image = await saveImage(picture);
      } catch {
       // Preserve the letter and use its local decoration if the image service is unavailable.
       if (objectKey) { await this.discard(objectKey); objectKey = undefined; }
      }
     }
    }
   }
   signal.throwIfAborted();
   const current = await new PersonalSettingsStore(this.db, this.ownerId).read(), currentMedia = await this.settings();
   if (reward.kind === "postcard" && objectKey && currentMedia.version !== mediaSettings.version) {
    await this.discard(objectKey);
    objectKey = undefined; image = null;
   }
   if (reward.kind === "photo" ? currentMedia.version !== mediaSettings.version : JSON.stringify(current.model) !== JSON.stringify(settings.model))
    throw new ApiError(409, "MATIE_MEDIA_CONNECTION_CHANGED", "The model connection changed during generation. Retry with the current connection when ready.");
   const committed = await this.db.batch([{ sql: `UPDATE matie_game_rewards SET title=?,text=?,image_json=?,status='ready',lease_token=NULL,lease_until=0,error_code=NULL,error_message=NULL,updated_at=?
    WHERE id=? AND lease_token=? AND lease_until>? AND ${ownerGuard}`,
    values: [title, text, image, new Date(this.now()).toISOString(), reward.id, token, this.now(), this.ownerId] }]);
   if (committed[0].changes !== 1) { if (objectKey) await this.discard(objectKey); return reward.id; }
   return reward.id;
  } catch (failure) {
   if (objectKey) await this.discard(objectKey);
   const error = signal.aborted ? interrupted : personalModelFailure(failure, signal);
   const message = mediaModelMessages[error.code] ?? (error.code === "MATIE_CHAT_INTERRUPTED" ? interrupted.message : error.message);
   await this.db.batch([{ sql: `UPDATE matie_game_rewards SET status='failed',lease_token=NULL,lease_until=0,error_code=?,error_message=?,updated_at=? WHERE id=? AND lease_token=? AND ${ownerGuard}`,
    values: [error.code === "MATIE_CHAT_INTERRUPTED" ? interrupted.code : error.code, message, new Date(this.now()).toISOString(), reward.id, token, this.ownerId] }]);
   return reward.id;
  }
 }
 private async discard(key: string) {
  if (!this.options.storage) return;
  try {
   const referenced = await this.db.all({ sql: "SELECT id FROM matie_game_rewards WHERE json_extract(image_json,'$.storageKey')=? LIMIT 1", values: [key] });
   if (referenced.length) return;
   await this.options.storage.delete(key); await this.db.batch([{ sql: "DELETE FROM matie_game_media_objects WHERE key=?", values: [key] }]);
  }
  catch { /* Keep the staged object record for the next bounded cleanup. */ }
 }
 private async cleanup() {
  if (!this.options.storage) return;
  const rows = await this.db.all<{ key: string }>({ sql: `SELECT object.key FROM matie_game_media_objects object WHERE created_at<?
   AND NOT EXISTS(SELECT 1 FROM matie_game_rewards reward WHERE reward.lease_token=object.lease_token OR json_extract(reward.image_json,'$.storageKey')=object.key) LIMIT 4`, values: [this.now() - 300_000] });
  for (const row of rows) await this.discard(row.key);
 }
 async image(id: string) {
  await this.authorize();
  if (!gameMediaIdSchema.safeParse(id).success) throw new ApiError(400, "MATIE_MEDIA_ID_INVALID", "Choose a saved travel picture.");
  const [row] = await this.db.all<Reward>({ sql: "SELECT * FROM matie_game_rewards WHERE id=? AND kind IN ('photo','postcard') AND status='ready'", values: [id] });
  const reference = row?.image_json ? JSON.parse(row.image_json) : null;
  if (!reference?.storageKey || !/^matie-game\/[a-f0-9]{64}\/[a-f0-9-]{36}\.png$/.test(reference.storageKey)) throw new ApiError(404, "MATIE_MEDIA_NOT_FOUND", "This travel picture is not available yet.");
  if (!this.options.storage) throw new ApiError(503, "MATIE_MEDIA_FILES_REQUIRED", "This Site's private file storage is unavailable. Your journey is kept.");
  const image = await this.options.storage.get(reference.storageKey);
  if (!image || image.mime !== "image/png") throw new ApiError(404, "MATIE_MEDIA_NOT_FOUND", "The saved picture could not be opened. Your journey is kept.");
  return image;
 }
}
