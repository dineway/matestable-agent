export const defaultPendantBalance = { x: .5, centerY: .5, eyeY: .08 };

export function measurePendantBalance(pixels: Uint8ClampedArray, side: number) {
 let mass = 0, momentX = 0, momentY = 0;
 for (let y = 0; y < side; y++) {
  for (let x = 0; x < side; x++) {
   const alpha = pixels[(y * side + x) * 4 + 3];
   if (alpha < 150) continue;
   mass += alpha;
   momentX += (x + .5) * alpha;
   momentY += (y + .5) * alpha;
  }
 }
 if (!mass) return defaultPendantBalance;
 const centerX = momentX / mass, centerY = momentY / mass;

 // Start inside the body so a floating bubble above it cannot become the eyelet.
 let closest = Infinity, column = 0, bodyRow = 0;
 for (let y = 0; y < side; y++) {
  for (let x = 0; x < side; x++) {
   if (pixels[(y * side + x) * 4 + 3] < 150) continue;
   const distance = (x + .5 - centerX) ** 2 + (y + .5 - centerY) ** 2;
   if (distance < closest) { closest = distance; column = x; bodyRow = y; }
  }
 }
 let top = bodyRow;
 while (top > 0 && pixels[((top - 1) * side + column) * 4 + 3] >= 150) top--;
 const eye = top + Math.min(2.5, (bodyRow - top + 1) / 2);
 return { x: (column + .5) / side, centerY: Math.max(centerY, eye + 1) / side, eyeY: eye / side };
}
