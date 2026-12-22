import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import { playgroundClientBuild } from "@matestable/matie-server-sdk/sites/astro";
import { sites } from "./scripts/vite/sites-vite-plugin.ts";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { configureToolEnvironment } from "./scripts/tool-environment.mjs";

configureToolEnvironment(process.cwd());
const managed = readExecutionProfile() === "managed-linux";
export default defineConfig({
 output: "server",
 session: false,
 adapter: cloudflare({ imageService: "passthrough", inspectorPort: false }),
 devToolbar: { enabled: false },
 server: { host: managed ? "0.0.0.0" : "127.0.0.1" },
 vite: { environments: playgroundClientBuild, plugins: [sites({ mockAuth: !managed })], server: { ...(managed ? { allowedHosts: ["terminal.local"] } : {}), ...(process.env.CODEX_SANDBOX === "seatbelt" ? { watch: { useFsEvents: false, usePolling: true } } : {}) } },
});
