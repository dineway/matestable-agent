import type { BrowserEnvironment } from "@matestable/matie-client-sdk/browser/environment";

export interface TasteEnvironment extends BrowserEnvironment {
 mode: "hosted" | "personal";
 overviewHref: string;
 showEvidence?: boolean;
 legacyDraftPrefix?: string;
 assistantHref?: string;
}

export function cabinetHref(environment: TasteEnvironment, cabinet: string) {
 const url = new URL(environment.overviewHref, "https://matie.invalid");
 url.searchParams.set("cabinet", cabinet);
 return url.pathname + url.search;
}
