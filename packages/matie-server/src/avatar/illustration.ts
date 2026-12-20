import OpenAI from "openai";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { GameImageModel } from "@matestable/matie-contracts/travel/media";
import { normalizeGameImage, publicGameImageUrl, type GameImage } from "../personal/game-images.ts";
import type { ModelConnection } from "../personal/model.ts";
import { boundedBody } from "../http/body.ts";

export const characterIllustrationPrompt = (theme: string) => `Create a single original cartoon Taste Agent character. Theme: ${theme}. Warm editorial ink illustration, restrained lavender and teal accents, cream background, full figure centered with breathing space. A charming illustrated companion, clearly not a real person. No text, logos or UI.`;
export type AvatarIllustrationModel = (theme: string, signal: AbortSignal) => Promise<GameImage>;

export function personalAvatarIllustration(config: GameImageModel | null, connection: ModelConnection): AvatarIllustrationModel {
 if (!config || !connection.apiKey) throw new ApiError(503, "MATIE_IMAGE_MODEL_REQUIRED", "Connect your image model in Connections & models before creating an illustration. Your current avatar is kept.");
 if (connection.keyBaseUrl?.replace(/\/+$/, "") !== config.baseUrl.replace(/\/+$/, "")) throw new ApiError(409, "MATIE_IMAGE_KEY_ADDRESS_CHANGED", "Connect an image key for this API address. A previous provider's key will not be sent elsewhere.");
 const send = Object.assign(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const response = await (connection.fetch ?? fetch)(input, init);
  const bytes = await boundedBody(new Request("https://image-response.invalid", { method: "POST", body: response.body, duplex: "half" } as RequestInit), 12_000_000);
  return new Response(bytes, { status: response.status, headers: response.headers });
 }, { Response });
 const client = new OpenAI({ baseURL: config.baseUrl.replace(/\/+$/, ""), apiKey: connection.apiKey, maxRetries: 0, timeout: 110_000, fetch: send, fetchOptions: { redirect: "manual" } });
 return async (theme, signal) => {
  const response = await client.images.generate({ model: config.model, prompt: characterIllustrationPrompt(theme), n: 1, size: "1024x1024" }, { signal });
  const result = response.data?.[0];
  let bytes: Uint8Array;
  if (result?.b64_json && /^[A-Za-z0-9+/]+={0,2}$/.test(result.b64_json) && result.b64_json.length <= 11_000_000) bytes = new Uint8Array(Buffer.from(result.b64_json, "base64"));
  else if (result?.url) {
   const image = await (connection.fetch ?? fetch)(publicGameImageUrl(result.url), { redirect: "manual", credentials: "omit", signal });
   if (!image.ok) throw new ApiError(502, "MATIE_IMAGE_INVALID", "The generated illustration could not be downloaded. Your current avatar is kept.");
   bytes = new Uint8Array(await boundedBody(new Request("https://image-response.invalid", { method: "POST", body: image.body, duplex: "half" } as RequestInit), 8_000_000));
  } else throw new ApiError(502, "MATIE_IMAGE_INVALID", "The image service returned no usable illustration. Your current avatar is kept.");
  return normalizeGameImage(bytes);
 };
}
