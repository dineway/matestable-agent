import type { TravelVenue } from "./types.ts";

const motifs = [
 ["saucer", /chicken rice|海南鸡饭|海南雞飯|saucer/i, "Twin saucers"],
 ["curry", /butter chicken|prata|curry|masala|rendang|korma|tikka|naan|咖喱|咖哩/i, "Spice pot"],
 ["noodles", /ramen|noodles?|soba|udon|spaghetti|pasta|laksa|phở|pho\b|面条|拉面|拉麵/i, "Noodle curl"],
 ["tea", /\btea\b|matcha|teapot|茶/i, "Tea leaf"],
 ["coffee", /coffee|café|cafe|espresso|latte|roastery|咖啡/i, "Little brew"],
 ["bakery", /bread|patisserie|croissant|toast|bakery|bakehouse|bánh mì|pastry|sourdough/i, "Crescent loaf"],
 ["sweet", /cake|tart|doughnut|donut|sweet|dessert|cream|pie\b/i, "Berry slice"],
 ["grill", /grill|barbe(cue|que)|yakitori|bbq|satay|skewer|烧烤/i, "Firelight skewers"],
 ["fish", /sushi|sashimi|seafood|prawn|fish|oyster|salmon|海鲜/i, "Little fin"],
 ["rice", /\brice\b|biryani|bento|bibimbap|饭|飯/i, "Rice blossom"],
 ["pizza", /pizza|pizzeria/i, "Moon slice"],
] as const;
export type TravelMotif = typeof motifs[number][0] | "shop";
export function keepsakeMotif(...clues: (string | undefined)[]): TravelMotif {
 for (const clue of clues) {
  if (!clue) continue;
  const match = motifs.find(([, pattern, title]) => pattern.test(clue) || clue.toLowerCase().includes(title.toLowerCase()));
  if (match) return match[0];
 }
 return "shop";
}
export function venueMotif(venue: Pick<TravelVenue,"name" | "specialties" | "cuisine">) {
 return keepsakeMotif(venue.name, ...venue.specialties, venue.cuisine);
}
export function keepsakeTitle(motif: TravelMotif, rare: boolean) {
 const name = motifs.find(([id]) => id === motif)?.[2] ?? "Corner shop";
 return rare ? "Gilded " + name.toLowerCase() : name;
}

export const PIN_SERIES = [
 { name: "Morning rituals", members: ["coffee","tea","bakery"] },
 { name: "At the market", members: ["fish","grill","noodles"] },
 { name: "Comfort food", members: ["curry","rice","pizza"] },
 { name: "Little corners", members: ["shop","saucer","sweet"] },
] as const;

export function collectedPins(rows: { title: string; motif?: string | null }[]): TravelMotif[] {
 const types = new Set<string>(PIN_SERIES.flatMap(series => series.members));
 return [...new Set(rows.map(row => row.motif && types.has(row.motif) ? row.motif as TravelMotif : keepsakeMotif(row.title)))];
}
