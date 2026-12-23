import { listSavedVenues, savedVenuesAvailable } from "./saved-venues.js";
import { chatPreferencesAvailable } from "./chat-preferences.js";
import { personalBranchesAvailable } from "../chat/branches.js";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalChat } from "@matestable/matie-contracts/chat";
import type { PersonalDatabase } from "./database.ts";
import { visibleTurn, type PersonalTurn } from "./chat-store.ts";
import { portableChatHistorySchema, type PortableChatHistory } from "./taste-archive.ts";

export async function readPortableChats(db: PersonalDatabase, origin: string): Promise<PortableChatHistory> {
	const now = Date.now();
	const [active] = await db.all({ sql: "SELECT id FROM matie_personal_turns WHERE status='running' AND lease_until>? LIMIT 1", values: [now] });
	if (active) throw new ApiError(409, "TASTE_CHAT_ACTIVE", "Wait for the current reply or stop it before exporting conversations.");
	const chats = await db.all<PersonalChat>({ sql: "SELECT * FROM matie_personal_chats ORDER BY created_at,id LIMIT 501" });
	const rows = await db.all<PersonalTurn>({ sql: "SELECT * FROM matie_personal_turns ORDER BY sequence LIMIT 5001" });
	if (chats.length > 500 || rows.length > 5000) throw new ApiError(413, "TASTE_HISTORY_TOO_LARGE", "This archive supports up to 500 conversations and 5,000 messages. Export Taste without conversations; history was not truncated.");
	const branchSchema = await personalBranchesAvailable(db);
 if (branchSchema && (await db.all({sql:`SELECT 1 FROM matie_personal_chat_jobs WHERE state IN ('queued','running','waiting') LIMIT 1`})).length)
  throw new ApiError(409,"TASTE_CHAT_ACTIVE","Finish or withdraw pending questions before exporting conversations.");
 const branches = branchSchema ? await db.all({ sql: `SELECT chat_id AS chat,record_key AS id,table_name AS kind,
   json_extract(payload_json,'$.value') AS target,coalesce(json_extract(payload_json,'$.position'),0) AS position FROM matie_personal_branches
   WHERE table_name IN ('branch_member','branch_hidden') ORDER BY chat_id,table_name,record_key LIMIT 10001` }) : [];
 const preferences = await chatPreferencesAvailable(db) ? await db.all({
  sql: "SELECT chat_id,pinned_at,archived_at FROM matie_personal_chat_preferences WHERE pinned_at IS NOT NULL OR archived_at IS NOT NULL ORDER BY chat_id",
 }) : [];
 const savedVenues = await savedVenuesAvailable(db) ? await listSavedVenues(db) : [];
 return portableChatHistorySchema.parse({ chats, ...(savedVenues.length ? {savedVenues} : {}), ...(preferences.length ? {preferences} : {}), ...(branches.length ? {branches} : {}), turns: rows.map(turn => {
		const { importedFrom, ...visible } = visibleTurn(turn, true, now);
		return { ...visible, sourceOrigin: importedFrom ?? origin, contextHash: turn.taste_hash };
	}) });
}

export function restoredChatRows(history: PortableChatHistory) {
	return history.turns.map(({ meal, decision, taste, sourceOrigin, contextHash, ...turn }) => ({
		...turn, imported_from: sourceOrigin, taste_hash: contextHash, original_taste_hash: contextHash,
		attempt_id: "imported", lease_until: 0, request_json: meal ? JSON.stringify(meal) : null,
		result_json: decision ? JSON.stringify(decision) : null, taste_result_json: taste ? JSON.stringify(taste) : null,
	}));
}
