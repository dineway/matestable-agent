import { installDining, type VenueMention } from "./chat-dining.js";
import { installAttachments } from "./chat-attachments.js";
import { chatAttachmentSchema, type ChatAttachment } from "@matestable/matie-contracts/chat";
import { installChatActions, updateChatActions } from "./chat-preferences.js";
import "../chat/message-actions-controller.js";
import type { QuestionBranchEvent } from "../chat/message-actions-controller.js";
import { chatEventSchema, type ChatTurn, type PersonalChatInput, type PersonalChat, type PersonalChatJob, type ChatReadingPosition } from "@matestable/matie-contracts/chat";
import { sseData } from "@matestable/matie-contracts/stream";
import { browserClient, browserEnvironment, errorMessage, jsonScript, readData, readRegion } from "@matestable/matie-client-sdk/browser/environment";
import { recoverDraft, sameDraftShape, clearRecoverableDraft, protectTabDraft, type Draft } from "../browser/drafts.js";
import type { MatieReply } from "../chat/reply-controller.js";
import "../chat/reply-controller.js";
import type { MealRequestEvent } from "./meal-controller.js";
import { captureChatReading, observeReplyStarts, restoreChatReading, syncChatReading } from "../chat/reading.js";

type ChatDraft = { venues?: VenueMention[]; files?:ChatAttachment[]; text: string; requestId: string; chatId: string };
const blankDraft: ChatDraft = { text: "", requestId: "", chatId: "" };
class MatiePersonalChat extends HTMLElement {
 private lifecycle?: AbortController;
 private stream?: AbortController;
 private navigation?: AbortController;
 private preview?: { href: string; at: number; controller: AbortController; page: Promise<HTMLElement | undefined> };
 private polling?: ReturnType<typeof setInterval>;
 private draft!: Draft<ChatDraft>;
 private draftGuard?: AbortController;
 private readingLifecycle?: AbortController;
 private busy = false;
 private stopping = false;
 private reading?: AbortController;
 private following = true;
 private observing = false;
 private chatId = "";
 private archivedFilter = false;
 private listing?: AbortController;
 private attachments?: ReturnType<typeof installAttachments>;
 private dining?: ReturnType<typeof installDining>;
 private turns: ChatTurn[] = [];
 private form!: HTMLFormElement;
 private input!: HTMLTextAreaElement;

