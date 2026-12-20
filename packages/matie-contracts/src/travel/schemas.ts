import { tasteTimestampSchema } from "../timestamps.js";
import { z } from "zod";
import { personalCharacterSchema } from "../personal-settings.ts";
import { personalGameConfigChangeSchema, personalGameRulesSchema } from "./personal-game.ts";
import { gameMediaProgressSchema } from "./media.ts";

const text = z.string(), at = tasteTimestampSchema, kind = z.enum(["ordinary", "expedition"]);
const coordinates = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const image = z.object({ src: text, alt: text });
const avatar = personalCharacterSchema.shape.avatar;
export const travelVenueSchema = z.object({ id: text, name: text, href: text, city: text, cityName: text, coordinates,
 address: text, description: text, cuisine: text, rating: z.number().nullable(), image: image.nullable(), sceneImage: image.optional(),
 recommendations: z.array(z.object({ author: text, text, href: text })), specialties: z.array(text),
 source: z.object({ revision: text.nullable(), retrievedAt: text, recommendations: z.array(z.object({ id: text, revision: text })) }).optional(),
});
const route = z.object({ coordinates: z.array(coordinates), distanceKm: z.number(), transport: z.enum(["walking", "cycling", "driving"]), source: text, fetchedAt: text });
const weather = z.object({ temperature: z.number(), summary: text, precipitation: z.number(), windSpeed: z.number(), forecastAt: text, fetchedAt: text, source: text });
export const travelPlanSchema = z.object({ home: z.object({ coordinates, city: text, cityName: text }),
 stops: z.array(z.object({ visit: z.number().optional(), matchedWish: text.optional(), takeawayDish: text.optional(), moment: text.optional(), venue: travelVenueSchema, route, arrivalAt: at, leaveAt: at, weather: weather.nullable(), activity: text })),
 returnRoute: route, departedAt: at, returningAt: at, returnsAt: at, personality: text, name: text, character: avatar.nullable(), startingStamina: z.number(), completionCoins: z.number().optional(), photosAvailable: z.boolean().optional(),
 growth: z.object({ courage: z.number(), resourcefulness: z.number() }).optional(),
});
const bag = z.object({ followUp: z.object({ venueId: text, mode: z.enum(["again","similar","takeaway"]) }).optional(), kind, food: z.number(), budget: z.number(), luckyItem: text, wish: text, theme: text });
const event = z.object({ id: text, tripId: text.optional(), kind: z.enum(["invitation", "story", "weather", "companion", "encounter"]), title: text, text, at, venueId: text,
 companion: z.object({ name: text, virtual: z.boolean(), place: text.optional(), image: avatar.nullable().optional() }).optional() });
export const travelTripSchema = z.object({ id: z.uuid(), kind, stage: z.enum(["outbound", "exploring", "returning", "completed", "exhausted"]), bag, plan: travelPlanSchema,
 rules: personalGameRulesSchema.optional(), engineVersion: text.optional(),
 completedAt: at.nullable(), stamina: z.number(), events: z.array(event), progress: z.number().min(0).max(1), currentStop: z.number().int(), visitedStops: z.number().int().min(0) });
export const travelRewardSchema = z.object({ id: text, kind: z.enum(["diary", "photo", "postcard", "specialty", "collectible", "lucky-item"]), title: text, text,
 tripId: text.nullable(), venueId: text.nullable(), venueName: text.optional(), venueHref: text.optional(), itemId: text.nullable(), rarity: z.enum(["ordinary", "rare"]),
 status: z.enum(["ready", "pending", "failed"]), image: image.nullable(), createdAt: at,
 processing: gameMediaProgressSchema.optional(),
 diaryPreview: z.object({ portrait: z.object({ dish: text.optional() }).optional(), city: text.optional(), cityName: text.optional(), motif: text.optional(), visit: z.number().optional(), venueImage: image.nullable(), character: avatar.nullable() }).optional(),
});
export const travelRewardPageSchema = z.object({ pins: z.array(text).optional(), items: z.array(travelRewardSchema), cursor: text.nullable() });
export const personalGameStateSchema = z.object({ owner: z.literal(true), authority: z.literal("personal"), name: text, city: text.nullable(), cityName: text.nullable(),
 status: z.enum(["at-home", "away", "returning"]), coins: z.number().int().min(0), rules: personalGameRulesSchema, config: personalGameConfigChangeSchema,
 dailySupplies: z.object({ amount: z.number(), receivedToday: z.boolean() }), growth: z.object({ fitness: z.number(), courage: z.number(), resourcefulness: z.number(), trips: z.number() }),
 expeditionUnlocked: z.boolean(), ownedItems: z.array(text), activeTrip: travelTripSchema.nullable(),
 history: z.array(z.object({ id: z.uuid(), kind, place: text.optional(), thumbnail: image.nullable().optional(), departedAt: at, completedAt: at })), recentEvents: z.array(event),
 rewards: z.array(travelRewardSchema), rewardCursor: text.nullable(), unavailableReason: text.optional(), serverTime: at,
}).strict();
export const personalGameShowcaseSchema = z.object({ owner: z.literal(false), name: text, avatar, city: z.null(), cityName: z.null(), status: z.enum(["at-home", "away", "returning"]),
 rewards: z.array(travelRewardSchema.omit({ processing: true }).extend({ kind: z.enum(["specialty", "collectible", "lucky-item"]), tripId: z.null(), venueId: z.null(), image: z.null(), status: z.literal("ready") }).strict()),
 rewardCursor: text.nullable(), serverTime: at,
}).strict();
export const travelDiarySchema = z.object({ trip: travelTripSchema, rewards: z.array(travelRewardSchema), serverTime: at });
