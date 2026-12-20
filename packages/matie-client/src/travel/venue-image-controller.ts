class MatieVenuePhoto extends HTMLElement {
  private lifecycle?: AbortController;
  connectedCallback() {
   this.lifecycle?.abort(); this.lifecycle = new AbortController();
   const image = this.querySelector<HTMLImageElement>(".travel-venue-image")!, note = this.querySelector<HTMLElement>(".travel-note")!;
   const failed = () => { image.hidden = true; note.hidden = false; };
   image.addEventListener("error", failed, { signal: this.lifecycle.signal });
   if (image.complete && !image.naturalWidth) failed();
  }
  disconnectedCallback() { this.lifecycle?.abort(); }
 }
 if (!customElements.get("matie-venue-photo")) customElements.define("matie-venue-photo", MatieVenuePhoto);
