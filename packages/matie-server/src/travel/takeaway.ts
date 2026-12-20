import { contentInputs, type TakeawayPickup, type TakeawayRoute } from "@matestable/matie-contracts/content";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { Coordinates } from "@matestable/matie-contracts/travel/types";
import { validCoordinates } from "./geography.ts";
import { distanceKm, type JourneySources } from "./journey.ts";

export function takeawayShopIds(url: URL) {
 const parsed = contentInputs.matie_takeaway_stops.safeParse({ ids: url.searchParams.get("shops")?.split(",") });
 if (!parsed.success) throw new ApiError(400, "TAKEAWAY_SHOPS_INVALID", "Choose up to 24 restaurants from the menu.");
 return [...new Set(parsed.data.ids)];
}

const pickupRadiusKm = 10;

// Follow the great-circle bearing halfway to a distant shop. Overseas pickups stay local.
function deliveryPickup(home: Coordinates, venue: TakeawayPickup): TakeawayRoute["stops"][number] {
 const shop = venue.coordinates;
 const distance = distanceKm(home, shop);
 if (distance <= pickupRadiusKm) return { ...venue, handoff: false };
 const rad = Math.PI / 180, lat = home[1] * rad, otherLat = shop[1] * rad, delta = (shop[0] - home[0]) * rad;
 const bearing = Math.atan2(Math.sin(delta) * Math.cos(otherLat),
  Math.cos(lat) * Math.sin(otherLat) - Math.sin(lat) * Math.cos(otherLat) * Math.cos(delta));
 const arc = Math.min(pickupRadiusKm, distance / 2) / 6371;
 const nextLat = Math.asin(Math.sin(lat) * Math.cos(arc) + Math.cos(lat) * Math.sin(arc) * Math.cos(bearing));
 const nextLon = Math.atan2(Math.sin(bearing) * Math.sin(arc) * Math.cos(lat), Math.cos(arc) - Math.sin(lat) * Math.sin(nextLat));
 return { ...venue, handoff: true, coordinates: [(home[0] + nextLon / rad + 540) % 360 - 180, nextLat / rad] };
}

export async function planTakeawayRoute(shops: TakeawayPickup[], home: Coordinates | null,
 sources: Pick<JourneySources, "route">): Promise<TakeawayRoute> {
 if (!shops.length) throw new ApiError(404, "TAKEAWAY_POSITION_MISSING", "There is no published position for this pickup.");
 // A new Matie can play before choosing a home. Its virtual table is near the first shop.
 const [lon, lat] = shops[0].coordinates;
 const toHome = validCoordinates(home);
 const destination: Coordinates = toHome ? home : [lon + (lon > 0 ? -.011 : .011), lat + (lat > 0 ? -.008 : .008)];
 const stops = shops.map(shop => deliveryPickup(destination, shop));
 const via = stops.slice(1).filter((stop, i) => distanceKm(stop.coordinates, stops[i].coordinates) > .01).map(stop => stop.coordinates);
 try {
  const route = await sources.route(stops[0].coordinates, destination, "walking", via);
  // A geometric midpoint can lie in a lake or park. Mark the handoff on the routed street.
  const reachable = (point: Coordinates) => distanceKm(point, destination) <= pickupRadiusKm;
  const start = stops[0].handoff ? route.coordinates.findIndex(reachable) : 0;
  if (start < 0 || start === route.coordinates.length - 1) return { stops, destination, toHome, road: null };
  const line = start ? route.coordinates.slice(start) : route.coordinates;
  const pickups = stops.slice(1).some(stop => stop.handoff) ? line.slice(0, -1).filter(reachable) : [];
  for (const [index, stop] of stops.entries()) {
   if (!stop.handoff) continue;
   if (index === 0) stop.coordinates = line[0];
   else if (pickups.length) stop.coordinates = pickups.reduce((nearest, point) =>
    distanceKm(point, stop.coordinates) < distanceKm(nearest, stop.coordinates) ? point : nearest);
  }
  return { stops, destination: line[line.length - 1], toHome, road: { coordinates: line, source: route.source } };
 } catch (error) {
  if (!(error instanceof ApiError) || error.code !== "TRAVEL_ROUTING_UNAVAILABLE") throw error;
  return { stops, destination, toHome, road: null };
 }
}
