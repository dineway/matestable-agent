import { z } from "zod";
import { DINING_JOBS } from "./dining/jobs.js";
import { culinaryContextSchema } from "./culinary-context.ts";

export const mealDimensions = ["functional", "emotional", "social", "contextual", "experiential"] as const;
const short = z.string().trim().min(1).max(300), id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const jobIds: [string, ...string[]] = ["OTHER_SPECIFIED", ...Object.keys(DINING_JOBS)];
export const mealRequestSchema = z.object({
	city: z.string().regex(/^[a-z0-9-]{1,80}$/), query: z.string().trim().max(120).default(""), offset: z.number().int().min(0).max(5000).default(0),
	venueIds: z.array(id).max(4).default([]), mode: z.enum(["everyday", "revisit", "explore"]).default("everyday"),
	budgetOccasion: z.enum(["everyday", "treat", "celebration"]).default("everyday"),
	goals: z.array(z.object({ id, jobId: z.enum(jobIds), description: short, successCriterion: short,
		dimension: z.enum(mealDimensions), level: z.enum(["primary", "secondary", "tertiary"]), essential: z.boolean().default(false) }).strict()).min(1).max(6),
	budget: z.object({ maxPerPerson: z.number().positive().max(1_000_000), currency: z.string().regex(/^[A-Z]{3}$/), hard: z.boolean().default(true) }).strict().optional(),
	partySize: z.number().int().min(1).max(30).default(1),
	constraints: z.array(z.object({ id, description: short, kind: z.enum(["dietary", "availability", "travel", "accessibility", "experience", "other"]),
		hard: z.boolean().default(true), needsCurrentConfirmation: z.boolean().default(false) }).strict()).max(8).default([]),
	language: z.enum(["en", "zh"]).default("en"),
}).strict().superRefine((meal, context) => {
	if (meal.goals.filter(goal => goal.level === "primary").length !== 1) context.addIssue({ code: "custom", message: "Choose one primary dining goal.", path: ["goals"] });
	if (new Set(meal.goals.map(goal => goal.id)).size !== meal.goals.length || new Set(meal.constraints.map(item => item.id)).size !== meal.constraints.length || new Set(meal.venueIds).size !== meal.venueIds.length)
		context.addIssue({ code: "custom", message: "Use distinct goal, constraint and restaurant identifiers." });
});
export type MealRequest = z.output<typeof mealRequestSchema>;
export const mealPrompt = (meal: MealRequest) => `${meal.goals.find(goal => goal.level === "primary")!.description} · ${meal.city}${meal.query ? ` · ${meal.query}` : ""}`;
export const mealRequirementSchema = z.object({ id: z.string(), description: z.string(), successCriterion: z.string(), essential: z.boolean(), currentConfirmation: z.boolean(), origin: z.enum(["meal", "taste"]) });
export type MealRequirement = z.infer<typeof mealRequirementSchema>;
const reference = z.object({ sourceId: z.string().max(240), quote: z.string().trim().min(1).max(1200) }).strict();
const claim = z.object({ text: z.string().trim().min(1).max(500), evidence: z.array(reference).min(1).max(4) }).strict();
export const mealJudgmentSchema = z.object({
	candidates: z.array(z.object({ venueId: id,
		checks: z.array(z.object({ requirementId: z.string().max(200), state: z.enum(["supported", "conflict", "unknown"]), explanation: z.string().trim().max(300), evidence: z.array(reference).max(4) }).strict()).max(40),
		fit: claim.nullable(), repeatUsefulness: claim.nullable(), learning: claim.nullable(),
		tasteIds: z.array(z.string().max(140)).max(12),
		differentiator: z.object({ ...claim.shape, opposite: short, inversion: z.enum(["pass", "weak", "fail"]), rationale: short }).strict().nullable(),
	}).strict()).max(4),
	ranking: z.array(id).max(4),
	comparisons: z.array(z.object({ venueId: id, alternativeId: id, ...claim.shape }).strict()).max(6),
}).strict();
export type MealJudgment = z.output<typeof mealJudgmentSchema>;
export const mealSourceSchema = z.object({ id: z.string(), venueId: z.string(), text: z.string(), url: z.string().nullable(), revision: z.string().nullable(), scope: z.string(), title: z.string() });
export type MealSource = z.infer<typeof mealSourceSchema>;
export const mealDecisionSchema = z.object({ request: mealRequestSchema, retrievedAt: z.string(), assessedAt: z.string(), tasteHash: z.string(), tasteContext: culinaryContextSchema.optional(), sources: z.array(mealSourceSchema),
 requirements: z.array(mealRequirementSchema), nextOffset: z.number().nullable(), coverage: z.string(),
 choices: z.array(mealJudgmentSchema.shape.candidates.element.extend({ name: z.string(), url: z.string().nullable(), ready: z.boolean(), unknowns: z.array(z.string()), conflicts: z.array(z.string()) })),
 comparisons: mealJudgmentSchema.shape.comparisons });
export type MealDecision = z.infer<typeof mealDecisionSchema>;
