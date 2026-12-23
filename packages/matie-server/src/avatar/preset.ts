import { createHash } from "node:crypto";
import { presetFolder, type AvatarPreset } from "@matestable/matie-contracts/avatar-catalog";

// Use the same library ID before and after a move, even when the receiving Site bundles another preset.
export function presetLibraryId({ sha256 }: AvatarPreset) {
  return [sha256.slice(0, 8), sha256.slice(8, 12), "5" + sha256.slice(13, 16), "8" + sha256.slice(17, 20), sha256.slice(20, 32)].join("-");
}

export async function fetchPresetSheet(origin: string, preset: AvatarPreset, send: typeof fetch = fetch) {
  const base = new URL(origin);
  if (
    base.protocol !== "https:" &&
    !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))
  )
    throw Error("Choose a secure preset origin.");
  const r = await send(new URL(presetFolder(preset) + "/" + preset.sheet, base), {
    redirect: "manual",
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok || !r.body) throw Error("Could not download the chosen Matie.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > preset.bytes) throw Error("Invalid sprite size.");
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  if (size !== preset.bytes || createHash("sha256").update(data).digest("hex") !== preset.sha256)
    throw Error("The selected sprite could not be verified.");
  return data;
}
