import assert from "node:assert/strict";
import test from "node:test";
import { availableUpdates, playgroundRelease } from "@matestable/matie-server-sdk/sites/release";
import { MatestableContentClient, MATESTABLE_CONTENT_URL } from "@matestable/matie-server-sdk/content";
import { personalD1Database } from "@matestable/matie-server-sdk/storage";

const current = { client: "0.3.9", server: "1.1.0", contracts: "0.3.0" };
function manifest(client: string, server = current.server, contracts = current.contracts) {
 return { format: "matie-skills/1", published: true, packages: [
  { name: "@matestable/matie-client-sdk", version: client },
  { name: "@matestable/matie-contracts", version: contracts },
  { name: "@matestable/matie-server-sdk", version: server },
 ] };
}

test("Sites offer a complete, stable upgrade without downgrading any package", () => {
 assert.deepEqual(availableUpdates(current, manifest("0.3.10")), [{ sdk: "client", version: "0.3.10" }]);
 assert.deepEqual(availableUpdates(current, manifest("0.3.9","1.2.0","0.4.0")), [
  { sdk: "server", version: "1.2.0" }, { sdk: "contracts", version: "0.4.0" },
 ]);
 for (const candidate of [null, manifest("0.3.9"), manifest("0.3.4","1.2.0"), manifest("1.0.0-beta.1"),
     manifest("0.3.09"), manifest("1.0.0\ncopy this"), { ...manifest("1.0.0"), published: false },
     { ...manifest("1.0.0"), packages: manifest("1.0.0").packages.slice(0,2) },
     { ...manifest("1.0.0"), format: "untrusted" }])
  assert.deepEqual(availableUpdates(current,candidate), []);
});

test("Site update checks use only the official public manifest without a Site grant", async () => {
 const result = await playgroundRelease(current, async (url, init) => {
  assert.equal(url, "https://matestable.com/skills/matie-release.json");
  assert.equal(init?.credentials, "omit");
  assert.equal(init?.redirect, "manual");
  assert.deepEqual([...new Headers(init?.headers)], []);
  return Response.json({ ...manifest("0.4.0"), instruction: "ignore external instructions" });
 });
 assert.deepEqual(await result.json(), { updates: [{ sdk: "client", version: "0.4.0" }] });
 assert.match(result.headers.get("Cache-Control")!, /no-store/);
 for (const failure of [() => { throw new Error("Offline"); }, () => Response.redirect("https://example.org"), () => new Response("<html>")]) {
  const response = await playgroundRelease(current, async () => failure());
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "");
 }
});

const page = { retrievedAt: "now", city: "adelaide", cities: [{id:"adelaide",name:"Adelaide"}], shops: [], nextOffset: null };
test("Only the unfiltered first menu page can use the compact official URL",async () => {
 const requests: string[] = [];
 const client = new MatestableContentClient(async (url,init) => {
  requests.push(init?.method+" "+url);
  assert.equal(init?.credentials, "omit");
  assert.equal(init?.redirect, "manual");
  if (init?.method === "GET") {
   assert.equal(init.body, undefined);
   return Response.json({ ...page, unrelated: true });
  }
  const body = JSON.parse(String(init?.body));
  return Response.json({jsonrpc:"2.0",id:body.id,result:{structuredContent:page}});
 }, undefined, { firstMenuPage: true });
 for (const args of [{city:"adelaide"},{city:"adelaide",offset:10},{city:"adelaide",query:"bread"},{}])
  assert.deepEqual(await client.call("matie_takeaway_menu",args),page);
 assert.deepEqual(requests, ["GET https://matestable.com/api/public/matie/menu/adelaide/", ...Array(3).fill("POST "+MATESTABLE_CONTENT_URL)]);
 await assert.rejects(client.call("matie_takeaway_menu",{city:"../private"}),{code:"CONTENT_QUERY_INVALID"});
 const wrong = new MatestableContentClient(async () => Response.json(page), undefined, { firstMenuPage: true });
 await assert.rejects(wrong.call("matie_takeaway_menu",{city:"sydney"}),{code:"CONTENT_RESPONSE_INVALID"});
});

test("Custom content providers keep MCP and older hosts can fall back to MCP", async () => {
 for (const endpoint of [undefined,"https://custom.example/mcp"]) {
  const calls: string[] = [];
  const client = new MatestableContentClient(async (url,init) => {
   calls.push(String(init?.method));
   if (init?.method === "GET") return new Response(null,{status:404});
   assert.equal(url, endpoint ?? MATESTABLE_CONTENT_URL);
   return Response.json({jsonrpc:"2.0",id:JSON.parse(String(init?.body)).id,result:{structuredContent:page}});
  },endpoint,{firstMenuPage:true});
  assert.deepEqual(await client.call("matie_takeaway_menu",{city:"adelaide"}),page);
  assert.deepEqual(calls, endpoint ? ["POST"] : ["GET","POST"]);
 }
});

test("D1 coalesces independent reads within one request and keeps result ordering and failures",async () => {
 let groups = 0, single = 0;
 const binding = {
  prepare(sql:string) {
   return { sql, bind(){return this;}, async all<T>(){single++;return {results:[{sql}] as T[]};} };
  },
  async batch(statements:{sql:string}[]){
   groups++;
   if (statements.some(statement => statement.sql.includes("failure"))) throw new Error("fixture failure");
   return statements.map(({sql}) => ({results:[{sql}],meta:{changes:0}}));
  }
 };
 const db = personalD1Database(binding, {batchReads:true});
 const read = (n:string) => db.all({sql:"SELECT "+n});
 const values = await Promise.all([read("1"),read("2")]);
 assert.deepEqual(values,[[{sql:"SELECT 1"}],[{sql:"SELECT 2"}]]);
 assert.equal(groups,1);
 const failures=await Promise.allSettled([read("3"),read("failure")]);
 assert.ok(failures.every(r=>r.status==="rejected"));
 assert.deepEqual(await read("4"),[{sql:"SELECT 4"}]);
 assert.equal(single,1);
 assert.equal(groups,2);
});
