class MatieTravelActivity extends HTMLElement {
  private lifecycle?: AbortController;
  private paused = false;
  connectedCallback() {
   this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
   const update = () => { this.dataset.paused = String(this.paused || document.hidden); };
   this.querySelector("[data-pause-activity]")?.addEventListener("click", () => {
    this.paused = !this.paused; update(); const button = this.querySelector<HTMLButtonElement>("[data-pause-activity]")!;
    button.setAttribute("aria-label", this.paused ? "Resume recent activity" : "Pause recent activity"); button.title = button.getAttribute("aria-label")!;
    this.querySelector<HTMLElement>("[data-pause-icon]")!.hidden = this.paused; this.querySelector<HTMLElement>("[data-play-icon]")!.hidden = !this.paused;
   }, { signal });
   document.addEventListener("visibilitychange", update, { signal }); update();
  }
  disconnectedCallback() { this.lifecycle?.abort(); }
 }
 if (!customElements.get("matie-travel-activity")) customElements.define("matie-travel-activity", MatieTravelActivity);
