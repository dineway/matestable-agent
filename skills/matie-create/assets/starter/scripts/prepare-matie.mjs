import { installMatieAssets } from "@matestable/matie-client-sdk/assets";
import { fetchPresetSheet } from "@matestable/matie-server-sdk/avatar/preset";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const { preset } = JSON.parse(await readFile(new URL("../matie-preset.json", import.meta.url), "utf8"));
await installMatieAssets(fileURLToPath(new URL("../public/", import.meta.url)), {
 preset,
 loadPreset: look => fetchPresetSheet("https://matestable.com", look),
});
