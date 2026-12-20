import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRawMatieClient } from "./raw-client.mjs";

/** Run only against an isolated test instance with an explicitly configured model fixture. */
export async function verifyMatieHttpContract({ baseUrl, headers, expectedReply }) {
 const client = createRawMatieClient({ baseUrl, headers });
 const unsigned = createRawMatieClient({ baseUrl });
 await assert.rejects(unsigned.document(), { status: 401 });
 const spoofed = createRawMatieClient({ baseUrl, headers: () => ({ "oai-authenticated-user-id": "conformance-owner" }) });
 await assert.rejects(spoofed.document(), { status: 401 });
 const before = await client.document(), field = before.fields.find(item => item.id === "flavour:judgments");
 const value = `Balanced acidity — ${randomUUID()}`;
 const change = { cabinet: field.cabinet, field: field.id, version: field.version, value };
 assert.equal((await client.saveField(change)).fields.find(item => item.id === field.id).value, value);
 await assert.rejects(client.saveField({ ...change, value: "A stale competing edit" }), { status: 409 });
 const input = { chatId: randomUUID(), requestId: randomUUID(), text: "Explain balanced acidity for this isolated contract check." }, events = [];
 const turn = await client.chat(input, { onEvent: event => events.push(event) });
 assert.equal(turn.status, "completed"); assert.equal(turn.reply, expectedReply);
 assert.equal(events[0].type, "saved"); assert.equal(events.at(-1).type, "done");
 assert.equal((await client.conversation(input.chatId)).turns[0].reply, expectedReply);
 assert.equal((await client.chat(input)).reply, expectedReply);
 const incompatibleHeaders = new Headers(headers()); incompatibleHeaders.set("Content-Type", "application/json"); incompatibleHeaders.set("Matie-API-Version", "999");
 const incompatible = await fetch(`${baseUrl}/taste/field`, { method: "POST", headers: incompatibleHeaders, body: JSON.stringify({ ...change, value: "Unsupported mutation" }) });
 assert.equal(incompatible.status, 426);
 assert.equal((await client.document()).fields.find(item => item.id === field.id).value, value);
 return { authentication: true, claimedOwnerRejected: true, fieldEdit: true, staleWriteRejected: true, stream: true, replay: true, unsupportedVersionRejected: true };
}
