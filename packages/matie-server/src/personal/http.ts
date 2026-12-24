import { savedVenues } from "./saved-venues.js";
import { changeChatPreference } from "./chat-preferences.js";
import { availableModels, testModel } from "./model-checks.ts";
import { personalFirstMeal } from "./first-meal.ts";
import { PersonalClientKeys, personalClientOwner, personalClientKeysAvailable } from "./client-keys.ts";
import { PersonalHostedChatGrants, hostedChatGrantsAvailable, personalHostedChat } from "./hosted-chat.ts";
import { takeawayQuery } from "@matestable/matie-contracts/content";
import { createHash } from "node:crypto";
import { personalPetIdentity } from "../avatar/pet.ts";
import { readTasteStartingPoint } from "../taste/framework.ts";
import { PersonalTranscripts, transcriptsAvailable } from "./transcripts.ts";
import { MAX_TASTE_ASSET_ARCHIVE_BYTES } from "@matestable/matie-contracts/avatar-archive";
import { PersonalConsolidation, consolidationAvailable } from "./consolidation.ts";
import { ApiError } from "@matestable/matie-contracts/errors";
import { contentInputs } from "@matestable/matie-contracts/content";
import { chatFilesAvailable, discardUploads, uploadChatFile } from "./chat-files.js";
import { boundedBody, boundedJson, isJsonRequest } from "../http/body.ts";
import { tasteCabinets } from "@matestable/matie-contracts/taste-cabinets";
import { PersonalTasteStore, personalPublicTaste, personalTasteDocument, personalTasteOwner } from "./taste-store.ts";
import { PersonalSettingsStore } from "./settings.ts";
import { PersonalTasteTransfer } from "./taste-transfer.ts";
import { supportedTasteArchiveVersion, tasteArchiveVersions, defaultTasteArchiveVersion } from "./taste-archive.ts";
import type { PersonalDatabase } from "./database.ts";
import { PersonalChatStore } from "./chat-store.ts";
import { PersonalChatContext, chatContinuityAvailable } from "./chat-context.ts";
import { searchPersonalChat } from "./chat-search.ts";
import { personalChat } from "./chat.ts";
import type { ModelConnection, PersonalTextModel } from "./model.ts";
import { MatestableContentClient } from "../content/client.ts";
import { personalXStatus } from "./x-learning.ts";
import { PersonalMaintenance, PersonalTasteMaintenance, deferPersonalMaintenance, resumePersonalMaintenance, maintenanceRunSchema } from "./maintenance.ts";
import { PersonalMaintenanceKeys, maintenanceOwner } from "./maintenance-keys.ts";
import { PersonalGame, personalGameAvailable, type GamePlanner } from "./game.ts";
import { personalGameSources } from "./game-sources.ts";
import { personalTakeaway, personalTakeawayAvailable } from "./takeaway.ts";
import { takeawayShopIds } from "../travel/takeaway.ts";
import { PersonalTravelSchedule } from "./travel-schedule.ts";
import type { TravelPlan } from "@matestable/matie-contracts/travel/types";
import type { PersonalGameConfig } from "@matestable/matie-contracts/travel/personal-game";
import { PersonalGameMedia, personalGameMediaAvailable, type PersonalGameMediaOptions } from "./game-media.ts";
import { PersonalModelRunner, modelRunnerAvailable } from "./model-runner.ts";
import { PersonalChatJobs, type ChatJobQueue } from "./chat-jobs.ts";
import { chatReadingPosition, saveChatReadingPosition } from "../chat/reading.ts";
import { personalBranchWrite, touchPersonalBranch, branchConflict } from "../chat/branches.js";
import { questionBranchSchema, chatSeenInput, personalChatAction } from "@matestable/matie-contracts/chat";

import { PersonalAvatars, personalAvatarsAvailable, type PersonalAvatarOptions } from "../avatar/personal.ts";
import { personalAvatarIllustration } from "../avatar/illustration.ts";
import { MAX_AVATAR_BYTES } from "../avatar/validation.ts";

export interface PersonalRequestContext {
	avatars?: PersonalAvatarOptions;
	basePath?: string;
	db: PersonalDatabase;
	userId: string | null;
	setupAllowed: boolean;
	agentSetupAllowed?: boolean;
	deploymentPreset?: string;
	modelKeyAvailable: boolean;
	modelConnection?: ModelConnection;
	model?: PersonalTextModel;
	content?: MatestableContentClient;
	defer?: (work: Promise<unknown>) => void;
	chatQueue?: ChatJobQueue;
	game?: { planner?: GamePlanner; validate?: (plan: TravelPlan) => Promise<void>; now?: () => Date; fetch?: typeof fetch; initialConfig?: PersonalGameConfig; media?: PersonalGameMediaOptions };
}
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Matie-API-Version": "1" };
function historyChoice(value: unknown) {
 if (value === undefined) return false;
 if (typeof value !== "boolean") throw new ApiError(400, "TASTE_HISTORY_CHOICE_INVALID", "Choose explicitly whether to include private conversations.");
 return value;
}
function decodedRewardId(value: string) {
 try { return decodeURIComponent(value); }
 catch { throw new ApiError(400, "MATIE_MEDIA_ID_INVALID", "Choose a saved travel keepsake."); }
}

