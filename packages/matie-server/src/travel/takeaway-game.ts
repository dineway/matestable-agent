import { randomInt, randomUUID } from "node:crypto";
import type { MatieAvatar } from "@matestable/matie-contracts/avatar";
import { ApiError } from "@matestable/matie-contracts/errors";
import { keepsakeTitle, travelWishIntent } from "@matestable/matie-contracts/travel/catalog";
import {
 affinity, dailyBucksCap, mealBucks, bucksPerCoin, dishFamily, dishKey, progress, receiptLimit, takeawayAction,
 minDeliverySeconds, maxDeliverySeconds,
 type Delivery, type Discovery, type Flavours, type FoodReceipt, type Serving, type TakeawayAction, type TakeawayView,
} from "@matestable/matie-contracts/travel/takeaway";
import { draw } from "./journey.ts";

export function diningTrail(book: Discovery[], snack: TakeawaySave["snack"], lastDeparture: number) {
 const shops = new Map<string, { dish: string; likes: number }>();
 for (const row of book) {
  const current = shops.get(row.shopId);
  if (!current || row.likes > current.likes) shops.set(row.shopId, { dish: row.dish, likes: row.likes });
 }
 return { shops, snack: snack && snack.at > lastDeparture ? snack.dish : undefined };
}

export interface TakeawaySave {
 active?: Delivery;
 receipts: FoodReceipt[];
 day: string;
 today: number;
 days: number;
 streak: number;
 bucks: number;
 exchanges: TakeawayView["exchanges"];
 earned: number;
 misses: number;
 rareMisses: number;
 snack?: { dish: string; at: number };
}
export function emptyTakeaway(): TakeawaySave {
 return { receipts: [], day: "", today: 0, days: 0, streak: 0, bucks: 0, exchanges: [], earned: 0, misses: 0, rareMisses: 0 };
}
export interface TakeawaySnapshot {
 state: TakeawaySave;
 version: number;
 coins: number;
 book: Discovery[];
 flavours: Flavours;
 visits: TakeawayView["visits"];
 lastDeparture: number;
}
export type MenuRequest = Pick<Serving, "shopId" | "dish">;
export interface TakeawayStore {
 read(): Promise<TakeawaySnapshot>;
 lookup(choices: MenuRequest[]): Promise<Omit<Serving, "quantity">[]>;
 commit(snapshot: TakeawaySnapshot, changes: Discovery[], credit: number, receipt?: FoodReceipt): Promise<boolean>;
}

