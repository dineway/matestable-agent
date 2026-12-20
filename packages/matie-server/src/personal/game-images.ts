import OpenAI, { toFile } from "openai";
import { imageSize } from "image-size";
import { isIP } from "node:net";
import { ApiError } from "@matestable/matie-contracts/errors";
import { isDefaultAvatarSource, type MatieAvatar } from "@matestable/matie-contracts/avatar";
import { presetFromSprite, presetPortrait } from "@matestable/matie-contracts/avatar-catalog";
import type { GameImageModel } from "@matestable/matie-contracts/travel/media";
import { travelPhotoInstructions, type PhotoDirection } from "../travel/media-prompts.ts";
import { defaultGamePortrait } from "./game-default-portrait.ts";
import type { GameMediaObject } from "./game-media-storage.ts";
import type { ModelConnection } from "./model.ts";

export type GameImage = GameMediaObject & { width: number; height: number };
export type GamePhotoRequest = PhotoDirection & {
 name: string; venueName: string; venueImage: MatieAvatar; sceneImage?: MatieAvatar; character: MatieAvatar; portrait?: GameMediaObject;
};
export type GamePostcardModel = (prompt: string, signal: AbortSignal) => Promise<GameImage>;
export type GamePhotoModel = (request: GamePhotoRequest, signal: AbortSignal) => Promise<GameImage>;
export type GameImageOptions = { fetch?: typeof fetch; localAsset?: (path: string, signal: AbortSignal) => Promise<Uint8Array> };
const imageLimit = 8_000_000;

export function publicGameImageUrl(value: string) {
 let url: URL;
 try { url = new URL(value); } catch { throw new ApiError(422, "MATIE_IMAGE_REFERENCE_UNAVAILABLE", "Use an accessible image address or a configured local asset reader for this character."); }
 if (url.protocol !== "https:" || url.username || url.password || isIP(url.hostname.replace(/^\[|\]$/g, "")) || url.hostname === "localhost" || /\.(localhost|local|internal|test|invalid)$/.test(url.hostname) || !url.hostname.includes("."))
  throw new ApiError(422, "MATIE_IMAGE_REFERENCE_UNAVAILABLE", "Use a public HTTPS reference image without credentials.");
 return url;
}

async function limitedBytes(response: Response, limit: number) {
 if (!response.ok || !response.body) { await response.body?.cancel(); throw new ApiError(503, "MATIE_IMAGE_REFERENCE_UNAVAILABLE", "A saved image could not be reached. The journey is kept."); }
 const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
 try {
  for (;;) {
   const { done, value } = await reader.read(); if (done) break;
   size += value.byteLength; if (size > limit) throw new ApiError(413, "MATIE_IMAGE_TOO_LARGE", "This image is too large. Use an image under 8 MB and four million pixels.");
   chunks.push(value);
  }
 } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
 return new Uint8Array(Buffer.concat(chunks));
}

export async function normalizeGameImage(bytes: Uint8Array, sprite = false, maxEdge = 1200): Promise<GameImage> {
 if (!bytes.length || bytes.length > imageLimit) throw new ApiError(413, "MATIE_IMAGE_TOO_LARGE", "Use an image under 8 MB and four million pixels.");
 let dimensions;
 try { dimensions = imageSize(bytes); } catch { throw new ApiError(422, "MATIE_IMAGE_INVALID", "Use a readable PNG, JPEG or WebP image."); }
 if (!["png", "jpg", "webp"].includes(dimensions.type ?? "") || !dimensions.width || !dimensions.height || dimensions.width * dimensions.height > 4_000_000)
  throw new ApiError(422, "MATIE_IMAGE_INVALID", "Use a PNG, JPEG or WebP image with at most four million pixels.");
 if (sprite && (dimensions.width !== 1536 || ![1872, 2288].includes(dimensions.height)))
  throw new ApiError(422, "MATIE_IMAGE_INVALID", "This character atlas does not match a supported Matie sprite sheet.");
 const photon = await import("@cf-wasm/photon");
 let input: InstanceType<typeof photon.PhotonImage> | undefined, cropped: typeof input, resized: typeof input;
 try {
  input = photon.PhotonImage.new_from_byteslice(bytes);
  const source = sprite ? (cropped = photon.crop(input, 0, 0, 192, 208)) : input;
  const scale = Math.min(1, maxEdge / Math.max(source.get_width(), source.get_height()));
  const output = scale < 1 ? (resized = photon.resize(source, Math.max(1, Math.round(source.get_width() * scale)), Math.max(1, Math.round(source.get_height() * scale)), photon.SamplingFilter.Lanczos3)) : source;
  const normalized = output.get_bytes();
  if (normalized.length > imageLimit) throw new ApiError(413, "MATIE_IMAGE_TOO_LARGE", "The prepared image is too large. Use a smaller reference.");
  return { bytes: normalized, mime: "image/png", width: output.get_width(), height: output.get_height() };
 } catch (error) {
  if (error instanceof ApiError) throw error;
  throw new ApiError(422, "MATIE_IMAGE_INVALID", "This image could not be prepared. Use a readable PNG, JPEG or WebP reference.");
 } finally { resized?.free(); cropped?.free(); input?.free(); }
}

