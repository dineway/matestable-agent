import { z } from "zod";
import { keepsakeMotif, type TravelMotif } from "./keepsakes.ts";

export const minDeliverySeconds = 180;
export const maxDeliverySeconds = 300;
export const cheerCooldown = 60;
const callWindow = 24;
export const orderLimit = 24;
export const receiptLimit = 12;
export const dailyBucksCap = 8_000;
export const bucksPerCoin = 1_000;
export const maxOrderBucks = 2_000;
export const moods = ["cozy", "fresh", "bold"] as const;
export const starSteps = [3, 7, 15] as const;
export const tableLevels = [
 { days: 1, name: "Picnic", multiplier: 1 },
 { days: 3, name: "Patisserie", multiplier: 1.2 },
 { days: 7, name: "Noodle bar", multiplier: 1.5 },
 { days: 14, name: "Night market", multiplier: 1.8 },
 { days: 30, name: "Starlight", multiplier: 2 },
] as const;
export const tableLevel = (days: number) => tableLevels.slice().reverse().find(row => days >= row.days) ?? tableLevels[0];
export const dishStars = (count: number) => starSteps.filter(step => count >= step).length;
const uuid = z.uuid();
const natural = z.number().int().nonnegative();
const plain = z.string().min(1);
const choice = z.object({
 shopId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), dish: z.string().trim().min(1).max(100),
 quantity: z.number().int().min(1).max(9),
}).strict();
const serving = choice.extend({ shop: plain, href: plain, photo: plain.optional() });
const reply = z.enum(["answer", "decline"]);
const note = z.enum(moods);
export const takeawayCommands = {
 order: z.object({ requestKey: uuid, version: natural, items: z.array(choice).min(1).max(orderLimit), note: note.optional() }).strict(),
 cheer: z.object({ orderId: uuid, version: natural }).strict(),
 call: z.object({ orderId: uuid, reply }).strict(),
 exchange: z.object({ requestKey: uuid, version: natural, coins: z.number().int().min(1).max(1_000_000) }).strict(),
 unpack: z.object({ orderId: uuid }).strict(),
};
export const takeawayAction = z.discriminatedUnion("action", [
 takeawayCommands.order.extend({ action: z.literal("order") }),
 takeawayCommands.cheer.extend({ action: z.literal("cheer") }),
 takeawayCommands.call.extend({ action: z.literal("call") }),
 takeawayCommands.exchange.extend({ action: z.literal("exchange") }),
 takeawayCommands.unpack.extend({ action: z.literal("unpack") }),
]);
export type TakeawayAction = z.infer<typeof takeawayAction>;
export type Serving = z.infer<typeof serving>;
const delivery = z.object({
 id: uuid, requestKey: uuid, placed: natural,
 duration: natural.min(minDeliverySeconds).max(maxDeliverySeconds), items: z.array(serving), note: note.optional(),
 cheers: z.array(natural), call: reply.optional(),
});
export type Delivery = z.infer<typeof delivery>;
const discovery = z.object({
 shopId: plain, shop: plain, dish: plain, count: natural, likes: natural, best: natural, last: natural,
});
export type Discovery = z.infer<typeof discovery>;
const gift = z.object({ id: plain, title: plain, text: plain, rare: z.boolean() });
const receipt = delivery.extend({
 opened: natural, scores: z.array(natural), counts: z.array(natural), award: natural,
 number: natural, event: z.enum(["meal", "snack", "sticker", "rare", "portrait"]), gift: gift.optional(),
});
export type FoodReceipt = z.infer<typeof receipt>;
export const takeawayView = z.object({
 version: natural, serverTime: natural, active: delivery.optional(), receipts: z.array(receipt),
 coins: natural, day: z.string(), today: natural, streak: natural, days: natural, bucks: natural,
 exchanges: z.array(z.object({ requestKey: uuid, coins: natural, at: natural })),
 earned: natural, book: z.array(discovery), snack: plain.optional(),
 visits: z.array(z.object({ id: plain, name: plain, city: plain })),
 flavours: z.object({ likes: z.array(plain), dislikes: z.array(plain) }),
 tracking: z.object({
  remaining: natural, stage: natural, cooldown: natural, arrivesAt: natural, callAt: natural, ringUntil: natural,
  call: z.enum(["upcoming", "ringing", "answer", "decline", "missed"]),
 }).optional(),
});
export type TakeawayView = z.infer<typeof takeawayView>;
export type Flavours = TakeawayView["flavours"];

type Clock = Pick<Delivery, "placed" | "duration" | "cheers" | "call">;

