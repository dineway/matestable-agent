import { readFile, writeFile, access } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

export async function prepareSitesOutput() {
 const server = fileURLToPath(new URL("../dist/server/", import.meta.url));
 const configuration = resolve(server, "wrangler.json");
 const wrangler = JSON.parse(await readFile(configuration, "utf8"));
 const entry = resolve(server, wrangler.main);
 const path = relative(server, entry).replaceAll("\\", "/");
 if (path.startsWith("../") || !/\.(?:mjs|js)$/.test(path)) throw new Error("Astro must produce a Worker module inside dist/server.");
 await access(entry);
 if (path !== "index.js") await writeFile(resolve(server, "index.js"), `export { default } from ${JSON.stringify(`./${path}`)};\n`);
 wrangler.main = "index.js";
 delete wrangler.jsx_factory;
 delete wrangler.jsx_fragment;
 await writeFile(configuration, JSON.stringify(wrangler, null, 2) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await prepareSitesOutput();
