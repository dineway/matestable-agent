import { coasterPath, sampleTrack, type TrackPoint } from "./coaster-track.js";

type Point = { x: number; y: number };

function scenePalette(canvas: HTMLCanvasElement) {
	const style = getComputedStyle(canvas);
	const token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
	return {
		grass: token("--surface-mint", "#eaf7f4"),
		grassLight: token("--surface-warm", "#fff8f2"),
		grassMid: "#ddebe4",
		shadow: "#c9dbd1",
		rail: token("--purple", "#7661d2"),
		railLight: token("--surface-lavender", "#f1efff"),
		railDark: token("--purple-ink", "#5f49b1"),
		railSide: "#a99bdc",
		railShadow: token("--purple-ink", "#5f49b1"),
		steel: token("--ink", "#232326"),
		steelMid: "#a79bb8",
		steelLight: "#d6cde4",
		leaf: "#a7bfb0",
		leafDark: "#7e9c8b",
		wood: "#b69579",
		cream: token("--surface-warm", "#fff8f2"),
		red: "#cc9687",
		gold: "#e4c78d",
		goldDark: "#b89860",
		blue: token("--surface-mint", "#eaf7f4"),
		pink: "#ead5dc",
		purple: token("--purple", "#7661d2"),
	};
}

type Palette = ReturnType<typeof scenePalette>;

// Alpha bounds keep the generated cutouts separate where they extend past the atlas grid.
const artworkRegions = {
	cart: [54, 58, 566, 590],
	table: [669, 174, 563, 459],
	trees: [35, 663, 591, 539],
	planter: [663, 728, 555, 460],
} as const;

function illustrationPainter(context: CanvasRenderingContext2D, scale: number, palette: Palette) {
	function rect(x: number, y: number, width: number, height: number, color: string) {
		context.fillStyle = color;
		context.beginPath();
		context.roundRect(x * scale, y * scale, width * scale, height * scale, Math.min(width / 2, height / 2, 1) * scale);
		context.fill();
	}

	function line(start: Point, end: Point, color: string, thickness = 0.7) {
		context.strokeStyle = color;
		context.lineWidth = thickness * scale;
		context.lineCap = "round";
		context.lineJoin = "round";
		context.beginPath();
		context.moveTo(start.x * scale, start.y * scale);
		context.lineTo(end.x * scale, end.y * scale);
		context.stroke();
	}

	function polygon(points: Point[], color: string) {
		context.fillStyle = color;
		context.beginPath();
		points.forEach((point, index) => {
			if (index === 0) context.moveTo(point.x * scale, point.y * scale);
			else context.lineTo(point.x * scale, point.y * scale);
		});
		context.closePath();
		context.fill();
	}

	function ellipse(x: number, y: number, radiusX: number, radiusY: number, color: string) {
		context.fillStyle = color;
		context.beginPath();
		context.ellipse(x * scale, y * scale, radiusX * scale, radiusY * scale, 0, 0, Math.PI * 2);
		context.fill();
	}

	function ring(x: number, y: number, radius: number, color: string, thickness = 0.7) {
		context.strokeStyle = color;
		context.lineWidth = thickness * scale;
		context.beginPath();
		context.arc(x * scale, y * scale, radius * scale, 0, Math.PI * 2);
		context.stroke();
	}

	return { rect, line, polygon, ellipse, ring, palette };
}

type Painter = ReturnType<typeof illustrationPainter>;

function tree(paint: Painter, x: number, y: number, size: number) {
	const palette = paint.palette;
	paint.ellipse(x, y + 1, size * 0.7, 1.5, palette.shadow);
	paint.line({ x, y }, { x, y: y - size * 1.4 }, palette.wood, 1);
	paint.ellipse(x - size * 0.24, y - size * 1.2, size * 0.55, size * 0.7, palette.leafDark);
	paint.ellipse(x + size * 0.2, y - size * 1.4, size * 0.6, size * 0.75, palette.leaf);
	paint.line({ x, y: y - 2 }, { x: x + size * 0.3, y: y - size }, palette.wood, 0.6);
}

