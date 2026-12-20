export function showPostcardSide(card: Element, showPicture: boolean) {
 card.querySelector<HTMLElement>("[data-postcard-picture]")!.hidden = !showPicture;
 card.querySelector<HTMLElement>("[data-message]")!.hidden = showPicture;
 card.querySelector<HTMLElement>("[data-flip-postcard] span")!.textContent = showPicture ? "Turn over" : "See front";
}

// Keep a page turn local: the story is already saved and present in the reader.
export function installTravelReader(root: HTMLElement, signal: AbortSignal, pageChanged: (page: number) => void) {
 function turn(target: Element, step: number) {
  const journal = target.closest<HTMLElement>(".travel-journal");
  if (!journal) return;
  const page = Number(journal.dataset.page) + step;
  const pages = journal.querySelectorAll<HTMLElement>("[data-story-page]");
  if (!pages[page]) return;
  pages.forEach((section, index) => { section.hidden = page !== index; });
  journal.dataset.page = String(page);
  journal.querySelector("[data-page-number]")!.textContent = `${page + 1} / ${pages.length}`;
  const previous = journal.querySelector<HTMLButtonElement>("[data-previous]")!;
  const next = journal.querySelector<HTMLButtonElement>("[data-next]")!;
  previous.disabled = page === 0;
  next.disabled = page === pages.length - 1;
  if ((target as HTMLButtonElement).disabled) (step > 0 ? previous : next).focus({ preventScroll: true });
  const body = journal.closest(".travel-panel__body");
  if (body) body.scrollTop = 0;
  pageChanged(page);
 }
 root.addEventListener("click", event => {
  const target = event.target instanceof Element ? event.target.closest("button") : null;
  if (!target || target.disabled) return;
  if (target.matches("[data-next],[data-previous]")) turn(target, target.matches("[data-next]") ? 1 : -1);
  if (target.hasAttribute("data-flip-postcard")) {
   const card = target.closest("[data-reader]")!;
   showPostcardSide(card, Boolean(card.querySelector<HTMLElement>("[data-postcard-picture]")!.hidden));
  }
 }, { signal });
 function advance(next: boolean) {
  const control = root.querySelector<HTMLElement>(next ? "[data-reader] [data-next]" : "[data-reader] [data-previous]");
  if (!control || control.matches(":disabled")) return false;
  control.click(); return true;
 }
 root.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
   !(event.target instanceof Element) || event.target.closest("textarea,input,select,.travel-zoom")) return;
  if (["ArrowRight", "ArrowLeft"].includes(event.key) && advance(event.key === "ArrowRight")) event.preventDefault();
 }, { signal });
 let begin: Touch | undefined;
 root.addEventListener("touchstart", event => {
  begin = event.touches.length === 1 && event.target instanceof Element &&
   event.target.closest(".travel-journal,.travel-keepsake") && !event.target.closest(".travel-zoom") ? event.touches[0] : undefined;
 }, { signal, passive: true });
 root.addEventListener("touchend", event => {
  const from = begin, to = event.changedTouches[0]; begin = undefined;
  if (!from || !to || event.touches.length) return;
  const dx = to.clientX - from.clientX;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(to.clientY - from.clientY) * 2) advance(dx < 0);
 }, { signal, passive: true });
}
