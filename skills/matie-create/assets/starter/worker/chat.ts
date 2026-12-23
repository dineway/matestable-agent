import { avatarR2Storage } from "@matestable/matie-server-sdk/avatar";
import { nextPersonalChatJob, personalChatForJob, redeliverPersonalChatJobs, runPersonalChatJob, type ChatJobQueue } from "@matestable/matie-server-sdk/chat/jobs";
import { MatestableContentClient } from "@matestable/matie-server-sdk/content";
import { deferPersonalMaintenance } from "@matestable/matie-server-sdk/maintenance";
import { personalD1Database } from "@matestable/matie-server-sdk/storage";

type ChatEnvironment = Cloudflare.Env & { DB: D1Database; CHAT_JOBS: ChatJobQueue; CHAT_CONVERSATIONS: DurableObjectNamespace };

function deliveryId(value: unknown) {
 if (typeof value !== "object" || !value || !("id" in value)) return null;
 return typeof value.id === "string" && /^[\da-f-]{36}$/i.test(value.id) ? value.id : null;
}

export class PersonalChatConversation {
 constructor(private state: DurableObjectState, private env: ChatEnvironment) {}

 async fetch(request: Request) {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/wake") return new Response(null, { status: 404 });
  const chat = await request.text();
  if (!chat) return new Response(null, { status: 400 });
  await this.state.storage.put("chat", chat);
  await this.wakeAt(Date.now());
  return new Response(null, { status: 202 });
 }

 private async wakeAt(time: number) {
  const alarm = await this.state.storage.getAlarm();
  if (alarm === null || time < alarm) await this.state.storage.setAlarm(time);
 }

 async alarm() {
  const chat = await this.state.storage.get<string>("chat");
  if (!chat) return;
  const db = personalD1Database(this.env.DB);
  const job = await nextPersonalChatJob(db, chat);
  if (!job) return;
  if (job.readyAt > Date.now()) {
   await this.wakeAt(job.readyAt);
   return;
  }
  const connection = { apiKey: this.env.AI_GATEWAY_API_KEY, keyBaseUrl: this.env.AI_GATEWAY_BASE_URL };
  const content = new MatestableContentClient(fetch, this.env.MATIE_CONTENT_URL);
  const result = await runPersonalChatJob(db, job.id, this.env.CHAT_JOBS, { connection, content, storage:this.env.BUCKET ? avatarR2Storage(this.env.BUCKET) : undefined,
   onTasteChanged: () => this.state.waitUntil(db.all<{ owner_id: string }>({ sql: "SELECT owner_id FROM matie_personal_instance WHERE id='personal'" })
    .then(([instance]) => { if (instance) deferPersonalMaintenance({ db, userId: instance.owner_id, modelConnection: connection, defer: work => this.state.waitUntil(work) }); })),
  });
  if ("retryAfter" in result) await this.wakeAt(Date.now() + result.retryAfter * 1000);
 }
}

export default {
 async fetch(request: Request, env: ChatEnvironment) {
  if (request.method !== "POST" || new URL(request.url).pathname !== "/wake") return new Response(null, { status: 404 });
  const id = deliveryId(await request.json().catch(() => null));
  if (!id) return new Response(null, { status: 400 });
  await env.CHAT_JOBS.send({ id });
  return new Response(null, { status: 202 });
 },
 async queue(batch: MessageBatch<unknown>, env: ChatEnvironment) {
  const db = personalD1Database(env.DB);
  await Promise.all(batch.messages.map(async message => {
   const id = deliveryId(message.body);
   if (!id) { message.ack(); return; }
   try {
    const chat = await personalChatForJob(db, id);
    if (chat) {
     const conversation = env.CHAT_CONVERSATIONS.get(env.CHAT_CONVERSATIONS.idFromName(chat));
     const response = await conversation.fetch("https://personal-chat.internal/wake", { method: "POST", body: chat });
     if (!response.ok) throw new Error("The conversation could not schedule its reply.");
    }
    message.ack();
   } catch (error) {
    console.error("[matie-personal-chat] Delivery failed", { id, name: error instanceof Error ? error.name : "UnknownError" });
    message.retry({ delaySeconds: 30 });
   }
  }));
 },
 scheduled(_event: ScheduledController, env: ChatEnvironment) {
  return redeliverPersonalChatJobs(personalD1Database(env.DB), env.CHAT_JOBS);
 },
};
