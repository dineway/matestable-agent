import type { MatieAvatar } from "../avatar.ts";
import type { TravelRules } from "./catalog.ts";
export type TripKind = "ordinary" | "expedition";
export type TripStage = "outbound" | "exploring" | "returning" | "completed" | "exhausted";
export type RewardKind = "diary" | "photo" | "postcard" | "specialty" | "collectible" | "lucky-item";
export type Transport = "walking" | "cycling" | "driving";
export type Coordinates = [longitude: number, latitude: number];

export interface TravelVenue {
 source?: { revision: string | null; retrievedAt: string; recommendations: Array<{ id: string; revision: string }> };
	id: string;
	name: string;
	href: string;
	city: string;
	cityName: string;
	coordinates: Coordinates;
	address: string;
	description: string;
	cuisine: string;
	rating: number | null;
	image: { src: string; alt: string } | null;
	sceneImage?: { src: string; alt: string };
	recommendations: Array<{ author: string; text: string; href: string }>;
	specialties: string[];
}

export interface TravelWeather {
	temperature: number;
	summary: string;
	precipitation: number;
	windSpeed: number;
	forecastAt: string;
	fetchedAt: string;
	source: string;
}

export interface TravelRoute {
	coordinates: Coordinates[];
	distanceKm: number;
	transport: Transport;
	source: string;
	fetchedAt: string;
}

export interface TravelRange {
 budget: number;
 places: number;
 newPlaces: number;
}
export interface TravelOptions {
 snack?: string;
 ranges: Record<string, TravelRange[]>;
 photosAvailable: boolean;
}

export interface TravelStop {
 takeawayDish?: string;
 visit?: number;
 matchedWish?: string;
 moment?: string;
	venue: TravelVenue;
	route: TravelRoute;
	arrivalAt: string;
	leaveAt: string;
	weather: TravelWeather | null;
	activity: string;
}

export interface TravelPlan {
 completionCoins?: number;
 photosAvailable?: boolean;
	home: { coordinates: Coordinates; city: string; cityName: string };
	stops: TravelStop[];
	returnRoute: TravelRoute;
	departedAt: string;
	returningAt: string;
	returnsAt: string;
	personality: string;
	name: string;
	character: MatieAvatar | null;
	startingStamina: number;
	growth?: { courage: number; resourcefulness: number };
}

export interface TravelBag {
 followUp?: { venueId: string; mode: "again" | "similar" | "takeaway" };
	kind: TripKind;
	food: number;
	budget: number;
	luckyItem: string;
	wish: string;
	theme: string;
}

export interface TravelEvent {
	id: string;
	tripId?: string;
	kind: "invitation" | "story" | "weather" | "companion" | "encounter";
	title: string;
	text: string;
	at: string;
	venueId: string;
	companion?: { name: string; virtual: boolean; place?: string; image?: MatieAvatar | null };
}

export interface TravelReward {
 processing?: import("./media.ts").GameMediaProgress;
 diaryPreview?: { portrait?: { dish?: string }; city?: string; cityName?: string; motif?: import("./keepsakes.ts").TravelMotif; visit?: number; venueImage: TravelVenue["image"]; character: MatieAvatar | null };
	id: string;
	kind: RewardKind;
	title: string;
	text: string;
	tripId: string | null;
	venueId: string | null;
	venueName?: string;
	venueHref?: string;
	itemId: string | null;
	rarity: "ordinary" | "rare";
	status: "ready" | "pending" | "failed";
	image: { src: string; alt: string } | null;
	createdAt: string;
}

export interface TravelTrip {
	rules?: TravelRules;
	engineVersion?: string;
	id: string;
	kind: TripKind;
	stage: TripStage;
	bag: TravelBag;
	plan: TravelPlan;
	completedAt: string | null;
	stamina: number;
	events: TravelEvent[];
	progress: number;
	currentStop: number;
	visitedStops: number;
}

export interface TravelDiaryEntry { trip: TravelTrip; rewards: TravelReward[]; serverTime: string }

export interface TravelState {
	rules?: TravelRules;
	owner: boolean;
	name: string;
	city: string | null;
	cityName: string | null;
	status: "at-home" | "away" | "returning";
	coins?: number;
	dailySupplies?: { amount: number; receivedToday: boolean };
	growth?: { fitness: number; courage: number; resourcefulness: number; trips: number };
	expeditionUnlocked?: boolean;
	ownedItems?: string[];
	activeTrip?: TravelTrip | null;
	history?: Array<{ id: string; kind: TripKind; departedAt: string; completedAt: string; place?: string; thumbnail?: TravelVenue["image"] }>;
	recentEvents?: TravelEvent[];
	rewards: TravelReward[];
	rewardCursor?: string | null;
	unavailableReason?: string;
	suggestedWish?: string;
	serverTime: string;
}
