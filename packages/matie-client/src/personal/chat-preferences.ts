import { browserClient, browserEnvironment, errorMessage } from "../browser/environment.js";
import type { PersonalChat } from "@matestable/matie-contracts/chat";

export function updateChatActions(root: HTMLElement, chat: PersonalChat) {
  root.dataset.preferenceRevision = String(chat.preferenceRevision ?? "");
  const menu = root.querySelector<HTMLDetailsElement>("[data-chat-options]")!;
  menu.hidden = chat.preferenceRevision === undefined || !browserEnvironment(root).writable;
  const pin = menu.querySelector<HTMLButtonElement>("[data-chat-action=pin],[data-chat-action=unpin]")!;
  pin.dataset.chatAction = chat.pinned_at ? "unpin" : "pin";
  pin.querySelector("span")!.textContent = chat.pinned_at ? "Unpin" : "Pin";
}

export function installChatActions(
  root: HTMLElement,
  signal: AbortSignal,
  reopen: () => Promise<void>,
  list: () => Promise<void>,
) {
  const header = root.querySelector<HTMLElement>(".personal-chat-heading")!;
  const menus = header.querySelectorAll("details");
  for (const menu of menus)
    menu.addEventListener(
      "toggle",
      () => {
        if (menu.open) for (const other of menus) if (other !== menu) other.open = false;
      },
      { signal },
    );
  document.addEventListener(
    "pointerdown",
    (event) => {
      for (const menu of menus) if (!menu.contains(event.target as Node)) menu.open = false;
    },
    { signal },
  );
  const actions = root.querySelector<HTMLDetailsElement>("[data-chat-options]")!;
  const name = root.querySelector<HTMLElement>("[data-personal-chat-title]")!;
  const form = root.querySelector<HTMLFormElement>("[data-title-form]")!;
  const field = form.querySelector("input")!;
  const dismiss = () => {
    form.hidden = true;
    actions.querySelector("summary")?.focus();
  };
  root.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape") return;
      const open = header.querySelector<HTMLDetailsElement>("details[open]");
      if (!open && form.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      if (open) {
        open.open = false;
        open.querySelector("summary")?.focus();
      } else dismiss();
    },
    { signal },
  );
  let writing = false;
  async function apply(action: string) {
    if (writing || !root.dataset.chatId || !browserEnvironment(root).writable) return;
    const title = field.value.trim();
    if (action === "rename" && !title) {
      field.focus();
      return;
    }
    writing = true;
    const error = root.querySelector<HTMLElement>("[data-chat-error]")!;
    error.hidden = true;
    actions.open = false;
    const status = root.querySelector<HTMLElement>("[data-personal-opening]")!;
    status.hidden = false;
    status.textContent = "Saving…";
    try {
      const chat = await browserClient(root).request<PersonalChat>(
        "chat/preferences",
        {
          chatId: root.dataset.chatId,
          revision: Number(root.dataset.preferenceRevision),
          action,
          ...(action === "rename" ? { title } : {}),
        },
        signal,
      );
      if (signal.aborted) return;
      name.textContent = chat.title;
      updateChatActions(root, chat);
      if (action === "rename") dismiss();
      if (action === "archive" || action === "restore") await reopen();
      else await list();
    } catch (reason) {
      if (!signal.aborted) {
        error.hidden = false;
        error.querySelector("[data-chat-error-text]")!.textContent = errorMessage(reason);
      }
    } finally {
      writing = false;
      status.hidden = true;
      status.textContent = "Opening conversation…";
    }
  }
  form.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      void apply("rename");
    },
    { signal },
  );
  root.addEventListener(
    "click",
    (event) => {
      const button = event.target instanceof Element && event.target.closest<HTMLButtonElement>("button");
      if (!button) return;
      if (button.dataset.chatAction) void apply(button.dataset.chatAction);
      if (button.hasAttribute("data-title-edit")) {
        actions.open = false;
        form.hidden = false;
        field.value = name.textContent ?? "";
        field.select();
      }
      if (button.hasAttribute("data-cancel-rename")) dismiss();
    },
    { signal },
  );
}
