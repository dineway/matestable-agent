import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { tasteTimestampSchema } from "@matestable/matie-contracts/timestamps";
import { defaultTasteArchiveVersion, supportedTasteArchiveVersion, tasteArchiveDigest, validateTasteArchive, type TasteArchive, type TasteArchiveVersion } from "../personal/taste-archive.ts";

export const tasteReleaseSchema = z.object({ transferId: z.string().uuid(), digest: z.string().regex(/^[a-f0-9]{64}$/), destination: z.string().url(),
	issuedAt: tasteTimestampSchema, signature: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/) }).strict();
export type TasteRelease = z.infer<typeof tasteReleaseSchema>;
export type TasteTransferRecord = { id: string; direction: "outbound" | "inbound"; state: string; digest: string; origin: string; destination: string;
	retention: "retain" | "delete"; revision: number; archive_version: TasteArchiveVersion; history_included?: number; public_key_json: string | null; private_key_json: string | null; release_json: string | null; created_at: string; updated_at: string };
export type TasteTransferState = { revision: number; writable: boolean };

/** Storage methods authenticate the owner and atomically compare revision/state before writing. */
export interface TasteTransferSourceStore<State extends TasteTransferState> {
	read(): Promise<State>;
	export(version: TasteArchiveVersion, options?: { includeHistory?: boolean }): Promise<TasteArchive>;
	load(id: string): Promise<TasteTransferRecord>;
	freeze(record: TasteTransferRecord, expectedRevision: number): Promise<void>;
	release(record: TasteTransferRecord, release: TasteRelease): Promise<void>;
	cancel(record: TasteTransferRecord): Promise<State>;
}

const transferPayload = (release: Omit<TasteRelease, "signature">) => new TextEncoder().encode(JSON.stringify(["matie-taste-release-v1", release.transferId, release.digest, release.destination, release.issuedAt]));

export async function verifyTasteRelease(release: TasteRelease, publicKey: JsonWebKey) {
	const key = await crypto.subtle.importKey("jwk", publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
	if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(release.signature, "base64url"), transferPayload(release)))
		throw new ApiError(403, "TASTE_RELEASE_INVALID", "The old instance's release could not be verified.");
}

/** The same outbound handoff is used by hosted and personal storage adapters. */
export class TasteTransferSource<State extends TasteTransferState> {
	constructor(private store: TasteTransferSourceStore<State>, private origin: string) {}

	async prepare(destination: string, retention: "retain" | "delete", version: TasteArchiveVersion = defaultTasteArchiveVersion, options: { includeHistory?: boolean } = {}) {
		supportedTasteArchiveVersion(version);
		if (!["retain", "delete"].includes(retention) || destination === this.origin) throw new ApiError(400, "TASTE_DESTINATION_INVALID", "Choose another personal instance and whether to keep the old private copy.");
		if (!(await this.store.read()).writable) throw new ApiError(409, "TASTE_BACKUP_READ_ONLY", "This copy cannot start another transfer. Resume or cancel its current transfer.");
		const archive = await this.store.export(version, options);
		if (options.includeHistory && !("history" in archive && archive.history)) throw new ApiError(426, "TASTE_HISTORY_EXPORT_UNAVAILABLE", "This source cannot include conversations in the selected archive. No transfer was started.");
		const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
		const exportedKey = await crypto.subtle.exportKey("jwk", pair.publicKey), privateKey = await crypto.subtle.exportKey("jwk", pair.privateKey);
		// Worker JWKs can enumerate unused WebIDL fields, including private fields, as undefined.
		const publicKey = { kty: exportedKey.kty, crv: exportedKey.crv, x: exportedKey.x, y: exportedKey.y, ext: true, key_ops: ["verify"] };
		const id = randomUUID(), at = new Date().toISOString();
		const handoff = validateTasteArchive({ ...archive, exportedAt: at, source: { ...archive.source, revision: archive.source.revision + 1 }, handoff: { id, destination, publicKey } });
		const digest = tasteArchiveDigest(handoff);
		await this.store.freeze({ id, direction: "outbound", state: "prepared", digest, origin: this.origin, destination, retention,
			revision: handoff.source.revision, archive_version: version, ...(version >= 4 && options.includeHistory ? { history_included: 1 } : {}), public_key_json: JSON.stringify(publicKey), private_key_json: JSON.stringify(privateKey),
			release_json: null, created_at: at, updated_at: at }, archive.source.revision);
		return { transferId: id, digest, archive: handoff };
	}

	async resume(id: string) {
		const transfer = await this.store.load(id);
		if (transfer.state !== "prepared") throw new ApiError(409, "TASTE_TRANSFER_CLOSED", "This transfer is no longer waiting for restoration.");
		const archive = await this.store.export(transfer.archive_version, { includeHistory: Boolean(transfer.history_included) });
		const handoff = validateTasteArchive({ ...archive, exportedAt: transfer.created_at,
			handoff: { id, destination: transfer.destination, publicKey: JSON.parse(transfer.public_key_json!) } });
		if (tasteArchiveDigest(handoff) !== transfer.digest) throw new ApiError(409, "TASTE_TRANSFER_CHANGED", "The source changed after it was frozen. Do not activate the destination.");
		return { transferId: id, digest: transfer.digest, archive: handoff };
	}

	async release(receipt: { transferId: string; digest: string; destination: string }) {
		const transfer = await this.store.load(receipt.transferId);
		if (receipt.digest !== transfer.digest || receipt.destination !== transfer.destination) throw new ApiError(409, "TASTE_RECEIPT_INVALID", "The destination must confirm the same archive and address.");
		if (transfer.state === "released" && transfer.release_json) return JSON.parse(transfer.release_json) as TasteRelease;
		if (transfer.state !== "prepared" || !transfer.private_key_json) throw new ApiError(409, "TASTE_TRANSFER_CLOSED", "This transfer cannot release its source.");
		const payload = { transferId: transfer.id, digest: transfer.digest, destination: transfer.destination, issuedAt: new Date().toISOString() };
		const key = await crypto.subtle.importKey("jwk", JSON.parse(transfer.private_key_json), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
		const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, transferPayload(payload));
		const release: TasteRelease = { ...payload, signature: Buffer.from(signature).toString("base64url") };
		await this.store.release(transfer, release);
		return release;
	}

	async cancel(id: string) {
		const transfer = await this.store.load(id);
		if (transfer.state === "cancelled") return this.store.read();
		if (transfer.state !== "prepared") throw new ApiError(409, "TASTE_TRANSFER_CLOSED", "A released transfer cannot be cancelled. The destination owns future changes.");
		return this.store.cancel(transfer);
	}
}
