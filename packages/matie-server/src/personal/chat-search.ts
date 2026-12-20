import { personalTranscriptTables } from "../chat/branches.js";
import { ApiError } from "@matestable/matie-contracts/errors";
import { chatSearchInputSchema, type ChatSearchResult } from "@matestable/matie-contracts/chat-history";
import type { PersonalDatabase } from "./database.ts";
import { personalTasteOwner } from "./taste-store.ts";

import { historySearchPattern, historySearchPage, type HistorySearchRow } from "../chat/search.ts";
export { historySearchPattern, historySearchSnippet, historySearchPage, type HistorySearchRow } from "../chat/search.ts";

export async function searchPersonalChat(db: PersonalDatabase, ownerId: string, input: unknown): Promise<ChatSearchResult> {
 await personalTasteOwner(db, ownerId);
 const parsed = chatSearchInputSchema.safeParse(input);
 if (!parsed.success) throw new ApiError(400, "MATIE_CHAT_SEARCH_INVALID", "Enter up to 200 characters and choose an existing search page.");
 const args = parsed.data, pattern = historySearchPattern(args.query);
 const rows = await db.all<HistorySearchRow>({ sql: `SELECT t.id,t.chat_id,t.sequence,t.created_at,t.status,t.prompt,t.reply,c.title FROM ${(await personalTranscriptTables(db)).turns} t JOIN matie_personal_chats c ON c.id=t.chat_id
  WHERE t.sequence<? ${args.chatId ? "AND t.chat_id=?" : ""} AND (t.prompt LIKE ? ESCAPE '\\' OR t.reply LIKE ? ESCAPE '\\') ORDER BY t.sequence DESC LIMIT 301`,
  values: [args.before ?? Number.MAX_SAFE_INTEGER, ...(args.chatId ? [args.chatId] : []), pattern.like, pattern.like] });
 return historySearchPage(rows, pattern, args.limit);
}
