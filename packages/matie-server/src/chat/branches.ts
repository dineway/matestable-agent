import type { PersonalChatInput, QuestionBranch, QuestionVersions } from "@matestable/matie-contracts/chat";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalDatabase, Statement } from "../personal/database.js";

type Storage = "hosted" | "personal";
type Guard = { sql: string; values: Statement["values"] };
export type QuestionVersionRow = { kind: string; id: string; value: string };
const layout = {
 hosted: { records: "chat_records", messages: "chat_messages", order: "ordinal", question: "m.role='user'" },
 personal: { records: "matie_personal_branches", messages: "matie_personal_turns", order: "sequence", question: "m.imported_from IS NULL AND m.request_json IS NULL" },
};

export function onSelectedPath(storage: Storage, alias: string) {
 return `NOT EXISTS(SELECT 1 FROM ${layout[storage].records} h WHERE h.chat_id=${alias}.chat_id AND h.table_name='branch_hidden' AND h.record_key=${alias}.id)`;
}

export function personalBranchesAvailable(db: PersonalDatabase) {
 return db.all({ sql: "SELECT 1 FROM sqlite_master WHERE name='matie_personal_branches' AND type='table'" }).then(rows => rows.length > 0);
}

export function questionVersionStatement(storage: Storage, chat: string): Statement {
 return { sql: `SELECT table_name AS kind,record_key AS id,json_extract(payload_json,'$.value') AS value FROM ${layout[storage].records}
  WHERE chat_id=? AND (table_name='branch_member' OR (table_name='branch_head' AND record_key='head'))
  ORDER BY json_extract(payload_json,'$.position'),rowid`, values: [chat] };
}

export function questionVersionView(rows: QuestionVersionRow[]): QuestionVersions {
 const groups: Record<string, string[]> = Object.create(null);
 let revision = "";
 for (const row of rows) {
  if (row.kind === "branch_head") revision = row.value;
  else (groups[row.value] ??= []).push(row.id);
 }
 return { revision, groups };
}

export async function questionVersions(db: PersonalDatabase, storage: Storage, chat: string) {
 return questionVersionView(await db.all<QuestionVersionRow>(questionVersionStatement(storage, chat)));
}

export function selectedBranchGuard(storage: Storage, chat: string, revision: string) {
 return { sql: `coalesce((SELECT json_extract(payload_json,'$.value') FROM ${layout[storage].records}
  WHERE chat_id=? AND table_name='branch_head' AND record_key='head'),'')=?`, values: [chat,revision] };
}

export function branchConflict() { return new ApiError(409, "MATIE_BRANCH_CHANGED", "The conversation changed or has unfinished replies. Reload it before changing versions."); }

