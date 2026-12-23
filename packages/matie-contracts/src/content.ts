import { z } from "zod";

const city = z.string().trim().regex(/^[a-z0-9-]{1,80}$/);
const identifier = z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/);
const page = { limit: z.number().int().min(1).max(10).default(6), offset: z.number().int().min(0).max(5000).default(0) };
const workKind = z.enum(["recommendation", "guide", "answer"]);

export const contentInputs = {
	matie_cities: z.object({}).strict(),
	matie_takeaway_menu: z.object({
		city: city.optional(), query: z.string().trim().max(80).default(""), offset: page.offset,
	}).strict(),
	matie_takeaway_dishes: z.object({ choices: z.array(z.object({ shopId: identifier, dish: z.string().trim().min(1).max(100) }).strict()).min(1).max(24) }).strict(),
	matie_takeaway_stops: z.object({ ids: z.array(identifier).min(1).max(24) }).strict(),
	matie_find_venues: z.object({ city, query: z.string().trim().max(120).default(""), ...page,
  nearby:z.object({ longitude:z.number().min(-180).max(180), latitude:z.number().min(-90).max(90), radiusKm:z.number().min(0.5).max(50) }).strict().optional(),
  includeRecommendations:z.boolean().optional(),
 }).strict(),
	matie_venue: z.object({ id: identifier }).strict(),
	matie_find_published_work: z.object({ kind: workKind, city, venueId: identifier.optional(), query: z.string().trim().max(120).default(""), ...page }).strict(),
	matie_published_work: z.object({ kind: workKind, id: identifier }).strict(),
};
export type ContentTool = keyof typeof contentInputs;

const descriptions: Record<ContentTool, string> = {
	matie_takeaway_menu: "Browse published restaurants and named dishes for Matie's free virtual takeaway game. This never orders food or checks actual delivery availability.",
	matie_takeaway_dishes: "Check exact dish names against published menus. Returns public menu entries only. This does not create an order.",
	matie_takeaway_stops: "Resolve published restaurant IDs to their public map positions. Missing and unpublished positions are omitted. No owner or delivery details are accepted.",
	matie_cities: "List supported restaurant cities. Public content only; no account or Taste access.",
	matie_find_venues: "Find currently published restaurants in a city. Returns evidence summaries and IDs for matie_venue; an empty result is not a service failure.",
	matie_venue: "Read a restaurant's current published facts, menu, JTBD jobs and available evidence. Missing review evidence and dietary/budget guarantees remain explicitly unknown.",
	matie_find_published_work: "Find public Recommendations, Guides or Answers in a city. Returns only work whose publication and author access are current.",
	matie_published_work: "Read current public culinary work and its source links. Never returns private Taste, chats, drafts or user biography.",
};

