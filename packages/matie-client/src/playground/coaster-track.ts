type Point = { x: number; y: number };
export type TrackPoint = Point & { distance: number };

export function coasterPath(x: number, ground: number, width: number, height: number): TrackPoint[] {
	const controls = [
		[0.025, 0.73], [0.09, 0.67], [0.27, 0.65], [0.43, 0.36],
		[0.59, 0.08], [0.66, 0.1], [0.73, 0.37], [0.82, 0.7],
		[0.96, 0.73], [0.99, 0.81], [0.93, 0.85], [0.81, 0.82],
		[0.68, 0.6], [0.61, 0.62], [0.48, 0.91], [0.39, 0.86],
		[0.29, 0.71], [0.19, 0.94], [0.07, 0.94], [0.025, 0.85],
	].map(([pointX, pointY]) => ({ x: x + pointX * width, y: ground - height + pointY * height }));
	const path: TrackPoint[] = [];
	let distance = 0;
	for (let index = 0; index < controls.length; index++) {
		const previous = controls[(index - 1 + controls.length) % controls.length];
		const start = controls[index];
		const end = controls[(index + 1) % controls.length];
		const next = controls[(index + 2) % controls.length];
		const steps = Math.max(5, Math.ceil(Math.hypot(end.x - start.x, end.y - start.y) * 1.5));
		for (let step = 0; step < steps; step++) {
			const t = step / steps;
			const coordinate = (key: "x" | "y") => 0.5 * (
				2 * start[key] + (-previous[key] + end[key]) * t
				+ (2 * previous[key] - 5 * start[key] + 4 * end[key] - next[key]) * t * t
				+ (-previous[key] + 3 * start[key] - 3 * end[key] + next[key]) * t * t * t
			);
			const point = { x: coordinate("x"), y: coordinate("y"), distance: 0 };
			const last = path[path.length - 1];
			if (last) distance += Math.hypot(point.x - last.x, point.y - last.y);
			point.distance = distance;
			path.push(point);
		}
	}
	const last = path[path.length - 1];
	distance += Math.hypot(path[0].x - last.x, path[0].y - last.y);
	path.push({ ...path[0], distance });
	return path;
}

export function sampleTrack(path: TrackPoint[], distance: number) {
	const length = path[path.length - 1].distance;
	const position = ((distance % length) + length) % length;
	let low = 0;
	let high = path.length - 1;
	while (high - low > 1) {
		const middle = (low + high) >> 1;
		if (path[middle].distance <= position) low = middle;
		else high = middle;
	}
	const start = path[low];
	const end = path[high];
	const fraction = (position - start.distance) / (end.distance - start.distance);
	return {
		x: start.x + (end.x - start.x) * fraction,
		y: start.y + (end.y - start.y) * fraction,
		angle: Math.atan2(end.y - start.y, end.x - start.x),
	};
}
