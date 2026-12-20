import type { PersonalDatabase } from "./database.ts";
import type { PersonalModel } from "./settings.ts";
import { personalTextModel, type ModelConnection } from "./model.ts";
import { PersonalModelRunner } from "./model-runner.ts";

export function personalRuntimeModel(db: PersonalDatabase, ownerId: string, model: PersonalModel, connection: ModelConnection, scope: "taste" | "game" = "taste") {
 return model.mode === "codex" ? new PersonalModelRunner(db, ownerId).model(model, scope) : personalTextModel(model, connection);
}
