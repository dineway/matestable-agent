import { readFile, readdir } from "node:fs/promises";
import Database from "better-sqlite3";
import { PersonalTasteStore } from "@matestable/matie-server-sdk/taste";
import { PersonalTasteTransfer } from "@matestable/matie-server-sdk/transfer";
import type { PersonalDatabase } from "@matestable/matie-server-sdk/storage";

export async function personalMatieFixture(owner = "site-owner", origin = "https://source.example", initialize = true, throughMigration?: string) {
	const sqlite = new Database(":memory:");
	sqlite.pragma("foreign_keys = ON");
	const directory = "packages/matie-server/migrations";
	for (const name of (await readdir(directory)).filter(name => name.endsWith(".sql") && (!throughMigration || name <= throughMigration)).sort()) sqlite.exec(await readFile(`${directory}/${name}`, "utf8"));
	const db: PersonalDatabase = {
		all: async statement => sqlite.prepare(statement.sql).all(...(statement.values ?? [])) as any,
		batch: async statements => sqlite.transaction(() => statements.map(statement => ({ changes: sqlite.prepare(statement.sql).run(...(statement.values ?? [])).changes })))(),
	};
	const store = new PersonalTasteStore(db, owner);
	if (initialize) await store.initialize();
	return { sqlite, db, store, transfer: new PersonalTasteTransfer(db, owner, origin) };
}
