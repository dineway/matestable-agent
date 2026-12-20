import { avatarStyle, type AvatarState } from "@matestable/matie-contracts/avatar";
import {
 dailyBucksCap, bucksPerCoin, cardValue, dishFamily, dishStars, mealBucks, starSteps, tableLevel, tableLevels,
 type FoodReceipt, type Serving, type TakeawayView,
} from "@matestable/matie-contracts/travel/takeaway";
import type { Receipt, TakeawayState } from "./order.js";
import { fromTemplate, MenuRows, tastingNote } from "./menu.js";

const units = (n: number) => n.toLocaleString("en");
const bucks = (n: number) => "$" + units(n);
function readBucks(value: string) {
 const amount = value.trim();
 if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount)) return 0;
 const n = Number(amount.replaceAll(",", ""));
 return Number.isSafeInteger(n) ? n : 0;
}

const cardAmount = (items: Serving[]) => (cardValue(items) / 100).toFixed(2);
const moods = ["A curious bite", "That hit the spot", "Happy dance!", "A new favourite", "Love at first bite"];
const poses: AvatarState[] = ["review","idle","waving","waving","waving"];

export class TakeawayTable {
 private get name() { return this.root.dataset.name!; }
 private find(selector: string) { return this.root.querySelector<HTMLElement>(selector)!; }
 private text(selector: string, value: string) { this.find(selector).textContent = value; }
 constructor(private root: HTMLElement, private rows: MenuRows) {}

 overview(game: TakeawayView) {
  this.text("[data-book-count]", String(game.book.length));
  this.text("[data-earnings]", bucks(game.bucks));
  const level = tableLevel(game.days);
  this.root.dataset.tier = String(level.days);
  this.text("[data-card-theme]", level.name);
  this.find("[data-remember]").hidden = !game.visits.length;
  this.find("[data-revisit]").replaceChildren(...game.visits.slice(0, 6).map(visit => {
   const button = document.createElement("button");
   button.type = "button";
   button.dataset.action = "revisit";
   button.dataset.city = visit.city;
   button.dataset.shop = visit.id;
   button.textContent = visit.name;
   return button;
  }));
 }

 checkout(draft: TakeawayState, game?: TakeawayView) {
  this.text("[data-bill]", cardAmount(draft.bag));
  this.text("[data-covered]", "−" + cardAmount(draft.bag));
  for (const choice of this.root.querySelectorAll<HTMLElement>("[data-mood]"))
   choice.setAttribute("aria-pressed", String(choice.dataset.mood === draft.note));
  const next = (game?.today ?? 0) + 1;
  const first = game && !game.today ? 1 : 0;
  const quote = game && Math.min(dailyBucksCap - game.earned,
   mealBucks({ items: draft.bag, note: draft.note }, next, game.streak + first, game.days + first, game.receipts[0]?.award));
  this.text("[data-order-hint]", next <= 3 ? "Food note · +$50, up to $2,000 per bag." :
   "Each bag after the third earns half the last reward, until the UTC day resets.");
  this.text("[data-quote]", quote === undefined ? "Checking today’s rewards…" : quote ?
   "Estimated Bucks · +" + bucks(quote) : "No Bucks this time. You can still find keepsakes!");
 }

