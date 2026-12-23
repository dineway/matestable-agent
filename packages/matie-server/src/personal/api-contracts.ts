import { z } from "zod";
import { tasteArchiveSchema, tasteArchiveVersionSchema, defaultTasteArchiveVersion } from "./taste-archive.ts";
import { tasteReleaseSchema } from "./taste-transfer.ts";

const transferId = z.string().min(1).max(160), digest = z.string().regex(/^[a-f0-9]{64}$/);
export const personalStatusSchema = z.object({ initialized: z.boolean(), owner: z.boolean(), signedIn: z.boolean(), setupAvailable: z.boolean() });
export const transferStatusSchema = z.object({ canReceive: z.boolean().optional(), writable: z.boolean(), revision: z.number().int(), transfers: z.array(z.object({
 id: transferId, direction: z.enum(["outbound", "inbound"]), state: z.enum(["prepared", "released", "cancelled", "restored", "activated"]),
 digest, origin: z.string(), destination: z.string(), retention: z.enum(["retain", "delete"]), updated_at: z.string(),
})) });
export const transferBundleSchema = z.object({ transferId, digest, archive: tasteArchiveSchema });
export const transferReceiptSchema = z.object({ transferId, digest, destination: z.string(), state: z.enum(["restored", "activated"]) });
export const transferInputs = {
 prepare: z.object({ destination: z.string().min(1).max(2048), retention: z.enum(["retain", "delete"]), archiveVersion: tasteArchiveVersionSchema.default(defaultTasteArchiveVersion), includeHistory: z.boolean().optional() }).strict(),
 resume: z.object({ id: transferId }).strict(),
 restore: z.object({ archive: tasteArchiveSchema }).strict(),
 release: transferReceiptSchema.pick({ transferId: true, digest: true, destination: true }).strict(),
 activate: tasteReleaseSchema,
 cancel: z.object({ id: transferId }).strict(),
 recover: z.object({ id: transferId, confirmation: z.literal("replace-unavailable-source") }).strict(),
};
