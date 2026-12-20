import { z } from "zod";
import { personalCharacterSchema } from "./personal-settings.js";
import { tasteTimestampSchema } from "./timestamps.js";

export const MAX_TASTE_ASSET_ARCHIVE_BYTES = 32_000_000;
export const MAX_PORTABLE_AVATAR_BYTES = 10 * 1024 * 1024;
export const portableAvatarPath = (id: string) => `/matie-archive/avatars/${id}`;
export const portableAvatarSchema = z.object({
 id: z.uuid(), name: z.string().min(1).max(180), kind: z.enum(["upload", "illustration"]),
 createdAt: tasteTimestampSchema, image: personalCharacterSchema.shape.avatar,
 file: z.object({ mime: z.enum(["image/png", "image/jpeg", "image/webp"]), size: z.number().int().positive().max(MAX_PORTABLE_AVATAR_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), data: z.string().min(4).max(Math.ceil(MAX_PORTABLE_AVATAR_BYTES / 3) * 4).regex(/^[A-Za-z0-9+/]*={0,2}$/),
 }).strict(),
}).strict();
export const portableAvatarLibrarySchema = z.array(portableAvatarSchema).max(64);
export type PortableAvatar = z.infer<typeof portableAvatarSchema>;
