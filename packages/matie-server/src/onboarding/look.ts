import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { avatarPreset, type AvatarPreset, presetFolder } from "@matestable/matie-contracts/avatar-catalog";
import { onboardRelayKeySchema } from "@matestable/matie-contracts/onboarding";
export async function readLookAccess(directory: string) {
  try {
    const saved = JSON.parse(await readFile(join(directory, "draft-look-access.json"), "utf8"));
    return { origin: new URL(saved.origin).origin, key: onboardRelayKeySchema.parse(saved.key) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
async function request(access: { origin: string; key: string }, action: string, preset?: string) {
  const response = await fetch(new URL("/api/matie/onboard/look/", access.origin), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: "Bearer agent." + access.key, "Content-Type": "application/json" },
    body: JSON.stringify({ action, preset }),
  });
  if (!response.ok) throw Error("Could not retrieve the saved draft look. Retry before creating your Matie.");
  const row = (await response.json()) as { preset: string };
  const result = avatarPreset(row.preset);
  if (!result) throw Error("Unknown draft look.");
  return result;
}
export async function privateLookLink(directory: string, url: URL, preset: string) {
  const keyFile = join(directory, "draft-look-access.json");
  const candidate = { origin: url.origin, key: randomBytes(32).toString("hex") };
  await writeFile(keyFile, JSON.stringify(candidate), { mode: 0o600, flag: "wx" }).catch((error) => {
    if (error.code !== "EEXIST") throw error;
  });
  const access = await readLookAccess(directory);
  if (!access || access.origin !== url.origin) throw Error("Use the original setup site.");
  await request(access, "open", preset);
  const fragment = new URLSearchParams(url.hash.slice(1));
  fragment.set(
    "look",
    createHash("sha256")
      .update("preset/" + access.key)
      .digest("hex"),
  );
  url.hash = fragment.toString();
  return url.href;
}
export async function finalDraftPreset(directory: string, preset: string) {
  const access = await readLookAccess(directory);
  return access ? request(access, "finish") : avatarPreset(preset)!;
}
export async function fetchPresetSheet(origin: string, preset: AvatarPreset) {
  const base = new URL(origin);
  if (
    base.protocol !== "https:" &&
    !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))
  )
    throw Error("Choose a secure preset origin.");
  const r = await fetch(new URL(presetFolder(preset) + "/" + preset.sheet, base), {
    redirect: "error",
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
