import { readFile, writeFile, access } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Share the controllers used by multiple Astro entries without pulling in the map renderer or chat. */
const sharedControllers = {
  name: "matie-playground",
  minShareCount: 2,
  test: /\/matie-client-sdk\/(?:src|dist)\/(?:playground|travel|avatar|maps|browser|http|personal\/(?:world|game-panel))/,
};
export const playgroundClientBuild = {
 client: {
  build: { rolldownOptions: { output: { codeSplitting: { groups: [sharedControllers] } } } },
 },
};

/** Adapt the Cloudflare build entry to Sites' Worker ESM hosting contract. */
export function prepareAstroSites() {
 return {
  name: "matie-sites-output",
  hooks: {
   "astro:build:done": async ({ dir }: { dir: URL }) => {
    const server = resolve(fileURLToPath(dir), "../server");
    const configuration = resolve(server, "wrangler.json");
    const wrangler = JSON.parse(await readFile(configuration, "utf8"));
    const entry = resolve(server, wrangler.main), path = relative(server, entry).replaceAll("\\", "/");
    if (path.startsWith("../") || !/\.(?:mjs|js)$/.test(path)) throw new Error("Astro must produce a Worker module inside dist/server.");
    await access(entry);
    if (path !== "index.js") await writeFile(resolve(server, "index.js"), `export { default } from ${JSON.stringify(`./${path}`)};\n`);
    wrangler.main = "index.js";
    delete wrangler.jsx_factory; delete wrangler.jsx_fragment;
    await writeFile(configuration, JSON.stringify(wrangler, null, 2) + "\n");
   },
  },
 };
}
