import type { TakeawayShop } from "@matestable/matie-contracts/content";
import { orderLimit, minDeliverySeconds, maxDeliverySeconds, type Delivery, type Serving, type FoodReceipt } from "@matestable/matie-contracts/travel/takeaway";

export type { Serving, Delivery };
export type Receipt = FoodReceipt | Pick<Delivery,"items"|"placed">;
export type TakeawayState = { bag: Serving[]; delivery?: Delivery; receipts: Receipt[]; pending?: string; note?: Delivery["note"] };

export const servingCount = (items: Serving[]) => items.reduce((sum, row) => sum + row.quantity, 0);
export const shopCount = (items: Serving[]) => new Set(items.map(row => row.shopId)).size;
export const serving = (shop: TakeawayShop, dish: TakeawayShop["dishes"][number]): Serving => ({
 shopId: shop.id, shop: shop.name, href: shop.href, dish: dish.name, quantity: 1, photo: dish.image?.src,
});

export function adjustServing(items: Serving[], choice: Serving, change: 1 | -1) {
 const index = items.findIndex(item => item.shopId === choice.shopId && item.dish === choice.dish);
 if (index === -1) {
  if (change < 0) return;
  if (items.length >= orderLimit) return "Your bag is full. Take something out to make room.";
  items.push({ ...choice, quantity: 1 });
 } else {
  if (change > 0 && items[index].quantity === 9) return "Nine of one dish is the most that fits.";
  items[index].quantity += change;
  if (!items[index].quantity) items.splice(index, 1);
 }
}

function validItems(items: Serving[]) {
 return Array.isArray(items) && items.length <= orderLimit && items.every(item => item && Number.isInteger(item.quantity) &&
  item.quantity > 0 && item.quantity <= 9 && [item.shopId, item.shop, item.dish, item.href].every(value => typeof value === "string" && value.length > 0) &&
  (item.photo === undefined || typeof item.photo === "string"));
}
function validOrder(order: Receipt) {
 return order && Number.isSafeInteger(order.placed) && order.placed > 0 && order.placed <= Date.now() + 60_000 &&
  validItems(order.items) && order.items.length > 0;
}

// Previous versions kept local receipts. They can be viewed but never exchanged for rewards.
export function readOrders(key: string): TakeawayState {
 try {
  const state: TakeawayState = JSON.parse(localStorage.getItem(key) ?? "null");
  if (state?.delivery && validOrder(state.delivery) && !state.delivery.id) {
   state.receipts = [state.delivery, ...(state.receipts ?? [])].slice(0, 12);
   delete state.delivery;
  }
  if (state?.delivery && !(state.delivery.duration >= minDeliverySeconds && state.delivery.duration <= maxDeliverySeconds &&
   Array.isArray(state.delivery.cheers))) delete state.delivery;
  if (state && validItems(state.bag) && (!state.delivery || validOrder(state.delivery)) &&
   Array.isArray(state.receipts) && state.receipts.length <= 12 && state.receipts.every(validOrder)) return state;
 } catch { /* Storage can be disabled in an embedded Playground. */ }
 return { bag: [], receipts: [] };
}
