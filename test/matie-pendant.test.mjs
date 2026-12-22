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

test("fast throws and reduced-motion dragging keep the whole pendant in the viewer", () => {
 for (const direction of [-1, 1]) {
  for (const fps of [30, 60, 120]) {
   const body = new HangingPet(140, {x: 0, y: -53}, 284);
   const centre = {x: -4, y: 5};
   const bounds = {left: -195, top: -150, right: 195, bottom: 420, centre};
   body.bounds = bounds;
   const inside = () => {
    for (const x of [-70,70]) for (const y of [-70,70]) {
     const corner = body.point({x: x + centre.x, y: y + centre.y});
     assert.ok(corner.x >= bounds.left - 1e-6 && corner.x <= bounds.right + 1e-6);
     assert.ok(corner.y >= bounds.top - 1e-6 && corner.y <= bounds.bottom + 1e-6);
    }
   };
   body.x = direction * 600; body.y = -800;
   body.contain(); inside();
   body.reset();
   const grip = {local:{x: 12, y: -8}, target:{x: direction * 550, y: -180}};
   for (let i = 0; i < fps * 12; i++) {
    for (let n = 0; n < 960 / fps; n++) body.step(1 / 960, i < fps / 5 ? grip : undefined);
    inside();
   }
   assert.ok(body.settled);
  }
 }
});
