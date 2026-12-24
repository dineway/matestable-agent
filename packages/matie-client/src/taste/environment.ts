import type { MatieTasteField } from "./field-controller.js";
import type { BrowserEnvironment } from "@matestable/matie-client-sdk/browser/environment";

export interface TasteEnvironment extends BrowserEnvironment {
 mode: "hosted" | "personal";
 overviewHref: string;
 showEvidence?: boolean;
 legacyDraftPrefix?: string;
 assistantHref?: string;
}

/** Wait for autosave before reading a different view of the same notes. */
export async function flushTasteFields(root: ParentNode) {
 const fields = root.querySelectorAll<MatieTasteField>("matie-taste-field");
 const saved = await Promise.all(Array.from(fields, field => field.flush?.()));
 const blocked = fields[saved.indexOf(false)];
 if (!blocked) return true;
 // The field renders its own retry or conflict choices. Keep that single recovery path.
 blocked.scrollIntoView({ block: "center" });
 return false;
}

export function cabinetHref(environment: TasteEnvironment, cabinet: string) {
 const url = new URL(environment.overviewHref, "https://matie.invalid");
 url.searchParams.set("cabinet", cabinet);
 return url.pathname + url.search;
}
