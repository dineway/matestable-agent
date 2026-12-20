import { DINING_JOBS } from "@matestable/matie-contracts/dining/jobs";
import type { MealRequest } from "@matestable/matie-contracts/meal";

export type MealFormDraft = { city: string; query: string; goals: MealRequest["goals"]; budget: string; currency: string; budgetOccasion: MealRequest["budgetOccasion"]; partySize: number;
 mode: MealRequest["mode"]; constraints: MealRequest["constraints"]; language: MealRequest["language"]; chatId: string; requestId: string };
export const initialGoal: MealRequest["goals"][number] = { id: "main", jobId: "EVERYDAY_EASE", description: DINING_JOBS.EVERYDAY_EASE[2], successCriterion: DINING_JOBS.EVERYDAY_EASE[2], dimension: "functional", level: "primary", essential: true };
export const initialConstraint: MealRequest["constraints"][number] = { id: "need-1", description: "", kind: "other", hard: true, needsCurrentConfirmation: false };
export const initialMealDraft: MealFormDraft = { city: "", query: "", goals: [initialGoal], budget: "", currency: "AUD", budgetOccasion: "everyday", partySize: 1, mode: "everyday", constraints: [initialConstraint], language: "en", chatId: "", requestId: "" };
export const dimensionLabels = { functional: "Practical needs", emotional: "How I want to feel", social: "Company and connection", contextual: "Setting and circumstances", experiential: "The food experience" };
