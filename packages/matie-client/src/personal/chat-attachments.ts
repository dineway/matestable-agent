import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  type ChatAttachment,
} from "@matestable/matie-contracts/chat";
import { browserClient, errorMessage } from "../browser/environment.js";
interface AttachmentsOptions {
  signal: AbortSignal;
  files: () => ChatAttachment[];
  change: (files: ChatAttachment[]) => void;
  update: () => void;
}

export function installAttachments(form: HTMLFormElement, options: AttachmentsOptions) {
  const { signal, files, change, update } = options;
  const upload = form.querySelector<HTMLInputElement>("[data-chat-upload]");
  const button = form.querySelector<HTMLButtonElement>("[data-attach]");
  const status = form.querySelector<HTMLElement>("[data-chat-file-status]")!;
  const container = form.querySelector<HTMLElement>("[data-chat-files]")!;
  let loading = false;
  const message = (text: string) => {
    status.textContent = text;
    status.hidden = !text;
  };
  function show() {
    const next = files();
    container.hidden = !next.length;
    container.replaceChildren(
      ...next.map((file) => {
        const badge = document.createElement("button");
        badge.type = "button";
        badge.setAttribute("aria-label", "Remove " + file.name);
        const name = document.createElement("span");
        name.textContent = file.name;
        badge.title = file.name;
        badge.append(name, "×");
        badge.onclick = () => {
          if (loading || container.inert) return;
          change(files().filter((item) => item.id !== file.id));
          show();
          message("");
          update();
          void browserClient(form)
            .request("chat/attachments/discard", { id: file.id })
            .catch(() => message("File detached. Unsent uploads expire on the server."));
        };
        return badge;
      }),
    );
  }
  const locked = () => loading || form.getAttribute("aria-busy") === "true";
  async function add(selected: File[]) {
    if (!selected.length || locked() || !button) return;
    if (selected.length + files().length > MAX_ATTACHMENTS) return message("Attach up to three files at a time.");
    if (
      selected.some(
        (file) =>
          !file.size || file.size > MAX_ATTACHMENT_BYTES || !ATTACHMENT_TYPES.some((mime) => mime === file.type),
      )
    )
      return message("Choose a JPEG, PNG, WebP or PDF up to 3 MB each.");
    loading = true;
    update();
    try {
      for (const file of selected) {
        message("Attaching " + file.name + "…");
        const data = new FormData();
        data.set("file", file);
        const saved = await browserClient(form).request<ChatAttachment>("chat/attachments", data, signal);
        if (signal.aborted) return;
        change([...files(), saved]);
        show();
      }
      message("");
    } catch (reason) {
      if (!signal.aborted) message(errorMessage(reason));
    } finally {
      loading = false;
      if (!signal.aborted) update();
    }
  }
  button?.addEventListener("click", () => upload?.click(), { signal });
  upload?.addEventListener(
    "change",
    () => {
      const selected = Array.from(upload.files ?? []);
      upload.value = "";
      void add(selected);
    },
    { signal },
  );
  if (upload) {
    form.addEventListener(
      "paste",
      (event) => {
        if (!event.clipboardData?.files.length) return;
        event.preventDefault();
        void add(Array.from(event.clipboardData.files));
      },
      { signal },
    );
    form.addEventListener(
      "dragover",
      (event) => {
        if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
      },
      { signal },
    );
    form.addEventListener(
      "drop",
      (event) => {
        if (!event.dataTransfer?.files.length) return;
        event.preventDefault();
        void add(Array.from(event.dataTransfer.files));
      },
      { signal },
    );
  }
  show();
  return {
    show,
    get loading() {
      return loading;
    },
    lock(busy: boolean) {
      if (button) button.disabled = busy || loading || files().length >= MAX_ATTACHMENTS;
      container.inert = busy || loading;
    },
  };
}
