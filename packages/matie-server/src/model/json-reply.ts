import { parse, Allow } from "partial-json";
import { ApiError } from "@matestable/matie-contracts/errors";

export class JsonReplyStream {
 raw = "";
 displayed = "";
 constructor(private maxBytes: number, private maxReply: number) {}
 push(chunk: string) {
  this.raw += chunk;
  if (Buffer.byteLength(this.raw) > this.maxBytes) throw new ApiError(502, "MATIE_RESPONSE_TOO_LARGE", "The reply was too large. Try a shorter request.");
  let partial: { reply?: unknown };
  try { partial = parse(this.raw, Allow.ALL); } catch { return this.displayed; }
  let text = typeof partial?.reply === "string" ? partial.reply : "";
  // A partial JSON escape may end with half of a UTF-16 character.
  if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
  if (!text.startsWith(this.displayed) || text.length > this.maxReply) throw new ApiError(502, "MATIE_RESPONSE_INVALID", "Matie returned an inconsistent reply. Please retry.");
  this.displayed = text;
  return text;
 }
}
