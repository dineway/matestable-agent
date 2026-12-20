import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import { progressDelta, onboardProgressSchema, onboardProgressUrl, onboardRelayKeySchema, onboardRelayPath, onboardRelayProtocol, parseOnboardRelayMessage } from "@matestable/matie-contracts/onboarding";
import { LocalMatiePreparation } from "../dist/onboarding/local.js";

const derive = value => createHash("sha256").update(value).digest("hex");

export async function prepareLive(directory, origin, edit = false) {
 const keyFile = join(directory, "onboard-live.key");
 await writeFile(keyFile, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" }).catch(error => {
  if (error.code !== "EEXIST") throw error;
 });
 const key = onboardRelayKeySchema.parse(await readFile(keyFile, "utf8"));
 const read = async () => onboardProgressSchema.parse(JSON.parse(await readFile(join(directory, "preparation.json"), "utf8")).progress);
 const progress = await read();
 const url = new URL(onboardProgressUrl(origin, progress));
 const params = new URLSearchParams(url.hash.slice(1));
 params.set(edit ? "edit" : "watch", edit ? derive(key) : derive(derive(key)));
 url.hash = params.toString();
 return { key, read, url: url.href };
}

export async function startLive(directory, origin, session) {
 const endpoint = new URL(onboardRelayPath, origin);
 endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
 const { key, read } = session;
 const initial = await read();
 for (;;) {
  const socket = new WebSocket(endpoint, [onboardRelayProtocol, "agent." + key]);
  let previous;
  async function send(force = false) {
   if (socket.readyState !== 1) return;
   const progress = await read();
   if (socket.readyState !== 1 || (!force && previous && progress.sequence <= previous.sequence)) return;
   socket.send(JSON.stringify(force || !previous ? { type: "progress", progress } : progressDelta(previous,progress,randomUUID())));
   previous = progress;
  }
  socket.addEventListener("message", async ({ data }) => {
   const message = parseOnboardRelayMessage(data, true);
   try {
    if (message?.type === "sync") await send(true);
    if (message?.type !== "edit" || message.edit.matieId !== initial.runId) return;
    const local = await LocalMatiePreparation.open(directory);
    try {
     await local.updateCharacter(message.edit.name, message.edit.avatar, message.edit.upload);
     if (socket.readyState === 1) socket.send(JSON.stringify({ type: "edited", id: message.edit.id, saved: true }));
    } finally { await local.close(); }
    await send(true);
   } catch {
    if (message?.type === "edit" && socket.readyState === 1)
     socket.send(JSON.stringify({ type: "edited", id: message.edit.id, saved: false }));
   }
  });
  await new Promise(done => {
   socket.addEventListener("open", done, { once: true });
   socket.addEventListener("close", done, { once: true });
  });
  while (socket.readyState === 1) {
   await send();
   await delay(700);
  }
  await delay(2000);
 }
}
