import type { Coordinates, TravelTrip } from "@matestable/matie-contracts/travel/types";
import { avatarStyle, type MatieAvatar } from "@matestable/matie-contracts/avatar";
import { createMatieAvatar } from "../avatar/dom.js";
import { travelMapFrame, type TravelMapFrame } from "./map-position.js";

export interface RouteScene {
 name: string;
 character?: MatieAvatar | null;
 stops: { name: string; coordinates: Coordinates; handoff?: boolean }[];
 paths: Coordinates[][];
 destination?: Coordinates;
 delivery?: boolean;
 estimated?: boolean;
 source?: string;
}

export function setTravelPose(avatar: HTMLElement, character: RouteScene["character"], state: TravelMapFrame["state"]) {
 if (!avatar.dataset.sprite || avatar.dataset.state === state) return;
 avatar.dataset.state = state;
 avatar.style.setProperty("--matie-row", avatarStyle(character, state)["--matie-row"]);
}

function traveller(scene: RouteScene) {
 const marker = document.createElement("div");
 marker.className = "travel-map__matie";
 marker.setAttribute("aria-label", scene.name + "'s simulated position");
 const avatar = createMatieAvatar(scene.character, scene.delivery ? 52 : 46);
 marker.append(avatar);
 return { marker, face: (state: TravelMapFrame["state"]) => setTravelPose(avatar, scene.character, state) };
}

function pins(root: HTMLElement, scene: RouteScene, interactive: boolean) {
 const pins = scene.stops.map((stop, index) => {
  const element = document.createElement(interactive && !scene.delivery ? "button" : "span");
  element.className = "travel-map__stop";
  element.textContent = String(index + 1);
  element.title = stop.handoff ? "Handoff for " + stop.name : stop.name;
  element.toggleAttribute("data-handoff", Boolean(stop.handoff));
  element.setAttribute("aria-label", (stop.handoff ? "Handoff for " : scene.delivery ? "Pickup at " : "About ") + stop.name);
  if (element instanceof HTMLButtonElement) {
   element.type = "button";
   element.addEventListener("click", () => {
    const details = root.parentElement?.querySelector<HTMLDetailsElement>('[data-stop="' + index + '"] details');
    if (details) { details.open = true; details.querySelector("summary")?.focus(); }
   });
  }
  return { element, point: stop.coordinates, label: element.title };
 });
 if (scene.delivery && scene.destination) {
  const template = root.querySelector<HTMLTemplateElement>("[data-dropoff]")!;
  const element = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  element.title = "Virtual drop-off";
  element.setAttribute("aria-label", element.title);
  pins.push({ element, point: scene.destination, label: element.title });
 }
 return pins;
}

// At city scale several restaurants can use the same stretch of road.
function groupPickups(pickups: ReturnType<typeof pins>, project: (point: Coordinates) => { x: number; y: number }) {
 const groups: { x: number; y: number; indices: number[] }[] = [];
 pickups.forEach(({ element, point }, index) => {
  const { x, y } = project(point);
  const group = groups.find(item => Math.hypot(x - item.x, y - item.y) < 35);
  element.hidden = Boolean(group);
  if (group) group.indices.push(index);
  else groups.push({ x, y, indices: [index] });
 });
 for (const { indices } of groups) {
  const { element } = pickups[indices[0]];
  element.toggleAttribute("data-group", indices.length > 1);
  element.textContent = indices.length > 2 ? (indices[0] + 1) + " +" + (indices.length - 1) : indices.map(i => i + 1).join("·");
  element.title = indices.map(i => pickups[i].label).join(" · ");
  element.setAttribute("aria-label", element.title);
 }
}

