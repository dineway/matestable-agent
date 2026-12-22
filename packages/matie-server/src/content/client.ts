import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { contentInputs, contentOutputs as outputs, type ContentTool } from "@matestable/matie-contracts/content";

export const MATESTABLE_CONTENT_URL = "https://matestable.com/api/public/matie/mcp";
export { publicVenueSchema, type PublicVenue } from "@matestable/matie-contracts/content";

/** Calls the anonymous catalogue without an owner header, provider key or private Taste payload. */
export class MatestableContentClient {
	constructor(private send: typeof fetch = fetch, private endpoint = MATESTABLE_CONTENT_URL, private options: { firstMenuPage?: boolean } = {}) {
		const url = new URL(endpoint);
		if (url.username || url.password || url.search || url.hash || (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))))
			throw new Error("Use an HTTPS public content endpoint, or an explicit local development endpoint.");
	}
	async call<T extends ContentTool>(name: T, input: z.input<typeof contentInputs[T]>, signal?: AbortSignal): Promise<z.output<typeof outputs[T]>> {
		const parsed = contentInputs[name].safeParse(input);
		if (!parsed.success) throw new ApiError(400, "CONTENT_QUERY_INVALID", "Use a supported public restaurant query.");
		const id = crypto.randomUUID();
		const send = this.send;
		const menu = name === "matie_takeaway_menu" && this.options.firstMenuPage && this.endpoint === MATESTABLE_CONTENT_URL &&
			"city" in parsed.data && "offset" in parsed.data && !parsed.data.offset && "query" in parsed.data && !parsed.data.query ? parsed.data.city : undefined;
		const abort = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(20_000)]);
		let compact = false;
		let response: Response;
		try {
			const first = menu ? await send(new URL("menu/" + menu + "/", this.endpoint), {
				method: "GET", redirect: "manual", credentials: "omit", signal: abort, headers: { Accept: "application/json" },
			}) : undefined;
			if (first && first.status !== 404 && first.status !== 405) {
				response = first;
				compact = true;
			} else {
				await first?.body?.cancel();
				response = await send(this.endpoint, { method: "POST", redirect: "manual", credentials: "omit", signal: abort,
					headers: { "Content-Type": "application/json", Accept: "application/json", "MCP-Protocol-Version": "2026-07-28" }, body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: parsed.data } }) });
			}
		}
		catch { throw new ApiError(503, "CONTENT_UNAVAILABLE", "Matestable's restaurant information is unavailable. Your saved work is kept; try again later."); }
		if (!response.ok || !response.body) { await response.body?.cancel(); throw new ApiError(503, "CONTENT_UNAVAILABLE", "Restaurant information could not be reached. This is not an empty search."); }
		const reader = response.body.getReader(), decoder = new TextDecoder(); let raw = "", bytes = 0;
		try {
			while (true) { const { done, value } = await reader.read(); if (done) break; bytes += value.byteLength;
				if (bytes > 450_000) throw new ApiError(413, "CONTENT_TOO_LARGE", "This restaurant source is too large to retrieve. Narrow the search or open its public page.");
				raw += decoder.decode(value, { stream: true }); }
			raw += decoder.decode();
		} catch (failure) {
			throw failure instanceof ApiError ? failure : new ApiError(503, "CONTENT_UNAVAILABLE", "The restaurant connection was interrupted. Your work is kept.");
		} finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
		let body;
		try { body = JSON.parse(raw); } catch { throw new ApiError(502, "CONTENT_RESPONSE_INVALID", "Restaurant information arrived incomplete. Try again later."); }
		if (compact ? body?.city !== menu : body?.id !== id || body?.jsonrpc !== "2.0" || !body.result || body.error) throw new ApiError(502, "CONTENT_RESPONSE_INVALID", "The restaurant service could not answer this query.");
		if (!compact && body.result.isError) {
			let code = ""; try { code = JSON.parse(body.result.content?.[0]?.text).error; } catch { /* Do not expose arbitrary upstream content. */ }
			if (code === "CONTENT_NOT_FOUND") throw new ApiError(404, "CONTENT_NOT_FOUND", "This restaurant or publication is no longer public.");
			if (code === "CITY_NOT_FOUND") throw new ApiError(400, "CITY_NOT_FOUND", "Choose a city supported by Matestable.");
			throw new ApiError(503, "CONTENT_UNAVAILABLE", "Restaurant information is temporarily unavailable. Your work is kept.");
		}
		const result = outputs[name].safeParse(compact ? body : body.result.structuredContent);
		if (!result.success) throw new ApiError(502, "CONTENT_RESPONSE_INVALID", "The restaurant service returned incomplete source information.");
		return result.data as z.output<typeof outputs[T]>;
	}
}
