declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    ASSETS?: Fetcher;
    BUCKET?: R2Bucket;
    MATIE_CHAT_WORKER?: Fetcher;
    MATIE_SETUP_OPEN?: string;
    AI_GATEWAY_API_KEY?: string;
    MATIE_OFFICIAL_AGENT_KEY?: string;
    AI_GATEWAY_BASE_URL?: string;
    MATIE_CONTENT_URL?: string;
    MATIE_IMAGE_API_KEY?: string;
    MATIE_IMAGE_BASE_URL?: string;
  }
}
