import assert from "node:assert/strict";
import test from "node:test";
import { createParkScene } from "../packages/matie-client/dist/playground/park-scene.js";

test("the park draws at temporary loading sizes and after a full-width resize", () => {
 const previous = Object.getOwnPropertyDescriptor(globalThis, "getComputedStyle");
 Object.defineProperty(globalThis, "getComputedStyle", { configurable: true, value: () => ({ getPropertyValue: () => "" }) });
 try {
  let circles = 0;
  const radii = (...values) => {
   circles++;
   for (const value of values) assert.ok(Number.isFinite(value) && value >= 0, `Invalid canvas radius: ${value}`);
  };
  const canvas = { width: 2, ownerDocument: { createElement: () => ({ getContext: () => null }) } };
  const context = new Proxy({
   canvas,
   ellipse(_x, _y, radiusX, radiusY) { radii(radiusX, radiusY); },
   arc(_x, _y, radius) { radii(radius); },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  for (const width of [1, 4, 16, 195, 640, 1, 640]) {
   canvas.width = width * 2;
   const draw = createParkScene(context, width, 85);
   draw(0);
   draw(12);
  }
  assert.ok(circles > 100);
 } finally {
  if (previous) Object.defineProperty(globalThis, "getComputedStyle", previous);
  else Reflect.deleteProperty(globalThis, "getComputedStyle");
 }
});
