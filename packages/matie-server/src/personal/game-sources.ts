import { createHash } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { plainText } from "@matestable/matie-contracts/dining/venue";
import type { TravelPlan, TravelVenue, TravelOptions } from "@matestable/matie-contracts/travel/types";
import { MatestableContentClient, type PublicVenue } from "../content/client.ts";
import { distanceKm, packingFilters, planJourney, travelRanges } from "../travel/journey.ts";
import { geographySources, validCoordinates, type GeographyCache } from "../travel/geography.ts";
import { diningTrail } from "../travel/takeaway-game.ts";
import { personalDishBook, personalTakeawayAvailable } from "./takeaway.ts";
import { planTakeawayRoute } from "../travel/takeaway.ts";
import type { PersonalDatabase } from "./database.ts";
import type { GamePlanner } from "./game.ts";
import { PersonalSettingsStore } from "./settings.ts";
import { PersonalTasteStore, personalPublicTaste } from "./taste-store.ts";

function specialties(venue: PublicVenue): string[] {
 const value = venue.sections.popular_items;
 const items = Array.isArray(value) ? value : value && typeof value === "object" && "items" in value && Array.isArray(value.items) ? value.items : [];
 return items.map(item => typeof item === "string" ? item : typeof item?.name === "string" ? item.name : "").map(item => item.trim().slice(0, 100)).filter(Boolean).slice(0, 8);
}

