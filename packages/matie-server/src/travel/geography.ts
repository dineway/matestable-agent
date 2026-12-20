import { ApiError } from "@matestable/matie-contracts/errors";
import type { Coordinates, Transport, TravelRoute, TravelWeather } from "@matestable/matie-contracts/travel/types";
import type { JourneySources } from "./journey.ts";

const USER_AGENT = "MatieTravel/1.0 (https://matestable.com/contact/)";
const weatherSource = "https://api.met.no/weatherapi/locationforecast/2.0/";

async function responseJson(response: Response) {
	if (!response.ok) throw new Error(`Geography provider returned ${response.status}`);
	const reader = response.body?.getReader();
	if (!reader) throw new Error("Geography provider returned no body");
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > 2_000_000) throw new Error("Geography response is too large");
			chunks.push(value);
		}
	} finally { await reader.cancel().catch(() => {}); }
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export type GeographyCache = <T>(key: string, ttl: number | ((value: T) => number), read: () => Promise<T>, now: Date) => Promise<T>;
export function validCoordinates(value: unknown): value is Coordinates {
 return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;
}
export function geographySources(options: { routeUrl?: string; routeTimeoutMs?: number; fetch?: typeof fetch; now?: () => Date; cache?: GeographyCache; signal?: AbortSignal } = {}): JourneySources {
 const cache: GeographyCache = options.cache ?? ((_key, _ttl, read) => read());
	const transport = options.fetch ?? fetch, now = options.now ?? (() => new Date());
	async function read(url: URL, timeout: number) {
		const signal = AbortSignal.any([AbortSignal.timeout(timeout), ...(options.signal ? [options.signal] : [])]);
		for (let attempt = 0; ; attempt++) {
			try { return await transport(url, { headers: { "User-Agent": USER_AGENT }, redirect: "manual", signal }); }
			catch (error) { if (attempt >= 1 || signal.aborted) throw error; }
		}
	}
	const routeBase = options.routeUrl || "https://valhalla1.openstreetmap.de";
	const routeOrigin = new URL(routeBase);
	if (routeOrigin.protocol !== "https:" || routeOrigin.username || routeOrigin.password) throw new Error("Use an HTTPS Valhalla service URL");
	return {
		async route(from: Coordinates, to: Coordinates, mode: Transport, via: Coordinates[] = []): Promise<TravelRoute> {
			const points = [from, ...via, to];
			if (!points.every(validCoordinates)) throw new ApiError(409, "TRAVEL_COORDINATES_INVALID", "A location on this route is unavailable.");
			const locations = points.map(([lon, lat]) => ({ lon: Number(lon.toFixed(5)), lat: Number(lat.toFixed(5)) }));
			try {
				return await cache(`route:${routeBase}:${mode}:${JSON.stringify(locations)}`, 7 * 86_400_000, async () => {
					const payload = { locations, costing: mode === "walking" ? "pedestrian" : mode === "cycling" ? "bicycle" : "auto", format: "osrm", shape_format: "geojson", units: "kilometers" };
					const url = new URL("route", `${routeOrigin.href.replace(/\/$/, "")}/`);
					url.searchParams.set("json", JSON.stringify(payload));
					const result = await responseJson(await read(url, options.routeTimeoutMs ?? 15_000));
					const route = result.routes?.[0], line = route?.geometry?.coordinates;
					if (!Array.isArray(line) || line.length < 2 || !line.every(validCoordinates) || !Number.isFinite(route.distance) || route.distance < 0)
						throw new Error("No valid route geometry returned");
					return { coordinates: line, distanceKm: route.distance / 1000, transport: mode, source: routeOrigin.origin, fetchedAt: now().toISOString() };
				}, now());
			} catch (error) {
				console.warn("[matie-travel] Route preparation failed", { name: error instanceof Error ? error.name : "UnknownError", message: error instanceof Error ? error.message : "Unknown failure" });
				throw new ApiError(503, "TRAVEL_ROUTING_UNAVAILABLE", "A real route could not be prepared. Nothing has been spent; please try again later.");
			}
		},
		async weather(coordinates: Coordinates, at: string): Promise<TravelWeather | null> {
			try {
				const lon = Number(coordinates[0].toFixed(3)), lat = Number(coordinates[1].toFixed(3));
				const cached = await cache(`weather-v2:${lat}:${lon}`, (value: { expires: string | null }) => {
					const expires = Date.parse(value.expires ?? "");
					return Number.isFinite(expires) ? Math.max(0, expires - now().getTime()) : 3_600_000;
				}, async () => {
					const url = new URL("compact", weatherSource);
					url.searchParams.set("lat", String(lat)); url.searchParams.set("lon", String(lon));
					const response = await read(url, 3_000);
					return { data: await responseJson(response), expires: response.headers.get("expires") };
				}, now());
				const data = cached.data, target = Date.parse(at);
				const point = data.properties?.timeseries?.filter((point: any) => Number.isFinite(Date.parse(point.time)))
					.sort((a: any, b: any) => Math.abs(Date.parse(a.time) - target) - Math.abs(Date.parse(b.time) - target))[0];
				if (!point || Math.abs(Date.parse(point.time) - target) > 6 * 3_600_000) return null;
				const instant = point.data?.instant?.details, next = point.data?.next_1_hours ?? point.data?.next_6_hours;
				if (!Number.isFinite(instant?.air_temperature) || typeof next?.summary?.symbol_code !== "string") return null;
				return { temperature: instant.air_temperature, windSpeed: instant.wind_speed ?? 0, precipitation: next.details?.precipitation_amount ?? 0,
					summary: next.summary.symbol_code.replace(/_(day|night|polartwilight)$/, "").replaceAll("_", " "), forecastAt: point.time,
					fetchedAt: data.properties.meta.updated_at, source: weatherSource };
			} catch { return null; }
		},
	};
}
