import { ApiError } from "@matestable/matie-contracts/errors";
import { chatReadingSchema, type ChatReadingPosition } from "@matestable/matie-contracts/chat";
import type { PersonalDatabase } from "../personal/database.ts";


export async function chatReadingPosition(db: Pick<PersonalDatabase, "all">, reader: string, chat: string): Promise<ChatReadingPosition> {
	const [saved] = await db.all<{ revision: number; message_id: string | null; paragraph: number }>({
		sql: "SELECT revision,message_id,paragraph FROM matie_chat_positions WHERE reader_id=? AND chat_id=?",
		values: [reader, chat],
	});
	return {
		revision: saved?.revision ?? 0,
		anchor: saved?.message_id ? { messageId: saved.message_id, paragraph: saved.paragraph } : null,
	};
}

export async function saveChatReadingPosition(db: Pick<PersonalDatabase, "all">, reader: string, chat: string, value: unknown) {
	const parsed = chatReadingSchema.safeParse(value);
	if (!parsed.success) throw new ApiError(400, "MATIE_CHAT_READING_INVALID", "Choose a valid reading position.");
	const { revision, anchor: point } = parsed.data;
	const [saved] = await db.all<{ revision: number }>({
		sql: `INSERT INTO matie_chat_positions(reader_id,chat_id,revision,message_id,paragraph)
			VALUES(?,?,1,?,?) ON CONFLICT(reader_id,chat_id) DO UPDATE
			SET revision=matie_chat_positions.revision+1,message_id=excluded.message_id,paragraph=excluded.paragraph
			WHERE matie_chat_positions.revision=? RETURNING revision`,
		values: [reader, chat, point?.messageId ?? null, point?.paragraph ?? 0, revision],
	});
	return saved ? { revision: saved.revision, anchor: point } : chatReadingPosition(db, reader, chat);
}
