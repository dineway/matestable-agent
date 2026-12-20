export interface Draft<T> {
 value: T;
 restored: boolean;
 save(value: T): boolean;
 clear(): void;
}

export function sameDraftShape(value: unknown, sample: unknown): boolean {
 if (sample === null) return value === null;
 if (typeof sample !== "object") return typeof value === typeof sample;
 if (Array.isArray(sample)) return Array.isArray(value) && value.every(item => !sample.length || sameDraftShape(item, sample[0]));
 if (!value || typeof value !== "object" || Array.isArray(value)) return false;
 return Object.entries(sample).every(([key, field]) => sameDraftShape((value as Record<string, unknown>)[key], field));
}

/** Drafts stay in the current tab and are isolated by owner/custody identity. */
export function recoverDraft<T>(scope: string, field: string, baseline: T, validate: (value: unknown) => value is T, legacyField?: string): Draft<T> {
 const key = scope ? `matie-unsaved:v1:${encodeURIComponent(scope)}:${field}` : "";
 const legacyKey = scope && legacyField ? `matie-unsaved:v1:${encodeURIComponent(scope)}:${legacyField}` : "";
 let value = baseline, restored = false;
 try {
  const current = key && sessionStorage.getItem(key);
  const raw = current || legacyKey && sessionStorage.getItem(legacyKey);
  if (raw && raw.length < 30_000) {
   const parsed: unknown = JSON.parse(raw);
   if (validate(parsed)) {
    value = parsed; restored = JSON.stringify(value) !== JSON.stringify(baseline);
    if (!current && key && legacyKey) { sessionStorage.setItem(key, raw); sessionStorage.removeItem(legacyKey); }
   }
  }
 } catch { /* Editing remains available when tab storage is blocked. */ }
 const draft: Draft<T> = {
  value, restored,
  save(next) {
   draft.value = next;
   if (!key) return false;
   try { sessionStorage.setItem(key, JSON.stringify(next)); return true; } catch { return false; }
  },
  clear() {
   draft.restored = false;
   try { if (key) sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
  },
 };
 return draft;
}

export function clearRecoverableDraft(field: string, scope?: string) {
 try { if (scope) sessionStorage.removeItem(`matie-unsaved:v1:${encodeURIComponent(scope)}:${field}`); } catch { /* Storage is optional. */ }
}

/** Same-tab site links retain a draft at its original origin; closing the tab still warns. */
export function protectTabDraft<T>(draft: Draft<T>, hasWork: () => boolean, signal: AbortSignal, options: { navigationOrigins?: readonly string[] } = {}) {
 let followingSavedLink = false;
 let resetLink: ReturnType<typeof setTimeout> | undefined;
 document.addEventListener("click", event => {
  if (!hasWork() || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || link.hasAttribute("download") || link.target && link.target !== "_self") return;
  const origin = new URL(link.href, location.href).origin;
  if (origin !== location.origin && !options.navigationOrigins?.includes(origin)) return;
  followingSavedLink = draft.save(draft.value);
  clearTimeout(resetLink); resetLink = setTimeout(() => { followingSavedLink = false; }, 0);
 }, { signal });
 window.addEventListener("beforeunload", event => {
  if (!hasWork() || followingSavedLink && draft.save(draft.value)) return;
  event.preventDefault(); event.returnValue = "";
 }, { signal });
 signal.addEventListener("abort", () => clearTimeout(resetLink), { once: true });
}
