import { tasteTimestampSchema } from "@matestable/matie-contracts/timestamps";
import type { PersonalXStatus } from "@matestable/matie-contracts/social";
import { z } from "zod";
import { ApiError } from "@matestable/matie-contracts/errors";
import { personalTasteFrameworks } from "./taste-frameworks.ts";
import { PersonalTasteStore, personalMemorySchema, type PersonalTasteSnapshot, type PersonalSource } from "./taste-store.ts";

const setupFormat = "matie-x-framework/1";
const postIdSchema = z.string().regex(/^\d{5,25}$/);
const setupFields = z.object({
	profileUrl: z.url().max(2048), framework: z.enum(["everyday-local", "curious-local", "craft-curious", "shared-table"]),
	access: z.enum(["available", "partial", "unavailable"]), reason: z.string().trim().min(1).max(1000),
	evidencePostIds: z.array(postIdSchema).max(12).default([]),
}).strict();
export const xSetupSchema = setupFields.extend({ version: z.number().int().positive().optional() })
 .refine(value => new Set(value.evidencePostIds).size === value.evidencePostIds.length, "Cite each original post once.");
export const xPostSchema = z.object({
	profileUrl: z.url().max(2048), postUrl: z.url().max(2048),
	intent: z.enum(["initial-setup", "user-shared"]), original: z.boolean(),
	text: z.string().trim().min(1).max(20_000), postedAt: tasteTimestampSchema.optional(),
	memories: z.array(personalMemorySchema.extend({ quote: z.string().trim().min(1).max(2000) })
		.refine(note => note.category !== "Editorial voice", "Keep Writing Voice separate from culinary Taste.")).max(24),
}).strict();

function xLocation(value: string, post: boolean) {
	const url = new URL(value);
	const match = post ? url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})(?:\/(?:photo|video)\/\d+)?\/?$/)
		: url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/);
	if (url.protocol !== "https:" || url.username || url.password || url.port || !["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"].includes(url.hostname)
		|| !match || ["home", "explore", "search", "settings", "intent", "i", "messages", "notifications", "compose"].includes(match[1].toLowerCase()))
		throw new ApiError(400, "TASTE_X_URL_INVALID", post ? "Use the original X post's link." : "Use the owner's X account link.");
	const handle = match[1].toLowerCase();
	return { handle, id: match[2], url: `https://x.com/${handle}${post ? `/status/${match[2]}` : ""}` };
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
	const result = schema.safeParse(input);
	if (!result.success) throw new ApiError(400, "TASTE_X_INPUT_INVALID", "Use the X account, actual source text and supported culinary fields.");
	return result.data;
}

type Setup = z.infer<typeof setupFields>;
type Observation = { setup: Setup; handle: string; version: number; source: PersonalSource };

function frameworkObservations(snapshot: PersonalTasteSnapshot): Observation[] {
 return snapshot.sources.filter(source => source.kind === "persona" && source.reference.startsWith("x-framework:")).flatMap(source => {
  try {
   const value = JSON.parse(source.text);
   if (value.format !== setupFormat) return [];
   const setup = setupFields.parse(value.setup), profile = xLocation(setup.profileUrl, false), version = value.version ?? 1;
   if (!Number.isSafeInteger(version) || version < 1 || new Set(setup.evidencePostIds).size !== setup.evidencePostIds.length ||
    source.reference !== `x-framework:${profile.handle}${version === 1 ? "" : `:${version}`}` || !source.url || xLocation(source.url, false).handle !== profile.handle) return [];
   return [{ setup: { ...setup, profileUrl: profile.url, evidencePostIds: [...setup.evidencePostIds].sort() }, handle: profile.handle, version, source }];
  } catch { return []; }
 });
}
function currentFrameworks(observations: Observation[]) {
 const latest = new Map<string, Observation>();
 for (const observation of observations) if (!latest.has(observation.handle) || latest.get(observation.handle)!.version < observation.version) latest.set(observation.handle, observation);
 return latest;
}
const sameSetup = (a: Setup, b: Setup) => a.profileUrl === b.profileUrl && a.framework === b.framework && a.access === b.access && a.reason === b.reason &&
 JSON.stringify(a.evidencePostIds) === JSON.stringify(b.evidencePostIds);
const changed = () => new ApiError(409, "TASTE_X_CHANGED", "The X starting framework changed. Read matie_x_status and pass its current version when updating; your original sources are kept.");

export function personalXStatus(snapshot: PersonalTasteSnapshot): PersonalXStatus {
 const posts = snapshot.sources.filter(source => {
  try { return source.kind === "x-post" && source.url && source.reference === `x-post:${xLocation(source.url, true).id}`; }
  catch { return false; }
 });
 const observations = frameworkObservations(snapshot), latest = currentFrameworks(observations);
 const completed = new Set(observations.filter(item => item.setup.access !== "unavailable").map(item => item.handle));
 const recent = (a: Observation, b: Observation) => b.source.created_at.localeCompare(a.source.created_at) || b.version - a.version || a.handle.localeCompare(b.handle);
 const view = (item: Observation) => ({ ...item.setup, framework: personalTasteFrameworks.find(framework => framework.id === item.setup.framework)!, version: item.version, createdAt: item.source.created_at });
 const history = observations.filter(item => item.source.id !== latest.get(item.handle)?.source.id).sort(recent);
 return { setups: [...latest.values()].sort(recent).slice(0, 5).map(item => ({ ...view(item), initialCaptureOpen: !completed.has(item.handle) })),
  totalSetups: latest.size, totalPosts: posts.length, history: history.slice(0, 12).map(view), totalHistory: history.length,
  recentPosts: posts.slice(-12).reverse().map(source => ({ id: source.reference.slice(7), url: source.url, title: source.title,
   judgments: snapshot.memories.filter(memory => memory.source_id === source.id && !memory.deleted_at).length, capturedAt: source.created_at })),
  automaticPolling: false as const };
}

