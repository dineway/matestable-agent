import assert from "node:assert/strict";
import test from "node:test";
import { createAstroMatie } from "@matestable/matie-server-sdk/astro";
import { createMatieClient } from "@matestable/matie-client-sdk";
import { personalMatieFixture } from "./helpers/personal-matie.ts";

test("Astro routes and server rendering use the same request-scoped owner and API", async () => {
 const fixture = await personalMatieFixture("owner", "https://astro.example");
 const requests: Request[] = [];
 const runtime = createAstroMatie(request => {
  requests.push(request);
  return { db: fixture.db, userId: request.headers.get("fixture-owner"), setupAllowed: false, modelKeyAvailable: false };
 });
 const request = new Request("https://astro.example/?view=taste", { headers: { "fixture-owner": "owner" } });
 const client = createMatieClient({ baseUrl: "https://astro.example/api/personal", fetch: runtime.serverFetch(request), headers: () => ({ "fixture-owner": "visitor" }) });
 try {
  assert.equal((await client.getTaste()).memories.length, 0);
  assert.equal(requests[0], request);
  const document = await client.getDocument("flavour");
  const field = document.fields.find(item => item.id === "flavour:judgments")!;
  const saved = await client.saveField({ cabinet: "flavour", field: field.id, value: "I enjoy gentle acidity.", version: field.version });
  assert.equal(saved.fields.find(item => item.id === field.id)?.value, "I enjoy gentle acidity.");
  const visitor = await runtime.api({ request: new Request("https://astro.example/api/personal/state", { headers: { "fixture-owner": "visitor" } }) });
  assert.equal(visitor.status, 403);
  assert.match(visitor.headers.get("cache-control")!, /no-store/);
  await assert.rejects(runtime.serverFetch(request)("https://other.example/api/personal/state"), /same-origin/);
 } finally { fixture.sqlite.close(); }
});
