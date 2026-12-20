export interface MatieUpgradeOptions {
 projectDirectory: string;
 baselineDirectory: string;
 releaseDirectory: string;
 outputDirectory: string;
 allowUnpublished?: boolean;
}
export interface MatieUpgradeReport {
 format: "matie-upgrade/1";
 ready: boolean;
 source: "source-copy" | "sdk";
 published: boolean;
 from: { name: string; version: string }[] | null;
 to: { name: string; version: string }[];
 issues: { path: string; reason: string }[];
 preserved: string[];
 migrations: { path: string; sources: string[] }[];
 changes: { path: string; before: string | null; after: string | null }[];
 next: string[];
}
export function prepareMatieUpgrade(options: MatieUpgradeOptions): Promise<MatieUpgradeReport>;
