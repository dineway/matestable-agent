import { luckyItem, travelWishIntent, TRAVEL_RULES } from "@matestable/matie-contracts/travel/catalog";
import type { TravelBag, TravelRange, TravelState } from "@matestable/matie-contracts/travel/types";

export function packingState(state: TravelState) {
 return {
  name: state.name, city: state.city, suggestedWish: state.suggestedWish, coins: state.coins,
  rules: state.rules ?? TRAVEL_RULES, ownedItems: state.ownedItems, unavailableReason: state.unavailableReason,
  activeTrip: !!state.activeTrip, canExpedition: Boolean(state.expeditionUnlocked && state.ownedItems?.includes("warm-thermos")),
 };
}

const effects: Record<string, string> = {
 "four-leaf-charm": "Maybe I’ll stumble into a little adventure.",
 "pocket-compass": "I’ll look for somewhere new.",
 "pocket-camera": "I’ll keep an eye out for a good picture.",
 "warm-thermos": "A warm sip makes the road feel shorter.",
 "collectors-satchel": "I’ll hunt for a rare keepsake.",
 "friendship-bell": "I might run into a travelling friend.",
 "local-flavour-pin": "I’ll look for a local speciality.",
 "postmark-stamp": "I’ll look for a postcard to send you.",
 "leaf-umbrella": "I can shelter from a rough patch of weather.",
 "courage-badge": "I might be the one to say hello first.",
};

export function packingHint(id: string, range?: TravelRange, followUp?: TravelBag["followUp"]) {
 if (id === "pocket-compass" && followUp?.mode === "again") return "You know the way back. Try another lucky item.";
 const item = luckyItem(id);
 if (id === "pocket-compass" && range?.places && range.newPlaces === range.places)
  return "Every stop is new. Another lucky item can help more.";
 if (id === "pocket-compass" && range?.newPlaces === 0) return "There are no new stops in this range.";
 return effects[id] ?? item?.effect ?? "";
}

export function chooseWish(previous: string, choice: string) {
 const parts = previous.split(",").map(x => x.trim()).filter(Boolean);
 const on = parts.includes(choice);
 const options = parts.filter(x => x !== choice && !([choice, x].includes("Coffee") && [choice, x].includes("No coffee")));
 if (!on) options.push(choice);
 const next = options.join(", ");
 return next.length > 300 ? previous : next;
}

export function wishSummary(wish: string) {
 const { prefer, avoid } = travelWishIntent(wish);
 return [prefer.length ? "Looking for " + prefer.join(", ") : "", avoid.length ? "Skipping " + avoid.join(", ") : ""].filter(Boolean).join(" · ");
}

export function budgetOptions(bag: TravelBag, ranges?: TravelRange[]) {
 const selected = ranges?.find(r => r.budget === bag.budget);
 const minimum = bag.kind === "expedition" && bag.theme === "city-trail" ? 2 : 1;
 const useful = ranges?.filter((r, index) => r.places >= minimum && r.places !== ranges[index-1]?.places);
 const cheaper = selected && useful?.find(r => r.budget < bag.budget && r.places === selected.places);
 const blocked = Boolean(selected && (selected.places < minimum || cheaper));
 let hint = "";
 if (selected) {
  const next = useful?.find(r => r.budget > bag.budget);
  if (cheaper) hint = "Same choices for " + cheaper.budget + " coins. Choose the smaller bag.";
  else if (selected.places < minimum) hint = next ? "Try " + next.budget + " coins for the nearest choices." :
   bag.followUp ? "No matching stops. Clear the plan or change your wish." :
   travelWishIntent(bag.wish).avoid.length ? "No stops fit. Edit your wish to try again." :
   bag.kind === "expedition" && bag.theme !== "city-trail" ? "No cross-city stops. Try Around town." : "Too few places here for this trip.";
  else hint = selected.places + (selected.places === 1 ? " place" : " places") + " in range" +
   (next ? " · " + (next.places - selected.places) + " more at " + next.budget + " coins" : " · Full range");
 }
 return { selected, blocked, cheaper, useful, hint };
}