// Render the same geometry and avatar while tiles load or when WebGL is unavailable.
function routePreview(root: HTMLElement, scene: RouteScene) {
 const host = root.querySelector<HTMLElement>("[data-route-preview]")!;
 const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
 svg.setAttribute("viewBox", "0 0 100 100");
 svg.setAttribute("preserveAspectRatio", "none");
 let [left, top] = scene.stops[0]?.coordinates ?? scene.destination!;
 let right = left, bottom = top;
 function extend([x,y]: Coordinates) {
  left = Math.min(left, x); right = Math.max(right, x);
  top = Math.max(top, y); bottom = Math.min(bottom, y);
 }
 for (const path of scene.paths) path.forEach(extend);
 for (const stop of scene.stops) extend(stop.coordinates);
 if (scene.destination) extend(scene.destination);
 const aspect = host.clientWidth / host.clientHeight || 1;
 const stretch = Math.cos((top + bottom) * Math.PI / 360) / aspect;
 const headroom = (scene.delivery ? 64 : 50) / (host.clientHeight || 300);
 const span = Math.min(.66, 1 - 2 * headroom);
 const scale = 100 * Math.max(.35, span) / Math.max((right - left) * stretch, top - bottom, 0.00001);
 const project = ([x, y]: Coordinates) => [
  50 + (x - (left + right) / 2) * scale * stretch,
  50 + ((top + bottom) / 2 - y) * scale,
 ];
 for (const points of scene.paths) {
  const path = document.createElementNS(svg.namespaceURI, "polyline");
  path.setAttribute("points", points.map(point => project(point).join(",")).join(" "));
  path.setAttribute("vector-effect", "non-scaling-stroke");
  if (scene.estimated) path.setAttribute("stroke-dasharray", "4 7");
  svg.append(path);
 }
 const { marker, face } = traveller(scene);
 const place = (node: HTMLElement, point: Coordinates) => {
  const [left, top] = project(point);
  node.style.left = left + "%"; node.style.top = top + "%";
 };
 const label = document.createElement("span");
 label.textContent = !scene.delivery ? "Saved route" : scene.estimated ? "Estimated path" : scene.source ? "Route preview" : "Pickup";
 host.replaceChildren(label, svg, marker);
 const markers = pins(root, scene, false);
 for (const pin of markers) { place(pin.element, pin.point); host.append(pin.element); }
 if (scene.delivery) groupPickups(markers.slice(0, scene.stops.length), point => {
  const [x, y] = project(point);
  return { x: x * host.clientWidth / 100, y: y * host.clientHeight / 100 };
 });
 return ({ point, state }: TravelMapFrame) => { face(state); place(marker, point); };
}

export class MatieTravelMap extends HTMLElement {
 private lifecycle?: AbortController;
 private trip?: TravelTrip;
 private scene?: RouteScene;
 private frame?: TravelMapFrame;
 private offset = 0;
 private move?: (frame: TravelMapFrame) => void;
 private previewMove?: (frame: TravelMapFrame) => void;
 private draw?: (scene: RouteScene) => void;
 private timer?: number;

 private tick(force = false) {
  if (!this.trip || document.hidden || this.parentElement?.hidden || (!force && this.trip.completedAt)) return;
  const frame = travelMapFrame(this.trip, Date.now() + this.offset);
  if (force || frame.point !== this.frame?.point) this.position(frame);
 }

 update(trip: TravelTrip, serverTime: string) {
  const changed = this.trip?.id !== trip.id;
  this.trip = trip;
  this.offset = Date.parse(serverTime) - Date.now();
  if (changed) {
   const { plan } = trip;
   this.present({
    name: plan.name, character: plan.character, destination: plan.home.coordinates, source: plan.returnRoute.source,
    stops: plan.stops.map(stop => stop.venue),
    paths: [...plan.stops.map(stop => stop.route.coordinates), plan.returnRoute.coordinates],
   }, travelMapFrame(trip, Date.now() + this.offset));
  } else this.tick(true);
  if (trip.completedAt) { window.clearInterval(this.timer); this.timer = undefined; }
  else this.timer ??= window.setInterval(() => this.tick(), 100);
 }

 position(frame: TravelMapFrame) {
  this.frame = frame;
  this.previewMove?.(frame);
  this.move?.(frame);
 }

 present(scene: RouteScene, frame: TravelMapFrame) {
  this.scene = scene;
  const credit = this.querySelector<HTMLElement>(".travel-attribution")!;
  credit.hidden = !scene.source;
  if (scene.source) credit.querySelector("a")!.href = scene.source;
  if (!this.lifecycle) this.querySelector<HTMLElement>("[data-route-preview]")!.hidden = false;
  if (!this.querySelector<HTMLElement>("[data-route-preview]")!.hidden) this.previewMove = routePreview(this, scene);
  this.draw?.(scene);
  this.position(frame);
  if (this.lifecycle) return;
  const { signal } = this.lifecycle = new AbortController();
  document.addEventListener("visibilitychange", () => this.tick(true), { signal });
  void this.mountMap(signal).catch(() => {
   if (!signal.aborted) this.querySelector<HTMLElement>("[data-map-error]")!.hidden = false;
  });
 }

 disconnectedCallback() {
  this.lifecycle?.abort();
  window.clearInterval(this.timer);
  this.timer = undefined;
  this.lifecycle = undefined;
  this.trip = undefined;
  this.scene = undefined;
  this.draw = undefined;
  this.move = undefined;
  this.previewMove = undefined;
  this.frame = undefined;
 }

