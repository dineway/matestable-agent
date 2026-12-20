import { avatarPreset,presetSprite,defaultPresetId } from "@matestable/matie-contracts/avatar-catalog";
import { finalDraftPreset, privateLookLink } from "./look.ts";
import { fetchPresetSheet } from "../avatar/preset.ts";
import { MatestableContentClient } from "../content/client.ts";
import { ApiError } from "@matestable/matie-contracts/errors";
import lockfile from "proper-lockfile";
import { tasteCabinets } from "@matestable/matie-contracts/taste-cabinets";
import { DatabaseSync } from "node:sqlite";
import { chmod, mkdir, readFile, readdir, rm, rename, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { firstMealQuestionSchema, onboardCityNumberSchema, onboardRuntimeStatusSchema, emptyOnboardProgress, onboardChoiceSchema, onboardProgressSchema, onboardProgressUrl, onboardStages, onboardStates, type OnboardProgress } from "@matestable/matie-contracts/onboarding";
import { defaultPersonalCharacter, personalCharacterSchema } from "@matestable/matie-contracts/personal-settings";
import { PersonalTasteStore } from "../personal/taste-store.ts";
import { PersonalSettingsStore } from "../personal/settings.ts";
import { PersonalTasteTransfer } from "../personal/taste-transfer.ts";
import { personalRequest } from "../personal/http.ts";
import { onboardCredentialSchema, onboardFetch, type OnboardCredential } from "./remote.ts";
import { preparationStorage } from "./storage.ts";
import { PersonalAvatars } from "../avatar/personal.ts";
import { accountSignIn, firstTasteInput, guidedInputs, saveGuidedTaste, type AccountSignIn } from "./guided.ts";
import type { PersonalDatabase } from "../personal/database.ts";

const preparationSchema = z.object({ format: z.literal("matie-preparation/1"), id: z.uuid(),
 createdAt: z.iso.datetime(), activeCity:z.string().min(1).max(100).optional(), tasteAccountId:z.string().min(1).max(150).optional(), city: z.string().regex(/^[a-z0-9][a-z0-9-]{1,99}$/),
 sealedLook: z.string().optional(), choice: onboardChoiceSchema.nullable(), delivered:onboardProgressSchema.optional(), progress: onboardProgressSchema,
}).strict();
export const localMatieInputSchema = z.object({ city: z.string().regex(/^[a-z0-9][a-z0-9-]{1,99}$/), character: personalCharacterSchema }).strict();
type Preparation = z.infer<typeof preparationSchema>;
const diningTimeZones: Record<string,string> = {
 adelaide:"Australia/Adelaide", bali:"Asia/Makassar", bangkok:"Asia/Bangkok", brisbane:"Australia/Brisbane",
 canberra:"Australia/Sydney", christchurch:"Pacific/Auckland", "gold-coast":"Australia/Brisbane", hobart:"Australia/Hobart",
 melbourne:"Australia/Melbourne", perth:"Australia/Perth", queenstown:"Pacific/Auckland", singapore:"Asia/Singapore",
 sydney:"Australia/Sydney", tokyo:"Asia/Tokyo", wanaka:"Pacific/Auckland", wellington:"Pacific/Auckland",
};
const registrationOperations = new Set(["profile", "onboard/status", "onboard/import", "onboard/activate", "onboard/reuse", "onboard/independent"]);

export class LocalMatiePreparation {
 private constructor(readonly directory: string, private manifest: Preparation, private sqlite: DatabaseSync, readonly db: PersonalDatabase, private unlock: () => Promise<void>) {}
 static async open(directory: string, input?: unknown) {
  directory = resolve(directory);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const unlock = await lockfile.lock(directory, { retries: { retries: 10, minTimeout: 50, maxTimeout: 200 }, stale: 30_000 });
  try {
  const filename = join(directory, "preparation.json");
  let manifest: Preparation, created = false;
  try { manifest = preparationSchema.parse(JSON.parse(await readFile(filename, "utf8"))); }
  catch (error) {
   if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
   const parsed = localMatieInputSchema.parse(input), id = randomUUID();
   manifest = { format: "matie-preparation/1", id, createdAt: new Date().toISOString(), city: parsed.city, choice: null, progress: emptyOnboardProgress(id, parsed.character.name) };
   await writeFile(filename, JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600, flag: "wx" }); created = true;
  }
  if (input !== undefined) {
   const parsed = localMatieInputSchema.parse(input);
   if (parsed.city !== manifest.city) throw new Error("The creation city is already saved. Reuse this Matie or choose a new empty directory.");
  }
  const databaseFile = join(directory, "taste.sqlite");
  const sqlite = new DatabaseSync(databaseFile);
  await chmod(databaseFile, 0o600);
  try {
   sqlite.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS matie_local_migrations (name TEXT PRIMARY KEY);");
   for (const name of (await readdir(new URL("./migrations/", import.meta.resolve("@matestable/matie-server-sdk/package.json")))).filter(name => name.endsWith(".sql")).sort()) {
    if (sqlite.prepare("SELECT 1 FROM matie_local_migrations WHERE name=?").get(name)) continue;
    const source = await readFile(new URL(`./migrations/${name}`, import.meta.resolve("@matestable/matie-server-sdk/package.json")), "utf8");
    sqlite.exec("BEGIN IMMEDIATE");
    try { sqlite.exec(source); sqlite.prepare("INSERT INTO matie_local_migrations(name) VALUES(?)").run(name); sqlite.exec("COMMIT"); }
    catch (error) { sqlite.exec("ROLLBACK"); throw error; }
   }
   const db: PersonalDatabase = {
    all: async ({ sql, values = [] }) => sqlite.prepare(sql).all(...values) as never,
    batch: async statements => { sqlite.exec("BEGIN IMMEDIATE"); try {
     const result = statements.map(({ sql, values = [] }) => ({ changes: Number(sqlite.prepare(sql).run(...values).changes) }));
     sqlite.exec("COMMIT"); return result;
    } catch (error) { sqlite.exec("ROLLBACK"); throw error; } },
   };
   const preparation = new LocalMatiePreparation(directory, manifest, sqlite, db, unlock);
   const store = new PersonalTasteStore(db, manifest.id);
   await store.initialize();
   const settings = new PersonalSettingsStore(db, manifest.id), current = await settings.read();
   if (current.version === 0 && input !== undefined) await settings.save({ ...current, character: localMatieInputSchema.parse(input).character });
   if (created || manifest.progress.stages[0].status === "pending") await preparation.progress("matie", "complete");
   return preparation;
  } catch (error) { sqlite.close(); throw error; }
  } catch (error) { await unlock(); throw error; }
 }
 async close() { this.sqlite.close(); await this.unlock(); }
 private async save() {
  this.manifest = preparationSchema.parse(this.manifest);
  const temporary = join(this.directory, `.preparation-${randomUUID()}.json`);
  await writeFile(temporary, JSON.stringify(this.manifest, null, 2) + "\n", { mode: 0o600 });
  await rename(temporary, join(this.directory, "preparation.json"));
 }
 async status(origin: string) {
  const snapshot = await new PersonalTasteStore(this.db, this.manifest.id).read();
  const settings = await new PersonalSettingsStore(this.db, this.manifest.id).read();
  return { id: this.manifest.id, createdAt: this.manifest.createdAt, city: this.manifest.city, choice: this.manifest.choice,
   name: settings.character.name, revision: snapshot.revision, writable: snapshot.writable,
   cabinets: [...tasteCabinets, ...snapshot.cabinets], memories: snapshot.memories.filter(memory => !memory.deleted_at).length,
   progress: this.manifest.progress, progressUrl: onboardProgressUrl(origin, this.manifest.progress) };
 }
 async shareProgress(origin:string, checkpoint=false) {
  const before=this.manifest.delivered;
  const progressUrl=onboardProgressUrl(origin,this.manifest.progress,checkpoint?undefined:before);
  this.manifest.delivered=this.manifest.progress;
  await this.save();
  return progressUrl;
 }
 async firstTaste(input:unknown) {
  if(this.manifest.progress.destination) throw new Error("Use Matie Taste for an already connected account.");
  const identity=await this.remote("identity");
  if (identity.hasAccountTaste) return {reused:true};
  const saved=await saveGuidedTaste(new PersonalTasteStore(this.db,this.manifest.id),firstTasteInput.parse(input));
  await this.progress("taste",saved?"complete":"skipped");
  return {saved};
 }
 async guidedSetup(input: unknown) {
  const { name, city, choice, taste, avatar } = guidedInputs.parse(input);
  if (city !== this.manifest.city) throw new Error("Continue with the city saved in this preparation.");
  if (this.manifest.progress.destination) throw new Error("This Matie is ready. Use its saved entrance.");
  if (!this.manifest.choice) {
   const settings = await new PersonalSettingsStore(this.db, this.manifest.id).read();
   if(avatar){
    const preset=avatarPreset(avatar)!;
    await new PersonalSettingsStore(this.db,this.manifest.id).save({...settings,character:{...settings.character,name,avatar:presetSprite(preset)}});
    this.manifest.progress={...this.manifest.progress,name,preset:preset.id};
    await this.progress("matie","complete");
   }else if (name !== settings.character.name) await this.updateCharacter(name, "current");
   const hasAnswers = await saveGuidedTaste(new PersonalTasteStore(this.db, this.manifest.id), taste);
   await this.progress("taste", hasAnswers ? "complete" : choice.playground === "self-hosted" ? "skipped" : "pending");
  }
  return this.choose(choice);
 }
 async choose(input: unknown) {
  const choice = onboardChoiceSchema.parse(input);
  const current = await new PersonalTasteStore(this.db, this.manifest.id).read();
  if (!current.writable && this.manifest.choice && JSON.stringify(choice) !== JSON.stringify(this.manifest.choice)) throw new Error("Resume or cancel the saved handoff before changing the Playground or Taste custody.");
  this.manifest.choice = choice;
  this.manifest.progress.custody = choice.custody;
  if (choice.playground === "self-hosted") delete this.manifest.progress.cityNumber;
  await this.progress("playground", "complete", "owner-choice");
  if (this.manifest.choice.playground === "self-hosted") await this.progress("account", "skipped");
  else if (this.manifest.progress.stages.find(stage => stage.id === "account")?.status === "skipped") await this.progress("account", "pending");
  return this.manifest.choice;
 }
 async progress(stage: OnboardProgress["stages"][number]["id"], status: OnboardProgress["stages"][number]["status"], note: OnboardProgress["note"] = "working") {
  if (!onboardStages.includes(stage) || !onboardStates.includes(status)) throw new Error("Choose a documented onboarding stage and status.");
  if (stage === "verify" && status === "complete") throw new Error("Use the verified runtime handoff before reporting a ready Playground.");
  if (stage === "account" && status === "skipped" && this.manifest.choice?.playground !== "self-hosted") throw new Error("Official and connected play require account verification.");
  this.manifest.progress = onboardProgressSchema.parse({ ...this.manifest.progress, sequence: this.manifest.progress.sequence + 1,
   note, destination: note === "ready" ? this.manifest.progress.destination : undefined, updatedAt: new Date().toISOString(), stages: this.manifest.progress.stages.map(item => item.id === stage ? { ...item, status } : item) });
  await this.save(); return this.manifest.progress;
 }
 async request(path: string, input?: unknown) {
  if (!/^[a-z][a-z0-9/_-]*(?:\?[a-zA-Z0-9%=&_-]*)?$/.test(path)) throw new Error("Choose a documented personal API operation.");
  const response = await personalRequest(new Request(`http://localhost/api/personal/${path}`, input === undefined ? undefined : {
   method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  }), { db: this.db, userId: this.manifest.id, setupAllowed: false, modelKeyAvailable: false, avatars: { storage: preparationStorage(this.directory) } });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.message ?? "The local operation failed."), { code: result.error, status: response.status });
  return result;
 }
 async uploadAvatar(bytes: Uint8Array, mime: string, name: string) {
  return new PersonalAvatars(this.db, this.manifest.id, { storage: preparationStorage(this.directory) }).upload(new File([new Uint8Array(bytes)], name, { type: mime }));
 }
 async updateCharacter(name: string, avatar: "current" | "shadebird", upload?: { mime: string; data: string }) {
  if (this.manifest.choice) throw new Error("Finish editing the character before choosing a Playground.");
  if (upload) {
   const avatars = new PersonalAvatars(this.db, this.manifest.id, { storage: preparationStorage(this.directory) });
   const bytes = Buffer.from(upload.data, "base64");
   const { uploadId } = await avatars.upload(new File([bytes], "Your Avatar", { type: upload.mime }));
   await avatars.choose({ version: (await avatars.state()).version, uploadId });
  }
  const store = new PersonalSettingsStore(this.db, this.manifest.id);
  const settings = await store.read();
  const character = personalCharacterSchema.parse({
   ...settings.character,
   name,
   avatar: !upload && avatar === "shadebird" ? defaultPersonalCharacter.avatar : settings.character.avatar,
  });
  await store.save({ ...settings, character });
  this.manifest.progress = { ...this.manifest.progress, name: character.name };
  await this.progress("matie", "complete", "owner-choice");
 }
 private async writeCredential(filename: string, value: OnboardCredential) {
  const target = join(this.directory, filename), temporary = target + ".tmp";
  await writeFile(temporary, JSON.stringify(onboardCredentialSchema.parse(value)), { mode: 0o600 });
  await rename(temporary, target);
 }
 private async credential(filename: string) {
  return onboardCredentialSchema.parse(JSON.parse(await readFile(join(this.directory, filename), "utf8")));
 }
 async connect(origin: string, input: AccountSignIn, requestId: string) {
  input = accountSignIn.parse(input);
  const requestedEmail = input.email?.toLowerCase();
  origin = new URL(origin).origin + "/";
  let credential: OnboardCredential;
  try { credential = await this.credential("account-connection.json"); }
  catch (error) {
   if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
   credential = { kind: "official", origin, key: randomBytes(32).toString("base64url"), connectionId: randomUUID(), method: input.method, email: requestedEmail };
   await this.writeCredential("account-connection.json", credential);
  }
  if (credential.kind !== "official" || credential.origin !== origin || (requestedEmail && credential.email !== requestedEmail)) throw new Error("Resume the saved account connection before changing its owner or origin.");
  const email = credential.email;
  const begin = (key: string) => onboardFetch(origin, "/api/matie/agent/connect", {
   input: {preparationId:this.manifest.id, ...(email ? {email} : {method:"x"}), city:this.manifest.city, keyDigest:createHash("sha256").update(key).digest("hex")}, requestId
  });
  let pending = await begin(credential.key);
  if (input.method === "x" && !pending.verified && pending.approvalExpired) {
   // Give this run a new authorization window without making its expired sign-in URL usable again.
   credential = {...credential, key:randomBytes(32).toString("base64url"), connectionId:randomUUID()};
   await this.writeCredential("account-connection.json", credential);
   pending = await begin(credential.key);
  }
  if (input.method === "x") await rm(join(this.directory, "browser-handoff.json"), {force:true});
  credential.method = input.method;
  credential.connectionId = pending.id; await this.writeCredential("account-connection.json", credential);
  const verified = pending.verified ?? (await onboardFetch(origin, "/api/matie/agent/connect", { credential })).verified;
  if (verified) { await this.progress("account", "complete"); return { verified: true }; }
  const result = await onboardFetch(origin, input.method === "email" ? pending.emailEndpoint : pending.xEndpoint, { input: input.method === "email"
   ? { email: input.email }
   : { provider: "twitter", callbackURL: pending.callbackPath, disableRedirect: true, requestSignUp: true }, credential: input.method === "email" ? credential : undefined, requestId });
  await this.progress("account", "waiting", input.method === "email" ? "email-verification" : "connection-required");
  if (input.method === "x") {
   const entry = new URL(result.url);
   if (entry.origin !== new URL(origin).origin || entry.pathname !== "/matie/onboard/x/" || entry.searchParams.get("connection") !== pending.id)
    throw new Error("Start X sign-in from the Mate’s Table setup page.");
   entry.hash = new URL(onboardProgressUrl(origin, this.manifest.progress)).hash;
   return { authorizationUrl: entry.href };
  }
  const browser = new URL(onboardProgressUrl(origin, this.manifest.progress));
  const fragment = new URLSearchParams(browser.hash.slice(1));
  fragment.set("pair", result.browserTicket);
  browser.hash = fragment.toString();
  await writeFile(join(this.directory,"browser-handoff.json"),JSON.stringify({url:browser.href}),{mode:0o600});
  return { emailSent: result.status === true, privateBrowserUrl: browser.href };
 }
 async verifyEmail(code: string, requestId: string) {
  const credential = await this.credential("account-connection.json");
  if (credential.kind !== "official") throw new Error("Connect a Mate account first.");
  if (credential.method === "x") throw new Error("Finish X sign-in in your browser, then check account-status.");
  const verified = await onboardFetch(credential.origin, "/api/auth/mate/onboarding/agent-verify", {
   credential, input: {email:credential.email, code:z.string().regex(/^\d{6}$/).parse(code)}, requestId
  });
  if (verified.verified) await this.progress("account","complete");
  if (verified.browserPaired) await rm(join(this.directory,"browser-handoff.json"),{force:true});
  const handoff = await this.savedBrowserLink();
  return {verified:verified.verified, ...(handoff ? {privateBrowserUrl:handoff} : {})};
 }
 async savedBrowserLink(): Promise<string | undefined> {
  try { return JSON.parse(await readFile(join(this.directory, "browser-handoff.json"), "utf8")).url; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
 }
 async changeAccount(origin:string, account:AccountSignIn, requestId:string) {
  if (this.manifest.progress.destination) throw new Error("Use a new preparation for a completed connection.");
  origin = new URL(origin).origin + "/";
  const previous=await this.credential("account-connection.json");
  if(previous.kind!=="official" || new URL(origin).origin!==new URL(previous.origin).origin) throw new Error("Resume the saved official origin.");
  account = accountSignIn.parse(account);
  if(account.email && previous.email===account.email.toLowerCase()) return this.connect(origin,account,requestId);
  await onboardFetch(previous.origin,"/api/matie/agent/connect",{credential:previous,input:{action:"disconnect"},requestId});
  await rm(join(this.directory,"account-connection.json"));
  await rm(join(this.directory,"browser-handoff.json"),{force:true});
  delete this.manifest.progress.cityNumber;
  if (this.manifest.progress.existingTaste) {
   delete this.manifest.progress.existingTaste;
   const draft = await new PersonalTasteStore(this.db, this.manifest.id).read();
   await this.progress("taste", draft.memories.some(memory => !memory.deleted_at) ? "complete" : "pending");
  }
  await this.progress("account","pending");
  return this.connect(origin,account,requestId);
 }
 async accountStatus() {
  const credential = await this.credential("account-connection.json");
  const result = await onboardFetch(credential.origin, "/api/matie/agent/connect", { credential });
  if (result.verified && this.manifest.progress.stages.find(item => item.id === "account")?.status !== "complete") await this.progress("account", "complete");
  return { ...result, method: credential.kind === "official" ? credential.method : undefined };
 }
 async privateLookUrl(url:URL){
  const {preset,destination}=this.manifest.progress;
  return preset && !destination ? privateLookLink(this.directory,url,preset) : url.href;
 }
 async sealLook(origin: string, portable: boolean) {
  const original = this.manifest.progress.preset;
  if (!original) return;
  const preset = avatarPreset(this.manifest.sealedLook) ?? await finalDraftPreset(this.directory, original);
  if (!this.manifest.sealedLook) {
   this.manifest.sealedLook = preset.id;
   await this.save();
  }
  const store = new PersonalSettingsStore(this.db, this.manifest.id);
  const saved = await store.read();
  const sprite = presetSprite(preset);
  const changed = preset.id !== original;
  if (portable && preset.id !== defaultPresetId && (changed || saved.character.avatar.src === sprite.src)) {
   const bytes = await fetchPresetSheet(origin, preset);
   const mime = preset.sheet.endsWith(".png") ? "image/png" : "image/webp";
   const avatars = new PersonalAvatars(this.db, this.manifest.id, {storage: preparationStorage(this.directory)});
   const {uploadId} = await avatars.upload(new File([new Uint8Array(bytes)], preset.name, {type: mime}));
   await avatars.choose({version: (await avatars.state()).version, uploadId});
  } else if (changed) {
   await store.save({...saved, character: {...saved.character, avatar: sprite}});
  }
  if (changed) {
   this.manifest.progress.preset = preset.id;
   await this.progress("matie", "complete");
  }
  return preset.id;
 }
 async remote(path: string, input?: unknown, requestId?: string) {
  if (path.startsWith("memory/")) return this.runtime(path.slice(7),input,requestId);
  const credential = await this.credential("account-connection.json");
  if (path === "onboard/pets" && input && typeof input === "object" && "action" in input && input.action === "create") {
   const preset = await this.sealLook(credential.origin, false);
   if (preset) input = {...input, avatar: preset};
  }
  const result = await onboardFetch(credential.origin, `/api/matie/agent/${path}`, { credential, input, requestId });
  const existingTaste = path === "identity" && result.hasAccountTaste === true && (!result.importState || result.receipt?.reused === true)
   || path === "onboard/status" && result.existingTaste === true;
  if (existingTaste && !this.manifest.progress.destination && !this.manifest.progress.existingTaste) {
   this.manifest.progress.existingTaste = true;
   await this.progress("taste", "complete");
  }
  if (this.manifest.choice?.playground !== "self-hosted" && registrationOperations.has(path)) {
   const number = onboardCityNumberSchema.safeParse(result?.cityNumber);
   const previous = this.manifest.progress;
   if (number.success && number.data !== previous.cityNumber) {
    this.manifest.progress = { ...previous, cityNumber: number.data, sequence: previous.sequence + 1, updatedAt: new Date().toISOString() };
    await this.save();
   }
  }
  return result;
 }
 async attachRuntime(input: unknown) {
  const credential = onboardCredentialSchema.parse(input);
  if (credential.kind !== "personal") throw new Error("Use a personal runtime client connection, separate from its model-provider key.");
  await onboardFetch(credential.origin, "/api/personal/status", { credential });
  await this.writeCredential("runtime-connection.json", credential);
  await this.progress("runtime", "complete"); return { connected: true, origin: credential.origin };
 }
 async runtime(path: string, input?: unknown, requestId?: string) {
  const credential = await this.credential("runtime-connection.json");
  const result = await onboardFetch(credential.origin, `/api/personal/${path}`, { credential, input, requestId });
  if (this.manifest.choice?.playground === "self-hosted" && !this.manifest.progress.destination) {
   if (path === "transfer/activate" && result.activated) {
    // Activation is already committed. A missed readback must not prompt a second transfer.
    try { await this.runtime("onboarding/status"); }
    catch { await this.progress("import", "waiting", "import-check"); }
   } else if (path === "onboarding/status") {
    const status = onboardRuntimeStatusSchema.parse(result);
    if (status.writable && await this.releasedImport(status, credential.origin)) {
     const note = !status.modelKeyAvailable ? "model-required" : !status.modelVerified ? "model-test" : "model-verified";
     const progress = this.manifest.progress;
     if (progress.stages.find(stage => stage.id === "import")?.status !== "complete" || progress.note !== note) {
      await this.progress("import", "complete", note);
     }
    }
   }
  }
  return result;
 }
 private async releasedImport(status: z.infer<typeof onboardRuntimeStatusSchema>, origin: string) {
  const receipt = status.imported;
  if (!receipt?.active || receipt.destination !== new URL(origin).origin) return false;
  const source = await this.transfer().status();
  return source.transfers.some(item => item.id === receipt.transferId && item.digest === receipt.digest &&
   item.destination === receipt.destination && item.direction === "outbound" && item.state === "released");
 }
 async firstMeal(input: unknown, requestId: string) {
  const { choice, progress } = this.manifest;
  if (!choice || !progress.destination) throw new Error("Finish setup before preparing a meal question.");
  const body = firstMealQuestionSchema.parse(input);
  if (choice.playground === "self-hosted") await this.runtime("onboarding/first-meal", body, requestId);
  else await this.remote("onboard/first-meal", body, requestId);
  return { drafted: true };
 }
 async tasteContext(input: unknown = {}, origin = "https://matestable.com") {
  const query = z.object({
   city: z.string().regex(/^[a-z0-9-]{2,100}$/).optional(),
   query: z.string().max(180).optional(),
   venueIds: z.array(z.string().min(1).max(100)).max(4).optional(),
  }).strict().parse(input);
  const selected = this.manifest.choice;
  if (!selected || !this.manifest.progress.destination) throw new Error("Finish or reconnect the intended Matie before reading its active Taste.");
  const city = query.city ?? this.manifest.activeCity ?? this.manifest.city;
  const content = new MatestableContentClient(fetch, new URL("/api/public/matie/mcp", origin).href);
  const readMemory = async () => {
   if (selected.custody === "independent") return (await this.runtime("taste")).memories;
   return this.remote("matie/memories");
  };
  const memory = Promise.resolve().then(readMemory).then(result => {
   if (!Array.isArray(result)) throw new Error("The active Taste runtime did not return saved memories.");
   return result;
  });
  const catalogue = async () => {
   if (query.venueIds?.length) {
    const venues = await Promise.all([...new Set(query.venueIds)].map(async id => (await content.call("matie_venue", { id })).venue));
    if (venues.some(venue => venue.city !== city)) throw new Error("Choose venue IDs from the requested city.");
    return { venues };
   }
   if (query.query !== undefined) return content.call("matie_find_venues", { city, query: query.query, limit: 6 });
   return null;
  };
  const [memories, places] = await Promise.all([memory, catalogue()]);
  const zone = diningTimeZones[city];
  const localTime = zone ? new Intl.DateTimeFormat("en", {timeZone:zone, weekday:"long", year:"numeric", month:"long", day:"numeric", hour:"numeric", minute:"2-digit"}).format(new Date()) : null;
  return { name: this.manifest.progress.name, city, localTime, timeZone:zone ?? null, memories, catalogue: places };
 }
 async finishHosted(requestId: string, profile?: { title: string; avatarUploadId?: string }, account?: { verified: boolean }) {
  if (!z.uuid().safeParse(requestId).success) throw new Error("Use the UUID for the owner's confirmed setup.");
  const choice = this.manifest.choice;
  if (choice?.playground !== "official" || choice.custody !== "hosted") throw new Error("Use the fast handoff for official Playground with hosted Taste.");
  if (this.manifest.progress.destination) return { ready: true, destination: this.manifest.progress.destination };
  const credential = await this.credential("account-connection.json");
  const verified = account ?? await this.accountStatus();
  if (!verified.verified) {
   const method = credential.kind === "official" && credential.method;
   return { ready: false, waiting: method ? {x:"browser-x-sign-in", email:"email-code"}[method] : "email-or-x" };
  }
  const identity = await this.remote("identity");
  if (identity.signup.stage !== "complete") {
   if ((identity.signup.stage !== "choices" && !profile) || identity.signup.stage === "email" || identity.signup.pendingClaim) return { ready: false, waiting: "profile", signupStage: identity.signup.stage };
   await this.remote("profile", { ...(identity.signup.stage !== "choices" ? { profile: { ...profile, city_slug: this.manifest.city } } : {}), finish: true }, requestId);
  }
  if ((identity.existingMatie || identity.hasAccountTaste) && !identity.importState) return { ready: false, waiting: "existing-matie", ...await this.remote("onboard/pets") };
  if (identity.importState !== "active") {
   await this.progress("import", "running");
   const destination = new URL(credential.origin).origin;
   const transfer = this.transfer();
   let receipt = identity.receipt;
   if (!receipt) {
    const { transfers } = await transfer.status();
    const previous = transfers.find(item => item.direction === "outbound" && item.destination === destination && item.state === "prepared");
    if(!previous)await this.sealLook(destination,true);
    const prepared = previous ? await transfer.resume(previous.id) : await transfer.prepare(destination, "retain", 6);
    receipt = (await this.remote("onboard/import", { archive: prepared.archive, choice }, requestId)).receipt;
   }
   const release = await transfer.release(receipt);
   await this.remote("onboard/activate", { release }, requestId);
  }
  return this.finish();
 }
 async uploadProfilePortrait(bytes: Uint8Array, mime: string, title: string) {
  const credential = await this.credential("account-connection.json");
  if (credential.kind !== "official") throw new Error("Connect to the intended account before uploading its portrait.");
  if (!bytes.length || bytes.length > 4 * 1024 * 1024) throw new Error("Choose a portrait up to 4 MB.");
  const body = new FormData();
  body.set("image", new File([new Uint8Array(bytes)], "portrait", { type: mime }));
  body.set("alt", `${title} portrait`);
  const response = await fetch(new URL("/api/matie/agent/media", credential.origin), {
   method: "POST", redirect: "manual", signal: AbortSignal.timeout(40_000),
   headers: { Authorization: `Bearer ${credential.key}`, "Matie-API-Version": "1", "Matie-Owner-Request": randomUUID() }, body,
  });
  const result = await response.json();
  if (!response.ok) throw new ApiError(response.status, result.error ?? "MATE_PORTRAIT_UPLOAD_FAILED", result.message ?? "The portrait could not be uploaded.");
  return z.object({ uploadId: z.string().min(1) }).parse(result).uploadId;
 }
 async finish(input?: unknown) {
  const { reuseExisting } = z.object({ reuseExisting: z.literal(true).optional() }).strict().parse(input ?? {});
  if (!this.manifest.choice) throw new Error("Save the owner's Playground and custody choices first.");
  let destination: string, name: string;
  if (this.manifest.choice.playground === "self-hosted") {
   const credential = await this.credential("runtime-connection.json");
   const status = onboardRuntimeStatusSchema.parse(await this.runtime("onboarding/status"));
   const signedHandoff = await this.releasedImport(status, credential.origin);
   if (!status.writable || !status.modelKeyAvailable || !status.modelVerified || (!signedHandoff && !reuseExisting))
    throw new Error("Verify the selected Taste import and model connection before finishing.");
   const game = await this.runtime("travel/config");
   if (!game.city || (!reuseExisting && game.city !== this.manifest.city)) throw new Error("Verify the personal world's saved city before finishing.");
   destination = credential.origin; name = status.name;
  } else {
   const status = await this.remote("onboard/status");
   if (avatarPreset(status.preset)) this.manifest.progress.preset=status.preset;
   if (!status.ready) throw new Error(`Finish the ${status.stage} step in the saved runtime before continuing.`);
   const choice=onboardChoiceSchema.parse({playground:status.playground,custody:status.custody});
   if (choice.custody === "independent") {
    const credential=await this.credential("runtime-connection.json");
    if (new URL(credential.origin).origin !== new URL(status.memoryUrl).origin) throw new Error("Attach the personal runtime that holds this account’s Taste Memory.");
    const direct=onboardRuntimeStatusSchema.parse(await this.runtime("onboarding/status"));
    if (!direct.writable || !direct.modelKeyAvailable || !direct.modelVerified) throw new Error("Reconnect the account’s personal Taste runtime before continuing.");
   }
   this.manifest.choice=choice;
   this.manifest.tasteAccountId=status.tasteAccountId;
   destination = status.destination; name = status.name;
   this.manifest.activeCity = status.city ?? this.manifest.city;
   this.manifest.progress.chatUrl = status.chatUrl;
   this.manifest.progress.cityNumber = status.cityNumber;
  }
  this.manifest.progress = onboardProgressSchema.parse({ ...this.manifest.progress, sequence: this.manifest.progress.sequence + 1, note: "ready", name, custody:this.manifest.choice?.custody, updatedAt: new Date().toISOString(), destination,
   stages: this.manifest.progress.stages.map(item => ({ ...item, status: item.status === "skipped" || item.id === "taste" && item.status === "pending" || item.id === "account" && this.manifest.choice?.playground === "self-hosted" ? "skipped" : "complete" })) });
  await this.save(); return { ready: true, destination };
 }
 transfer() { return new PersonalTasteTransfer(this.db, this.manifest.id, "http://localhost", { storage: preparationStorage(this.directory) }); }
}
