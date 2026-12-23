import type { PersonalState } from "@matestable/matie-contracts/personal";
import type { BrowserEnvironment } from "@matestable/matie-client-sdk/browser/environment";

export type PersonalWorkspaceState = Pick<PersonalState, "draftScope" | "writable" | "settings" | "modelKeyAvailable">
 & {modelKeyMatches?:boolean; backgroundChat?:true} & ({ hasMemory: boolean } | Pick<PersonalState, "memories">);

export interface PersonalEnvironment extends BrowserEnvironment {
 homeHref: string;
 signInHref: string;
 signInLabel: string;
 signOutHref: string;
}
export function personalHref(environment: PersonalEnvironment, view: string, query: Record<string, string> = {}) {
 const url = new URL(environment.homeHref, "https://matie.invalid");
 if (view === "playground") url.searchParams.delete("view"); else url.searchParams.set("view", view);
 for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
 return url.pathname + url.search;
}
