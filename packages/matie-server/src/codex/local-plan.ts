import { randomUUID } from "node:crypto";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { conversationMemorySchema, personalConversationResponse } from "@matestable/matie-contracts/conversation-taste";
import { z } from "zod";
import { runnerContextSchema } from "@matestable/matie-contracts/model-runner";
import { ApiError } from "@matestable/matie-contracts/errors";
import type { PersonalTextModel, PersonalModelRequest, PlanReplyFormat } from "../personal/model.ts";
import { LocalPlanStore, type PlanProfile, type PlanState } from "./store.ts";
import { authorizeLocally, boundedPlanJson, identityVerifier, planScope, PlanOAuthError, resource, revokeUrl, terminalRefresh, tokenRequest, type TokenResponse } from "./oauth.ts";

// Only these locally defined formats can be sent to the subscription provider.
const strictMemory = conversationMemorySchema.extend({ replaces: conversationMemorySchema.shape.replaces.removeDefault() }).required();
const replyFormats = {
 conversation: zodTextFormat(personalConversationResponse.extend({
  memories: z.array(strictMemory).max(5),
  forget: personalConversationResponse.shape.forget.removeDefault(),
 }), "matie_conversation"),
 advice: zodTextFormat(z.object({ reply: z.string() }), "matie_advice"),
};

export type LocalPlanStatus = { activeProfileId: string | null; profiles: Array<{ id: string; label: string; email: string | null; connected: boolean; planUsage: boolean }> };
export type LocalPlanModel = { id: string; name: string };
const scopeList = (value: string | undefined) => (value ?? "").split(/\s+/).filter(Boolean);
function selected(state: PlanState, id = state.active): PlanProfile {
 const profile = state.profiles.find(item => item.id === id);
 if (!profile) throw new ApiError(401, "MATIE_PLAN_SIGN_IN_REQUIRED", "Continue with ChatGPT in your local Matie connection first.");
 return profile;
}
function expiry(value: unknown): number | null {
 if (typeof value === "number" && Number.isFinite(value) && value > 0) return value < 1e11 ? value * 1000 : value;
 if (typeof value === "string" && value.trim()) { const numeric = Number(value); if (Number.isFinite(numeric)) return expiry(numeric); const date = Date.parse(value); if (Number.isFinite(date)) return date; }
 return null;
}
function credentials(tokens: TokenResponse, now: number, previous?: NonNullable<PlanProfile["credentials"]>) {
 return { accessToken: tokens.access_token, refreshToken: tokens.refresh_token ?? previous?.refreshToken ?? null, idToken: tokens.id_token ?? previous?.idToken ?? "",
  scopes: tokens.scope === undefined ? previous?.scopes ?? [] : scopeList(tokens.scope), expiresAt: now + tokens.expires_in * 1000, earliestRefreshAt: expiry(tokens.earliest_refresh_at) };
}
function status(state: PlanState): LocalPlanStatus {
 return { activeProfileId: state.active, profiles: state.profiles.map(profile => ({ id: profile.id, label: profile.label, email: profile.email,
  connected: Boolean(profile.credentials), planUsage: Boolean(profile.credentials?.scopes.includes(planScope)) })) };
}
function inferenceFailure(failure: unknown): ApiError {
 if (failure instanceof ApiError) return failure;
 const code = failure instanceof OpenAI.APIError ? failure.code : undefined;
 if (code === "subscription_sharing_usage_limit_exceeded" || failure instanceof OpenAI.APIError && failure.status === 429)
  return new ApiError(429, "MATIE_PLAN_LIMIT", "This ChatGPT connection reached a usage limit. Review ChatGPT Settings → Usage before retrying. No other billing path was used.");
 if (["subscription_sharing_user_not_eligible", "subscription_sharing_unsupported_capability", "subscription_sharing_route_not_supported"].includes(code ?? ""))
  return new ApiError(403, "MATIE_PLAN_NOT_AVAILABLE", "This account or model cannot run this ChatGPT-plan request. Check its access; no API-key fallback was used.");
 if (failure instanceof OpenAI.APIError && [401, 403].includes(failure.status ?? 0))
  return new ApiError(403, "MATIE_PLAN_ACCESS_REJECTED", "ChatGPT did not authorize this request. Check the selected account and plan permission in your local Matie connection.");
 return new ApiError(503, "MATIE_PLAN_UNAVAILABLE", "ChatGPT could not finish this request. Your saved work is kept; retry when ready.");
}

