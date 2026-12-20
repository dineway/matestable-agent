import { createHash } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { categoryCabinet } from "@matestable/matie-contracts/taste-cabinets";
import { memoryField } from "@matestable/matie-contracts/taste-fields";
import { CULINARY_CONTEXT_VERSION, culinaryContextSchema, type CulinaryRecord } from "@matestable/matie-contracts/culinary-context";
import type { ConsolidatedTaste } from "@matestable/matie-contracts/taste-consolidation";
import { selectTasteRecall, recallEvidence } from "./recall.ts";
import { selectConsolidationContext } from "./consolidation.ts";

export type CulinaryMemory = { id: string; version: number; text: string; category: string; field_key?: string | null; source_id: string;
 basis: string; updated_at: string; deleted_at?: string | null; corrected?: number; publicFallback?: boolean };
const eligible = (record: CulinaryMemory) => Boolean(categoryCabinet[record.category]) && categoryCabinet[record.category] !== "writing";

/** Generated indexes are derivative; current culinary evidence and owner dismissals are authoritative. */
export function culinaryEvidenceHash(records: CulinaryMemory[], dismissals: Array<{ id: string }> = []) {
 const values = records.filter(eligible).map(item => [item.id, item.category, memoryField(item), item.text, item.basis, item.source_id, item.deleted_at ?? null])
  .sort((a, b) => String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0);
 return createHash("sha256").update(JSON.stringify([CULINARY_CONTEXT_VERSION, values, dismissals.map(item => item.id).sort()])).digest("hex");
}

export function selectCulinaryContext(records: CulinaryMemory[], query: string,
 options: { recent?: string[]; profile?: boolean; connections?: ConsolidatedTaste[] } = {}) {
 const current = records.filter(record => !record.deleted_at && eligible(record));
 const item = (memory: CulinaryMemory): CulinaryRecord => ({ id: memory.id, version: memory.version, category: memory.category as CulinaryRecord["category"],
  field: memoryField(memory), text: memory.text, basis: memory.basis as CulinaryRecord["basis"], sourceId: memory.source_id, updatedAt: memory.updated_at,
  evidence: memory.publicFallback ? "approved-public-taste" : memory.corrected ? "owner-correction" : memory.basis === "inference" ? "interpretation" : "source-statement" });
 const originals = current.map(item);
 const required = originals.filter(record => categoryCabinet[record.category] === "constraints" && record.basis === "statement");
 const boundarySelection = selectTasteRecall(required, "", { maxItems: Number.MAX_SAFE_INTEGER, maxBytes: 16_000 });
 if (boundarySelection.summary.counts["byte-budget"] || boundarySelection.summary.counts["item-budget"])
  throw new ApiError(422, "MATIE_BOUNDARIES_TOO_LARGE", "Your confirmed boundaries are too long to apply together. Consolidate repeated boundaries in Taste before asking for a decision; none were silently omitted.");
 const boundaries = boundarySelection.entries, connections = options.connections ?? [];
 const recalled = selectTasteRecall(originals.filter(record => categoryCabinet[record.category] !== "constraints"), query,
  { recent: options.recent, profile: options.profile, maxItems: connections.length ? 32 : 40, maxBytes: connections.length ? 16_000 : 19_950 });
 const consolidated = selectConsolidationContext({ records: originals, judgments: recalled.entries, boundaries, connections, query, recent: options.recent });
 const selected = new Set(recallEvidence(consolidated.judgments).map(record => record.id));
 return culinaryContextSchema.parse({ version: CULINARY_CONTEXT_VERSION, boundaries, judgments: consolidated.judgments, connections: consolidated.connections,
  consolidation: consolidated.trace, omittedJudgments: current.filter(record => categoryCabinet[record.category] !== "constraints" && !selected.has(record.id)).length,
  selection: recalled.summary });
}
