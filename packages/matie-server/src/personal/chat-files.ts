import { createHash, randomUUID } from "node:crypto";
import { imageSize } from "image-size";
import { ApiError } from "@matestable/matie-contracts/errors";
import {
  ATTACHMENT_TYPES,
  MAX_CHAT_VENUES,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  chatAttachmentSchema,
  chatRestaurantSchema,
  type ChatRestaurant,
  type PersonalChatInput,
  type ChatAttachment,
} from "@matestable/matie-contracts/chat";
import { boundedBody } from "../http/body.js";
import type { PersonalDatabase, Statement } from "./database.js";
import type { GameMediaStorage } from "./game-media-storage.js";
import { PersonalTranscriptFiles } from "./transcript-files.js";

export async function chatFilesAvailable(db: PersonalDatabase) {
  return Boolean(
    (await db.all({ sql: "SELECT 1 FROM sqlite_master WHERE name='matie_personal_chat_uploads'" })).length,
  );
}
const expired = () =>
  new ApiError(409, "MATIE_CHAT_FILE_EXPIRED", "An attachment is unavailable. Remove it and attach it again.");
const invalid = () =>
  new ApiError(400, "MATIE_CHAT_FILE_INVALID", "Attach a readable JPEG, PNG, WebP or PDF up to 3 MB.");
const held =
  "NOT EXISTS (SELECT 1 FROM matie_personal_chat_jobs j, json_each(j.payload_json,'$.attachmentIds') a WHERE j.state NOT IN ('withdrawn','skipped','completed') AND a.value=matie_personal_chat_uploads.id)";

// Move staged objects out of reach before deletion. Queued messages retain their files while a computer is offline.
export async function discardUploads(db: PersonalDatabase, storage: GameMediaStorage, id?: string) {
  const query = id ? "id=?" : "expires_at<=?";
  const removed = await db.all<{ object_key: string }>({
    sql: "DELETE FROM matie_personal_chat_uploads WHERE " + query + " AND " + held + " RETURNING object_key",
    values: [id ?? Date.now()],
  });
  await Promise.all(removed.map((row) => storage.delete(row.object_key)));
}
export async function uploadChatFile(request: Request, db: PersonalDatabase, storage: GameMediaStorage) {
  const type = request.headers.get("Content-Type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data;")) throw invalid();
  const body = await boundedBody(request, MAX_ATTACHMENT_BYTES + 65536);
  const form = await new Request(request.url, { method: "POST", headers: { "Content-Type": type }, body })
    .formData()
    .catch(() => null);
  const file = form?.get("file");
  if (
    !(file instanceof File) ||
    !file.size ||
    file.size > MAX_ATTACHMENT_BYTES ||
    !ATTACHMENT_TYPES.some((mime) => mime === file.type)
  )
    throw invalid();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file.type === "application/pdf") {
    const buffer = Buffer.from(bytes);
    if (buffer.subarray(0, 5).toString() !== "%PDF-" || !buffer.subarray(-1024).includes(Buffer.from("%%EOF")))
      throw invalid();
  } else {
    try {
      const size = imageSize(bytes);
      if (
        "image/" + (size.type === "jpg" ? "jpeg" : size.type) !== file.type ||
        !size.width ||
        !size.height ||
        size.width * size.height > 32_000_000
      )
        throw invalid();
    } catch {
      throw invalid();
    }
  }
  await discardUploads(db, storage);
  const id = randomUUID(),
    key = "matie-chat/" + id;
  const name =
    file.name
      .replace(/[\x00-\x1f\x7f/\\]/g, "_")
      .trim()
      .slice(0, 200) || "Attachment";
  const metadata = { id, name, size: file.size, mime: file.type };
  await storage.put(key, { bytes, mime: file.type });
  try {
    const [saved] = await db.batch([
      {
        sql: "INSERT INTO matie_personal_chat_uploads(id,name,mime,size,sha256,object_key,origin,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM matie_personal_chat_uploads)<30 AND EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND writable=1)",
        values: [
          id,
          name,
          file.type,
          file.size,
          createHash("sha256").update(bytes).digest("hex"),
          key,
          new URL(request.url).origin,
          Date.now() + 86400000,
        ],
      },
    ]);
    if (!saved.changes)
      throw new ApiError(
        409,
        "MATIE_CHAT_UPLOAD_LIMIT",
        "Remove unused files or try again when your Matie is writable.",
      );
  } catch (error) {
    await storage.delete(key);
    throw error;
  }
  return metadata;
}

type ChatSources = { attachments?: ChatAttachment[]; venues?: ChatRestaurant[] };

// Source metadata belongs to the existing v6 transcript. No file bytes enter the queue or chat list.
export async function turnSources(db: PersonalDatabase, turnIds: string[], available?: boolean) {
  const sources = new Map<string, ChatSources>();
  if (!turnIds.length || !(available ?? await chatFilesAvailable(db))) return sources;
  const rows = await db.all<{ turnId: string; citations: string; files: string }>({
    sql: `SELECT substr(m.id,7) turnId, json_extract(m.body_json,'$.citations') citations,
    (SELECT json_group_array(json_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size))
      FROM json_each(m.body_json,'$.attachments') a
      JOIN matie_personal_transcript_files f ON f.id=a.value) files
   FROM matie_personal_transcript_messages m
   WHERE m.id IN (SELECT 'files:'||value FROM json_each(?))`,
    values: [JSON.stringify(turnIds)],
  });
  for (const row of rows) {
    const files = chatAttachmentSchema.array().max(MAX_ATTACHMENTS).safeParse(JSON.parse(row.files));
    const venues = chatRestaurantSchema.array().max(MAX_CHAT_VENUES).safeParse(JSON.parse(row.citations));
    sources.set(row.turnId, {
      ...(files.success && files.data.length ? { attachments: files.data } : {}),
      ...(venues.success && venues.data.length ? { venues: venues.data } : {}),
    });
  }
  return sources;
}

