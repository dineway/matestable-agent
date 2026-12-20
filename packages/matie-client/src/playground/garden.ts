import { createParkScene } from "./park-scene.js";

export function mountGarden(canvas: HTMLCanvasElement, atlasSrc: string) {
 const context = canvas.getContext("2d");
 if (!context) return () => {};

		const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
		const illustration = new Image();
		let disposed = false;
		let draw: ((seconds: number) => void) | undefined;
		let frame: number | null = null;
		let previousTime: number | null = null;
		let lastDraw = -Infinity;
		let elapsed = 0;

		function animate(time: number) {
			if (previousTime !== null) elapsed += Math.min(time - previousTime, 100) / 1000;
			previousTime = time;
			if (time - lastDraw >= 1000 / 30) {
				draw?.(elapsed);
				lastDraw = time;
			}
			frame = window.requestAnimationFrame(animate);
		}

		function updatePlayback() {
			if (frame !== null) window.cancelAnimationFrame(frame);
			frame = null;
			previousTime = null;
			lastDraw = -Infinity;
			if (motion.matches) {
				elapsed = 0;
				draw?.(0);
			} else if (!document.hidden && draw) {
				frame = window.requestAnimationFrame(animate);
			}
		}

		function resize(force = false) {
			if (!canvas || !context) return;
			const width = canvas.clientWidth;
			const height = canvas.clientHeight;
			const density = Math.min(window.devicePixelRatio || 1, 2);
			const pixelWidth = Math.round(width * density);
			const pixelHeight = Math.round(height * density);
			if (!width || !height || (!force && draw && canvas.width === pixelWidth && canvas.height === pixelHeight)) return;
			canvas.width = pixelWidth;
			canvas.height = pixelHeight;
			context.imageSmoothingEnabled = true;
			context.imageSmoothingQuality = "high";
			draw = createParkScene(context, width / 2, height / 2, illustration.complete && illustration.naturalWidth ? illustration : undefined);
			draw(elapsed);
			updatePlayback();
		}

		const onResize = () => resize();
		const observer = new ResizeObserver(onResize);
		observer.observe(canvas);
		window.addEventListener("resize", onResize);
		motion.addEventListener("change", updatePlayback);
		document.addEventListener("visibilitychange", updatePlayback);
		resize();
		illustration.src = atlasSrc;
		void illustration.decode().then(() => { if (!disposed) resize(true); }).catch(() => {});

		return () => {
			disposed = true;
			observer.disconnect();
			window.removeEventListener("resize", onResize);
			motion.removeEventListener("change", updatePlayback);
			document.removeEventListener("visibilitychange", updatePlayback);
			if (frame !== null) window.cancelAnimationFrame(frame);
		};
}

class MatieGarden extends HTMLElement {
 private dispose?: () => void;
 connectedCallback() {
  this.dispose?.();
  const canvas = this.querySelector("canvas");
  if (canvas) this.dispose = mountGarden(canvas, this.dataset.atlas!);
 }
 disconnectedCallback() { this.dispose?.(); }
}
if (!customElements.get("matie-garden")) customElements.define("matie-garden", MatieGarden);
