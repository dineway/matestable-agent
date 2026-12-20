import type { TravelReward } from "@matestable/matie-contracts/travel/types";
import { travelHref, type TravelEnvironment } from "./native-environment.ts";

const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const hour = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
export const travelDay = (at: string) => day.format(new Date(at));
export const travelTime = (at: string) => hour.format(new Date(at)) + " UTC";

export function rewardProgress(reward: TravelReward) {
 if (reward.status === "ready") return "";
 if (reward.status === "failed") return reward.kind === "diary" ? "Trip notes saved · Story needs another try" : "Needs another try";
 if (reward.processing?.state !== "running") return reward.kind === "photo" ? "Photo saved for developing" : reward.kind === "postcard" ? "A note is on its way" : "Trip notes ready · Story to come";
 return reward.kind === "photo" ? "Developing…" : "Writing…";
}

export function remainingTime(ms: number) {
 const seconds = Math.max(0, Math.ceil(ms / 1000));
 const minutes = Math.floor(seconds / 60);
 const hours = Math.floor(minutes / 60);
 if (hours) return `${hours}h ${minutes % 60}m`;
 return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export function findHref(environment: TravelEnvironment, reward: TravelReward) {
 if (reward.kind === "diary" && reward.tripId) return travelHref(environment, "diary", reward.tripId);
 const category = ["photo", "postcard"].includes(reward.kind) ? reward.kind : "collection";
 const url = new URL(travelHref(environment, "rewards"), "https://matie.invalid");
 url.searchParams.delete("rewardFilter");
 url.searchParams.delete("rewardCursor");
 url.searchParams.set("rewardCategory", category);
 url.searchParams.set("reward", reward.id);
 return url.pathname + url.search;
}

export function storyPages(text: string) {
 const pages: string[][] = [];
 let length = 0;
 for (const paragraph of text.trim().split(/\n+/).filter(Boolean)) {
  const sentences = paragraph.split(/(?<=[.!?])\s+/);
  let block = "";
  for (const sentence of sentences) {
   if (!pages.length || (length > 0 && length + sentence.length > 480)) {
    if (block) pages.at(-1)!.push(block);
    pages.push([]); length = 0; block = "";
   }
   block += (block ? " " : "") + sentence;
   length += sentence.length + 1;
  }
  if (block) pages.at(-1)!.push(block);
 }
 return pages.length ? pages : [[]];
}

export function homeFind(items: TravelReward[]) {
 const ready = items.filter(item => item.status === "ready");
 return ready.find(item => item.kind === "photo" && item.image)
  ?? ready.find(item => item.kind === "lucky-item")
  ?? ready.find(item => item.rarity === "rare")
  ?? ready.find(item => item.kind === "postcard")
  ?? ready.find(item => item.kind === "specialty")
  ?? ready[0] ?? items.find(item => item.kind === "diary");
}

export function localTripTimes(root: ParentNode) {
 const local = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
 for (const time of root.querySelectorAll<HTMLTimeElement>("time[data-trip-local]")) {
  const instant = Date.parse(time.dateTime);
  if (Number.isFinite(instant)) time.textContent = local.format(instant);
 }
}
