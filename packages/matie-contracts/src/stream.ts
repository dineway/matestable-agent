export function retryAfterDate(value: string | null, now = Date.now()): number {
	if (!value) return now + 30_000;
	const seconds = Number(value);
	const date = /^\d+(?:\.\d+)?$/.test(value.trim()) ? now + seconds * 1000 : Date.parse(value);
	return Number.isFinite(date) ? Math.max(now, date) : now + 30_000;
}

/** Shared framing for provider and browser streams, including CRLF and split UTF-8. */
export async function* sseData(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<string> {
	const reader = body.getReader(), decoder = new TextDecoder();
	let buffer = "", data: string[] = [];
	const abort = () => { void reader.cancel().catch(() => {}); };
	signal?.addEventListener("abort", abort, { once: true });
	try {
		while (!signal?.aborted) {
			const { value, done } = await reader.read();
			buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
			if (buffer.length > 200_000) throw new Error("Stream event too large");
			let end: number;
			while ((end = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, end).replace(/\r$/, ""); buffer = buffer.slice(end + 1);
				if (!line && data.length) { yield data.join("\n"); data = []; }
				else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
				if (data.join("\n").length > 200_000) throw new Error("Stream event too large");
			}
			if (done) break;
		}
		if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
	} finally { signal?.removeEventListener("abort", abort); await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
