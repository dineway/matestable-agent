export interface RecallRecord {
 id: string;
 version: number;
 text: string;
 basis: string;
 field?: string | null;
 category?: string;
 sourceId?: string | null;
 updatedAt?: string;
}
export type RecallEvidence = Pick<RecallRecord, "id" | "version" | "sourceId">;
export type Recalled<T> = T & { equivalentEvidence: RecallEvidence[] };
export type RecallReason = "selected" | "profile" | "duplicate" | "unrelated" | "item-budget" | "byte-budget";
export interface RecallDecision { id: string; reason: RecallReason; score: number; duplicateOf?: string }

const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
const normalized = (text: string) => text.normalize("NFKC").toLowerCase();
const canonical = (text: string) => normalized(text).replace(/\s+/gu, " ").trim();
const stop = new Set("a an the and or but of in on at as to for with from by i me my you your we our it its is are was were be been do does did can could would should please help tell about what which when where why how this that these those have has had prefer preference preferences enjoy like remember taste food 的 了 吗 呢 吧 我 你 您 他 她 它 我们 自己 是 在 有 和 与 及 也 都 还 这 那 这个 那个 什么 怎么 如何 为什么 可以 是否 请 帮我 给我 喜欢 口味".split(" "));
const segmenter = new Intl.Segmenter("und", { granularity: "word" });
const thin = /^(?:(?:and\s+)?(?:why|how|what about (?:that|it)|tell me more|continue|go on|yes|okay|ok)|(?:为什么|怎么说|然后呢|还有呢|继续|再说说|好的|那呢|这个呢))[\s.!?。！？]*$/iu;
const overview = /^(?:taste|preferences|口味|偏好|(?:summarize|describe|review|what (?:do you know|have you learned) about) my (?:taste|preferences)|(?:总结|看看|回顾)(?:一下)?我的(?:口味|偏好|Taste))[\s.!?。！？]*$/iu;
const profileQuestion = /\b(?:my|our) (?:saved |current )?(?:taste|preferences|standards)\b|我的(?:口味|偏好|标准)/iu;

// A choice can draw on a standard or an occasion without naming the same food.
// Keep factual lookups and the explicit memory search on their lexical scope.
const diningChoices = [
 /\b(?:how (?:should|can) (?:I|we) (?:compare|order)|when (?:should|would) (?:I|we|you) (?:switch|leave|try another))\b/iu,
 /(?:换(?:一家|店)|建议我点|点餐(?:方法|建议)|怎么搭配|如何比较|怎么比较)/u,
 /\b(?:what|which|where) (?:would you|should we|should I|to) (?:order|eat|try|choose|pick|go|drink|share|recommend)\b/iu,
 /\b(?:suggest|recommend|plan|choose|pick|ideas?|in the mood for)\b.{0,42}\b(?:order|meal|dish(?:es)?|places?|restaurants?|dinner|lunch|breakfast|brunch)\b/iu,
 /\b(?:dinner|lunch|breakfast|brunch) (?:ideas|for (?:one|two|three|four|us|me)|with friends)\b/iu,
 /(?:怎么|如何|你会|该|帮我)(?:搭配|点菜|点餐|选菜|选餐厅|点|选)|(?:点|吃|喝)(?:什么|啥)/u,
 /(?:适合|值得).{0,10}(?:分享|分着吃|聚餐|约会|尝试|复访)|(?:推荐|帮我选).{0,16}(?:餐厅|菜|吃|饭|咖啡|午餐|晚餐)/u,
];
export function asksForDiningAdvice(text: string, recent: string[] = []) {
 const matches = (message: string) => diningChoices.some(pattern => pattern.test(message));
 const followUp = thin.test(text.trim()) || /^(?:what if\b|how about\b|那如果|那我们|如果换)/iu.test(text.trim());
 return matches(text) || followUp && recent.slice(-2).some(matches);
}

/** Search normalized words; keep full original statements in the returned records. */
export function recallTerms(text: string, limit = 80) {
 const result = new Set<string>();
 for (const part of segmenter.segment(normalized(text).slice(0, 8000))) {
  if (!part.isWordLike || stop.has(part.segment)) continue;
  let word = part.segment;
  if (/^[a-z]{4,}$/u.test(word)) {
   if (word.endsWith("ies")) word = word.slice(0, -3) + "y";
   else if (/(?:[sxz]es|[cs]hes)$/u.test(word)) word = word.slice(0, -2);
   else if (word.endsWith("s") && !word.endsWith("ss")) word = word.slice(0, -1);
  }
  if (word.length > 1 || /\p{Script=Han}/u.test(word)) result.add(word);
 }
 return [...result].slice(0, limit);
}

export function shapeTasteQuery(query: string, recent: string[] = []) {
 const current = query.trim();
 const mode = !current || overview.test(current) ? "browse" : profileQuestion.test(current) ? "profile" : thin.test(current) ? "continuation" : "query";
 const text = mode === "continuation" ? [...recent.slice(-2), current].join("\n") : current;
 return { mode, terms: mode === "browse" ? [] : recallTerms(text) } as const;
}

