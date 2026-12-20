import { showPostcardSide } from "./reader-controller.js";
import type { TravelReward } from "@matestable/matie-contracts/travel/types";

export interface RewardPage { pins?: string[]; items: TravelReward[]; cursor: string | null }

export const rewardTabs = [
 { id: "photo", name: "Photos", art: "pocket-camera", empty: "Room for the first photo", hint: "Visit places with a photo reference. With a connected image model, the third eligible chance guarantees your first shot." },
 { id: "diary", name: "Diaries", art: "diary", empty: "The first story starts on the road", hint: "Every ordinary trip brings a diary home." },
 { id: "postcard", name: "Postcards", art: "postmark-stamp", empty: "No mail yet", hint: "A Postmark Stamp makes a note from the road more likely." },
 { id: "collection", name: "Collection", art: "collectors-satchel", empty: "Room for a new find", hint: "Look for local specialties and little treasures on your travels." },
];
export const rewardFilters = [{ id: "collection", name: "All" }, { id: "lucky-item", name: "Lucky items" }, { id: "specialty", name: "Specialties" }, { id: "collectible", name: "Collectibles" }];

export function rewardPage(items: TravelReward[], kind: string): RewardPage {
 const visible = items.filter(item => kind === "collection"
  ? item.kind === "lucky-item" || item.kind === "specialty" || item.kind === "collectible"
  : item.kind === kind);
 return { items: visible, cursor: null };
}

// Inactive pages live in templates so their images and controls stay inert.
export function switchRewardPage(region: HTMLElement, currentHref: string, href: string) {
 if (region.hasAttribute("aria-busy") || region.querySelector("[data-region-error]:not([hidden])")) return false;
 const next = new URL(href, location.href);
 const scope = (url: URL) => {
  for (const field of ["rewardCategory", "rewardFilter", "reward"]) url.searchParams.delete(field);
  url.searchParams.sort();
  return url.href;
 };
 const tab = next.searchParams.get("rewardCategory") ?? "collection";
 const kind = tab === "collection" ? next.searchParams.get("rewardFilter") || tab : tab;
 const id = next.searchParams.get("reward") ?? "";
 if (scope(next) !== scope(new URL(currentHref))) return false;
 const current = region.querySelector<HTMLElement>("div[data-reward-view]");
 if (!current) return false;
 if (current.dataset.rewardView === kind && current.dataset.find === id) return true;
 const target = Array.from(region.querySelectorAll<HTMLTemplateElement>("template[data-reward-view]"))
  .find(page => page.dataset.rewardView === kind && page.dataset.find === id);
 if (!target) return false;
 if (current.querySelector<HTMLElement>("[data-postcard-picture]")?.hidden) showPostcardSide(current, true);
 const content = document.createDocumentFragment();
 content.append(...Array.from(current.childNodes));
 current.replaceChildren(target.content);
 target.content.append(content);
 target.dataset.rewardView = current.dataset.rewardView;
 target.dataset.find = current.dataset.find;
 current.dataset.rewardView = kind;
 current.dataset.find = id;
 region.dataset.category = tab;
 for (const link of region.querySelectorAll<HTMLElement>("[data-reward-tab]")) {
  if (link.dataset.rewardTab === tab) link.setAttribute("aria-current", "page");
  else link.removeAttribute("aria-current");
 }
 const body = region.closest(".travel-panel__body");
 if (body) body.scrollTop = 0;
 return true;
}
