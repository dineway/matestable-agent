import { env, waitUntil } from "cloudflare:workers";
import { ApiError } from "@matestable/matie-contracts/errors";
import { createAstroMatie } from "@matestable/matie-server-sdk/astro";
import { personalD1Database } from "@matestable/matie-server-sdk/storage";
import { MatestableContentClient } from "@matestable/matie-server-sdk/content";
import { avatarR2Storage } from "@matestable/matie-server-sdk/avatar";
import { gameMediaR2Storage } from "@matestable/matie-server-sdk/game/media/storage";
import { preset } from "../../matie-preset.json";
import { gameDefaults } from "../../matie.config";

export const matie = createAstroMatie(request => {
 if (!env.DB) throw new ApiError(503, "MATIE_STORAGE_UNAVAILABLE", "Matie storage has not been connected. Finish setup in Codex.");
 const chatWorker = env.MATIE_CHAT_WORKER;
 return {
  db: personalD1Database(env.DB, { batchReads: request.method === "GET" || new URL(request.url).pathname === "/api/personal/chat" }),
  userId: request.headers.get("oai-authenticated-user-id"),
  defer: waitUntil,
  chatQueue: chatWorker ? {
   async send(message) {
    const response = await chatWorker.fetch("https://matie-chat.internal/wake", {
     method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(message),
    });
    if (!response.ok) throw new Error("Personal chat delivery is unavailable.");
   },
  } : undefined,
  content: new MatestableContentClient(fetch, env.MATIE_CONTENT_URL, { firstMenuPage: true }),
  setupAllowed: env.MATIE_SETUP_OPEN === "1",
  agentSetupAllowed: env.MATIE_SETUP_OPEN === "agent",
  deploymentPreset: preset,
  modelKeyAvailable: Boolean(env.AI_GATEWAY_API_KEY),
  modelConnection: { apiKey: env.AI_GATEWAY_API_KEY, keyBaseUrl: env.AI_GATEWAY_BASE_URL },
  avatars: { assets: env.ASSETS, storage: env.BUCKET ? avatarR2Storage(env.BUCKET) : undefined },
  game: {
   initialConfig: gameDefaults,
   media: {
    storage: env.BUCKET ? gameMediaR2Storage(env.BUCKET) : undefined,
    imageConnection: { apiKey: env.MATIE_IMAGE_API_KEY, keyBaseUrl: env.MATIE_IMAGE_BASE_URL },
   },
  },
 };
});
