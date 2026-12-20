import { randomUUID } from "node:crypto";
import { ApiError } from "@matestable/matie-contracts/errors";
import { resolveTasteMemoryField } from "../taste/fields.ts";
import type { ConversationMemory, ConversationForget, ConversationTasteReceipt } from "@matestable/matie-contracts/conversation-taste";
import { groundedConversationChanges, conversationEvidenceText } from "../taste/conversation.ts";
import { personalTasteFields, type PersonalTasteSnapshot } from "./taste-store.ts";
import type { Statement } from "./database.ts";
import { mutationGuard, insertPersonalRow as insert } from "./mutations.ts";

export type ChatTasteCommit = { receipt: ConversationTasteReceipt; statements: (mutation: string) => Statement[] };

export function prepareChatTaste(snapshot: PersonalTasteSnapshot, turn: { id: string; prompt: string; created_at: string }, input: { memories: ConversationMemory[]; forget?: ConversationForget[] }, allowed: Array<{ id: string; version: number }>): ChatTasteCommit | undefined {
 const changes = groundedConversationChanges(input, turn.prompt, allowed);
 if (changes.rejected) throw new ApiError(502, "TASTE_EVIDENCE_INVALID", "The proposed Taste change could not be traced to your current message. Nothing was changed; retry or edit Taste directly.");
 const current = snapshot.memories.filter(memory => !memory.deleted_at), fields = personalTasteFields(snapshot);
 const replaced = new Set(changes.memories.flatMap(memory => memory.replaces)), forgotten = new Set(changes.forget.map(change => change.id).filter(id => !replaced.has(id)));
 const removed = new Set([...replaced, ...forgotten]);
 const seen = new Set(current.filter(memory => !removed.has(memory.id)).map(memory => memory.text.trim().toLowerCase()));
 const at = new Date().toISOString(), sourceId = randomUUID(), reference = `chat:${turn.id}`;
 const notes = changes.memories.flatMap(memory => {
  let resolved: ReturnType<typeof resolveTasteMemoryField>;
  try { resolved = resolveTasteMemoryField(fields, snapshot.cabinets, memory); }
  catch (error) {
   if (error instanceof ApiError && error.code === "TASTE_FIELD_INVALID") throw new ApiError(502, error.code, "Matie proposed a field outside your Taste. Nothing was changed; retry or edit Taste directly.");
   throw error;
  }
  const { field, category } = resolved;
  const key = memory.text.trim().toLowerCase(); if (seen.has(key)) return []; seen.add(key);
  return [{ id: randomUUID(), source_id: sourceId, category,
   text: memory.text, basis: memory.basis, cabinet_id: memory.cabinetId ?? null, field_key: field.id, tags_json: JSON.stringify(memory.tags ?? []), version: 1, corrected: 0,
   created_at: at, updated_at: at, deleted_at: null }];
 });
 if (!notes.length && !removed.size) return;
 if (snapshot.sources.some(source => source.reference === reference)) throw new ApiError(409, "TASTE_SOURCE_EXISTS", "This message already has saved Taste evidence. Review Taste before making another change.");
 const previous = current.filter(memory => removed.has(memory.id));
 if (previous.length !== removed.size) throw new ApiError(409, "TASTE_CHANGED", "A targeted judgment changed. Your Taste was kept; retry using its current state.");
 const sourceText = conversationEvidenceText(turn.prompt, [...changes.memories.map(memory => memory.quote), ...changes.forget.map(change => change.quote)]);
 return {
  receipt: { saved: notes.filter(note => note.basis === "statement").length, tentative: notes.filter(note => note.basis === "inference").length, replaced: replaced.size, forgotten: forgotten.size },
  statements: mutation => [
   insert("matie_personal_sources", { id: sourceId, reference, kind: "owner", title: "Your chat message", text: sourceText, url: null, direct: 1, occurred_at: turn.created_at, created_at: at }, mutation),
   ...previous.flatMap(memory => [
    insert("matie_personal_memory_revisions", { memory_id: memory.id, version: memory.version, data_json: JSON.stringify(memory), created_at: at }, mutation),
    { sql: `UPDATE matie_personal_memories SET version=version+1,corrected=1,updated_at=?,deleted_at=? WHERE id=? AND ${mutationGuard}`, values: [at, at, memory.id, mutation] },
   ]),
   ...notes.map(note => insert("matie_personal_memories", note, mutation)),
  ],
 };
}
