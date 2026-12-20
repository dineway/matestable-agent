#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { prepareLive, startLive } from "./onboard-live.mjs";
import { setTimeout as delay } from "node:timers/promises";
import { defaultPersonalCharacter } from "@matestable/matie-contracts/personal-settings";
import { guidedInputs } from "../dist/onboarding/guided.js";
import { resolve } from "node:path";
import { LocalMatiePreparation } from "../dist/onboarding/local.js";

const usage = `Matie Agent-first preparation
Usage: matie-onboard <quick-setup|complete-hosted|first-meal|taste-context|init|status|first-taste|request|avatar|choose|progress|connect|change-account|verify-code|account-status|remote|attach-runtime|runtime|finish|prepare|resume|release|cancel|live|character> [options]
 --directory <path> Private local Matie workspace (required)
 --origin <origin> Matestable origin; default https://matestable.com
 --input <file> Private JSON for setup answers, profile, public Taste query or the selected first-meal question
 --path <operation> Documented personal API path for request
 --destination <origin> Destination runtime for prepare
 --retention <retain|delete> Source retention choice for prepare
 --id <uuid> Saved transfer for resume or cancel
 --output <file> Private result file for prepare/resume/remote/runtime
 --request-id <uuid> Explicit owner request, reused for retries
 --file <image> Owned Avatar or owner profile portrait for complete-hosted
 --mime <type> Image MIME type
 --wait <seconds> Wait up to 120 seconds for account verification in complete-hosted

For email share privateBrowserUrl and verify the code in chat. For X share authorizationUrl and poll account-status; the browser handles verification. Otherwise share progressUrl. Run live separately if the host can keep
it running. Collect the name, Avatar and Taste answers in the Agent conversation.
init requires {city, character}; use the installed personal-settings schema.
request reads or changes actual local Taste through the maintained API.
connect starts only the chosen email/X owner confirmation. No command deploys a Site or starts a trip automatically.
`;
const [command, ...args] = process.argv.slice(2);
if (!command || ["help", "--help"].includes(command)) { console.log(usage); process.exit(0); }
let local;
try {
 if (!["quick-setup", "complete-hosted", "first-meal", "taste-context", "init", "status", "first-taste", "request", "avatar", "choose", "progress", "connect", "change-account", "verify-code", "account-status", "remote", "attach-runtime", "runtime", "finish", "prepare", "resume", "release", "cancel", "live", "edit-link", "character"].includes(command)) throw Error("Choose a command from --help.");
 const options = {};
 for (let i = 0; i < args.length; i += 2) {
  if (!["--directory", "--origin", "--input", "--path", "--destination", "--retention", "--id", "--output", "--request-id", "--file", "--mime", "--wait"].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith("--") || args[i] in options) throw Error("Use named options with one value; see --help.");
  options[args[i]] = args[i + 1];
 }
 if (!options["--directory"]) throw Error("Choose --directory explicitly for your private local workspace.");
 const input = options["--input"] ? JSON.parse(await readFile(resolve(options["--input"]), "utf8")) : undefined;
 const origin = options["--origin"] ?? "https://matestable.com";
 const guided = command === "quick-setup" ? guidedInputs.parse(input) : undefined;
 const initial = guided ? { city: guided.city, character: { ...defaultPersonalCharacter, name: guided.name } } : command === "init" ? input : undefined;
 local = await LocalMatiePreparation.open(options["--directory"], initial);
 let result;
 if (guided) {
  await local.guidedSetup(guided);
  const saved = await local.status(origin);
  const alreadySent = guided.account?.method === "email" && saved.progress.stages.some(stage => stage.id === "account" && stage.status === "waiting") && await local.savedBrowserLink();
  result = guided.account ? alreadySent ? { ...(await local.accountStatus()), emailSent: true, privateBrowserUrl: alreadySent }
   : await local.connect(origin, guided.account, options["--request-id"]) : { localReady: true };
 } else if (command === "complete-hosted") {
  const wait = Number(options["--wait"] ?? 0);
  if (!Number.isInteger(wait) || wait < 0 || wait > 120) throw Error("Set --wait to a whole number between 0 and 120 seconds.");
  const deadline = Date.now() + wait * 1000, directory = local.directory;
  let account = await local.accountStatus();
  while (!account.verified && Date.now() < deadline) {
   await local.close();
   local = undefined;
   await delay(Math.min(3000, Math.max(0, deadline - Date.now())));
   local = await LocalMatiePreparation.open(directory);
   account = await local.accountStatus();
  }
  let profile;
  if (account.verified && account.signupStage !== "complete" && account.signupStage !== "choices" && input?.title) {
   const title = String(input.title).trim();
   if (!title || title.length > 120) throw Error("Use the owner's confirmed profile nickname.");
   profile = { title, avatarUploadId: input.avatarUploadId };
   if (options["--file"]) {
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(options["--mime"])) throw Error("Choose a JPEG, PNG, WebP or AVIF portrait.");
    profile.avatarUploadId = await local.uploadProfilePortrait(await readFile(resolve(options["--file"])), options["--mime"], title);
   }
  }
  result = await local.finishHosted(options["--request-id"], profile, account);
 } else if (command === "first-taste") result=await local.firstTaste(input);
 else if (command === "first-meal") result = await local.firstMeal(input, options["--request-id"]);
 else if (command === "taste-context") {
  if (!options["--output"]) throw Error("Use a private --output file for Taste results.");
  await writeFile(resolve(options["--output"]), JSON.stringify(await local.tasteContext(input, origin), null, 2) + "\n", { mode: 0o600, flag: "wx" });
  result = { resultPath: resolve(options["--output"]) };
 } else if (command === "live" || command === "edit-link") {
  const directory = local.directory;
  const session = await prepareLive(directory, origin, command === "edit-link");
  console.log(JSON.stringify({ [command === "live" ? "progressUrl" : "privateEditUrl"]: command==="edit-link" ? await local.privateLookUrl(new URL(session.url)) : session.url }));
  if (command === "live") {
   await local.close();
   local = undefined;
   await startLive(directory, origin, session);
  }
 } else if (command === "character") {
  await local.updateCharacter(input?.name, input?.avatar ?? "current");
 } else if (command === "connect") result = await local.connect(options["--origin"] ?? "https://matestable.com", input, options["--request-id"]);
 else if(command === "change-account") result = await local.changeAccount(origin,input,options["--request-id"]);
 else if (command === "verify-code") {
  let digits = "";
  for await (const chunk of process.stdin) { digits += chunk; if (digits.length > 16) throw Error("Use the six-digit code from the email."); }
  result = await local.verifyEmail(digits.trim(),options["--request-id"]);
 } else if (command === "account-status") result = await local.accountStatus();
 else if (command === "attach-runtime") result = await local.attachRuntime(input);
 else if (command === "finish") result = await local.finish(input);
 else if (command === "avatar") {
  if (!options["--file"] || !options["--mime"]) throw Error("Choose --file and --mime for the owned Avatar image.");
  result = await local.uploadAvatar(await readFile(resolve(options["--file"])), options["--mime"], options["--file"].split("/").pop());
 } else if (command === "remote" || command === "runtime") {
  if (!options["--path"] || !options["--output"]) throw Error("Choose --path and a private --output file. Credentials and private replies never belong in progress URLs.");
  const response = await local[command](options["--path"], input, options["--request-id"]);
  await writeFile(resolve(options["--output"]), JSON.stringify(response, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  result = { resultPath: resolve(options["--output"]) };
 } else if (command === "request") {
  if (!options["--path"]) throw Error("Choose --path from the documented personal API.");
  if (/^(travel\/(start|config)|settings)/.test(options["--path"]) && input !== undefined) throw Error("Use the intended owner's connected runtime for travel, spending or configuration commands after preparation.");
  result = await local.request(options["--path"], input);
 } else if (command === "choose") result = await local.choose(input);
 else if (command === "progress") result = await local.progress(input?.stage, input?.status, input?.note);
 else if (command === "prepare" || command === "resume") {
  if (!options["--output"]) throw Error("Choose a private --output file for the archive.");
  if (command === "prepare" && !["retain", "delete"].includes(options["--retention"])) throw Error("Choose --retention explicitly.");
  if(command==="prepare")await local.sealLook(origin,true);
  const prepared = command === "prepare" ? await local.transfer().prepare(options["--destination"], options["--retention"], 6) : await local.transfer().resume(options["--id"]);
  await writeFile(resolve(options["--output"]), JSON.stringify(prepared, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  result = { archivePath: resolve(options["--output"]), transferId: prepared.archive?.handoff?.id ?? prepared.id };
 } else if (command === "release") result = await local.transfer().release(input);
 else if (command === "cancel") result = await local.transfer().cancel(options["--id"]);
 if (command !== "edit-link" && local) {
  const state=await local.status(origin);
  if (result?.privateBrowserUrl) {
   const privateLink = new URL(result.privateBrowserUrl);
   const watch = new URL((await prepareLive(local.directory, privateLink.origin)).url);
   const fragment = new URLSearchParams(watch.hash.slice(1));
   fragment.set("pair", new URLSearchParams(privateLink.hash.slice(1)).get("pair"));
   watch.hash = fragment.toString();
   result.privateBrowserUrl = await local.privateLookUrl(watch);
   delete state.progressUrl;
  } else if (result?.authorizationUrl) {
   const entry = new URL(result.authorizationUrl);
   const watch = new URL((await prepareLive(local.directory, origin)).url);
   entry.hash = new URL(await local.privateLookUrl(watch)).hash;
   result.authorizationUrl = entry.href;
   delete state.progressUrl;
  }
  else state.progressUrl=await local.shareProgress(origin,command==="status");
  console.log(JSON.stringify({...(result===undefined?{}:{result}),...state},null,2));
 }
} catch (error) {
 console.error(JSON.stringify({ error: typeof error.code === "string" ? error.code : "MATIE_PREPARATION_FAILED", message: error.message })); process.exitCode = 1;
} finally { await local?.close(); }
