import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, stat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("the onboarding renderer can be imported without CLI module metadata", async () => {
 const source = await readFile(new URL("../skills/matie-create/scripts/onboarding-form.mjs", import.meta.url), "utf8");
 const module = `import.meta.main = undefined;\nimport.meta.url = undefined;\n${source}`;
 const { renderOnboardingForm } = await import(`data:text/javascript;base64,${Buffer.from(module).toString("base64")}`);
 assert.equal(typeof renderOnboardingForm, "function");
});

test("onboarding tools work after extraction and Matie Taste is the installable skill", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-skill-download-"));
 try {
  execFileSync(process.execPath, ["scripts/package-matie-playground-skill.mjs"], { stdio: "pipe" });
  const archive = resolve("public/skills/matie-create.tar.gz");
  const files = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).split("\n");
  assert.ok(files.includes("matie-create/assets/starter/.openai/hosting.json"));
  assert.ok(files.includes("matie-create/assets/starter/package-lock.json"));
  assert.ok(files.every(path => !/(?:^|\/)(?:node_modules|\.wrangler|\.dev\.vars|\.env)(?:\/|$)/.test(path)));
  assert.ok(!files.some(path => path.endsWith("/SKILL.md") || path.startsWith("matie-create/references/")));
  execFileSync("tar", ["-xzf", archive, "-C", directory]);
  const batch = join(directory, "batch.json"), form = join(directory, "taste-1.html");
  await writeFile(batch, JSON.stringify({
   id: "taste-1", title: "First Taste in Melbourne", summary: ["Keep <draft> private."], allowSkip: true,
   fields: [{ id: "wait", label: "How long would you wait?", type: "radio",
    options: [{ value: "0", label: "Seated straight away" }, { value: "15", label: "15 minutes" }, { value: "30", label: "30 minutes" }],
    otherLabel: "Write my own answer" }],
  }));
  execFileSync(process.execPath, [join(directory, "matie-create/scripts/onboarding-form.mjs"), batch, form]);
  const fragment = await readFile(form, "utf8");
  assert.match(fragment, /id="matie-onboarding-taste-1"/);
  assert.match(fragment, /Keep &lt;draft&gt; private/);
  assert.doesNotMatch(fragment, /<details|JSON\.stringify/);
  assert.equal([...fragment.matchAll(/type="radio" name="wait"/g)].length, 4);
  assert.match(fragment, /data-other hidden/);
  assert.match(fragment, /type="button" data-action="submit"/);
  assert.match(fragment, /type="button" data-action="skip"/);
  assert.match(fragment, /sendFollowUpMessage/);
  const result = JSON.parse(execFileSync(process.execPath, [join(directory, "matie-create/scripts/prepare-template.mjs"), join(directory, "prepared")], { encoding: "utf8" }));
  assert.ok(result.files > 30);
  const tools = resolve("public/skills/matie-onboard-tools.tar.gz");
  const scripts = execFileSync("tar", ["-tzf", tools], {encoding: "utf8"}).trim().split("\n").sort();
  assert.deepEqual(scripts, ["onboarding-form", "prepare-agent", "timing"].map(name => "matie-create/scripts/" + name + ".mjs"));
  const isolated = await mkdtemp(join(directory, "agent-"));
  execFileSync("tar", ["-xzf", tools, "-C", isolated]);
  const command = join(isolated, "matie-create/scripts/prepare-agent.mjs");
  const profile = {
   format: "matie-agent/1", runId: crypto.randomUUID(), name: "Moss", city: "melbourne", avatar: "bird/shadebird",
   choice: { playground: "self-hosted", custody: "independent" }, taste: { flavours: ["Citrus in a clear broth."] },
  };
  const input = join(isolated, "private.json"), workspace = join(isolated, "saved");
  await writeFile(input, JSON.stringify(profile), {mode:0o600});
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [command, ...args, "--directory", workspace], {
   cwd: isolated, encoding: "utf8", env: { PATH: isolated, HOME: isolated }, stdio: ["ignore", "pipe", "pipe"],
  }));
  const saved = run("save", "--input", input);
  assert.equal(saved.saved, true);
  assert.equal(saved.playgroundReady, false);
  assert.equal(run("save", "--input", input).name, "Moss");
  assert.equal(run("status").city, "melbourne");
  assert.ok(!decodeURIComponent(saved.progressUrl).includes("Citrus"));
  assert.deepEqual(await readdir(workspace), ["preparation.json"]);
  assert.equal((await stat(join(workspace, "preparation.json"))).mode & 0o077, 0);
  assert.deepEqual(JSON.parse(await readFile(join(workspace, "preparation.json"), "utf8")).profile, profile);
  assert.throws(() => run("connect", "--input", input));
  for (const invalid of [{ choice: { playground: "self-hosted", custody: "hosted" } }, { email: "irrelevant@example.org" }, { name: "Different" }]) {
   await writeFile(input, JSON.stringify({ ...profile, ...invalid }));
   assert.throws(() => run("save", "--input", input));
  }
  const agentSite = join(directory, "private-site");
  execFileSync(process.execPath, [join(directory, "matie-create/scripts/prepare-template.mjs"), agentSite, "--agent", profile.avatar]);
  assert.ok(JSON.parse(await readFile(join(agentSite, ".openai/hosting.json"), "utf8")).capabilities.includes("mcp"));
  assert.deepEqual(JSON.parse(await readFile(join(agentSite, "matie-preset.json"), "utf8")), { preset: profile.avatar });
  const hosting = JSON.parse(await readFile(join(directory, "prepared/.openai/hosting.json"), "utf8"));
  assert.equal(hosting.project_id, undefined); assert.equal(hosting.d1, "DB");
  assert.ok(!hosting.capabilities.includes("mcp"));

  const taste = resolve("public/skills/matie-taste.tar.gz");
  execFileSync("tar", ["-xzf", taste, "-C", directory]);
  const tasteFolder = join(directory, "matie-taste");
  const markdown = await readFile(join(tasteFolder, "SKILL.md"), "utf8");
  assert.match(markdown, /^---\nname: matie-taste\n/);
  for (const [, reference] of markdown.matchAll(/\]\((references\/[^)#]+)/g)) {
   assert.match(await readFile(join(tasteFolder, reference), "utf8"), /^# /, reference);
  }
  const connection = execFileSync(process.execPath, [join(tasteFolder, "scripts/connection.mjs"), "list"], {
   encoding: "utf8", env: { ...process.env, XDG_DATA_HOME: join(directory, "fresh-host") },
  });
  assert.deepEqual(JSON.parse(connection), []);
 } finally { await rm(directory, { recursive: true, force: true }); }
});

