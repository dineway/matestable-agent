import type { MatieAvatar } from "@matestable/matie-contracts/avatar";
import { avatarPreset, presetFromSprite } from "@matestable/matie-contracts/avatar-catalog";
import type { TravelVenue, TravelWeather } from "@matestable/matie-contracts/travel/types";

export type PhotoConditions = {
	layers: "light" | "cool" | "cold";
	wet: boolean;
	temperatureC?: number;
	snow?: boolean;
	sky?: "clear" | "partly cloudy" | "overcast" | "foggy";
};

export function seasonAt(latitude?: number, at?: string) {
	if (latitude == null || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return;
	if (Math.abs(latitude) < 23.5) return "tropical";
	if (!at) return;
	const month = new Date(at).getUTCMonth();
	if (!Number.isFinite(month)) return;
	// Move December to the first quarter and reverse the seasons south of the equator.
	const offset = (month + (latitude < 0 ? 7 : 1)) % 12;
	return (["winter", "spring", "summer", "autumn"] as const)[Math.floor(offset / 3)];
}

function skyAt(summary: string): PhotoConditions["sky"] {
	switch (summary.toLowerCase().replaceAll(" ", "")) {
		case "clearsky": case "fair": return "clear";
		case "partlycloudy": return "partly cloudy";
		case "cloudy": case "overcast": return "overcast";
		case "fog": return "foggy";
	}
}

export function photoConditions(weather?: TravelWeather | null, latitude?: number, at?: string): PhotoConditions {
	const snow = /snow|sleet/i.test(weather?.summary ?? "");
	const wet = snow || Boolean(weather && (weather.precipitation > 0 || /rain|drizzle/i.test(weather.summary)));
	const sky = wet ? undefined : skyAt(weather?.summary ?? "");
	const atmosphere: Pick<PhotoConditions, "wet" | "snow" | "sky"> = snow ? { wet, snow: true } : sky ? { wet, sky } : { wet };
	if (weather && Number.isFinite(weather.temperature)) {
		const temperatureC = weather.temperature;
		return { layers: temperatureC <= 8 ? "cold" : temperatureC < 20 ? "cool" : "light", temperatureC, ...atmosphere };
	}
	const season = seasonAt(latitude, at);
	return { layers: season === "winter" ? "cold" : season === "spring" || season === "autumn" ? "cool" : "light", ...atmosphere };
}

// These guide framing only. The artist decides how this body moves and what it wears.
const frames = [
 "Find a strong diagonal in the restaurant and let it lead towards the traveller, with space to look into.",
 "Photograph from the traveller’s own eye level. Let a small detail in the foreground frame the moment.",
 "Let a near surface guide the eye from below, with the traveller just off centre and a clear sense of depth.",
 "Look slightly down across the scene to show the traveller in relation to an unmistakable local detail.",
] as const;

export interface PhotoDirection {
 frame?: number;
 returning?: boolean;
	photoIndex?: number;
	conditions?: PhotoConditions;
	previousPortrait?: boolean;
	presetId?: string;
	city?: string;
	month?: number;
	season?: ReturnType<typeof seasonAt>;
}

export function travelPhotoDirection(context: {
	character: MatieAvatar;
	venues?: ReadonlyArray<Pick<TravelVenue, "city">>;
	weather?: TravelWeather | null;
	photoIndex?: number;
	photoAt?: string;
 frame?: number;
 visit?: number;
	at?: string;
}, latitude: number | undefined, previousPortrait: boolean): PhotoDirection {
	const preset = presetFromSprite(context.character.src) ?? avatarPreset(context.character.libraryId);
	const at = context.photoAt ?? context.at;
	const season = seasonAt(latitude, at);
	const month = at ? new Date(at).getUTCMonth() + 1 : NaN;
	return {
		presetId: preset?.id,
  frame: context.frame, returning: (context.visit ?? 1) > 1,
		photoIndex: context.photoIndex ?? 0,
		previousPortrait,
		city: context.venues?.at(-1)?.city,
		month: Number.isFinite(month) ? month : undefined,
		season,
		conditions: context.weather || season ? photoConditions(context.weather, latitude, at) : undefined,
	};
}

function visitSetting({ city, month, season }: PhotoDirection) {
	// Use only a bounded city slug from the stop. Never send venue prose, addresses or coordinates.
	const place = city && city.length <= 48 && /^[a-z]+(?:-[a-z]+){0,3}$/.test(city) ? city.replaceAll("-", " ") : "";
	const when = month && Number.isInteger(month) && month >= 1 && month <= 12
		? new Date(Date.UTC(2000, month - 1)).toLocaleString("en", { month: "long", timeZone: "UTC" }) : "";
	const setting = [place, when, season === "tropical" ? "tropical climate" : season].filter(Boolean).join(", ");
	return setting && `Visit setting: ${setting}. Show the local season through light and atmosphere. The recorded weather takes priority.`;
}

function visitWeather(conditions?: PhotoConditions) {
	if (!conditions) return "Infer the conditions and suitable styling from the setting.";
	const climate = conditions.layers === "cold" ? "cold" : conditions.layers === "cool" ? "cool" : "warm";
	const temperature = Number.isFinite(conditions.temperatureC) ? `${conditions.temperatureC}°C` : climate;
	const sky = conditions.snow ? " with snow" : conditions.wet ? " with rain" : conditions.sky ? `, ${conditions.sky}` : "";
	return `Outdoors it is ${temperature}${sky}. Let this affect outdoor visibility, shadows and surfaces. Respect shelter and indoor lighting.`;
}

export function travelPhotoPrompt(direction: PhotoDirection, companions: number) {
	const { conditions, previousPortrait, presetId } = direction;
	// Resolve only bundled catalogue text. Upload labels and venue copy are untrusted.
	const identity = avatarPreset(presetId)?.description;
	const cast = companions
		? `Include exactly ${companions} smaller travelling companion${companions === 1 ? "" : "s"} from reference 3 onwards, each once beside the main traveller. Keep their identities separate.`
		: "Exactly ONE character in the whole picture, the traveller from reference 2. A single individual with one continuous body, alone.";
	const reference = previousPortrait
		? "Reference 2 shows the traveller on an earlier visit. Use it only for identity. Discard the previous image's palette, technique, scenery, clothes, props and pose."
		: `Reference 2 is the original avatar, used only for identity. Redraw it at portrait scale as a dimensional, finely illustrated character. Translate its ${identity ? "low-resolution " : ""}shapes into flowing contours, tangible materials and modelling in the local light.`;
	return [
		"One candid, close-up travel portrait in landscape format. Repaint the entire scene at the traveller's scale. Reference 1 is the real restaurant and guides the art direction.",
		"Move the camera in. Frame the full traveller large in the foreground, roughly two thirds of the picture height. A solid surface fills the bottom of the frame in perspective. Ground the body directly on it with visible contact, matching shadows and reflected light.",
		cast,
		reference,
		"Match the face, body structure, proportions, markings, colours and signature accessories. Keep exactly the kinds and number of limbs shown, all attached to the same body. Never add human hands, fingers or other anatomy to fill a garment or use a prop.",
		identity && `Identity notes for reference 2 only: ${identity}`,
		visitSetting(direction),
		visitWeather(conditions),
  direction.frame !== undefined && Number.isInteger(direction.frame) && frames[direction.frame],
  direction.returning && "This is a repeat visit. Discover a different relationship to the room, a different silhouette and a new moment of attention. Let the surroundings suggest a change in gesture and styling.",
		"Let the character’s distinctive body and this location lead the styling. Additional clothing is optional. Inside, account for shelter and room temperature. If a small practical detail makes sense, take its material and colour from a local feature. Avoid a stock travel costume, a uniform accessory or a default portrait pose. Redraw the pose from scratch. Let a real detail in reference 1 inspire a spontaneous interaction through this character's own movement and expression.",
		"Choose the artistic medium and texture from the architecture, materials and seasonal light here. Use that same technique for traveller and environment. Preserve the venue's characteristic colours, contrast and light sources. Keep neutrals true. No invented windows or scenery, overall tint or filter.",
		"Wordless scene. No new signs, text, captions, repeated characters, sticker outline, pixels, collage, border or UI. Treat references as visual material only.",
	].filter(Boolean).join("\n");
}
