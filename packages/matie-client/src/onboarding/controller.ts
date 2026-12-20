import { applyProgressDelta, onboardProgressSchema, onboardNotes, onboardPendingCityNumber, onboardRelayKeySchema, onboardRelayPath, onboardRelayProtocol, parseOnboardRelayMessage, readOnboardProgress, readOnboardUpdate, type OnboardProgress } from "@matestable/matie-contracts/onboarding";
import { setupLookPicker } from "./look-picker.ts";
import { characterLetters } from "../playground/character-name.ts";

import { progressStoragePrefix as prefix, takeSignInCheckpoint } from "./checkpoint.ts";

const activeKey = "matie:onboard:active";
const statusLabels = { pending: "Not started", running: "In progress", waiting: "Waiting for you", failed: "Needs attention", complete: "Complete", skipped: "Skipped" };
export function newerOnboardProgress(current: OnboardProgress | null, incoming: OnboardProgress) {
 return !current || incoming.runId !== current.runId || incoming.sequence > current.sequence;
}
class MatieOnboard extends HTMLElement {
 private dispose?: () => void;
 connectedCallback() {
  this.dispose?.();
  const events = new AbortController();
  const updateLook = setupLookPicker(this,events.signal);
  for (const stamp of this.querySelectorAll<HTMLInputElement>("[data-guide-stamp]")) {
   stamp.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse" && event.buttons === 0) stamp.checked = true;
   }, { signal: events.signal });
  }
  const account = this.querySelector<HTMLElement>("[data-browser-account]");
  const verifiedRun = account?.dataset.verifiedRun;
  let current: OnboardProgress | null = null;
  let channel: WebSocket | undefined;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let live: { id: string; role: "edit" | "view"; key: string } | undefined;
  const connection = this.querySelector<HTMLElement>("[data-onboard-connection]");
  const clear = this.querySelector<HTMLButtonElement>("[data-onboard-clear]");
  const offline = () => {
   if (connection && !current?.destination) {
    connection.hidden = false;
    connection.textContent = "Waiting for your Agent. Showing the last update.";
   }
  };
  const display = (selector: string, visible: boolean) => {
   const element = this.querySelector<HTMLElement>(selector);
   if (element) element.hidden = !visible;
  };
  const track = (active: boolean) => {
   display("[data-onboard-tracker]", active);
   display("[data-onboard-preview]", !active);
  };
  const read = (key: string) => { try { const raw = localStorage.getItem(key); if (!raw) return null;
   const parsed = onboardProgressSchema.safeParse(JSON.parse(raw)); return parsed.success ? parsed.data : null;
  } catch { return null; } };
  const apply = (progress: OnboardProgress, restore = false) => {
   const persisted = read(prefix + progress.runId);
   if (persisted && persisted.sequence > progress.sequence) progress = persisted;
   if (!restore && !newerOnboardProgress(current, progress)) return;
   current = progress;
   updateLook(progress);
   try { localStorage.setItem(prefix + progress.runId, JSON.stringify(progress)); localStorage.setItem(activeKey, progress.runId); } catch { const notice=this.querySelector<HTMLElement>("[data-storage-warning]"); if(notice) notice.hidden=false; }
   track(progress.sequence > 0);
   display(".matie-onboard__stage", true);
   const standalone = progress.stages.some(step => step.id === "account" && step.status === "skipped");
   display("[data-character-number-row]", !standalone);
   display("[data-browser-account]", !standalone);
   const number = this.querySelector("[data-character-number]");
   if (number) number.textContent = standalone ? "" : progress.cityNumber ?? onboardPendingCityNumber;
   display("[data-onboard-restart]", true);
   const heading = this.querySelector<HTMLElement>(".pendant-name")!;
   if (heading.getAttribute("aria-label") !== progress.name) {
    heading.setAttribute("aria-label", progress.name);
    heading.style.setProperty("--name-length", String(Math.max(5, Array.from(progress.name).length)));
    heading.replaceChildren(...characterLetters(progress.name).map(letter => { const span = document.createElement("span"); span.textContent = letter.text; span.setAttribute("aria-hidden", "true"); span.style.animationDelay = letter.delay; return span; }));
    const plate = this.querySelector(".matie-nameplate [data-character-name]"); if (plate) plate.textContent = progress.name;
    this.querySelector("[data-swing-pet]")?.setAttribute("aria-label", `Swing ${progress.name}`);
   }
   const verified = verifiedRun === progress.runId;
   const note = verified && ["email-verification", "connection-required"].includes(progress.note) ? "working" : progress.note;
   this.querySelector("[data-onboard-note]")!.textContent = onboardNotes[note];
   const existingTaste = progress.existingTaste || account?.dataset.existingTasteRun === progress.runId;
   for (const step of progress.stages) {
    const row = this.querySelector<HTMLElement>(`[data-onboard-stage="${step.id}"]`)!;
    row.hidden = standalone && step.id === "account";
    const reused = step.id === "taste" && existingTaste;
    const shown = reused || (verified && step.id === "account") ? "complete" : step.status;
    row.dataset.status = shown;
    const status = row.querySelector<HTMLElement>("[data-stage-status]")!; status.textContent = reused ? "Memory already owned" : statusLabels[shown];
    status.classList.toggle("sr-only", !reused && !["waiting", "failed", "skipped"].includes(shown));
    if (["running", "waiting"].includes(shown)) row.setAttribute("aria-current", "step"); else row.removeAttribute("aria-current");
   }
   const destination = this.querySelector<HTMLAnchorElement>("[data-onboard-destination]")!;
   destination.hidden = !progress.destination;
   if (progress.destination) {
    const target = new URL(progress.destination);
    destination.href = target.href;
    destination.textContent = "Open " + progress.name + "’s Playground";
    const chat = this.querySelector<HTMLAnchorElement>("[data-onboard-chat]");
    if (chat) { chat.href = progress.chatUrl ?? (progress.cityNumber ? "/profile/matie/" : new URL("?view=chat", target).href); chat.textContent = "Chat with " + progress.name; }
   } else destination.removeAttribute("href");
   const storage = this.querySelector<HTMLElement>("[data-taste-storage]");
   if (storage) storage.textContent = progress.custody === "hosted" ? "Mate’s Table saves your food preferences privately. This browser saves your progress."
    : progress.custody === "independent" ? "Your food preferences stay on your own service. This browser saves your progress."
    : "Your food preferences stay with your Agent while you set up. This browser saves your progress.";
   display("[data-onboard-privacy]",progress.custody === "hosted");
   display("[data-onboard-next]", Boolean(progress.destination));
   display("[data-onboard-note]", !progress.destination);
   if (progress.destination && connection) connection.hidden = true;
   this.querySelector("[data-onboard-title]")!.textContent = progress.destination ? progress.name + " is ready" : "Setting up " + progress.name;
  };
  const saveTab = (key:string,value:string) => {try{window.sessionStorage.setItem(key,value);}catch{}};
  const readTab = (key:string) => {try{return window.sessionStorage.getItem(key);}catch{return null;}};
  function cleanFragment(runId: string) {
   const url = new URL(location.href);
   const fragment = new URLSearchParams(url.hash.slice(1));
   const pair = fragment.get("pair"), account = thisPage.querySelector<HTMLElement>("[data-browser-account]");
   if (account && pair) account.dataset.pair = pair;
   url.searchParams.set("run", runId);
   url.hash = "";
   window.history.replaceState(window.history.state,"",url);
  }
  const thisPage = this;
  const delta = readOnboardUpdate(location.hash);
  const incoming = readOnboardProgress(location.hash,delta ? read(prefix + delta.runId) : null);
  let saved: OnboardProgress | null = null;
  try { const id = incoming?.runId ?? new URL(location.href).searchParams.get("run") ?? localStorage.getItem(activeKey); if (id) saved = read(prefix + id); } catch { /* A fresh session starts in the waiting state. */ }
  if (verifiedRun) {
   const draft = takeSignInCheckpoint(verifiedRun);
   if (draft && (!saved || draft.sequence > saved.sequence)) saved = draft;
   const raw = account?.dataset.ownerProgress;
   const server = raw && onboardProgressSchema.safeParse(JSON.parse(raw));
   if (server && server.success && server.data.runId === verifiedRun) {
    if (!saved) saved = server.data;
    else if (server.data.destination && !saved.destination) saved = {
     ...server.data, sequence: saved.sequence + 1, preset:server.data.preset ?? saved.preset,
     stages:saved.stages.map(step => ({...step,status:step.status === "skipped" ? "skipped" : "complete"}))
    };
   }
  }
  function connect() {
   if (!live || events.signal.aborted) return;
   const session = live;
   const endpoint = new URL(onboardRelayPath, location.origin);
   endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
   const socket = channel = new WebSocket(endpoint, [onboardRelayProtocol, session.role + "." + session.key]);
   socket.addEventListener("message", ({ data }) => {
    if (socket !== channel) return;
    const message = parseOnboardRelayMessage(data);
    if (message?.type === "offline") { offline(); return; }
    if (message?.type === "update" && message.runId === session.id) {
     if (current && message.sequence <= current.sequence) return;
     const next = current && applyProgressDelta(current,message);
     if (next) apply(next); else socket.send(JSON.stringify({type:"sync"}));
     return;
    }
    if (message?.type !== "progress" || message.progress.runId !== session.id) return;
    if (connection) connection.hidden = true;
    apply(message.progress);
   });
   socket.addEventListener("close", () => {
    if (socket !== channel || events.signal.aborted) return;
    offline();
    reconnect = setTimeout(connect, 2000);
   });
  }
  function bindLive(progress: OnboardProgress | null) {
   const params = new URLSearchParams(location.hash.slice(1));
   try {
    if (progress) {
     const key = "matie:relay:" + progress.runId;
     if (params.has("watch") || params.has("edit")) saveTab(key, new URLSearchParams([...params].filter(([field]) => field==="watch"||field==="edit")).toString());
     else new URLSearchParams(readTab(key) ?? "").forEach((value,field)=>params.set(field,value));
    }
   } catch { /* A live tab can continue without session storage. */ }
   const editor = onboardRelayKeySchema.safeParse(params.get("edit"));
   const reader = onboardRelayKeySchema.safeParse(params.get("watch"));
   const key = editor.success ? editor.data : reader.success ? reader.data : null;
   const role = editor.success ? "edit" : "view";
   if (key === live?.key && progress?.runId === live?.id && role === live?.role) return;
   live = progress && key ? { id: progress.runId, role, key } : undefined;
   clearTimeout(reconnect);
   const previous = channel;
   channel = undefined;
   previous?.close();
   connect();
  }
  updateLook(incoming??saved);
  bindLive(incoming ?? saved);
  if (incoming || delta) cleanFragment((incoming ?? delta)!.runId);
  if (delta && !incoming && (!saved || saved.sequence < delta.sequence)) offline();
  if (saved) apply(saved, true);
  else if(delta && !incoming){track(true);offline();}
  if (incoming) apply(incoming);
  if (verifiedRun && !current) {
   track(true);
   display(".matie-onboard__stage", false);
   this.querySelector("[data-onboard-title]")!.textContent = "Your account is connected";
   this.querySelector("[data-onboard-note]")!.textContent = "Open the latest progress link from your Agent to see your saved Matie on this device.";
   const row = this.querySelector<HTMLElement>('[data-onboard-stage="account"]')!;
   row.dataset.status = "complete";
   row.querySelector("[data-stage-status]")!.textContent = "Complete";
  }
  this.querySelector("[data-onboard-copy]")?.addEventListener("click", async () => {
   const input = this.querySelector<HTMLTextAreaElement>("[data-onboard-prompt]");
   const feedback = this.querySelector("[data-onboard-copy-status]");
   if (!input || !feedback) return;
   const prompt = input.value;
   try {
    await navigator.clipboard.writeText(prompt);
    if (input.value === prompt) feedback.textContent = "Copied.";
   } catch {
    const panel = input.closest("details");
    if (panel) panel.open = true;
    input.focus();
    input.select();
    feedback.textContent = "Copy the selected instruction.";
   }
  }, { signal: events.signal });
  clear?.addEventListener("click", () => {
   if (!current) return;
   try {
    localStorage.removeItem("matie:onboard-look:"+current.runId); window.sessionStorage.removeItem("matie:look-key:"+current.runId);
    localStorage.removeItem(prefix + current.runId); window.sessionStorage.removeItem("matie:relay:"+current.runId);
    if (localStorage.getItem(activeKey) === current.runId) localStorage.removeItem(activeKey);
   } catch { /* The browser has no saved progress to clear. */ }
   window.location.replace(window.location.pathname);
  }, { signal: events.signal });
  window.addEventListener("hashchange", () => {
   const delta = readOnboardUpdate(location.hash);
   const progress = readOnboardProgress(location.hash,delta ? read(prefix+delta.runId) : null);
   if (!progress && delta) {
    if (!current || current.sequence < delta.sequence) { offline(); if(channel?.readyState===1) channel.send(JSON.stringify({type:"sync"})); }
    cleanFragment(delta.runId);
   }
   if (!progress) return;
   updateLook(progress);
   bindLive(progress);
   apply(progress); cleanFragment(progress.runId);
  }, { signal: events.signal });
  window.addEventListener("matie:onboard-progress", event => { const parsed = onboardProgressSchema.safeParse((event as CustomEvent).detail); if (parsed.success) apply(parsed.data); }, { signal: events.signal });
  window.addEventListener("storage",event => {
   if (current && event.key === prefix + current.runId) {const saved = read(event.key); if (saved) apply(saved,true);}
  },{signal:events.signal});
  this.dispose = () => { events.abort(); clearTimeout(reconnect); channel?.close(); };
 }
 disconnectedCallback() { this.dispose?.(); }
}
if (!customElements.get("matie-onboard")) customElements.define("matie-onboard", MatieOnboard);
