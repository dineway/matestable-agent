import { carTransform, horseTransform } from "./ride-motion.js";

function mountFlowerGarden(scene: HTMLElement) {
 const horses = [...scene.querySelectorAll<SVGGElement>("[data-horse]")];
 const front = scene.querySelector("[data-horses-front]")!;
 const back = scene.querySelector("[data-horses-back]")!;
 const cars = [...scene.querySelectorAll("[data-car]")];
 const cups = [...scene.querySelectorAll("[data-cup]")];
 const wheel = scene.querySelector("[data-wheel]")!;
 const boat = scene.querySelector("[data-boat]")!;
 const reduced = matchMedia("(prefers-reduced-motion: reduce)");
 const lifecycle = new AbortController();
 const options = { signal: lifecycle.signal };
 let frame = 0;
 let visible = false;
 let previous = 0;
 let seconds = 0;
 let scrollDirty = true;

 function paintRides() {
  cars.forEach((car, i) => car.setAttribute("transform", carTransform(seconds, i)));
  horses.forEach((horse, i) => {
   const { depth, transform } = horseTransform(seconds, i);
   const group = depth < 0 ? back : front;
   if (horse.parentNode !== group) group.append(horse);
   horse.setAttribute("transform", transform);
  });
  const rotation = seconds * Math.PI / 18;
  wheel.setAttribute("transform", `rotate(${rotation * 180 / Math.PI} 95 79)`);
  cups.forEach((cup, i) => {
   const angle = rotation + i * Math.PI / 4;
   cup.setAttribute("transform", `translate(${95 + 68 * Math.cos(angle)} ${79 + 68 * Math.sin(angle)})`);
  });
  boat.setAttribute("transform", `rotate(${25 * Math.sin(seconds * 1.15 - 0.5)} 80 14)`);
 }

 function paintDepth() {
  const rect = scene.getBoundingClientRect();
  const distance = reduced.matches ? 0 : Math.min(rect.height, Math.max(0, rect.bottom - window.innerHeight));
  scene.style.setProperty("--hills-offset", distance * 0.04 + "px");
  scene.style.setProperty("--terrace-offset", distance * 0.14 + "px");
  scene.style.setProperty("--flowers-offset", distance * 0.34 + "px");
  scrollDirty = false;
 }

 function tick(time: number) {
  if (scrollDirty) paintDepth();
  if (!previous || time - previous >= 1000 / 30) {
   if (previous) seconds += Math.min(time - previous, 100) / 1000;
   previous = time;
   paintRides();
  }
  frame = requestAnimationFrame(tick);
 }

 function playback() {
  cancelAnimationFrame(frame);
  previous = 0;
  scrollDirty = true;
  if (!visible || document.hidden) return;
  paintDepth();
  if (reduced.matches) { seconds = 0; paintRides(); }
  else frame = requestAnimationFrame(tick);
 }

 const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; playback(); });
 visibility.observe(scene);
 const invalidate = () => { scrollDirty = true; };
 const size = new ResizeObserver(invalidate);
 size.observe(scene);
 document.addEventListener("scroll", invalidate, { ...options, capture:true, passive:true });
 window.addEventListener("resize", invalidate, options);
 reduced.addEventListener("change", playback, options);
 document.addEventListener("visibilitychange", playback, options);
 return () => { lifecycle.abort(); visibility.disconnect(); size.disconnect(); cancelAnimationFrame(frame); };
}

class FlowerGarden extends HTMLElement {
 private dispose?: () => void;
 connectedCallback() { this.dispose?.(); this.dispose = mountFlowerGarden(this); }
 disconnectedCallback() { this.dispose?.(); }
}
if (!customElements.get("matie-flower-garden")) customElements.define("matie-flower-garden", FlowerGarden);
