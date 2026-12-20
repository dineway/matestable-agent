import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { mealJudgmentSchema, type MealJudgment, type MealRequirement, type MealSource } from "@matestable/matie-contracts/meal";

type Passage = { id: string; sourceId: string; venueId: string; text: string };
const candidate = mealJudgmentSchema.shape.candidates.element;
const claimText = candidate.shape.fit.unwrap().shape.text;

export function prepareMealOutput(venueIds: string[], sources: MealSource[], requirements: MealRequirement[], tasteIds: string[]) {
 const passages: Passage[] = [];
 for (const source of sources) {
  let start = 0;
  while (start < source.text.length) {
   let end = Math.min(start + 1000, source.text.length);
   if (end < source.text.length) {
    const boundary = Math.max(source.text.lastIndexOf("\n", end), source.text.lastIndexOf(". ", end), source.text.lastIndexOf("。", end));
    if (boundary > start + 200) end = boundary + 1;
    if (/[\uD800-\uDBFF]/.test(source.text[end - 1])) end--;
   }
   const text = source.text.slice(start, end).trim();
   if (text) passages.push({ id: `p${passages.length}`, sourceId: source.id, venueId: source.venueId, text });
   start = end;
  }
 }
 const choices = (ids: string[]) => z.enum(ids as [string, ...string[]]);
 const claim = (ids: string[]) => z.object({ text: claimText, evidence: z.array(choices(ids)).min(1).max(4) }).strict();
 const candidateFor = (venueId: string) => {
  const ids = passages.filter(passage => passage.venueId === venueId).map(passage => passage.id);
  const check = candidate.shape.checks.element.omit({ requirementId: true, evidence: true }).extend({ evidence: z.array(choices(ids)).max(4) });
  return z.object({
   checks: z.object(Object.fromEntries(requirements.map(requirement => [requirement.id, check]))).strict(),
   fit: claim(ids).nullable(), repeatUsefulness: claim(ids).nullable(), learning: claim(ids).nullable(),
   differentiator: candidate.shape.differentiator.unwrap().omit({ evidence: true }).extend({ evidence: z.array(choices(ids)).min(1).max(4) }).nullable(),
   tasteIds: tasteIds.length ? z.array(choices(tasteIds)).max(12) : z.array(z.string()).max(0),
  }).strict();
 };
 const pairs = venueIds.flatMap((first, index) => venueIds.slice(index + 1).map(second => {
  const ids = passages.filter(passage => [first, second].includes(passage.venueId)).map(passage => passage.id);
  return claim(ids).extend({ venueId: z.literal(first), alternativeId: z.literal(second) });
 }));
 const comparison = pairs.length === 1 ? pairs[0] : pairs.length > 1
  ? z.union(pairs as [typeof pairs[number], typeof pairs[number], ...typeof pairs[number][]])
  : claim(passages.map(passage => passage.id)).extend({ venueId: z.string(), alternativeId: z.string() });
 const comparisons = z.array(comparison).max(pairs.length);
 const schema = z.object({ candidates: z.object(Object.fromEntries(venueIds.map(id => [id, candidateFor(id)]))).strict(),
  ranking: z.array(choices(venueIds)).length(venueIds.length), comparisons }).strict();
 const byPassage = new Map(passages.map(passage => [passage.id, passage]));
 const evidence = (ids: string[]) => ids.map(id => { const passage = byPassage.get(id)!; return { sourceId: passage.sourceId, quote: passage.text }; });
 const decodeClaim = <T extends { evidence: string[] }>(value: T | null) => value && ({ ...value, evidence: evidence(value.evidence) });
 return {
  sources: sources.map(({ text: _text, ...source }) => ({ ...source, passages: passages.filter(passage => passage.sourceId === source.id).map(({ id, text }) => ({ id, text })) })),
  outputSchema: { name: "matie_meal", schema: z.toJSONSchema(schema, { target: "draft-7" }) },
  decode(value: unknown): MealJudgment {
   const parsed = schema.safeParse(value);
   if (!parsed.success) throw new ApiError(502, "MEAL_EVIDENCE_INVALID", "The model's assessment could not be matched to the supplied evidence. No unsupported recommendation was saved.");
   return mealJudgmentSchema.parse({
    candidates: Object.entries(parsed.data.candidates).map(([venueId, value]) => ({ ...value, venueId,
     checks: Object.entries(value.checks).map(([requirementId, check]) => ({ ...check, requirementId, evidence: evidence(check.evidence) })),
     fit: decodeClaim(value.fit), repeatUsefulness: decodeClaim(value.repeatUsefulness), learning: decodeClaim(value.learning), differentiator: decodeClaim(value.differentiator),
    })),
    ranking: parsed.data.ranking,
    comparisons: parsed.data.comparisons.map(value => decodeClaim(value)),
   });
  },
 };
}
