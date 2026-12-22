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

class MatieSiteUpdate extends HTMLElement {
 private lifecycle?: AbortController;
 connectedCallback() {
  this.lifecycle?.abort();
  const { signal } = this.lifecycle = new AbortController();
  const copy = this.querySelector<HTMLButtonElement>("[data-copy-update]")!;
  const title = this.querySelector<HTMLElement>("[data-update-title]")!;
  const version = this.querySelector<HTMLElement>("[data-update-version]")!;
  const action = this.querySelector<HTMLElement>("[data-update-action]")!;
  const manual = this.querySelector<HTMLTextAreaElement>("textarea")!;
  const storageKey = "matie:declined-update";
  let busy = false, dismissed = "";
  const refresh = async () => {
   if (signal.aborted || document.hidden || busy) return;
   busy = true;
   try {
    const next = await check(signal);
    if (signal.aborted) return;
    try { dismissed = sessionStorage.getItem(storageKey) ?? ""; } catch {}
    this.hidden = !next || next === dismissed;
    if (version.textContent !== next) {
     version.textContent = next;
     title.textContent = "SDK update available";
     action.textContent = "Copy upgrade prompt for ChatGPT";
     manual.hidden = true;
    }
   } catch { /* A release check must never interrupt the game. */ }
   finally { busy = false; }
  };
  copy.addEventListener("click", async () => {
   const text = upgradePrompt(location.origin, this.hasAttribute("data-connected"));
   try {
    await navigator.clipboard.writeText(text);
    manual.hidden = true;
    title.textContent = "Upgrade prompt copied";
    action.textContent = "Paste it into ChatGPT and send it.";
   } catch {
    title.textContent = "Copy the prompt below";
    action.textContent = "Paste it into ChatGPT and send it.";
    manual.value = text;
    manual.hidden = false;
    manual.focus({ preventScroll: true });
    manual.select();
    manual.scrollTop = 0;
   }
  }, { signal });
  this.querySelector("[data-dismiss-update]")!.addEventListener("click", () => {
   this.hidden = true;
   dismissed = version.textContent ?? "";
   try { sessionStorage.setItem(storageKey, dismissed); } catch {}
  }, { signal });
  let timer = 0;
  const initial = window.setTimeout(() => {
   void refresh();
   timer = window.setInterval(refresh, checkInterval);
  }, 2500);
  document.addEventListener("visibilitychange", refresh, { signal });
  signal.addEventListener("abort", () => { clearTimeout(initial); clearInterval(timer); }, { once: true });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
}
if (!customElements.get("matie-site-update")) customElements.define("matie-site-update", MatieSiteUpdate);
