import { createHash } from "node:crypto";

export function tasteEvidenceVersion(item: { text: string; category: string; basis: string }) {
	return createHash("sha256").update(JSON.stringify({ text: item.text, category: item.category, basis: item.basis })).digest("hex");
}
