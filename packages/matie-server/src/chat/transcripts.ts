import { createHash } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { transcriptArchiveSchema, type TranscriptArchive, type TranscriptAttachment } from "@matestable/matie-contracts/transcripts";

export const emptyTranscripts = (): TranscriptArchive => ({ conversations: [], files: [] });
export function transcriptFileBytes(file: TranscriptAttachment) {
 const bytes = Buffer.from(file.data, "base64");
 if (bytes.length !== file.size || bytes.toString("base64") !== file.data || createHash("sha256").update(bytes).digest("hex") !== file.sha256)
  throw new ApiError(400, "TASTE_TRANSCRIPT_FILE_INVALID", "An original conversation attachment does not match its recorded bytes. Existing data is unchanged.");
 return bytes;
}
export function validateTranscripts(input: unknown): TranscriptArchive {
 if (Buffer.byteLength(JSON.stringify(input) ?? "") > 32_000_000) throw new ApiError(413, "TASTE_HISTORY_TOO_LARGE", "The original history exceeds the 32 MB backup limit. No history was truncated.");
 const parsed = transcriptArchiveSchema.safeParse(input);
 if (!parsed.success) throw new ApiError(400, "TASTE_TRANSCRIPT_INVALID", "The original conversations are incomplete or unsupported. No history was changed.");
 const archive = parsed.data, messages = archive.conversations.flatMap(chat => chat.messages);
 const unique = (ids: string[]) => new Set(ids).size === ids.length;
 const files = new Set(archive.files.map(file => file.id));
 if (messages.length > 10_000 || !unique(archive.conversations.map(chat => chat.id)) || !unique(messages.map(message => message.id)) || !unique([...archive.files.map(file => file.id)])
  || messages.some(message => !unique(message.attachments) || message.attachments.some(id => !files.has(id)))
  || archive.files.some(file => !messages.some(message => message.attachments.includes(file.id))))
  throw new ApiError(400, "TASTE_TRANSCRIPT_LINKS_INVALID", "Original conversations contain duplicate or unlinked messages or files. No history was changed.");
 for (const file of archive.files) transcriptFileBytes(file);
 return archive;
}