 exchange(game: TakeawayView, step?: "reset" | "less" | "more-coins" | "maximum") {
  const field = this.find("[data-exchange-amount]") as HTMLInputElement;
  const max = Math.floor(game.bucks / bucksPerCoin);
  let amount = readBucks(field.value);
  if (step) {
   let target = 1;
   if (step === "maximum") target = max;
   if (step === "less") target = Math.ceil(amount / bucksPerCoin) - 1;
   if (step === "more-coins") target = Math.floor(amount / bucksPerCoin) + 1;
   amount = Math.max(1, Math.min(max, target)) * bucksPerCoin;
  }
  if (step || (amount && document.activeElement !== field)) field.value = units(amount);

  const coins = amount / bucksPerCoin;
  const valid = amount > 0 && amount % bucksPerCoin === 0;
  const affordable = valid && amount <= game.bucks;
  const balance = game.coins + coins;
  const preview = !valid ? "Enter a multiple of " + bucks(bucksPerCoin) + "." :
   !affordable ? "You need " + bucks(amount - game.bucks) + " more for this exchange." :
   "After exchange · " + bucks(game.bucks - amount) + " left · " + units(balance) + (balance === 1 ? " Travel coin" : " Travel coins");
  this.text("[data-rate]", preview);
  field.setAttribute("aria-invalid", String(!valid || (!affordable && max > 0)));
  this.find("[data-action=less]").toggleAttribute("disabled", coins <= 1 || !max);
  this.find("[data-action=more-coins]").toggleAttribute("disabled", coins >= max || !max);
  this.find("[data-action=maximum]").toggleAttribute("disabled", !max || coins === max);
  this.find("[data-action=exchange]").toggleAttribute("disabled", !affordable);
  this.text("[data-action=exchange]", affordable || amount === bucksPerCoin ?
   "Exchange " + bucks(amount) + " for " + units(coins) + (coins === 1 ? " coin" : " coins") : "Exchange");
  return affordable ? coins : 0;
 }

 wallet(game: TakeawayView, reset = false) {
  this.text("[data-balance]", bucks(game.bucks));
  this.text("[data-coins]", units(game.coins));
  this.text("[data-today]", bucks(game.earned) + " earned today");
  const complete = this.find("[data-transfer]").hasAttribute("data-complete");
  this.find("[data-exchange-controls]").hidden = complete;
  this.find("[data-action=again]").hidden = !complete || game.bucks < bucksPerCoin;
  if (!complete) this.exchange(game, reset ? "reset" : undefined);
  this.find(".tk-past").hidden = !game.exchanges.length;
  this.find("[data-transfers]").replaceChildren(...game.exchanges.map(entry => {
   const line = document.createElement("p");
   const stamp = document.createElement("time");
   stamp.textContent = new Date(entry.at).toLocaleDateString("en", { month:"short", day:"numeric" });
   line.append(stamp,"−" + bucks(entry.coins * bucksPerCoin) + " → +" + entry.coins + (entry.coins === 1 ? " coin" : " coins"));
   return line;
  }));
 }

 book(game: TakeawayView) {
  const level = tableLevel(game.days);
  const next = tableLevels.find(row => row.days > Math.max(1,game.days));
  this.text("[data-level]", level.name + " · " + level.multiplier + "× Bucks");
  const days = game.days + (game.days === 1 ? " day" : " days") + " · ";
  this.text("[data-unlock]", next ? days + next.name + " in " + (next.days - game.days) +
   (next.days - game.days === 1 ? " more day." : " more days.") : days + "Every card unlocked!");
  for (const badge of this.root.querySelectorAll<HTMLElement>("[data-level-day]"))
   badge.toggleAttribute("data-owned", Number(badge.dataset.levelDay) <= level.days);
  this.text("[data-book-title]", game.book.length ? game.book.length + (game.book.length === 1 ? " dish" : " dishes") +
   " · " + game.book.filter(item => item.likes).length + " loved" : "Our first bites");
  this.find("[data-empty-book]").hidden = Boolean(game.book.length);
  const prepare = this.root.closest("matie-travel-playground")?.querySelector<HTMLButtonElement>(".travel-primary[data-open-packing]");
  this.find("[data-book]").replaceChildren(...game.book.map(entry => {
   const item = fromTemplate(this.root, "discovery");
   const rating = dishStars(entry.count);
   item.querySelector("[data-dish-art]")!.append(this.rows.drawing(entry.dish));
   item.querySelector("[data-food]")!.textContent = entry.dish;
   item.querySelector("[data-place]")!.textContent = entry.shop;
   item.querySelector("[data-progress]")!.textContent = (entry.likes ? "Loved · " : "") + (rating === 3 ?
    entry.count + " tastings · Gold" : entry.count + " / " + starSteps[rating] + " for next star");
   item.querySelector("[data-stars]")!.setAttribute("aria-label", rating + " of 3 stars");
   item.querySelectorAll("[data-stars] svg").forEach((star,i) => star.toggleAttribute("data-lit",i < rating));
   const visit = item.querySelector<HTMLButtonElement>("[data-action=visit]")!;
   visit.hidden = !prepare || prepare.disabled;
   visit.dataset.visitId = entry.shopId;
   visit.dataset.visitName = entry.shop;
   visit.title = "Plan a visit to " + entry.shop + " if it’s within reach";
   return item;
  }));
 }

