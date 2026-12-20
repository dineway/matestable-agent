import { MAX_PET_BYTES, petIdentitySchema, petBundleSchema, type PetBundle, type PetIdentity } from "@matestable/matie-contracts/pet";
import { spriteVersion } from "@matestable/matie-contracts/avatar";

export async function createPetBundle(identity: PetIdentity, file: Blob): Promise<PetBundle> {
 const saved = petIdentitySchema.parse(identity), version = spriteVersion(saved.avatar.width, saved.avatar.height);
 if (!version || saved.avatar.spriteVersionNumber !== version) throw new Error("This Matie uses a still illustration. Ask the Matie skill to create an animated Pet from it, then upload and select the finished sheet here.");
 if (!["image/png", "image/webp"].includes(file.type) || !file.size || file.size > MAX_PET_BYTES) throw new Error("Choose an animated PNG or WebP up to 10 MiB.");
 const bytes = new Uint8Array(await file.arrayBuffer());
 let binary = "";
 for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
 const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
 return petBundleSchema.parse({ format: "matie-codex-pet/1", pet: { id: saved.id, displayName: saved.name, description: saved.description,
  spriteVersionNumber: version, spritesheetPath: `spritesheet.${file.type === "image/png" ? "png" : "webp"}` },
  source: { origin: saved.origin, mcpUrl: saved.mcpUrl }, file: { mime: file.type, size: file.size, sha256: Array.from(digest, byte => byte.toString(16).padStart(2,"0")).join(""), data: btoa(binary) } });
}
export function petSetupRequest(origin: string) {
 const url = new URL(origin);
 return `Use the matie-create skill to install my Matie from ${url.origin} as a local Codex Pet. Use the Matie Pet file I downloaded from Character settings, or help me download it through my signed-in Site. Preserve the saved name and animation, keep existing custom pets, and do not select it automatically. Connect this same instance's private MCP through its supported owner authorization, verify matie_status and read one Taste cabinet, and explain any unfinished connection. Do not copy general Codex history into Taste, expose private art, or change my model/provider. If the avatar is a still illustration, use the installed hatch-pet skill to create real v2 animation from it before installation.`;
}
