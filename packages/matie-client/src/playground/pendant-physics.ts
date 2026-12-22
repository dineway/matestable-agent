// Coordinates are relative to the resting centre of the pet. Each strand can pull only at the eyelet.
export interface Point { x: number; y: number }
export interface Grip { local: Point; target: Point }
interface Bounds { left: number; top: number; right: number; bottom: number; centre: Point }
export const rotate = (p: Point, angle: number): Point => ({
 x: p.x * Math.cos(angle) - p.y * Math.sin(angle), y: p.x * Math.sin(angle) + p.y * Math.cos(angle),
});

export class HangingPet {
 bounds?: Bounds;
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
 // The rope can go slack. Constrain the rotated artwork, including its off-centre pivot.
 contain() {
  if (!this.bounds) return;
  const { left, top, right, bottom, centre } = this.bounds;
  const point = this.point(centre);
  const extent = this.size * (Math.abs(Math.cos(this.angle)) + Math.abs(Math.sin(this.angle))) / 2;
  const marginX = Math.min(extent, (right - left) / 2);
  const marginY = Math.min(extent, (bottom - top) / 2);
  const dx = Math.max(left + marginX, Math.min(point.x, right - marginX)) - point.x;
  const dy = Math.max(top + marginY, Math.min(point.y, bottom - marginY)) - point.y;
  this.x += dx; this.y += dy;
  if (dx * this.vx < 0) this.vx *= -.22;
  if (dy * this.vy < 0) this.vy *= -.22;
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
  this.contain();
 }
 get settled() {
  return Math.hypot(this.x, this.y) < 1 && Math.abs(Math.atan2(Math.sin(this.angle), Math.cos(this.angle))) * this.size < 1
   && Math.hypot(this.vx, this.vy) < this.size * .12 && Math.abs(this.spin) < .12;
 }
}
