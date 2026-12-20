import { z } from "zod";
import { personalSettingsSchema } from "./personal.js";

export const avatarImageSchema = z.object({ src: z.string().min(1).max(2048), alt: z.string().max(200).optional(), width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), spriteVersionNumber: z.union([z.literal(1), z.literal(2)]).optional(), id: z.string().optional(), uploadId: z.string().optional(), libraryId: z.string().optional() });
export const avatarPickerSettingsSchema = z.object({ version: z.number().int().nonnegative(), character: avatarImageSchema.nullable(), illustration: avatarImageSchema.nullable().optional() });
export const avatarChoiceSchema = z.object({ id: z.string().min(1), name: z.string(), image: avatarImageSchema, description: z.string().optional(), illustrationId: z.string().optional() });
export const avatarSelectionSchema = z.object({ version: z.number().int().nonnegative(), preset: z.literal(true).optional(), uploadId: z.uuid().optional(), illustrationId: z.uuid().optional(), illustration: z.literal(true).optional(), avatarId: z.uuid().optional() }).strict();
export const avatarCreationInputSchema = z.object({ theme: z.string().trim().min(1).max(500), version: z.number().int().nonnegative() }).strict();
export const personalAvatarViewSchema = avatarPickerSettingsSchema.extend({ personal: personalSettingsSchema, creation: z.object({ theme: z.string(), state: z.enum(["running", "ready", "failed", "cancelled"]), error: z.string().nullable() }).nullable() });
export type AvatarPickerSettings = z.infer<typeof avatarPickerSettingsSchema>;
export type AvatarChoice = z.infer<typeof avatarChoiceSchema>;
export type PersonalAvatarView = z.infer<typeof personalAvatarViewSchema>;
