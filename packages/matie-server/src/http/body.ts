import { ApiError } from "@matestable/matie-contracts/errors";

export function isJsonRequest(request: Request) {
	return request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}

export async function boundedBody(request: Request | Response, maxBytes: number) {
	if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw new ApiError(413, "BODY_TOO_LARGE", "This file or submission is too large.");
	const reader = request.body?.getReader();
	if (!reader) return new Uint8Array();
	const chunks: Uint8Array[] = []; let length = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			length += value.byteLength;
			if (length > maxBytes) { await reader.cancel(); throw new ApiError(413, "BODY_TOO_LARGE", "This file or submission is too large."); }
			chunks.push(value);
		}
	} finally { reader.releaseLock(); }
	const body = new Uint8Array(length); let offset = 0;
	for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
	return body;
}

export async function boundedJson(request: Request | Response, maxBytes = 100_000) {
	const bytes = await boundedBody(request, maxBytes);
	let value;
	try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { throw new ApiError(400, "INVALID_JSON", "A UTF-8 JSON request body is required."); }
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError(400, "INVALID_BODY", "The request body must be an object.");
	return value as Record<string, unknown>;
}
