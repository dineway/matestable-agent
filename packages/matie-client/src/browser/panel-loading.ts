/** Keep a slow panel request cancellable without replacing the current screen. */
export function loadingPanel(parent: HTMLElement, label: string, controller: AbortController) {
 const dialog = document.createElement("dialog");
 dialog.dataset.panelLoading = "";
 dialog.setAttribute("aria-label", label);
 const message = document.createElement("span");
 message.setAttribute("role", "status");
 message.textContent = "Opening " + label + "…";
 const cancel = document.createElement("button");
 cancel.type = "button"; cancel.textContent = "Cancel";
 cancel.addEventListener("click", () => controller.abort());
 dialog.addEventListener("cancel", event => { event.preventDefault(); controller.abort(); });
 dialog.append(message, cancel);
 parent.append(dialog);
 dialog.showModal();
 const finish = () => {
  controller.signal.removeEventListener("abort", finish);
  if (dialog.open) dialog.close();
  dialog.remove();
 };
 controller.signal.addEventListener("abort", finish, { once: true });
 return finish;
}
