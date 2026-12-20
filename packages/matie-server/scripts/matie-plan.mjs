#!/usr/bin/env node
import { homedir } from "node:os";
import { resolve } from "node:path";
import { LocalChatGPTPlan } from "../dist/codex/local-plan.js";
import { LocalRunnerTransport, runLocalModelTasks } from "../dist/codex/runner.js";
import { runnerSite, readSitesServiceAccess, readRunnerConnection, saveRunnerConnection } from "../dist/codex/runner-storage.js";

const usage = `Matie local ChatGPT plan connection

Usage: matie-plan <status|connect|models|select|disconnect|verify|run|pair|serve> [options]
  --directory <path>  Matie's own private connection directory
  --profile <id>      A saved connection (required for select)
  --model <slug>      Explicit model choice (required for verify and run)
  --site <origin>     Personal Site HTTPS origin (required for pair and serve)
  --site-access <file>  Private origin/token file from supported Sites service access
  --label <name>      This computer’s label for pairing
  --once             Stop serve after one task, or 30 seconds with no task

connect prints a browser sign-in link and waits for the owner to finish.
verify makes one short request using the selected account's plan allowance.
run reads one bounded JSON object with instructions and messages from stdin.
pair prints a short code for the owner to approve in the Site.
serve keeps the approved outbound model connection online until cancelled.
No command imports another application's credentials or chooses a fallback model.
`;
const [command, ...args] = process.argv.slice(2);
if (!command || command === "--help" || command === "help") { process.stdout.write(usage); process.exit(0); }
const controller = new AbortController();
const stop = () => { controller.abort(); process.stdin.destroy(); }; process.once("SIGINT", stop); process.once("SIGTERM", stop);
try {
 if (!["status", "connect", "models", "select", "disconnect", "verify", "run", "pair", "serve"].includes(command)) throw new Error("Choose a command shown by matie-plan --help.");
 const options = {};
 for (let index = 0; index < args.length;) {
  const flag = args[index];
  if (flag === "--once" && !(flag in options)) { options[flag] = true; index++; continue; }
  if (!["--directory", "--profile", "--model", "--site", "--site-access", "--label"].includes(flag) || !args[index + 1] || args[index + 1].startsWith("--") || flag in options) throw new Error("Use named options with one value; see matie-plan --help.");
  options[flag] = args[index + 1]; index += 2;
 }
 if (["verify", "run"].includes(command) && !options["--model"]) throw new Error("Choose --model explicitly from this connection's model list.");
 if (["pair", "serve"].includes(command) && !options["--site"]) throw new Error("Choose your personal --site origin.");
 const directory = resolve(options["--directory"] ?? resolve(homedir(), ".config/matie/chatgpt-plan"));
 const runtime = await LocalChatGPTPlan.open({ directory });
 const profile = options["--profile"];
 let result;
 if (command === "pair") {
  const site = runnerSite(options["--site"]), apiBaseUrl = `${site}/api/personal`;
  const siteAccess = options["--site-access"] ? await readSitesServiceAccess(resolve(options["--site-access"]), site) : undefined;
  const transport = new LocalRunnerTransport({ apiBaseUrl, siteAccess });
  const paired = await transport.pair(options["--label"] ?? "My computer", ({ code }) => {
   process.stderr.write(`Open ${site}/?view=connections and enter this connection code: ${code}\nApprove only the matching computer. Keep this command running.\n`);
  }, controller.signal);
  await saveRunnerConnection(directory, { format: "matie-local-runner/1", site, apiBaseUrl, siteAccess, ...paired });
  result = { connected: true, site, next: "Start matie-plan serve for this Site, then choose its model in Connections & models." };
 } else if (command === "serve") {
  const saved = await readRunnerConnection(directory, runnerSite(options["--site"]));
  result = await runLocalModelTasks({ transport: new LocalRunnerTransport(saved), plan: runtime, profileId: profile, signal: controller.signal,
   ...(options["--once"] ? { maxJobs: 1, idleLimitMs: 30_000 } : {}) });
 } else if (command === "status") result = await runtime.status();
 else if (command === "models") result = await runtime.models(profile);
 else if (command === "select") { if (!profile) throw new Error("Choose --profile from matie-plan status."); result = await runtime.selectProfile(profile); }
 else if (command === "disconnect") result = await runtime.signOut(profile);
 else if (command === "connect") {
  const saved = profile ? (await runtime.status()).profiles.find(item => item.id === profile) : undefined;
  result = await runtime.signIn({ profileId: profile, signal: controller.signal, reconsent: Boolean(saved?.connected && !saved.planUsage), openAuthorization: value => {
  const url = new URL(value);
  // Login hints are optional. Never print a retained ID token or account hint.
  url.searchParams.delete("id_token_hint"); url.searchParams.delete("login_hint");
  process.stderr.write(`Continue with ChatGPT in your browser, then return here:\n${url}\n`);
  } });
 }
 else {
  let request = { instructions: "Return only the exact short text requested. Do not use tools or add other context.", messages: [{ role: "user", content: "Reply exactly: Matie plan connection works." }] };
  if (command === "run") {
   let input = ""; for await (const chunk of process.stdin) { input += chunk; if (Buffer.byteLength(input) > 250_000) throw new Error("The request exceeds the supported context size."); }
   controller.signal.throwIfAborted();
   request = JSON.parse(input);
  }
  let text = "";
  for await (const delta of runtime.model(options["--model"], profile)(request, controller.signal)) {
   text += delta; if (command === "run") process.stdout.write(JSON.stringify({ type: "text", text: delta }) + "\n");
  }
  result = command === "verify" ? { completed: true, model: options["--model"], text } : { type: "completed" };
 }
 process.stdout.write(JSON.stringify(result, null, command === "run" ? undefined : 2) + "\n");
} catch (error) {
 const failure = controller.signal.aborted ? { error: "MATIE_PLAN_COMMAND_CANCELLED", message: "The local request was cancelled. Your saved connection is kept." }
  : { error: typeof error.code === "string" ? error.code : "MATIE_PLAN_COMMAND_FAILED", message: error.message ?? "The local connection could not finish." };
 process.stderr.write(JSON.stringify(failure) + "\n"); process.exitCode = 1;
} finally { process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); }
