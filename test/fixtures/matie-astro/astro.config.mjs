import { defineConfig } from "astro/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
 publicDir: fileURLToPath(new URL("../../../packages/matie-client/assets/", import.meta.url)),
 output: "server",
 devToolbar: { enabled: false },
});
