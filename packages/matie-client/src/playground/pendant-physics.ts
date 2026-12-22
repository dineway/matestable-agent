// Coordinates are relative to the resting centre of the pet. Each strand can pull only at the eyelet.
export interface Point { x: number; y: number }
export interface Grip { local: Point; target: Point }
export const rotate = (p: Point, angle: number): Point => ({
 x: p.x * Math.cos(angle) - p.y * Math.sin(angle), y: p.x * Math.sin(angle) + p.y * Math.cos(angle),
});

export class HangingPet {
 x = 0; y = 0; angle = 0;
 vx = 0; vy = 0; spin = 0;
 readonly anchors: Point[];
 readonly length: number;
 readonly inertia: number;
 readonly gravity: number;

 constructor(readonly size: number, readonly hole: Point, reach: number) {
  this.anchors = [-1, 1].map(side => ({ x: side * .1 * reach, y: hole.y - reach }));
  this.length = Math.hypot(reach, reach * .1);
  this.inertia = size * size / 6;
  this.gravity = size * 65;
 }
 point(local: Point): Point {
  const r = rotate(local, this.angle);
  return { x: this.x + r.x, y: this.y + r.y };
 }
 reset() {
  this.x = this.y = this.angle = this.vx = this.vy = this.spin = 0;
 }
 // A reduced-motion drag has no rotation or inertia. The farther anchor limits the eyelet.
 place(grip: Grip) {
  this.x = grip.target.x - grip.local.x;
  this.y = grip.target.y - grip.local.y;
  const eye = this.point(this.hole);
  const anchor = this.anchors[eye.x < 0 ? 1 : 0];
  const dx = eye.x - anchor.x, dy = eye.y - anchor.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= this.length) return;
  const scale = this.length / distance;
  const x = anchor.x + dx * scale;
  if (x * anchor.x > 0) {
   // Past the centre line both cords are taut.
   this.x = -this.hole.x;
   this.y = dy > 0 ? 0 : 2 * (anchor.y - this.hole.y);
  } else {
   this.x = x - this.hole.x;
   this.y = anchor.y + dy * scale - this.hole.y;
  }
 }
 step(dt: number, grip?: Grip) {
  this.vy += this.gravity * dt;
  if (grip) {
   const r = rotate(grip.local, this.angle);
   const fx = (grip.target.x - this.x - r.x) * 3600 - (this.vx - this.spin * r.y) * 95;
   const fy = (grip.target.y - this.y - r.y) * 3600 - (this.vy + this.spin * r.x) * 95 - this.gravity;
   const limit = Math.min(1, 20 * this.gravity / (Math.hypot(fx, fy) || 1));
   this.vx += fx * limit * dt;
   this.vy += fy * limit * dt;
   this.spin += ((r.x * fy - r.y * fx) * limit / this.inertia - 22 * this.spin) * dt;
  }
  this.x += this.vx * dt;
  this.y += this.vy * dt;
  this.angle += this.spin * dt;
  let taut = false;
  for (const anchor of this.anchors) {
   const r = rotate(this.hole, this.angle);
   const dx = this.x + r.x - anchor.x, dy = this.y + r.y - anchor.y;
   const distance = Math.hypot(dx, dy);
   if (distance <= this.length) continue;
   taut = true;
   const nx = dx / distance, ny = dy / distance;
   const arm = r.x * ny - r.y * nx;
   const mass = 1 / (1 + arm * arm / this.inertia);
   const pull = (distance - this.length) * mass;
   this.x -= nx * pull; this.y -= ny * pull; this.angle -= arm * pull / this.inertia;
   const outward = nx * this.vx + ny * this.vy + arm * this.spin;
   if (outward <= 0) continue;
   const impulse = mass * outward * (outward > this.size * .6 ? 1.3 : 1);
   this.vx -= nx * impulse; this.vy -= ny * impulse; this.spin -= arm * impulse / this.inertia;
  }
  const drag = Math.exp(-(taut ? 3 : .5) * dt);
  this.vx *= drag; this.vy *= drag; this.spin *= Math.exp(-(taut ? 7 : .6) * dt);
 }
 get settled() {
  return Math.hypot(this.x, this.y) < 1 && Math.abs(Math.atan2(Math.sin(this.angle), Math.cos(this.angle))) * this.size < 1
   && Math.hypot(this.vx, this.vy) < this.size * .12 && Math.abs(this.spin) < .12;
 }
}
