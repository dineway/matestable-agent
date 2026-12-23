import type { ChatAttachment } from "@matestable/matie-contracts/chat";
import OpenAI from "openai";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalModel } from "./settings.ts";

export type ModelMessage = { role: "user" | "assistant"; content: string; attachments?: Array<ChatAttachment & {data:string}> };

export function completionMessage(message: ModelMessage): OpenAI.Chat.Completions.ChatCompletionMessageParam {
 if (message.role === "assistant" || !message.attachments?.length) return {role:message.role,content:message.content};
 return {role:"user",content:[
  {type:"text",text:message.content},
  ...message.attachments.map((file): OpenAI.Chat.Completions.ChatCompletionContentPart => {
   const url = "data:"+file.mime+";base64,"+file.data;
   return file.mime === "application/pdf"
    ? {type:"file",file:{filename:file.name,file_data:url}}
    : {type:"image_url",image_url:{url}};
  }),
 ]};
}
export const planReplyFormats = ["conversation", "advice"] as const;
export type PlanReplyFormat = typeof planReplyFormats[number];
export type PersonalModelRequest = { instructions: string; messages: ModelMessage[]; outputSchema?: { name: string; schema: Record<string, unknown> }; planReplyFormat?: PlanReplyFormat };
export type PersonalTextModel = (request: PersonalModelRequest, signal: AbortSignal) => AsyncIterable<string>;
export type ModelConnection = { apiKey?: string; keyBaseUrl?: string; fetch?: typeof fetch };
const normalizedBase = (value: string) => value.replace(/\/+$/, "");

export function providerAddress(baseUrl: string, connection: ModelConnection) {
 if (!connection.apiKey) throw new ApiError(503, "MATIE_MODEL_KEY_REQUIRED", "Connect your model key in Connections & models. Your message is kept here.");
 if (!connection.keyBaseUrl || normalizedBase(connection.keyBaseUrl) !== normalizedBase(baseUrl)) throw new ApiError(409, "MATIE_MODEL_KEY_ADDRESS_CHANGED", "Connect a key for this API address. Matie will not send a previous provider's key to a different address.");
 return normalizedBase(baseUrl);
}

export function personalTextModel(config: PersonalModel, connection: ModelConnection): PersonalTextModel {
	if (config.mode === "codex") throw new ApiError(503, "MATIE_CODEX_AUTH_REQUIRED", "Connect Codex model access to this personal Matie before chatting. Site sign-in alone does not grant model access.");
	const client = new OpenAI({ apiKey: connection.apiKey, baseURL: providerAddress(config.baseUrl, connection), maxRetries: 0, timeout: 110_000,
		fetch: connection.fetch, fetchOptions: { redirect: "manual" } });
	const reasoning = !config.reasoningEffort ? {} : new URL(config.baseUrl).hostname === "openrouter.ai"
		? { reasoning: { effort: config.reasoningEffort } }
		: { reasoning_effort: config.reasoningEffort };
	return async function* (request, signal) {
		try {
			const stream = await client.chat.completions.create({ model: config.model, max_tokens: config.maxOutputTokens, stream: true,
				...reasoning,
				...(request.outputSchema ? { response_format: { type: "json_schema" as const, json_schema: { ...request.outputSchema, strict: true } },
					...(new URL(config.baseUrl).hostname === "openrouter.ai" ? { provider: { require_parameters: true } } : {}) } : {}),
				messages: [{ role: "system", content: request.instructions }, ...request.messages.map(completionMessage)] }, { signal });
			let completed = false, length = 0;
			for await (const chunk of stream) {
				const choice = chunk.choices[0];
				if (!choice) continue;
				if (choice.delta.content) {
					length += choice.delta.content.length;
					if (length > 60_000) { stream.controller.abort(); throw new ApiError(502, "MATIE_REPLY_TOO_LARGE", "The reply grew too large. Your saved text is kept; try a narrower question."); }
					yield choice.delta.content;
				}
				if (choice.finish_reason === "stop") completed = true;
				else if (choice.finish_reason) throw new ApiError(502, "MATIE_REPLY_INCOMPLETE", choice.finish_reason === "length" ? "The reply reached your output limit. Ask for a shorter answer or raise the limit." : "The model could not complete this reply. Your saved text is kept.");
			}
			if (!completed || !length) throw new ApiError(502, "MATIE_REPLY_INCOMPLETE", "The model stream ended before a complete reply. Your saved text is kept.");
		} catch (failure) { throw personalModelFailure(failure, signal); }
	};
}

export function personalModelFailure(failure: unknown, signal?: AbortSignal): ApiError {
	if (failure instanceof ApiError) return failure;
	if (signal?.aborted || (failure instanceof Error && ["AbortError", "APIUserAbortError"].includes(failure.name)))
		return new ApiError(409, "MATIE_CHAT_INTERRUPTED", "The reply was interrupted. Your message and saved text are kept; retry when ready.");
	if (failure instanceof OpenAI.APIError) {
		if ([401, 403].includes(failure.status ?? 0)) return new ApiError(503, "MATIE_MODEL_AUTH_FAILED", "Your model connection was rejected. Check its key and model permissions in Connections & models.");
		if ([402, 429].includes(failure.status ?? 0)) return new ApiError(429, "MATIE_MODEL_LIMIT", "Your selected model reached a usage, credit or rate limit. Check your provider, then retry. No other model was used.");
		if ([400, 404, 422].includes(failure.status ?? 0)) return new ApiError(502, "MATIE_MODEL_REQUEST_REJECTED", "This endpoint could not run the selected model. Check the API address and model name before retrying.");
	}
	return new ApiError(503, "MATIE_MODEL_UNAVAILABLE", "The model connection could not finish. Your message and saved text are kept; retry when ready.");
}
