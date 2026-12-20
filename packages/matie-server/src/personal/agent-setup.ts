import { createHash, randomUUID } from "node:crypto";
import type { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { avatarPreset, presetFromSprite, presetSprite } from "@matestable/matie-contracts/avatar-catalog";
import { firstTasteNotes, independentHandoffSchema } from "@matestable/matie-contracts/onboarding";
import { defaultPersonalCharacter, defaultPersonalModel } from "@matestable/matie-contracts/personal-settings";
import { defaultPersonalGameConfig, personalGameConfigSchema } from "@matestable/matie-contracts/travel/personal-game";
import type { PersonalRequestContext } from "./http.ts";
import { PersonalGame } from "./game.ts";
import { insertPersonalRow } from "./mutations.ts";
import { PersonalSettingsStore } from "./settings.ts";
import {
  personalMemorySchema,
  personalSourceSchema,
  personalTasteOwner,
  preparePersonalSource,
} from "./taste-store.ts";

type SetupContext = Pick<
  PersonalRequestContext,
  "db" | "userId" | "modelKeyAvailable" | "game" | "agentSetupAllowed" | "deploymentPreset"
>;

export async function connectPlayground(context: SetupContext, input: z.infer<typeof independentHandoffSchema>) {
  const { db, userId } = context;
  if (!userId) throw new ApiError(401, "MATIE_SIGN_IN_REQUIRED", "Sign in as the owner of this private Playground.");
  if (!context.agentSetupAllowed) throw new ApiError(403, "MATIE_SETUP_UNAVAILABLE", "Owner setup is closed.");
  const profile = independentHandoffSchema.parse(input);
  if (context.deploymentPreset && context.deploymentPreset !== profile.avatar)
    throw new ApiError(409, "MATIE_PRESET_MISMATCH", "Deploy the selected look before connecting this Playground.");
  const digest = createHash("sha256").update(JSON.stringify(profile)).digest("hex");
  const mutation = randomUUID(),
    at = (context.game?.now?.() ?? new Date()).toISOString();
  const config = personalGameConfigSchema.parse({
    ...(context.game?.initialConfig ?? defaultPersonalGameConfig),
    city: profile.city,
    showcase: false,
  });
  const character = {
    ...defaultPersonalCharacter,
    name: profile.name,
    avatar: presetSprite(avatarPreset(profile.avatar)!),
  };
  const notes = firstTasteNotes(profile.taste).map((note) => personalMemorySchema.parse(note));
  const taste = notes.length
    ? preparePersonalSource(
        { fields: [], cabinets: [] },
        personalSourceSchema.parse({
          kind: "owner",
          direct: true,
          reference: "owner:guided-onboarding",
          title: "My first Taste answers",
          text: [...new Set([...profile.taste.evidence, ...notes.map((note) => note.text)])].join("\n"),
        }),
        notes,
        mutation,
      )
    : [];

  // Only the winning insert has this mutation ID. A retry cannot overwrite later owner edits.
  await db.batch([
    {
      sql: `INSERT OR IGNORE INTO matie_personal_instance(id,owner_id,last_mutation,setup_digest,created_at,updated_at)
    VALUES ('personal',?,?,?,?,?)`,
      values: [userId, mutation, digest, at, at],
    },
    insertPersonalRow("matie_personal_public_taste", { id: "personal", updated_at: at }, mutation),
    insertPersonalRow(
      "matie_personal_settings",
      {
        id: "personal",
        version: 1,
        character_json: JSON.stringify(character),
        model_json: JSON.stringify(defaultPersonalModel),
        showcase: 0,
        updated_at: at,
      },
      mutation,
    ),
    insertPersonalRow(
      "matie_game_account",
      {
        id: "personal",
        config_json: JSON.stringify(config),
        coins: config.rules.starterCoins,
        supplies_day: at.slice(0, 10),
        created_at: at,
        updated_at: at,
      },
      mutation,
    ),
    ...taste,
  ]);
  await personalTasteOwner(db, userId);
  const [saved] = await db.all<{ setup_digest: string | null }>({
    sql: "SELECT setup_digest FROM matie_personal_instance WHERE id='personal' AND owner_id=?",
    values: [userId],
  });
  if (saved?.setup_digest !== digest)
    throw new ApiError(
      409,
      "MATIE_PLAYGROUND_BOUND",
      "This Playground already has a Matie. Reopen it to make changes.",
    );
  const game = new PersonalGame(db, userId, context.game?.now);
  await game.initialize();
  const [settings, world, [memory]] = await Promise.all([
    new PersonalSettingsStore(db, userId).read(),
    game.packingOptions(),
    db.all<{ count: number }>({
      sql: "SELECT count(*) AS count FROM matie_personal_memories WHERE deleted_at IS NULL",
    }),
  ]);
  return {
    runId: profile.runId,
    name: settings.character.name,
    city: world.city,
    avatar: presetFromSprite(settings.character.avatar.src)?.id ?? "custom",
    memoryCount: memory.count,
    playgroundReady: true,
    modelKeyAvailable: context.modelKeyAvailable,
  };
}
