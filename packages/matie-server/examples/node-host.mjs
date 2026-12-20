import { createServer } from "node:http";
import { once } from "node:events";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { personalMcp } from "@matestable/matie-server-sdk/mcp";

/** A host-owned SQLite adapter; migrations are applied by the host before serving. */
export function openNodeTasteDatabase(filename) {
 const sqlite = new DatabaseSync(filename);
 sqlite.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
 const db = {
  all: async ({ sql, values = [] }) => sqlite.prepare(sql).all(...values),
  batch: async statements => {
   sqlite.exec("BEGIN IMMEDIATE");
   try {
    const result = statements.map(({ sql, values = [] }) => ({ changes: Number(sqlite.prepare(sql).run(...values).changes) }));
    sqlite.exec("COMMIT"); return result;
   } catch (error) { sqlite.exec("ROLLBACK"); throw error; }
  },
 };
 return { db, sqlite, close: () => sqlite.close() };
}

/** Authentication is mandatory and comes from the host, never a claimed owner header. */
export function createNodeMatieServer({ authenticate, origin, db, ...services }) {
 if (typeof authenticate !== "function") throw new Error("Supply a verified host authentication adapter.");
 const canonical = new URL(origin);
 if (!/^https?:$/.test(canonical.protocol) || canonical.username || canonical.password || canonical.pathname !== "/" || canonical.search || canonical.hash) throw new Error("Supply the server's canonical HTTP(S) origin.");
 return createServer(async (incoming, outgoing) => {
  const controller = new AbortController();
  outgoing.once("error", error => controller.abort(error));
  outgoing.once("close", () => { if (!outgoing.writableEnded) controller.abort(new Error("Client disconnected")); });
  incoming.once("aborted", () => controller.abort(new Error("Request interrupted")));
  try {
   const url = new URL(incoming.url ?? "/", canonical);
   if (url.origin !== canonical.origin) { outgoing.writeHead(400); outgoing.end("Invalid request target"); return; }
   const headers = new Headers();
   for (const [name, value] of Object.entries(incoming.headers)) {
    if (Array.isArray(value)) for (const part of value) headers.append(name, part);
    else if (value !== undefined) headers.set(name, value);
   }
   const method = incoming.method ?? "GET";
   const request = new Request(url, { method, headers, signal: controller.signal,
    ...(!["GET", "HEAD"].includes(method) ? { body: Readable.toWeb(incoming), duplex: "half" } : {}) });
   const userId = await authenticate(request);
   const context = { ...services, db, userId: typeof userId === "string" && userId ? userId : null };
   const response = new URL(request.url).pathname === "/mcp" ? await personalMcp(request, context) : await personalRequest(request, context);
   outgoing.statusCode = response.status;
   response.headers.forEach((value, key) => { if (key.toLowerCase() !== "set-cookie") outgoing.setHeader(key, value); });
   const cookies = response.headers.getSetCookie(); if (cookies.length) outgoing.setHeader("Set-Cookie", cookies);
   if (response.body) {
    const reader = response.body.getReader();
    try {
     while (!outgoing.destroyed) {
      const { value, done } = await reader.read();
      if (done || outgoing.destroyed) break;
      if (!outgoing.write(value)) await once(outgoing, "drain", { signal: controller.signal });
     }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
   }
   if (!outgoing.destroyed) outgoing.end();
  } catch {
   if (!outgoing.destroyed) {
    if (!outgoing.headersSent) { outgoing.statusCode = 500; outgoing.setHeader("Content-Type", "application/json"); outgoing.end(JSON.stringify({ error: "MATIE_HOST_ERROR", message: "The host could not finish this request. Check the saved state before retrying." })); }
    else outgoing.destroy();
   }
  }
 });
}
