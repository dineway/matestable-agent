import { readFile, writeFile, access, readdir } from "node:fs/promises";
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
    if (path !== "index.js") {
     const worker = JSON.stringify(`./${path}`);
     // Discover shared chunks from this build. Start their downloads with the HTML response
     // instead of waiting for the browser to resolve two more levels of module imports.
     const assets = await readdir(resolve(fileURLToPath(dir), "_astro")).catch(() => []);
     const link = assets.filter(file => /^(?:matie-playground|rolldown-runtime)\.[\w-]+\.js$/.test(file))
      .map(file => `</_astro/${file}>; rel=modulepreload; as=script`).join(", ");
     const source = !link ? `export { default } from ${worker};\n` : `import worker from ${worker};
export default {
 ...worker,
 async fetch(request, env, context) {
  const response = await worker.fetch(request, env, context);
  if (request.method !== "GET" || request.headers.has("X-Matie-Region") || !response.ok ||
      !response.headers.get("content-type")?.startsWith("text/html") || new URL(request.url).pathname !== "/") return response;
  const result = new Response(response.body, response);
  result.headers.append("Link", ${JSON.stringify(link)});
  return result;
 }
};
`;
     await writeFile(resolve(server, "index.js"), source);
    }
    wrangler.main = "index.js";
    delete wrangler.jsx_factory; delete wrangler.jsx_fragment;
    await writeFile(configuration, JSON.stringify(wrangler, null, 2) + "\n");
   },
  },
 };
}
