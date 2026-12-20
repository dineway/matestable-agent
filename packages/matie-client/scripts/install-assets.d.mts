import type { AvatarPreset } from "@matestable/matie-contracts/avatar-catalog";
export type AssetInstallation = { version: string; written: number; removed: number; preserved: string[] };
export function installMatieAssets(publicDirectory: string, options?: { sourceRoot?: string; preset?: string; loadPreset?: (look: AvatarPreset) => Promise<Uint8Array> }): Promise<AssetInstallation>;
