export type SqlValue = string | number | null;
export type Statement = { sql: string; values?: SqlValue[] };
export interface PersonalDatabase {
	all<T extends Record<string, unknown>>(statement: Statement): Promise<T[]>;
	batch(statements: Statement[]): Promise<Array<{ changes: number }>>;
}

interface D1Statement {
	bind(...values: SqlValue[]): D1Statement;
	all<T>(): Promise<{ results: T[] }>;
}
interface D1Database {
	prepare(sql: string): D1Statement;
	batch(statements: D1Statement[]): Promise<Array<{ meta: { changes: number } }>>;
}

/** D1 batches are atomic; interactive BEGIN/COMMIT transactions are not supported. */
export function personalD1Database(db: D1Database): PersonalDatabase {
	const prepare = (statement: Statement) => db.prepare(statement.sql).bind(...(statement.values ?? []));
	return {
		all: async <T extends Record<string, unknown>>(statement: Statement) => (await prepare(statement).all<T>()).results,
		batch: async statements => (await db.batch(statements.map(prepare))).map(result => ({ changes: result.meta.changes })),
	};
}