export async function initializePersonalX(store: PersonalTasteStore, input: unknown) {
 const parsed = parse(xSetupSchema, input), profile = xLocation(parsed.profileUrl, false), snapshot = await store.read();
 const { version: expectedVersion, ...fields } = parsed;
 const setup = { ...fields, profileUrl: profile.url, evidencePostIds: [...fields.evidencePostIds].sort() };
 for (const id of setup.evidencePostIds) {
  const source = snapshot.sources.find(source => source.reference === `x-post:${id}` && source.kind === "x-post");
  if (!source?.url || source.direct !== 1 || xLocation(source.url, true).handle !== profile.handle)
   throw new ApiError(422, "TASTE_X_EVIDENCE_MISSING", "Capture the account's actual original culinary posts before using them to explain a framework match. Reposts are not owner testimony.");
 }
 if (setup.access === "unavailable" && setup.evidencePostIds.length)
  throw new ApiError(422, "TASTE_X_ACCESS_CONFLICT", "Unavailable account content cannot be cited as observed evidence.");
 const current = currentFrameworks(frameworkObservations(snapshot)).get(profile.handle);
 if (current && sameSetup(current.setup, setup)) return personalXStatus(snapshot);
 if (expectedVersion !== current?.version) throw changed();
 const version = (current?.version ?? 0) + 1, framework = personalTasteFrameworks.find(item => item.id === setup.framework)!;
 const reference = `x-framework:${profile.handle}${version === 1 ? "" : `:${version}`}`;
 const result = await store.remember({ reference, kind: "persona", title: `Starting framework: ${framework.name}`,
  url: profile.url, direct: false, text: JSON.stringify({ format: setupFormat, version, setup, framework }) }, [], snapshot.revision);
 const saved = currentFrameworks(frameworkObservations(result)).get(profile.handle);
 if (!saved || !sameSetup(saved.setup, setup)) throw changed();
 return personalXStatus(result);
}

function samePost(source: PersonalSource, post: z.infer<typeof xPostSchema>, url: string, direct: boolean) {
 return source.kind === "x-post" && source.url === url && source.text === post.text && Boolean(source.direct) === direct &&
  (!post.postedAt || Date.parse(source.occurred_at) === Date.parse(post.postedAt));
}
const changedPost = () => new ApiError(409, "TASTE_X_POST_CHANGED", "This post was captured with different source text or attribution. Its original evidence was kept. Inspect the saved source and use an explicit Taste correction instead of overwriting or replaying it.");

export async function learnPersonalXPost(store: PersonalTasteStore, input: unknown) {
 const post = parse(xPostSchema, input), profile = xLocation(post.profileUrl, false), location = xLocation(post.postUrl, true);
 const ownOriginal = post.original && location.handle === profile.handle;
 if (post.intent === "initial-setup" && !ownOriginal)
  throw new ApiError(422, "TASTE_X_AUTHOR_MISMATCH", "Initial Taste uses the supplied account's original posts. Reposts and other authors are not its personal statements.");
 if (post.memories.some(memory => !post.text.includes(memory.quote)))
  throw new ApiError(422, "TASTE_X_QUOTE_INVALID", "Each judgment needs an exact passage in the captured post.");
 if (!ownOriginal && post.memories.some(memory => memory.basis === "statement"))
  throw new ApiError(422, "TASTE_X_CONFIRMATION_REQUIRED", "Sharing another author's post does not confirm a personal preference. Keep interpretations tentative until the owner confirms them.");
 if (post.memories.some(memory => memory.basis === "statement" && !post.text.includes(memory.text)))
  throw new ApiError(422, "TASTE_EVIDENCE_INVALID", "A confirmed judgment must quote a direct source. Keep interpretations tentative.");
 const reference = `x-post:${location.id}`, before = await store.read(), previous = before.sources.find(source => source.reference === reference);
 if (previous) {
  if (!samePost(previous, post, location.url, ownOriginal)) throw changedPost();
  return { saved: true as const, capture: "already-captured" as const, sourceReference: reference, ...personalXStatus(before) };
 }
 if (post.intent === "initial-setup" && frameworkObservations(before).some(item => item.handle === profile.handle && item.setup.access !== "unavailable"))
  throw new ApiError(409, "TASTE_X_SETUP_COMPLETE", "Initial account capture is complete. Learn only posts the owner actively shares, using user-shared intent; do not resume timeline collection.");
 const snapshot = await store.remember({ reference, kind: "x-post", url: location.url,
  title: post.intent === "initial-setup" ? "X post read during setup" : "X post deliberately shared", text: post.text, direct: ownOriginal, occurredAt: post.postedAt },
  post.memories.map(({ quote, ...memory }) => memory), before.revision);
 const saved = snapshot.sources.find(source => source.reference === reference);
 if (!saved || !samePost(saved, post, location.url, ownOriginal)) throw changedPost();
 return { saved: true as const, capture: "created" as const, sourceReference: reference, ...personalXStatus(snapshot) };
}
