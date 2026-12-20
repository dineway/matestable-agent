import {avatarPreset} from "@matestable/matie-contracts/avatar-catalog";
import { z } from "zod";
import { firstTasteInput, firstTasteNotes, onboardChoiceSchema } from "@matestable/matie-contracts/onboarding";
import type { PersonalTasteStore } from "../personal/taste-store.ts";

export { firstTasteInput };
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
 const memories = firstTasteNotes(taste);
 if (!memories.length) return false;
 await store.remember({
  reference: "owner:guided-onboarding", kind: "owner", title: "My first Taste answers",
  text: [...new Set([...taste.evidence, ...memories.map(memory => memory.text)])].join("\n"), direct: true,
 }, memories);
 return true;
}
