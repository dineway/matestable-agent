import { createHash } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { petIdentitySchema, petBundleSchema, MAX_PET_BYTES, type PetBundle } from "@matestable/matie-contracts/pet";
import type { PersonalCharacter } from "@matestable/matie-contracts/personal-settings";
import { normalizeAvatarUpload } from "./validation.ts";

export function personalPetIdentity(character: PersonalCharacter, origin: string) {
 return petIdentitySchema.parse({ id: `matie-${createHash("sha256").update(new URL(origin).origin).digest("hex").slice(0,24)}`,
  name: character.name, description: character.description ?? "A personal Matie Taste Agent.", origin: new URL(origin).origin,
  mcpUrl: new URL("/mcp", origin).href, avatar: character.avatar });
}

export async function validatePetBundle(input: unknown): Promise<{ bundle: PetBundle; bytes: Uint8Array }> {
 if (Buffer.byteLength(JSON.stringify(input) ?? "") > Math.ceil(MAX_PET_BYTES / 3) * 4 + 12000) throw new ApiError(413, "MATIE_PET_TOO_LARGE", "Choose a Matie Pet file containing an image up to 10 MiB.");
 const parsed = petBundleSchema.safeParse(input);
 if (!parsed.success) throw new ApiError(400, "MATIE_PET_INVALID", "This Matie Pet file is invalid. Download it again from Character settings.");
 const bundle = parsed.data, bytes = Buffer.from(bundle.file.data, "base64");
 if (bytes.length !== bundle.file.size || bytes.toString("base64") !== bundle.file.data || createHash("sha256").update(bytes).digest("hex") !== bundle.file.sha256)
  throw new ApiError(400, "MATIE_PET_FILE_CHANGED", "The Pet image does not match its recorded bytes. Existing pets are unchanged.");
 const mime = bytes[0] === 137 && bytes.toString("ascii", 1, 4) === "PNG" ? "image/png" : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" ? "image/webp" : null;
 if (mime !== bundle.file.mime || bundle.pet.spritesheetPath !== `spritesheet.${mime === "image/png" ? "png" : "webp"}`)
  throw new ApiError(400, "MATIE_PET_FILE_INVALID", "Use a PNG or WebP matching the Pet manifest.");
 const image = await normalizeAvatarUpload(bytes);
 if (image.spriteVersionNumber !== bundle.pet.spriteVersionNumber) throw new ApiError(400, "MATIE_PET_VERSION_INVALID", "The Pet animation format does not match its image.");
 const photon = await import("@cf-wasm/photon"), decoded = photon.PhotonImage.new_from_byteslice(image.bytes);
 try {
  const pixels = decoded.get_raw_pixels(), counts = [6, 8, 8, 4, 5, 8, 6, 6, 6, ...(image.spriteVersionNumber === 2 ? [8, 8] : [])];
  for (let row = 0; row < counts.length; row++) for (let column = 0; column < 8; column++) {
   let visible = 0, transparent = 0;
   for (let y = row * 208; y < (row + 1) * 208; y++) for (let x = column * 192; x < (column + 1) * 192; x++) {
    const alpha = pixels[(y * 1536 + x) * 4 + 3];
    if (alpha) visible++; else transparent++;
   }
   if (column < counts[row] ? !visible || !transparent : visible > 0)
    throw new ApiError(400, "MATIE_PET_FRAMES_INVALID", `Animation row ${row + 1}, frame ${column + 1} needs repair. Used frames need visible art and transparency; unused frames must be transparent.`);
  }
 } finally { decoded.free(); }
 return { bundle, bytes };
}
