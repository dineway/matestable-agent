import { preview } from "./prepare-matie.mjs";
import { parseArgs } from "node:util";
import { build, dev } from "astro";
import { readExecutionProfile } from "./execution-profile.mjs";
import { prepareSitesOutput } from "./prepare-sites-output.mjs";

const define = { "import.meta.env.MATIE_PLAYGROUND_PREVIEW": JSON.stringify(preview) };
const [command, ...args] = process.argv.slice(2);
if (!["dev", "build"].includes(command)) throw new Error("Expected dev or build.");
const { values } = parseArgs({ args, options: { port: { type: "string" }, host: { type: "string" }, strictPort: { type: "boolean" } } });
if (command === "build") {
 await build({ vite: { define } });
 await prepareSitesOutput();
} else {
 const host = values.host ?? (readExecutionProfile() === "managed-linux" ? "0.0.0.0" : "127.0.0.1");
 const port = Number(values.port ?? 5173);
 if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Choose a port between 1 and 65535.");
 const server = await dev({ server: { host, port }, vite: { define, server: { strictPort: values.strictPort ?? true } } });
 for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => { await server.stop(); process.exit(0); });
}