 connectedCallback() {
  this.lifecycle?.abort(); this.lifecycle = new AbortController(); const { signal } = this.lifecycle;
  this.chatId = this.dataset.chatId ?? ""; this.form = this.querySelector("[data-chat-compose]")!; this.input = this.form.querySelector("textarea")!;
  this.restoreDraft();
  if (this.querySelector(".chat-dining")) this.dining=installDining(this,this.input,{
   signal,selected:()=>this.draft.value.venues??[],
   change:venues=>{this.draft.save({...this.draft.value,requestId:"",venues});this.controls();},
  });
  if (this.form.querySelector("[data-chat-files]")) this.attachments = installAttachments(this.form,{
   signal, files:()=>this.draft.value.files??[], update:()=>this.controls(),
   change:files=>{ this.draft.save({...this.draft.value,requestId:"",files}); },
  });
  this.readTurns(); this.controls();
  void this.loadContext(signal);
  void this.connectReading().then(() => {
   if (!signal.aborted) this.revealRetry();
   if (this.background && !signal.aborted) observeReplyStarts(this, signal, id => browserClient(this).request("chat/seen", { chatId: this.chatId, id }));
  });
  const dock = this.querySelector<HTMLElement>(".personal-chat-dock");
  if (dock) {
   const panel = this.scroller;
   const observer = new ResizeObserver(() => {
    if (this.following && this.busy) this.jump();
    else this.revealRetry();
   });
   observer.observe(dock);
   if (panel instanceof HTMLElement) observer.observe(panel);
   signal.addEventListener("abort", () => observer.disconnect());
  }
  this.input.addEventListener("input", () => { this.querySelector<HTMLElement>("[data-chat-draft-status]")!.hidden=true; this.draft.save({ ...this.draft.value, text: this.input.value, requestId: "" }); this.controls(); }, { signal });
  this.input.addEventListener("keydown", event => {
   if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault(); this.form.requestSubmit();
   }
  }, { signal });
  this.form.addEventListener("submit", event => {
   event.preventDefault();
   if (this.hasAttribute("data-needs-model")) this.focusSetup();
   else if (!this.dining?.openNearby()) void this.send();
  }, { signal });
  const menu = this.querySelector<HTMLDetailsElement>("[data-personal-chat-menu]")!;
  if (this.querySelector("[data-chat-options]")) installChatActions(this,signal,()=>this.openConversation(new URL(location.href),true),()=>this.moreChats(true));
  const search = menu.querySelector<HTMLInputElement>("input[type=search]");
  let typing: ReturnType<typeof setTimeout>;
  search?.addEventListener("input", () => {
   clearTimeout(typing);
   typing = setTimeout(()=>void this.moreChats(true),180);
  },{ signal });
  signal.addEventListener("abort",()=>{ clearTimeout(typing);this.listing?.abort(); },{ once:true });
  for (const button of menu.querySelectorAll<HTMLButtonElement>("[data-history-filter]")) button.addEventListener("click", () => {
   this.archivedFilter = button.dataset.historyFilter === "archived";
   for (const other of menu.querySelectorAll("[data-history-filter]")) other.setAttribute("aria-pressed", String(other === button));
   void this.moreChats(true);
  },{ signal });
  menu.addEventListener("toggle", () => {
   if (menu.open) {
    void this.moreChats(true);
    const next = menu.querySelector<HTMLAnchorElement>("a[data-chat-link]:not([aria-current])");
    if (next) this.prepareConversation(next);
   } else this.dropPreview();
  }, { signal });
  const prepare = (event: Event) => {
   const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[data-chat-link]");
   if (link && menu.open) this.prepareConversation(link);
  };
  menu.addEventListener("pointerover", prepare, { signal });
  menu.addEventListener("focusin", prepare, { signal });
  signal.addEventListener("abort", () => this.dropPreview(), { once: true });
  this.addEventListener("click", event => { void this.handleClick(event); }, { signal });
  if (!this.closest("matie-official-playground, matie-personal-workspace[data-native-panels]")) window.addEventListener("popstate", () => {
   const url = new URL(location.href);
   if (url.searchParams.get("view") === "chat") void this.openConversation(url, true);
  }, { signal });
  this.addEventListener("matie:question-branch", event => {
   event.preventDefault(); void this.changeBranch(event as QuestionBranchEvent);
  }, {signal});
  this.addEventListener("matie:meal-request", event => {
   event.preventDefault(); const detail = (event as CustomEvent<MealRequestEvent>).detail;
   void this.send(undefined, detail.input).then(saved => {
    detail.complete(saved);
    if (saved && this.isConnected) {
     const url = new URL(location.href); url.searchParams.delete("meal"); history.replaceState(history.state, "", url);
     this.querySelector("matie-meal-form")?.remove(); this.form.hidden = false; this.querySelector<HTMLElement>("[data-open-meal]")!.hidden = false;
    }
   });
  }, { signal });
  this.scroller.addEventListener("scroll", () => {
   const target = this.scroller;
   const remaining = target instanceof HTMLElement ? target.scrollHeight - target.clientHeight - target.scrollTop
    : document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
   this.following = remaining < 100;
   this.querySelector<HTMLElement>("[data-personal-jump]")!.hidden = this.following || !this.chatId;
  }, { passive: true, signal });
  this.addEventListener("matie:reply-progress", () => { if (this.following && (this.busy || this.background)) this.jump(); }, { signal });
  this.polling = setInterval(() => {
   if (document.hidden || this.busy) return;
   if (this.background) void this.observeJobs();
   else if (this.turns.at(-1)?.status === "running") void this.refreshMessages();
  }, this.background ? 650 : 4000);
 }
 private get background() { return this.hasAttribute("data-background-chat"); }
 private get scroller() { return this.querySelector<HTMLElement>("[data-chat-scroll]") ?? this.closest<HTMLElement>(".personal-game-panel__body") ?? window; }
 private async loadContext(signal: AbortSignal) {
  const slot = this.querySelector<HTMLElement>('[data-matie-region="personal-chat-context"]');
  if (!slot || !this.chatId) return;
  // Context can require the full Taste history. The saved messages are usable independently.
  try {
   const context = await readRegion(slot, undefined, signal);
   if (signal.aborted || !slot.isConnected || context.dataset.contextChat !== this.chatId
       || context.dataset.contextScope !== browserEnvironment(this).draftScope) return;
   slot.replaceWith(...context.children);
  } catch { /* A context summary is optional. The transcript remains available. */ }
 }
 private revealRetry() {
  if (!this.following || location.hash || new URL(location.href).searchParams.has("before")) return;
  const retry = this.querySelector<HTMLElement>('[data-retry-turn], [data-chat-job-action="retry"]');
  retry?.scrollIntoView({ block: "nearest", behavior: "instant" });
 }
 private jump() {
  const target = this.scroller;
  if (target instanceof HTMLElement) target.scrollTop = target.scrollHeight;
  else this.querySelector("[data-chat-end]")?.scrollIntoView({ block: "end" });
 }
 private async observeJobs() {
  if (this.observing || this.reading || !this.chatId || new URL(location.href).searchParams.has("before")
      || !this.querySelector('[data-job-state="queued"],[data-job-state="running"],[data-job-state="waiting"]')) return;
  this.observing = true;
  try {
   const { jobs } = await browserClient(this).request<{ jobs: PersonalChatJob[] }>(`chat/queue?chat=${encodeURIComponent(this.chatId)}`);
   if (!this.isConnected) return;
   const rendered = new Map(Array.from(this.querySelectorAll<HTMLElement>("[data-chat-job]"), node => [node.dataset.chatJob, node]));
   for (const job of jobs) {
    const node = rendered.get(job.id);
    if (!node || node.dataset.jobState !== job.state || Number(node.dataset.jobPartials) !== job.partials.length
        || job.turn && !node.querySelector("[data-turn]")) {
     await this.refreshMessages();
     if (this.following) this.jump();
     return;
    }
    if (job.state === "running" && job.turn) {
     const marker = node.querySelector<HTMLElement>("[data-chat-reply]");
     if (marker) {
      if (job.turn.reply && job.turn.replyKey) marker.dataset.replyStart = job.turn.replyKey;
      else delete marker.dataset.replyStart;
      marker.querySelector<MatieReply>("matie-reply")?.update(job.turn.reply, true);
     }
    }
    rendered.delete(job.id);
   }
   if (rendered.size) await this.refreshMessages();
  } catch (reason) {
   if (this.isConnected) this.error(reason);
  } finally { this.observing = false; }
 }
 disconnectedCallback() { this.navigation?.abort(); this.lifecycle?.abort(); this.stream?.abort(); this.draftGuard?.abort(); this.readingLifecycle?.abort(); this.reading?.abort(); clearInterval(this.polling); }
 private async connectReading() {
  this.readingLifecycle?.abort();
  if (!this.background || !this.chatId || location.hash || new URL(location.href).searchParams.has("before")) return;
  this.readingLifecycle = new AbortController();
  const endpoint = `chat/reading?chat=${encodeURIComponent(this.chatId)}`;
  await syncChatReading({
   root: this, scroller: this.scroller, selector: "[data-turn]", signal: this.readingLifecycle.signal,
   load: () => browserClient(this).request<ChatReadingPosition>(endpoint),
   save: position => browserClient(this).request<ChatReadingPosition>(endpoint, position),
   restore: point => {
    if (restoreChatReading(this, this.scroller, point)) {
     this.following = false;
     this.querySelector<HTMLElement>("[data-personal-jump]")!.hidden = false;
    }
   },
  });
 }
 private restoreDraft() {
  this.draft = recoverDraft(browserEnvironment(this).draftScope, `personal-chat:${this.chatId || "new"}`, blankDraft, (value): value is ChatDraft => sameDraftShape(value, blankDraft) && (!(value as ChatDraft).venues || sameDraftShape((value as ChatDraft).venues,[{id:"",name:""}])) && (!(value as ChatDraft).files || chatAttachmentSchema.array().max(3).safeParse((value as ChatDraft).files).success));
  const { initialQuestion, firstMealId } = this.dataset;
  if (initialQuestion && !this.draft.value.text) {
   const kept = this.draft.save({ ...this.draft.value, text: initialQuestion, requestId: "" });
   if (kept && firstMealId) void browserClient(this).request("onboarding/first-meal", { id: firstMealId }).catch(() => {});
  }
  delete this.dataset.initialQuestion;
  delete this.dataset.firstMealId;
  this.input.value = this.draft.value.text; this.querySelector<HTMLElement>("[data-chat-draft-status]")!.hidden = !this.draft.restored || !this.draft.value.text;
  this.draftGuard?.abort(); this.draftGuard = new AbortController();
  protectTabDraft(this.draft, () => Boolean(this.input.value.trim() || this.draft.value.files?.length || this.draft.value.venues?.length), this.draftGuard.signal);
 }
 private readTurns() { this.turns = Array.from(this.querySelectorAll("[data-turn]")).map(element => readData<ChatTurn>(element, ":scope > script[data-turn-state]")); }
 private error(reason: unknown) {
  this.querySelector<HTMLElement>("[data-chat-error]")!.hidden = false;
  this.querySelector("[data-chat-error-text]")!.textContent = errorMessage(reason);
  this.querySelector<HTMLElement>("[data-reload-chat]")!.hidden = !this.chatId;
 }
 private activeReply() {
  if (this.background) return this.querySelector<HTMLElement>('[data-job-state="running"]')?.dataset.chatJob;
  const turn = this.turns.at(-1);
  return turn?.status === "running" ? turn.id : undefined;
 }
 private focusSetup() {
  this.querySelector<HTMLAnchorElement>(".personal-chat-connect a")?.focus();
 }
 private controls() {
  const writable = browserEnvironment(this).writable && !this.hasAttribute("data-archived-chat"), active = this.activeReply();
  this.input.disabled = !writable || this.busy && !active;
  this.form.setAttribute("aria-busy",String(this.busy));
  this.dining?.lock(this.busy || !writable);
  this.attachments?.lock(this.busy || !writable);
  const needsModel = this.hasAttribute("data-needs-model");
  const canSend = writable && !needsModel && !this.busy && !this.stopping && !this.attachments?.loading && Boolean(this.input.value.trim() || this.draft.value.files?.length) && (!active || this.background);
  const primary = this.form.querySelector<HTMLButtonElement>("[data-chat-primary]")!;
  primary.type = active ? "button" : "submit";
  primary.disabled = active ? !writable || this.stopping : !canSend;
  primary.title = active ? (this.stopping ? "Stopping…" : "Stop response") : needsModel ? "Connect a model to send" : "Send message";
  primary.setAttribute("aria-label", primary.title);
  this.form.querySelector<HTMLButtonElement>("[data-queue-draft]")!.hidden = !active || !canSend;
  for (const button of this.querySelectorAll<HTMLButtonElement>('[data-retry-turn], [data-chat-job-action="retry"], [data-chat-job-action="resume"]'))
   button.disabled = !writable || this.busy || needsModel;
 }
 private async refreshMessages(href?: string, prepend = false) {
  if (this.reading || !this.chatId) return;
  const controller = this.reading = new AbortController();
  try {
   const current = this.querySelector<HTMLElement>('[data-matie-region="personal-chat-messages"]')!;
   const fresh = await readRegion(current, href, controller.signal);
   if (!this.isConnected || controller.signal.aborted) return;
   if (prepend) {
    const height = current.scrollHeight; current.querySelector("[data-earlier-chat]")?.remove();
    for (const turn of Array.from(fresh.querySelectorAll<HTMLElement>("[data-turn]")).reverse()) {
     if (!current.querySelector(`[data-turn="${CSS.escape(turn.dataset.turn!)}"]`)) current.prepend(turn);
    }
    const earlier = fresh.querySelector("[data-earlier-chat]"); if (earlier) current.prepend(earlier);
    this.scroller.scrollBy({ top: current.scrollHeight - height, behavior: "instant" });
   } else {
    const anchor = !this.following && captureChatReading(current, "[data-turn]", this.scroller);
    current.replaceWith(fresh);
    if (anchor) restoreChatReading(fresh, this.scroller, anchor.point, anchor.offset);
   }
   this.readTurns(); this.controls();
   if (!prepend) this.revealRetry();
  } catch (reason) { if (this.isConnected && !controller.signal.aborted) this.error(reason); }
  finally { if (this.reading === controller) this.reading = undefined; }
 }
 private mountStream(turn: ChatTurn) {
  const messages = this.querySelector<HTMLElement>('[data-matie-region="personal-chat-messages"]');
  const template = this.querySelector<HTMLTemplateElement>("[data-stream-turn]");
  if (!messages || !template || turn.status !== "running") return;
  const row = document.importNode(template.content, true).querySelector<HTMLElement>("article")!;
  row.id = "turn-" + turn.id;
  row.dataset.turn = turn.id;
  const state = document.createElement("script");
  state.type = "application/json";
  state.dataset.turnState = "";
  state.textContent = jsonScript(turn);
  row.prepend(state);
  row.querySelector(".personal-chat-user p")!.textContent = turn.prompt;
  const prior = messages.querySelector<HTMLElement>(`[data-turn="${CSS.escape(turn.id)}"]`);
  if (prior) prior.replaceWith(row);
  else messages.append(row);
  this.readTurns();
  this.controls();
  if (this.following) this.jump();
  return row;
 }
 private async send(retry?: ChatTurn, supplied?: PersonalChatInput): Promise<boolean> {
  if (this.hasAttribute("data-needs-model")) { this.focusSetup(); return false; }
  if (this.hasAttribute("data-archived-chat") || this.busy || this.stopping || !this.background && this.turns.at(-1)?.status === "running" || !browserEnvironment(this).writable || this.attachments?.loading || !retry && !supplied && !this.draft.value.text.trim() && !this.draft.value.files?.length) return false;
  const input = supplied ?? { branchRevision: this.querySelector<HTMLElement>("[data-branch-revision].personal-chat-messages")?.dataset.branchRevision, chatId: this.chatId || this.draft.value.chatId || crypto.randomUUID(), requestId: retry?.id ?? (this.draft.value.requestId || crypto.randomUUID()), text: retry?.prompt ?? (this.draft.value.text.trim() || "What can you tell me about these files?"), retry: Boolean(retry), ...(this.draft.value.venues?.length && !retry ? {venueIds:this.draft.value.venues.map(item=>item.id)} : {}), ...(this.draft.value.files?.length && !retry ? {attachmentIds:this.draft.value.files.map(file=>file.id)} : {}), ...(retry?.meal ? { meal: retry.meal } : {}) };
  if (!retry && !input.meal && !input.editOf) this.draft.save({ ...this.draft.value, text: input.text, requestId: input.requestId, chatId: input.chatId });
  this.dropPreview();
  // A previous turn's refresh must never replace the newer turn.
  this.reading?.abort();
  this.reading = undefined;
  this.busy = true; this.following = !input.editOf; this.stream = new AbortController(); this.controls(); this.querySelector<HTMLElement>("[data-chat-error]")!.hidden = true;
  const pending=this.querySelector<HTMLElement>("[data-chat-pending]");
  if (pending && !retry && !input.editOf && !input.meal) {
   pending.querySelector("p")!.textContent=input.text;
   pending.hidden=false;
   const empty=this.querySelector<HTMLElement>("[data-chat-empty]");
   if (empty) empty.hidden=true;
   this.jump();
  }
  let saved = false, completed = false, current: ChatTurn | undefined, live: HTMLElement | undefined;
  try {
   if (this.background && (!retry || this.querySelector(`[data-chat-job="${CSS.escape(retry.id)}"]`))) {
    await browserClient(this).request("chat/queue", input);
    this.acceptSaved(input, Boolean(retry));
    saved = true;
    return true;
   }
   const response = await browserClient(this).response("chat", input, this.stream.signal, "text/event-stream");
   if (!response.body) throw new Error("Matie could not accept this message. It is still here.");
   for await (const data of sseData(response.body, this.stream.signal)) {
    const event = chatEventSchema.parse(JSON.parse(data));
    if (event.type === "saved") {
     saved = true; current = event.turn;
     this.acceptSaved(input, Boolean(retry));
     if (!input.meal && !input.editOf && !input.attachmentIds && !input.venueIds && !retry?.attachments?.length && !retry?.venues?.length)
      live = this.mountStream(current);
     if (!live) await this.refreshMessages();
     if (pending) pending.hidden=true;
    } else if (event.type === "text" && current) {
     current.reply += event.text;
     this.querySelector<MatieReply>(`[data-turn="${CSS.escape(current.id)}"] matie-reply`)?.update(current.reply, true);
    } else if (event.type === "progress" && current) {
     const progress = this.querySelector(`[data-turn="${CSS.escape(current.id)}"] [data-turn-progress]`); if (progress) progress.textContent = event.text;
    } else if (event.type === "done") { current = event.turn; completed = true; }
    else if (event.type === "error") throw new Error(event.message);
   }
   if (!completed) throw new Error("The connection ended. Your saved message will appear when the conversation reloads.");
  } catch (reason) { if (!this.stream.signal.aborted && this.isConnected) this.error(reason); }
  finally {
   this.stream = undefined; this.busy = false;
   if (pending) pending.hidden=true;
   if (!saved) this.querySelector("[data-chat-empty]")?.removeAttribute("hidden");
   if (saved && this.isConnected) {
    if (live && completed && current?.status === "completed") {
     live.querySelector<MatieReply>("matie-reply")!.update(current.reply, false);
     live.querySelector("[data-turn-progress]")?.remove();
     live.querySelector("script[data-turn-state]")!.textContent = jsonScript(current);
     this.readTurns();
     // Restore the server's edit, regenerate and Taste controls without holding up the composer.
     void this.refreshMessages();
     void this.moreChats(true);
    } else await Promise.all([this.refreshMessages(),this.moreChats(true)]);
    if (this.background && this.following) this.jump();
    if (completed) this.querySelector("[data-chat-announcement]")!.textContent = current?.status === "completed" ? "Reply complete. Conversation saved." : "Message saved. The reply needs attention.";
   }
   if (this.isConnected) this.controls();
  }
  return saved;
 }
 private acceptSaved(input: PersonalChatInput, retry: boolean) {
  const previousId = this.chatId; this.chatId = input.chatId;
  this.dataset.chatId = this.chatId;
  this.querySelector<HTMLElement>("[data-personal-new-chat]")!.hidden = false;
  const url = new URL(location.href); url.searchParams.set("chat", this.chatId); url.searchParams.delete("before"); history.replaceState(history.state, "", url);
  const mealUrl = new URL(url); mealUrl.searchParams.set("meal", "1");
  this.querySelector<HTMLAnchorElement>("[data-open-meal]")!.href = mealUrl.pathname + mealUrl.search;
  if (!retry && !input.meal && !input.editOf) { this.draft.save(blankDraft); this.draft.clear(); this.input.value = ""; this.attachments?.show(); this.dining?.render(); this.querySelector<HTMLElement>("[data-chat-draft-status]")!.hidden = true; }
  if (previousId !== this.chatId) {
   void this.connectReading();
   const unsent = this.draft.value; this.restoreDraft();
   if (input.meal && (unsent.text || unsent.files?.length || unsent.venues?.length)) { this.draft.save({ ...unsent, requestId:"", chatId:"" }); this.input.value = unsent.text; this.attachments?.show(); this.dining?.render(); }
   if (!previousId) clearRecoverableDraft("personal-chat:new", browserEnvironment(this).draftScope);
  }
  this.querySelector("[data-chat-empty]")?.remove();
 }
 private async moreChats(reset = false) {
  const button = this.querySelector<HTMLButtonElement>("[data-more-chats]")!;
  try {
   const offset = reset ? 0 : Number(button.dataset.offset);
   this.listing?.abort();
   const request = this.listing = new AbortController();
   const query = this.querySelector<HTMLInputElement>("[data-chat-search] input[type=search]")?.value.trim();
   const params = new URLSearchParams({offset:String(offset)});
   if (query) params.set("title",query);
   if (this.archivedFilter) params.set("archived","true");
   const result = await browserClient(this).request<{ chats: PersonalChat[] }>("chat?"+params,undefined,request.signal).catch(reason=>{
    if (!request.signal.aborted) throw reason;
   });
   if (!result || !this.isConnected) return;
   this.querySelector("[data-personal-chat-list-empty]")!.textContent = query ? "Press Enter to search messages." : this.archivedFilter ? "No archived chats." : "No conversations yet.";
   const list = this.querySelector("[data-personal-chat-list]")!;
   const links = new Map(Array.from(list.querySelectorAll<HTMLAnchorElement>("[data-chat-link]"), link => [link.dataset.chatLink, link]));
   if (reset) {
    const current = new Set(result.chats.map(chat => chat.id));
    for (const [id, link] of links) if (id && !current.has(id)) link.parentElement?.remove();
   }
   let index = 0;
   for (const chat of result.chats) {
    let link = links.get(chat.id);
    if (link && !reset) continue;
    const item = link?.parentElement ?? document.createElement("li");
    if (!link) {
     link = document.createElement("a");
     const url = new URL(this.dataset.homeHref || location.pathname, location.origin);
     url.searchParams.set("view", "chat"); url.searchParams.set("chat", chat.id);
     link.href = url.href; link.dataset.chatLink = chat.id;
     const status = document.createElement("small");
     status.dataset.personalChatStatus = "";
     link.append(document.createElement("span"), status);
     item.append(link);
    }
    const title = link.firstElementChild!, status = link.lastElementChild!;
    if (title.textContent !== chat.title) title.textContent = chat.title;
    status.textContent = chat.status ?? (chat.pinned_at ? "Pinned" : "");
    if (chat.id === this.chatId) {
     link.setAttribute("aria-current", "page");
     if (this.querySelector("[data-chat-options]")) updateChatActions(this,chat);
     this.querySelector("[data-personal-chat-title]")!.textContent = chat.title;
    } else link.removeAttribute("aria-current");
    const next = reset ? list.children[index++] ?? null : null;
    if (item !== next) list.insertBefore(item, next);
   }
   button.dataset.offset = String(offset + result.chats.length); button.hidden = result.chats.length !== 30;
   this.querySelector<HTMLElement>("[data-personal-chat-list-empty]")!.hidden = Boolean(list.children.length);
  } catch (reason) { if (this.isConnected) this.error(reason); }
 }
 private async changeBranch(event: QuestionBranchEvent) {
  const {command,complete} = event.detail;
  if (this.busy || this.activeReply() || !browserEnvironment(this).writable) { complete("Finish the current reply first."); return; }
  const source = this.querySelector<HTMLElement>(`[data-turn="${CSS.escape(command.source)}"]`);
  const top = source?.getBoundingClientRect().top;
  const oldUrl = new URL(location.href);
  try {
   if (command.action !== "select") {
    const saved = await this.send(undefined,{chatId:this.chatId,requestId:command.target,text:command.text,retry:false,
     editOf:{source:command.source,revision:command.revision,regenerate:command.action === "regenerate" ? true : undefined}});
    if (!saved) { complete(command.action === "regenerate" ? "The reply could not be regenerated. Your original is kept." : "The edited question could not be saved. Your original is kept."); return; }
   } else {
    await browserClient(this).request("chat/branch",{chatId:this.chatId,command});
    await this.refreshMessages();
   }
   if (oldUrl.searchParams.has("before")) {
    oldUrl.searchParams.delete("before"); await this.openConversation(oldUrl); return;
   }
   const target = this.querySelector<HTMLElement>(`[data-turn="${CSS.escape(command.target)}"],[data-chat-job="${CSS.escape(command.target)}"]`);
   if (target && top !== undefined) this.scroller.scrollBy({top:target.getBoundingClientRect().top-top,behavior:"instant"});
   target?.querySelector<HTMLElement>("[data-copy]")?.focus({preventScroll:true});
   complete();
  } catch (error) { complete(errorMessage(error)); }
 }
 private dropPreview() {
  this.preview?.controller.abort();
  this.preview = undefined;
 }
 private prepareConversation(link: HTMLAnchorElement) {
  if (this.busy || link.dataset.chatLink === this.chatId || link.origin !== location.origin ||
      this.closest("matie-official-playground") || document.hidden || this.preview?.href === link.href) return;
  this.dropPreview();
  const controller = new AbortController();
  // Keep at most one pending choice, scoped to this open menu. Never persist a transcript.
  const page = readRegion(this, link.href, controller.signal).catch(() => undefined);
  this.preview = { href: link.href, at: Date.now(), controller, page };
 }
 private async openConversation(url: URL, historyNavigation = false) {
  this.navigation?.abort();
  const preview = this.preview?.href === url.href && Date.now() - this.preview.at < 10_000 ? this.preview : undefined;
  if (preview) this.preview = undefined;
  else this.dropPreview();
  const controller = preview?.controller ?? new AbortController();
  this.navigation = controller;
  const status = this.querySelector<HTMLElement>("[data-personal-opening]")!;
  status.hidden = false;
  this.form.inert = true;
  this.querySelector<HTMLDetailsElement>("[data-personal-chat-menu]")!.open = false;
  try {
   const prepared = await preview?.page;
   if (controller.signal.aborted || !this.isConnected) return;
   const fresh = prepared ?? await readRegion(this, url.href, controller.signal);
   if (controller.signal.aborted || !this.isConnected) return;
   if (browserEnvironment(fresh).draftScope !== browserEnvironment(this).draftScope) { location.assign(url.href); return; }
   if ((fresh.dataset.chatId ?? "") !== (url.searchParams.get("chat") ?? "")) throw new Error("This conversation could not be opened. Try again.");
   if (!historyNavigation && url.href !== location.href) {
    if (this.closest("[data-native-panels]")) history.replaceState(history.state, "", url);
    else history.pushState(history.state, "", url);
   }
   this.replaceWith(fresh);
   fresh.querySelector<HTMLElement>("[data-personal-chat-menu] summary")?.focus({ preventScroll: true });
  } catch (reason) {
   if (controller.signal.aborted) return;
   this.error(reason);
  } finally {
   if (this.navigation === controller) this.navigation = undefined;
   if (!controller.signal.aborted) { status.hidden = true; this.form.inert = false; }
  }
 }
 private async handleClick(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>("button, a") : null;
  if (!target) return;
  if (target instanceof HTMLAnchorElement && target.matches("[data-chat-link],[data-personal-new-chat]") && !this.closest("matie-official-playground")
      && target.origin === location.origin && !target.target && !event.defaultPrevented && !event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey && event.button === 0) {
   event.preventDefault();
   if (target.href === location.href && !this.navigation) {
    this.querySelector<HTMLDetailsElement>("[data-personal-chat-menu]")!.open = false;
    return;
   }
   await this.openConversation(new URL(target.href)); return;
  }
  if (target.hasAttribute("data-personal-jump")) { this.following = true; this.jump(); return; }
  const job = target.closest<HTMLElement>("[data-chat-job]");
  if (job && target.dataset.chatJobAction) {
   try {
    await browserClient(this).request("chat/queue/action", { chatId: this.chatId, id: job.dataset.chatJob, action: target.dataset.chatJobAction });
    await this.refreshMessages();
   } catch (reason) { this.error(reason); }
   return;
  }
  if (target.hasAttribute("data-chat-primary") && target.getAttribute("type") === "button") {
   const id = this.activeReply();
   if (!id || this.stopping || !browserEnvironment(this).writable) return;
   this.stopping = true; this.controls();
   try {
    if (this.background) await browserClient(this).request("chat/queue/action", { chatId: this.chatId, id, action: "stop" });
    else { await browserClient(this).request("chat/stop", { id }); this.stream?.abort(); }
    await this.refreshMessages();
   } catch (reason) { this.error(reason); }
   finally { this.stopping = false; this.controls(); }
   return;
  }
  if (this.busy) return;
  if (target.hasAttribute("data-reload-chat")) await this.refreshMessages();
  if (target.hasAttribute("data-more-chats")) await this.moreChats();
  if (target.dataset.retryTurn) await this.send(this.turns.find(turn => turn.id === target.dataset.retryTurn));
  if (target instanceof HTMLAnchorElement && target.hasAttribute("data-earlier-chat")) { event.preventDefault(); await this.refreshMessages(target.href, true); }
 }
}
if (!customElements.get("matie-personal-chat")) customElements.define("matie-personal-chat", MatiePersonalChat);
