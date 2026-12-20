import { z } from "zod";
import { personalityValues } from "./personality.js";
import { DEFAULT_MATIE_AVATAR, spriteVersion } from "./avatar.js";

const image = z.object({ src: z.string().max(2048).refine(value => /^\/(?!\/)/.test(value) || /^https:\/\//.test(value)), alt: z.string().max(200).default(""),
	width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), spriteVersionNumber: z.union([z.literal(1), z.literal(2)]).optional() }).strict()
	.refine(value => !value.spriteVersionNumber || spriteVersion(value.width, value.height) === value.spriteVersionNumber, "Use a compatible Matie sprite sheet.");
export const personalCharacterSchema = z.object({ name: z.string().trim().min(1).max(60), personality: z.enum(personalityValues), instructions: z.string().trim().max(4000), avatar: image, description: z.string().max(1000).optional(), creationTheme: z.string().max(2000).optional() }).strict();
export const personalReasoningEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export const personalModelSchema = z.object({ mode: z.enum(["openai-compatible", "codex"]),
	baseUrl: z.url().max(2048).refine(value => { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash; }),
	runnerId: z.string().uuid().optional(), model: z.string().trim().min(1).max(200), maxOutputTokens: z.number().int().min(256).max(16_000),
	reasoningEffort: z.enum(personalReasoningEfforts).optional(),
}).strict();
export type PersonalCharacter = z.infer<typeof personalCharacterSchema>;
export type PersonalModel = z.infer<typeof personalModelSchema>;
export const defaultPersonalCharacter: PersonalCharacter = { name: "Matie", personality: "direct", instructions: "", avatar: { ...DEFAULT_MATIE_AVATAR, alt: "Shadebird" } };
export const defaultPersonalModel: PersonalModel = { mode: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", model: "deepseek/deepseek-v4.1-flash-1214", maxOutputTokens: 16000, reasoningEffort: "low" };
