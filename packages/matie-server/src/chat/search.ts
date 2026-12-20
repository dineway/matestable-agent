import type { ChatSearchResult } from "@matestable/matie-contracts/chat-history";

export type HistorySearchRow = { id: string; chat_id: string; sequence: number; title: string; created_at: string; status: ChatSearchResult["hits"][number]["status"]; prompt: string; reply: string };

/** SQLite LIKE is a coarse filter; Unicode case and whitespace are checked against original text. */
export function historySearchPattern(query: string) {
 const pieces = query.trim().split(/\s+/u);
 const literal = pieces.map(piece => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
 const fragments = pieces.flatMap((piece, index) => [...(index ? ["%"] : []), ...Array.from(piece, character => {
  if (/[ks]/i.test(character) || character.codePointAt(0)! > 127 && character.toLowerCase() !== character.toUpperCase()) return "_";
  return character.replace(/[\\%_]/g, "\\$&");
 })]);
 // D1 limits LIKE patterns to 50 bytes. A broad prefix remains a superset of exact matches.
 let prefix = "";
 for (const fragment of fragments) {
  if (Buffer.byteLength(prefix + fragment) > 48) break;
  prefix += fragment;
 }
 return { query: pieces.join(" "), like: `%${prefix}%`, expression: new RegExp(literal, "iu") };
}

export function historySearchSnippet(text: string, expression: RegExp, role: "user" | "assistant") {
 const match = expression.exec(text);
 if (!match) return null;
 const left = Array.from(text.slice(0, match.index)), right = Array.from(text.slice(match.index + match[0].length));
 return { role, before: (left.length > 40 ? "…" : "") + left.slice(-40).join(""), match: match[0], after: right.slice(0, 80).join("") + (right.length > 80 ? "…" : "") };
}

export function historySearchPage(rows: HistorySearchRow[], pattern: ReturnType<typeof historySearchPattern>, limit: number): ChatSearchResult {
 const result: ChatSearchResult = { query: pattern.query, before: null, scanned: 0, hits: [] };
 for (const row of rows.slice(0, 300)) {
  result.scanned++;
  const matches = [historySearchSnippet(row.prompt, pattern.expression, "user"), historySearchSnippet(row.reply, pattern.expression, "assistant")].filter((value): value is NonNullable<typeof value> => value !== null);
  if (matches.length) result.hits.push({ chatId: row.chat_id, turnId: row.id, sequence: row.sequence, title: row.title, createdAt: row.created_at, status: row.status, matches });
  if (result.hits.length >= limit || result.scanned === 300) {
   if (result.scanned < rows.length) result.before = row.sequence;
   break;
  }
 }
 return result;
}
