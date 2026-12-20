import { z } from "zod";
import { avatarImageSchema } from "./avatar-settings.js";

export const MAX_PET_BYTES = 10 * 1024 * 1024;
const local = new Set(["localhost", "127.0.0.1", "[::1]"]);
export const petSiteUrlSchema = z.url().max(2048).refine(value => {
 const url = new URL(value);
 return !url.username && !url.password && !url.search && !url.hash && (url.protocol === "https:" || url.protocol === "http:" && local.has(url.hostname));
}, "Use your Matie address without credentials or query parameters.");
export const petIdentitySchema = z.object({
 id: z.string().regex(/^matie-[a-f0-9]{24}$/), name: z.string().trim().min(1).max(60), description: z.string().max(1000),
 origin: petSiteUrlSchema, mcpUrl: petSiteUrlSchema, avatar: avatarImageSchema,
}).strict().refine(value => new URL(value.mcpUrl).origin === new URL(value.origin).origin, "Connect to this Matie's own MCP endpoint.");
export const petManifestSchema = z.object({
 id: z.string().regex(/^matie-[a-f0-9]{24}$/), displayName: z.string().trim().min(1).max(60), description: z.string().max(1000),
 spriteVersionNumber: z.union([z.literal(1), z.literal(2)]), spritesheetPath: z.enum(["spritesheet.png", "spritesheet.webp"]),
}).strict();
export const petBundleSchema = z.object({
 format: z.literal("matie-codex-pet/1"), pet: petManifestSchema,
 source: z.object({ origin: petSiteUrlSchema, mcpUrl: petSiteUrlSchema }).strict(),
 file: z.object({ mime: z.enum(["image/png", "image/webp"]), size: z.number().int().min(1).max(MAX_PET_BYTES), sha256: z.string().regex(/^[a-f0-9]{64}$/), data: z.string().min(4).max(Math.ceil(MAX_PET_BYTES / 3) * 4) }).strict(),
}).strict().refine(value => new URL(value.source.mcpUrl).origin === new URL(value.source.origin).origin, "The MCP endpoint must belong to the same Matie.");
export type PetIdentity = z.infer<typeof petIdentitySchema>;
export type PetBundle = z.infer<typeof petBundleSchema>;