function coasterStructure(paint: Painter, path: TrackPoint[], ground: number) {
	const palette = paint.palette;
	const first = path[0].x;
	const right = Math.max(...path.map((point) => point.x));
	for (let x = first + 8; x < right - 4; x += (right - first) / 7) {
		const trackY = Math.min(...path.filter((point) => Math.abs(point.x - x) < 2).map((point) => point.y));
		if (!Number.isFinite(trackY)) continue;
		paint.ellipse(x, ground + 5, 4, 1, palette.shadow);
		paint.rect(x - 1, trackY + 2, 3, ground - trackY + 3, palette.steelMid);
		paint.rect(x - 1, trackY + 2, 1, ground - trackY + 2, palette.steelLight);
		paint.rect(x - 3, ground + 2, 6, 2, palette.steel);
	}
	for (const offset of [-2, 2]) {
		for (let index = 1; index < path.length; index++) {
			paint.line({ x: path[index - 1].x, y: path[index - 1].y + offset + 1 },
				{ x: path[index].x, y: path[index].y + offset + 1 }, palette.railShadow);
			paint.line({ x: path[index - 1].x, y: path[index - 1].y + offset },
				{ x: path[index].x, y: path[index].y + offset }, offset < 0 ? palette.rail : palette.railSide);
		}
	}
	for (let distance = 0; distance < path[path.length - 1].distance; distance += 5) {
		const point = sampleTrack(path, distance);
		paint.line({ x: point.x, y: point.y - 2 }, { x: point.x, y: point.y + 2 }, palette.railDark);
		paint.rect(point.x, point.y - 2, 2, 1, palette.railLight);
	}
}

function coasterTrain(paint: Painter, path: TrackPoint[], seconds: number) {
	const palette = paint.palette;
	const length = path[path.length - 1].distance;
	const duration = length / 18;
	const phase = (seconds / duration + 0.15) % 1;
	const distance = (phase - 0.08 * Math.sin(phase * Math.PI * 2)) * length;
	for (let car = 5; car >= 0; car--) {
		const point = sampleTrack(path, distance - car * 5);
		const facing = Math.cos(point.angle) < 0 ? -1 : 1;
		const normal = { x: Math.sin(point.angle) * facing, y: -Math.cos(point.angle) * facing };
		const tangent = { x: Math.cos(point.angle) * facing, y: Math.sin(point.angle) * facing };
		const local = (x: number, y: number) => ({
			x: point.x + tangent.x * x + normal.x * y,
			y: point.y + tangent.y * x + normal.y * y,
		});
		paint.polygon([local(-2, 2), local(2, 2), local(2, 5), local(-2, 5)], palette.goldDark);
		paint.line(local(-2, 5), local(2, 5), palette.gold);
		paint.line(local(-1, 3), local(2, 3), palette.gold);
		paint.line(local(-2, 1), local(-1, 1), palette.steel);
		paint.line(local(1, 1), local(2, 1), palette.steel);
		const passenger = local(0, 6);
		paint.rect(passenger.x, passenger.y, 1, 1, car % 2 ? palette.red : palette.steelMid);
	}
}

function ferrisWheel(paint: Painter, x: number, ground: number, radius: number, seconds: number) {
	const palette = paint.palette;
	const centerY = ground - radius - 10;
	paint.ellipse(x, ground + 2, radius * 0.65, 1.6, palette.shadow);
	for (const side of [-1, 1]) {
		paint.line({ x: x + side * 2, y: centerY - 1 }, { x: x + side * radius * 0.48, y: ground }, palette.steelLight);
		paint.line({ x: x + side, y: centerY }, { x: x + side * radius * 0.42, y: ground }, palette.steelMid);
		paint.rect(x + side * radius * 0.45 - 3, ground, 7, 2, palette.steelLight);
	}
	paint.ellipse(x, centerY, radius - 1, radius - 1, palette.cream);
	paint.ring(x, centerY, radius, palette.rail, 1);
	paint.ring(x, centerY, radius - 2, palette.steelLight, 0.5);
	const cabins = [palette.railSide, palette.pink, palette.gold, palette.leaf, palette.railSide, palette.gold, palette.pink, palette.leaf];
	for (let index = 0; index < 8; index++) {
		const angle = index / 8 * Math.PI * 2 + seconds * 0.17;
		const edge = { x: x + Math.cos(angle) * radius, y: centerY + Math.sin(angle) * radius };
		paint.line({ x, y: centerY }, edge, index % 2 ? palette.steelMid : palette.steel);
		paint.line(edge, { x: edge.x, y: edge.y + 3 }, palette.steelMid);
		paint.ring(edge.x + 2.4, edge.y + 4, 1.5, cabins[index]);
		paint.rect(edge.x - 2.5, edge.y + 2, 5, 4, cabins[index]);
		paint.ellipse(edge.x, edge.y + 2, 2.5, 0.7, palette.cream);
	}
	paint.rect(x - 1, centerY - 1, 3, 3, palette.steel);
	paint.rect(x, centerY, 1, 1, palette.cream);
}

