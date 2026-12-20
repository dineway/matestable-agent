import { imageSize } from "image-size";
import { ApiError } from "@matestable/matie-contracts/errors";
import { spriteVersion, type MatieAvatar } from "@matestable/matie-contracts/avatar";
import { cmsImageSource } from "@matestable/matie-contracts/media";

export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
export function checkedSprite(image: unknown): MatieAvatar {
 const value = image as MatieAvatar | null, version = spriteVersion(value?.width, value?.height);
 if (!value || !cmsImageSource(value) || !version) throw new ApiError(400, "INVALID_MATIE_AVATAR", "Choose a Codex Pets PNG or WebP spritesheet: 1536 × 1872 (v1) or 1536 × 2288 (v2).");
 return { ...value, src: cmsImageSource(value)!, spriteVersionNumber: version };
}

/** Decode and re-encode the complete atlas; no crop, resize or metadata is retained. */
export async function normalizeAvatarUpload(bytes: Uint8Array) {
 if (!bytes.length || bytes.length > MAX_AVATAR_BYTES) throw new ApiError(413, "INVALID_AVATAR_SIZE", "Choose a spritesheet up to 10 MB.");
 let size;
 try { size = imageSize(bytes); } catch { throw new ApiError(400, "INVALID_MATIE_AVATAR", "This image cannot be read. Choose a PNG or WebP spritesheet."); }
 if (!["png", "webp"].includes(size.type ?? "")) throw new ApiError(400, "INVALID_MATIE_AVATAR", "Choose a PNG or WebP spritesheet.");
 const avatar = checkedSprite({ src: "/validated-avatar", width: size.width, height: size.height });
 const photon = await import("@cf-wasm/photon");
 let decoded: InstanceType<typeof photon.PhotonImage> | undefined;
 try {
  decoded = photon.PhotonImage.new_from_byteslice(bytes);
  if (decoded.get_width() !== avatar.width || decoded.get_height() !== avatar.height) throw new Error("Image dimensions changed during decoding");
  const normalized = decoded.get_bytes();
  if (normalized.length > MAX_AVATAR_BYTES) throw new ApiError(413, "INVALID_AVATAR_SIZE", "The prepared spritesheet exceeds 10 MB. Choose a smaller file.");
  return { bytes: normalized, mime: "image/png", width: avatar.width!, height: avatar.height!, spriteVersionNumber: avatar.spriteVersionNumber! };
 } catch (error) {
  if (error instanceof ApiError) throw error;
  throw new ApiError(400, "INVALID_MATIE_AVATAR", "This spritesheet could not be decoded. Your current avatar is unchanged.");
 } finally { decoded?.free(); }
}
