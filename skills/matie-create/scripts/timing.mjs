import { appendFile, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const events = new Set([
 "requested", "form-generated", "form-visible", "owner-submitted", "code-requested",
 "email-received", "code-submitted", "browser-signed-in", "deploy-started", "deploy-finished", "ready",
]);
const intervals = {
 firstForm: ["requested", "form-visible"],
 hostPresentation: ["form-generated", "form-visible"],
 ownerAnswer: ["form-visible", "owner-submitted"],
 mailDelivery: ["code-requested", "email-received"],
 browserSignIn: ["code-submitted", "browser-signed-in"],
 selfDeployment: ["deploy-started", "deploy-finished"],
 total: ["requested", "ready"],
};

export async function recordTiming(file, event, at = Date.now()) {
 if (!events.has(event) || !Number.isSafeInteger(at) || at <= 0) throw Error("Choose a documented timing event and Unix time in milliseconds.");
 await appendFile(file, JSON.stringify({ event, at }) + "\n", { mode: 0o600 });
}

export function summarizeTiming(entries) {
 const rows = [...entries].sort((a, b) => a.at - b.at);
 return Object.fromEntries(Object.entries(intervals).map(([key, [open, close]]) => {
  let start = null;
  const spans = [];
  for (const row of rows) {
   if (row.event === open && start === null) start = row.at;
   if (row.event !== close || start === null) continue;
   spans.push(row.at - start);
   start = null;
   if (key === "firstForm" || key === "total") break;
  }
  return [key, spans.length ? spans : null];
 }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 const [file, event, at] = process.argv.slice(2);
 if (!file || !event) throw Error("Usage: node timing.mjs <private-run.ndjson> <event|report> [unix-ms]");
 if (event === "report") {
  const rows = (await readFile(file, "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  console.log(JSON.stringify(summarizeTiming(rows)));
 } else await recordTiming(file, event, at === undefined ? Date.now() : Number(at));
}
