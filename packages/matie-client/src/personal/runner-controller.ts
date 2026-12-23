import type { RunnerStatus } from "@matestable/matie-contracts/model-runner";
import { browserClient, readData, showError } from "@matestable/matie-client-sdk/browser/environment";

class MatieRunnerConnections extends HTMLElement {
 private lifecycle?: AbortController;
 private timer?: ReturnType<typeof setInterval>;
 private state!: RunnerStatus;
 private busy = false;
 private reading = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.state = readData<RunnerStatus>(this);
  this.closest("matie-personal-settings")?.addEventListener("matie:personal-settings-saved",()=>this.message(""),{signal});
  this.renderList();
  this.querySelector("[data-pair-form]")?.addEventListener("submit", event => { event.preventDefault(); void this.decide(true); }, { signal });
  this.querySelector("[name=code]")?.addEventListener("input", () => {
   this.describe();
   if(this.code() && !this.state.pairs.some(pair=>pair.code===this.code())) void this.refresh(true);
  }, { signal });
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || button.disabled) return;
   if (button.hasAttribute("data-refresh-runners")) void this.refresh(true);
   if (button.dataset.declinePair) void this.decide(false, button.dataset.declinePair);
   if (button.dataset.revokeRunner) {
    const id = button.dataset.revokeRunner;
    const device = this.state.connections.find(item => item.id === id);
    if (!device || !window.confirm("Disconnect " + device.label + "? This stops its pending replies. Pair again to reconnect.")) return;
    void this.run(async () => {
     await browserClient(this).request("codex/revoke", { id });
     this.message("Computer disconnected. Its pending model requests have stopped.");
     await this.refresh(true);
     if (!this.state.connections.some(item => !item.revoked)) {
      const details = this.querySelector<HTMLDetailsElement>("[data-pair-details]");
      if (details) details.open = true;
     }
    });
   }
  }, { signal });
  if (this.dataset.supported === "true") this.timer = setInterval(() => { if (!document.hidden && !this.closest("[hidden]")) void this.refresh(false); }, 5000);
 }
 disconnectedCallback() { this.lifecycle?.abort(); clearInterval(this.timer); }
 private message(text: string) { this.querySelector("[data-runner-status]")!.textContent = text; }
 private renderList() {
  const list = this.querySelector<HTMLElement>("[data-matie-region=runner-list]");
  if (!list) return;
  list.replaceChildren();
  const row = (name:string, note:string, action:string) => {
   const item = document.createElement("div"), group = document.createElement("div");
   const title = document.createElement("strong"), description = document.createElement("p"), button = document.createElement("button");
   title.textContent = name; description.textContent = note;
   button.type = "button"; button.textContent = action;
   group.append(title,description); item.className = "personal-maintenance-key"; item.append(group,button); list.append(item);
   return button;
  };
  for (const pair of this.state.pairs) row(pair.label,"Waiting for approval","Decline").dataset.declinePair = pair.code;
  for (const device of this.state.connections) {
   if (device.revoked) continue;
   const note = [device.online && device.available ? "Online" : "Offline",device.profileLabel,
    device.completedAt && "Last reply " + new Date(device.completedAt).toLocaleString()].filter(Boolean).join(" · ");
   row(device.label,note,"Disconnect").dataset.revokeRunner = device.id;
  }
 }
 private code() {
  const raw = this.querySelector<HTMLInputElement>("[name=code]")?.value.toUpperCase().replace(/[^A-Z2-9]/g, "") ?? "";
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : "";
 }
 private describe() {
  const pending = this.state.pairs.find(pair => pair.code === this.code());
  const description = this.querySelector<HTMLElement>("[data-pair-description]");
  if (!description) return;
  description.hidden = !pending;
  const feedback=this.querySelector<HTMLElement>("[data-code-feedback]");
  if (feedback) {
   feedback.hidden = !this.code() || Boolean(pending);
   feedback.textContent = this.reading ? "Checking the code…" : "No matching request. Check the code or pair again after five minutes.";
  }
  this.querySelector("[data-pair-label]")!.textContent = pending?.label ?? "";
  this.querySelector<HTMLButtonElement>("[data-approve-pair]")!.disabled = this.busy || !pending;
 }
 private async refresh(render: boolean) {
  if (this.reading || this.dataset.supported !== "true") return;
  this.reading = true;this.describe();
  const refreshButton=this.querySelector<HTMLButtonElement>("[data-refresh-runners]");
  if (refreshButton && render) refreshButton.disabled=true;
  const error = this.querySelector<HTMLElement>("[data-runner-error]")!;
  try {
   const state = await browserClient(this).request<RunnerStatus>("codex/status", undefined, this.lifecycle?.signal);
   if (!this.isConnected) return;
   const changed = JSON.stringify(state) !== JSON.stringify(this.state);
   this.state = state; this.describe(); error.hidden = true;
   if (this.querySelector("[data-runner-status]")?.textContent?.startsWith("Computer connected.") && state.connections.some(item=>item.online && item.available && !item.revoked)) this.message("");
   if (changed || render) this.dispatchEvent(new CustomEvent("matie:runners", { bubbles: true, detail: state }));
   const list = this.querySelector<HTMLElement>('[data-matie-region="runner-list"]');
   if (list && (render || changed) && (render || !list.contains(document.activeElement))) this.renderList();
  } catch (reason) { if (!this.lifecycle?.signal.aborted) showError(error, reason); }
  finally { this.reading = false;this.describe();if (refreshButton)refreshButton.disabled=false; }
 }
 private async decide(approve: boolean, code = this.code()) {
  if (!this.state.pairs.some(pair => pair.code === code)) return;
  await this.run(async () => {
   await browserClient(this).request("codex/pair/decide", { code, approve });
   this.querySelector<HTMLInputElement>("[name=code]")!.value = "";
   if(approve)this.querySelector<HTMLDetailsElement>("[data-pair-details]")!.open=false;
   this.message(approve ? "Computer connected. Start its local Matie connection, then choose its model above." : "Connection request declined.");
   await this.refresh(true);
  });
 }
 private async run(operation: () => Promise<void>) {
  if (this.busy) return;
  this.busy = true; this.describe(); this.querySelector<HTMLElement>("[data-runner-error]")!.hidden = true;
  try { await operation(); } catch (reason) { showError(this.querySelector<HTMLElement>("[data-runner-error]")!, reason); }
  finally { this.busy = false; this.describe(); }
 }
}
if (!customElements.get("matie-runner-connections")) customElements.define("matie-runner-connections", MatieRunnerConnections);
