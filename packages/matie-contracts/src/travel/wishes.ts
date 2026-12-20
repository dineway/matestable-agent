import type { TravelVenue } from "./types.ts";

const aliases: Record<string, readonly string[]> = {
 coffee: ["coffee", "espresso", "latte", "cappuccino", "roastery", "咖啡", "拿铁", "拿鐵"],
 tea: ["tea", "matcha", "茶"], barbecue: ["barbecue", "bbq", "烧烤", "燒烤"],
 noodles: ["noodles", "noodle", "ramen", "面条", "麵條", "拉面", "拉麵"],
 rice: ["rice", "米饭", "米飯", "饭", "飯"], soup: ["soup", "broth", "汤", "湯"],
 quiet: ["quiet", "peaceful", "tranquil", "安静", "安靜"], spicy: ["spicy", "chilli", "辣"],
 bakery: ["bakery", "pastries", "pastry", "面包", "麵包"], dessert: ["dessert", "desserts", "甜品", "甜点", "甜點"],
 vegetarian: ["vegetarian", "素食"], seafood: ["seafood", "海鲜", "海鮮"],
 sushi: ["sushi", "寿司", "壽司"], vegan: ["vegan", "纯素", "純素"], pizza: ["pizza", "披萨", "披薩"],
};
const canonical = new Map(Object.entries(aliases).flatMap(([topic, terms]) => terms.map(term => [term, topic] as const)));
const han = [...canonical.keys()].filter(term => /\p{Script=Han}/u.test(term)).sort((a,b) => b.length - a.length);
const ignored = new Set("a an and at any be bring by can could day do feel find food for from get go have i in it like local looking lunch meal me my of on or other please restaurant road short some somewhere spot stop take the this to trip try want welcoming with would you".split(" "));
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replaceAll("’", "'");

export interface WishIntent { prefer: string[]; avoid: string[] }

export function travelWishIntent(wish: string): WishIntent {
 const positive = new Set<string>(), negative = new Set<string>();
 const parts = normalize(wish).split(/(\b(?:no|not|without|avoid|skip|except|never|don't|dont|dislike|hate|but|prefer|want|instead of|instead)\b|不想|不要|不吃|不喝|不喜欢|不喜歡|不用|不去|不|别|別|避开|避開|除了|想要|想喝|想吃|不过|但是|[，,。.!?;、\n])/u);
 let avoiding = false;
 parts.forEach((part, i) => {
  if (i % 2) {
   if (/^(?:but|prefer|instead|想要|想喝|想吃|不过|但是|[，,。.!?;、\n])$/.test(part)) avoiding = false;
   else if (part !== "want") avoiding = true;
   return;
  }
  const words = part.match(/[\p{L}\p{N}]+/gu) ?? [];
  for (const word of words) {
   const target = avoiding ? negative : positive;
   if (/\p{Script=Han}/u.test(word)) {
    for (const term of han) if (word.includes(term)) target.add(canonical.get(term)!);
   } else if (!ignored.has(word) && (word.length >= 3 || canonical.has(word))) target.add(canonical.get(word) ?? word);
  }
 });
 return { prefer: [...positive].filter(term => !negative.has(term)).slice(0, 8), avoid: [...negative].slice(0, 12) };
}

export function venueTerms(venue: TravelVenue) {
 const text = normalize([venue.name, venue.cuisine, venue.description, ...venue.specialties].join(" "));
 const words = new Set(text.match(/[\p{L}\p{N}]+/gu));
 return (topic: string) => (Object.hasOwn(aliases, topic) ? aliases[topic] : [topic]).some(term => /\p{Script=Han}/u.test(term) ? text.includes(term) : words.has(term));
}
