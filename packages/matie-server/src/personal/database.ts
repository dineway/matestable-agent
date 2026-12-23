export type SqlValue = string | number | null;
export type Statement = { sql: string; values?: SqlValue[] };
type WriteResult = { changes: number };
export interface PersonalDatabase {
	all<T extends Record<string, unknown>>(statement: Statement): Promise<T[]>;
	batch(statements: Statement[]): Promise<WriteResult[]>;
	batchAndRead?<T extends Record<string, unknown>>(statements: Statement[], query: Statement): Promise<{ writes: WriteResult[]; rows: T[] }>;
}

export async function batchAndRead<T extends Record<string, unknown>>(db: PersonalDatabase, statements: Statement[], query: Statement) {
	if (db.batchAndRead) return db.batchAndRead<T>(statements, query);
	const writes = await db.batch(statements);
	return { writes, rows: await db.all<T>(query) };
}

interface D1Statement {
	bind(...values: SqlValue[]): D1Statement;
	all<T>(): Promise<{ results: T[] }>;
}
interface D1Database {
	prepare(sql: string): D1Statement;
	batch(statements: D1Statement[]): Promise<Array<{ meta: { changes: number }; results?: unknown[] }>>;
}

// One request can ask for several independent projections in the same Promise.all.
// Combine those reads in a single D1 round trip. Never queue writes or cache results.
function groupedReads(db: D1Database, prepare: (statement: Statement) => D1Statement): PersonalDatabase["all"] {
	type Read = { query: D1Statement; resolve: (rows: unknown[]) => void; reject: (error: unknown) => void };
	let pending: Read[] = [];
	async function flush() {
		const group = pending;
		pending = [];
		try {
			if (group.length === 1) {
				group[0].resolve((await group[0].query.all()).results);
				return;
			}
			const results = await db.batch(group.map(read => read.query));
			if (results.length !== group.length || results.some(row => !Array.isArray(row.results)))
				throw new Error("Incomplete Playground database response.");
			group.forEach((read, i) => read.resolve(results[i].results!));
		} catch (error) { group.forEach(read => read.reject(error)); }
	}
	return async <T extends Record<string, unknown>>(statement: Statement) => {
		const query = prepare(statement);
		if (!/^\s*SELECT\b/i.test(statement.sql)) return (await query.all<T>()).results;
		return new Promise<T[]>((resolve, reject) => {
			if (!pending.length) queueMicrotask(flush);
			pending.push({ query, resolve: rows => resolve(rows as T[]), reject });
		});
	};
}

/** D1 batches are atomic; interactive BEGIN/COMMIT transactions are not supported. */
export function personalD1Database(db: D1Database, options: { batchReads?: boolean } = {}): PersonalDatabase {
	const prepare = (statement: Statement) => db.prepare(statement.sql).bind(...(statement.values ?? []));
	return {
		all: options.batchReads ? groupedReads(db, prepare) :
			async <T extends Record<string, unknown>>(statement: Statement) => (await prepare(statement).all<T>()).results,
		batch: async statements => (await db.batch(statements.map(prepare))).map(result => ({ changes: result.meta.changes })),
		async batchAndRead<T extends Record<string, unknown>>(statements: Statement[], query: Statement) {
			const results = await db.batch([...statements, query].map(prepare));
			const rows = results[statements.length]?.results;
			if (!Array.isArray(rows)) throw new Error("Incomplete Playground database response.");
			return { writes: results.slice(0, -1).map(result => ({ changes: result.meta.changes })), rows: rows as T[] };
		},
	};
}