export function personalGameSources(db: PersonalDatabase, ownerId: string, options: { content?: MatestableContentClient; fetch?: typeof fetch; signal?: AbortSignal; now?: () => Date; photosAvailable?: () => Promise<boolean>; cachePlaces?: boolean; checkBudget?: boolean } = {}) {
 const content = options.content ?? new MatestableContentClient(), now = options.now ?? (() => new Date());
 const cache: GeographyCache = async (key, ttl, read, at) => {
  const id = createHash("sha256").update(key).digest("hex");
  const [saved] = await db.all<{ value_json: string; expires_at: number }>({ sql: "SELECT * FROM matie_game_source_cache WHERE id=?", values: [id] });
  if (saved && saved.expires_at > at.getTime()) return JSON.parse(saved.value_json);
  const value = await read(), duration = typeof ttl === "function" ? ttl(value) : ttl;
  await db.batch([
   { sql: "DELETE FROM matie_game_source_cache WHERE expires_at<?", values: [at.getTime()] },
   { sql: "INSERT INTO matie_game_source_cache(id,value_json,expires_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET value_json=excluded.value_json,expires_at=excluded.expires_at",
    values: [id, JSON.stringify(value), at.getTime() + duration] },
  ]);
  return value;
 };
 const geography = geographySources({ cache, now, fetch: options.fetch, signal: options.signal });
 async function takeaway(ids: string[]) {
  const [{ stops }, [world]] = await Promise.all([
   content.call("matie_takeaway_stops", { ids }, options.signal),
   db.all<{ city: string | null; home: string | null }>({
    sql: `SELECT json_extract(config_json,'$.city') AS city,
     (SELECT json_extract(plan_json,'$.home.coordinates') FROM matie_game_trips
      WHERE json_extract(plan_json,'$.home.city')=json_extract(config_json,'$.city')
      ORDER BY departed_at DESC LIMIT 1) AS home FROM matie_game_account WHERE id='personal'`,
   }),
  ]);
  const city = world?.city;
  let coordinates: unknown = world?.home && JSON.parse(world.home);
  if (city && !validCoordinates(coordinates)) {
   const directory = await content.call("matie_cities", {}, options.signal).catch(() => null);
   const match = directory?.cities.find(item => item.id === city);
   coordinates = [match?.longitude, match?.latitude];
  }
  return planTakeawayRoute(stops, validCoordinates(coordinates) ? coordinates : null,
   geographySources({ cache, now, fetch: options.fetch, signal: options.signal, routeTimeoutMs: 6_000 }));
 }
 async function trail(includeBook = true) {
  if (!await personalTakeawayAvailable(db)) return;
  const [book, [row]] = await Promise.all([
   includeBook ? personalDishBook(db) : [], db.all<{ snack: string | null; last: string | null }>({ sql: `SELECT json_extract(state_json,'$.snack') AS snack,
    (SELECT max(departed_at) FROM matie_game_trips) AS last FROM matie_takeaway_state WHERE pet_id='personal'` }),
  ]);
  return diningTrail(book, row?.snack ? JSON.parse(row.snack) : undefined, row?.last ? Date.parse(row.last) : 0);
 }
 async function lookup(cityId: string | null, theme: string, shopId?: string) {
  const local = theme === "ordinary" || theme === "city-trail";
  const directory = await content.call("matie_cities", {}, options.signal);
  const city = directory.cities.find(city => city.id === cityId), home = [city?.longitude, city?.latitude];
  if (!city || !validCoordinates(home)) throw new ApiError(409, "TRAVEL_CITY_UNAVAILABLE", "This city has no published map position yet. Choose another city or try again later.");
  const otherCities = directory.cities.filter(item => item.id !== city.id && validCoordinates([item.longitude, item.latitude]))
   .filter(item => distanceKm(home, [item.longitude!, item.latitude!]) <= 1600)
   .sort((a, b) => distanceKm(home, [a.longitude!, a.latitude!]) - distanceKm(home, [b.longitude!, b.latitude!]));
  const cities = local ? [city] : otherCities.slice(0, 2), venues: TravelVenue[] = [];
  for (const candidateCity of cities) {
   // A specific dish-book stop may be outside the first page of restaurant suggestions.
   const found = shopId ? { venues: [{ id: shopId }] } : await content.call("matie_find_venues", { city: candidateCity.id, limit: 6, offset: 0, query: theme === "coffee-trail" ? "coffee" : "" }, options.signal);
   async function readVenue(item: { id: string }): Promise<TravelVenue | null> {
    try {
     const { venue, retrievedAt } = await content.call("matie_venue", { id: item.id }, options.signal), coordinates = [venue.longitude, venue.latitude];
     if (venue.city !== candidateCity.id || !venue.canonicalUrl || !validCoordinates(coordinates)) return null;
     const published = await content.call("matie_find_published_work", { kind: "recommendation", city: candidateCity.id, venueId: venue.id, limit: 2, offset: 0, query: "" }, options.signal);
     const recommendations: TravelVenue["recommendations"] = [], references: NonNullable<TravelVenue["source"]>["recommendations"] = [];
     for (const source of published.works) {
      const { work } = await content.call("matie_published_work", { kind: "recommendation", id: source.id }, options.signal);
      if (work.venueId !== venue.id || !work.canonicalUrl) continue;
      const text = plainText(work.recommendation).slice(0, 500); if (!text) continue;
      recommendations.push({ author: "Published Mate recommendation", text, href: work.canonicalUrl }); references.push({ id: work.id, revision: work.sourceRevision });
     }
     const cover = venue.image || venue.sceneImage;
     return { id: venue.id, name: venue.name, href: venue.canonicalUrl, city: venue.city, cityName: candidateCity.name, coordinates, address: venue.address,
      description: venue.description.slice(0, 1600), cuisine: venue.cuisine, rating: null, image: cover ? { src: cover, alt: venue.name } : null,
      ...(venue.sceneImage && venue.sceneImage !== cover ? { sceneImage: { src: venue.sceneImage, alt: venue.name } } : {}),
      recommendations, specialties: specialties(venue), source: { revision: venue.sourceRevision, retrievedAt, recommendations: references } };
    } catch (error) {
     if (!(error instanceof ApiError) || error.code !== "CONTENT_NOT_FOUND") throw error;
     return null;
    }
   }
   // Keep the draw order independent of response times and bound concurrent content requests.
   for (let i = 0; i < found.venues.length; i += 3) {
    const batch = await Promise.all(found.venues.slice(i, i + 3).map(readVenue));
    for (const venue of batch) if (venue) venues.push(venue);
   }
  }
  return { home: { city: city.id, cityName: city.name, coordinates: home }, venues };
 }
 const catalogue = (city: string | null, theme: string, shopId?: string) => options.cachePlaces
  ? cache("packing:" + city + ":" + theme + (shopId ? ":" + shopId : ""), 120_000, () => lookup(city, theme, shopId), now())
  : lookup(city, theme, shopId);
 async function ranges({ city, visited }: { city: string | null; visited: Set<string> }, input: unknown): Promise<TravelOptions> {
  const filters = packingFilters(input), { theme } = filters;
  const [{ home, venues }, takeaway, photos] = await Promise.all([
   catalogue(city, theme, filters.followUp?.mode === "takeaway" ? filters.followUp.venueId : undefined),
   trail(filters.followUp?.mode === "takeaway"), options.photosAvailable?.(),
  ]);
  return { snack: takeaway?.snack, ranges: { [theme]: travelRanges(home, venues, visited, theme, { ...filters, takeaway }) }, photosAvailable: photos ?? false };
 }
 const prepare: GamePlanner = async input => {
  const { bag } = input;
  const [{ home, venues }, takeaway, settings, taste, photosAvailable] = await Promise.all([
   catalogue(input.config.city, bag.kind === "ordinary" ? "ordinary" : bag.theme, bag.followUp?.mode === "takeaway" ? bag.followUp.venueId : undefined),
   trail(), new PersonalSettingsStore(db, ownerId).read(), new PersonalTasteStore(db, ownerId).read(), options.photosAvailable?.(),
  ]);
  return planJourney({ ...input, takeaway, rules: input.config.rules, home, venues, checkBudget: options.checkBudget, photosAvailable,
   name: settings.character.name, character: settings.character.avatar, personality: settings.character.personality,
   preferences: taste.writable ? Object.values(personalPublicTaste(taste)) : [], growth: { courage: input.courage, resourcefulness: input.resourcefulness } }, geography);
 };
 async function validate(plan: TravelPlan) {
  for (const stop of plan.stops) {
   const { venue } = await content.call("matie_venue", { id: stop.venue.id }, options.signal);
   if (venue.sourceRevision !== stop.venue.source?.revision || venue.city !== stop.venue.city || venue.longitude !== stop.venue.coordinates[0] || venue.latitude !== stop.venue.coordinates[1])
    throw new ApiError(409, "TRAVEL_SOURCE_CHANGED", "A restaurant changed while preparing the route. Try again; nothing has been spent.");
   for (const reference of stop.venue.source?.recommendations ?? []) {
    const { work } = await content.call("matie_published_work", { kind: "recommendation", id: reference.id }, options.signal);
    if (work.venueId !== venue.id || work.sourceRevision !== reference.revision) throw new ApiError(409, "TRAVEL_SOURCE_CHANGED", "A recommendation changed while preparing. Try again; nothing has been spent.");
   }
  }
 }
 return { prepare, validate, ranges, takeaway };
}
