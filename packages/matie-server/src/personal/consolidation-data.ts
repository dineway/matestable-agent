import { consolidatedTasteSchema, consolidationDismissalSchema, type ConsolidatedTaste, type ConsolidationDismissal } from "@matestable/matie-contracts/taste-consolidation";
import { currentConsolidations, type ConsolidationMemory, type ConsolidationReceipt } from "../taste/consolidation.ts";
import type { PersonalDatabase } from "./database.ts";

export type PersonalConsolidationData = { connections: ConsolidatedTaste[]; dismissals: ConsolidationDismissal[]; receipts: ConsolidationReceipt[] };
export async function consolidationAvailable(db: PersonalDatabase) {
 return Boolean((await db.all({ sql: "SELECT name FROM sqlite_master WHERE type='table' AND name='matie_personal_consolidation'" }))[0]);
}

/** The caller must establish owner custody before loading private derived data. */
export async function readConsolidationData(db: PersonalDatabase, memories: ConsolidationMemory[]): Promise<PersonalConsolidationData | undefined> {
 if (!await consolidationAvailable(db)) return undefined;
 const [rows, dismissed, receipts] = await Promise.all([
  db.all<{ id: string; kind: string; text: string; evidence_json: string; created_at: string }>({ sql: "SELECT * FROM matie_personal_taste_connections ORDER BY created_at,id" }),
  db.all<{ id: string; kind: string; evidence_json: string; dismissed_at: string }>({ sql: "SELECT * FROM matie_personal_taste_dismissals ORDER BY dismissed_at,id" }),
  db.all<ConsolidationReceipt>({ sql: "SELECT * FROM matie_personal_consolidation_receipts" }),
 ]);
 const connections = rows.map(row => consolidatedTasteSchema.parse({ id: row.id, kind: row.kind, text: row.text, evidence: JSON.parse(row.evidence_json), createdAt: row.created_at }));
 const dismissals = dismissed.map(row => consolidationDismissalSchema.parse({ id: row.id, kind: row.kind, evidence: JSON.parse(row.evidence_json), dismissedAt: row.dismissed_at }));
 return { connections: currentConsolidations(memories, connections, dismissals), dismissals, receipts };
}
