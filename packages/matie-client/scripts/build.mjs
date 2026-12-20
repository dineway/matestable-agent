import { spawnSync } from "node:child_process";
import { readdir, copyFile, mkdir, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
await rm("dist", { recursive: true, force: true });
const result = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"], { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);
for (const file of await readdir("src", { recursive: true })) {
 if (!file.endsWith(".css")) continue;
 const target = join("dist", file); await mkdir(dirname(target), { recursive: true }); await copyFile(join("src", file), target);
}