export async function gameImageReference(image: MatieAvatar, role: "venue" | "character", signal: AbortSignal, options: GameImageOptions = {}) {
 if (role === "character" && isDefaultAvatarSource(image.src)) return normalizeGameImage(new Uint8Array(Buffer.from(defaultGamePortrait, "base64")));
 const preset = role === "character" && presetFromSprite(image.src);
 if (preset) image = { src: new URL(presetPortrait(preset), "https://matestable.com").href };
 let bytes: Uint8Array;
 if (role === "character" && /^\/(?!\/)/.test(image.src) && options.localAsset) bytes = await options.localAsset(image.src, signal);
 else bytes = await limitedBytes(await (options.fetch ?? fetch)(publicGameImageUrl(image.src), { redirect: "manual", credentials: "omit", signal }), imageLimit);
 return normalizeGameImage(bytes, role === "character" && Boolean(image.spriteVersionNumber));
}

async function venueReference(request: GamePhotoRequest, signal: AbortSignal, options: GameImageOptions) {
 if (request.sceneImage?.src && request.sceneImage.src !== request.venueImage.src) {
  try { return await gameImageReference(request.sceneImage, "venue", signal, options); }
  catch { signal.throwIfAborted(); }
 }
 return gameImageReference(request.venueImage, "venue", signal, options);
}

function gameImageClient(config: GameImageModel, connection: ModelConnection) {
 if (!connection.apiKey) throw new ApiError(503, "MATIE_IMAGE_KEY_REQUIRED", "Connect your image model key in the secure Site setup, then retry this photo.");
 if (connection.keyBaseUrl?.replace(/\/+$/, "") !== config.baseUrl.replace(/\/+$/, ""))
  throw new ApiError(409, "MATIE_IMAGE_KEY_ADDRESS_CHANGED", "Connect an image key for this API address. A previous provider's key will not be sent elsewhere.");
 // The SDK can test multipart support locally through this Response constructor.
 const send = Object.assign(async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
   const response = await (connection.fetch ?? fetch)(url, init);
   if (!response.ok) return response;
   const bytes = await limitedBytes(response, 12_000_000);
   return new Response(bytes, { status: response.status, headers: response.headers });
  }, { Response });
 return new OpenAI({ apiKey: connection.apiKey, baseURL: config.baseUrl.replace(/\/+$/, ""), maxRetries: 0, timeout: 110_000,
  fetch: send, fetchOptions: { redirect: "manual" } });
}

async function gameImage(image: { b64_json?: string; url?: string } | undefined, signal: AbortSignal, options: GameImageOptions, maxEdge = 1200) {
 let bytes: Uint8Array;
 if (image?.b64_json && /^[A-Za-z0-9+/]+={0,2}$/.test(image.b64_json) && image.b64_json.length <= 11_000_000) bytes = new Uint8Array(Buffer.from(image.b64_json, "base64"));
 else if (image?.url) bytes = await limitedBytes(await (options.fetch ?? fetch)(publicGameImageUrl(image.url), { redirect: "manual", credentials: "omit", signal }), imageLimit);
 else throw new ApiError(502, "MATIE_TRAVEL_PHOTO_INVALID", "The image service returned no usable picture. Your saved journey is kept.");
 return normalizeGameImage(bytes, false, maxEdge);
}

export function personalGamePostcard(config: GameImageModel, connection: ModelConnection, options: GameImageOptions = {}): GamePostcardModel {
 const client = gameImageClient(config, connection);
 return async (prompt, signal) => {
  const result = await client.images.generate({ model: config.model, n: 1, size: "1024x1024", prompt }, { signal });
  return gameImage(result.data?.[0], signal, options, 640);
 };
}

export function personalGamePhoto(config: GameImageModel | null, connection: ModelConnection, options: GameImageOptions & {
 fallbackPortrait?: () => Promise<GameMediaObject | undefined>;
} = {}): GamePhotoModel {
 if (!config) throw new ApiError(503, "MATIE_IMAGE_MODEL_REQUIRED", "Connect an image model in Connections & models to finish travel photos. Your journey is saved.");
 const client = gameImageClient(config, connection);
 return async (request, signal) => {
  const venue = await venueReference(request, signal, options);
  let previousPortrait = false;
  let character: GameImage;
  try {
   character = await gameImageReference(request.character, "character", signal, options);
  } catch (error) {
   signal.throwIfAborted();
   const fallback = request.portrait ?? await options.fallbackPortrait?.();
   if (!fallback) throw error;
   const portrait = await normalizeGameImage(fallback.bytes).catch(() => undefined);
   if (!portrait) throw error;
   character = portrait;
   previousPortrait = true;
  }
  const prompt = travelPhotoInstructions(request.name, request.venueName, { ...request, previousPortrait });
  const result = await client.images.edit({ model: config.model, n: 1, size: "1536x1024", prompt,
   image: [await toFile(venue.bytes, "venue.png", { type: "image/png" }), await toFile(character.bytes, "matie.png", { type: "image/png" })] }, { signal });
  const photo = await gameImage(result.data?.[0], signal, options);
  const output = Buffer.from(photo.bytes);
  if ([venue, character].some(reference => output.equals(reference.bytes)))
   throw new ApiError(502, "MATIE_TRAVEL_PHOTO_INVALID", "The image service returned a reference unchanged. Your saved journey is kept.");
  return photo;
 };
}
