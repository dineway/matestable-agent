// An X redirect can return in a fresh tab. Keep display data with the run and private controls in the initiating tab.
import { onboardProgressSchema, onboardRelayKeySchema, readOnboardProgress, readOnboardUpdate } from "@matestable/matie-contracts/onboarding";

export const progressStoragePrefix = "matie:onboard:";

export function rememberSignInCheckpoint(run: string, hash: string) {
 const update = readOnboardUpdate(hash);
 if (!update || update.runId !== run || update.base !== 0) return;
 const progress = readOnboardProgress(hash);
 if (!progress || progress.destination) return;
 const key = progressStoragePrefix + run;
 const fragment = new URLSearchParams(hash.slice(1));
 try {
  const raw = localStorage.getItem(key);
  const saved = raw && onboardProgressSchema.safeParse(JSON.parse(raw));
  if (!saved || !saved.success || saved.data.sequence < progress.sequence)
   localStorage.setItem(key, JSON.stringify(progress));
 } catch {
  // The same-tab return also works when persistent browser storage is unavailable.
 }
 try {
  sessionStorage.setItem("matie:x-checkpoint:" + run, JSON.stringify(progress));
  const watch = onboardRelayKeySchema.safeParse(fragment.get("watch"));
  const look = onboardRelayKeySchema.safeParse(fragment.get("look"));
  if (watch.success) sessionStorage.setItem("matie:relay:" + run, new URLSearchParams({watch: watch.data}).toString());
  if (look.success) sessionStorage.setItem("matie:look-key:" + run, look.data);
 } catch { /* A previously saved local checkpoint still works. */ }
}

export function takeSignInCheckpoint(run: string) {
 try {
  const key = "matie:x-checkpoint:" + run;
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  const saved = onboardProgressSchema.safeParse(JSON.parse(raw));
  sessionStorage.removeItem(key);
  return saved.success && saved.data.runId === run ? saved.data : null;
 } catch { return null; }
}
