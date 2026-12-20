import {avatarPreset} from "@matestable/matie-contracts/avatar-catalog";
import { z } from "zod";
import { onboardChoiceSchema } from "@matestable/matie-contracts/onboarding";
import type { PersonalTasteStore } from "../personal/taste-store.ts";

const answer = z.string().trim().min(1).max(500);
const answers = z.array(answer).max(4).default([]);
const cuisinesAndDrinks = z.object({
 field: z.enum(["cuisines:cuisines", "cuisines:dishes", "cuisines:coffee", "cuisines:drinks", "cuisines:pairings"]),
 text: answer,
}).strict();
export const firstTasteInput = z.object({
  evidence: z.array(answer).max(5).default([]),
  occasions: answers,
  flavours: answers,
  craft: answers,
  cuisinesAndDrinks: z.array(cuisinesAndDrinks).max(4).default([]),
  limits: z.array(answer).max(3).default([]),
  exploreNext: answers,
  boundaries: z.string().trim().max(1000).default(""),
 }).strict();
export const accountSignIn = z.discriminatedUnion("method", [
 z.object({ method: z.literal("email"), email: z.email() }).strict(),
 z.object({ method: z.literal("x"), email: z.email().optional() }).strict(),
]);
export type AccountSignIn = z.infer<typeof accountSignIn>;

export const guidedInputs = z.object({
 city: z.string().regex(/^[a-z0-9][a-z0-9-]{1,99}$/),
 name: z.string().trim().min(1).max(60).default("Matie"),
 avatar:z.string().max(100).refine(id=>Boolean(avatarPreset(id))).optional(),
 choice: onboardChoiceSchema,
 taste: firstTasteInput.prefault({}),
 account: z.union([accountSignIn, z.object({ email: z.email() }).strict().transform(({email}) => ({method: "email" as const, email}))]).optional(),
}).strict().refine(value => value.choice.playground === "self-hosted" ? !value.account : Boolean(value.account),
 "Supply the selected sign-in method for an official or connected Playground.");

export async function saveGuidedTaste(store: PersonalTasteStore, taste: z.infer<typeof guidedInputs>["taste"]) {
 const memories = [
  ...[...new Set(taste.occasions)].map(text => ({ category: "Dining occasions", fieldKey: "occasions:rules", text, basis: "statement" })),
  ...[...new Set(taste.flavours)].map(text => ({ category: "Food & flavour", text, basis: "statement" })),
  ...[...new Set(taste.craft)].map(text => ({ category: "Ingredients & techniques", fieldKey: "craft:understanding", text, basis: "statement" })),
  ...[...new Map(taste.cuisinesAndDrinks.map(entry => [entry.field + "\n" + entry.text, entry])).values()].map(({ field, text }) => ({
   category: "Cuisines & drinks", fieldKey: field, text, basis: "statement",
  })),
  ...[...new Set(taste.exploreNext)].map(text => ({ category: "Exploration goals", fieldKey: "exploration:goals", text, basis: "statement" })),
  ...[...new Set(taste.limits)].map(text => ({ category: "Dietary boundaries", fieldKey: "constraints:judgments", text, basis: "statement" })),
  ...(taste.boundaries ? [{ category: "Dietary boundaries", text: taste.boundaries, basis: "statement", fieldKey: "constraints:dietary" }] : []),
 ];
 if (!memories.length) return false;
 await store.remember({
  reference: "owner:guided-onboarding", kind: "owner", title: "My first Taste answers",
  text: [...new Set([...taste.evidence, ...memories.map(memory => memory.text)])].join("\n"), direct: true,
 }, memories);
 return true;
}
