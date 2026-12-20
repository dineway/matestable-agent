import type { RunnerStatus } from "@matestable/matie-contracts/model-runner";
import { browserClient, readData, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";

class MatieRunnerConnections extends HTMLElement {
 private lifecycle?: AbortController;
 private timer?: ReturnType<typeof setInterval>;
 private state!: RunnerStatus;
 private busy = false;
 private reading = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.state = readData<RunnerStatus>(this);
  this.querySelector("[data-pair-form]")?.addEventListener("submit", event => { event.preventDefault(); void this.decide(true); }, { signal });
  this.querySelector("[name=code]")?.addEventListener("input", () => this.describe(), { signal });
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || button.disabled) return;
   if (button.hasAttribute("data-refresh-runners")) void this.refresh(true);
   if (button.dataset.declinePair) void this.decide(false, button.dataset.declinePair);
   if (button.dataset.revokeRunner) void this.run(async () => { await browserClient(this).request("codex/revoke", { id: button.dataset.revokeRunner }); this.message("Computer disconnected. Its pending model requests have stopped."); await this.refresh(true); });
  }, { signal });
  if (this.dataset.supported === "true") this.timer = setInterval(() => { if (!document.hidden) void this.refresh(false); }, 5000);
 }
 disconnectedCallback() { this.lifecycle?.abort(); clearInterval(this.timer); }
 private message(text: string) { this.querySelector("[data-runner-status]")!.textContent = text; }
 private code() {
  const raw = this.querySelector<HTMLInputElement>("[name=code]")?.value.toUpperCase().replace(/[^A-Z2-9]/g, "") ?? "";
  return raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : "";
 }
 private describe() {
  const pending = this.state.pairs.find(pair => pair.code === this.code());
  const description = this.querySelector<HTMLElement>("[data-pair-description]");
  if (!description) return;
  description.hidden = !pending;
  this.querySelector("[data-pair-label]")!.textContent = pending?.label ?? "";
  this.querySelector<HTMLButtonElement>("[data-approve-pair]")!.disabled = this.busy || !pending;
 }
 private async refresh(render: boolean) {
  if (this.reading || this.dataset.supported !== "true") return;
  this.reading = true;
  const error = this.querySelector<HTMLElement>("[data-runner-error]")!;
  try {
   const state = await browserClient(this).request<RunnerStatus>("codex/status", undefined, this.lifecycle?.signal);
   if (!this.isConnected) return;
   const changed = JSON.stringify(state) !== JSON.stringify(this.state);
   this.state = state; this.describe(); error.hidden = true;
   this.dispatchEvent(new CustomEvent("matie:runners", { bubbles: true, detail: state }));
   const list = this.querySelector<HTMLElement>('[data-matie-region="runner-list"]');
   if (list && (render || changed) && !list.contains(document.activeElement)) await refreshRegion(list);
  } catch (reason) { if (!this.lifecycle?.signal.aborted) showError(error, reason); }
  finally { this.reading = false; }
 }
 private async decide(approve: boolean, code = this.code()) {
  if (!this.state.pairs.some(pair => pair.code === code)) return;
  await this.run(async () => {
   await browserClient(this).request("codex/pair/decide", { code, approve });
   this.querySelector<HTMLInputElement>("[name=code]")!.value = "";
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
