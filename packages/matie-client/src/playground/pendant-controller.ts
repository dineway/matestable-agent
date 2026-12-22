import { HangingPet, rotate, type Grip, type Point } from "./pendant-physics.ts";
import { defaultPendantBalance, measurePendantBalance } from "./pendant-balance.ts";

function portraitBalance(image: HTMLImageElement, sprite: string | undefined) {
 if (!image.naturalWidth) return defaultPendantBalance;
 const canvas = document.createElement("canvas");
 canvas.width = canvas.height = 64;
 const context = canvas.getContext("2d");
 if (!context) return defaultPendantBalance;
 const w = image.naturalWidth / (sprite ? 8 : 1);
 const h = image.naturalHeight / (sprite === "2" ? 11 : sprite ? 9 : 1);
 const scale = 64 / Math.max(w, h);
 try {
  context.drawImage(image, 0, 0, w, h, (64 - w * scale) / 2, (64 - h * scale) / 2, w * scale, h * scale);
  return measurePendantBalance(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width);
 } catch { /* Cross-origin portraits use the standard crown position. */ }
 return defaultPendantBalance;
}

class MatiePendant extends HTMLElement {
 private stop?: () => void;
 connectedCallback() {
  this.stop?.();
  const pet = this.querySelector<HTMLButtonElement>("[data-swing-pet]")!;
  const paths = this.querySelectorAll<SVGPathElement>(".pendant-cord:first-child path");
  const thread = this.querySelectorAll<SVGPathElement>(".pendant-thread path");
  const viewer = this.closest<HTMLElement>(".matie-viewer")!;
  const stage = this.parentElement!;
  const events = new AbortController(), options = { signal: events.signal };
  const reduced = matchMedia("(prefers-reduced-motion:reduce)");
  let body: HangingPet | undefined, grip: Grip | undefined, pointer: number | undefined;
  let frame = 0, previous = 0, quiet = 0, entered = false, centre = 0, centreTop = 0;
  let originX = 0, originY = 0;
  let balance = defaultPendantBalance;
  function paint() {
   if (!body) return;
   const hole = body.point(body.hole);
   pet.style.transform = `translate(${body.x}px,${body.y}px) rotate(${body.angle}rad)`;
   body.anchors.forEach((anchor, i) => {
    const distance = Math.hypot(hole.x - anchor.x, hole.y - anchor.y);
    const bow = Math.sqrt(Math.max(0, body!.length ** 2 - distance ** 2)) * .44;
    const x = centre + anchor.x, y = centreTop + anchor.y;
    const endX = centre + hole.x, endY = centreTop + hole.y;
    const cx = (x + endX) / 2 + (i ? bow : -bow), cy = (y + endY) / 2 + bow;
    paths[i].setAttribute("d", `M${x},${y} Q${cx},${cy} ${endX},${endY}`);
    // The short end passes over the feathers and through the eyelet.
    const end = Math.min(.4, body!.size * .07 / (Math.hypot(cx - endX, cy - endY) || 1));
    thread[i].setAttribute("d", `M${endX + (cx - endX) * end},${endY + (cy - endY) * end} L${endX},${endY}`);
   });
  }
  function halt() { cancelAnimationFrame(frame); frame = 0; previous = 0; quiet = 0; }
  function tick(now: number) {
   frame = 0;
   if (!body || document.hidden) return;
   const elapsed = (now - (previous || now)) / 1000;
   previous = now;
   if (elapsed > 0 && elapsed < .25) {
    const steps = Math.ceil(elapsed * 960);
    for (let n = 0; n < steps; n++) body.step(elapsed / steps, grip);
   }
   quiet = !grip && body.settled ? quiet + 1 : 0;
   if (quiet >= 8) { body.reset(); paint(); halt(); return; }
   paint(); frame = requestAnimationFrame(tick);
  }
  function wake() { if (!frame && !document.hidden && !reduced.matches) frame = requestAnimationFrame(tick); }
  const layout = () => {
   const picture = this.getBoundingClientRect(), room = viewer.getBoundingClientRect();
   if (!picture.width || !room.height) { halt(); return; }
   const size = parseFloat(getComputedStyle(pet).width);
   centre = picture.width / 2 + size * (balance.x - .5);
   centreTop = picture.height / 2 + size * (balance.centerY - .5);
   originX = picture.left + centre; originY = picture.top + centreTop;
   const hole = { x: 0, y: size * (balance.eyeY - balance.centerY) };
   const reach = Math.max(size, originY - room.top + hole.y + size);
   if (!body || Math.abs(body.size - size) > .1 || Math.abs(body.hole.y - hole.y) > .1 || Math.abs(body.length - Math.hypot(reach, reach * .1)) > .5) {
    const prior = body;
    body = new HangingPet(size, hole, reach);
    if (prior && Math.abs(prior.size - size) < .1) {
     body.x = prior.x; body.y = prior.y; body.angle = prior.angle;
     body.vx = prior.vx; body.vy = prior.vy; body.spin = prior.spin;
    }
    if (!entered && !reduced.matches) {
     body.x = -size * .16; body.y = room.top - originY - size / 2;
     body.angle = -.14;
    }
    entered = true;
    wake();
   }
   const plate = stage.querySelector(".matie-nameplate")?.getBoundingClientRect();
   body.bounds = {
    left: room.left - originX, right: room.right - originX,
    top: Math.min((plate?.bottom ?? room.top) + 4, picture.top + (picture.height - size) / 2) - originY,
    bottom: room.bottom - originY,
    centre: { x: picture.width / 2 - centre, y: picture.height / 2 - centreTop },
   };
   body.contain();
   paint();
  };
  const artwork = () => {
   const image = pet.querySelector<HTMLImageElement>(".matie-mascot img");
   const poster = pet.querySelector(".pendant-poster");
   if (poster && image?.complete && image.naturalWidth) poster.remove();
   if (image) {
    balance = portraitBalance(image, image.parentElement?.dataset.sprite);
    pet.style.setProperty("--eye-x", `${balance.x * 100}%`);
    pet.style.setProperty("--eye-y", `${balance.eyeY * 100}%`);
    pet.style.transformOrigin = `${balance.x * 100}% ${balance.centerY * 100}%`;
   }
   const name = stage.querySelector(".pendant-name")?.textContent?.trim();
   if (name) pet.setAttribute("aria-label", `Swing ${name}`);
   layout();
  };
  const point = (event: PointerEvent) => ({ x: event.clientX - originX, y: event.clientY - originY });
  pet.addEventListener("pointerdown", event => {
   if (pointer !== undefined || event.button !== 0 || !body) return;
   layout();
   pointer = event.pointerId;
   const target = point(event);
   grip = { target, local: rotate({ x: target.x - body.x, y: target.y - body.y }, -body.angle) };
   pet.setPointerCapture(pointer);
   quiet = 0; wake();
  }, options);
  pet.addEventListener("pointermove", event => {
   if (event.pointerId !== pointer || !grip || !body) return;
   grip.target = point(event);
   if (reduced.matches) {
    const offset: Point = { x: grip.target.x - grip.local.x, y: grip.target.y - grip.local.y };
    body.x = offset.x; body.y = Math.min(0, offset.y); body.contain(); paint();
   }
  }, options);
  const release = (event: PointerEvent) => {
   if (event.pointerId !== pointer) return;
   pointer = undefined; grip = undefined;
   if (reduced.matches) { body?.reset(); paint(); } else wake();
  };
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) pet.addEventListener(type, release, options);
  pet.addEventListener("click", event => {
   if (!body || event.detail !== 0 || reduced.matches) return;
   body.vx -= body.size * 3; body.spin += 1.8; wake();
  }, options);
  const reset = () => { halt(); pointer = undefined; grip = undefined; body?.reset(); paint(); };
  document.addEventListener("visibilitychange", reset, options);
  reduced.addEventListener("change", reset, options);
  const sizes = new ResizeObserver(layout);
  sizes.observe(this); sizes.observe(stage);
  pet.addEventListener("load", artwork, { ...options, capture: true });
  const art = new MutationObserver(artwork);
  art.observe(pet, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "data-sprite"] });
  const name = stage.querySelector(".pendant-name");
  if (name) art.observe(name, { childList: true, subtree: true, characterData: true });
  artwork();
  this.stop = () => { events.abort(); sizes.disconnect(); art.disconnect(); halt(); };
 }
 disconnectedCallback() { this.stop?.(); }
}
if (!customElements.get("matie-pendant")) customElements.define("matie-pendant", MatiePendant);
