import { ApiError } from "@matestable/matie-contracts/errors";
import { personalModelSchema } from "@matestable/matie-contracts/personal-settings";
import { z } from "zod";
import { boundedJson } from "../http/body.js";
import { personalRuntimeModel } from "./model-selection.js";
import { type ModelConnection, providerAddress } from "./model.js";
import type { PersonalSettingsStore } from "./settings.js";
import type { PersonalDatabase } from "./database.js";

export const listModelsInput = personalModelSchema.pick({ baseUrl: true }).strict();
export const testModelInput = z.object({ version: z.number().int().nonnegative() }).strict();

/** Ask only the endpoint bound to this host's secret. Never relay upstream error bodies. */
export async function availableModels(input: unknown, connection: ModelConnection, signal: AbortSignal) {
  const configured = listModelsInput.safeParse(input);
  if (!configured.success)
    throw new ApiError(400, "MATIE_MODEL_ADDRESS_INVALID", "Use the HTTPS API base address without a key or query.");
  const base = providerAddress(configured.data.baseUrl, connection);
  try {
    const response = await (connection.fetch ?? fetch)(base + "/models", {
      headers: { Authorization: "Bearer " + connection.apiKey, Accept: "application/json" },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    if ([401, 403].includes(response.status))
      throw new ApiError(
        403,
        "MATIE_MODEL_KEY_REJECTED",
        "Your provider rejected the saved key. Check its permissions.",
      );
    if (!response.ok) throw new Error();
    const body = await boundedJson(response, 4_000_000);
    const ids = new Set<string>();
    if (Array.isArray(body.data))
      for (const row of body.data) {
        if (
          typeof row?.id === "string" &&
          row.id.trim() &&
          row.id.length <= 200 &&
          !row.id.includes(connection.apiKey!)
        )
          ids.add(row.id.trim());
        if (ids.size >= 1000) break;
      }
    if (!ids.size) throw new Error();
    return { models: [...ids] };
  } catch (error) {
    if (error instanceof ApiError && error.code === "MATIE_MODEL_KEY_REJECTED") throw error;
    throw new ApiError(
      502,
      "MATIE_MODEL_LIST_UNAVAILABLE",
      "Could not list models. Enter the provider’s model ID manually.",
    );
  }
}

export async function testModel(
  input: unknown,
  store: PersonalSettingsStore,
  db: PersonalDatabase,
  userId: string,
  connection: ModelConnection,
  signal: AbortSignal,
) {
  const current = await store.read(),
    submitted = testModelInput.safeParse(input);
  if (!submitted.success || submitted.data.version !== current.version)
    throw new ApiError(409, "MATIE_SETTINGS_CHANGED", "Save the selected model before testing.");
  const started = Date.now();
  const model = personalRuntimeModel(
    db,
    userId,
    { ...current.model, maxOutputTokens: Math.min(512, current.model.maxOutputTokens) },
    connection,
    "game",
  );
  const probe = {
    instructions: "Reply only with OK.",
    messages: [{ role: "user" as const, content: "Connection test" }],
  };
  let replied = false;
  for await (const text of model(probe, AbortSignal.any([signal, AbortSignal.timeout(35_000)])))
    if (text.trim()) replied = true;
  if (!replied) throw new ApiError(502, "MATIE_MODEL_EMPTY", "The model did not return any text.");
  return { model: current.model.model, latencyMs: Date.now() - started };
}
