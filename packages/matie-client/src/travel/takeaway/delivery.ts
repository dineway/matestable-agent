import { browserClient } from "@matestable/matie-client-sdk/browser/environment";
import type { TakeawayRoute } from "@matestable/matie-contracts/content";
import { setTravelPose, type MatieTravelMap } from "../map-controller.js";
import { remainingTime } from "../presentation.js";
import { pointAlong, type TravelMapFrame } from "../map-position.js";
import { cheerCooldown, progress, type Delivery } from "@matestable/matie-contracts/travel/takeaway";

export const clockText = (seconds: number) => remainingTime(seconds * 1000);

const stages = ["Order received", "In the kitchen", "On the way!", "Just around the corner"];
const notes = [
 "I’ve got the order. I’ll bring it back!",
 "I’m waiting for the last dish to be packed.",
 "Bag packed. Here I come!",
 "Save me a seat. I’m almost there!",
];

function updateNote(order: Delivery, state: ReturnType<typeof progress>) {
 if (state.cooldown > cheerCooldown - 8) return "I heard you! Look at me go!";
 if (state.stage !== 2) return notes[state.stage];
 const first = order.items[0];
 if (state.route < .15) return notes[2];
 if (state.route < .35) return "I keep peeking at the " + first.dish + ". Just checking it’s safe!";
 if (state.route < .55) return state.call === "missed" ? "Missed you! I’m still on my way." : "We’re making good time. I’ve got the bag tucked in tight.";
 if (state.route < .75) return order.items.length > 1 ? "I can’t decide which dish to try first. You pick!" : "I saved you the first bite. Promise.";
 return "I can see our street. Let’s eat together!";
}

const routes = new WeakMap<Delivery, TakeawayRoute>();

async function fetchRoute(root: HTMLElement, order: Delivery, signal: AbortSignal) {
 const cached = routes.get(order);
 if (cached) return cached;
 const shops = [...new Set(order.items.map(item => item.shopId))];
 const params = new URLSearchParams({ shops: shops.join(",") });
 const route = await browserClient(root).request<TakeawayRoute>("travel/takeaway-route/?" + params, undefined,
  AbortSignal.any([signal, AbortSignal.timeout(11_000)]));
 if (!signal.aborted && route.road) routes.set(order, route);
 return route;
}

function itinerary(root: HTMLElement, route: TakeawayRoute) {
 const names = root.querySelector<HTMLElement>("[data-pickup-names]")!;
 names.replaceChildren(...route.stops.map((stop, index) => {
  const label = document.createElement("button");
  label.type = "button";
  label.disabled = true;
  label.dataset.locate = String(index);
  const number = document.createElement("b");
  number.textContent = String(index + 1);
  number.toggleAttribute("data-handoff", stop.handoff);
  const text = document.createElement("span");
  text.textContent = stop.handoff ? "Handoff · " + stop.name : stop.name;
  label.append(number, text);
  label.title = stop.handoff ? "Over 10 km away. Show the closer pickup point for " + stop.name : "Show " + stop.name + " on the map";
  return label;
 }));
 root.querySelector("[data-end]")!.textContent = route.toHome ? "Home" : "Virtual table";
}

