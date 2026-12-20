import { coasterPath, sampleTrack } from "./coaster-track.js";

export const gardenTrack = coasterPath(1, 112, 364, 108);
const length = gardenTrack[gardenTrack.length - 1].distance;

export function carTransform(seconds: number, index: number) {
 const phase = (seconds / 18 + 0.27) % 1;
 const distance = (phase - 0.065 * Math.sin(phase * Math.PI * 2)) * length;
 const point = sampleTrack(gardenTrack, distance - index * 19);
 const facing = Math.cos(point.angle) < 0 ? -1 : 1;
 const tilt = Math.atan2(Math.sin(point.angle) * facing, Math.cos(point.angle) * facing);
 return `translate(${point.x} ${point.y}) rotate(${tilt * 180 / Math.PI}) scale(${facing} 1)`;
}

export function horseTransform(seconds: number, index: number) {
 const angle = seconds * 0.58 + index * Math.PI / 2 + 0.4;
 const depth = Math.cos(angle);
 const scale = 0.82 + 0.15 * depth;
 const x = 60 + 38 * Math.sin(angle);
 const y = 88 + 4 * depth + 2 * Math.sin(angle * 3);
 return { depth, transform: `translate(${x} ${y}) scale(${scale * depth} ${scale})` };
}
