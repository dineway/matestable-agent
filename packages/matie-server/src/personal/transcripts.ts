import { PersonalTranscriptFiles } from "./transcript-files.ts";
import type { GameMediaStorage } from "./game-media-storage.ts";
import { ApiError } from "@matestable/matie-contracts/errors";
import { transcriptQuerySchema, originalTranscriptSchema, type TranscriptArchive, type TranscriptAttachment } from "@matestable/matie-contracts/transcripts";
import { emptyTranscripts, validateTranscripts, transcriptFileBytes } from "../chat/transcripts.ts";
import { personalTasteOwner } from "./taste-store.ts";
import type { PersonalDatabase } from "./database.ts";

export async function transcriptsAvailable(db: PersonalDatabase) {
 return Boolean((await db.all({ sql: "SELECT name FROM sqlite_master WHERE name='matie_personal_transcripts'" })).length);
}
export async function readOriginalTranscripts(db: PersonalDatabase, attachments: PersonalTranscriptFiles): Promise<TranscriptArchive> {
 if (!await transcriptsAvailable(db)) return emptyTranscripts();
 const rows = await db.all<{ body_json: string }>({ sql: "SELECT body_json FROM matie_personal_transcripts ORDER BY id" });
 const messages = await db.all<{ transcript_id: string; body_json: string }>({ sql: "SELECT transcript_id,body_json FROM matie_personal_transcript_messages ORDER BY transcript_id,sequence" });
 const files = await attachments.export();
 return validateTranscripts({ conversations: rows.map(row => { const chat = JSON.parse(row.body_json); return { ...chat, messages: messages.filter(message => message.transcript_id === chat.id).map(message => JSON.parse(message.body_json)) }; }), files });
}
export function transcriptRows(archive: TranscriptArchive) {
 return archive.conversations.map(chat => ({ id: chat.id, title: chat.title, source_origin: chat.sourceOrigin, updated_at: chat.updatedAt, archived_at: chat.archivedAt, body_json: JSON.stringify({ ...chat, messages: [] }) }));
}
export class PersonalTranscripts {
 constructor(private db: PersonalDatabase, private ownerId: string, private storage?: GameMediaStorage) {}
 private async owner() {
  await personalTasteOwner(this.db, this.ownerId);
  if (!await transcriptsAvailable(this.db)) throw new ApiError(426, "TASTE_TRANSCRIPTS_UNAVAILABLE", "Update this instance to read original imported conversations.");
 }
 async list(input: unknown = {}) {
  await this.owner();
  const parsed = transcriptQuerySchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "TASTE_TRANSCRIPT_QUERY_INVALID", "Use a search up to 200 characters and a valid page.");
  const { query, offset } = parsed.data;
  const rows = await this.db.all<{ id: string; title: string; source_origin: string; updated_at: string; archived_at: string | null }>({
   sql: `SELECT id,title,source_origin,updated_at,archived_at FROM matie_personal_transcripts
    WHERE NOT (substr(id,1,6)='files:' AND EXISTS(SELECT 1 FROM matie_personal_chats c WHERE c.id=substr(matie_personal_transcripts.id,7)))
    AND (?='' OR instr(lower(title),lower(?))>0 OR EXISTS(SELECT 1 FROM matie_personal_transcript_messages m WHERE m.transcript_id=matie_personal_transcripts.id AND instr(lower(json_extract(m.body_json,'$.text')),lower(?))>0)
    ) ORDER BY updated_at DESC,id LIMIT 31 OFFSET ?`, values: [query, query, query, offset] });
  return { conversations: rows.slice(0, 30), nextOffset: rows.length > 30 ? offset + 30 : null, query };
 }
 async read(id: string, input: unknown = {}) {
  await this.owner();
  const [row] = await this.db.all<{ body_json: string }>({ sql: "SELECT body_json FROM matie_personal_transcripts WHERE id=?", values: [id] });
  if (!row) throw new ApiError(404, "TASTE_TRANSCRIPT_NOT_FOUND", "This original conversation is unavailable.");
  const parsed = transcriptQuerySchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "TASTE_TRANSCRIPT_QUERY_INVALID", "Choose a valid original message page.");
  const { query, offset } = parsed.data;
  const original = originalTranscriptSchema.parse(JSON.parse(row.body_json));
  const selected = await this.db.all<{ body_json: string }>({ sql: "SELECT body_json FROM matie_personal_transcript_messages WHERE transcript_id=? AND (?='' OR instr(lower(json_extract(body_json,'$.text')),lower(?))>0) ORDER BY sequence LIMIT 51 OFFSET ?", values: [id, query, query, offset] });
  const [total] = await this.db.all<{ count: number }>({ sql: "SELECT count(*) AS count FROM matie_personal_transcript_messages WHERE transcript_id=? AND (?='' OR instr(lower(json_extract(body_json,'$.text')),lower(?))>0)", values: [id, query, query] });
  const conversation = { ...original, messages: selected.slice(0, 50).map(message => JSON.parse(message.body_json)) };

  const ids = [...new Set(conversation.messages.flatMap(message => message.attachments))];
  const files = ids.length ? await this.db.all<Omit<TranscriptAttachment, "data">>({ sql: "SELECT id,name,mime,size,sha256 FROM matie_personal_transcript_files WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id", values: [JSON.stringify(ids)] }) : [];
  return { conversation, files, totalMessages: Number(total.count), nextOffset: selected.length > 50 ? offset + 50 : null, query };
 }
 async attachment(id: string) {
  await this.owner();
  const file = await new PersonalTranscriptFiles(this.db, this.storage).read(id);
  return new Response(new Uint8Array(transcriptFileBytes(file)), { headers: { "Content-Type": file.mime, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
   "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
 }
}

export function transcriptMessageRows(archive: TranscriptArchive) {
 return archive.conversations.flatMap(chat => chat.messages.map((message, index) => ({ id: message.id, transcript_id: chat.id, sequence: index + 1, body_json: JSON.stringify(message) })));
}
