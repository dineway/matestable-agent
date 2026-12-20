import { randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { TranscriptAttachment } from "@matestable/matie-contracts/transcripts";
import { transcriptFileBytes } from "../chat/transcripts.ts";
import type { PersonalDatabase, Statement } from "./database.ts";
import type { GameMediaStorage } from "./game-media-storage.ts";

type Row = Omit<TranscriptAttachment, "data"> & { object_key: string };
export class PersonalTranscriptFiles {
 constructor(private db: PersonalDatabase, private storage?: GameMediaStorage, private cleanup: (keys: string[]) => Promise<void> = async () => {}) {}
 private requiredStorage() {
  if (!this.storage) throw new ApiError(503, "TASTE_TRANSCRIPT_STORAGE_REQUIRED", "Connect this instance's file storage before copying original attachments. Existing data is unchanged.");
  return this.storage;
 }
 async export() {
  const rows = await this.db.all<Row>({ sql: "SELECT * FROM matie_personal_transcript_files ORDER BY id" });
  const files: TranscriptAttachment[] = [];
  for (const { object_key, ...file } of rows) {
   const saved = await this.requiredStorage().get(object_key);
   if (!saved || saved.mime !== file.mime) throw new ApiError(409, "TASTE_TRANSCRIPT_FILE_UNAVAILABLE", "An original attachment is missing. Restore its file before exporting history.");
   const result = { ...file, data: Buffer.from(saved.bytes).toString("base64") }; transcriptFileBytes(result); files.push(result);
  }
  return files;
 }
 async read(id: string) {
  const [row] = await this.db.all<Row>({ sql: "SELECT * FROM matie_personal_transcript_files WHERE id=?", values: [id] });
  if (!row) throw new ApiError(404, "TASTE_TRANSCRIPT_FILE_NOT_FOUND", "This original attachment is unavailable.");
  const saved = await this.requiredStorage().get(row.object_key);
  if (!saved || saved.mime !== row.mime) throw new ApiError(409, "TASTE_TRANSCRIPT_FILE_UNAVAILABLE", "The original attachment file is unavailable.");
  const { object_key: _key, ...metadata } = row;
  const file = { ...metadata, data: Buffer.from(saved.bytes).toString("base64") }; transcriptFileBytes(file); return file;
 }
 async stage(files: TranscriptAttachment[], ownerId: string, revision: number) {
  if (!files.length) return { rows: [], keys: [] };
  const storage = this.requiredStorage(), attempt = randomUUID(), expires = Date.now() + 10 * 60_000;
  const rows = files.map(({ data: _data, ...file }) => ({ ...file, object_key: `matie-original-restores/${attempt}/${file.id}` }));
  const keys = rows.map(row => row.object_key);
  try {
   const result = await this.db.batch([{ sql: "INSERT INTO matie_personal_avatar_objects(object_key,lease_until) SELECT value,? FROM json_each(?) WHERE EXISTS(SELECT 1 FROM matie_personal_instance WHERE owner_id=? AND revision=?)", values: [expires, JSON.stringify(keys), ownerId, revision] }]);
   if (result[0].changes !== keys.length) throw new ApiError(409, "TASTE_CHANGED", "The destination changed while preparing original attachments. Retry in an empty instance.");
   for (let i = 0; i < files.length; i++) await storage.put(rows[i].object_key, { bytes: transcriptFileBytes(files[i]), mime: files[i].mime });
   return { rows, keys };
  } catch (error) { await this.cleanup(keys); throw error; }
 }
 retirement(mutation: string): Statement[] {
  const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)";
  return [{ sql: `INSERT INTO matie_personal_avatar_objects(object_key,lease_until) SELECT object_key,0 FROM matie_personal_transcript_files WHERE ${guard} ON CONFLICT(object_key) DO UPDATE SET lease_until=0`, values: [mutation] },
   { sql: `DELETE FROM matie_personal_transcript_files WHERE ${guard}`, values: [mutation] }];
 }
}
