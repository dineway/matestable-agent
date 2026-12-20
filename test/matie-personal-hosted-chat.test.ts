import assert from "node:assert/strict";
import test from "node:test";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMatieFixture } from "./helpers/personal-matie.ts";

test("a personal Site grant reads only culinary context and applies a grounded owner turn once", async t => {
 const fixture = await personalMatieFixture();
 t.after(() => fixture.sqlite.close());
 const owner = "site-owner";
 const call = (path: string, options: { as?: string; grant?: string; input?: unknown; origin?: string } = {}) => personalRequest(
  new Request(`https://personal.example/api/personal/${path}`, {
   method: options.input === undefined ? "GET" : "POST", headers: {
    ...(options.grant ? { "Matie-Hosted-Chat-Grant": options.grant } : {}),
    ...(options.origin ? { Origin: options.origin } : {}),
    ...(options.input === undefined ? {} : { "Content-Type": "application/json" }),
   }, body: options.input === undefined ? undefined : JSON.stringify(options.input),
  }), { db: fixture.db, userId: options.as ?? null, setupAllowed: false, modelKeyAvailable: false });

 assert.equal((await call("hosted-chat/grants", { as: "visitor", input: {} })).status, 403);
 assert.equal((await call("hosted-chat/grants", { as: owner, input: {}, origin: "https://another.example" })).status, 403);
 const created = await call("hosted-chat/grants", { as: owner, input: {} });
 assert.equal(created.status, 200);
 const { id, token } = await created.json() as { id: string; token: string };
 assert.doesNotMatch(await (await call("hosted-chat/grants", { as: owner })).text(), new RegExp(token));
 assert.equal((await call("state", { grant: token })).status, 401);
 assert.equal((await call("hosted-chat/status", { as: "visitor", grant: token })).status, 403);
 assert.equal((await call("hosted-chat/grants", { as: owner, grant: token, input: {} })).status, 403);

 const query = "I like bright acidity in broths.";
 const read = await call("hosted-chat/context", { grant: token, input: { query } });
 assert.equal(read.status, 200);
 const context = await read.json() as { baseline: string; culinary: unknown };
 assert.ok(context.culinary);
 const input = { query, turnId: "test-turn", askedAt: "2026-11-20T12:00:00.000Z", baseline: context.baseline,
  memories: [{ category: "Food & flavour", text: query, quote: query, basis: "statement", sourceId: null }] };
 const apply = () => call("hosted-chat/apply", { grant: token, input });
 assert.equal((await apply()).status, 200);
 assert.equal((await apply()).status, 200);
 assert.equal((await fixture.store.read()).memories.filter(memory => memory.text === query).length, 1);
 assert.equal((await call("hosted-chat/apply", { grant: token, input: { ...input, turnId: "other-turn" } })).status, 409);
 assert.equal((await call("hosted-chat/revoke", { as: owner, input: { id } })).status, 200);
 assert.equal((await apply()).status, 403);
 const second = await (await call("hosted-chat/grants", { as: owner, input: {} })).json() as { id: string; token: string };
 fixture.sqlite.prepare("UPDATE matie_personal_hosted_chat_grants SET expires_at=? WHERE id=?").run("2020-01-01T00:00:00.000Z", second.id);
 assert.equal((await call("hosted-chat/status", { grant: second.token })).status, 403);
});