const text = z.string(), nullableText = text.nullable();
const publicUrl = z.url().refine(value => { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password; }).nullable();
export const publicVenueSchema = z.object({
	id: text, name: text, city: text, suburb: text, address: text, cuisine: text, canonicalUrl: publicUrl,
	latitude: z.number().min(-90).max(90).nullable().optional(), longitude: z.number().min(-180).max(180).nullable().optional(), image: publicUrl.optional(),
	sceneImage: publicUrl.optional(),
	sourceRevision: nullableText, currency: nullableText, description: text, highlights: text, website: publicUrl, bookingUrl: publicUrl,
	menu: z.object({ categories: z.array(z.object({ name: text, items: z.array(z.object({ name: text, description: text, amount: z.number().nullable(), currency: nullableText, rawPrice: nullableText, quality: text })) })), itemCount: z.number(), invalidPrices: z.number() }),
	hours: z.looseObject({ raw: z.unknown().optional() }),
	sections: z.object({ advantages: z.unknown(), popular_items: z.unknown(), tips: z.unknown() }),
	jobs: z.array(z.object({ id: nullableText, statement: text, dimension: nullableText, level: nullableText, evidenceIds: z.array(text), unavailableEvidenceIds: z.array(text) })),
	differentiators: z.array(z.object({ id: nullableText, claim: text, evidenceIds: z.array(text), unavailableEvidenceIds: z.array(text),
		inversion: z.object({ opposite: text, result: text, rationale: text }).nullable().optional() })),
	emotionalOutcomes: z.array(z.object({ outcome: text, evidenceIds: z.array(text), unavailableEvidenceIds: z.array(text) })).default([]),
	evidence: z.array(z.object({ id: text, text, sourceType: text, sourceUrl: publicUrl, scope: text })),
	quality: z.object({ mealBudgetUnknown: z.boolean(), dietaryGuaranteesUnknown: z.boolean(), archival: z.boolean(), missingSourceEvidence: z.boolean() }),
	provenance: z.object({ snapshotAt: text, sourceVersion: nullableText, normalizerVersion: text }),
});
export type PublicVenue = z.infer<typeof publicVenueSchema>;
const takeawayImage = z.object({ src: z.url().regex(/^https?:\/\//), alt: text });
const point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const pickup = z.object({ id: identifier, name: text, city, coordinates: point });
export type TakeawayPickup = z.infer<typeof pickup>;
export const takeawayRouteSchema = z.object({
	stops: z.array(pickup.extend({ handoff: z.boolean() })).min(1).max(24),
	destination: point,
	toHome: z.boolean(),
	road: z.object({ coordinates: z.array(point).min(2), source: z.url().regex(/^https:\/\//) }).nullable(),
});
export type TakeawayRoute = z.infer<typeof takeawayRouteSchema>;
const takeawayMenu = z.object({
	retrievedAt: text, city, cities: z.array(z.object({ id: city, name: text })),
	shops: z.array(z.object({
		id: identifier, name: text, suburb: text, cuisine: text, href: z.url().regex(/^https?:\/\//),
		image: takeawayImage.nullable(),
		dishes: z.array(z.object({ name: text, category: text, image: takeawayImage.optional() })).min(1),
	})),
	nextOffset: z.number().int().nonnegative().nullable(),
});
export type TakeawayMenu = z.infer<typeof takeawayMenu>;
export type TakeawayShop = TakeawayMenu["shops"][number];

export function takeawayQuery(url: URL) {
	const params = url.searchParams;
	return { city: params.get("city") || undefined, query: params.get("query") ?? "", offset: Number(params.get("offset") ?? 0) };
}

export const contentOutputs = {
	matie_takeaway_menu: takeawayMenu,
	matie_takeaway_dishes: z.object({ retrievedAt: text, choices: z.array(z.object({
		shopId: identifier, shop: text, href: z.url().regex(/^https?:\/\//), dish: text, photo: takeawayImage.shape.src.optional(),
	})).max(24) }),
	matie_takeaway_stops: z.object({ retrievedAt: text, stops: z.array(pickup).max(24) }),
	matie_cities: z.object({ retrievedAt: text, cities: z.array(z.object({ id: text, name: text, region: text, country: text, latitude: z.number().min(-90).max(90).nullable().optional(), longitude: z.number().min(-180).max(180).nullable().optional() })) }),
	matie_find_venues: z.object({ retrievedAt: text, venues: z.array(z.object({ id: text, name: text, city: text, suburb: text, cuisine: text, canonicalUrl: publicUrl, description: text, sourceRevision: nullableText,
  latitude:z.number().min(-90).max(90).nullable().optional(),longitude:z.number().min(-180).max(180).nullable().optional(),distanceKm:z.number().nonnegative().optional(), price:z.string().optional(),recommenderCount:z.number().int().nonnegative().optional() })), nextOffset: z.number().nullable() }),
	matie_venue: z.object({ retrievedAt: text, venue: publicVenueSchema }),
	matie_find_published_work: z.object({ retrievedAt: text, works: z.array(z.object({ id: text, kind: z.enum(["recommendation", "guide", "answer"]), title: text, canonicalUrl: publicUrl, sourceRevision: text })), nextOffset: z.number().nullable() }),
	matie_published_work: z.object({ retrievedAt: text, work: z.object({ id: text, kind: z.enum(["recommendation", "guide", "answer"]), title: text, canonicalUrl: publicUrl, sourceRevision: text,
		mateId: text, venueId: text.optional(), venueIds: z.array(text).optional(), recommendation: z.unknown().optional(), description: z.unknown().optional(), content: z.unknown().optional(), places: z.unknown().optional(), question: z.unknown().optional() }) }),
};


export const contentTools = Object.entries(contentInputs).map(([name, schema]) => ({
	name, description: descriptions[name as ContentTool], inputSchema: z.toJSONSchema(schema, { io: "input" }), outputSchema: z.toJSONSchema(contentOutputs[name as ContentTool]),
	annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}));
