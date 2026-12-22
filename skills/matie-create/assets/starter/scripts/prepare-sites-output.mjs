import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { prepareAstroSites } from "@matestable/matie-server-sdk/sites/astro";

export async function prepareSitesOutput() {
 await prepareAstroSites().hooks["astro:build:done"]({ dir: new URL("../dist/client/", import.meta.url) });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await prepareSitesOutput();
