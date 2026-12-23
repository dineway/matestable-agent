import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { personalMatieFixture } from "./helpers/personal-matie.ts";
import { PersonalChatStore } from "@matestable/matie-server-sdk/chat/store";
import { PersonalChatJobs } from "@matestable/matie-server-sdk/chat/jobs";
import { personalRequest } from "@matestable/matie-server-sdk/http";
import { defaultPersonalModel } from "@matestable/matie-server-sdk/settings";

const origin = "https://source.example";
function post(path: string, body: unknown) {
  return new Request(origin + "/api/personal/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });
}
const owner = { setupAllowed: false, modelKeyAvailable: false, userId: "site-owner" };
test("chat organization is owner-only, persistent and protected against stale windows", async () => {
  const f = await personalMatieFixture();
  try {
    const store = new PersonalChatStore(f.db, owner.userId);
    const queue = new PersonalChatJobs(f.db, owner.userId, { send: async () => {} });
    const chatId = randomUUID(),
      other = randomUUID();
    for (const id of [chatId, other]) {
      f.sqlite
        .prepare("INSERT INTO matie_personal_chats (id,title,created_at,updated_at) VALUES (?, ?, ?, ?)")
        .run(id, "Lunch", "2026-01-01", "2026-01-01");
    }
    const action = (action: string, revision: number, title?: string, userId = owner.userId) =>
      personalRequest(post("chat/preferences", { chatId, action, revision, title }), {
        ...owner,
        userId,
        db: f.db,
      });
    assert.equal((await action("rename", 0, " ", "owner-2")).status, 403);
    assert.equal((await action("rename", 0, " ")).status, 400);
    assert.equal((await action("rename", 0, "Rice lunch")).status, 200);
    assert.equal((await action("rename", 0, "Stale")).status, 409);
    assert.equal((await action("pin", 1)).status, 200);
    assert.equal((await store.list(0, true))[0].id, chatId);
    assert.equal((await store.list(0, false, false, "riCE")).length, 1);
    assert.equal((await action("archive", 2)).status, 200);
    assert.deepEqual(
      (await store.list(0, true)).map((chat) => chat.id),
      [other],
    );
    assert.equal((await store.list(0, true, true))[0].title, "Rice lunch");
    const question = { chatId, requestId: randomUUID(), text: "Choose a bowl.", retry: false };
    await assert.rejects(queue.accept(question), { code: "MATIE_CHAT_ARCHIVED" });
    await assert.rejects(store.begin(question, defaultPersonalModel, "test"), { code: "MATIE_CHAT_ARCHIVED" });
    assert.equal((await action("restore", 3)).status, 200);
    const current = (await new PersonalChatStore(f.db, owner.userId).read(chatId)).chat;
    assert.ok(current.pinned_at);
    assert.equal(current.archived_at, null);
    assert.equal(current.preferenceRevision, 4);
    assert.equal((await action("unpin", 4)).status, 200);
    await queue.accept(question);
    assert.equal((await action("archive", 5)).status, 409);
  } finally {
    f.sqlite.close();
  }
});

test("a pre-upgrade Site still reads its existing conversations", async () => {
  const f = await personalMatieFixture();
  try {
    const chatId = randomUUID();
    f.sqlite.exec("DROP TABLE matie_personal_chat_preferences");
    f.sqlite
      .prepare("INSERT INTO matie_personal_chats (id,title,created_at,updated_at) VALUES (?,?,?,?)")
      .run(chatId, "Pasta", "2026-01-01", "2026-01-01");
    const store = new PersonalChatStore(f.db, owner.userId);
    assert.equal((await store.list())[0].title, "Pasta");
    assert.equal((await store.read(chatId)).chat.preferenceRevision, undefined);
    assert.equal(
      (
        await personalRequest(post("chat/preferences", { chatId, revision: 0, action: "pin" }), {
          ...owner,
          db: f.db,
        })
      ).status,
      409,
    );
  } finally {
    f.sqlite.close();
  }
});

test("only a bound key can list models and probe the saved selection without using owner data", async () => {
  const f = await personalMatieFixture();
  try {
    const { baseUrl, model } = defaultPersonalModel;
    const sent: string[] = [];
    const apiKey = "fake-workspace-key";
    const context = {
      ...owner,
      db: f.db,
      modelKeyAvailable: true,
      modelConnection: {
        apiKey,
        keyBaseUrl: baseUrl + "/",
        fetch: async (url: RequestInfo | URL, init?: RequestInit) => {
          sent.push(String(url));
          assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer " + apiKey);
          assert.equal(init?.redirect, "manual");
          if (String(url).endsWith("/models"))
            return Response.json({ data: [{ id: "test" }, { id: "test" }, { id: apiKey }] });
          const body = JSON.parse(String(init?.body));
          assert.equal(body.model, model);
          assert.ok(body.max_tokens <= 512);
          assert.deepEqual(body.messages, [
            { role: "system", content: "Reply only with OK." },
            { role: "user", content: "Connection test" },
          ]);
          return new Response(
            'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
            { headers: { "content-type": "text/event-stream" } },
          );
        },
      },
    };
    for (const [path, body] of [
      ["settings/models", { baseUrl }],
      ["settings/test", { version: 0 }],
    ] as const) {
      assert.equal((await personalRequest(post(path, body), { ...context, userId: "visitor" })).status, 403);
      assert.equal((await personalRequest(post(path, body), { ...context, modelConnection: {} })).status, 503);
      assert.ok((await personalRequest(post(path, { ...body, apiKey }), context)).status >= 400);
    }
    assert.equal(
      (await personalRequest(post("settings/models", { baseUrl: "https://other.example/v1" }), context)).status,
      409,
    );
    assert.equal((await personalRequest(post("settings/test", { version: 100 }), context)).status, 409);
    assert.deepEqual(sent, []);
    assert.deepEqual(await (await personalRequest(post("settings/models", { baseUrl }), context)).json(), {
      models: ["test"],
    });
    const reply = await personalRequest(post("settings/test", { version: 0 }), context);
    assert.equal(reply.status, 200);
    assert.equal((await reply.json()).model, model);
    assert.deepEqual(sent, [baseUrl + "/models", baseUrl + "/chat/completions"]);
    assert.equal((await new PersonalChatStore(f.db, owner.userId).list()).length, 0);
    const denied = await personalRequest(post("settings/models", { baseUrl }), {
      ...context,
      modelConnection: { ...context.modelConnection, fetch: async () => new Response(apiKey, { status: 403 }) },
    });
    assert.equal(denied.status, 403);
    assert.ok(!(await denied.text()).includes(apiKey));
  } finally {
    f.sqlite.close();
  }
});

test("saved restaurants belong to the owner and prevent overwriting a non-empty destination", async () => {
  const f = await personalMatieFixture();
  try {
    const { PersonalTasteTransfer } = await import("@matestable/matie-server-sdk/transfer");
    const transfer = new PersonalTasteTransfer(f.db, owner.userId, origin);
    const context = { ...owner, db: f.db };
    const route = "chat/saved-venues";
    const request = () => new Request(origin + "/api/personal/" + route);
    const venue = { id: "ramen-bar", city: "adelaide", name: "Ramen Bar", saved: true };
    assert.equal((await personalRequest(request(), { ...context, userId: "another-owner" })).status, 403);
    assert.equal((await personalRequest(post(route, { ...venue, latitude: -34.9 }), context)).status, 400);
    assert.equal((await transfer.status()).canReceive, true);
    for (let i = 0; i < 2; i++) {
      const response = await personalRequest(post(route, venue), context);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).venues.length, 1);
    }
    assert.equal((await transfer.status()).canReceive, false);
    assert.equal((await (await personalRequest(request(), context)).json()).venues[0].name, venue.name);
    const remove = () => personalRequest(post(route, { id: venue.id, saved: false }), context);
    f.sqlite.exec("UPDATE matie_personal_instance SET writable=0");
    assert.equal((await remove()).status, 409);
    f.sqlite.exec("UPDATE matie_personal_instance SET writable=1");
    assert.deepEqual((await (await remove()).json()).venues, []);
    assert.equal((await transfer.status()).canReceive, true);
    f.sqlite.exec("DROP TABLE matie_personal_saved_venues");
    assert.equal((await personalRequest(request(), context)).status, 426);
    assert.equal((await transfer.status()).canReceive, true);
  } finally {
    f.sqlite.close();
  }
});

