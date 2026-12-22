const checkInterval = 30 * 60_000;
const labels = { client: "Client", server: "Server", contracts: "Contracts" };
type Update = { sdk: keyof typeof labels; version: string };

function upgradePrompt(origin: string, connected: boolean) {
 const mode = connected ? "connected" : "independent";
 return `Upgrade my existing ${mode} Matie Playground at ${origin}/ to the latest published Matestable SDKs. Follow https://github.com/dineway/matestable-agent/blob/main/packages/matie-client/docs/upgrades.md. Update the same ChatGPT Site, preserve its access settings, data, connections and customizations, then verify it. Do not create or initialize another Matie.`;
}

let lastCheck = 0;
let available = "";
async function check(signal: AbortSignal) {
 if (lastCheck && Date.now() - lastCheck < checkInterval) return available;
 const started = Date.now();
 const response = await fetch("/api/matie-release.json", { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), priority: "low" });
 if (!response.ok) return "";
 const { updates } = await response.json() as { updates: Update[] };
 if (signal.aborted || !Array.isArray(updates) || updates.length > 3) return "";
 const versions = updates.filter(u => Object.hasOwn(labels, u.sdk) && /^\d+\.\d+\.\d+$/.test(u.version));
 available = versions.map(u => labels[u.sdk] + " " + u.version).join(" · ");
 lastCheck = started;
 return available;
}

// Some embedded Sites expose the user-initiated copy event but not async clipboard access.
async function copyPrompt(text: string) {
 try {
  await navigator.clipboard.writeText(text);
  return true;
 } catch {
  let written = false;
  const onCopy = (event: ClipboardEvent) => {
   if (!event.clipboardData) return;
   event.clipboardData.setData("text/plain", text);
   event.preventDefault();
   written = true;
  };
  document.addEventListener("copy", onCopy, { once: true });
  try { return document.execCommand("copy") && written; }
  catch { return false; }
  finally { document.removeEventListener("copy", onCopy); }
 }
}

class MatieSiteUpdate extends HTMLElement {
 private lifecycle?: AbortController;
 connectedCallback() {
  this.lifecycle?.abort();
  const { signal } = this.lifecycle = new AbortController();
  const button = this.querySelector<HTMLButtonElement>("[data-copy-update]")!;
  const tip = this.querySelector<HTMLElement>("[role=status]")!;
  let busy = false, copying = false, timer = 0, clearTip = 0;
  const refresh = async () => {
   if (signal.aborted || document.hidden || busy) return;
   busy = true;
   try {
    const next = await check(signal);
    if (signal.aborted) return;
    this.hidden = !next;
    button.setAttribute("aria-label", "Update available. Copy upgrade prompt for ChatGPT. " + next);
   } catch { /* A release check must never interrupt the game. */ }
   finally { busy = false; }
  };
  const reset = () => {
   clearTimeout(clearTip);
   tip.textContent = "";
   button.removeAttribute("data-copied");
  };
  button.addEventListener("click", async () => {
   if (copying) return;
   copying = true;
   const copied = await copyPrompt(upgradePrompt(location.origin, this.hasAttribute("data-connected")));
   copying = false;
   if (signal.aborted) return;
   reset();
   button.toggleAttribute("data-copied", copied);
   tip.textContent = copied ? "Copied. Paste into ChatGPT." : "Copy blocked. Try a new tab.";
   clearTip = window.setTimeout(reset, 3500);
  }, { signal });
  const initial = window.setTimeout(() => {
   void refresh();
   timer = window.setInterval(refresh, checkInterval);
  }, 2500);
  document.addEventListener("visibilitychange", refresh, { signal });
  signal.addEventListener("abort", () => { clearTimeout(initial); clearInterval(timer); reset(); }, { once: true });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
}
if (!customElements.get("matie-site-update")) customElements.define("matie-site-update", MatieSiteUpdate);
