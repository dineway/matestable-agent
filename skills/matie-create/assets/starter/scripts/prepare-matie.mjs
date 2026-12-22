import sharp from "sharp";
import { installMatieAssets, presetPreview } from "@matestable/matie-client-sdk/assets";
import { fetchPresetSheet } from "@matestable/matie-server-sdk/avatar/preset";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const { preset } = JSON.parse(await readFile(new URL("../matie-preset.json", import.meta.url), "utf8"));
const directory = fileURLToPath(new URL("../public/", import.meta.url));
await installMatieAssets(directory, {
 preset,
 loadPreset: look => fetchPresetSheet("https://matestable.com", look),
});
export const preview = await presetPreview(directory, preset, sharp);
