export type AssetInstallation = { version: string; written: number; removed: number; preserved: string[] };
export function installMatieAssets(publicDirectory: string, options?: { sourceRoot?: string }): Promise<AssetInstallation>;
