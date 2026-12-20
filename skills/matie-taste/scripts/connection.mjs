import { access, lstat, mkdir, readFile, realpath, readdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";

const registry = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "matie", "connections");
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const [command, workspace, executable] = process.argv.slice(2);
async function readPreparation(directory) {
 const prepared = JSON.parse(await readFile(join(directory, "preparation.json"), "utf8"));
 if (!["matie-preparation/1", "matie-agent-session/1"].includes(prepared.format) || !uuid.test(prepared.id) || prepared.progress?.note !== "ready" || !prepared.progress.destination)
  throw new Error("Choose a completed Matie preparation from this Agent.");
 return prepared;
}
try {
 if (command === "register" && workspace && executable && isAbsolute(workspace) && isAbsolute(executable)) {
  const directory = await realpath(workspace);
  const tool = await realpath(executable);
  if (!(await lstat(tool)).isFile()) throw new Error("Choose the registered Agent command.");
  const prepared = await readPreparation(directory);
  await mkdir(registry, { recursive: true, mode: 0o700 });
  const target = join(registry, prepared.id + ".json");
  const temporary = join(registry, randomUUID() + ".tmp");
  await writeFile(temporary, JSON.stringify({ directory, tool }), { mode: 0o600, flag: "wx" });
  await rename(temporary, target);
  console.log(JSON.stringify({ registered: prepared.progress.name, city: prepared.city }));
 } else if (command === "list" && !workspace) {
  const files = await readdir(registry).catch(error => { if (error.code === "ENOENT") return []; throw error; });
  const choices = [];
  const accountGroups=new Map();
  for (const file of files.sort()) {
   if (!file.endsWith(".json") || !uuid.test(file.slice(0,-5))) continue;
   try {
    const { directory, tool } = JSON.parse(await readFile(join(registry, file), "utf8"));
    if (!isAbsolute(directory) || !isAbsolute(tool)) continue;
    const prepared = await readPreparation(directory);
    if (prepared.id !== file.slice(0,-5)) continue;
    await access(tool);
    const accountKey = prepared.tasteAccountId
     ? new URL(prepared.progress.chatUrl ?? prepared.progress.destination).origin + "/" + prepared.tasteAccountId : prepared.id;
    if (!accountGroups.has(accountKey)) accountGroups.set(accountKey, accountGroups.size + 1);
    choices.push({ name: prepared.progress.name, city: prepared.city, tasteAccount:accountGroups.get(accountKey), directory, tool });
   } catch { /* A stale entry is not a usable private connection. */ }
  }
  console.log(JSON.stringify(choices));
 } else throw new Error("Use list or register <absolute-workspace> <absolute-matie-onboard-command>.");
} catch (error) {
 console.error(error.message);
 process.exitCode = 1;
}