function operation(request: Request, context: PersonalRequestContext) {
	const base = (context.basePath ?? "/api/personal").replace(/\/$/, "");
	if (!/^\/[a-zA-Z0-9/_-]+$/.test(base)) throw new Error("Configure an absolute Matie API base path.");
	const pathname = new URL(request.url).pathname;
	return pathname.startsWith(`${base}/`) ? pathname.slice(base.length + 1).replace(/\/$/, "") : "";
}

export async function personalRequest(request: Request, context: PersonalRequestContext) {
	const path = operation(request, context);
	if (path.startsWith("hosted-chat/")) {
		try {
			const url = new URL(request.url);
			if (request.headers.has("Matie-API-Version") && request.headers.get("Matie-API-Version") !== "1") throw new ApiError(426, "MATIE_API_VERSION_UNSUPPORTED", "Connect a compatible hosted chat client.");
			if (request.headers.has("origin") && request.headers.get("origin") !== url.origin) throw new ApiError(403, "MATIE_ORIGIN_INVALID", "Open your personal Matie to make this change.");
			if (!await hostedChatGrantsAvailable(context.db)) throw new ApiError(426, "MATIE_HOSTED_GRANT_MIGRATION_REQUIRED", "Update this personal Site to enable hosted chat.");
			const op = path.slice("hosted-chat/".length);
			if (op === "status" && request.method === "GET" || (op === "context" || op === "apply") && request.method === "POST") {
				const input = request.method === "POST" ? await boundedJson(request, 70000) : null;
				return Response.json(await personalHostedChat(context.db, url.origin, request.headers.get("Matie-Hosted-Chat-Grant") ?? "", op, input, context.userId), { headers });
			}
			if (!context.userId || request.headers.has("Matie-Client-Key") || request.headers.has("Matie-Hosted-Chat-Grant")) throw new ApiError(403, "MATIE_OWNER_REQUIRED", "Sign in as the personal Site owner to manage its hosted chat grants.");
			await personalTasteOwner(context.db, context.userId);
			const grants = new PersonalHostedChatGrants(context.db, context.userId);
			if (op === "grants" && request.method === "GET") return Response.json({ grants: await grants.list() }, { headers });
			if (op === "grants" && request.method === "POST") return Response.json(await grants.create(), { headers });
			if (op === "revoke" && request.method === "POST") return Response.json(await grants.revoke(String((await boundedJson(request, 1024))?.id ?? "")), { headers });
			throw new ApiError(404, "MATIE_HOSTED_OPERATION_UNKNOWN", "Choose a hosted chat connection operation.");
		} catch (error) {
			if (error instanceof ApiError) return Response.json({ error: error.code, message: error.message }, { status: error.status, headers });
			throw error;
		}
	}
	try { context = { ...context, userId: await personalClientOwner(context.db, request, context.userId, operation(request, context)) }; }
	catch (error) { if (error instanceof ApiError) return Response.json({ error: error.code, message: error.message }, { status: error.status, headers }); throw error; }
	const response = await handlePersonalRequest(request, context);
	if (response.ok && request.method === "POST") {
		const path = operation(request, context);
		if (path === "settings/test") deferPersonalMaintenance(context, "verified");
		else if (/^(setup|settings(?:\/model)?|memories|taste\/[^/]+(?:\/[^/]+)?|transfer\/(activate|recover))$/.test(path)) deferPersonalMaintenance(context);
	}
	return response;
}

