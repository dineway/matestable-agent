// Write the Agent's selected dining statements through the owner's existing private connection.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

const categories = new Map(Object.entries({
 flavour: "Food & flavour", craft: "Ingredients & techniques", cuisines: "Cuisines & drinks",
 occasions: "Dining occasions", constraints: "Dietary boundaries", exploration: "Exploration goals",
}));
const normalize = text => text.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
const keyOf = (field, text) => JSON.stringify([field, normalize(text)]);

// UUIDv5 in a skill-specific namespace keeps the source stable across retries and separate transfers.
function requestKey(key) {
 const hash = createHash("sha1").update(Buffer.from("2fa231b87d3a49cfa7d5d87b518923b1", "hex")).update(key).digest();
 hash[6] = (hash[6] & 15) | 0x50;
 hash[8] = (hash[8] & 63) | 0x80;
 return hash.subarray(0, 16).toString("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

async function transfer(directory, tool, file) {
 if (![directory, tool, file].every(value => value && isAbsolute(value)))
  throw Error("Use import-agent-memory.mjs <absolute-workspace> <absolute-matie-onboard-command> <absolute-notes.json>.");
 const rows = JSON.parse(await readFile(file, "utf8"));
 if (!Array.isArray(rows)) throw Error("Supply an array of confirmed dining notes.");
 const notes = new Map();
 for (const [i, row] of rows.entries()) {
  const field = row?.fieldKey, text = typeof row?.text === "string" ? row.text.trim() : "";
  const category = typeof field === "string" && categories.get(field.split(":")[0]);
  if (!category || !/^[a-z]+:[a-z]+$/.test(field) || !text || text.length > 2000)
   throw Error(`Check the Taste field and statement in item ${i + 1}.`);
  notes.set(keyOf(field, text), { fieldKey: field, text, category, item: i + 1 });
 }
 if (!notes.size) return { present: 0, alreadySaved: 0, unverifiedItems: [] };
 const temp = await mkdtemp(join(tmpdir(), "matie-private-import-"));
 async function call(command, args, input, requestId) {
  const output = join(temp, randomUUID() + ".json");
  const argv = [command, "--directory", directory, "--output", output, ...args];
  if (input) {
   const path = join(temp, "input.json");
   await writeFile(path, JSON.stringify(input), { mode: 0o600 });
   argv.push("--input", path, "--request-id", requestId);
  }
  let status;
  try { status = JSON.parse(execFileSync(tool, argv, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })); }
  catch (error) {
   let code;
   try { code = JSON.parse(String(error.stderr).trim().split("\n").at(-1)).error; } catch {}
   throw Error(`Taste operation ${command} failed (${/^[A-Z_]+$/.test(code ?? "") ? code : "unavailable"}). Resume with the same notes and connection.`);
  }
  if (status.result?.resultPath !== output) throw Error("The private Taste result was unavailable.");
  const data = JSON.parse(await readFile(output, "utf8"));
  await rm(output);
  return { choice: status.choice, data };
 }
 const read = () => call("taste-context", []);
 try {
  const initial = await read();
  const custody = initial.choice?.custody;
  if (!["hosted", "independent"].includes(custody)) throw Error("Reconnect the owner's active Taste Memory.");
  const savedKeys = data => new Set(data.memories.filter(m => !m.deleted_at).map(m => keyOf(m.field_key, m.text)));
  const existing = savedKeys(initial.data);
  let alreadySaved = 0;
  for (const [key, note] of notes) {
   if (existing.has(key)) { alreadySaved++; continue; }
   const id = requestKey(key);
   const { fieldKey, text, category } = note;
   if (custody === "hosted") {
    await call("remote", ["--path", "matie/memories"], { requestKey: id, fieldKey, text, category, publicUse: false }, id);
   } else {
    await call("runtime", ["--path", "taste/remember"], {
     source: { reference: "agent-memory:" + id, kind: "owner", direct: true, title: "Meal habits recalled by my Agent", text },
     memories: [{ fieldKey, text, category, basis: "statement" }],
    }, id);
   }
  }
  const final = alreadySaved === notes.size ? existing : savedKeys((await read()).data);
  const unverifiedItems = [...notes].filter(([key]) => !final.has(key)).map(([, note]) => note.item);
  return { present: notes.size - unverifiedItems.length, alreadySaved, unverifiedItems };
 } finally { await rm(temp, {recursive:true, force:true}); }
}

try { console.log(JSON.stringify(await transfer(...process.argv.slice(2)))); }
catch (error) { console.error(error instanceof SyntaxError ? "The private Taste JSON could not be read." : error.message); process.exitCode = 1; }