export async function queuedFileNames(db: PersonalDatabase, jobs: string[]) {
  const names = new Map<string, string[]>();
  if (!jobs.length || !(await chatFilesAvailable(db))) return names;
  const rows = await db.all<{ id: string; name: string }>({
    sql: `SELECT j.id, u.name FROM matie_personal_chat_jobs j
   JOIN json_each(j.payload_json,'$.attachmentIds') a
   JOIN matie_personal_chat_uploads u ON u.id=a.value
   WHERE j.id IN (SELECT value FROM json_each(?)) ORDER BY j.id,a.key`,
    values: [JSON.stringify(jobs)],
  });
  for (const row of rows) names.set(row.id, [...(names.get(row.id) ?? []), row.name]);
  return names;
}

export async function pendingFiles(db: PersonalDatabase, input: PersonalChatInput) {
  const ids = input.attachmentIds;
  if (!ids) return;
  if (new Set(ids).size !== ids.length || input.meal || input.editOf || !(await chatFilesAvailable(db)))
    throw invalid();
  const rows = await db.all<{ origin: string }>({
    sql: "SELECT origin FROM matie_personal_chat_uploads WHERE id IN (SELECT value FROM json_each(?))",
    values: [JSON.stringify(ids)],
  });
  if (rows.length !== ids.length) throw expired();
  return rows[0].origin;
}

export async function prepareChatFiles(
  db: PersonalDatabase,
  input: PersonalChatInput,
  mutation: string,
  at: string,
  venues?: { origin: string; items: ChatRestaurant[] },
): Promise<Statement[]> {
  let origin = (await pendingFiles(db, input)) ?? venues?.origin;
  let ids = input.attachmentIds;
  if (!ids && input.editOf) {
    const source = input.editOf.source;
    ids = (await turnSources(db, [source])).get(source)?.attachments?.map((file) => file.id);
    if (ids?.length) {
      const [own] = await db.all<{ origin: string }>({
        sql: "SELECT source_origin origin FROM matie_personal_transcripts WHERE id=? AND EXISTS(SELECT 1 FROM matie_personal_turns WHERE id=? AND chat_id=?)",
        values: ["files:" + input.chatId, source, input.chatId],
      });
      origin = own?.origin;
    }
  }
  if (!ids && !venues) return [];
  if (!origin || (ids?.length ?? 0) > MAX_ATTACHMENTS) throw expired();
  const guard = "EXISTS(SELECT 1 FROM matie_personal_instance WHERE last_mutation=?)";
  const id = "files:" + input.chatId,
    title = "Chat sources · " + input.text.slice(0, 70);
  const record = {
    id,
    title,
    sourceOrigin: origin,
    createdAt: at,
    updatedAt: at,
    archivedAt: null,
    pinned: false,
    state: "interview",
    messages: [],
  };
  const message = {
    id: "files:" + input.requestId,
    role: "user",
    text: input.text,
    createdAt: at,
    state: "complete",
    label: null,
    citations: venues?.items ?? [],
    evidence: [],
    attachments: ids ?? [],
  };
  const statements: Statement[] = [
    {
      sql:
        "INSERT INTO matie_personal_transcripts(id,title,source_origin,updated_at,body_json) SELECT ?,?,?,?,? WHERE " +
        guard +
        " ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,body_json=json_set(matie_personal_transcripts.body_json,'$.updatedAt',excluded.updated_at)",
      values: [id, title, origin, at, JSON.stringify(record), mutation],
    },
    {
      sql:
        "INSERT INTO matie_personal_transcript_messages(id,transcript_id,sequence,body_json) SELECT ?,?,sequence,? FROM matie_personal_turns WHERE id=? AND " +
        guard,
      values: [message.id, id, JSON.stringify(message), input.requestId, mutation],
    },
  ];
  if (input.attachmentIds) {
    const data = JSON.stringify(ids);
    statements.push(
      {
        sql:
          "INSERT INTO matie_personal_transcript_files(id,name,mime,size,sha256,object_key) SELECT a.value,u.name,u.mime,u.size,u.sha256,u.object_key FROM json_each(?) a LEFT JOIN matie_personal_chat_uploads u ON u.id=a.value WHERE " +
          guard,
        values: [data, mutation],
      },
      {
        sql: "DELETE FROM matie_personal_chat_uploads WHERE id IN (SELECT value FROM json_each(?)) AND " + guard,
        values: [data, mutation],
      },
    );
  }
  return statements;
}

export async function modelFiles(db: PersonalDatabase, storage: GameMediaStorage | undefined, ids: string[]) {
  if (ids.length > MAX_ATTACHMENTS) throw invalid();
  const store = new PersonalTranscriptFiles(db, storage);
  return Promise.all(
    ids.map(async (id) => {
      const { id: fileId, name, mime, size, data } = await store.read(id);
      if (size > MAX_ATTACHMENT_BYTES) throw invalid();
      return { id: fileId, name, mime, size, data };
    }),
  );
}