function carousel(paint: Painter, x: number, ground: number, seconds: number) {
	const palette = paint.palette;
	const top = ground - 31;
	paint.rect(x - 17, ground + 1, 34, 3, palette.shadow);
	paint.rect(x - 15, ground - 1, 30, 3, palette.wood);
	paint.rect(x - 17, ground - 2, 34, 2, palette.cream);
	paint.rect(x - 1, top + 5, 2, 24, palette.wood);
	for (let index = 0; index < 5; index++) {
		const angle = seconds * 0.7 + index / 5 * Math.PI * 2;
		const horseX = x + Math.sin(angle) * 12;
		const horseY = ground - 6 + Math.sin(angle * 2) * 1.5;
		paint.rect(horseX, top + 10, 1, 20, palette.goldDark);
		paint.rect(horseX - 2, horseY, 4, 2, index % 2 ? palette.cream : palette.red);
		paint.rect(horseX + 1, horseY - 1, 2, 2, palette.cream);
		paint.rect(horseX - 1, horseY + 2, 1, 2, palette.wood);
	}
	const peak = { x, y: top };
	for (let stripe = 0; stripe < 7; stripe++) {
		paint.polygon([peak, { x: x - 18 + stripe * 36 / 7, y: top + 11 },
			{ x: x - 18 + (stripe + 1) * 36 / 7, y: top + 11 }], stripe % 2 ? palette.cream : palette.rail);
	}
	paint.line({ x: x - 18, y: top + 11 }, { x: x + 18, y: top + 11 }, palette.railShadow);
	paint.rect(x, top - 3, 1, 4, palette.gold);
}

function kiosk(paint: Painter, x: number, ground: number) {
	const palette = paint.palette;
	paint.rect(x - 10, ground + 1, 22, 2, palette.shadow);
	paint.rect(x - 9, ground - 11, 19, 12, palette.cream);
	paint.rect(x - 6, ground - 8, 6, 6, palette.wood);
	paint.rect(x - 5, ground - 7, 3, 5, palette.steel);
	paint.rect(x + 3, ground - 8, 4, 9, palette.wood);
	paint.rect(x - 10, ground - 16, 21, 5, palette.cream);
	for (let stripe = 0; stripe < 4; stripe++) paint.rect(x - 9 + stripe * 6, ground - 16, 3, 4, palette.red);
	paint.rect(x - 5, ground - 20, 11, 3, palette.gold);
	paint.rect(x - 2, ground - 19, 5, 1, palette.cream);
}

function pendulum(paint: Painter, x: number, ground: number, seconds: number) {
	const palette = paint.palette;
	const pivot = { x, y: ground - 28 };
	paint.rect(x - 14, ground + 1, 29, 2, palette.shadow);
	for (const side of [-1, 1]) {
		paint.line(pivot, { x: x + side * 11, y: ground }, palette.steelMid);
		paint.line({ x: x + side, y: pivot.y }, { x: x + side * 12, y: ground }, palette.steelLight);
		paint.rect(x + side * 11 - 3, ground, 6, 2, palette.steelLight);
	}
	const angle = Math.sin(seconds * 1.35 + 0.8) * 0.9;
	const bottom = { x: x + Math.sin(angle) * 19, y: pivot.y + Math.cos(angle) * 19 };
	const edge = (side: number, lift: number) => ({
		x: bottom.x + Math.cos(angle) * side + Math.sin(angle) * lift,
		y: bottom.y - Math.sin(angle) * side + Math.cos(angle) * lift,
	});
	paint.line(pivot, edge(-6, -2), palette.steel);
	paint.line(pivot, edge(6, -2), palette.steel);
	paint.polygon([edge(-10, -7), edge(-7, 0), edge(0, 4), edge(7, 0), edge(10, -7), edge(5, -2), edge(-5, -2)], palette.red);
	paint.line(edge(-10, -7), edge(-6, -1), palette.gold);
	paint.line(edge(-6, -1), edge(0, 1), palette.gold);
	paint.line(edge(0, 1), edge(6, -1), palette.gold);
	paint.line(edge(6, -1), edge(10, -7), palette.gold);
}

function visitor(paint: Painter, x: number, y: number, color: string, phase: number) {
	const palette = paint.palette;
	paint.rect(x - 1, y, 4, 1, palette.shadow);
	paint.ellipse(x + 0.4, y - 5.4, 0.9, 1, palette.wood);
	paint.rect(x - 1, y - 4, 3, 3, color);
	const stride = Math.sin(phase) > 0 ? 1 : 0;
	paint.rect(x - 1, y - 1, 1, 1 + stride, palette.steelMid);
	paint.rect(x + 1, y - 1, 1, 2 - stride, palette.steelMid);
}