/** Only the selected suffix is parked. A nested alternative keeps its own parked suffix when a parent changes. */
export function branchWrite(storage: Storage, chat: string, command: QuestionBranch, access: Guard) {
 const { records, messages, order, question } = layout[storage], token = crypto.randomUUID();
 const state = `SELECT json_extract(payload_json,'$.value') FROM ${records} WHERE chat_id=? AND table_name='branch_head' AND record_key='head'`;
 const member = `SELECT json_extract(payload_json,'$.value') FROM ${records} WHERE chat_id=? AND table_name='branch_member' AND record_key=?`;
 const validTarget = command.action === "select" ? ` AND (${member})=(${member}) AND ?<>?` :
  ` AND NOT EXISTS(SELECT 1 FROM ${messages} WHERE id=?) AND NOT EXISTS(SELECT 1 FROM ${records} WHERE chat_id=? AND table_name='branch_member' AND record_key=?)`;
 const targetValues = command.action === "select" ? [chat,command.source,chat,command.target,command.source,command.target] : [command.target,chat,command.target];
 const original = storage === "personal" && command.action === "regenerate" ? { sql: " AND m.status='completed' AND m.prompt=?", values: [command.text] } : null;
 const guard: Guard = { sql: `(${state})=?`, values: [chat,token] };
 const statements: Statement[] = [{
  sql: `INSERT INTO ${records}(chat_id,table_name,record_key,payload_json) SELECT ?,'branch_head','head',json_object('value',?)
   WHERE coalesce((${state}),'')=? AND EXISTS(SELECT 1 FROM ${messages} m WHERE m.chat_id=? AND m.id=? AND ${command.action === "select" && storage === "personal" ? "1" : question} AND ${onSelectedPath(storage,"m")}${original?.sql ?? ""})
   AND (${access.sql})${validTarget} ON CONFLICT(chat_id,table_name,record_key) DO UPDATE SET payload_json=excluded.payload_json`,
  values: [chat,token,chat,command.revision,chat,command.source,...(original?.values ?? []),...(access.values ?? []),...targetValues],
 }];
 if (command.action !== "select") {
  for (const id of [command.source,command.target]) statements.push({
   sql: `INSERT INTO ${records}(chat_id,table_name,record_key,payload_json) SELECT ?,'branch_member',?,json_object('value',coalesce((${member}),?),'position',(SELECT count(*) FROM ${records} WHERE chat_id=? AND table_name='branch_member'))
    WHERE ${guard.sql} ON CONFLICT DO NOTHING`, values: [chat,id,chat,command.source,command.source,chat,...guard.values!],
  });
 }
 statements.push({
  sql: `INSERT INTO ${records}(chat_id,table_name,record_key,payload_json) SELECT m.chat_id,'branch_hidden',m.id,json_object('value',?)
   FROM ${messages} m WHERE m.chat_id=? AND m.${order}>=(SELECT ${order} FROM ${messages} WHERE chat_id=? AND id=?)
   AND ${onSelectedPath(storage,"m")} AND ${guard.sql}`,
  values: [command.source,chat,chat,command.source,...guard.values!],
 });
 if (command.action === "select") statements.push({
  sql: `DELETE FROM ${records} WHERE chat_id=? AND table_name='branch_hidden' AND json_extract(payload_json,'$.value')=? AND ${guard.sql}`,
  values: [chat,command.target,...guard.values!],
 });
 return { statements, guard };
}

export async function personalTranscriptTables(db: PersonalDatabase) {
 const enabled = await personalBranchesAvailable(db);
 return { turns: enabled ? "matie_personal_visible_turns" : "matie_personal_turns", jobs: enabled ? "matie_personal_visible_jobs" : "matie_personal_chat_jobs", enabled };
}

export function touchPersonalBranch(owner: string, guard: Guard): Statement {
 return {sql:`UPDATE matie_personal_instance SET revision=revision+1,updated_at=? WHERE id='personal' AND owner_id=? AND writable=1 AND ${guard.sql}`,
  values:[new Date().toISOString(),owner,...(guard.values ?? [])]};
}

export function personalBranchCommand(input: PersonalChatInput): QuestionBranch | null {
 if (!input.editOf) return null;
 const { source, revision, regenerate } = input.editOf;
 if (regenerate && input.meal) throw branchConflict();
 return { action: regenerate ? "regenerate" : "edit", source, revision, target: input.requestId, text: input.text };
}

export async function personalBranchWrite(db: PersonalDatabase, owner: string, chat: string, command: QuestionBranch, revision?: number) {
 if (!await personalBranchesAvailable(db)) throw new ApiError(409, "MATIE_BRANCH_UNAVAILABLE", "Update the personal site migrations to edit this question.");
 return branchWrite("personal", chat, command, {
  sql: `EXISTS(SELECT 1 FROM matie_personal_instance WHERE id='personal' AND owner_id=? AND writable=1 AND (? IS NULL OR revision=?))
   AND NOT EXISTS(SELECT 1 FROM matie_personal_turns WHERE chat_id=? AND status='running' AND lease_until>?)
   AND NOT EXISTS(SELECT 1 FROM matie_personal_chat_jobs WHERE chat_id=? AND state IN ('queued','running','waiting','stopped','failed'))`,
  values: [owner,revision ?? null,revision ?? null,chat,Date.now(),chat],
 });
}