async function handlePersonalRequest(request: Request, context: PersonalRequestContext) {
	const url = new URL(request.url), path = operation(request, context);
	const post = request.method === "POST", json = (value: unknown, status = 200) => Response.json(value, { status, headers });
	try {
		if (request.method !== "GET" && !post) return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });
		if (request.headers.has("Matie-API-Version") && request.headers.get("Matie-API-Version") !== "1")
			throw new ApiError(426, "MATIE_API_VERSION_UNSUPPORTED", "This client requires an unsupported Matie API version. Update the client or connect a compatible server.");
		if (path === "capabilities" && !post) {
			if (url.searchParams.get("scope") === "playground") {
				const [travel, media] = await Promise.all([personalGameAvailable(context.db), personalGameMediaAvailable(context.db)]);
				return json({ apiVersion: "1", capabilities: [...(travel ? ["local-travel"] : []), ...(media ? ["game-media"] : [])] });
			}
			const [originalsAvailable, travel, takeaway, clientKeys, grants, consolidation, continuity, avatars, media, runner] = await Promise.all([
				transcriptsAvailable(context.db), personalGameAvailable(context.db), personalTakeawayAvailable(context.db),
				personalClientKeysAvailable(context.db), hostedChatGrantsAvailable(context.db), consolidationAvailable(context.db),
				chatContinuityAvailable(context.db), personalAvatarsAvailable(context.db), personalGameMediaAvailable(context.db), modelRunnerAvailable(context.db),
			]);
			return json({ apiVersion: "1", archiveVersions: tasteArchiveVersions.filter(version => version < 6 || originalsAvailable), defaultArchiveVersion: defaultTasteArchiveVersion, capabilities: [
				...(clientKeys ? ["agent-client-keys", "agent-onboarding"] : []), ...(grants ? ["hosted-chat-grants"] : []),
				"taste", "inline-taste", "model-reasoning", "model-checks", "chat", "chat-search", ...(originalsAvailable ? ["original-transcripts"] : []), ...(consolidation ? ["private-consolidation"] : []), ...(continuity ? ["chat-context"] : []),
				"jtbd", "maintenance", "transfer", "x-learning", ...(avatars ? ["avatars", "codex-pet"] : []),
				...(travel ? ["local-travel"] : []), ...(travel && takeaway ? ["local-takeaway"] : []), ...(media ? ["game-media"] : []), ...(runner ? ["codex-runner"] : []),
			] });
		}
		if (post && request.headers.has("origin") && request.headers.get("origin") !== url.origin) throw new ApiError(403, "MATIE_ORIGIN_INVALID", "Open your personal Matie to make this change.");
		if (path.startsWith("codex/")) {
			const runner = new PersonalModelRunner(context.db, context.userId,{storage:context.avatars?.storage ?? context.game?.media?.storage}), token = request.headers.get("Matie-Runner-Key") ?? "";
			if (path === "codex/status" && !post) return json(await runner.status());
			if (!post) throw new ApiError(405, "MATIE_RUNNER_METHOD_INVALID", "Use a POST request for this model-connection operation.");
			if (!isJsonRequest(request)) throw new ApiError(415, "MATIE_JSON_REQUIRED", "Send a JSON request.");
			const input = await boundedJson(request, 400_000);
			if (path === "codex/pair/start") return json(await runner.startPair(input));
			if (path === "codex/pair/poll") return json(await runner.pollPair(input));
			if (path === "codex/pair/decide") return json(await runner.decidePair(input));
			if (path === "codex/revoke") return json(await runner.revoke(String(input.id ?? "")));
			if (path === "codex/runner/pulse") return json(await runner.pulse(token, input));
			if (path === "codex/runner/claim") {
				const wait = request.headers.get("Prefer") === "wait=4";
				return json(await runner.claim(token, input, wait ? request.signal : undefined));
			}
			if (path === "codex/runner/publish") return json(await runner.publish(token, input));
			throw new ApiError(404, "MATIE_RUNNER_OPERATION_UNKNOWN", "Choose a documented model-connection operation.");
		}
		if (path === "travel/showcase" && !post) return json(await new PersonalGame(context.db, "", context.game?.now).showcase({ cursor: url.searchParams.get("cursor"), kind: url.searchParams.get("kind") }));
		if (path === "status" && !post) {
			const [instance] = await context.db.all<{ owner_id: string }>({ sql: "SELECT owner_id FROM matie_personal_instance WHERE id='personal'" });
			return json({ initialized: Boolean(instance), owner: Boolean(instance && instance.owner_id === context.userId), signedIn: Boolean(context.userId), setupAvailable: !instance && context.setupAllowed });
		}
		if (path === "maintenance/status" && !post || path === "maintenance/run" && post) {
			const owner = await maintenanceOwner(context.db, request, context.userId);
			const maintenance = new PersonalTasteMaintenance(context.db, owner, { connection: context.modelConnection, model: context.model });
			if (!post) return json(await maintenance.status());
			if (!isJsonRequest(request)) throw new ApiError(415, "MATIE_JSON_REQUIRED", "Send a JSON request.");
			const input = maintenanceRunSchema.safeParse(await boundedJson(request, 1000));
			if (!input.success) throw new ApiError(400, "MATIE_MAINTENANCE_INPUT_INVALID", "Run one to four bounded maintenance steps.");
			return json(await maintenance.run({ ...input.data, signal: request.signal }));
		}
		const avatarOptions = { deploymentPreset: context.deploymentPreset, storage: context.avatars?.storage ?? context.game?.media?.storage, ...context.avatars, basePath: context.basePath };
		const avatarFile = /^avatar-file\/([a-f0-9-]+)$/.exec(path);
		if (avatarFile && !post) {
			const [instance] = await context.db.all<{ owner_id: string }>({ sql: "SELECT owner_id FROM matie_personal_instance WHERE id='personal'" });
			const visitor = !context.userId || instance?.owner_id !== context.userId;
			const image = await new PersonalAvatars(context.db, context.userId ?? "", avatarOptions).image(avatarFile[1], visitor);
			return new Response(new Uint8Array(image.bytes).buffer, { headers: { ...headers, "Content-Type": image.mime, "Content-Disposition": "inline; filename=matie-avatar.png" } });
		}
		if (!context.userId) throw new ApiError(401, "MATIE_SIGN_IN_REQUIRED", "Sign in with ChatGPT to use your private Matie.");
		const store = new PersonalTasteStore(context.db, context.userId), settings = new PersonalSettingsStore(context.db, context.userId);
		const transfer = new PersonalTasteTransfer(context.db, context.userId, url.origin, avatarOptions);
  if (path === "state" && !post && url.searchParams.get("scope") === "playground") {
   const workspace=await settings.workspace();
   const address = context.modelConnection?.keyBaseUrl?.replace(/\/+$/,"");
   return json({ ...workspace,draftScope:context.userId,modelKeyAvailable:context.modelKeyAvailable,
    ...(context.chatQueue && { backgroundChat:true }),
    ...(context.modelKeyAvailable && context.modelConnection && {modelKeyMatches:Boolean(address && address===workspace.settings.model.baseUrl.replace(/\/+$/,""))}) });
  }
		// These reads verify the owner inside the game before reading any personal state.
		if (path === "travel/state" && !post)
			return json(await new PersonalGame(context.db, context.userId, context.game?.now, context.game?.initialConfig, context.basePath).state());
		if (path === "travel/takeaway-game" && !post)
			return json(await personalTakeaway(context.db, context.userId, undefined, { ...context.game, content: context.content, signal: request.signal }));
		// A direct send checks ownership with the settings, Taste and turn reads
		// before it can load any sources or dispatch the selected model.
		if (path !== "setup" && !(post && path === "chat")) await personalTasteOwner(context.db, context.userId);
		const avatars = new PersonalAvatars(context.db, context.userId, avatarOptions);
		if (path === "avatars" && !post) return json(await avatars.list());
		if (path === "pet" && !post) return json(personalPetIdentity((await settings.read()).character, url.origin));
		if (path === "avatar" && !post) return json(await avatars.state());
		if (post && (path === "chat/attachments" || path === "chat/attachments/discard")) {
   if (!avatarOptions.storage || !await chatFilesAvailable(context.db))
    throw new ApiError(503,"MATIE_CHAT_STORAGE_REQUIRED","Connect private file storage and update the Site before adding attachments.");
   if (path === "chat/attachments") return json(await uploadChatFile(request,context.db,avatarOptions.storage),201);
   const body = await boundedJson(request,200);
   if (typeof body.id !== "string" || !/^[a-f0-9-]{36}$/.test(body.id)) throw new ApiError(400,"MATIE_CHAT_FILE_INVALID","Choose an uploaded file.");
   await discardUploads(context.db,avatarOptions.storage,body.id);
   return json({removed:true});
  }
  if (path === "avatar-upload" && post) {
			const type = request.headers.get("Content-Type") ?? "";
			if (!type.startsWith("multipart/form-data;")) throw new ApiError(415, "INVALID_AVATAR_UPLOAD", "Choose a PNG or WebP spritesheet.");
			const bytes = await boundedBody(request, MAX_AVATAR_BYTES + 65536);
			const form = await new Request(url, { method: "POST", headers: { "Content-Type": type }, body: bytes }).formData();
			const file = form.get("image");
			if (!(file instanceof File) || !file.size || file.size > MAX_AVATAR_BYTES) throw new ApiError(400, "INVALID_AVATAR_SIZE", "Choose a spritesheet up to 10 MB.");
			return json(await avatars.upload(file), 201);
		}
		if (post && !isJsonRequest(request)) throw new ApiError(415, "MATIE_JSON_REQUIRED", "Send a JSON request.");
		const input = post ? await boundedJson(request, path === "transfer/restore" ? MAX_TASTE_ASSET_ARCHIVE_BYTES + 1000 : 70_000) : {};
		if (path === "onboarding/first-meal") return json(await personalFirstMeal(context.db, context.userId, request, input));
		if (path === "avatar" && post) return json(await avatars.choose(input));
		if (path === "avatar/cancel" && post) return json(await avatars.cancelIllustration());
		if (path === "avatar/create" && post) {
			const config = await new PersonalGameMedia(context.db, context.userId, context.game?.media).settings();
			const model = context.avatars?.illustrate ?? personalAvatarIllustration(config.image, context.game?.media?.imageConnection ?? {});
			const captured = await avatars.prepareIllustration(input), work = avatars.finishIllustration(captured, model);
			if (context.defer) context.defer(work); else await work;
			return json(await avatars.state());
		}
		if (path.startsWith("travel/")) {
			if (path === "travel/schedule") {
				const schedule = new PersonalTravelSchedule(context.db, context.userId);
				return json(post ? await schedule.save(input) : await schedule.status());
			}
			const game = new PersonalGame(context.db, context.userId, context.game?.now, context.game?.initialConfig, context.basePath);
			const media = new PersonalGameMedia(context.db, context.userId, { connection: context.modelConnection, model: context.model, ...context.game?.media,
				images: { ...context.game?.media?.images, localAsset: async (path, signal) => {
					const prefix = `${(context.basePath ?? "/api/personal").replace(/\/$/, "")}/avatar-file/`;
					if (path.startsWith(prefix)) return (await avatars.image(path.slice(prefix.length))).bytes;
					if (context.game?.media?.images?.localAsset) return context.game.media.images.localAsset(path, signal);
					throw new ApiError(422, "MATIE_IMAGE_REFERENCE_UNAVAILABLE", "This local image is unavailable. Choose an avatar from your Site's library.");
				} },
			});
			if (path === "travel/media/status" && !post) return json(await media.status());
			if (path === "travel/media/settings") return json(post ? await media.configure(input) : await media.settings());
			if (path === "travel/media/run" && post) return json(await media.run(input, request.signal));
			const image = /^travel\/media\/([^/]+)$/.exec(path), retry = /^travel\/rewards\/([^/]+)\/retry$/.exec(path);
			if (image && !post) {
				const file = await media.image(decodedRewardId(image[1]));
				return new Response(new Uint8Array(file.bytes).buffer, { headers: { ...headers, "Content-Type": file.mime, "Content-Disposition": "inline; filename=matie-travel.png" } });
			}
			if (retry && post) return json(await media.run({ id: decodedRewardId(retry[1]), retry: true }, request.signal));
			if (path === "travel/takeaway-game" && post)
				return json(await personalTakeaway(context.db, context.userId, input, { ...context.game, content: context.content, signal: request.signal }));
			if (path === "travel/takeaway" && !post)
				return json(await (context.content ?? new MatestableContentClient()).call("matie_takeaway_menu", takeawayQuery(url), request.signal));
			if (path === "travel/config") return json(post ? await game.configure(input) : (await game.state()).config);
			if (path === "travel/open" && post) return json(await game.open());
			if (path === "travel/cities" && !post) return json(await (context.content ?? new MatestableContentClient()).call("matie_cities", {}, request.signal));
			if (path === "travel/start" && post || path === "travel/options" || path === "travel/takeaway-route" && !post) {
    const sources = personalGameSources(context.db, context.userId, { content: context.content, signal: request.signal, now: context.game?.now,
     fetch: context.game?.fetch, cachePlaces: true, checkBudget: true, photosAvailable: () => media.photosAvailable() });
    if (path === "travel/takeaway-route") return json(await sources.takeaway(takeawayShopIds(url)));
    if (path === "travel/options") return json(await sources.ranges(await game.packingOptions(), post ? input : { theme: url.searchParams.get("theme") ?? "ordinary" }));
				const started = await game.start(input, context.game?.planner ?? sources.prepare, context.game?.planner ? context.game.validate : sources.validate);
				return json({ ...started, state: await game.state() });
			}
			if (path === "travel/rewards" && !post) { await game.settle(); return json(await game.rewards({ cursor: url.searchParams.get("cursor"), kind: url.searchParams.get("kind") })); }
			const trip = /^travel\/trips\/([a-f0-9-]{36})(\/diary)?$/.exec(path);
			if (trip && !post) { await game.settle(); return json(trip[2] ? await game.diary(trip[1]) : await game.trip(trip[1])); }
		}
		if (path === "setup" && post) {
			if (!context.setupAllowed) throw new ApiError(403, "MATIE_SETUP_UNAVAILABLE", "Ask the creation skill to finish setting up your private Site.");
			await store.initialize();
			return json({ ready: true });
		}
		if ((path === "onboarding/status" || path === "onboarding/registration") && !post) {
			const snapshot = await store.read(), settings = await new PersonalSettingsStore(context.db, context.userId).read();
			const [transfer] = await context.db.all<{ id: string; digest: string; destination: string; state: string; created_at: string }>({ sql: "SELECT id,digest,destination,state,created_at FROM matie_personal_transfers WHERE direction='inbound' ORDER BY created_at DESC LIMIT 1" });
			const [verifiedReply] = await context.db.all({ sql: "SELECT id FROM matie_personal_turns WHERE status='completed' AND length(trim(reply))>0 AND imported_from IS NULL AND model=? AND model_mode=? AND created_at>=? LIMIT 1", values: [settings.model.model, settings.model.mode, transfer?.created_at ?? ""] });
   return json({ instanceId: createHash("sha256").update(url.origin + ":" + context.userId).digest("hex"), modelVerified: Boolean(verifiedReply), name: settings.character.name, character: path === "onboarding/registration" ? {name:settings.character.name,avatar:settings.character.avatar} : settings.character, revision: snapshot.revision, writable: snapshot.writable, modelKeyAvailable: context.modelKeyAvailable,
				imported: transfer ? { transferId: transfer.id, digest: transfer.digest, destination: transfer.destination, active: transfer.state === "activated" } : null });
		}
		if (path === "state" && !post) {
			const snapshot = await store.read();
			return json({ revision: snapshot.revision, writable: snapshot.writable, draftScope: context.userId,
				cabinets: [...tasteCabinets, ...snapshot.cabinets.map(cabinet => ({ ...cabinet, description: "Your own area of culinary understanding." }))],
				memories: snapshot.memories.filter(memory => !memory.deleted_at), publicTaste: personalPublicTaste(snapshot),
				publicEdits: JSON.parse(snapshot.profile.edits_json), settings: await settings.read(), modelKeyAvailable: context.modelKeyAvailable });
		}
		if (path === "taste") {
			if (post) await new PersonalTasteMaintenance(context.db, context.userId, { connection: context.modelConnection, model: context.model })
				.run({ retry: input.retry === true, signal: request.signal });
			const snapshot = await store.read();
			const panel = !post && url.searchParams.get("scope") === "playground";
			let status = panel ? await new PersonalTasteMaintenance(context.db, context.userId).status(snapshot)
				: await new PersonalMaintenance(context.db, context.userId).status(snapshot);
			// Resume unfinished batches on an owner visit, never on a status poll or a client key read.
			if (panel && snapshot.writable && !request.headers.has("Matie-Client-Key")) status = await resumePersonalMaintenance(context, status);
			const projection = status.tasks?.find(task => task.task === "public-taste") ?? status;
			const memories = snapshot.memories.filter(memory => !memory.deleted_at);
			return json({ publicTaste: personalPublicTaste(snapshot), cabinets: snapshot.cabinets,
				memories: panel ? memories.map(({ id, category, cabinet_id, basis }) => ({ id, category, cabinet_id, basis })) : memories,
				...(panel && { workspace: {
					status, x: personalXStatus(snapshot),
					connections: snapshot.consolidation ? await new PersonalConsolidation(context.db, context.userId).view({ offset: Number(url.searchParams.get("offset") ?? 0) }, snapshot) : null,
				} }),
				startingPoint: readTasteStartingPoint(snapshot.sources, snapshot.memories),
				pending: projection.state === "running" || projection.state === "pending", error: projection.error?.message ?? null });
		}
		if ((path === "document" || path === "taste/document") && !post) return json(personalTasteDocument(await store.read(), url.searchParams.get("cabinet") ?? "flavour"));
		if (path === "x" && !post) return json(personalXStatus(await store.read()));
		if (path === "maintenance/keys") {
			const keys = new PersonalMaintenanceKeys(context.db, context.userId);
			return json(post ? await keys.create(input.label) : { keys: await keys.list() });
		}
		if (path === "maintenance/revoke" && post) { await new PersonalMaintenanceKeys(context.db, context.userId).revoke(String(input.id ?? "")); return json({ revoked: true }); }
		if (path === "connections/keys") { const keys = new PersonalClientKeys(context.db, context.userId); return json(post ? await keys.create(input) : { keys: await keys.list() }); }
		if (path === "connections/keys/revoke" && post) return json(await new PersonalClientKeys(context.db, context.userId).revoke(String(input.id ?? "")));
		if (path === "settings") return json(post ? await settings.save(input) : await settings.read());
		if (post && (path === "settings/models" || path === "settings/test")) {
			if (request.headers.has("Matie-Client-Key")) throw new ApiError(403, "MATIE_OWNER_REQUIRED", "Use the owner settings panel to test model access.");
			return json(path === "settings/models"
				? await availableModels(input, context.modelConnection ?? {}, request.signal)
				: await testModel(input, settings, context.db, context.userId, context.modelConnection ?? {}, request.signal));
		}
		if (path === "settings/model" && post) return json(await settings.saveModel(input));
  if (post && path === "chat/preferences") return json(await changeChatPreference(context.db, context.userId, input));
  if (post && path === "chat/branch") {
   const parsed = questionBranchSchema.safeParse(input.command);
   if (!parsed.success || parsed.data.action !== "select") throw new ApiError(400,"MATIE_BRANCH_INVALID","Choose an existing question version.");
   const chat = String(input.chatId ?? "");
   const { statements, guard } = await personalBranchWrite(context.db,context.userId,chat,parsed.data);
   if (!(await context.db.batch([...statements,touchPersonalBranch(context.userId,guard)]))[0].changes) throw branchConflict();
   return json({ saved: true });
  }
		if (path === "chat/queue" || path === "chat/queue/action") {
			if (!context.chatQueue) throw new ApiError(503, "MATIE_CHAT_QUEUE_UNAVAILABLE", "Background chat is unavailable on this site.");
			const queue = new PersonalChatJobs(context.db, context.userId, context.chatQueue);
			if (!post && path === "chat/queue") return json({ jobs: await queue.rows(url.searchParams.get("chat") ?? "") });
			if (post && path === "chat/queue") return json(await queue.accept(input), 202);
			if (post && path === "chat/queue/action") {
				const action = personalChatAction.safeParse(input.action);
				if (!action.success)
					throw new ApiError(400, "MATIE_CHAT_ACTION_INVALID", "Choose a valid chat action.");
				await queue.action(String(input.chatId ?? ""), String(input.id ?? ""), action.data);
				return json({ saved: true });
			}
		}
		if (path === "chat" && post) return await personalChat(request, input, { storage: avatarOptions.storage, db: context.db, userId: context.userId, connection: context.modelConnection ?? {}, model: context.model, content: context.content, onTasteChanged: () => deferPersonalMaintenance(context) });
		if (path === "chat/reading") {
			const chat = url.searchParams.get("chat") ?? "";
			await personalTasteOwner(context.db, context.userId);
			if (!(await context.db.all({ sql: "SELECT id FROM matie_personal_chats WHERE id=?", values: [chat] })).length)
				throw new ApiError(404, "MATIE_CHAT_NOT_FOUND", "This conversation is unavailable.");
			return json(post ? await saveChatReadingPosition(context.db, context.userId, chat, input) : await chatReadingPosition(context.db, context.userId, chat));
		}
		if (path === "chat/seen" && post && context.chatQueue) {
			const read = chatSeenInput.safeParse(input);
			if (!read.success) throw new ApiError(400, "MATIE_CHAT_REPLY_INVALID", "Choose a reply in this conversation.");
			const { chatId: chat, id: reply } = read.data;
			await context.db.batch([{
				sql: `INSERT OR IGNORE INTO matie_chat_seen(reader_id,chat_id,message_id)
					SELECT ?,chat_id,? FROM matie_personal_turns WHERE chat_id=? AND reply<>'' AND (
						(status='completed' AND id=?) OR (status IN ('running','completed') AND id||':'||attempt_id=?))`,
				values: [context.userId, reply, chat, reply, reply],
			}]);
			return json({ saved: true });
		}
		if (path === "chat/targets" && !post) {
   const [cabinets,world]=await Promise.all([
    context.db.all<{id:string;name:string}>({sql:"SELECT id,name FROM matie_personal_cabinets ORDER BY name"}),
    await personalGameAvailable(context.db) ? context.db.all<{city:string|null}>({sql:"SELECT json_extract(config_json,'$.city') city FROM matie_game_account WHERE id='personal'"}) : [],
   ]);
   return json({cabinets,city:world[0]?.city ?? null});
  }
  if (path === "chat/saved-venues") return json(await savedVenues(context.db, context.userId, post ? input : undefined));
  if (path === "chat/venues" && post) {
   const args=contentInputs.matie_find_venues.safeParse(input);
   if (!args.success) throw new ApiError(400,"MATIE_CHAT_SEARCH_INVALID","Choose a city and check the search terms.");
   return json(await (context.content ?? new MatestableContentClient()).call("matie_find_venues",args.data,request.signal));
  }
  if (path === "chat/venue" && !post) {
   const id=url.searchParams.get("id") ?? "";
   return json(await (context.content ?? new MatestableContentClient()).call("matie_venue",{id},request.signal));
  }
  if (path === "meal/cities" && !post) return json(await (context.content ?? new MatestableContentClient()).call("matie_cities", {}, request.signal));
		if (path === "chat" && !post) {
			const chats = new PersonalChatStore(context.db, context.userId), id = url.searchParams.get("id");
			const offset = Number(url.searchParams.get("offset") ?? 0), before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
			if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000 || !Number.isSafeInteger(before) || before < 1) throw new ApiError(400, "MATIE_CHAT_PAGE_INVALID", "Choose an existing conversation page.");
			return json(id ? await chats.read(id, before) : { ...(avatarOptions.storage && await chatFilesAvailable(context.db)?{attachments:true}:{}), chats: await chats.list(offset, Boolean(context.chatQueue), url.searchParams.get("archived") === "true", (url.searchParams.get("title") ?? "").trim().slice(0,180)), ...(context.chatQueue ? { backgroundChat: true } : {}) });
		}
		if (path === "chat/originals" && !post) {
   const originals = new PersonalTranscripts(context.db, context.userId, avatarOptions.storage), id = url.searchParams.get("id"), query = url.searchParams.get("query") ?? "", offset = Number(url.searchParams.get("offset") ?? 0);
   return json(id ? await originals.read(id, { query, offset }) : await originals.list({ query, offset }));
  }
  if (path.startsWith("chat/original-file/") && !post) return new PersonalTranscripts(context.db, context.userId, avatarOptions.storage).attachment(decodedRewardId(path.slice("chat/original-file/".length)));
		if (path === "chat/context" && !post) return json(await new PersonalChatContext(context.db, context.userId).status(url.searchParams.get("id") ?? ""));
		if (path === "chat/search" && !post) return json(await searchPersonalChat(context.db, context.userId, {
			query: url.searchParams.get("query") ?? "", ...(url.searchParams.has("chatId") ? { chatId: url.searchParams.get("chatId") } : {}),
			...(url.searchParams.has("before") ? { before: Number(url.searchParams.get("before")) } : {}),
			...(url.searchParams.has("limit") ? { limit: Number(url.searchParams.get("limit")) } : {}),
		}));
		if (path === "chat/stop" && post) { await new PersonalChatStore(context.db, context.userId).stop(String(input.id ?? "")); return json({ stopped: true }); }
		if (path === "taste/connections" && !post) return json(await new PersonalConsolidation(context.db, context.userId).view({ query: url.searchParams.get("query") ?? "", offset: Number(url.searchParams.get("offset") ?? 0) }));
		if (path === "taste/connections/dismiss" && post) return json(await new PersonalConsolidation(context.db, context.userId).dismiss(String(input.id ?? "")));
		if (path === "taste/remember" && post) { await store.remember(input.source, input.memories); return json({ saved: true }); }
		if (path === "taste/edit" && post) { await store.edit(String(input.id ?? ""), input.change); return json({ saved: true }); }
		if (path === "memories" && post) { await store.edit(String(input.id ?? ""), { version: input.version, text: input.text }); return json({ saved: true }); }
		if (path === "taste/field" && post) return json(personalTasteDocument(await store.saveField(input), String(input.cabinet)));
		if (path === "taste/field/reset" && post) {
			if (input.cabinet !== "public") throw new ApiError(400, "TASTE_RESET_INVALID", "Only Public Taste has automatic wording.");
			return json(personalTasteDocument(await store.changePublicField(String(input.field), String(input.version)), "public"));
		}
		if (path === "taste/field/remove" && post) return json(personalTasteDocument(await store.removeField(input), String(input.cabinet)));
		if (path === "taste/field/add" && post) return json(personalTasteDocument(await store.addField(String(input.cabinet), input.label), String(input.cabinet)));
		if (path === "taste/cabinets" && post) {
			const snapshot = await store.addCabinet(input.name);
			return json({ id: snapshot.cabinets.find(cabinet => cabinet.name === String(input.name).trim())!.id });
		}
		if (path === "taste/cabinet" && post) { await store.addCabinet(input.name); return json({ saved: true }); }
		if (path === "taste/add-field" && post) { await store.addField(String(input.cabinet ?? ""), input.label); return json({ saved: true }); }
		if (path === "taste/public" && post) { await store.editPublic(input.field, input.text, Number(input.revision)); return json({ saved: true }); }
		if (path === "taste/public-reset" && post) { await store.resetPublic(input.field, Number(input.revision)); return json({ saved: true }); }
		if (path === "export" && !post) return Response.json(await transfer.export(supportedTasteArchiveVersion(url.searchParams.has("archiveVersion") ? Number(url.searchParams.get("archiveVersion")) : undefined), historyChoice(url.searchParams.has("includeHistory") ? url.searchParams.get("includeHistory") === "true" ? true : url.searchParams.get("includeHistory") === "false" ? false : null : undefined)), { headers: { ...headers, "Content-Disposition": `attachment; filename="matie-taste-${new Date().toISOString().slice(0, 10)}.json"` } });
		if (path === "transfer/status" && !post) return json(await transfer.status());
  if (path === "transfer/destination" && !post) return json(await transfer.destination());
		if (path === "transfer/prepare" && post) return json(await transfer.prepare(String(input.destination ?? ""), input.retention as "retain" | "delete", supportedTasteArchiveVersion(input.archiveVersion), historyChoice(input.includeHistory)));
		if (path === "transfer/resume" && post) return json(await transfer.resume(String(input.id ?? "")));
		if (path === "transfer/restore" && post) return json(await transfer.restore(input.archive));
		if (path === "transfer/release" && post) return json(await transfer.release({ transferId: String(input.transferId ?? ""), digest: String(input.digest ?? ""), destination: String(input.destination ?? "") }));
		if (path === "transfer/activate" && post) { await transfer.activate(input); return json({ activated: true }); }
		if (path === "transfer/cancel" && post) { await transfer.cancel(String(input.id ?? "")); return json({ cancelled: true }); }
		if (path === "transfer/recover" && post) { await transfer.recoverBackup(String(input.id ?? ""), input.confirmation as "replace-unavailable-source"); return json({ activated: true }); }
		throw new ApiError(404, "MATIE_ACTION_NOT_FOUND", "This action is unavailable.");
	} catch (error) {
		if (error instanceof ApiError) return json({ error: error.code, message: error.message }, error.status);
		console.error("[matie-personal] Request failed", { name: error instanceof Error ? error.name : "UnknownError" });
		return json({ error: "MATIE_REQUEST_FAILED", message: "This request could not finish. Reload to check the saved state before retrying." }, 500);
	}
}