test("chat uploads are scoped, sent as content parts and carried by a v6 restore", async () => {
  const f = await personalMatieFixture(),
    target = await personalMatieFixture("next", "https://next.example");
  const files = new Map<string, { bytes: Uint8Array; mime: string }>();
  const storage = {
    put: async (key: string, value: { bytes: Uint8Array; mime: string }) => {
      files.set(key, value);
    },
    get: async (key: string) => files.get(key) ?? null,
    delete: async (key: string) => {
      files.delete(key);
    },
  };
  const bytes = Buffer.from("%PDF-1.4\nFixture menu\n%%EOF");
  const upload = async (userId: string, data = bytes) => {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(data)], "Lunch.pdf", { type: "application/pdf" }));
    return personalRequest(new Request(origin + "/api/personal/chat/attachments", { method: "POST", body }), {
      ...owner,
      userId,
      db: f.db,
      avatars: { storage },
    });
  };
  try {
    assert.equal((await upload("visitor")).status, 403);
    assert.equal((await upload(owner.userId, Buffer.from("Not a PDF"))).status, 400);
    const uploaded = await upload(owner.userId);
    assert.equal(uploaded.status, 201);
    const file = await uploaded.json();
    const question = {
      chatId: randomUUID(),
      requestId: randomUUID(),
      text: "Read this menu.",
      attachmentIds: [file.id],
    };
    let sent = 0;
    const context = {
      ...owner,
      modelKeyAvailable: true,
      db: f.db,
      avatars: { storage },
      modelConnection: {
        apiKey: "fixture-local-key",
        keyBaseUrl: defaultPersonalModel.baseUrl,
        fetch: async (_url: RequestInfo | URL, init?: RequestInit) => {
          sent++;
          const input = JSON.parse(String(init?.body)).messages.at(-1);
          assert.equal(input.content[0].text, question.text);
          assert.deepEqual(input.content[1], {
            type: "file",
            file: { filename: "Lunch.pdf", file_data: "data:application/pdf;base64," + bytes.toString("base64") },
          });
          return Response.json({ error: { message: "fixture outage" } }, { status: 503 });
        },
      },
    };
    const send = async (body: unknown) => (await personalRequest(post("chat", body), context)).text();
    await send(question);
    assert.equal(sent, 1);
    const view = await new PersonalChatStore(f.db, owner.userId).read(question.chatId);
    assert.deepEqual(view.turns[0].attachments, [file]);
    assert.ok(!JSON.stringify(view).includes(bytes.toString("base64")));
    await send({ ...question, retry: true });
    assert.equal(sent, 2);
    const reuse = await personalRequest(post("chat", { ...question, requestId: randomUUID() }), context);
    assert.equal(reuse.status, 409);
    const { PersonalTasteTransfer } = await import("@matestable/matie-server-sdk/transfer");
    const source = new PersonalTasteTransfer(f.db, owner.userId, origin, { storage });
    const destination = new PersonalTasteTransfer(target.db, "next", "https://next.example", { storage });
    for (const [revision, action] of ["pin", "archive"].entries()) {
      const changed = await personalRequest(
        post("chat/preferences", { chatId: question.chatId, revision, action }),
        context,
      );
      assert.equal(changed.status, 200);
    }
    const bookmark = await personalRequest(
      post("chat/saved-venues", { saved: true, id: "bistro", name: "One Bistro", city: "Adelaide" }),
      context,
    );
    assert.equal(bookmark.status, 200);
    const empty = await source.export(6, false);
    assert.ok(!("history" in empty));
    assert.ok(!JSON.stringify(empty).includes(bytes.toString("base64")));
    const archive = await source.export(6, true);
    assert.ok(JSON.stringify(archive).includes(bytes.toString("base64")));
    if (archive.version !== 6 || !archive.history?.preferences?.length)
      throw Error("Chat preferences missing from v6 backup");
    assert.deepEqual(archive.history.savedVenues, (await bookmark.json()).venues);
    const saved = archive.history.savedVenues![0];
    await assert.rejects(
      destination.restore({ ...archive, history: { ...archive.history, savedVenues: [saved, saved] } }),
      /duplicate saved restaurant/,
    );
    const prefs = archive.history.preferences[0];
    assert.ok(prefs.pinned_at && prefs.archived_at);
    await assert.rejects(
      destination.restore({ ...archive, history: { ...archive.history, preferences: [prefs, prefs] } }),
      { code: "TASTE_ARCHIVE_LINKS_INVALID" },
    );
    await destination.restore(archive);
    const restored = await new PersonalChatStore(target.db, "next").read(question.chatId);
    const savedList = await personalRequest(new Request("https://next.example/api/personal/chat/saved-venues"), {
      ...owner,
      db: target.db,
      userId: "next",
    });
    assert.deepEqual((await savedList.json()).venues, [saved]);
    assert.deepEqual(restored.turns[0].attachments, [file]);
    assert.equal(restored.chat.pinned_at, prefs.pinned_at);
    assert.equal(restored.chat.archived_at, prefs.archived_at);
    const download = await personalRequest(
      new Request("https://next.example/api/personal/chat/original-file/" + file.id),
      { ...owner, db: target.db, userId: "next", avatars: { storage } },
    );
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
    const pending = await (await upload(owner.userId)).json(),
      before = files.size;
    const removed = await personalRequest(post("chat/attachments/discard", { id: pending.id }), context);
    assert.equal(removed.status, 200);
    assert.equal(files.size, before - 1);
  } finally {
    f.sqlite.close();
    target.sqlite.close();
  }
});
