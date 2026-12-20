import { z } from "zod";
export const maintenanceRunSchema = z.object({ retry: z.boolean().default(false), steps: z.number().int().min(1).max(4).default(1) }).strict();
export const maintenanceTaskStatusSchema = z.object({ task: z.string(), state: z.enum(["read-only", "current", "needs-attention", "running", "pending"]),
 processed: z.number(), total: z.number(), error: z.object({ code: z.string().nullable(), message: z.string().nullable() }).nullable(), updatedAt: z.string().nullable() });
export const maintenanceStatusSchema = maintenanceTaskStatusSchema.extend({ tasks: z.array(maintenanceTaskStatusSchema).max(2).optional() });
export const maintenanceConnectionSchema = z.object({ id: z.string(), label: z.string(), created_at: z.string(), revoked_at: z.string().nullable(), last_used_at: z.string().nullable() });
export type MaintenanceStatus = z.infer<typeof maintenanceStatusSchema>;
export type MaintenanceConnection = z.infer<typeof maintenanceConnectionSchema>;
