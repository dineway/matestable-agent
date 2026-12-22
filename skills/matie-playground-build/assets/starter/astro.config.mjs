import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import { installMatieAssets } from "@matestable/matie-client-sdk/assets";
import { playgroundClientBuild, prepareAstroSites } from "@matestable/matie-server-sdk/sites/astro";
import { fileURLToPath } from "node:url";

await installMatieAssets(fileURLToPath(new URL("./public/", import.meta.url)));
export default defineConfig({
 output: "server", session: false, devToolbar: { enabled: false },
 adapter: cloudflare({ imageService: "passthrough", inspectorPort: false }),
 server: { host: process.env.SITES_MANAGED_LINUX_CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1" },
 vite: { environments: playgroundClientBuild },
 integrations: [prepareAstroSites()],
});
