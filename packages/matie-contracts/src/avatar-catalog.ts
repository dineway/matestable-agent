import rows from "./avatar-catalog-data.ts";
import type { MatieAvatar } from "./avatar.ts";

export const presetCatalog = rows;
export type AvatarPreset = (typeof rows)[number];
const byId = new Map(rows.map((row) => [row.id, row]));
export const defaultPresetId = "bird/shadebird";
export function avatarPreset(id: string | undefined) {
  return id ? byId.get(id === "shadebird" || id === "kopbit" ? "bird/" + id : id) : undefined;
}
export const presetFolder = (pet: AvatarPreset) => "/images/matie/avatar/" + pet.id;
export const presetPortrait = (pet: AvatarPreset) => presetFolder(pet) + "/avatar.webp";
export function presetSprite(pet: AvatarPreset): MatieAvatar {
  return {
    src: presetFolder(pet) + "/" + pet.sheet,
    alt: pet.name,
    width: 1536,
    height: pet.version === 2 ? 2288 : 1872,
    spriteVersionNumber: pet.version === 2 ? 2 : 1,
  };
}
export function sampleAvatarPresets(count = 5, preferred?: AvatarPreset) {
  const collections = new Map<string, AvatarPreset[]>();
  for (const row of rows) {
    const key = row.id.split("/")[0];
    const items = collections.get(key);
    if (items) items.push(row);
    else collections.set(key, [row]);
  }
  if (preferred) collections.delete(preferred.id.split("/")[0]);
  const remaining = [...collections.values()],
    choices = preferred && count > 0 ? [preferred] : [];
  while (remaining.length && choices.length < count) {
    const [group] = remaining.splice(Math.floor(Math.random() * remaining.length), 1);
    choices.push(group[Math.floor(Math.random() * group.length)]);
  }
  return choices;
}

export function presetFromSprite(src?: string) {
  if (!src) return undefined;
  const path = src.replace(/^\/images\/matie\/(shadebird|kopbit)\//, "/images/matie/avatar/bird/$1/");
  return rows.find((p) => presetFolder(p) + "/" + p.sheet === path);
}
