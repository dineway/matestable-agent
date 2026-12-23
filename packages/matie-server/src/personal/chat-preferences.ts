import { randomUUID } from "node:crypto";
import { chatPreferenceInput } from "@matestable/matie-contracts/chat";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalDatabase } from "./database.js";
import { personalTasteOwner } from "./taste-store.js";

export async function chatPreferencesAvailable(db: PersonalDatabase) {
  return (
    (await db.all({ sql: "SELECT 1 FROM sqlite_master WHERE type='table' AND name='matie_personal_chat_preferences'" }))
      .length > 0
  );
}

export const preferenceJoin = " LEFT JOIN matie_personal_chat_preferences pref ON pref.chat_id=chat.id";
export const preferenceColumns = ", COALESCE(pref.revision,0) AS preferenceRevision,pref.pinned_at,pref.archived_at";

export async function conversationArchived(db: PersonalDatabase, id: string) {
  const archived = await db.all({
    sql: "SELECT 1 FROM matie_personal_chat_preferences WHERE chat_id=? AND archived_at IS NOT NULL",
    values: [id],
  });
  return archived.length > 0;
}

export function assertActiveConversation(archived: boolean) {
  if (archived) throw new ApiError(409, "MATIE_CHAT_ARCHIVED", "Restore this conversation before continuing.");
}

export async function requireActiveConversation(db: PersonalDatabase, id: string) {
  if (await chatPreferencesAvailable(db)) assertActiveConversation(await conversationArchived(db, id));
}

export async function changeChatPreference(db: PersonalDatabase, user: string, input: unknown) {
  const owner = await personalTasteOwner(db, user);
  if (!owner.writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This copy is read-only.");
  const parsed = chatPreferenceInput.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "MATIE_CHAT_ACTION_INVALID", "Check the conversation and its title.");
  if (!(await chatPreferencesAvailable(db)))
    throw new ApiError(409, "MATIE_CHAT_UPDATE_REQUIRED", "Update this Site to organize chats.");
  const { chatId, revision, action } = parsed.data;
  const at = new Date().toISOString(),
    mutation = randomUUID();
  const update = action === "rename" ? "" : action === "pin" || action === "unpin" ? ",pinned_at=?" : ",archived_at=?";
  const value = action === "pin" || action === "archive" ? at : null;
  const idle =
    action !== "archive"
      ? ""
      : ` AND NOT EXISTS(SELECT 1 FROM matie_personal_turns WHERE chat_id=? AND status='running' AND lease_until>?)
  AND NOT EXISTS(SELECT 1 FROM matie_personal_chat_jobs WHERE chat_id=? AND state IN ('running','queued','waiting'))`;
  const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND last_mutation=?)";
  const [changed] = await db.batch([
    {
      sql: `UPDATE matie_personal_instance SET revision=revision+1,last_mutation=?,updated_at=?
   WHERE id='personal' AND owner_id=? AND writable=1 AND revision=? AND EXISTS(SELECT 1 FROM matie_personal_chats WHERE id=?)
   AND coalesce((SELECT revision FROM matie_personal_chat_preferences WHERE chat_id=?),0)=?${idle}`,
      values: [
        mutation,
        at,
        user,
        owner.revision,
        chatId,
        chatId,
        revision,
        ...(action === "archive" ? [chatId, Date.now(), chatId] : []),
      ],
    },
    {
      sql: `INSERT OR IGNORE INTO matie_personal_chat_preferences(chat_id) SELECT ? WHERE ${guard}`,
      values: [chatId, mutation],
    },
    {
      sql: `UPDATE matie_personal_chat_preferences SET revision=revision+1${update} WHERE chat_id=? AND ${guard}`,
      values: [...(update ? [value] : []), chatId, mutation],
    },
    ...(parsed.data.action === "rename"
      ? [
          {
            sql: `UPDATE matie_personal_chats SET title=?,updated_at=? WHERE id=? AND ${guard}`,
            values: [parsed.data.title, at, chatId, mutation],
          },
        ]
      : []),
  ]);
  if (!changed.changes)
    throw new ApiError(409, "MATIE_CHAT_CHANGED", "The chat changed or is still replying. Reopen it and try again.");
  const [chat] = await db.all({
    sql: `SELECT chat.*${preferenceColumns} FROM matie_personal_chats chat${preferenceJoin} WHERE chat.id=?`,
    values: [chatId],
  });
  return chat;
}
