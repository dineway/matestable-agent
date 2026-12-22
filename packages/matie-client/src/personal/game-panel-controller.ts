 import { navigateMatie, showError } from "@matestable/matie-client-sdk/browser/environment";
 class MatiePersonalGamePanel extends HTMLElement {
  private lifecycle?: AbortController;
  connectedCallback() {
   this.lifecycle?.abort(); this.lifecycle = new AbortController();
   const dialog = this.querySelector("dialog")!;
   if (dialog.open) dialog.close();
   dialog.showModal();
   dialog.addEventListener("cancel", event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    void navigateMatie(this, this.dataset.returnHref!).catch(reason => {
     const error = document.createElement("p"); error.className = "personal-error"; error.setAttribute("role", "alert");
     dialog.querySelector(".personal-game-panel__body")!.prepend(error); showError(error, reason);
    });
   }, { signal: this.lifecycle.signal });
  }
  disconnectedCallback() { this.lifecycle?.abort(); }
 }
 if (!customElements.get("matie-personal-game-panel")) customElements.define("matie-personal-game-panel", MatiePersonalGamePanel);
