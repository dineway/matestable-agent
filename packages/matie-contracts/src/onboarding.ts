import { z } from "zod";
import { avatarPreset } from "./avatar-catalog.ts";
import { personalCharacterSchema } from "./personal-settings.ts";

export const firstMealQuestionSchema = z.object({ question: z.string().trim().min(1).max(1000) }).strict();
export const firstMealReceiptSchema = z.object({ id: z.uuid() }).strict();
export type FirstMealDraft = z.infer<typeof firstMealQuestionSchema> & z.infer<typeof firstMealReceiptSchema>;

export const onboardStages = ["matie", "playground", "account", "taste", "runtime", "import", "verify"] as const;
export const onboardLabels: Record<typeof onboardStages[number], string> = {
 matie: "Create your Matie", taste: "Your food preferences", playground: "Choose a Playground",
 account: "Connect your account", runtime: "Set up your Playground", import: "Connect your food preferences", verify: "Finish setup",
};
export const onboardStates = ["pending", "running", "waiting", "failed", "complete", "skipped"] as const;
export const onboardNotes = {
 "waiting-for-agent": "Your Agent will update this page as it works.",
 "working": "Your Agent is working on this step.",
 "owner-choice": "Continue in your Agent conversation to choose the next step.",
 "email-verification": "Enter the six-digit email code in your Agent conversation.",
 "connection-required": "Continue in your Agent conversation to finish connecting your Playground.",
 "import-check": "Your site accepted the transfer. Recheck the saved import before continuing.",
 "model-required": "Your preferences are saved on your site. Connect a model in Connections & models to continue.",
 "model-test": "Your preferences are saved and a model is configured. Send a message on your site and check that the reply saves.",
 "model-verified": "Your preferences and a model reply are saved. Your Agent can now check your Playground.",
 "paused": "Your progress is saved. Continue in your Agent conversation when you are ready.",
 "failed": "This step needs attention. Your Agent can retry without starting over.",
 "ready": "Your Matie is ready. See you in your Playground.",
} as const;
function onboardLink(kind: "chat" | "playground") {
 return z.url().max(2048).refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.username || url.password || url.hash) return false;
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) return false;
  if (!url.search) return true;
  const named = /^\/matie\/[^/]+\/$/.test(url.pathname);
  if (kind === "chat") return named && url.search === "?chat=1";
  return url.search === "?playground=1" || (named && url.search === "?playground=1&owner=1");
 }, { abort: true });
}
export const onboardDestinationSchema = onboardLink("playground");
const onboardChatUrlSchema = onboardLink("chat");
export const onboardPendingCityNumber = "???";
export const onboardCityNumberSchema = z.string().regex(/^[A-Z]{3,5}[0-9]{3,16}$/);
const presetId = z.string().max(100).regex(/^[a-z0-9-]+\/[a-z0-9-]+$/);
export const onboardProgressSchema = z.object({
 version: z.literal(1), runId: z.uuid(), sequence: z.number().int().min(0), name: z.string().trim().min(1).max(60),
 preset:presetId.optional(), existingTaste: z.literal(true).optional(),
 cityNumber: onboardCityNumberSchema.optional(),
 updatedAt: z.iso.datetime(), note: z.enum(Object.keys(onboardNotes) as [keyof typeof onboardNotes, ...Array<keyof typeof onboardNotes>]),
 stages: z.array(z.object({ id: z.enum(onboardStages), status: z.enum(onboardStates) }).strict()).length(onboardStages.length),
 destination: onboardDestinationSchema.optional(),
 custody: z.enum(["hosted","independent"]).optional(),
 chatUrl: onboardChatUrlSchema.optional(),
}).strict().superRefine((value, context) => {
 if (new Set(value.stages.map(stage => stage.id)).size !== onboardStages.length)
  context.addIssue({ code: "custom", message: "Each onboarding stage must appear exactly once." });
 if (value.destination && value.stages.some(stage => !["complete", "skipped"].includes(stage.status)))
  context.addIssue({ code: "custom", message: "Verify every required step before reporting a ready destination." });
});
export type OnboardProgress = z.infer<typeof onboardProgressSchema>;
export const onboardRelayPath = "/api/matie/onboard/live/";
export const onboardRelayProtocol = "matie-onboard-v1";
export const onboardRelayKeySchema = z.string().regex(/^[a-f0-9]{64}$/);
export const onboardEditSchema = z.object({
 id: z.uuid(), matieId: z.uuid(), name: z.string().trim().min(1).max(60),
 avatar: z.enum(["current", "shadebird"]),
 upload: z.object({
  mime: z.enum(["image/png", "image/webp"]),
  data: z.string().min(4).max(2_800_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
 }).strict().optional(),
}).strict();
const progressDeltaSchema = z.object({
 type:z.literal("update"), runId:z.uuid(), opId:z.uuid(), base:z.number().int().nonnegative(), sequence:z.number().int().positive(), updatedAt:z.iso.datetime(),
 stages:z.partialRecord(z.enum(onboardStages),z.enum(onboardStates)),
 changes:z.object({name:z.string().min(1).max(60).optional(), note:z.enum(Object.keys(onboardNotes) as [keyof typeof onboardNotes]).optional(),
  preset:presetId.nullable().optional(), existingTaste:z.literal(true).nullable().optional(), cityNumber:onboardCityNumberSchema.nullable().optional(), destination:onboardDestinationSchema.nullable().optional(),
  chatUrl:onboardChatUrlSchema.nullable().optional(),custody:z.enum(["hosted","independent"]).nullable().optional()}).strict(),
}).strict();
export type OnboardDelta = z.infer<typeof progressDeltaSchema>;
export function progressDelta(previous:OnboardProgress, next:OnboardProgress, opId:string):OnboardDelta {
 const stages = Object.fromEntries(next.stages.filter(row => previous.stages.find(old => old.id===row.id)?.status !== row.status).map(row => [row.id,row.status]));
 const changes = Object.fromEntries((["name","note","cityNumber","destination","chatUrl","custody","existingTaste","preset"] as const)
  .filter(field => previous[field] !== next[field]).map(field => [field,next[field] ?? null]));
 return progressDeltaSchema.parse({type:"update",runId:next.runId, opId,base:previous.sequence,sequence:next.sequence,updatedAt:next.updatedAt,stages,changes});
}
export function applyProgressDelta(previous:OnboardProgress, delta:OnboardDelta) {
 if (delta.runId!==previous.runId || previous.sequence!==delta.base || delta.sequence<=previous.sequence) return null;
 const changes = Object.fromEntries(Object.entries(delta.changes).map(([field,value])=>[field,value ?? undefined]));
 const result = onboardProgressSchema.safeParse({...previous,...changes,sequence:delta.sequence,updatedAt:delta.updatedAt,
  stages:previous.stages.map(row=>({...row,status:delta.stages[row.id] ?? row.status}))});
 return result.success ? result.data : null;
}
export const onboardRelayMessageSchema = z.discriminatedUnion("type", [
 progressDeltaSchema,
 z.object({ type: z.literal("sync") }).strict(),
 z.object({ type: z.literal("offline") }).strict(),
 z.object({ type: z.literal("progress"), progress: onboardProgressSchema }).strict(),
 z.object({ type: z.literal("edit"), edit: onboardEditSchema }).strict(),
 z.object({ type: z.literal("edited"), id: z.uuid(), saved: z.boolean() }).strict(),
]);
export function parseOnboardRelayMessage(data: unknown, allowUpload = false) {
 if (typeof data !== "string" || data.length > (allowUpload ? 2_801_024 : 8192)) return null;
 try {
  const parsed = onboardRelayMessageSchema.safeParse(JSON.parse(data));
  return parsed.success ? parsed.data : null;
 } catch { return null; }
}
export const onboardChoiceSchema = z.object({
 playground: z.enum(["official", "connected", "self-hosted"]), custody: z.enum(["hosted", "independent"]),
}).strict().refine(value => value.playground !== "self-hosted" || value.custody === "independent", "A self-hosted Site keeps independent Taste.");
export type OnboardChoice = z.infer<typeof onboardChoiceSchema>;
export function emptyOnboardProgress(runId: string, name = "Matie", now = new Date()): OnboardProgress {
 return onboardProgressSchema.parse({ version: 1, runId, sequence: 0, name, updatedAt: now.toISOString(), note: "waiting-for-agent",
  stages: onboardStages.map(id => ({ id, status: "pending" })) });
}
// A completion can arrive on a new device or after a cloud Agent skipped intermediate links.
const completedUpdate = z.object({
 runId:z.uuid(), opId:z.uuid(), sequence:z.number().int().positive(), updatedAt:z.iso.datetime(),
 name:z.string().trim().min(1).max(60), destination:onboardDestinationSchema,
 chatUrl:onboardChatUrlSchema.optional(), custody:z.enum(["hosted","independent"]).optional(),
 preset:presetId.optional(), existingTaste:z.literal(true).optional(), cityNumber:onboardCityNumberSchema.optional(), skipped:z.array(z.enum(onboardStages)).max(onboardStages.length)
}).strict();
export function onboardProgressUrl(origin: string, input: OnboardProgress, previous?: OnboardProgress) {
 const base = new URL(origin);
 if (base.href !== base.origin + "/" || !onboardDestinationSchema.safeParse(base.origin).success) throw new Error("Choose a canonical HTTPS origin or a local test origin.");
 const progress = onboardProgressSchema.parse(input), url = new URL("/matie/onboard/", base);
 const start = previous ?? emptyOnboardProgress(progress.runId);
 url.searchParams.set("run",progress.runId);
 if(progress.note==="ready" && progress.destination) {
  const {runId,sequence,updatedAt,name,destination,chatUrl,custody,cityNumber,existingTaste,preset}=progress;
  const update=completedUpdate.parse({runId,sequence,updatedAt,name,destination,chatUrl,custody,cityNumber,existingTaste,preset,opId:crypto.randomUUID(),skipped:progress.stages.filter(stage=>stage.status==="skipped").map(stage=>stage.id)});
  url.hash=new URLSearchParams({ready:JSON.stringify(update)}).toString();
 } else if (progress.sequence>start.sequence) {
  const update=progressDelta(start,progress,crypto.randomUUID());
  url.hash=new URLSearchParams({update:JSON.stringify(update)}).toString();
 }
 return url.href;
}
export function readOnboardUpdate(hash:string) {
 if(hash.length>8192) return null;
 try {
  const value=new URLSearchParams(hash.replace(/^#/,"")).get("update");
  const parsed=value && progressDeltaSchema.safeParse(JSON.parse(value));
  return parsed && parsed.success ? parsed.data : null;
 }catch{return null;}
}
export function readOnboardProgress(hash: string, previous?:OnboardProgress|null): OnboardProgress | null {
 if (hash.length > 8192) return null;
 const receipt=new URLSearchParams(hash.replace(/^#/,"")).get("ready");
 if(receipt){
  try {
   const {skipped,opId,...fields}=completedUpdate.parse(JSON.parse(receipt));
   return onboardProgressSchema.parse({...fields,version:1,note:"ready",stages:onboardStages.map(id=>({id,status:skipped.includes(id)?"skipped":"complete"}))});
  }catch{return null;}
 }
 const delta=readOnboardUpdate(hash);
 if(delta) return applyProgressDelta(previous && delta.base===previous.sequence ? previous : emptyOnboardProgress(delta.runId),delta);
 try { const raw = new URLSearchParams(hash.replace(/^#/, "")).get("onboard"); if (!raw) return null;
  const parsed = onboardProgressSchema.safeParse(JSON.parse(raw)); return parsed.success ? parsed.data : null;
 } catch { return null; }
}

export const onboardRuntimeStatusSchema = z.object({
 instanceId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
 name: z.string().min(1).max(60), character: personalCharacterSchema, revision: z.number().int().min(1), writable: z.boolean(), modelKeyAvailable: z.boolean(), modelVerified: z.boolean(),
 imported: z.object({ transferId: z.string().min(1).max(160), digest: z.string().regex(/^[a-f0-9]{64}$/), destination: z.string(), active: z.boolean() }).nullable(),
}).strict();

export const onboardAccountStartSchema = z.object({ preparationId: z.uuid(), keyDigest: z.string().regex(/^[a-f0-9]{64}$/), email: z.string().max(254).optional(), method: z.enum(["email", "x"]).optional(), city: z.string().regex(/^[a-z0-9][a-z0-9-]{1,99}$/) }).strict()
 .refine(value => value.method === "x" || Boolean(value.email), "Provide an address for email sign-in.");

const answer = z.string().trim().min(1).max(500);
const answers = z.array(answer).max(4).default([]);
const cuisinesAndDrinks = z.object({
 field: z.enum(["cuisines:cuisines", "cuisines:dishes", "cuisines:coffee", "cuisines:drinks", "cuisines:pairings"]),
 text: answer,
}).strict();
export const firstTasteInput = z.object({
  evidence: z.array(answer).max(5).default([]),
  occasions: answers,
  flavours: answers,
  craft: answers,
  cuisinesAndDrinks: z.array(cuisinesAndDrinks).max(4).default([]),
  limits: z.array(answer).max(3).default([]),
  exploreNext: answers,
  boundaries: z.string().trim().max(1000).default(""),
 }).strict();

export function firstTasteNotes(taste: z.infer<typeof firstTasteInput>) {
 return [
  ...[...new Set(taste.occasions)].map(text => ({ category: "Dining occasions", fieldKey: "occasions:rules", text, basis: "statement" as const })),
  ...[...new Set(taste.flavours)].map(text => ({ category: "Food & flavour", text, basis: "statement" as const })),
  ...[...new Set(taste.craft)].map(text => ({ category: "Ingredients & techniques", fieldKey: "craft:understanding", text, basis: "statement" as const })),
  ...[...new Map(taste.cuisinesAndDrinks.map(entry => [entry.field + "\n" + entry.text, entry])).values()].map(({ field, text }) => ({
   category: "Cuisines & drinks", fieldKey: field, text, basis: "statement" as const,
  })),
  ...[...new Set(taste.exploreNext)].map(text => ({ category: "Exploration goals", fieldKey: "exploration:goals", text, basis: "statement" as const })),
  ...[...new Set(taste.limits)].map(text => ({ category: "Dietary boundaries", fieldKey: "constraints:judgments", text, basis: "statement" as const })),
  ...(taste.boundaries ? [{ category: "Dietary boundaries", text: taste.boundaries, basis: "statement" as const, fieldKey: "constraints:dietary" }] : []),
 ];
}

// Only the owner-approved profile crosses into a new private Playground.
export const independentHandoffSchema = z.object({
 format: z.literal("matie-agent/1"),
 runId: z.uuid(),
 name: z.string().trim().min(1).max(60),
 city: z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/),
 avatar: z.string().max(100).refine(id => Boolean(avatarPreset(id))),
 choice: z.object({ playground: z.literal("self-hosted"), custody: z.literal("independent") }).strict(),
 taste: firstTasteInput,
}).strict();

export const playgroundReceiptSchema = z.object({
 runId: z.uuid(),
 name: z.string(),
 avatar: z.string(),
 city: z.string(),
 memoryCount: z.number().int().nonnegative(),
 playgroundReady: z.literal(true),
 modelKeyAvailable: z.boolean(),
}).strict();

// Snapshot of public catalogue names only. Live coordinates are required before a trip.
export const fallbackCities = [
 {"id": "adelaide", "name": "Adelaide", "region": "South Australia", "country": "Australia"},
 {"id": "bali", "name": "Bali", "region": "Bali", "country": "Indonesia"},
 {"id": "bangkok", "name": "Bangkok", "region": "Bangkok", "country": "Thailand"},
 {"id": "brisbane", "name": "Brisbane", "region": "Queensland", "country": "Australia"},
 {"id": "canberra", "name": "Canberra", "region": "Australian Capital Territory", "country": "Australia"},
 {"id": "christchurch", "name": "Christchurch", "region": "Christchurch", "country": "New Zealand"},
 {"id": "gold-coast", "name": "Gold Coast", "region": "Queensland", "country": "Australia"},
 {"id": "hobart", "name": "Hobart", "region": "Tasmania", "country": "Australia"},
 {"id": "melbourne", "name": "Melbourne", "region": "Victoria", "country": "Australia"},
 {"id": "perth", "name": "Perth", "region": "Western Australia", "country": "Australia"},
 {"id": "queenstown", "name": "Queenstown", "region": "Otago", "country": "New Zealand"},
 {"id": "singapore", "name": "Singapore", "region": "Singapore", "country": "Singapore"},
 {"id": "sydney", "name": "Sydney", "region": "New South Wales", "country": "Australia"},
 {"id": "tokyo", "name": "Tokyo", "region": "Tokyo", "country": "Japan"},
 {"id": "wanaka", "name": "Wanaka", "region": "Otago", "country": "New Zealand"},
 {"id": "wellington", "name": "Wellington", "region": "Wellington", "country": "New Zealand"},
] as const;
