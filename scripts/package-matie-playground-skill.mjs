import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve, join, relative } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { prepareTemplate } from "../skills/matie-create/scripts/prepare-template.mjs";

const directory = resolve("public/skills"), staging = await mkdtemp(join(tmpdir(), "matie-public-skills-"));
const downloads = {
 "matie-travel": "## Download\n\n[Download Matie Travel](../matie-travel.tar.gz) and install the extracted folder.",
 "matie-takeway": "## Download\n\n[Download Matie Takeaway](../matie-takeway.tar.gz) and install the extracted folder.",
 "matie-takeaway": "## Download\n\n[Download Matie Takeaway](../matie-takeaway.tar.gz) and install the extracted folder.",
 "matie-playground-build": "## Download\n\n[Download the skill and starter](../matie-playground-build.tar.gz). Extract the archive before following relative resource paths.",
 "matie-create": "## Install Matie Taste\n\n[Download Matie Taste](../matie-taste.tar.gz) and install the extracted `matie-taste` folder in your Agent. Follow the [connection guide](../matie-taste/references/connection.md) to use it in future conversations.",
 "matie-taste": "## Install Matie Taste\n\n[Download Matie Taste](../matie-taste.tar.gz), extract it, and install the whole folder in your Agent. Follow the [connection guide](references/connection.md) to use your existing Matie.",
};
await mkdir(directory, { recursive: true });
try {
 for (const [name, download] of Object.entries(downloads)) {
  const sourceName = name === "matie-takeaway" ? "matie-takeway" : name;
  const source = resolve("skills", sourceName), target = join(staging, name);
  await cp(source, target, { recursive: true, filter: path => {
   const local = relative(source, path);
   return !local || !local.startsWith("assets/starter") && !local.split("/").some(part => part.startsWith(".") || ["node_modules", "dist", "outputs"].includes(part));
  } });
  if (sourceName !== name) {
   const path = join(target, "SKILL.md");
   await writeFile(path, (await readFile(path, "utf8")).replace(`name: ${sourceName}\n`, `name: ${name}\n`));
  }
  const starter = join(target, "assets/starter");
  if (name === "matie-create") {
   await prepareTemplate(starter);
   await mkdir(join(directory, name, "scripts"), { recursive: true });
   await cp(join(target, "scripts/onboarding-form.mjs"), join(directory, name, "scripts/onboarding-form.mjs"));
   await cp(join(target, "scripts/onboarding-form.mjs"), join(directory, name, "onboarding-form.mjs"));
  }
  else if (name === "matie-playground-build") execFileSync(process.execPath, [resolve("skills/matie-playground-build/scripts/project.mjs"), "create", starter], { stdio: "pipe" });
  const archive = resolve(directory, `${name}.tar.gz`), temporary = archive + `.${randomUUID()}.tmp`;
  const entries = name === "matie-create" ? [`${name}/scripts`, `${name}/assets`] : [name];
  try {
   execFileSync("tar", ["-czf", temporary, "-C", staging, ...entries], { stdio: "inherit", env: { ...process.env, COPYFILE_DISABLE: "1" } });
   await rename(temporary, archive);
  } finally { await rm(temporary, { force: true }); }
  if (name === "matie-create") {
   const manifest = JSON.parse(await readFile(join(starter,"sdk-artifacts.json"),"utf8"));
   const bundles = manifest.packages.filter(pkg => ["@matestable/matie-contracts","@matestable/matie-server-sdk"].includes(pkg.name));
   const lean = join(directory, "matie-onboard-tools.tar.gz"), stagingArchive = lean+"."+randomUUID()+".tmp";
   try {
    execFileSync("tar",["-czf",stagingArchive,"-C",staging,name+"/scripts",name+"/assets/starter/sdk-artifacts.json",...bundles.map(pkg=>name+"/assets/starter/vendor/"+pkg.file)],{env:{...process.env,COPYFILE_DISABLE:"1"}});
    await rename(stagingArchive,lean);
   } finally {await rm(stagingArchive,{force:true});}
  }
  const skill = await readFile(join(target, "SKILL.md"), "utf8");
  await mkdir(join(directory, name), { recursive: true });
  const references = join(directory, name, "references");
  await rm(references, { recursive: true, force: true });
  if (name !== "matie-travel") await cp(join(target, "references"), references, { recursive: true });
  await writeFile(join(directory, name, "SKILL.md"), `${skill.trimEnd()}\n\n${download}\n`);
 }
 const skills = Object.keys(downloads).filter(name => name !== "matie-takeaway");
 await cp(resolve("LICENSE"), join(staging, "LICENSE"));
 const combined = join(directory, "matie-skills.tar.gz");
 const temporary = combined + "." + randomUUID() + ".tmp";
 try {
  execFileSync("tar", ["-czf", temporary, "-C", staging, "LICENSE", ...skills], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  await rename(temporary, combined);
 } finally { await rm(temporary, { force: true }); }
} finally { await rm(staging, { recursive: true, force: true }); }
console.log("Prepared the public Matie skills and their retained starter files.");
