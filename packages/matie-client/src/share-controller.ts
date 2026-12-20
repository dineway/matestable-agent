import { matieAvatar, type MatieAvatar } from "@matestable/matie-contracts/avatar";
import { cmsImageSource } from "@matestable/matie-contracts/media";
import { browserClient, readData } from "@matestable/matie-client-sdk/browser/environment";

type ShareData = { kind: "mate" | "matie"; name: string; owner?: string; image?: MatieAvatar | null; href: string; title: string; downloadOperation?: string };
class MatieIdentityShare extends HTMLElement {
 private lifecycle?: AbortController;
 private overflow?: string;
 private downloading = false;
 private data!: ShareData;
 private dialog!: HTMLDialogElement;
 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.data = readData<ShareData>(this); this.dialog = this.querySelector("dialog")!;
  this.querySelector("[data-open-share]")!.addEventListener("click", () => {
   if (this.dialog.open) return;
   this.overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
   this.querySelector<HTMLElement>("[data-native-share]")!.hidden = typeof navigator.share !== "function";
   this.notice(""); this.dialog.showModal();
  }, { signal });
  this.dialog.addEventListener("close", () => this.restoreScroll(), { signal });
  this.dialog.addEventListener("click", event => { if (event.target === this.dialog) this.dialog.close(); }, { signal });
  this.querySelector("[data-close-share]")!.addEventListener("click", () => this.dialog.close(), { signal });
  this.querySelector("input")!.addEventListener("focus", event => (event.currentTarget as HTMLInputElement).select(), { signal });
  this.querySelector("[data-copy-share]")!.addEventListener("click", async () => {
   try { await navigator.clipboard.writeText(this.url()); this.notice("Link copied."); }
   catch { this.notice("Select the link below and copy it."); this.querySelector("input")!.select(); }
  }, { signal });
  this.querySelector("[data-native-share]")!.addEventListener("click", async () => {
   try { await navigator.share({ title: this.data.title, url: this.url() }); }
   catch (reason) { if (!(reason instanceof Error) || reason.name !== "AbortError") this.notice("Sharing could not open. Copy the link or choose a service below."); }
  }, { signal });
  this.querySelector("[data-download-share]")!.addEventListener("click", () => { void this.download(); }, { signal });
 }
 disconnectedCallback() { this.lifecycle?.abort(); this.restoreScroll(); }
 private restoreScroll() { if (this.overflow !== undefined) { document.body.style.overflow = this.overflow; this.overflow = undefined; } }
 private url() { return new URL(this.data.href, location.origin).href; }
 private notice(text: string) { this.querySelector("[data-share-notice]")!.textContent = text; }
 private async download() {
  if (this.downloading) return;
  this.downloading = true; const button = this.querySelector<HTMLButtonElement>("[data-download-share]")!; button.disabled = true; button.querySelector("span")!.textContent = "Preparing…";
  const { kind, name, owner, image, downloadOperation } = this.data;
  try {
   const card = this.querySelector<HTMLElement>("[data-share-card]")!, canvas = document.createElement("canvas"); canvas.width = 900; canvas.height = 1200;
   const context = canvas.getContext("2d"); if (!context) throw new Error("Canvas unavailable");
   context.fillStyle = getComputedStyle(card).backgroundColor; context.fillRect(0, 0, 900, 1200);
   const avatar = kind === "matie" ? matieAvatar(image) : image;
   const source = downloadOperation ? (await browserClient(this).request<{ src: string }>(downloadOperation)).src : avatar ? cmsImageSource(avatar) : "";
   if (source) {
    const picture = new Image(); picture.crossOrigin = "anonymous"; picture.src = source; await picture.decode();
    const columns = !downloadOperation && kind === "matie" && avatar?.spriteVersionNumber ? 8 : 1;
    const rows = columns === 8 ? avatar?.spriteVersionNumber === 2 ? 11 : 9 : 1;
    const width = picture.naturalWidth / columns, height = picture.naturalHeight / rows, scale = Math.min(720 / width, 760 / height);
    context.drawImage(picture, 0, 0, width, height, (900 - width * scale) / 2, 120 + (760 - height * scale) / 2, width * scale, height * scale);
   } else { context.fillStyle = "#7564c8"; context.textAlign = "center"; context.font = "220px sans-serif"; context.fillText(name.slice(0, 1), 450, 590); }
   context.fillStyle = "#242426"; context.textAlign = "center"; const font = getComputedStyle(card).fontFamily; let size = 100;
   do { context.font = `600 ${size}px ${font}`; if (context.measureText(name).width <= 780) break; size -= 2; } while (size > 24);
   context.fillText(name, 450, 990); context.font = `28px ${font}`; context.fillText(kind === "matie" ? `${owner}'s Taste Agent` : "Good places. Better company.", 450, 1050, 780);
   context.font = `24px ${font}`; context.fillText("Mate's Table", 450, 1140);
   const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png")); if (!blob) throw new Error("Image unavailable");
   const url = URL.createObjectURL(blob), link = document.createElement("a"); link.href = url; link.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || kind}-matestable.png`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); this.notice("Your image is ready to download.");
  } catch { this.notice("The image could not be downloaded. Try again, or copy the page link."); }
  finally { this.downloading = false; button.disabled = false; button.querySelector("span")!.textContent = "Download"; }
 }
}
if (!customElements.get("matie-identity-share")) customElements.define("matie-identity-share", MatieIdentityShare);
