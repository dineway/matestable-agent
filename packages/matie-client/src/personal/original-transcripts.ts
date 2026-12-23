import type { OriginalTranscript, TranscriptAttachment } from "@matestable/matie-contracts/transcripts";
import type { MatieClient } from "../http.ts";
import { errorMessage } from "../browser/environment.ts";

export interface OriginalTranscriptPage {
 id: string; query: string; offset: number; available: boolean; error: string;
 list?: { conversations: Array<{ id: string; title: string; source_origin: string; archived_at: string | null }>; nextOffset: number | null };
 detail?: { conversation: OriginalTranscript; files: Array<Omit<TranscriptAttachment, "data">>; nextOffset: number | null; totalMessages: number };
}
export async function loadOriginalTranscripts(client: MatieClient, url: URL, messagesOnly = false): Promise<OriginalTranscriptPage> {
 const page: OriginalTranscriptPage = { id: url.searchParams.get("transcript") ?? "", query: url.searchParams.get("search") ?? url.searchParams.get("originalSearch") ?? "",
  offset: Math.max(0, Number(url.searchParams.get("originalOffset")) || 0), available: false, error: "" };
 if (messagesOnly) return page;
 try {
  page.available = (await client.request<{ capabilities: string[] }>("capabilities")).capabilities.includes("original-transcripts");
  if (page.available) {
   const params = new URLSearchParams({ query: page.query, offset: String(page.offset) });
   if (page.id) { params.set("id", page.id); page.detail = await client.request(`chat/originals?${params}`); }
   else page.list = await client.request(`chat/originals?${params}`);
  }
 } catch (reason) { page.error = errorMessage(reason); }
 return page;
}
