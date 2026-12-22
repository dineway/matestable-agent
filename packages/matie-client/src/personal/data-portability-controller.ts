import { MAX_TASTE_ASSET_ARCHIVE_BYTES } from "@matestable/matie-contracts/avatar-archive";
import { browserClient, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
import { downloadPersonalData } from "./client.js";
class MatiePersonalData extends HTMLElement {
 private lifecycle?: AbortController;
 private busy = false;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.querySelector("[data-recover-confirmation]")?.addEventListener("change", event => {
   this.querySelector<HTMLButtonElement>("[data-recover-backup]")!.disabled = this.busy || !(event.target as HTMLInputElement).checked;
  }, { signal });
  this.querySelector("[data-restore-backup]")?.addEventListener("change", event => {
   const input = event.target as HTMLInputElement, file = input.files?.[0]; if (!file) return;
   void this.run(async () => {
    if (file.size > MAX_TASTE_ASSET_ARCHIVE_BYTES) throw new Error("Choose a backup under 32 MB.");
    await browserClient(this).request("transfer/restore", { archive: JSON.parse(await file.text()) });
    await this.refresh("Taste restored. Review the read-only copy before making it current.");
   }); input.value = "";
  }, { signal });
  this.querySelector<HTMLInputElement>("[data-destination-file]")?.addEventListener("change", event => {
   const file = (event.target as HTMLInputElement).files?.[0]; if (!file) return;
   void this.run(async () => {
    if (file.size > 8000) throw new Error("Choose the small destination file from your new Matie.");
    const receiver = JSON.parse(await file.text()), url = new URL(String(receiver.origin));
    if (receiver.format !== "matie-destination" || receiver.origin !== url.origin) throw new Error("Choose a Matie destination file.");
    this.querySelector<HTMLInputElement>('[name="destination"]')!.value = url.origin;
    this.message(`Destination selected: ${url.origin}. Starting the move pauses edits here until completion or cancellation.`);
   });
  }, { signal });
  for (const [selector, operation, filename] of [["[data-release-source]", "transfer/release", "matie-release.json"], ["[data-activate-release]", "transfer/activate", ""]]) this.querySelector<HTMLInputElement>(selector)?.addEventListener("change", event => {
   const input = event.target as HTMLInputElement, file = input.files?.[0]; if (!file) return;
   void this.run(async () => {
    if (file.size > 8000) throw new Error("Choose the small receipt or release file for this move.");
    let payload = JSON.parse(await file.text());
    if (operation === "transfer/release") payload = { transferId: payload.transferId, digest: payload.digest, destination: payload.destination };
    const result = await browserClient(this).request(operation, payload);
    if (filename) downloadPersonalData(result, filename);
    await this.refresh(filename ? "Old copy released. Open the downloaded release file in the new Matie to finish." : "Move completed. This instance is now your current Taste.");
   }); input.value = "";
  }, { signal });
  this.addEventListener("click", event => {
   const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
   if (!button || button.disabled) return;
   if (button.hasAttribute("data-download-destination")) void this.run(async () => { downloadPersonalData(await browserClient(this).request("transfer/destination"), "matie-destination.json"); this.message("Destination file downloaded. Use it at the old Matie before starting the move."); });
   if (button.hasAttribute("data-download-receipt")) downloadPersonalData(JSON.parse(button.dataset.receipt!), "matie-restored.json");
   if (button.hasAttribute("data-download-release")) void this.run(async () => downloadPersonalData(await browserClient(this).request("transfer/release", JSON.parse(button.dataset.receipt!)), "matie-release.json"));
   if (button.dataset.resumeTransfer) void this.run(async () => { const bundle = await browserClient(this).request<{ archive: unknown }>("transfer/resume", { id: button.dataset.resumeTransfer }); downloadPersonalData(bundle.archive, "matie-transfer.json"); });
   if (button.hasAttribute("data-prepare-transfer")) void this.run(async () => {
    const file = this.querySelector<HTMLInputElement>("[data-destination-file]")?.files?.[0];
    if (!file || file.size > 8000) throw new Error("Choose the destination file downloaded from your empty new Matie.");
    const receiver = JSON.parse(await file.text()), destination = new URL(String(receiver.origin));
    if (receiver.format !== "matie-destination" || receiver.origin !== destination.origin || !(destination.protocol === "https:" || destination.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(destination.hostname) && ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)) || destination.username || destination.password || !receiver.archiveVersions?.includes(6)) throw new Error("Use a destination file from an updated empty Matie supporting archive version 6.");
    const form = new FormData(this.querySelector<HTMLFormElement>("[data-move-form]")!);
    const client = browserClient(this), capabilities = await client.request<{ archiveVersions: number[] }>("capabilities");
    if (!capabilities.archiveVersions.includes(6)) throw new Error("Update this Matie before moving original conversations and Character settings.");
    const bundle = await client.request<{ archive: unknown }>("transfer/prepare", { destination: destination.origin, retention: form.get("retention"), includeHistory: Boolean(form.get("includeHistory")), archiveVersion: 6 });
    downloadPersonalData(bundle.archive, "matie-transfer.json");
    await this.refresh("Transfer file ready. Restore it in the new Matie, inspect its data, then bring its restore receipt here. Edits are paused until completion or cancellation.");
   });
   if (button.hasAttribute("data-download-backup")) void this.run(async () => {
    const client = browserClient(this), includeHistory = this.querySelector<HTMLInputElement>("[data-include-history]")!.checked;
    const capabilities = await client.request<{ archiveVersions: number[] }>("capabilities");
    if (includeHistory && !capabilities.archiveVersions?.some(version => version >= 3 && version <= 6)) throw new Error("Update this Matie server before including conversations. Your selection is kept.");
    const path = capabilities.archiveVersions?.includes(6) ? `export?archiveVersion=6&includeHistory=${includeHistory}` : capabilities.archiveVersions?.includes(5) ? `export?archiveVersion=5&includeHistory=${includeHistory}` : capabilities.archiveVersions?.includes(4) ? `export?archiveVersion=4&includeHistory=${includeHistory}` : includeHistory ? "export?archiveVersion=3" : "export";
    downloadPersonalData(await client.request(path), "matie-taste.json");
    this.message(includeHistory ? "Your backup includes private conversations. Keep the file private." : "Your Taste backup is ready. Conversations were not included.");
   });
   if (button.dataset.recoverBackup && this.querySelector<HTMLInputElement>("[data-recover-confirmation]")?.checked) void this.run(async () => {
    await browserClient(this).request("transfer/recover", { id: button.dataset.recoverBackup, confirmation: "replace-unavailable-source" }); await this.refresh("This instance is now your current Taste.");
   });
   if (button.dataset.cancelTransfer) void this.run(async () => { await browserClient(this).request("transfer/cancel", { id: button.dataset.cancelTransfer }); await this.refresh("Move cancelled. This instance is current again."); });
  }, { signal });
  this.querySelector("[data-move-form]")?.addEventListener("submit", event => {
   event.preventDefault(); const form = new FormData(event.target as HTMLFormElement);
   void this.run(async () => {
    const target = new URL(String(form.get("destination"))); if (target.protocol !== "https:" || target.username || target.password) throw new Error("Use the HTTPS address of your new Matie.");
    const text = `Use the Matie creation skill to move my Taste from ${location.origin} to ${target.origin}. After verifying restoration, ${form.get("retention") === "retain" ? "retain the old private memory as a read-only backup" : "delete the old private memory"}. ${form.get("includeHistory") ? "Include my private conversations. Prefer archive version 6 with includeHistory=true to preserve the complete Character, avatar library, original messages, attachments and ignored Taste interpretations too; verify both instances support the selected format before freezing the source." : "Do not include conversations."} Use archive version 6 to carry my local avatar library and ignored Taste interpretations; verify destination support before freezing the source. Keep one current writer and complete the transfer handoff.`;
    try { await navigator.clipboard.writeText(text); this.message("Move request copied. Paste it into Codex to continue with your connected instances."); }
    catch { const fallback = this.querySelector<HTMLElement>("[data-copy-fallback]")!; fallback.hidden = false; fallback.querySelector("textarea")!.value = text; fallback.querySelector("textarea")!.select(); this.message("Copy this request into Codex to continue."); }
   });
  }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); }
 private message(text: string) { this.querySelector("[data-data-status]")!.textContent = text; }
 private async refresh(message: string) {
  const root = this.closest<HTMLElement>('[data-matie-region="personal-workspace"]') ?? this;
  await refreshRegion(root); const status = document.querySelector("[data-data-status]"); if (status) status.textContent = message;
 }
 private async run(operation: () => Promise<void>) {
  if (this.busy) return; this.busy = true; this.setAttribute("aria-busy", "true");
  const error = this.querySelector<HTMLElement>("[data-data-error]")!; error.hidden = true;
  try { await operation(); } catch (reason) { showError(error, reason); }
  finally { this.busy = false; this.removeAttribute("aria-busy"); }
 }
}
if (!customElements.get("matie-personal-data")) customElements.define("matie-personal-data", MatiePersonalData);
