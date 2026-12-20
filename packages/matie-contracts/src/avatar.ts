import { cmsImageSource } from "./media.ts";
export type MatieAvatar = { id?: string; src: string; alt?: string; width?: number; height?: number; spriteVersionNumber?: 1 | 2; libraryId?: string; uploadId?: string };
export type AvatarState = "idle" | "running-right" | "running-left" | "working" | "waiting" | "review" | "failed" | "waving";
export const DEFAULT_MATIE_AVATAR: MatieAvatar = { src: "/images/matie/avatar/bird/shadebird/spritesheet.webp", alt: "Shadebird", width: 1536, height: 1872, spriteVersionNumber: 1 };
// Frozen Taste transfers use the original default sprite address in their signed content.
export const archiveDefaultAvatarSource = "/images/matie/shadebird/spritesheet.webp";
export function isDefaultAvatarSource(src: string) {
 return src === DEFAULT_MATIE_AVATAR.src || src === archiveDefaultAvatarSource;
}
export function spriteVersion(width: unknown, height: unknown): 1 | 2 | null {
	return width === 1536 ? height === 1872 ? 1 : height === 2288 ? 2 : null : null;
}
export function matieAvatar(value?: unknown): MatieAvatar {
	if (!value || typeof value !== "object") return DEFAULT_MATIE_AVATAR;
	const stored = value as MatieAvatar;
	const image = { ...stored, src: cmsImageSource(stored) || (stored.src?.startsWith("blob:") ? stored.src : "") };
	if (typeof image.src !== "string" || !/^(\/(?!\/)|https?:\/\/|blob:)/.test(image.src) || image.src === "/images/matie/bird-preset.png") return DEFAULT_MATIE_AVATAR;
	image.src = image.src.replace(/^\/images\/matie\/(kopbit|shadebird)\//, "/images/matie/avatar/bird/$1/");
 const version = image.spriteVersionNumber === 1 || image.spriteVersionNumber === 2 ? image.spriteVersionNumber : spriteVersion(image.width, image.height);
	return { ...image, ...(version ? { spriteVersionNumber: version } : {}) };
}
export function avatarStyle(value?: unknown, state: AvatarState = "idle") {
	const image = matieAvatar(value), rows = image.spriteVersionNumber === 2 ? 11 : 9;
	const row = { idle: 0, "running-right": 1, "running-left": 2, working: 7, waiting: 6, review: 8, failed: 5, waving: 3 }[state];
	return { "--matie-sheet": `url(${JSON.stringify(image.src)})`, "--matie-rows": `${rows * 100}%`, "--matie-row": `${row / (rows - 1) * 100}%` };
}