/** Rank only supplied culinary records. Scores are lexical weights, not confidence. */
export function rankTasteRecall<T extends RecallRecord>(records: T[], query: string, recent: string[] = []) {
 const shaped = shapeTasteQuery(query, recent);
 const indexed = records.map(record => ({ record, tokens: new Set(recallTerms(record.text, 2000)), normalized: normalized(record.text) }));
 const matches = (item: typeof indexed[number], term: string) => item.tokens.has(term)
  || /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(term) && item.normalized.includes(term);
 const frequencies = new Map(shaped.terms.map(term => [term, indexed.filter(item => matches(item, term)).length]));
 const ranked = indexed.map(item => {
  const matched = shaped.terms.filter(term => matches(item, term));
  const score = matched.reduce((sum, term) => sum + Math.log(1 + records.length / (1 + frequencies.get(term)!)), 0);
  return { record: item.record, score, matched };
 }).sort((a, b) => b.score - a.score || Number(b.record.basis === "statement") - Number(a.record.basis === "statement")
  || compare(b.record.updatedAt ?? "", a.record.updatedAt ?? "") || compare(a.record.id, b.record.id));
 return { ...shaped, ranked, matches: ranked.filter(item => shaped.mode === "browse" || shaped.mode === "profile" || item.score > 0) };
}

function compare(a: string, b: string) { return a < b ? -1 : a > b ? 1 : 0; }

export function recallEvidence(records: Array<RecallEvidence & { equivalentEvidence?: RecallEvidence[] }>): RecallEvidence[] {
 return records.flatMap(({ id, version, sourceId, equivalentEvidence = [] }) => [{ id, version, sourceId }, ...equivalentEvidence]);
}

/** Never truncate a statement: its conditions and negation are part of its meaning. */
export function selectTasteRecall<T extends RecallRecord>(records: T[], query: string,
 options: { recent?: string[]; maxItems?: number; maxBytes?: number; profile?: boolean } = {}) {
 const maxItems = options.maxItems ?? 40, maxBytes = options.maxBytes ?? 20_000;
 if (!Number.isSafeInteger(maxItems) || maxItems < 0 || !Number.isSafeInteger(maxBytes) || maxBytes < 2)
  throw new Error("Recall budgets must be finite non-negative integers with room for an empty array.");
 const ranked = rankTasteRecall(records, query, options.recent);
 const profile = options.profile || ranked.mode === "profile";
 const candidates = profile ? [] : [...ranked.matches];
 if (profile) {
  const fields = new Map<string, typeof ranked.ranked>();
  for (const item of ranked.ranked) {
   const key = item.record.field ?? item.record.category ?? "other", group = fields.get(key) ?? [];
   group.push(item); fields.set(key, group);
  }
  const groups = [...fields.values()];
  for (let index = 0; groups.some(group => index < group.length); index++) for (const group of groups) if (group[index]) candidates.push(group[index]);
 }
 const groups = new Map<string, typeof ranked.ranked>();
 for (const item of candidates) {
  const key = JSON.stringify([item.record.field ?? item.record.category, item.record.basis, canonical(item.record.text)]);
  const group = groups.get(key) ?? []; group.push(item); groups.set(key, group);
 }
 const entries: Recalled<T>[] = [], decisions: RecallDecision[] = [];
 const counts: Record<RecallReason, number> = { selected: 0, profile: 0, duplicate: 0, unrelated: 0, "item-budget": 0, "byte-budget": 0 };
 let usedBytes = 2;
 for (const group of groups.values()) {
  const [first, ...duplicates] = group;
  const entry = { ...first.record, equivalentEvidence: duplicates.map(({ record: { id, version, sourceId } }) => ({ id, version, sourceId })) };
  const cost = bytes(entry) + Number(entries.length > 0);
  const reason = entries.length >= maxItems ? "item-budget" : usedBytes + cost > maxBytes ? "byte-budget" : profile && first.score === 0 && ranked.mode !== "browse" ? "profile" : "selected";
  decisions.push({ id: entry.id, reason, score: first.score }); counts[reason]++;
  const admitted = reason === "selected" || reason === "profile";
  if (admitted) { entries.push(entry); usedBytes += cost; }
  for (const duplicate of duplicates) {
   const duplicateReason = admitted ? "duplicate" : reason;
   counts[duplicateReason]++;
   decisions.push({ id: duplicate.record.id, score: duplicate.score, reason: duplicateReason, ...(admitted ? { duplicateOf: entry.id } : {}) });
  }
 }
 for (const item of ranked.ranked) if (!profile && ranked.mode !== "browse" && item.score === 0) {
  counts.unrelated++; decisions.push({ id: item.record.id, reason: "unrelated", score: 0 });
 }
 return { entries, decisions, summary: { method: "local-lexical" as const, mode: profile ? "profile" as const : ranked.mode, total: records.length,
  matched: ranked.mode === "browse" ? records.length : ranked.ranked.filter(item => item.score > 0).length, returned: entries.length, bytes: usedBytes, counts } };
}