 rewards(order: Receipt, game?: TakeawayView) {
  this.find("[data-spoils]").hidden = !("award" in order);
  this.find("[data-receipt-reward]").hidden = !("award" in order);
  if (!("award" in order)) return;
  this.text("[data-credit]", order.award ? "+" + bucks(order.award) : "No Bucks this time");
  this.text("[data-receipt-award]", (order.award ? "+" : "") + bucks(order.award));
  this.text("[data-bank]", game ? "Bucks · " + bucks(game.bucks) + " in wallet" : "Bucks");
  const gift = order.gift, link = this.find("[data-gift]") as HTMLAnchorElement;
  link.hidden = !gift;
  if (!gift) return;
  const url = new URL(location.href);
  url.searchParams.set("travel", "rewards");
  url.searchParams.set("rewardCategory","collection");
  url.searchParams.set("rewardFilter","collection");
  url.searchParams.delete("rewardCursor");
  url.searchParams.set("reward",gift.id);
  link.href = url.href;
  const dish = order.items[order.scores.indexOf(Math.max(...order.scores))].dish;
  const picture = this.find("[data-treasure]");
  picture.replaceChildren();
  if (order.event === "portrait") {
   const portrait = fromTemplate(this.root,"portrait");
   portrait.querySelector("[data-plate]")!.append(this.rows.drawing(dish));
   picture.append(portrait);
  } else {
   const pins = this.root.querySelector<HTMLTemplateElement>("[data-pin-art]")!.content;
   picture.append(pins.querySelector('[data-motif="' + dishFamily(dish) + '"]')!.cloneNode(true));
  }
  this.text("[data-gift-kind]", (gift.rare ? "Rare find" : order.event === "snack" ? "Next trip snack" : "New sticker") + " · Collection");
  this.text("[data-gift-title]", gift.title);
  this.text("[data-gift-text]", gift.text);
 }

 reaction(order: Receipt, index: number, first: boolean) {
  const item = order.items[index];
  const current: FoodReceipt | undefined = "award" in order ? order : undefined;
  const score = current?.scores[index] ?? 0;
  const level = score >= 95 ? 4 : score >= 85 ? 3 : score >= 70 ? 2 : score >= 55 ? 1 : 0;
  const count = current?.counts[index] ?? 0;
  const note = this.find("[data-reaction]");
  this.text("[data-score]", current ? "Joy " + score + "/100 · " + (count === 1 ? "First taste" :
    starSteps.some(step => step === count) ? "New star!" : "Tasted " + count + " times") : "From this device");
  this.text("[data-cheers]", current ? moods[level] : this.name + "’s first taste");
  const lines = [
   "I’m still working out how I feel about " + item.dish + ". Can we share?",
   "I had a feeling " + item.shop + " would get this just right.",
   "That first bite of " + item.dish + " made my feet dance!",
   "I’m putting " + item.dish + " on my favourites list. Let’s go to " + item.shop + "!",
   "You know me so well. I could frame this moment!",
  ];
  note.textContent = first && current ? "“" + lines[level] + "”" : tastingNote(item, first ? order.placed : Date.now(), note.textContent);
  this.find("[data-bite]").replaceChildren(this.rows.drawing(item.dish));
  const mascot = this.find(".tk-table .matie-mascot");
  const pose = poses[level];
  if (mascot.dataset.sprite) {
   mascot.dataset.state = pose;
   mascot.style.setProperty("--matie-row", avatarStyle(JSON.parse(this.root.dataset.character ?? "null"),pose)["--matie-row"]);
  }
  if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
   mascot.animate?.([{ transform:"none" },{ transform:"translateY(-" + (level * 4 + 3) + "px) rotate(" + (level * 4 - 6) + "deg)" },{ transform:"none" }], { duration:420, iterations: level >= 3 ? 2 : 1 });
 }
}
