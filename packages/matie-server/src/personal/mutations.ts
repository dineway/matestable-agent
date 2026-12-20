import type { SqlValue, Statement } from "./database.ts";

export const mutationGuard = "EXISTS (SELECT 1 FROM matie_personal_instance WHERE id='personal' AND last_mutation=?)";
export function insertPersonalRow(table: string, row: Record<string, SqlValue>, mutation: string): Statement {
 return { sql: `INSERT INTO ${table} (${Object.keys(row).join(",")}) SELECT ${Object.keys(row).map(() => "?").join(",")} WHERE ${mutationGuard}`, values: [...Object.values(row), mutation] };
}
