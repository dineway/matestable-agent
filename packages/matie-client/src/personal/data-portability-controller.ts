import { MAX_TASTE_ASSET_ARCHIVE_BYTES } from "@matestable/matie-contracts/avatar-archive";
import type { PersonalWorkspaceState } from "./native-environment.js";
import { browserClient, refreshRegion, showError } from "@matestable/matie-client-sdk/browser/environment";
import { downloadPersonalData } from "./client.js";
import { installTaskTabs } from "./task-tabs.js";

async function destinationOrigin(file?: File) {
  const invalid = new Error("Choose a destination file from an updated, empty Matie.");
  if (!file || file.size > 8000) throw invalid;
  const receiver = JSON.parse(await file.text());
  if (
    receiver?.format !== "matie-destination" ||
    !Array.isArray(receiver.archiveVersions) ||
    !receiver.archiveVersions.includes(6)
  )
    throw invalid;
  const url = URL.parse(receiver.origin);
  const local = ["127.0.0.1", "localhost", "[::1]"];
  if (
    !url ||
    receiver.origin !== url.origin ||
    url.origin === location.origin ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && local.includes(url.hostname) && local.includes(location.hostname))
    )
  )
    throw invalid;
  return url.origin;
}

class MatiePersonalData extends HTMLElement {
  private lifecycle?: AbortController;
  private busy = false;
  connectedCallback() {
    this.lifecycle?.abort();
    this.lifecycle = new AbortController();
    const { signal } = this.lifecycle;
    installTaskTabs(this, signal);
    const move = this.querySelector<HTMLFormElement>("[data-move-form]");
    const fileInput = this.querySelector<HTMLInputElement>("[data-destination-file]");
    const address = this.querySelector<HTMLInputElement>("[name=destination]");
    const prepare = this.querySelector<HTMLButtonElement>("[data-prepare-transfer]");
    const target = this.querySelector<HTMLElement>("[data-file-target]");
    const hint = target?.textContent ?? "";
    const clearFeedback = () => {
      this.message("");
      this.querySelector<HTMLElement>("[data-data-error]")!.hidden = true;
      const fallback = this.querySelector<HTMLElement>("[data-copy-fallback]");
      if (fallback) fallback.hidden = true;
    };
    move?.addEventListener("input", clearFeedback, { signal });
    move?.addEventListener(
      "change",
      (event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || input.name !== "moveMethod") return;
        const files = input.value === "files";
        for (const item of move.querySelectorAll<HTMLElement>(
          "[data-move-files], [data-move-pause], [data-prepare-transfer]",
        ))
          item.hidden = !files;
        move.querySelector<HTMLElement>("[data-move-address]")!.hidden = files;
        const copy = move.querySelector<HTMLButtonElement>("[data-copy-move]")!;
        copy.disabled = copy.hidden = files;
        address!.disabled = files;
        fileInput!.disabled = !files;
        prepare!.disabled = !files || !fileInput!.files?.length;
      },
      { signal },
    );
    this.querySelector<HTMLSelectElement>("[name=retention]")?.addEventListener(
      "change",
      (event) => {
        const note = this.querySelector<HTMLElement>("[data-delete-warning]");
        if (note) note.hidden = (event.target as HTMLSelectElement).value !== "delete";
      },
      { signal },
    );
    this.addEventListener("matie:task-change", clearFeedback, { signal });
    this.querySelector("[data-recover-confirmation]")?.addEventListener(
      "change",
      (event) => {
        this.querySelector<HTMLButtonElement>("[data-recover-backup]")!.disabled =
          this.busy || !(event.target as HTMLInputElement).checked;
      },
      { signal },
    );
    this.querySelector("[data-restore-backup]")?.addEventListener(
      "change",
      (event) => {
        const input = event.target as HTMLInputElement,
          file = input.files?.[0];
        if (!file) return;
        void this.run(async () => {
          if (file.size > MAX_TASTE_ASSET_ARCHIVE_BYTES) throw new Error("Choose a backup under 32 MB.");
          await browserClient(this).request("transfer/restore", { archive: JSON.parse(await file.text()) });
          await this.refresh("Taste restored.");
        });
        input.value = "";
      },
      { signal },
    );
    fileInput?.addEventListener(
      "change",
      async () => {
        const file = fileInput.files?.[0];
        prepare!.disabled = true;
        target!.textContent = hint;
        if (!file) return;
        try {
          const destination = await destinationOrigin(file);
          if (fileInput.files?.[0] !== file) return;
          target!.textContent = "Destination selected · " + destination;
          prepare!.disabled = fileInput.disabled;
        } catch (reason) {
          if (fileInput.files?.[0] !== file) return;
          fileInput.value = "";
          showError(
            this.querySelector("[data-data-error]")!,
            reason instanceof SyntaxError ? new Error("Choose a valid Matie JSON file.") : reason,
          );
        }
      },
      { signal },
    );
    for (const [selector, operation, filename] of [
      ["[data-release-source]", "transfer/release", "matie-release.json"],
      ["[data-activate-release]", "transfer/activate", ""],
    ])
      this.querySelector<HTMLInputElement>(selector)?.addEventListener(
        "change",
        (event) => {
          const input = event.target as HTMLInputElement,
            file = input.files?.[0];
          if (!file) return;
          void this.run(async () => {
            if (file.size > 8000) throw new Error("Choose the small receipt or release file for this move.");
            let payload = JSON.parse(await file.text());
            if (operation === "transfer/release")
              payload = { transferId: payload.transferId, digest: payload.digest, destination: payload.destination };
            const result = await browserClient(this).request(operation, payload);
            if (filename) downloadPersonalData(result, filename);
            await this.refresh(
              filename ? "Release file downloaded." : "Move completed. This instance is now your current Taste.",
            );
          });
          input.value = "";
        },
        { signal },
      );
    this.addEventListener(
      "click",
      (event) => {
        const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
        if (!button || button.disabled) return;
        if (button.hasAttribute("data-download-destination"))
          void this.run(async () => {
            downloadPersonalData(await browserClient(this).request("transfer/destination"), "matie-destination.json");
            this.message("Destination file downloaded. Use it at the old Matie before starting the move.");
          });
        if (button.hasAttribute("data-download-receipt"))
          downloadPersonalData(JSON.parse(button.dataset.receipt!), "matie-restored.json");
        if (button.hasAttribute("data-download-release"))
          void this.run(async () =>
            downloadPersonalData(
              await browserClient(this).request("transfer/release", JSON.parse(button.dataset.receipt!)),
              "matie-release.json",
            ),
          );
        if (button.dataset.resumeTransfer)
          void this.run(async () => {
            const bundle = await browserClient(this).request<{ archive: unknown }>("transfer/resume", {
              id: button.dataset.resumeTransfer,
            });
            downloadPersonalData(bundle.archive, "matie-transfer.json");
          });
        if (button.hasAttribute("data-retry-transfer")) void this.run(() => refreshRegion(this));
        if (button.hasAttribute("data-download-backup"))
          void this.run(async () => {
            const client = browserClient(this),
              includeHistory = this.querySelector<HTMLInputElement>("[data-include-history]")!.checked;
            const capabilities = await client.request<{ archiveVersions: number[] }>("capabilities");
            if (includeHistory && !capabilities.archiveVersions?.some((version) => version >= 3 && version <= 6))
              throw new Error("Update this Matie server before including conversations. Your selection is kept.");
            const path = capabilities.archiveVersions?.includes(6)
              ? `export?archiveVersion=6&includeHistory=${includeHistory}`
              : capabilities.archiveVersions?.includes(5)
                ? `export?archiveVersion=5&includeHistory=${includeHistory}`
                : capabilities.archiveVersions?.includes(4)
                  ? `export?archiveVersion=4&includeHistory=${includeHistory}`
                  : includeHistory
                    ? "export?archiveVersion=3"
                    : "export";
            downloadPersonalData(await client.request(path), "matie-taste.json");
            this.message(
              includeHistory
                ? "Your backup includes private conversations. Keep the file private."
                : "Your Taste backup is ready. Conversations were not included.",
            );
          });
        if (
          button.dataset.recoverBackup &&
          this.querySelector<HTMLInputElement>("[data-recover-confirmation]")?.checked
        )
          void this.run(async () => {
            await browserClient(this).request("transfer/recover", {
              id: button.dataset.recoverBackup,
              confirmation: "replace-unavailable-source",
            });
            await this.refresh("This instance is now your current Taste.");
          });
        if (button.dataset.cancelTransfer)
          void this.run(async () => {
            await browserClient(this).request("transfer/cancel", { id: button.dataset.cancelTransfer });
            await this.refresh("Move cancelled. This instance is current again.");
          });
      },
      { signal },
    );
    move?.addEventListener(
      "submit",
      (event) => {
        event.preventDefault();
        const form = new FormData(move);
        void this.run(async () => {
          if (form.get("moveMethod") === "files") {
            const destination = await destinationOrigin(fileInput?.files?.[0]);
            const client = browserClient(this),
              capabilities = await client.request<{ archiveVersions: number[] }>("capabilities");
            if (!capabilities.archiveVersions.includes(6))
              throw new Error("Update this Matie before moving original conversations and Character settings.");
            const bundle = await client.request<{ archive: unknown }>("transfer/prepare", {
              destination,
              retention: form.get("retention"),
              includeHistory: Boolean(form.get("includeHistory")),
              archiveVersion: 6,
            });
            downloadPersonalData(bundle.archive, "matie-transfer.json");
            await this.refresh("Transfer file downloaded.");
            return;
          }
          const target = URL.parse(String(form.get("destination")));
          if (
            !target ||
            target.protocol !== "https:" ||
            target.username ||
            target.password ||
            target.origin === location.origin
          )
            throw new Error("Use the HTTPS address of your new Matie.");
          const text = `Use the Matie creation skill to move my Taste from ${location.origin} to ${target.origin}. After verifying restoration, ${form.get("retention") === "retain" ? "retain the old private memory as a read-only backup" : "delete the old private memory"}. ${form.get("includeHistory") ? "Include my private conversations, attachments and any saved restaurants with includeHistory=true." : "Do not include conversations."} Use archive version 6 for the complete Character, avatars and ignored Taste interpretations. Verify both instances support my selection before freezing the source. Keep one current writer and complete the transfer handoff.`;
          try {
            await navigator.clipboard.writeText(text);
            this.message("Move request copied. Paste it into Codex to continue with your connected instances.");
          } catch {
            const fallback = this.querySelector<HTMLElement>("[data-copy-fallback]")!;
            fallback.hidden = false;
            fallback.querySelector("textarea")!.value = text;
            fallback.querySelector("textarea")!.select();
            this.message("Copy this request into Codex to continue.");
          }
        });
      },
      { signal },
    );
  }
  disconnectedCallback() {
    this.lifecycle?.abort();
  }
  private message(text: string) {
    this.querySelector("[data-data-status]")!.textContent = text;
  }
  private async refresh(message: string) {
    const container = this.parentElement;
    const client = this.closest("matie-personal-workspace") ? browserClient(this) : null;
    try {
      await refreshRegion(this);
    } catch {
      this.message(message + " Reopen Data to refresh the saved status.");
      return;
    }
    const status = container?.querySelector("[data-data-status]");
    if (status) status.textContent = message;
    if (!client || !container?.isConnected) return;
    try {
      const state = await client.request<PersonalWorkspaceState>("state?scope=playground");
      container.dispatchEvent(
        new CustomEvent("matie:character-saved", { bubbles: true, detail: state.settings.character }),
      );
    } catch {
      if (status) status.textContent = message + " Reopen the Playground to see the saved character.";
    }
  }
  private async run(operation: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.setAttribute("aria-busy", "true");
    for (const item of this.querySelectorAll<HTMLElement>("form, .settings-tabs")) item.inert = true;
    const error = this.querySelector<HTMLElement>("[data-data-error]")!;
    error.hidden = true;
    this.message("Working…");
    try {
      await operation();
      if (this.querySelector("[data-data-status]")?.textContent === "Working…") this.message("Done");
    } catch (reason) {
      this.message("");
      showError(error, reason instanceof SyntaxError ? new Error("Choose a valid Matie JSON file.") : reason);
    } finally {
      this.busy = false;
      this.removeAttribute("aria-busy");
      for (const item of this.querySelectorAll<HTMLElement>("form, .settings-tabs")) item.inert = false;
    }
  }
}
if (!customElements.get("matie-personal-data")) customElements.define("matie-personal-data", MatiePersonalData);