// Share a small vocabulary with the browser, never the source notes or a Taste profile.
export function foodFlavours(preferences: string[], personality: string, name: string): Flavours {
 const likes = new Set<string>(), dislikes = new Set<string>();
 const families: Record<string, string> = { barbecue: "grill", seafood: "fish", spicy: "curry", soup: "noodles", dessert: "sweet" };
 for (const text of preferences) {
  const { prefer, avoid } = travelWishIntent(text);
  for (const [terms, target] of [[prefer, likes], [avoid, dislikes]] as const) {
   for (const term of terms) {
    const kind = Object.hasOwn(families, term) ? families[term] : dishFamily(term);
    if (kind !== "shop") target.add(kind);
   }
  }
 }
 if (!likes.size) {
  const favourites = ["rice","grill","pizza","fish","bakery","sweet","tea","coffee","noodles","curry"];
  const offset = Math.floor(draw(name, personality) * favourites.length);
  for (const index of [offset, (offset + 3) % favourites.length]) likes.add(favourites[index]);
 }
 return { likes: [...likes].filter(item => !dislikes.has(item)), dislikes: [...dislikes] };
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function view(snapshot: TakeawaySnapshot, now: number): TakeawayView {
 const { state, version, coins, book, visits, flavours, lastDeparture } = snapshot;
 const day = utcDay(now), current = state.day === day;
 const tracking = state.active && progress(state.active, now);
 return {
  serverTime: now, version, coins, book, visits, flavours, day, active: state.active, receipts: state.receipts,
  today: current ? state.today : 0, earned: current ? state.earned : 0, days: state.days, bucks: state.bucks, exchanges: state.exchanges,
  streak: current || state.day === utcDay(now - 86_400_000) ? state.streak : 0,
  snack: state.snack && state.snack.at > lastDeparture ? state.snack.dish : undefined,
  tracking: tracking && {
   remaining: tracking.remaining, stage: tracking.stage, call: tracking.call, cooldown: tracking.cooldown,
   arrivesAt: tracking.arrivesAt, callAt: tracking.callAt, ringUntil: tracking.ringUntil,
  },
 };
}

export function mealReward(save: TakeawaySave, order: Delivery, now: number) {
 const day = utcDay(now);
 if (save.day !== day) {
  save.streak = save.day === utcDay(now - 86_400_000) ? save.streak + 1 : 1;
  save.days++;
  save.day = day;
  save.earned = 0;
  save.today = 0;
 }
 save.today++;
 // Anchor the tail to the third award, even if the next order is larger.
 const raw = mealBucks(order, save.today, save.streak, save.days, save.receipts[0]?.award);
 const award = Math.min(raw, dailyBucksCap - save.earned);
 save.bucks += award;
 save.earned += award;
 return { award, number: save.today };
}

export function surprise(save: TakeawaySave, roll: number): FoodReceipt["event"] {
 if (roll < .02) return "portrait";
 if (roll < .07 || save.rareMisses >= 11) return "rare";
 if (roll < .17) return "sticker";
 if (roll < .35) return "snack";
 if (save.misses >= 4 || !save.receipts.length) return "sticker";
 return "meal";
}

function reveal(snapshot: TakeawaySnapshot, order: Delivery, now: number) {
 const { state, book, flavours } = snapshot;
 const previous = new Map(book.map(row => [dishKey(row), row]));
 const families = new Set(order.items.map(item => dishFamily(item.dish)));
 const scores: number[] = [];
 const changes = order.items.map(item => {
  const known = previous.get(dishKey(item));
  const taste = affinity(item.dish, flavours, known);
  const novelty = known ? 1 / (1 + known.count) : 1;
  const combination = families.size > 1 ? 1 : .5;
  const score = Math.round(40 + 30 * taste + 15 * novelty + 10 * combination + 5 * draw(order.id, dishKey(item)));
  scores.push(score);
  const entry = { shopId: item.shopId, shop: item.shop, dish: item.dish, last: now, count: (known?.count ?? 0) + 1,
   likes: (known?.likes ?? 0) + Number(score >= 85), best: Math.max(known?.best ?? 0, score) };
  previous.set(dishKey(item), entry);
  return entry;
 });
 const best = order.items[scores.indexOf(Math.max(...scores))];
 const event = surprise(state, draw(order.id, "surprise"));
 const rare = event === "rare" || event === "portrait" || Math.max(...scores) >= 95;
 const found = event !== "meal" || rare;
 state.misses = found ? 0 : state.misses + 1;
 state.rareMisses = rare ? 0 : state.rareMisses + 1;
 const title = event === "portrait" ? "Supper snapshot" : event === "snack" ? "Picnic bite" :
  keepsakeTitle(dishFamily(best.dish), rare);
 if (event === "snack") state.snack = { dish: best.dish, at: now };
 const text = event === "snack" ? "I saved a little bite of " + best.dish + " for my next trip." :
  event === "portrait" ? "A little portrait with our " + best.dish + ". Just before the first bite!" :
  "A " + (rare ? "golden pin" : "sticker") + " to remember the " + best.dish + " from " + best.shop + ".";
 const receipt: FoodReceipt = {
  ...order, opened: now, scores, counts: changes.map(row => row.count), event, ...mealReward(state, order, now),
  gift: found ? { id: "takeaway:" + order.id, title, text, rare } : undefined,
 };
 state.receipts = [receipt, ...state.receipts].slice(0, receiptLimit);
 delete state.active;
 snapshot.book = [...previous.values()].sort((a,b) => b.last - a.last);
 return { changes, receipt };
}

export function takeawayReward(receipt: FoodReceipt, character?: MatieAvatar | null) {
 const gift = receipt.gift;
 if (!gift) return;
 const favourite = receipt.items[receipt.scores.indexOf(Math.max(...receipt.scores))];
 return {
  id: gift.id, kind: receipt.event === "snack" ? "specialty" : "collectible", title: gift.title, text: gift.text,
  rarity: gift.rare ? "rare" : "ordinary", venue_id: favourite.shopId, created_at: new Date(receipt.opened).toISOString(),
  context_json: JSON.stringify({
   takeaway: receipt.event, motif: dishFamily(favourite.dish), shop: favourite.shop, href: favourite.href,
   ...(receipt.event === "portrait" ? { character, dish: favourite.dish } : {}),
  }),
 };
}

function sameBag(order: Delivery, request: Extract<TakeawayAction,{action:"order"}>) {
 return request.note === order.note && order.items.length === request.items.length && order.items.every((item, i) =>
  dishKey(item) === dishKey(request.items[i]) && item.quantity === request.items[i].quantity);
}
const conflict = () => new ApiError(409, "TAKEAWAY_CHANGED", "This bag changed elsewhere. Open Takeaway again to pick up where you left off.");

export async function takeawayGame(store: TakeawayStore, input?: unknown, clock: () => Date = () => new Date()): Promise<TakeawayView> {
 const parsed = input === undefined ? undefined : takeawayAction.safeParse(input);
 if (parsed && !parsed.success) throw new ApiError(400, "TAKEAWAY_INVALID", "Check the menu choices and order details.");
 const action = parsed?.data;
 for (let attempt = 0; attempt < 3; attempt++) {
  const snapshot = await store.read();
  const { state } = snapshot;
  const active = state.active;
  if (!action) return view(snapshot, clock().getTime());
  let receipt: FoodReceipt | undefined, changes: Discovery[] = [];
  let credit = 0;
  if (action.action === "exchange") {
   const replay = state.exchanges.find(row => row.requestKey === action.requestKey);
   if (replay) {
    if (replay.coins !== action.coins) throw conflict();
    return view(snapshot, clock().getTime());
   }
   if (action.version !== snapshot.version) throw conflict();
   const cost = action.coins * bucksPerCoin;
   if (cost > state.bucks) throw new ApiError(409, "TAKEAWAY_BUCKS_LOW", "You need 1,000 Bucks per Travel coin.");
   state.bucks -= cost;
   credit = action.coins;
   snapshot.coins += credit;
   state.exchanges = [{ requestKey: action.requestKey, coins: credit, at: clock().getTime() }, ...state.exchanges].slice(0, receiptLimit);
  } else if (action.action === "order") {
   const replay = [active, ...state.receipts].find(row => row?.requestKey === action.requestKey);
   if (replay) {
    if (!sameBag(replay, action)) throw conflict();
    return view(snapshot, clock().getTime());
   }
   if (active || action.version !== snapshot.version) throw conflict();
   const choices = action.items.map(({ shopId, dish }) => ({ shopId, dish }));
   if (new Set(choices.map(dishKey)).size !== choices.length)
    throw new ApiError(400, "TAKEAWAY_DUPLICATE", "Use one quantity for each dish.");
   const menu = await store.lookup(choices);
   const items = action.items.map((item, index) => {
    const confirmed = menu[index];
    if (confirmed?.shopId !== item.shopId || confirmed?.dish !== item.dish)
     throw new ApiError(409, "TAKEAWAY_MENU_CHANGED", "A dish has changed. Check the menu before placing this order.");
    return { ...confirmed, quantity: item.quantity };
   });
   state.active = {
    id: randomUUID(), items, note: action.note, requestKey: action.requestKey, placed: clock().getTime(),
    duration: randomInt(minDeliverySeconds, maxDeliverySeconds + 1), cheers: [],
   };
  } else {
   const now = clock().getTime();
   if (state.receipts.some(row => row.id === action.orderId)) return view(snapshot, now);
   if (!active || active.id !== action.orderId) throw conflict();
   const timing = progress(active, now);
   if (action.action === "cheer") {
    if (action.version !== snapshot.version) throw conflict();
    if (!timing.remaining) return view(snapshot, now);
    if (timing.cooldown) throw new ApiError(409, "TAKEAWAY_COOLDOWN", "Cheer again in " + timing.cooldown + "s.");
    active.cheers.push(now);
   } else if (action.action === "call") {
    if (active.call === action.reply) return view(snapshot, now);
    if (timing.call !== "ringing") throw new ApiError(409, "TAKEAWAY_CALL_OVER", "This call is no longer ringing.");
    active.call = action.reply;
   } else {
    if (timing.remaining) throw new ApiError(409, "TAKEAWAY_NOT_READY", "Your bag is still on the way.");
    ({ changes, receipt } = reveal(snapshot, active, now));
   }
  }
  if (await store.commit(snapshot, changes, credit, receipt)) {
   snapshot.version++;
   return view(snapshot, clock().getTime());
  }
 }
 throw conflict();
}
