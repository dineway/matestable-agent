/** CMS-normalized local media keeps its storage key in meta instead of src.
 * Use the native public file route, which resolves both local and remote storage. */
export function cmsImageSource(value: unknown): string | null {
	if (!value || typeof value !== "object") return null;
	const image = value as Record<string, unknown>;
	if (typeof image.src === "string" && /^(https?:\/\/|\/(?!\/))/.test(image.src) && !/[\\\u0000-\u0020]/.test(image.src)) return image.src;
	const meta = image.meta && typeof image.meta === "object" ? image.meta as Record<string, unknown> : {};
	const key = typeof meta.storageKey === "string" ? meta.storageKey : "";
	if (!key || key.split("/").some(segment => !segment || segment === "." || segment === ".." || !/^[A-Za-z0-9._-]+$/.test(segment))) return null;
	return `/_dineway/api/media/file/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function restaurantScene(photos: unknown[]): { src: string; alt: string } | undefined {
	let landscape: { src: string; alt: string } | undefined;
	for (const photo of photos) {
		if (!photo || typeof photo !== "object") continue;
		const { width, height, alt, caption } = photo as Record<string, unknown>;
		const src = cmsImageSource(photo);
		if (!src || !/^(https:\/\/media\.matestable\.com\/|\/_dineway\/api\/media\/file\/)/.test(src)) continue;
		const description = [alt, caption].filter(value => typeof value === "string").join(" ");
		if (/\b(menu|plated|dish|close[- ]?up|logo|portrait)\b/i.test(description)) continue;
		const image = { src, alt: typeof alt === "string" ? alt : "" };
		if (/\b(interior|exterior|dining (room|area)|terrace|storefront|facade|patio)\b/i.test(description)) return image;
		if (typeof width === "number" && typeof height === "number" && height >= 256 && width >= height * 1.25) landscape ??= image;
	}
	return landscape;
}
