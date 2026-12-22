import type { AvatarPreset } from "@matestable/matie-contracts/avatar-catalog";
export function presetPreview(publicDirectory: string, preset: string, sharp: (input: Uint8Array) => unknown): Promise<{ src: string; poster: string } | null>;
export type AssetInstallation = { version: string; written: number; removed: number; preserved: string[] };
export function installMatieAssets(publicDirectory: string, options?: { sourceRoot?: string; preset?: string; loadPreset?: (look: AvatarPreset) => Promise<Uint8Array> }): Promise<AssetInstallation>;
