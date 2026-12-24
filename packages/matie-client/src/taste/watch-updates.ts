import type { MaintenanceStatus } from "@matestable/matie-contracts/maintenance";
import { browserClient, refreshRegion } from "@matestable/matie-client-sdk/browser/environment";

// Only watch an already scheduled update. Neither a slow job nor a failed read should interrupt editing.
export function watchTasteUpdates(element: HTMLElement, signal: AbortSignal, idle: () => boolean) {
 if (!element.dataset.pending) return;
 const delays = [2500, 5000, 10000, 15000];
 let index = 0;
 let edited = false;
 element.addEventListener("input", () => { edited = true; }, { once: true, signal });
 let timer: ReturnType<typeof setTimeout>;
 const ready = () => !edited && !signal.aborted && !document.hidden && !element.contains(document.activeElement) && idle();
 const schedule = () => {
  if (!edited && !signal.aborted && index < delays.length) timer = setTimeout(check, delays[index++]);
 };
 async function check() {
  if (ready()) {
   try {
    const status = await browserClient(element).request<MaintenanceStatus>("maintenance/status", undefined, signal);
    if (ready() && !(status.tasks ?? [status]).some(task => task.state === "pending" || task.state === "running")) {
     await refreshRegion(element, fresh => ready() && !fresh.dataset.pending, signal);
     return;
    }
   } catch { /* The last saved version stays visible. */ }
  }
  schedule();
 }
 signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
 schedule();
}
