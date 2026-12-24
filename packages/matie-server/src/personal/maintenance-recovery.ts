type Attempt = { state: string; lease_until: number; attempts: number; updated_at: string; error_code: string | null };

// A transport interruption gets one more attempt. Never loop on invalid results or account limits.
const temporary = new Set(["MATIE_MODEL_UNAVAILABLE", "MATIE_RUNNER_BUSY", "MATIE_CHAT_INTERRUPTED", "TASTE_CONSOLIDATION_INTERRUPTED"]);

export function retryDelay(code: string | null | undefined, updatedAt: string | null, now: number) {
 if (!code || !temporary.has(code) || !updatedAt) return;
 return Math.max(0, Date.parse(updatedAt) + 1500 - now);
}

export function pausedAttempt(row: Attempt, now: number) {
 if (row.state === "running") return row.lease_until <= now && row.attempts >= 2;
 return row.state === "failed" && (row.attempts >= 2 || retryDelay(row.error_code, row.updated_at, now) !== 0);
}

export function nextAttempt(row: Attempt, sameInput: boolean) {
 return sameInput && (row.state === "failed" || row.state === "running") ? row.attempts + 1 : 1;
}
