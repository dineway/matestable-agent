import { createHash } from "node:crypto";
import type { PersonalTasteSnapshot } from "./taste-store.ts";
import { selectCulinaryContext } from "../taste/context.ts";
import { asksForDiningAdvice } from "../taste/recall.ts";

export function personalTasteHash(snapshot: PersonalTasteSnapshot) {
	const records = snapshot.memories.map(memory => [memory.id, memory.version, memory.deleted_at]).sort(([a], [b]) => String(a).localeCompare(String(b)));
	const dismissals = snapshot.consolidation?.dismissals.map(item => item.id) ?? [];
	// Rebuilding a tentative index does not change owner evidence; rejecting an interpretation does.
	return createHash("sha256").update(JSON.stringify(dismissals.length ? [records, dismissals] : records)).digest("hex");
}

/** Raw X profiles, persona scaffolds, old summaries and source biographies never enter model context. */
export function culinaryContext(snapshot: PersonalTasteSnapshot, query: string, options: { recent?: string[]; profile?: boolean } = {}) {
 return selectCulinaryContext(snapshot.memories, query, { ...options, profile: options.profile ?? asksForDiningAdvice(query, options.recent), connections: snapshot.consolidation?.connections ?? [] });
}