export function trackDelivery(root: HTMLElement, order: Delivery, now: () => number, arrived: () => void) {
 const controller = new AbortController();
 const call = root.querySelector<HTMLElement>("[data-call]")!;
 const decline = call.querySelector<HTMLButtonElement>("[data-action=decline]")!;
 const answer = call.querySelector<HTMLButtonElement>("[data-action=answer]")!;
 let ringing = false, connected = false;
 call.hidden = true;
 const rest = [...call.parentElement!.children].filter(el => el !== call) as HTMLElement[];
 const endCall = () => {
  connected = false;
  for (const el of rest) el.inert = false;
  call.hidden = true;
  if (call.contains(document.activeElement)) root.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
 };
 decline.addEventListener("click", () => {
  if (order.call === "answer") endCall();
 }, { signal: controller.signal });
 const name = root.dataset.name!;
 const character = JSON.parse(root.dataset.character ?? "null");
 const time = root.querySelector<HTMLElement>("[data-time]")!;
 const title = root.querySelector<HTMLElement>("[data-stage]")!;
 const progressBar = root.querySelector<HTMLElement>(".tk-track > div")!;
 const cheer = root.querySelector<HTMLButtonElement>("[data-action=cheer]")!;
 const boost = root.querySelector<HTMLElement>(".tk-boost small")!;
 const message = root.querySelector<HTMLElement>("[data-quips]")!;
 const loading = root.querySelector<HTMLElement>("[data-map-wait]")!;
 const runner = loading.querySelector<HTMLElement>(".matie-mascot")!;
 const status = root.querySelector<HTMLElement>("[data-map-message]")!;
 const host = root.querySelector<HTMLElement>("[data-delivery-map]")!;
 loading.hidden = false;
 status.textContent = "Finding my pickup route…";
 let map: MatieTravelMap | undefined;
 let frame = 0, timer = 0, lastSecond = -1, stage = -1;
 let position: ((state: ReturnType<typeof progress>) => TravelMapFrame) | undefined;
 const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

 // Start the map runtime and the road lookup together. Neither controls the delivery clock.
 void import("../../maps/index.js").catch(() => {});
 void fetchRoute(root, order, controller.signal).then(route => {
  if (controller.signal.aborted) return;
  const template = root.querySelector<HTMLTemplateElement>("[data-delivery-template]")!;
  map = template.content.firstElementChild!.cloneNode(true) as MatieTravelMap;
  host.replaceChildren(map);
  const points = route.road?.coordinates ?? [...route.stops.map(stop => stop.coordinates), route.destination];
  position = state => state.stage < 2 ? { point: points[0], state: state.stage ? "working" : "waiting" } : pointAlong(points, state.route);
  loading.hidden = true;
  map.present({
   name, character, delivery: true, stops: route.stops,
   paths: [points], destination: route.destination, estimated: !route.road, source: route.road?.source,
  }, position(progress(order, now())));
  if (!route.road) {
   const credit = map.querySelector<HTMLElement>(".travel-attribution")!;
   credit.hidden = false;
   credit.textContent = "Roads unavailable · Estimated path";
  }
  itinerary(map, route);
 }).catch(() => {
  if (controller.signal.aborted) return;
  host.replaceChildren();
  map = undefined;
  loading.hidden = false;
  status.textContent = "Route unavailable. " + name + " is still on the way.";
 });

 function tick() {
  const state = progress(order, now());
  if (!state.remaining) { arrived(); return; }
  if (state.call === "ringing" && !ringing) {
   ringing = true;
   call.hidden = false;
   for (const el of rest) el.inert = true;
   answer.hidden = false;
   answer.focus({ preventScroll: true });
   decline.querySelector("span")!.textContent = "Decline";
   call.querySelector("[data-call-text]")!.textContent = "On my way from " + order.items[0].shop + "…";
   if (!reduced && !document.hidden) navigator.vibrate?.([80, 80, 80]);
  } else if (ringing && state.call !== "ringing") {
   ringing = false;
   connected = state.call === "answer";
   if (connected) {
    answer.hidden = true;
    decline.querySelector("span")!.textContent = "Hang up";
    const first = order.items[0];
    const note = order.note === "cozy" ? "I’ll bring the napkins. Can you find our comfiest spot?" :
     order.note === "fresh" ? "Let’s take our first bite by the window!" :
     order.note === "bold" ? "I’m saving the bravest bite for you!" :
     order.items.length > 1 ? "Two hands, a whole bag. Can you get the door?" : "I promised I’d wait for you before the first bite.";
    call.querySelector("[data-call-text]")!.textContent = "I’ve got the " + first.dish + "! " + note;
    decline.focus({ preventScroll: true });
   } else endCall();
  }
  if (connected && state.stage === 3) endCall();
  if (state.remaining !== lastSecond) {
   lastSecond = state.remaining;
   time.textContent = clockText(state.remaining);
   cheer.disabled = state.cooldown > 0;
   cheer.querySelector("span")!.textContent = state.cooldown ?
    state.cooldown >= state.remaining ? "Cheered!" : "Cheer in " + clockText(state.cooldown) : "Cheer " + name + " on";
   boost.textContent = state.cooldown ? "Delivery at " + 2 ** order.cheers.length + "× speed" : "Halve the wait · " + cheerCooldown + "s cooldown";
   const note = updateNote(order, state);
   if (message.textContent !== note) message.textContent = note;
  }
  if (stage !== state.stage) {
   stage = state.stage;
   title.textContent = stages[stage];
   if (!map) setTravelPose(runner, character, stage < 2 ? "working" : "running-right");
   root.querySelectorAll(".tk-stages li").forEach((step, index) => {
    step.toggleAttribute("data-done", index <= stage);
    if (index === stage) step.setAttribute("aria-current", "step"); else step.removeAttribute("aria-current");
   });
  }
  if (map && position) map.position(position(state));
  progressBar.style.transform = "scaleX(" + state.fraction + ")";
  if (reduced || document.hidden || stage < 2) timer = window.setTimeout(tick, document.hidden ? 1000 : 200);
  else frame = requestAnimationFrame(tick);
 }
 tick();
 return () => {
  endCall();
  controller.abort();
  cancelAnimationFrame(frame);
  clearTimeout(timer);
  host.replaceChildren();
 };
}

export function celebrate(root: HTMLElement) {
 if (!root.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
 const colors = ["#e55b46", "#5e54b3", "#e5aa1c", "#17936e"];
 for (let i = 0; i < 24; i++) {
  const paper = document.createElement("i");
  const x = Math.random() * 96;
  paper.className = "tk-confetti";
  paper.style.left = x + "%";
  paper.style.backgroundColor = colors[i % colors.length];
  root.append(paper);
  const animation = paper.animate([
   { transform: "translateY(-20px) rotate(0)", opacity: 1 },
   { transform: "translate(" + (50 - x) * 1.6 + "px, 340px) rotate(" + (220 + i * 26) + "deg)", opacity: 0 },
  ], { duration: 880 + Math.random() * 440, delay: Math.random() * 250, easing: "ease-out" });
  animation.onfinish = () => paper.remove();
 }
}