/** Node-only owner runtime. Tokens never enter the Site, caller history, prompts or browser storage. */
export class LocalChatGPTPlan {
 private verifyIdentity;
 private constructor(private store: LocalPlanStore, private fetcher: typeof fetch, private now: () => number) { this.verifyIdentity = identityVerifier(fetcher); }
 static async open(options: { directory: string; fetch?: typeof fetch; now?: () => number }) {
  return new LocalChatGPTPlan(await LocalPlanStore.open(options.directory), options.fetch ?? fetch, options.now ?? Date.now);
 }
 status() { return this.store.transaction(status); }
 async selectProfile(id: string) { return this.store.transaction(state => { selected(state, id); state.active = id; return status(state); }); }
 async signIn(options: { profileId?: string; label?: string; reconsent?: boolean; signal?: AbortSignal; openAuthorization: (url: string) => void | Promise<void> }) {
  const attempt = randomUUID();
  const pending = await this.store.transaction(state => {
   let profile: PlanProfile;
   if (options.profileId) profile = selected(state, options.profileId);
   else {
    if (state.profiles.length >= 20) throw new ApiError(409, "MATIE_PLAN_PROFILE_LIMIT", "Reuse an existing Matie connection before adding another account.");
    const label = (options.label ?? `Connection ${state.profiles.length + 1}`).trim();
    if (!label || label.length > 80) throw new ApiError(400, "MATIE_PLAN_LABEL_INVALID", "Use a connection label of 1–80 characters.");
    profile = { id: randomUUID(), label, clientId: null, subject: null, email: null, credentials: null, pending: null }; state.profiles.push(profile);
   }
   profile.pending = attempt;
   return { hostId: state.hostId, profile: structuredClone(profile) };
  });
  try {
   await authorizeLocally({ hostId: pending.hostId, clientId: pending.profile.clientId, email: pending.profile.email, idToken: pending.profile.credentials?.idToken,
    reconsent: options.reconsent, signal: options.signal, open: options.openAuthorization,
    exchange: async (code, clientId, verifier, redirectUri, nonce) => {
     await this.store.transaction(state => {
      const profile = selected(state, pending.profile.id);
      if (profile.pending !== attempt) throw new ApiError(409, "MATIE_PLAN_SIGN_IN_CHANGED", "A newer sign-in replaced this attempt. Complete that sign-in instead.");
      profile.clientId = clientId;
     });
     const tokens = await tokenRequest(this.fetcher, { grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri }, options.signal);
     const identity = await this.verifyIdentity(tokens.id_token, clientId, nonce);
     if (pending.profile.subject && identity.subject !== pending.profile.subject) throw new ApiError(403, "MATIE_PLAN_ACCOUNT_CHANGED", "The returned account does not match this saved connection. Add it separately instead.");
     await this.store.transaction(state => {
      const profile = selected(state, pending.profile.id);
      if (profile.pending !== attempt) throw new ApiError(409, "MATIE_PLAN_SIGN_IN_CHANGED", "A newer sign-in replaced this attempt. Its credentials are unchanged.");
      Object.assign(profile, identity, { credentials: credentials(tokens, this.now()), pending: null }); state.active = profile.id;
     });
    } });
  } finally {
   await this.store.transaction(state => { const profile = selected(state, pending.profile.id); if (profile.pending === attempt) profile.pending = null; });
  }
  return this.status();
 }
 async signOut(profileId?: string) {
  const connection = await this.store.transaction(state => structuredClone(selected(state, profileId ?? state.active)));
  let revocationConfirmed = !connection.credentials?.refreshToken;
  if (connection.clientId && connection.credentials?.refreshToken) {
   try {
    const response = await this.fetcher(revokeUrl, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "Content-Type": "application/x-www-form-urlencoded" },
     body: new URLSearchParams({ client_id: connection.clientId, token: connection.credentials.refreshToken, token_type_hint: "refresh_token" }) });
    revocationConfirmed = response.status === 200; await response.body?.cancel();
   } catch { revocationConfirmed = false; }
  }
  const current = await this.store.transaction(state => {
   const profile = selected(state, connection.id);
   if (profile.credentials?.accessToken !== connection.credentials?.accessToken || profile.pending !== connection.pending)
    throw new ApiError(409, "MATIE_PLAN_SIGN_IN_CHANGED", "The connection changed during sign-out. Check its current state before trying again.");
   profile.credentials = null; profile.pending = null; if (state.active === profile.id) state.active = null;
   return status(state);
  });
  return { ...current, revocationConfirmed };
 }
 private async access(profileId?: string) {
  const result = await this.store.transaction(async state => {
   const profile = selected(state, profileId ?? state.active), saved = profile.credentials;
   if (!saved || !profile.clientId) return { error: new ApiError(401, "MATIE_PLAN_SIGN_IN_REQUIRED", "Continue with ChatGPT in your local Matie connection first.") };
   if (!saved.scopes.includes(planScope)) return { error: new ApiError(403, "MATIE_PLAN_CONSENT_REQUIRED", "Enable ChatGPT plan usage for this connection before running Matie. Sign-in alone does not authorize model requests.") };
   if (saved.expiresAt <= this.now() + 60_000) {
    if (!saved.refreshToken) { profile.credentials = null; return { error: new ApiError(401, "MATIE_PLAN_SIGN_IN_REQUIRED", "This connection expired. Continue with ChatGPT again.") }; }
    if (saved.earliestRefreshAt && saved.earliestRefreshAt > this.now()) {
     if (saved.expiresAt <= this.now()) return { error: new ApiError(503, "MATIE_PLAN_REFRESH_PENDING", "This connection cannot renew yet. Try again later; your saved connection is kept.") };
    } else {
     try { profile.credentials = credentials(await tokenRequest(this.fetcher, { grant_type: "refresh_token", client_id: profile.clientId, refresh_token: saved.refreshToken }), this.now(), saved); }
     catch (error) {
      if (error instanceof PlanOAuthError && terminalRefresh.has(error.providerCode)) {
       profile.credentials = null;
       return { error: new ApiError(401, "MATIE_PLAN_SIGN_IN_REQUIRED", "This ChatGPT session can no longer renew. Continue with ChatGPT using the saved connection.") };
      }
      if (error instanceof PlanOAuthError && error.providerCode === "invalid_client")
       return { error: new ApiError(503, "MATIE_PLAN_REGISTRATION_INVALID", "ChatGPT did not accept this saved registration. Check the connection setup before signing in again.") };
      return { error: new ApiError(503, "MATIE_PLAN_REFRESH_UNAVAILABLE", "The connection could not renew. Its credentials are kept; retry later.") };
     }
    }
   }
   if (!profile.credentials?.scopes.includes(planScope)) return { error: new ApiError(403, "MATIE_PLAN_CONSENT_REQUIRED", "ChatGPT plan usage is no longer enabled for this connection.") };
   return { token: profile.credentials.accessToken, profileId: profile.id };
  });
  if (result.error) throw result.error;
  return result as { token: string; profileId: string };
 }
 async models(profileId?: string): Promise<LocalPlanModel[]> {
  const { token } = await this.access(profileId);
  const response = await this.fetcher(`${resource}/models`, { redirect: "manual", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) { await response.body?.cancel(); throw new ApiError(response.status, "MATIE_PLAN_MODELS_UNAVAILABLE", "ChatGPT model choices could not be loaded for this connection. A model list is not proof of inference access."); }
  const data = await boundedPlanJson(response, 2_000_000);
  const parsed = z.object({ models: z.array(z.object({ slug: z.string().min(1).max(200), display_name: z.string().max(200), visibility: z.string() })) }).safeParse(data);
  if (!parsed.success) throw new ApiError(502, "MATIE_PLAN_MODELS_INVALID", "ChatGPT returned an unexpected model catalogue.");
  return parsed.data.models.filter(item => item.visibility === "list").map(item => ({ id: item.slug, name: item.display_name }));
 }
 model(model: string, profileId?: string, replyFormat?: PlanReplyFormat): PersonalTextModel {
  if (!model.trim() || model.length > 200) throw new ApiError(400, "MATIE_PLAN_MODEL_REQUIRED", "Choose a model from this ChatGPT connection. Matie never selects a fallback automatically.");
  return async function* (this: LocalChatGPTPlan, request: PersonalModelRequest, callerSignal: AbortSignal) {
   callerSignal.throwIfAborted();
   if (!runnerContextSchema.safeParse(request).success ||
       request.messages.some((message,index) => message.attachments && (message.role !== "user" || index !== request.messages.length-1)) ||
       Buffer.byteLength(JSON.stringify(request,(key,value)=>key==="attachments"?undefined:value), "utf8") > 250_000) throw new ApiError(400, "MATIE_PLAN_CONTEXT_INVALID", "Supply bounded culinary instructions and explicit user/assistant messages only.");
   const access = await this.access(profileId), controller = new AbortController(), signal = AbortSignal.any([callerSignal, controller.signal, AbortSignal.timeout(110_000)]);
   const { token } = access;
   const client = new OpenAI({ apiKey: token, baseURL: resource, fetch: this.fetcher, maxRetries: 0, timeout: 110_000, fetchOptions: { redirect: "manual" } });
   let completed = false, length = 0;
   try {
    const stream = await client.responses.create({ model, instructions: request.instructions, input: request.messages.map(message => ({
     role: message.role, content: !message.attachments?.length || message.role !== "user" ? message.content : [
      {type:"input_text" as const, text:message.content},
      ...message.attachments.map(file=>{
       const url = "data:"+file.mime+";base64,"+file.data;
       return file.mime === "application/pdf" ? { type:"input_file" as const, filename:file.name, file_data:url }
        : { type:"input_image" as const, detail:"auto" as const, image_url:url };
      }),
     ],
    })), store: false, stream: true, ...(replyFormat && { text: { format: replyFormats[replyFormat] } }) }, { signal });
    for await (const event of stream) {
     if (event.type === "response.output_text.delta") { length += event.delta.length; if (length > 60_000) throw new ApiError(502, "MATIE_REPLY_TOO_LARGE", "The model reply was too long. Your saved request is kept."); yield event.delta; }
     else if (event.type === "response.completed") completed = event.response.status === "completed";
     else if (event.type === "response.failed" || event.type === "response.incomplete") {
      const code = String(event.response.error?.code ?? "");
      if (code === "subscription_sharing_usage_limit_exceeded") throw new ApiError(429, "MATIE_PLAN_LIMIT", "ChatGPT plan usage reached a limit. Review ChatGPT Settings → Usage. Your saved work is kept.");
      throw new ApiError(503, "MATIE_PLAN_INCOMPLETE", "ChatGPT did not finish this response. Your saved work is kept; no other model was used.");
     } else if (event.type === "error") throw new ApiError(503, "MATIE_PLAN_INCOMPLETE", "ChatGPT stopped this response. Check the connection before retrying.");
    }
    if (!completed || !length) throw new ApiError(502, "MATIE_PLAN_INCOMPLETE", "The model stream ended without a completed response. Your saved work is kept.");
    const current = await this.store.transaction(state => {
     const profile = selected(state, access.profileId);
     return (profileId || state.active === access.profileId) && profile.credentials?.scopes.includes(planScope);
    });
    if (!current) throw new ApiError(409, "MATIE_PLAN_CONNECTION_CHANGED", "The selected ChatGPT connection changed during this reply. Retry with the current connection.");
   } catch (error) {
    if (callerSignal.aborted || signal.aborted) throw new ApiError(409, "MATIE_CHAT_INTERRUPTED", "This model request was interrupted. Its saved work is kept; a previous attempt may have used allowance.");
    throw inferenceFailure(error);
   } finally { controller.abort(); }
  }.bind(this);
 }
}
