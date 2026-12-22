import assert from "node:assert/strict";
import test from "node:test";
import { HangingPet } from "../packages/matie-client/dist/playground/pendant-physics.js";

test("the cord catches the falling pet and an off-centre drag settles at different frame rates", () => {
 for (const [size, fps] of [[120, 30], [280, 60], [360, 120]]) {
  const body = new HangingPet(size, { x: 0, y: -.42 * size }, size * 3);
  const advance = grip => {
   for (let i = 0; i < 960 / fps; i++) body.step(1 / 960, grip);
  };
  const settles = () => {
   let still = 0;
   for (let i = 0; i < fps * 12 && still < 8; i++) {
    advance(); still = body.settled ? still + 1 : 0;
    const hole = body.point(body.hole);
    for (const anchor of body.anchors) {
     assert.ok(Math.hypot(hole.x - anchor.x, hole.y - anchor.y) < body.length + 2.5);
    }
   }
   assert.equal(still, 8, `the ${size}px pendant must put its animation loop to sleep`);
   body.reset();
  };
  body.y = -size * 2; body.x = size * .2; body.angle = -.12;
  advance(); assert.ok(body.vy > 0);
  settles();
  const grip = { local: { x: size * .1, y: 0 }, target: { x: size * .65, y: -size * .4 } };
  for (let n = 0; n < fps; n++) advance(grip);
  assert.ok(body.x > size * .4 && body.y < -size * .2);
  settles();
 }
});

test("a sprite below the frame centre hangs upright from its opaque area", async () => {
 const { measurePendantBalance } = await import("../packages/matie-client/dist/playground/pendant-balance.js");
 const pixels = new Uint8Array(64 * 64 * 4);
 for (let y = 36; y < 62; y++) for (let x = 14; x < 50; x++) pixels[(64 * y + x) * 4 + 3] = 255;
 const balance = measurePendantBalance(pixels, 64);
 assert(balance.eyeY > .5 && balance.centerY > balance.eyeY + .1);
 const x = Math.floor(64 * balance.x), y = Math.floor(64 * balance.eyeY);
 assert(pixels[(64*y+x)*4+3] >= 150);
 const body = new HangingPet(240, {x:0, y:240*(balance.eyeY-balance.centerY)}, 600);
 body.angle = .7; body.y = -240;
 for (let step = 0; step < 960 * 15 && !body.settled; step++) body.step(1/960);
 assert(body.settled);
 assert(Math.cos(body.angle) > .99);
});

test("a sideways pull can reach the taut cord and swing back from either side", () => {
 for (const side of [-1, 1]) {
  const body = new HangingPet(140, { x: 0, y: -53 }, 284);
  const grip = { local: { x: side * 12, y: -8 }, target: { x: side * 435, y: -170 } };
  for (let i = 0; i < 960; i++) body.step(1 / 960, grip);
  const eye = body.point(body.hole);
  const lengths = body.anchors.map(a => Math.hypot(eye.x - a.x, eye.y - a.y));
  assert.ok(Math.abs(Math.max(...lengths) - body.length) < .01);
  assert.ok(Math.min(...lengths) < body.length * .9);
  assert.ok(body.x * side > 270 && body.y < -190 && body.angle * side < -.9);
  for (let i = 0; i < 960 * 12 && !body.settled; i++) body.step(1 / 960);
  assert.ok(body.settled);
 }
});

test("reduced motion follows the grab point until a cord is taut, without stretching or spinning", () => {
 const body = new HangingPet(140, { x: 0, y: -53 }, 284);
 const local = { x: -14, y: 16 };
 for (const [x, y] of [[0, -140], [-225, -244], [225, -244], [600, -200], [-600, -200], [0, 500], [0, -800]]) {
  body.place({ local, target: { x: x + local.x, y: y + local.y } });
  const eye = body.point(body.hole);
  const lengths = body.anchors.map(a => Math.hypot(eye.x - a.x, eye.y - a.y));
  assert.ok(Math.max(...lengths) <= body.length + 1e-6);
  assert.equal(body.angle, 0);
  if (Math.abs(x) <= 225 && y >= -244 && y < 0) assert.deepEqual([body.x, body.y], [x, y]);
  else assert.ok(Math.abs(Math.max(...lengths) - body.length) < 1e-6);
 }
});

test("dragging a pendant keeps its original image visible without a second sheet request", async t => {
 const playwright = await import(process.env.PLAYWRIGHT_MODULE || "playwright").catch(error => {
  if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
 });
 if (!playwright) return t.skip("Set PLAYWRIGHT_MODULE to run the Chrome rendering check.");
 const { readFile } = await import("node:fs/promises");
 const root = new URL("../packages/matie-client/", import.meta.url);
 const sheet = await readFile(new URL("assets/images/matie/avatar/bird/shadebird/spritesheet.webp", root));
 const css = await readFile(new URL("src/avatar/MatieMascot.css", root), "utf8");
 const browser = await playwright.chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
 t.after(() => browser.close());
 const page = await browser.newPage();
 let requests = 0;
 await page.route("https://pendant.test/**", route => {
  if (route.request().url().endsWith("sheet.webp")) {
   requests++;
   return route.fulfill({ body: sheet, contentType: "image/webp", headers: { "Cache-Control": "no-store" } });
  }
  return route.fulfill({ contentType: "text/html", body: `<!doctype html><style>${css}</style>
   <button class="pendant-pet" style="width:160px;margin:100px">
    <span class="matie-mascot" data-sprite="1" style="--matie-sheet:url(/sheet.webp);--matie-rows:900%;--matie-row:0%">
     <img src="/sheet.webp" alt="">
    </span>
   </button>` });
 });
 await page.goto("https://pendant.test/");
 const sprite = page.locator("img");
 await sprite.evaluate(image => image.decode());
 await page.mouse.move(160, 130);
 await page.mouse.down();
 const measured = await sprite.evaluate(async image => {
  const box = image.parentElement, pet = box.parentElement;
  for (const x of [-80, 320, 60, 0]) {
   pet.style.transform = `translateX(${x}px) rotate(${x / 180}rad)`;
   await new Promise(requestAnimationFrame);
  }
  return { opacity: getComputedStyle(image).opacity, columns: image.clientWidth / box.clientWidth,
   background: getComputedStyle(box, "::before").backgroundImage };
 });
 await page.mouse.up();
 assert.equal(measured.background, "none");
 assert.equal(measured.opacity, "1");
 assert.ok(Math.abs(measured.columns - 8) < .1);
 assert.equal(requests, 1);
});
