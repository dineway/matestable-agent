import test from "node:test";
import assert from "node:assert/strict";
import { selectCulinaryContext, culinaryEvidenceHash } from "@matestable/matie-server-sdk/taste/context";
import { culinaryContextSchema, culinaryContextReading, mealBoundaryRequirements } from "@matestable/matie-contracts/culinary-context";
import { consolidationIdentity } from "@matestable/matie-server-sdk/taste/consolidation";

const note = (id: string, text: string, category = "Food & flavour", field_key?: string) => ({ id, text, category, field_key, version: 1,
 source_id: `source:${id}`, basis: "statement", updated_at: "2026-11-08T00:00:00Z", deleted_at: null });

test("culinary selection preserves complete evidence, duplicate provenance and supported tentative connections", () => {
 const records = [note("allergy", "No peanuts, including sauces.", "Dietary boundaries"), note("duplicate", "No peanuts, including sauces.", "Dietary boundaries"),
  note("broth", "I prefer clear broth except when I want a thick stew."), note("voice", "PRIVATE_WRITING", "Editorial voice")];
 const connection = { kind: "tension" as const, text: "A possible condition to clarify for peanut sauces.",
  evidence: records.slice(0, 2).map(record => ({ id: record.id, version: 1, quote: record.text })) };
 const context = selectCulinaryContext(records, "broth", { profile: true, connections: [{ ...connection, id: consolidationIdentity(connection), createdAt: records[0].updated_at }] });
 assert.equal(context.boundaries.length, 1); assert.equal(context.boundaries[0].equivalentEvidence?.length, 1);
 assert.equal(context.connections.length, 1); assert.equal(context.judgments.length, 1);
 assert.equal(context.judgments[0].text, records[2].text); assert.doesNotMatch(JSON.stringify(context), /PRIVATE_WRITING/);
 assert.ok(culinaryContextReading(context).some(row => row.label === "Tentative connection"));
 assert.equal(culinaryContextSchema.safeParse({ ...context, biography: "Forbidden" }).success, false);
 assert.equal(culinaryContextSchema.safeParse({ ...context, judgments: [{ ...context.judgments[0], career: "Forbidden" }] }).success, false);
 assert.equal(culinaryContextSchema.safeParse({ ...context, connections: [{ ...context.connections[0], evidence: [{ id: "missing", version: 1 }, { id: "broth", version: 1 }] }] }).success, false);
});

test("culinary receipts change with meaning, source removal and dismissals, not publication flags or regenerated indexes", () => {
 const records = [note("one", "Sour broth"), note("voice", "Short sentences", "Editorial voice")];
 const initial = culinaryEvidenceHash(records);
 assert.equal(culinaryEvidenceHash(records.map(record => ({ ...record, version: 2, public_use: 1 }))), initial);
 assert.equal(culinaryEvidenceHash([records[0], { ...records[1], text: "Long sentences" }]), initial);
 for (const change of [{ text: "Sweet broth" }, { field_key: "flavour:preferred" }, { source_id: "replacement" }, { basis: "inference" }, { deleted_at: records[0].updated_at }])
  assert.notEqual(culinaryEvidenceHash([{ ...records[0], ...change }, records[1]]), initial);
 assert.notEqual(culinaryEvidenceHash(records, [{ id: "dismissed" }]), initial);
});

test("saved hard boundaries get separate checks and budgets keep their declared currency and occasion", () => {
 const context = selectCulinaryContext([note("allergy", "No peanuts", "Dietary boundaries"),
  note("currency", "JPY", "Budget & occasions", "constraints:currency"), note("everyday", "1800", "Budget & occasions", "constraints:everyday"),
  note("celebration", "6000", "Budget & occasions", "constraints:celebration")], "");
 const checks = mealBoundaryRequirements(context);
 assert.equal(checks.length, 2); assert.ok(checks.every(check => check.essential && check.currentConfirmation));
 assert.match(checks[1].description, /JPY.*1800/);
 assert.match(mealBoundaryRequirements(context, { budgetOccasion: "celebration" })[1].description, /JPY.*6000/);
 assert.equal(mealBoundaryRequirements(context, { budgetPresent: true }).length, 1);
});