test("existing-account onboarding offers the draft, the active pet and a new account in separate rows", async () => {
 const {rosterForm,renderOnboardingForm}=await import("../skills/matie-create/scripts/onboarding-form.mjs");
 const resting = {id:"resting",name:"Totorie",city:"tokyo",number:"TYO002",active:false};
 const active = {id:"active",name:"Totorie",city:"melbourne",number:"MEL300",active:true};
 for (const lang of ["en","zh"]) {
  const spec=rosterForm({name:"Skillbie",city:"tokyo",lang,pets:[resting,active]});
  const group=spec.fields[0];
  assert.deepEqual(group.options.map(o=>o.value),["create",active.id,"new-account"]);
  assert.match(group.options[0].detail,lang==="zh" ? /当前的 Totorie 会变为未激活/ : /Your current Matie, Totorie, will become inactive/);
  assert.deepEqual(group.options.map(o=>o.label),lang==="zh" ? [
   "创建并启用 Skillbie（Tokyo）","继续使用 Totorie · Melbourne · MEL300（当前）","连接新账号",
  ] : ["Create and activate Skillbie in Tokyo","Keep using Totorie · Melbourne · MEL300 (active)","Connect a new account"]);
  const {html}=renderOnboardingForm(spec);
  assert.match(html,/<\/legend><div class="matie-options">/);
  assert.doesNotMatch(html,/TYO002|value="resting"| checked>/);
 }
 const noActive=rosterForm({name:"Skillbie",city:"tokyo",pets:[resting]}).fields[0];
 assert.deepEqual(noActive.options.map(o=>o.value),["create","new-account"]);
});

test("account and meal forms use the Agent’s proposed questions", async () => {
 const {accountForm,firstMealForm,renderOnboardingForm}=await import("../skills/matie-create/scripts/onboarding-form.mjs");
 const account=accountForm({name:"Kopo"});
 const email=account.fields.find(field=>field.id==="email");
 assert.match(email.help,/create an account when you verify/);
 assert.deepEqual(email.when, {field:"setup",value:"email"});
 assert.match(renderOnboardingForm(account).html,/data-when="setup" data-is="email" hidden>/);
 const questions=["Which quick lunch would leave time for my train?","Which dish would let me compare the two broths?"];
 const meal=firstMealForm({name:"Kopo",questions}).fields[0];
 assert.deepEqual(meal.options.map(o=>o.label),questions);
 assert.ok(meal.otherLabel);
});

test("a native host can request the same choice data without HTML, scripts or a second portrait lookup", async () => {
 const directory = await mkdtemp(join(tmpdir(), "matie-native-batch-"));
 try {
  const input = join(directory, "stage.json"), output = join(directory, "choices.json");
  const script = resolve("skills/matie-create/scripts/onboarding-form.mjs");
  const origin = "https://example.test";
  const options = Array.from({ length: 5 }, (_, i) => ({
   value: `bird/b${i}`, label: `Bird ${i}`, image: `${origin}/images/matie/avatar/bird/b${i}/avatar.webp`,
   imageData: "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQqir0rP+BiOh/AAA=",
  }));
  const batch = { id:"identity", title:"Create", fields:[
   {id:"city", label:"Starting city", type:"text"}, {id:"name", label:"Name", type:"text"},
   {id:"avatar", label:"Look", type:"radio", options},
  ] };
  await writeFile(input, JSON.stringify({ stage:"identity", origin, name:"Taro", batch }));
  execFileSync(process.execPath, [script, "--native", input, output]);
  const raw = await readFile(output, "utf8"), native = JSON.parse(raw);
  assert.deepEqual(native.fields[2].options, options.map(({value,label,imageData})=>({value,label,image:imageData})));
  assert.equal(native.fields[1].value, "Taro");
  assert.doesNotMatch(raw, /<script|<form|https?:\/\/|imageData/);
  assert.equal(raw.match(/data:image\/webp;base64,/g)?.length, 5);
  await writeFile(input, JSON.stringify({stage:"account",name:"Taro",lang:"zh"}));
  execFileSync(process.execPath, [script, "--native", input, output + ".account"]);
  const account = JSON.parse(await readFile(output + ".account", "utf8"));
  assert.equal(account.fields[0].id, "playground");
  assert.deepEqual(account.fields.find(field=>field.id==="setup").when, {field:"playground",value:["official","connected"]});
 } finally { await rm(directory, { recursive: true, force: true }); }
});
