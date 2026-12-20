import { ApiError } from "@matestable/matie-contracts/errors";
import { boundedJson, isJsonRequest } from "./body.ts";
type Schema = { safeParse(input: unknown): { success: boolean; data?: unknown } };
type McpService = {
	name: string; instructions: string; tools: unknown[]; inputs: Record<string, Schema>; outputs?: Record<string, Schema>;
	call: (name: string, input: unknown) => Promise<unknown>;
	public?: boolean; maxInputBytes?: number; authorize?: () => Promise<void>;
	tooLargeCode?: string;
	unavailable: { error: string; message: string };
};

export const matieMcpVersions = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];
const versions = matieMcpVersions;
/** Stateless Sites MCP and older Streamable HTTP clients share the same domain calls. */
export async function matieMcp(request: Request, service: McpService): Promise<Response> {
	const headers: Record<string, string> = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
	if (service.public) Object.assign(headers, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version" });
	const info = { name: service.name, version: "1.0.0" };
	const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
	const origin = request.headers.get("origin");
	if (origin) {
		try {
			const parsed = new URL(origin);
			if (parsed.origin !== origin || (parsed.origin !== new URL(request.url).origin && (!service.public || parsed.protocol !== "https:"))) throw new Error();
		} catch { return json({ error: "ORIGIN_NOT_ALLOWED" }, 403); }
	}
	if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
	if (request.method !== "POST") return new Response(null, { status: 405, headers: { ...headers, Allow: "POST, OPTIONS" } });
	try { await service.authorize?.(); }
	catch (failure) { return json({ error: failure instanceof ApiError ? failure.code : "MCP_ACCESS_DENIED",
		message: failure instanceof ApiError ? failure.message : "Sign in as this Matie's owner." }, failure instanceof ApiError ? failure.status : 403); }
	const protocol = request.headers.get("mcp-protocol-version");
	if (protocol && !versions.includes(protocol)) return json({ error: "UNSUPPORTED_PROTOCOL_VERSION" }, 400);
	if (!isJsonRequest(request)) return json({ error: "JSON_REQUIRED" }, 415);
	let id: string | number | null = null;
	const error = (code: number, message: string, status = 200) => json({ jsonrpc: "2.0", id, error: { code, message } }, status);
	let body: Record<string, unknown>;
	try { body = await boundedJson(request, service.maxInputBytes ?? 16_384); }
	catch (failure) { return error(failure instanceof ApiError && failure.code === "INVALID_JSON" ? -32700 : -32600,
		"Send one JSON-RPC request within the input limit.", failure instanceof ApiError ? failure.status : 400); }
	if (body.jsonrpc !== "2.0" || typeof body.method !== "string" || (body.id !== undefined && typeof body.id !== "string" && typeof body.id !== "number"))
		return error(-32600, "Invalid JSON-RPC request.", 400);
	if (body.id === undefined) {
		if (body.method === "notifications/initialized" || body.method === "notifications/cancelled") return new Response(null, { status: 202, headers });
		return error(-32600, "This method requires a request ID.", 400);
	}
	id = body.id as string | number;
	const result = (value: unknown) => json({ jsonrpc: "2.0", id, result: value });
	const params = body.params ?? {};
	if (typeof params !== "object" || !params || Array.isArray(params)) return error(-32602, "Parameters must be an object.");
	const fields = params as Record<string, unknown>;
	if (body.method === "server/discover") return result({ supportedVersions: versions, capabilities: { tools: {} }, serverInfo: info });
	if (body.method === "initialize") return result({ protocolVersion: versions.includes(String(fields.protocolVersion)) ? fields.protocolVersion : "2025-11-25",
		capabilities: { tools: {} }, serverInfo: info,
		instructions: service.instructions });
	if (body.method === "ping") return result({});
	if (body.method === "tools/list") return result({ tools: service.tools });
	if (body.method !== "tools/call") return error(-32601, "Method not found.");
	if (typeof fields.name !== "string" || !Object.hasOwn(service.inputs, fields.name)) return error(-32602, "Unknown tool.");
	const tool = fields.name;
	const parsed = service.inputs[tool].safeParse(fields.arguments ?? {});
	if (!parsed.success) return error(-32602, "Arguments do not match the tool's input schema.");
	try {
		let data = await service.call(tool, parsed.data);
		if (new TextEncoder().encode(JSON.stringify(data)).byteLength > 200_000) throw new ApiError(413, service.tooLargeCode ?? "MCP_RESULT_TOO_LARGE", "Narrow this request or open the source in Matie.");
		if (service.outputs) {
			const checked = service.outputs[tool]?.safeParse(data);
			if (!checked?.success) throw new ApiError(500, "MCP_RESULT_INVALID", "This result did not match the published contract. Check saved state before retrying a change.");
			data = checked.data;
		}
		const text = JSON.stringify(data);
		if (new TextEncoder().encode(text).byteLength > 200_000) throw new ApiError(413, service.tooLargeCode ?? "MCP_RESULT_TOO_LARGE", "Narrow this request or open the source in Matie.");
		return result({ content: [{ type: "text", text }], structuredContent: data, isError: false });
	} catch (failure) {
		const known = failure instanceof ApiError;
		return result({ content: [{ type: "text", text: JSON.stringify({ error: known ? failure.code : service.unavailable.error,
			message: known ? failure.message : service.unavailable.message }) }], isError: true });
	}
}