 private async mountMap(signal: AbortSignal) {
  const runtime = await import("../maps/index.js");
  const { Map, Marker, NavigationControl, LngLatBounds } = await runtime.loadMapRuntime();
  if (signal.aborted || !this.scene) return;
  const host = this.querySelector<HTMLElement>("[data-map]")!;
  const preview = this.querySelector<HTMLElement>("[data-route-preview]")!;
  const error = this.querySelector<HTMLElement>("[data-map-error]")!;
  const reset = this.querySelector<HTMLButtonElement>("[data-reset-map]")!;
  const map = new Map({ container: host, center: this.frame!.point, zoom: 12, style: runtime.MAP_STYLE, attributionControl: { compact: true } });
  signal.addEventListener("abort", () => map.remove());
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  let bounds = new LngLatBounds();
  let overview = true;
  const fit = () => {
   overview = true;
   if (host.clientWidth > 136 && host.clientHeight > 122 && !bounds.isEmpty()) {
    map.fitBounds(bounds, { padding: { top: 68, bottom: 50, right: 70, left: 62 }, maxZoom: 15, duration: 0 });
   }
  };
  map.on("movestart", event => { if (event.originalEvent) overview = false; });
  const resize = new ResizeObserver(() => {
   if (signal.aborted || !host.clientWidth || !host.clientHeight) return;
   map.resize();
   if (overview) fit();
  });
  resize.observe(host);
  signal.addEventListener("abort", () => resize.disconnect());
  const fitScene = (scene: RouteScene) => {
   bounds = new LngLatBounds();
   if (scene.destination) bounds.extend(scene.destination);
   for (const stop of scene.stops) bounds.extend(stop.coordinates);
   for (const path of scene.paths) path.forEach(point => bounds.extend(point));
   map.stop(); map.resize(); fit();
  };
  fitScene(this.scene);
  map.on("error", () => { if (!preview.hidden) error.hidden = false; });
  map.once("style.load", () => {
   if (signal.aborted || !this.scene) return;
   map.addSource("journey", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
   map.addLayer({ id: "journey-halo", type: "line", source: "journey", paint: { "line-color": "#fff", "line-width": 8 } });
   map.addLayer({ id: "journey", type: "line", source: "journey", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#7659c8", "line-width": 4 } });
   const markers: InstanceType<typeof Marker>[] = [];
   const clearMarkers = () => { for (const marker of markers.splice(0)) marker.remove(); };
   let pickups: ReturnType<typeof pins> = [];
   const regroup = () => { if (pickups.length > 1) groupPickups(pickups, point => map.project(point)); };
   map.on("zoomend", regroup);
   this.draw = scene => {
    clearMarkers();
    pickups = [];
    fitScene(scene);
    if (scene.estimated) map.setPaintProperty("journey", "line-dasharray", [1, 2]);
    map.getSource<import("maplibre-gl").GeoJSONSource>("journey")!.setData({
     type: "FeatureCollection", features: scene.paths.map(points => ({
      type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points },
     })),
    });
    const places = pins(this, scene, true);
    for (const pin of places) markers.push(new Marker({ element: pin.element }).setLngLat(pin.point).addTo(map));
    if (scene.delivery) {
     pickups = places.slice(0, scene.stops.length);
     regroup();
    }
    const { marker: element, face } = traveller(scene);
    const marker = new Marker({ element, anchor: "bottom", offset: [0, -3], subpixelPositioning: true })
     .setLngLat(this.frame!.point).addTo(map);
    markers.push(marker);
    this.move = ({ point, state }) => { face(state); marker.setLngLat(point); };
   };
   const reveal = () => {
    if (signal.aborted || preview.hidden) return;
    preview.hidden = true; reset.hidden = false; error.hidden = true;
    this.querySelectorAll<HTMLButtonElement>("button[data-locate]").forEach(button => { button.disabled = false; });
    this.previewMove = undefined;
    preview.replaceChildren();
   };
   // Distant tiles and label fonts can finish well after the visible streets.
   const streets = map.on("sourcedata", event => {
    if (event.source?.type !== "vector" || !event.tile) return;
    streets.unsubscribe();
    map.once("render", reveal);
   });
   map.once("load", () => { if (error.hidden) reveal(); });
   this.draw(this.scene);
   this.move?.(this.frame!);
   reset.addEventListener("click", fit, { signal });
   this.parentElement?.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-locate]") : null;
    const stop = target && this.scene?.stops[Number(target.dataset.locate)];
    if (!stop) return;
    overview = false;
    map.easeTo({ center: stop.coordinates, zoom: this.scene?.delivery ? 16 : 15, duration: runtime.reducedMapMotion() ? 0 : 420 });
    reset.focus({ preventScroll: true });
    host.scrollIntoView({ block: "nearest" });
   }, { signal });
  });
 }
}
if (!customElements.get("matie-travel-map")) customElements.define("matie-travel-map", MatieTravelMap);
