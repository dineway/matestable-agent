import type { Coordinates, TravelTrip } from "@matestable/matie-contracts/travel/types";

export type TravelMapFrame = { point: Coordinates; state: "idle" | "waiting" | "working" | "running-right" | "running-left" };
const lengths = new WeakMap<Coordinates[], number[]>();

// Sample by distance along the saved line. Provider points are unevenly spaced.
export function pointAlong(points: Coordinates[], progress: number): TravelMapFrame {
 let distances = lengths.get(points);
 if (!distances) {
  distances = [0];
  for (let i = 1; i < points.length; i++) {
   const [x, y] = points[i], [fromX, fromY] = points[i - 1];
   distances.push(distances[i - 1] + Math.hypot((x - fromX) * Math.cos((y + fromY) * Math.PI / 360), y - fromY));
  }
  lengths.set(points, distances);
 }
 const total = distances.at(-1)!;
 if (!total) return { point: points[0], state: "idle" };
 const travelled = total * progress;
 let low = 0, high = points.length - 1;
 while (high - low > 1) {
  const middle = (low + high) >> 1;
  if (distances[middle] <= travelled) low = middle; else high = middle;
 }
 const [x, y] = points[low], [endX, endY] = points[high];
 const fraction = (travelled - distances[low]) / (distances[high] - distances[low]);
 return {
  point: [x + (endX - x) * fraction, y + (endY - y) * fraction],
  state: endX < x ? "running-left" : "running-right",
 };
}

export function travelMapFrame(trip: TravelTrip, time: number): TravelMapFrame {
 const { plan } = trip;
 let from = Date.parse(plan.departedAt);
 const end = Date.parse(plan.returnsAt);
 if (trip.completedAt || time >= end || time < from) return { point: plan.home.coordinates, state: "idle" };
 for (const stop of plan.stops) {
  const arrival = Date.parse(stop.arrivalAt);
  if (time < arrival) return pointAlong(stop.route.coordinates, (time - from) / (arrival - from));
  from = Date.parse(stop.leaveAt);
  if (time < from) return { point: stop.venue.coordinates, state: "idle" };
 }
 return pointAlong(plan.returnRoute.coordinates, (time - from) / (end - from));
}
