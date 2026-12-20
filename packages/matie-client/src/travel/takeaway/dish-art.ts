import { dishFamily } from "@matestable/matie-contracts/travel/takeaway";

export function dishArt(dish: string) {
 if (/burger|sandwich/i.test(dish)) return "burger";
 if (/dumpling|bao\b|gyoza|dim sum/i.test(dish)) return "dumpling";
 if (/juice|lemonade|cocktail|soda|smoothie|shake|cooler/i.test(dish)) return "drink";
 if (/steak|entrec[oô]te|rib[ -]?eye|sirloin|filet mignon/i.test(dish)) return "steak";
 if (/duck|roast (?:chicken|goose|turkey)|drumstick|烤鸭|烧鹅/i.test(dish)) return "roast";
 if (/tofu|bean curd|豆腐/i.test(dish)) return "tofu";
 if (/ribs|brisket|bbq|kebab|wagyu/i.test(dish)) return "grill";
 if (/gelato|chocolate|pudding|dessert/i.test(dish)) return "sweet";
 const motif = dishFamily(dish);
 return motif === "shop" ? "plate" : motif;
}
