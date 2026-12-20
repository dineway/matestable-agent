import { z } from "zod";
import { TRAVEL_RULES, TRAVEL_BUDGETS, LUCKY_ITEMS, type TravelRules } from "./catalog.ts";
import type { TravelState } from "./types.ts";
import type { MatieAvatar } from "../avatar.ts";

export const personalGameRulesSchema = z.object({
 starterCoins: z.number().int().min(0).max(1_000_000), dailyCoins: z.number().int().min(0).max(10_000),
 foodPrice: z.number().int().min(0).max(10_000), ordinaryReward: z.number().int().min(0).max(10_000), expeditionReward: z.number().int().min(0).max(100_000),
 expeditionUnlockTrips: z.number().int().min(0).max(1000), gearChance: z.number().min(0).max(1), gearGuaranteeWindow: z.number().int().min(1).max(1000),
 ordinaryMinutesPerFood: z.number().min(0.05).max(1440), expeditionHoursPerFood: z.number().min(0.05).max(24 * 30),
}).strict();
export const personalGameConfigSchema = z.object({
 city: z.string().regex(/^[a-z0-9-]{1,80}$/).nullable(), showcase: z.boolean(), rules: personalGameRulesSchema,
}).strict();
export const personalGameConfigChangeSchema = personalGameConfigSchema.extend({ version: z.number().int().min(0) });
export type PersonalGameConfig = z.infer<typeof personalGameConfigSchema>;
export const defaultPersonalGameConfig: PersonalGameConfig = { city: null, showcase: false, rules: { ...TRAVEL_RULES } };
export type PersonalGameState = TravelState & { rules: TravelRules; config: PersonalGameConfig & { version: number }; authority: "personal" };
export type PersonalGameShowcase = TravelState & { avatar: MatieAvatar };

const followUp = z.object({ venueId: z.string().min(1).max(180), mode: z.enum(["again","similar","takeaway"]) }).strict().optional();

export const gameOptionsSchema = z.object({
 theme: z.string().max(40).default("ordinary"),
 avoid: z.array(z.string().min(1).max(300)).max(12).default([]),
 followUp,
}).strict();

export const gameDepartureSchema = z.object({
 followUp,
 requestKey: z.uuid(), kind: z.enum(["ordinary", "expedition"]), food: z.number().int().min(1).max(3),
 budget: z.union(TRAVEL_BUDGETS.map(value => z.literal(value))), luckyItem: z.enum(LUCKY_ITEMS.map(item => item.id)),
 wish: z.string().trim().max(300).default(""), theme: z.string().max(40).default("local-favourites"),
}).strict();
