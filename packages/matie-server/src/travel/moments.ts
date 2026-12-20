import type { Transport, TravelBag, TravelVenue, TravelWeather } from "@matestable/matie-contracts/travel/types";

export interface Moment {
 bag: TravelBag;
 venue: TravelVenue;
 weather: TravelWeather | null;
 transport: Transport;
 visit: number;
 matchedWish?: string;
 personality: string;
 variation: number;
}

export function arrivalMoment({ bag, venue, weather, transport, visit, matchedWish, personality, variation }: Moment) {
 const dish = venue.specialties.length ? venue.specialties[Math.floor(variation * venue.specialties.length)] : undefined;
 const subject = dish ?? (venue.cuisine && venue.cuisine.length < 48 ? venue.cuisine : undefined);
 const greeting = visit > 1 ? (visit === 2 ? "I remember the way here!" : "Visit number " + visit + ". The way here feels familiar now.")
  : matchedWish ? "You mentioned " + matchedWish + ". I found a match here."
  : bag.luckyItem === "pocket-compass" ? "A new dot on my map!"
  : "";
 let thought: string;
 if (bag.food === 1) {
  const stop = transport === "walking" ? "on my walk" : transport === "cycling" ? "when I parked my bike" : "when I got here";
  thought = subject ? subject + " caught my eye " + stop + "." : "Just enough time to sketch the way back to " + venue.name + ".";
 } else if (bag.food === 3) {
  thought = subject ? "I lingered over the idea of " + subject + ". Shall we look for another version next time?" :
   "I stayed a little longer. What else could we find around " + venue.name + "?";
 } else if (weather && weather.precipitation >= 2 && !subject) {
  thought = "I picked a sheltered spot to listen to the rain.";
 } else if (subject) {
  const voice = { curious: "What makes " + subject + " different here? That’s what I came to find out.",
   direct: subject + " went straight to the top of my list.",
   playful: "I tried to sketch " + subject + ". It’s harder than it looks!",
   warm: "I thought of you when I spotted " + subject + "." };
  thought = voice[personality as keyof typeof voice] ?? "The detail I’ll remember is " + subject + ".";
 } else thought = "I made a little sketch of " + venue.name + " so I could show you.";
 if (bag.luckyItem === "pocket-camera" && venue.image && bag.food !== 3) {
  thought = bag.food === 1 ? "I stopped for a quick look through the lens." :
   "I’m looking for the best angle on " + (subject ?? venue.name) + ".";
 }
 if (bag.luckyItem === "postmark-stamp" && bag.food !== 3) {
  thought = dish && bag.food === 2 ? "How would you describe " + dish + " in one line on a postcard?" :
   "I’m thinking of a line to send you from " + venue.name + ".";
 }
 return [greeting, thought].filter(Boolean).join(" ");
}
