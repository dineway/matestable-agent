import { tasteLibraryProfileSchema, tasteStartingPointSchema, type TasteLibraryProfile, type TasteStartingPoint, type TasteStartingPointView } from "@matestable/matie-contracts/taste-framework";
import { categoryCabinet } from "@matestable/matie-contracts/taste-cabinets";
import { rankTasteRecall, recallTerms } from "./recall.ts";

type Observation = { id: string; text: string; category: string; basis: string; version: number; deleted_at?: string | null; cabinet_id?: string | null; updated_at?: string };
type Source = { reference: string | null; text: string; created_at: string };
const culinaryCabinets = new Set(["flavour", "craft", "cuisines", "occasions", "exploration"]);
const generalWords = new Set("meal dining restaurant local place everyday compare comparison experience discover explore flavour flavor texture aroma cuisine 餐厅 食物 餐饮 体验 味道 口味 风味 探索 比较 本地".split(" "));
const words = new Intl.Segmenter("und", { granularity: "word" });
const currentCulinary = (memories: Observation[]) => memories.filter(memory => !memory.deleted_at && culinaryCabinets.has(categoryCabinet[memory.category])
 && ["statement", "inference"].includes(memory.basis) && memory.text.trim() && memory.text.length <= 2000 && Number.isSafeInteger(memory.version) && memory.version > 0);

/** Only culinary columns belong here; the host must supply eligible live library records. */
export function matchTasteLibrary(profiles: unknown[], memories: Observation[], options: { city?: string; limited?: boolean } = {}): Omit<TasteStartingPoint, "version"> {
 const library = profiles.slice(0, 750).flatMap(profile => { const parsed = tasteLibraryProfileSchema.safeParse(profile); return parsed.success ? [parsed.data] : []; });
 const records = currentCulinary(memories).sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? "") || a.id.localeCompare(b.id)).slice(0, 24);
 const base = { format: "matie-taste-start/1" as const, profile: null, evidence: [], terms: [], librarySize: library.length, limited: Boolean(options.limited || profiles.length > 750) };
 if (!records.length) return { ...base, status: "waiting-for-evidence" };
 if (!library.length) return { ...base, status: "library-unavailable" };
 const candidates = library.map(profile => ({ id: profile.id, version: 1, basis: "reference", text: [profile.flavours, profile.lens].filter(Boolean).join("\n"), profile }));
 const query = [...new Set(records.flatMap(record => recallTerms(record.text)))].filter(term => !generalWords.has(term) && term.length <= 100).slice(0, 80).join(" ");
 const ranked = rankTasteRecall(candidates, query).matches.sort((a, b) => b.score - a.score
  || Number(b.record.profile.city === options.city) - Number(a.record.profile.city === options.city) || a.record.id.localeCompare(b.record.id));
 const selected = ranked[0];
 if (!selected || selected.score <= 0) return { ...base, status: "no-match" };
 const terms = selected.matched.slice(0, 16);
 const evidence = records.filter(record => recallTerms(record.text).some(term => terms.includes(term))).slice(0, 3)
  .map(record => ({ id: record.id, version: record.version, text: record.text, category: record.category, cabinetId: record.cabinet_id ?? null, basis: record.basis as "statement" | "inference" }));
 if (!evidence.length) return { ...base, status: "no-match" };
 const match = { ...base, status: "matched" as const, profile: selected.record.profile, terms, evidence };
 while (JSON.stringify(match).length > 19_000 && evidence.length > 1) evidence.pop();
 const supported = new Set(evidence.flatMap(record => recallTerms(record.text)));
 const labels = new Map<string, string>();
 for (const record of evidence) for (const word of words.segment(record.text)) {
  if (!word.isWordLike || word.segment.length > 100) continue;
  const key = recallTerms(word.segment)[0];
  if (key && !labels.has(key)) labels.set(key, word.segment);
 }
 match.terms = terms.filter(term => supported.has(term)).map(term => labels.get(term) ?? term);
 return match;
}

export function readTasteStartingPoint(sources: Source[], memories: Observation[]): TasteStartingPointView | null {
 const observations = sources.flatMap(source => {
  if (!source.reference?.startsWith("taste-start:")) return [];
  try {
   const observation = tasteStartingPointSchema.parse(JSON.parse(source.text));
   if (source.reference !== `taste-start:${observation.version}`) return [];
   return [{ observation, capturedAt: source.created_at }];
  } catch { return []; }
 }).sort((a, b) => b.observation.version - a.observation.version);
 const latest = observations[0];
 if (!latest) return null;
 const current = currentCulinary(memories);
 return { ...latest, current: latest.observation.evidence.every(note => current.some(memory => memory.id === note.id && memory.version === note.version && memory.text === note.text && memory.basis === note.basis)) };
}

/** Compare the latest observation, so returning to an earlier match still appends history. */
export function nextTasteStartingPoint(profiles: TasteLibraryProfile[], memories: Observation[], sources: Source[], options: { city?: string; limited?: boolean } = {}) {
 const match = matchTasteLibrary(profiles, memories, options), previous = readTasteStartingPoint(sources, memories);
 if (previous) {
  if (JSON.stringify(previous.observation) === JSON.stringify(tasteStartingPointSchema.parse({ ...match, version: previous.observation.version }))) return null;
 }
 const versions = sources.map(source => /^taste-start:([1-9]\d*)$/.exec(source.reference ?? "")?.[1]).map(Number).filter(Number.isSafeInteger);
 return tasteStartingPointSchema.parse({ ...match, version: Math.max(0, ...versions) + 1 });
}
