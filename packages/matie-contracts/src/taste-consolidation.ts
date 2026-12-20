import { z } from "zod";
import { tasteTimestampSchema } from "./timestamps.js";

export const consolidationBasisSchema = z.object({ id: z.string().min(1).max(160), version: z.number().int().positive() }).strict();
export const consolidationEvidenceSchema = consolidationBasisSchema.extend({ quote: z.string().trim().min(1).max(1000) }).strict();
export const consolidationKindSchema = z.enum(["equivalent", "tension", "connection"]);
export const consolidationProposalSchema = z.object({ kind: consolidationKindSchema, text: z.string().trim().min(1).max(800), evidence: z.array(consolidationEvidenceSchema).min(2).max(6) }).strict();
export const consolidationResponseSchema = z.object({ connections: z.array(consolidationProposalSchema).max(8) }).strict();
export const consolidatedTasteSchema = consolidationProposalSchema.extend({ id: z.string().regex(/^[a-f0-9]{64}$/), createdAt: tasteTimestampSchema }).strict();
export const consolidationDismissalSchema = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/), kind: consolidationKindSchema,
 evidence: z.array(consolidationBasisSchema).min(2).max(6), dismissedAt: tasteTimestampSchema }).strict();
export const consolidationQuerySchema = z.object({ query: z.string().trim().max(200).default(""), offset: z.number().int().min(0).max(20_000).default(0), limit: z.number().int().min(1).max(20).default(20) }).strict();
export const consolidationViewSchema = z.object({ connections: z.array(consolidatedTasteSchema), reviewed: z.number().int().nonnegative(), total: z.number().int().nonnegative(), totalConnections: z.number().int().nonnegative(), nextOffset: z.number().int().nullable() });
export type ConsolidationKind = z.infer<typeof consolidationKindSchema>;
export type ConsolidationProposal = z.infer<typeof consolidationProposalSchema>;
export type ConsolidatedTaste = z.infer<typeof consolidatedTasteSchema>;
export type ConsolidationDismissal = z.infer<typeof consolidationDismissalSchema>;
