import type { TakeawayShop } from "@matestable/matie-contracts/content";
import { dishArt } from "./dish-art.js";
import { playPrice } from "@matestable/matie-contracts/travel/takeaway";
import { serving, type Serving } from "./order.js";

export function matches(shop: TakeawayShop, query: string) {
 if (!query) return shop.dishes[0];
 const dish = shop.dishes.find(item => item.name.toLowerCase().includes(query));
 if (dish || [shop.name, shop.cuisine, shop.suburb].some(value => value.toLowerCase().includes(query))) return dish ?? shop.dishes[0];
}

export const shopMeta = (shop: TakeawayShop) => [
 shop.cuisine.split(/[,·]/).map(word => word.trim()).find(word => word && !/^(restaurant|takeaway|delivery)$/i.test(word)),
 shop.suburb,
].filter(Boolean).join(" · ");

export function showPhoto(image: HTMLImageElement, src?: string, alt = "") {
 image.hidden = true;
 image.removeAttribute("src");
 if (!src || !src.startsWith("https://media.matestable.com/")) return;
 image.alt = alt;
 image.onerror = () => { image.hidden = true; };
 image.src = src;
 image.hidden = false;
}

const firstBites: Partial<Record<ReturnType<typeof dishArt>, string>> = {
 burger: "I tried to take one big bite. I think I need both hands.",
 dumpling: "One for you, one for me. Who gets the last one?",
 pizza: "I saved you the biggest slice. Can I have a corner?",
 noodles: "This noodle just keeps going. I think the other end’s still at the shop.",
 drink: "Listen! That’s the sound of the very last sip.",
 bakery: "I caught all the crumbs. Well, almost all of them.",
 sweet: "I said we could split it. I didn’t say which half.",
};

export function tastingNote(item: Serving, variation: number, previous: string | null) {
 const specific = firstBites[dishArt(item.dish)];
 const lines = [
  "I saved you some " + item.dish + ". Come sit with me!",
  "Next time, let’s get two. I want another helping of " + item.dish + "!",
  item.dish + " from " + item.shop + "? You remembered!",
  "The best part of " + item.dish + " is sharing it with you.",
 ];
 if (specific) lines.push(specific);
 const index = variation % lines.length;
 const line = previous === "“" + lines[index] + "”" ? lines[(index + 1) % lines.length] : lines[index];
 return "“" + line + "”";
}

export function venueLink(link: HTMLAnchorElement, href: string, local: boolean) {
 link.removeAttribute("href");
 link.hidden = true;
 if (!/^https:\/\/(?:[a-z0-9-]+\.)?matestable\.com\/restaurant\/[a-z0-9-]+\/[a-z0-9-]+\/[\w-]+\/$/i.test(href)) return;
 link.href = local ? new URL(href).pathname : href;
 link.hidden = false;
}

export function fromTemplate(root: HTMLElement, name: string) {
 return root.querySelector<HTMLTemplateElement>(`template[data-${name}]`)!.content.firstElementChild!.cloneNode(true) as HTMLElement;
}

export class MenuRows {
 readonly choices = new WeakMap<Element, Serving>();
 readonly shops = new WeakMap<Element, TakeawayShop>();
 constructor(private root: HTMLElement, private local: boolean) {}

 drawing(dish: string) {
  const template = this.root.querySelector<HTMLTemplateElement>("[data-food-art]")!.content;
  return template.querySelector(`[data-motif="${dishArt(dish)}"]`)!.cloneNode(true);
 }

 row(item: Serving, kind: "dish" | "special" | "bag" | "receipt") {
  const row = fromTemplate(this.root, "dish-row");
  this.choices.set(row, item);
  row.querySelector("[data-dish]")!.textContent = kind === "receipt" ? item.quantity + " × " + item.dish : item.dish;
  const note = row.querySelector("small")!;
  if (kind === "bag" || kind === "receipt") {
   if (kind === "receipt") {
    const link = document.createElement("a");
    link.target = "_blank"; link.rel = "noopener noreferrer";
    link.textContent = item.shop;
    venueLink(link, item.href, this.local);
    if (!link.hidden) note.append(link); else note.textContent = item.shop;
    row.querySelector(".tk-stepper")!.remove();
    const taste = row.querySelector<HTMLButtonElement>("[data-action=taste]")!;
    taste.hidden = false;
    taste.setAttribute("aria-label","Taste " + item.dish);
   } else note.textContent = item.shop + " · " + (playPrice(item.dish) * item.quantity / 100).toFixed(2);
  } else note.remove();
  if (kind !== "special") {
   const art = row.querySelector<HTMLElement>(".tk-food")!;
   art.hidden = false;
   art.append(this.drawing(item.dish));
   showPhoto(art.querySelector("img")!, item.photo);
  }
  row.querySelector("[data-action=plus]")?.setAttribute("aria-label", "Add " + item.dish);
  row.querySelector("[data-action=minus]")?.setAttribute("aria-label", "Remove one " + item.dish);
  return row;
 }

 shopCard(shop: TakeawayShop, dish: TakeawayShop["dishes"][number]) {
  const card = fromTemplate(this.root, "shop-card");
  const visit = card.querySelector("button")!;
  this.shops.set(visit, shop);
  visit.setAttribute("aria-label", "Menu at " + shop.name);
  visit.querySelector(".tk-cover")!.prepend(this.drawing(dish.name));
  showPhoto(visit.querySelector("img")!, dish.image?.src ?? shop.image?.src, dish.image ? dish.name : shop.name + " · Venue photo");
  visit.querySelector("strong")!.textContent = shop.name;
  visit.querySelector(".tk-caption")!.textContent = [shopMeta(shop), shop.dishes.length + (shop.dishes.length === 1 ? " dish" : " dishes")].filter(Boolean).join(" · ");
  card.querySelector("[data-special]")!.append(this.row(serving(shop, dish), "special"));
  return card;
 }

 menu(shop: TakeawayShop, highlight: string) {
  const container = this.root.querySelector<HTMLElement>("[data-menu]")!;
  this.root.querySelector("[data-venue]")!.textContent = shop.name;
  this.root.querySelector("[data-venue-meta]")!.textContent = shopMeta(shop);
  showPhoto(this.root.querySelector("[data-venue-image]")!, shop.image?.src, shop.name + " · Venue photo");
  venueLink(this.root.querySelector("[data-source]")!, shop.href, this.local);
  const groups = new Map<string, HTMLElement>();
  for (const dish of shop.dishes) {
   let section = groups.get(dish.category);
   if (!section) {
    section = document.createElement("section");
    const title = document.createElement("h4"); title.textContent = dish.category;
    section.append(title); groups.set(dish.category, section);
   }
   const row = this.row(serving(shop,dish), "dish");
   if (highlight && dish.name.toLowerCase().includes(highlight)) row.dataset.match = "";
   section.append(row);
  }
  container.replaceChildren(...groups.values());
 }

 quantities(items: Serving[]) {
  for (const row of this.root.querySelectorAll<HTMLElement>(".tk-row:has(.tk-stepper)")) {
   const picked = this.choices.get(row);
   if (!picked) continue;
   const quantity = items.find(item => item.shopId === picked.shopId && item.dish === picked.dish)?.quantity ?? 0;
   const stepper = row.querySelector<HTMLElement>(".tk-stepper")!;
   const count = stepper.querySelector("strong")!;
   count.textContent = String(quantity); count.hidden = !quantity;
   stepper.querySelector<HTMLButtonElement>("[data-action=minus]")!.hidden = !quantity;
   row.toggleAttribute("data-chosen", Boolean(quantity));
  }
 }
}
