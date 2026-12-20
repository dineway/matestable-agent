// The moving strip and the panel reveal share the same stepped shoreline.
export function pixelSweep(canvas: HTMLCanvasElement, incoming: HTMLElement, done: () => void) {
 const width = incoming.offsetWidth;
 const height = incoming.offsetHeight;
 const stripHeight = 144;
 const step = 7;
 const columns = Math.ceil(width / step);
 const edge = Array.from({ length: columns }, (_, column) => {
  const x = column / columns;
  return Math.round((72 + 20 * Math.sin(6 * x) + 11 * Math.cos(12 * x)) / 3) * 3;
 });

 canvas.width = width;
 canvas.height = stripHeight;
 const ink = getComputedStyle(incoming).getPropertyValue("--demo-accent").trim();
 const colors = [ink, "#547761", "#c6915b", "#9ab8a5"];
 const ctx = canvas.getContext("2d");
 if (ctx) {
  for (const [column, center] of edge.entries()) {
   for (let row = -8; row <= 8; row++) {
    const density = (1 - Math.abs(row) / 9) ** 1.7;
    const seed = Math.sin(column * 91.7 + row * 43.1) * 43758.5453;
    const noise = seed - Math.floor(seed);
    if (noise > density) continue;
    ctx.fillStyle = colors[(column + row + 8) % colors.length];
    ctx.globalAlpha = .16 + .65 * density;
    ctx.fillRect(column * step, center + row * 5, row === 0 ? step : 2 + Math.round(noise * 4), 3);
   }
  }
 }

 const clip = (top: number) => {
  const boundary = edge.map((y, i) =>
   `${i * step}px ${top + y}px, ${Math.min((i + 1) * step, width)}px ${top + y}px`
  );
  return `polygon(0 100%, ${boundary.join(", ")}, 100% 100%)`;
 };
 const timing = { duration: 760, easing: "cubic-bezier(.38,.05,.24,.99)" };
 incoming.style.zIndex = "1";
 const reveal = incoming.animate([{ clipPath: clip(height) }, { clipPath: clip(-stripHeight) }], timing);
 const wave = canvas.animate([
  { transform: `translateY(${height}px)`, opacity: 1 },
  { transform: `translateY(-${stripHeight}px)`, opacity: 1 },
 ], timing);
 reveal.onfinish = done;
 return () => {
  reveal.onfinish = null;
  reveal.cancel();
  wave.cancel();
  incoming.style.removeProperty("z-index");
 };
}