export function progress(order: Clock, now: number) {
 const { placed, duration, cheers } = order;
 let arrivesAt = placed + duration * 1000;
 let callAt = placed + duration * 500;
 let speed = 1;
 // Rescale only the remaining journey. A ringing call keeps its original time window.
 for (const at of cheers) {
  arrivesAt = at + Math.ceil((arrivesAt - at) / 2);
  if (at < callAt) callAt = at + Math.ceil((callAt - at) / 2);
  speed *= 2;
 }
 const last = cheers.at(-1);
 const cooldown = last === undefined ? 0 : Math.max(0, Math.ceil((last + cheerCooldown * 1000 - now) / 1000));
 const remaining = Math.max(0, Math.ceil((arrivesAt - Math.max(placed, now)) / 1000));
 const fraction = Math.max(0, Math.min(1, 1 - (arrivesAt - now) * speed / (duration * 1000)));
 const stage = !remaining ? 4 : fraction >= .88 ? 3 : fraction >= .18 ? 2 : fraction >= .04 ? 1 : 0;
 const ringUntil = Math.min(arrivesAt, callAt + callWindow * 1000);
 const call = order.call ?? (now < callAt ? "upcoming" : now < ringUntil ? "ringing" : "missed");
 return { remaining, stage, call, arrivesAt, callAt, ringUntil, cooldown, fraction, route: Math.min(1, Math.max(0, (fraction - .18) / .82)) } as const;
}

export function dishFamily(dish: string): TravelMotif {
 if (/burger|duck|beef|steak|brisket|kebab|pork|wagyu/i.test(dish)) return "grill";
 if (/dumpling|gyoza|bao\b|sandwich|samosa/i.test(dish)) return "bakery";
 if (/juice|soda|smoothie|lemonade|shake|cocktail/i.test(dish)) return "tea";
 if (/chocolate|gelato|pudding|mochi/i.test(dish)) return "sweet";
 if (/tofu|bowl|salad/i.test(dish)) return "rice";
 return keepsakeMotif(dish);
}

// These values belong to the pretend card. The catalogue does not quote prices.
export function playPrice(dish: string) {
 const family = dishFamily(dish);
 if (["coffee", "tea"].includes(family)) return 650;
 if (["sweet","bakery"].includes(family)) return 950;
 if (["grill","fish"].includes(family)) return 1950;
 return 1450;
}
export const cardValue = (items: Pick<Serving,"dish"|"quantity">[]) => items.reduce((total,item) => total + playPrice(item.dish) * item.quantity, 0);
// The fictional menu uses cents so every reward and exchange stays in whole units.
export function mealBucks(order: Pick<Delivery, "items" | "note">, number: number, streak: number, days: number, previous = 0) {
 if (number > 3) return Math.max(1, Math.floor(previous / 2));
 const base = Math.min(cardValue(order.items) * .1, 500);
 const bonus = order.note ? 50 : 0;
 const value = base * (1 + Math.min(1, streak * .05)) * tableLevel(days).multiplier + bonus;
 return Math.min(maxOrderBucks, Math.round(value));
}
export const dishKey = (item: Pick<Serving,"shopId"|"dish">) => item.shopId + ":" + item.dish.normalize("NFKC").toLowerCase();
export function affinity(dish: string, taste: Flavours, previous?: Discovery) {
 const family = dishFamily(dish);
 if (taste.dislikes.includes(family)) return .1;
 if (taste.likes.includes(family)) return 1;
 if (previous?.likes) return Math.min(1, .8 + previous.likes * .06);
 return .55;
}

export function pickDish(items: Serving[], book: Discovery[], taste: Flavours, hour: number, random = Math.random) {
 const lookup = new Map(book.map(item => [dishKey(item), item]));
 const scene = hour < 11 ? ["coffee","tea","bakery"] : hour >= 15 && hour < 18 ? ["tea","sweet","coffee"] :
  hour >= 21 ? ["noodles","tea","bakery"] : ["grill","rice","pizza","fish","curry","noodles"];
 const weighted = items.map(item => {
  const known = lookup.get(dishKey(item));
  const weight = .4 * affinity(item.dish, taste, known) + .3 / (1 + (known?.count ?? 0)) +
   .2 * Number(scene.includes(dishFamily(item.dish))) + .1 * random();
  return { item, weight };
 });
 let target = random() * weighted.reduce((sum,row) => sum + row.weight, 0);
 return (weighted.find(row => (target -= row.weight) < 0) ?? weighted.at(-1))?.item;
}