export function createParkScene(context: CanvasRenderingContext2D, width: number, height: number, artwork?: HTMLImageElement): (seconds: number) => void {
	const palette = scenePalette(context.canvas);
	const resolution = context.canvas.width / width;
	const scale = Math.min(1, height / 100);
	const sceneWidth = width / scale;
	const sceneHeight = height / scale;
	const ground = sceneHeight - 22;
	const compact = width < 300;
	const full = width >= 500;
	const coasterWidth = compact ? sceneWidth * 0.69 : Math.min(220, sceneWidth * 0.31);
	const coasterX = compact ? 3 : sceneWidth * 0.48 - coasterWidth / 2;
	const coasterHeight = compact ? Math.min(43, coasterWidth * 0.29) : 46;
	const path = coasterPath(coasterX, ground, coasterWidth, coasterHeight);
	const wheelRadius = compact ? Math.max(2, Math.min(19, sceneWidth * 0.085)) : 20;
	const wheelX = compact ? sceneWidth * 0.865 : sceneWidth * 0.83;
	const staticCanvas = context.canvas.ownerDocument.createElement("canvas");
	staticCanvas.width = context.canvas.width;
	staticCanvas.height = context.canvas.height;
	const staticContext = staticCanvas.getContext("2d");
	staticContext?.setTransform(resolution, 0, 0, resolution, 0, 0);
	const paint = illustrationPainter(context, scale, palette);
	let randomState = 72831;
	const random = () => {
		randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
		return randomState / 4294967296;
	};
	const ridge = (x: number) => sceneHeight - 40 + Math.sin(x / 62) * 2.5 + Math.sin(x / 117) * 2;

	function illustration(drawing: CanvasRenderingContext2D, kind: keyof typeof artworkRegions, x: number, baseline: number, size: number) {
		if (!artwork) return;
		const [sourceX, sourceY, sourceWidth, sourceHeight] = artworkRegions[kind];
		const drawnHeight = size * sourceHeight / sourceWidth;
		drawing.drawImage(artwork, sourceX, sourceY, sourceWidth, sourceHeight,
			(x - size / 2) * scale, (baseline - drawnHeight) * scale, size * scale, drawnHeight * scale);
	}

	function scenery(background: Painter, drawing: CanvasRenderingContext2D) {
		const edge = Array.from({ length: Math.ceil(sceneWidth / 3) + 1 }, (_, i) => ({ x: Math.min(i * 3, sceneWidth), y: ridge(i * 3) }));
		background.polygon([...edge, { x: sceneWidth, y: sceneHeight }, { x: 0, y: sceneHeight }], palette.grass);
		background.ellipse(sceneWidth * 0.49, ground + 14, sceneWidth * 0.6, 5, palette.grassLight);
		const trees = compact ? [[0.04, 4, 5], [0.97, 4, 6]] : [[0.035, 3, 9], [0.09, -2, 7], [0.225, -19, 5], [0.64, -19, 5], [0.75, -18, 5]];
		for (const [fraction, offset, size] of trees) {
			if (artwork) illustration(drawing, "trees", sceneWidth * fraction, ground + offset + 2, size * 3);
			else tree(background, sceneWidth * fraction, ground + offset, size);
		}
		if (full) {
			if (artwork) {
				illustration(drawing, "cart", sceneWidth * 0.27, ground + 5, 34);
				illustration(drawing, "table", sceneWidth * 0.94, ground + 12, 35);
			} else kiosk(background, sceneWidth * 0.27, ground + 4);
		}
		if (artwork && !compact) illustration(drawing, "planter", sceneWidth * 0.035, ground + 12, 22);
		coasterStructure(background, path, ground);
		const lamps = compact ? [0.74] : [0.215, 0.575, 0.88];
		for (const fraction of lamps) {
			const x = sceneWidth * fraction;
			background.line({ x, y: ground + 6 }, { x, y: ground + 19 }, palette.steelMid);
			background.ellipse(x, ground + 5, 1.4, 1.4, palette.gold);
		}
	}
	if (staticContext) scenery(illustrationPainter(staticContext, scale, palette), staticContext);
	const visitorColors = [palette.rail, palette.leafDark, palette.railSide, palette.pink, palette.goldDark, palette.wood];
	const count = compact ? 6 : Math.floor(sceneWidth / 40);
	const visitors = Array.from({ length: count }, (_, index) => ({
		x: (index + 0.4 + random() * 0.5) / count * sceneWidth,
		y: ground + 10 + random() * 10,
		speed: (index % 2 ? -1 : 1) * (0.6 + random() * 0.8),
		color: visitorColors[index % visitorColors.length],
	}));

	return (seconds: number) => {
		context.setTransform(resolution, 0, 0, resolution, 0, 0);
		context.clearRect(0, 0, width, height);
		if (staticContext) context.drawImage(staticCanvas, 0, 0, width, height);
		else scenery(paint, context);
		if (!compact) carousel(paint, sceneWidth * 0.15, ground - 2, seconds);
		if (full) pendulum(paint, sceneWidth * 0.69, ground - 2, seconds);
		ferrisWheel(paint, wheelX, ground, wheelRadius, seconds);
		coasterTrain(paint, path, seconds);
		for (const [index, person] of visitors.entries()) {
			const x = ((person.x + seconds * person.speed) % sceneWidth + sceneWidth) % sceneWidth;
			visitor(paint, x, person.y, person.color, seconds * 4 + index);
		}
	};
}
