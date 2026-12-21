import { fileURLToPath } from "node:url";

/** @typedef {{ value: string, label: string, image?: string, detail?: string }} Option */
/** @typedef {{ id: string, label: string, type: "text" | "textarea" | "email" | "url" | "select" | "radio" | "checklist", required?: boolean, options?: Option[], source?: "first-choices" | "fallback", value?: string, help?: string, maxLength?: number, otherLabel?: string, when?: {field: string, value: string | string[]}, stacked?: boolean }} Field */
/** @typedef {{ id: string, lang?: "en" | "zh", title: string, summary?: string[], fields: Field[], allowSkip?: boolean, pendingPlayground?: boolean, replaces?: string[] }} OnboardingForm */
/** @typedef {{ sendFollowUpMessage?: (message: { prompt: string, title: string }) => Promise<unknown>, widgetState?: object, setWidgetState?: (state: object) => Promise<void> }} ChoiceHost */

const textEscape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const identifier = /^[a-z][a-z0-9-]{0,49}$/;
const fieldTypes = new Set(["text", "textarea", "email", "url", "select", "radio", "checklist"]);
const otherChoice = "__other__";
const imageData = /^data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/;
const presetId = /^[a-z0-9-]+\/[a-z0-9-]+$/;

/** @param {OnboardingForm} spec */
function validate(spec) {
 if (!spec || typeof spec.id !== "string" || !identifier.test(spec.id) || typeof spec.title !== "string" || !spec.title.trim() ||
     !Array.isArray(spec.fields) || !spec.fields.length || spec.fields.length > 8)
  throw new Error("Use a batch ID, title and one to eight fields.");
 if (spec.summary !== undefined && (!Array.isArray(spec.summary) || spec.summary.length > 8 || spec.summary.some(line => typeof line !== "string")))
  throw new Error("Summaries must contain up to eight text lines.");
 const previous = new Map();
 for (const field of spec.fields) {
  if (!field || typeof field.id !== "string" || !identifier.test(field.id) || previous.has(field.id) || !fieldTypes.has(field.type) || typeof field.label !== "string" || !field.label.trim())
   throw new Error("Use unique field IDs, supported field types and visible labels.");
  if (field.when !== undefined) {
   const parent = previous.get(field.when?.field);
   const values = [field.when?.value].flat();
   if (!parent || !["radio", "select"].includes(parent.type) || !values.length || values.some(value => !parent.options.some(option => option.value === value)))
    throw new Error(`Show ${field.id} only for an option in an earlier single choice.`);
  }
  previous.set(field.id, field);
  if (field.type === "select" || field.type === "radio" || field.type === "checklist") {
   const options = field.options;
   if (!Array.isArray(options) || !options.length || (spec.id !== "roster" && options.length > 32) ||
       options.some(option => !option || typeof option.value !== "string" || !option.value || option.value === otherChoice || typeof option.label !== "string" || !option.label.trim()) ||
       new Set(options.map(option => option.value)).size !== options.length)
    throw new Error(`Supply distinct options for ${field.id}.`);
   if (options.some(option => option.image !== undefined && (field.type !== "radio" || typeof option.image !== "string" || !imageData.test(option.image))))
    throw new Error("Use embedded PNG, WebP, or JPEG images for radio choices.");
   if (options.some(option => option.detail !== undefined && (field.type !== "radio" || typeof option.detail !== "string")))
    throw new Error("Use text for the effect of a single choice.");
  }
  if (field.maxLength !== undefined && (!Number.isInteger(field.maxLength) || field.maxLength < 1 || field.maxLength > 2000))
   throw new Error(`Choose a maximum length from 1 to 2000 for ${field.id}.`);
  if (field.required && field.type === "checklist") throw new Error("Use a separate select field for a required decision.");
 }
 if (spec.id === "identity" && (previous.get("city")?.type !== "text" || previous.get("name")?.type !== "text" || previous.get("avatar")?.type !== "radio"))
  throw new Error("Identity needs a city, name and look.");
}

const labels = {
 en: {
  more: "Show 5 more", retry: "Retry official looks",
  load: "Use a network-enabled workspace (Work in ChatGPT) to fetch the complete raw Matie form file.",
  ask: "Show five new original WebP portraits in a private inline visualization.",
  retryAsk: "Retry the five original WebP portraits in a private inline visualization.",
  review: "You can review your name and city in the chat message before requesting more looks.",
  prefill: "Prefill my draft in this chat only ({edits}).",
  destination: "Show clickable options for where to play. No defaults or extra images. For either Mate’s Table option, ask only about Taste storage and email code or X together.",
  playground: "Continue private Playground setup",
  resume: "Continue setting up my private Playground with the official Matie starter. Reuse my confirmed choices and any existing Site for this Matie. Verify my access before sharing a link with me.",
  next: "Keep the remaining setup choices clickable in this chat.",
  editable: "You can keep editing this draft.",
  unsent: "Your draft is still here. You can request more looks again.",
  unavailable: "The official looks couldn’t load. These are backup names.",
  edit: "Edit", choose: "Choose an option", send: "Send to Agent", copy: "Copy reply", copied: "Copied. Paste your reply into the Agent chat.",
  manual: "Copy this reply into the Agent chat", skip: "Skip for now", blank: "Enter a value.", tooLong: "Use {limit} characters or fewer.",
  custom: "Your answer", sent: "Check your chat for the reply.", empty: "I haven’t answered this step yet.",
  prompt: "Here are my answers.", skipped: "I’d like to skip this step for now.", clear: "Clear answer", sending: "Sending…",
 },
 zh: {
  more: "换一批", retry: "重试官网",
  load: "请用联网工作区（在 ChatGPT 中使用 Work）读取完整的官网 Matie 表单文件。",
  ask: "换一批头像，在当前对话中内嵌显示五张 WebP 原图。",
  retryAsk: "重试获取官网 Matie 头像，在当前对话中内嵌显示五张 WebP 原图。",
  review: "换一批时，可在发送前确认聊天消息里的名字和城市。",
  prefill: "仅在当前对话中回填草稿（{edits}）。",
  destination: "请让我点选在哪里玩。不要预选或额外配图。两种使用 Mate’s Table 的模式都只问两项，让我一起点选口味保存位置和登录方式（邮箱验证码或 X）。",
  playground: "继续设置私密游乐场",
  resume: "请用官方 Matie 模板继续设置我的私密游乐场。沿用已确认的选择和这只 Matie 已有的站点，验证我能访问后再把链接发给我。",
  next: "后续选择请继续让我在对话里点选。",
  editable: "你可以继续编辑当前草稿。",
  unsent: "草稿已保留，可以重新请求头像。",
  unavailable: "官网头像暂时无法加载，当前显示备用名字。",
  edit: "修改", choose: "请选择", send: "发送给 Agent", copy: "复制回复", copied: "已复制，请粘贴到 Agent 对话。",
  manual: "将这条回复复制到 Agent 对话", skip: "暂时跳过", blank: "请输入内容。", tooLong: "请将内容缩短到 {limit} 个字符以内。",
  custom: "你的答案", sent: "请在对话中查看回复。", empty: "这一步我暂时没有要补充的。",
  prompt: "这是我的回答。", skipped: "我想先跳过这一步。", clear: "清除选择", sending: "正在发送…",
 },
};

/** @param {Field} field */
function renderField(field, rootId, copy, interview) {
 const id = `${rootId}-${field.id}`;
 const name = textEscape(field.id);
 const label = textEscape(field.label);
 const fieldAttributes = `data-field="${name}" data-label="${label}"` +
  (field.when ? ` data-when="${field.when.field}" ${Array.isArray(field.when.value) ? `data-any="${textEscape(JSON.stringify(field.when.value))}"` : `data-is="${textEscape(field.when.value)}"`} hidden` : "");
 const value = field.type === "email" ? "" : textEscape(field.value ?? "");
 const required = field.required ? " required" : "";
 const helpId = `${id}-help`;
 const helpAttr = field.help ? ` aria-describedby="${helpId}"` : "";
 const help = field.help ? `<p class="text-small text-muted" id="${helpId}">${textEscape(field.help)}</p>` : "";
 const length = field.maxLength ?? (field.type === "email" ? 254 : 500);
 const otherLabel = (field.type === "radio" || field.type === "select") && field.otherLabel;
 const custom = otherLabel
  ? `<label class="matie-choice-field" data-other hidden><span>${copy.custom}</span><input class="form-control" type="text" maxlength="${length}" autocomplete="off" disabled></label>` : "";
 if (field.type === "checklist" || field.type === "radio") {
  const radio = field.type === "radio";
  const portraits = radio && field.id === "avatar" && !otherLabel;
  const choices = otherLabel ? [...field.options, { value: otherChoice, label: otherLabel }] : field.options;
  const renderOptions = choices => choices.map(option => {
   const detail = option.detail ? ` data-detail="${textEscape(option.detail)}"` : "";
   const control = `<input class="form-check-input" type="${radio ? "radio" : "checkbox"}" name="${name}" value="${textEscape(option.value)}"${detail}${required}${radio && option.value === field.value ? " checked" : ""}>`;
   const image = option.image ? `<img alt="" class="matie-choice-image" src="${textEscape(option.image)}">` : "";
   if (portraits) return `<label class="matie-look cursor-interaction">${image}<span class="text-small" data-option>${textEscape(option.label)}</span>${control}</label>`;
   return `<label class="form-check">${control}${image}<span class="form-check-label" data-option>${textEscape(option.label)}</span></label>`;
  }).join("");
  if (portraits) {
   const retry = field.source === "fallback";
   const next = new URL("https://matestable.com/skills/matie-create/");
   if (copy === labels.zh) next.searchParams.set("lang", "zh");
   if (!retry && field.source) {
    if (choices.length !== 5 || choices.some(option => !presetId.test(option.value))) throw Error("Expected five public preset IDs.");
    next.searchParams.set("exclude", choices.map(option => option.value).join(","));
   }
   const request = [copy.load, retry ? copy.retryAsk : copy.ask, next.href].join(" ");
   const browse = field.source ? `<button type="button" class="btn btn-ghost matie-browse" data-action="refresh" data-request="${textEscape(request)}" data-editable="${copy.editable}" data-unsent="${copy.unsent}" disabled>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10a8 8 0 0 0-14-3L3 10m0-6v6h6M4 14a8 8 0 0 0 14 3l3-3m0 6v-6h-6"/></svg><span>${retry ? copy.retry : copy.more}</span>
   </button>` : "";
   return `<fieldset class="matie-choice-field" ${fieldAttributes}${helpAttr} aria-labelledby="${id}-title">
    <legend class="matie-look-title"><span><span id="${id}-title">${label}</span>${browse}</span></legend>
    <div class="matie-looks">${renderOptions(choices)}</div>${help}
   </fieldset>`;
  }
  const options = renderOptions(choices);
  const layout = radio && !otherLabel && !field.stacked ? "viz-row" : "matie-options";
  const detail = choices.some(option => option.detail) ? '<p class="text-small" data-effect aria-live="polite"></p>' : "";
  const clear = radio && !field.required ? `<button type="button" class="btn btn-ghost" data-clear hidden>${copy.clear}</button>` : "";
  const edit = interview ? `<button type="button" class="matie-edit btn btn-ghost" data-edit hidden><span data-answer></span>${copy.edit}</button>` : "";
  const feedback = detail || clear ? `<div class="matie-feedback">${detail}${clear}</div>` : "";
  return `<fieldset class="matie-choice-field" ${fieldAttributes}${helpAttr}><legend>${label}</legend>${edit}<div class="${layout}">${options}</div>${custom}${feedback}${help}</fieldset>`;
 }
 let control;
 if (field.type === "select") {
  const matched = field.options.some(option => option.value === field.value);
  const blank = `<option value=""${field.required ? " disabled" : ""}${matched ? "" : " selected"}>${copy.choose}</option>`;
  const options = field.options.map(option => `<option value="${textEscape(option.value)}"${option.value === field.value ? " selected" : ""}>${textEscape(option.label)}</option>`).join("");
  const other = field.otherLabel ? `<option value="${otherChoice}">${textEscape(field.otherLabel)}</option>` : "";
  control = `<select class="form-select" id="${id}" name="${name}"${required}${helpAttr}>${blank}${options}${other}</select>`;
 } else if (field.type === "textarea") {
  control = `<textarea class="form-control" id="${id}" name="${name}" rows="3" maxlength="${length}"${required}${helpAttr}>${value}</textarea>`;
 } else {
  control = `<input class="form-control" id="${id}" name="${name}" type="${field.type}" value="${value}" maxlength="${length}" autocomplete="off"${required}${helpAttr}>`;
 }
 return `<div class="matie-choice-field" ${fieldAttributes}><label class="form-label" for="${id}">${label}</label>${control}${help}${custom}</div>`;
}

// A new chat reply has its own widget state. Only the hosted form can
// offer edits in a reviewable message, separate from the public URL.
function chatDraft(form, note) {
 const edits = [form.querySelector('[name="name"]'), form.querySelector('[name="city"]')]
  .filter(input => input.value !== input.defaultValue && input.value.length <= input.maxLength)
  .map(input => input.closest("[data-field]").dataset.label + " " + JSON.stringify(input.value.trim()));
 return edits.length ? note.dataset.prefill.replace("{edits}", () => edits.join(note.closest("[lang]").lang === "zh" ? "，" : ", ")) : "";
}

function connectForm(rootId, reviewDraft) {
 const root = document.getElementById(rootId);
 const form = root.querySelector("form");
 const fields = [...form.querySelectorAll("[data-field]")];
 const buttons = [...form.querySelectorAll("button[data-action]")];
 const sendButton = form.querySelector('[data-action="submit"]');
 const amend = root.querySelector("[data-amend]");
 const controls = form.querySelector(".matie-choice-fields");
 const actions = sendButton.parentElement;
 const showSubmitted = sent => {
  controls.hidden = sent;
  actions.hidden = sent;
  amend.hidden = !sent;
  buttons.forEach(button => { button.disabled = sent; });
 };
 amend.addEventListener("click", () => {
  showSubmitted(false);
  status.textContent = "";
  controls.querySelector("input:not(:disabled),textarea:not(:disabled),select:not(:disabled)")?.focus();
 });
 const interview = form.querySelector(".matie-choice-fields--taste");
 const status = root.querySelector("[role=status]");
 const title = root.querySelector("h2").textContent;
 const manual = root.querySelector("[data-manual]");
 const messageField = manual.querySelector("textarea");
 const host = () => /** @type {Window & { openai?: ChoiceHost }} */ (window).openai;
 const direct = () => typeof host()?.sendFollowUpMessage === "function";
 const review = root.querySelector("[data-prefill]");
 const draftMessage = () => review && direct() ? reviewDraft(form, review) : "";
 const choice = field => field.querySelector('select, input[type="radio"]:checked');
 const label = input => input.closest("label").querySelector("[data-option]").textContent.trim();
 let sending = false;
 let revision = 0;

 const readAnswers = () => {
  const answers = [];
  for (const field of fields) {
   if (field.hidden) continue;
   const input = field.querySelector(".form-control:not([disabled])");
   const select = field.querySelector("select");
   const checked = [...field.querySelectorAll("input:checked")];
   const value = input ? input.value.trim()
    : select?.value ? select.selectedOptions[0].textContent.trim()
    : checked.map(label).join(", ");
   // Browsers enforce maxlength on typing but can accept longer prefilled answers.
   if (input && ((!value && input.required) || value.length > input.maxLength)) {
    input.setCustomValidity(value ? root.dataset.tooLong.replace("{limit}", String(input.maxLength)) : root.dataset.blank);
    input.reportValidity();
    return null;
   }
   if (!value) continue;
   let prefix = "";
   if (checked[0]?.name === "avatar") {
    const looks = [...field.querySelectorAll("input")];
    if (looks.filter(look => label(look) === value).length > 1) {
     const index = looks.indexOf(checked[0]);
     prefix = String.fromCharCode(65 + index) + ". ";
    }
   }
   const question = field.dataset.label;
   answers.push(`- ${question} — ${prefix}${value.replaceAll("\n", "\n  ")}`);
  }
  return answers;
 };

 const refresh = () => {
  if (!sending) sendButton.textContent = direct() ? root.dataset.send : root.dataset.copy;
  if (review) review.hidden = !draftMessage();
  const visible = new Map();
  for (const field of fields) {
   if (field.dataset.when) {
    const values = field.dataset.any ? JSON.parse(field.dataset.any) : [field.dataset.is];
    field.hidden = !values.includes(visible.get(field.dataset.when));
    for (const input of field.querySelectorAll("input, textarea, select")) input.disabled = field.hidden;
   }
   if (field.hidden) continue;
   const selected = choice(field);
   visible.set(field.dataset.field, selected?.value);
   const other = field.querySelector("[data-other]");
   if (other) {
    other.hidden = selected?.value !== "__other__";
    const input = other.querySelector("input");
    input.disabled = other.hidden;
    input.required = !other.hidden;
   }
   const effect = field.querySelector("[data-effect]");
   if (effect) {
    const text = selected?.dataset.detail ?? "";
    if (effect.textContent !== text) effect.textContent = text;
   }
   const clear = field.querySelector("[data-clear]");
   if (clear) clear.hidden = !selected;
  }
 };

 // Only the editable character draft can be restored by a host. Account,
 // interview and approval answers stay in the current form until submission.
 const preview = root.querySelector("[data-preview]");
 if (preview) {
  const name = form.querySelector('input[name="name"]');
  const city = form.querySelector('input[name="city"]');
  const looks = [...form.querySelectorAll('input[name="avatar"]')];
  const portrait = preview.querySelector("img");
  const touched = new Set();
  const draw = () => {
   const look = looks.find(input => input.checked);
   const src = look?.closest("label").querySelector("img")?.src;
   portrait.hidden = !src;
   if (src && portrait.src !== src) portrait.src = src;
   preview.querySelector("h2").textContent = name.value.trim() || title;
   preview.querySelector("p").textContent = [look && label(look), city.value.trim()].filter(Boolean).join(" · ");
   const estimate = city.closest("[data-field]").querySelector("p");
   if (estimate) estimate.hidden = city.value !== city.defaultValue;
  };
  const restore = state => {
   const draft = state?.privateContent;
   // A host can keep private state when replacing the row in the same widget.
   if (draft?.id !== root.dataset.draft && !(root.dataset.replaces && draft?.visible === root.dataset.replaces)) return;
   for (const field of [name, city]) {
    const value = draft[field.name];
    if (!touched.has(field.name) && typeof value === "string" && value.length <= field.maxLength && value !== field.value) {
     field.value = value;
     field.setCustomValidity("");
    }
   }
   const saved = looks.find(input => input.value === draft.avatar);
   if (saved && !touched.has("avatar")) saved.checked = true;
  };
  const save = async () => {
   const privateContent = { id: root.dataset.draft, name: name.value, city: city.value, avatar: looks.find(input => input.checked)?.value ?? null,
    ...(looks.length === 5 && { visible: looks.map(input => input.value).join(",") }) };
   try { await host()?.setWidgetState?.({ modelContent: null, privateContent }); }
   catch { /* Private state is optional. The form remains editable in this reply. */ }
  };
  restore(host()?.widgetState);
  draw();
  for (const image of form.querySelectorAll(".matie-look img")) {
   const missing = () => { image.remove(); draw(); };
   if (image.complete && !image.naturalWidth) missing();
   else image.addEventListener("error", missing, { once: true });
  }
  window.addEventListener("openai:set_globals", event => {
   restore(event.detail?.globals?.widgetState);
   draw();
  });
  form.addEventListener("input", event => {
   touched.add(event.target.name);
   draw();
   if (!event.isComposing) void save();
  });
  form.addEventListener("compositionend", save);
 }

 if (interview) {
  for (const field of fields) {
   const edit = field.querySelector("[data-edit]");
   const options = field.querySelector(".matie-options");
   if (!edit || !options || !field.querySelector("[data-clear]")) continue;
   const answer = edit.querySelector("[data-answer]");
   const fold = selected => {
    const compact = !!selected && selected.value !== "__other__";
    answer.textContent = compact ? label(selected) : "";
    options.hidden = compact;
    edit.hidden = !compact;
    if (compact && options.contains(document.activeElement)) edit.focus({ preventScroll: true });
   };
   edit.addEventListener("click", () => {
    fold(null);
    choice(field)?.focus({ preventScroll: true });
   });
   // Arrow keys click each radio as focus moves. Keep the group open until the owner leaves it.
   let navigating = false;
   options.addEventListener("keydown", event => {
    navigating = event.key.startsWith("Arrow");
    if (event.key === "Tab") options.addEventListener("focusout", () => fold(choice(field)), { once: true });
   });
   options.addEventListener("click", event => {
    if (event.target.matches('input[type="radio"]') && (!navigating || event.detail)) fold(event.target);
    navigating = false;
   });
   field.querySelector("[data-clear]").addEventListener("click", () => fold(null));
  }
 }

 const changed = () => {
  revision++;
  manual.hidden = true;
  messageField.value = "";
  status.textContent = "";
  refresh();
 };
 form.addEventListener("input", event => {
  event.target.setCustomValidity("");
  changed();
 });
 form.addEventListener("change", refresh);
 for (const clear of form.querySelectorAll("[data-clear]")) {
  clear.addEventListener("click", () => {
   const selected = choice(clear.closest("[data-field]"));
   selected.checked = false;
   selected.focus();
   changed();
  });
 }
 window.addEventListener("openai:set_globals", refresh);
 const respond = async button => {
  if (sending || !amend.hidden) return;
  const action = button.dataset.action;
  const keepsDraft = action === "refresh" || action === "playground";
  if (action === "submit" && !form.reportValidity()) return;
  const answers = action === "submit" ? readAnswers() : [];
  if (!answers) return;
  const reply = action === "skip" ? root.dataset.skipped
   : answers.length ? [root.dataset.prompt, answers.join("\n")].join("\n\n") : root.dataset.empty;
  const prompt = keepsDraft
   ? [button.dataset.request, action === "refresh" && draftMessage()].filter(Boolean).join("\n\n")
   : title + "\n\n" + reply;
  const submitted = revision;
  const actionTitle = button.textContent.trim();
  manual.hidden = true;
  status.textContent = "";
  sending = true;
  buttons.forEach(button => { button.disabled = true; });
  try {
   const client = host();
   if (typeof client?.sendFollowUpMessage === "function") {
    status.textContent = root.dataset.sending;
    await client.sendFollowUpMessage({ prompt, title: actionTitle });
    if (submitted === revision) {
     // A host can resolve the request even when the owner closes its confirmation.
     status.textContent = keepsDraft ? button.dataset.editable : root.dataset.sent;
     if (!keepsDraft) {
      showSubmitted(true);
      amend.focus();
     }
    }
   } else {
    await navigator.clipboard.writeText(prompt);
    if (submitted === revision) status.textContent = root.dataset.copied;
   }
  } catch {
   if (submitted !== revision) return;
   if (action === "refresh" && direct()) {
    status.textContent = button.dataset.unsent;
    return;
   }
   messageField.value = prompt;
   manual.hidden = false;
   messageField.focus();
   messageField.select();
  } finally {
   sending = false;
   if (amend.hidden) buttons.forEach(button => { button.disabled = false; });
   refresh();
  }
 };
 // Inline previews allow scripts while blocking native form submission.
 buttons.forEach(button => button.addEventListener("click", event => {
  if (event.detail <= 1) void respond(button);
 }));
 form.addEventListener("submit", event => event.preventDefault());
 form.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.repeat || event.isComposing || !event.target.matches('input:is([type="text"],[type="email"],[type="url"])')) return;
  event.preventDefault();
  void respond(sendButton);
 });
 refresh();
 buttons.forEach(button => { button.disabled = false; });
 performance.mark("matie-form-interactive");
}

const css = `
.matie-onboarding-form [hidden] { display: none !important; }
.matie-answered { display: flex; gap: .75rem; align-items: center; justify-content: space-between; }
.matie-answered [role=status]:empty { display: none; }
.matie-onboarding-form { container-type: inline-size; overflow-wrap: anywhere; color: var(--foreground, CanvasText); }
.matie-onboarding-form form, .matie-choice-fields { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--font-size-base, 1rem); }
.matie-onboarding-form form > .viz-row { display: flex; gap: .6rem; flex-wrap: wrap; }
.matie-onboarding-form header, .matie-onboarding-form ul { margin-block-end: var(--font-size-base, 1rem); }
.matie-onboarding-form [data-preview] { display: flex; align-items: center; gap: 1rem; }
.matie-onboarding-form [data-preview] img { inline-size: 5rem; block-size: 5rem; object-fit: contain; }
.matie-onboarding-form [data-preview] h2 { margin: 0; }
.matie-choice-fields--identity { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.matie-choice-fields--identity :is(fieldset, [data-prefill]) { grid-column: 1 / -1; }
.matie-choice-field { display: grid; align-content: start; gap: .4rem; min-inline-size: 0; }
.matie-edit.btn { display: flex; justify-content: space-between; gap: 1rem; width: 100%; height: auto; white-space: normal; text-align: start; }
.matie-edit [data-answer] { color: var(--foreground, CanvasText); flex: 1; }
.matie-choice-fields--taste { gap: .8rem; }
.matie-choice-fields--taste .matie-feedback { justify-content: end; }
.matie-choice-fields--taste [data-clear] { font-size: .8rem; padding-block: .2rem; height: auto; }
.matie-options { display: grid; grid-template-columns: minmax(0, 1fr); text-wrap: pretty; word-break: keep-all; }
.matie-choice-field > .viz-row { display: flex; flex-wrap: wrap; gap: .25rem; }
.matie-choice-field .form-check { display: flex; align-items: center; gap: .6rem; padding: .55rem .65rem; cursor: pointer; min-block-size: 44px; box-sizing: border-box; border-radius: .65rem; }
.matie-choice-field .form-check input { flex-shrink: 0; margin: 0; }
.matie-choice-field .form-check:has(:checked) { background: var(--accent, ButtonFace); }
.matie-choice-field .form-check:has(:focus-visible) { outline: 2px solid var(--ring, Highlight); }
.matie-choice-field .form-check-label { min-inline-size: 0; }
.matie-feedback { display: flex; gap: .5rem; align-items: center; }
.matie-feedback:not(:has([data-effect]:not(:empty), [data-clear]:not([hidden]))) { display: none; }
.matie-feedback [data-effect] { flex: 1; }
.matie-onboarding-form fieldset { border: 0; margin: 0; padding: 0; }
.matie-onboarding-form legend { margin-block-end: .4rem; font-weight: 500; }
.matie-onboarding-form p { margin: 0; }
.matie-onboarding-form .matie-summary { margin-block-end: .75rem; }
.matie-onboarding-form [data-manual] { margin-block-start: .75rem; }
.matie-onboarding-form :is([role=status], [data-effect]):empty, .matie-onboarding-form [hidden] { display: none; }
.matie-look-title { width: 100%; padding: 0; }
.matie-look-title > span { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .5rem; }
.matie-browse { margin-inline-start: auto; display: inline-flex; align-items: center; gap: .35rem; min-block-size: 2.4rem; padding-inline: .55rem; font-size: var(--font-size-sm, .9rem); background: var(--secondary, ButtonFace); color: var(--secondary-foreground, ButtonText); }
.matie-browse:hover { background: var(--accent, ButtonFace); }
.matie-looks { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: .4rem; }
.matie-look { display: grid; min-width: 0; grid-row: span 3; grid-template-rows: subgrid; justify-items: center; align-items: center; gap: .35rem; border-radius: .75rem; padding: .55rem .15rem .85rem; text-align: center; }
.matie-look [data-option] { grid-row: 2; max-width: 100%; }
.matie-look:has(:checked) { background: var(--accent, ButtonFace); }
.matie-look:has(:focus-visible) { outline: 2px solid var(--ring, Highlight); }
.matie-choice-image { display: block; inline-size: min(100%, 4rem); aspect-ratio: 1; object-fit: contain; }
.matie-look input { grid-row: 3; align-self: end; }
@container (width >= 40rem) {
 .matie-choice-fields--taste { grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr)); }
 .matie-choice-fields--taste fieldset:nth-child(3 of :not([hidden])) { grid-column: 1 / -1; }
}
@container (width < 27rem) {
 .matie-looks { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: .2rem; }
 .matie-look { grid-column: span 2; }
 .matie-look:nth-child(4) { grid-column: 2 / span 2; }
 .matie-browse { min-block-size: 44px; }
}
@container (width < 18rem) {
 .matie-choice-fields--identity { grid-template-columns: minmax(0, 1fr); }
}
`.trim();

function offlineIdentity(lang) {
 const zh=lang==="zh";
 const presets=[["bird/shadebird","Shadebird"],["cat/dimo","Dimo"],["dog/milo","Milo"],["exotic/capy","Capy"],["animal/junie","Junie"]];
 return {id:"identity",lang,title:zh?"创建你的 Matie":"Create your Matie",fields:[
  {id:"city",type:"text",label:zh?"出发城市":"Starting city",required:true,maxLength:100},
  {id:"name",type:"text",label:zh?"名字":"Matie name",required:true,maxLength:60,value:"Matie"},
  {id:"avatar",type:"radio",label:zh?"选择形象":"Choose a look",required:true,source:"fallback",help:labels[zh?"zh":"en"].unavailable,
   options:presets.map(([value,label])=>({value,label}))},
 ]};
}

function inlineLook(option, base) {
 const { value, label, image, imageData: embedded } = option ?? {};
 if (typeof value !== "string" || !presetId.test(value) ||
     (embedded !== undefined && image !== new URL("/images/matie/avatar/" + value + "/avatar.webp", base).href))
  throw Error("Invalid avatar choice.");
 // A resumed native batch has already replaced the public URL with its WebP.
 const src = embedded === undefined ? image : embedded;
 const prefix = "data:image/webp;base64,";
 if (typeof src !== "string" || !src.startsWith(prefix) || src.length > prefix.length + 160_000 || !imageData.test(src))
  throw Error("Expected an embedded official WebP portrait.");
 const bytes = Buffer.from(src.slice(prefix.length), "base64");
 if (bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.readUInt32LE(4) !== bytes.length - 8 ||
     bytes.toString("ascii", 8, 15) !== "WEBPVP8" || bytes.toString("base64") !== src.slice(prefix.length))
  throw Error("Invalid embedded WebP portrait.");
 return { value, label, image: src };
}

// Fetch only public choices. Names, city overrides and answers stay in the Agent workspace.
export async function identityForm({ origin = "https://matestable.com", lang = "en", avatar, name, city, batch, exclude = [] }) {
 const base = new URL(origin);
 if (base.href !== base.origin + "/" || (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))))
  throw Error("Use the official HTTPS origin or a local development origin.");
 const url = new URL("/api/matie/agent/first-choices", base);
 url.searchParams.set("lang", lang === "zh" ? "zh" : "en");
 if (!Array.isArray(exclude) || exclude.length > 5 || exclude.some(id => typeof id !== "string" || !presetId.test(id)))
  throw Error("Exclude only the last five public preset IDs.");
 if (avatar) {
  if (!presetId.test(avatar)) throw Error("Use a public collection/slug for the look.");
  if (!exclude.length) url.searchParams.set("include", avatar);
 }
 if (exclude.length) url.searchParams.set("exclude", exclude.join(","));
 const previous = batch?.fields?.[2]?.source === "first-choices" ? batch : undefined;
 let spec = !exclude.length && batch && batch.fields?.[2]?.source !== "fallback" && structuredClone(batch);
 for (let attempt = 0; !spec && attempt < 2; attempt++) {
  const result = await fetch(url, { cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(4000) }).catch(() => null);
  if (result?.ok) spec = await result.json().catch(()=>null);
  else if (result && result.status < 500) break;
 }
 if (!spec && exclude.length) throw Error("New looks unavailable. Keep the previous draft and retry.");
 const offline = !spec;
 if (offline) spec = offlineIdentity(lang);
 const [start, pet, look] = spec.fields ?? [];
 if (spec.id !== "identity" || spec.fields?.length !== 3 || start?.id !== "city" || pet?.id !== "name" || look?.id !== "avatar" || !Array.isArray(look.options) || look.options.length !== 5)
  throw Error("Expected the starting city, name and five available looks.");
 if (exclude.length) {
  spec.replaces = exclude;
  city ??= previous?.fields[0].value ?? "";
  name ??= previous?.fields[1].value;
 }
 if (city !== undefined) { start.value = city; delete start.help; }
 if (name !== undefined) pet.value = name;
 if (exclude.length && look.options.some(option => exclude.includes(option?.value)))
  throw Error("The new looks repeat a previous choice. Keep the current draft and retry.");
 if (exclude.length || avatar) delete look.value;
 if (avatar && look.options.some(option => option.value === avatar)) look.value = avatar;
 if (offline) return spec;
 look.source = "first-choices";
 delete look.moreOptions;
 look.options = look.options.map(option => inlineLook(option, base));
 validate(spec);
 return spec;
}

export function accountForm({ name, lang = "en", playground, custody, signInOnly = false, collectEmail = true }) {
 const zh = lang === "zh";
 const destinations = [
  { value: "official", label: zh ? "在 Mate’s Table 玩" : "Play on Mate’s Table",
   detail: zh ? "官方管理游戏、旅行和城市编号。可以选择口味保存位置。" : "Mate’s Table manages the game, trips and city number. Choose where to keep your preferences." },
  { value: "connected", label: zh ? "用自己的游乐场，连接 Mate’s Table" : "My Playground connected to Mate’s Table",
   detail: zh ? "自己设计界面。游戏、旅行和编号仍在 Mate’s Table。" : "Design your own site. Mate’s Table keeps your game, trips and number." },
  { value: "self-hosted", label: zh ? "在自己的站点独立运行" : "Run everything on my site",
   detail: zh ? "游戏和口味都留在自己的站点。无需 Mate’s Table 账号，没有官方编号。" : "Your site keeps the game and your preferences. No Mate’s Table account or official number." },
 ];
 const destination = destinations.find(option => option.value === playground);
 if (playground && !destination) throw Error("Choose a supported Playground.");
 if (custody && !["hosted", "independent"].includes(custody)) throw Error("Choose where to save Taste.");
 if (playground === "self-hosted") throw Error("Independent play needs no sign-in. Continue directly to First Taste.");
 const fields = [];
 const askDestination = !playground && !signInOnly;
 const signedInModes = askDestination ? { when: { field: "playground", value: ["official", "connected"] } } : {};
 if (askDestination) fields.push({
  id: "playground", type: "radio", label: zh ? "在哪里玩？" : "Where would you like to play?",
  required: true, stacked: true, options: destinations,
 });
 if (!signInOnly && !custody) fields.push({
  id: "custody", type: "radio", required: true, ...signedInModes,
  label: zh ? "在哪里私密保存口味偏好？" : "Where should your private food preferences live?",
  options: [{ value: "hosted", label: zh ? "我的 Mate’s Table 账号" : "My Mate’s Table account" },
   { value: "independent", label: zh ? "自己的站点" : "My own site" }],
 });
 fields.push({
  id: "setup", type: "radio", required: true, ...signedInModes, label: zh ? "登录 Mate’s Table" : "Sign in to Mate’s Table",
  options: [
   { value: "email", label: zh ? "邮箱验证码" : "Email code" },
   { value: "x", label: zh ? "用 X 继续" : "Continue with X",
    detail: zh ? "在网页完成登录。这里不需要填写邮箱。" : "Finish signing in on the website. No email needed here." },
  ],
 });
 if (collectEmail) fields.push({
  id: "email", type: "email", required: true, when: { field: "setup", value: "email" }, label: zh ? "你的邮箱" : "Your email address",
  help: zh ? "已有账号请用注册邮箱。第一次使用？验证邮箱后会自动创建账号。" : "Already have an account? Use its email. New here? We’ll create an account when you verify your email.",
 });
 return { id: "account", lang, title: zh ? `设置 ${name}` : `Set up ${name}`,
  ...(destination && {summary:[destination.label]}), fields };
}

export function rosterForm({name, city, pets, lang = "en"}) {
 const zh = lang === "zh";
 const current = pets.find(pet => pet.active);
 const cityName = value => String(value || "").split("-").map(word => word.charAt(0).toUpperCase()+word.slice(1)).join(" ");
 const options = [{value:"create", label:zh ? `创建并启用 ${name}（${cityName(city)}）` : `Create and activate ${name} in ${cityName(city)}`,
  detail:current ? (zh ? `当前的 ${current.name} 会变为未激活。你随时可以切回来。` : `Your current Matie, ${current.name}, will become inactive. You can switch back anytime.`) : undefined}];
 if (current) {
  const identity = [current.name, cityName(current.city), current.number].filter(Boolean).join(" · ");
  options.push({value:current.id, label:zh ? `继续使用 ${identity}（当前）` : `Keep using ${identity} (active)`,
   detail:zh ? `保留 ${current.name} 的编号，不创建 ${name}。` : `Keep ${current.name}’s number. ${name} won’t be created.`,
   ...(current.image ? {image:current.image} : {})});
 }
 options.push({value:"new-account", label:zh ? "连接新账号" : "Connect a new account",
  detail:zh ? `先保留 ${name} 的草稿，再登录另一个账号。` : `Keep ${name} as a draft while you sign in to another account.`});
 return {id:"roster",lang,title:zh ? "要使用哪只 Matie？" : "Which Matie would you like to use?",
  fields:[{id:"pet",type:"radio",required:true,stacked:true,label:zh ? "同一个账号的 Matie 共用口味偏好" : "All Matie on this account share your preferences",options}]};
}

export function firstTasteForm({ title, summary, questions, lang = "en" }) {
 if (!Array.isArray(questions) || !questions.length || questions.length > 3)
  throw Error("Ask one to three open meal decisions, or skip the form when nothing is missing.");
 const fields = questions.map(({ label, options, when }, index) => {
  if (!label?.trim() || !Array.isArray(options) || options.length !== 3 || new Set(options.map(option => option.label?.trim())).size !== 3)
   throw Error("Give each question three distinct suggested answers.");
  // Alternative follow-ups share a position. Later questions keep their number when a branch closes.
  const alternative = when ? questions.slice(0, index).findIndex(q => q.when?.field === when.field && q.when.value !== when.value) : -1;
  const number = (alternative >= 0 ? alternative : index) + 1;
  return {
   id: `q${index + 1}`, label: `Q${number}. ${label}`, type: "radio", when,
   options: options.map(({ label, detail }, i) => ({ value: String(i + 1), label, detail })),
   otherLabel: lang === "zh" ? "自己填写" : "Write my own answer",
  };
 });
 return { id: "first-taste", title, lang, summary, fields, allowSkip: true };
}

export function firstMealForm({name, questions, lang = "en", chatDraft = false, pendingPlayground = false}) {
 if (!Array.isArray(questions) || questions.length < 2 || questions.length > 3 ||
     questions.some(q => typeof q !== "string" || !q.trim() || q.trim().length > 1000) || new Set(questions).size !== questions.length)
  throw Error("Write two or three distinct meal decisions from this owner’s current context.");
 const zh = lang === "zh";
 return {id:"first-meal",lang,title:zh ? `让 ${name} 帮你选一餐` : `Plan a meal with ${name}`,
  ...(pendingPlayground === true && { pendingPlayground: true }),
  ...(chatDraft && {summary:[zh ? "选中的问题也会放入专属聊天框。你可以修改，点发送后才会发出。" : "Your question will also open in your private chat as an editable, unsent draft."]}),
  fields:[{id:"meal",type:"radio",maxLength:1000,label:zh ? "这次想解决什么？" : "What would help right now?",required:true,
   options:questions.map((label,index)=>({value:String(index+1),label})),otherLabel:zh ? "我有别的想法" : "I have something else in mind"}]};
}

/** @param {OnboardingForm} spec */
export function renderOnboardingForm(spec, { reviewRefresh = false } = {}) {
 validate(spec);
 const rootId = `matie-onboarding-${spec.id}`;
 const lang = spec.lang === "zh" ? "zh" : "en";
 const copy = labels[lang];
 const fields = spec.fields.map(field => renderField(field, rootId, copy, spec.id === "first-taste")).join("\n");
 const summary = spec.summary?.length === 1 ? `<p class="matie-summary">${textEscape(spec.summary[0])}</p>`
  : spec.summary?.length ? `<ul>${spec.summary.map(line => `<li>${textEscape(line)}</li>`).join("")}</ul>` : "";
 const skip = spec.allowSkip ? `<button class="btn" type="button" data-action="skip" disabled>${copy.skip}</button>` : "";
 const playground = spec.id === "first-meal" && spec.pendingPlayground === true
  ? `<button class="btn" type="button" data-action="playground" data-request="${textEscape(copy.resume)}" data-editable="${textEscape(copy.editable)}" disabled>${copy.playground}</button>` : "";
 const identity = spec.id === "identity";
 const continuing = ["account", "profile", "roster", "first-taste"].includes(spec.id);
 const prompt = identity ? copy.destination : continuing ? copy.next : copy.prompt;
 const skipped = continuing ? copy.skipped + " " + copy.next : copy.skipped;
 const review = identity && reviewRefresh
  ? `<p class="text-small text-muted" data-prefill="${copy.prefill}" hidden>${copy.review}</p>` : "";
 const script = `(${connectForm.toString()})(${JSON.stringify(rootId)}${review ? ", " + chatDraft.toString() : ""});`;
 const layout = identity ? " matie-choice-fields--identity" : spec.id === "first-taste" ? " matie-choice-fields--taste" : "";
 const title = `<h2>${textEscape(spec.title)}</h2>`;
 const header = identity
  ? `<header data-preview><img alt="" hidden><div>${title}<p class="text-muted"></p></div></header>`
  : `<header>${title}</header>`;
 const replaces = identity && spec.replaces?.length === 5 ? ` data-replaces="${textEscape(spec.replaces.join(","))}"` : "";
 const html = `<section class="matie-onboarding-form" id="${rootId}" lang="${lang}"${identity ? ` data-draft="${crypto.randomUUID()}"` : ""}${replaces} data-send="${copy.send}" data-copy="${copy.copy}" data-copied="${copy.copied}" data-sent="${copy.sent}" data-sending="${copy.sending}" data-blank="${copy.blank}" data-too-long="${copy.tooLong}" data-prompt="${textEscape(prompt)}" data-skipped="${textEscape(skipped)}" data-empty="${copy.empty}">
 ${header}
 ${summary}
 <form method="dialog">
  <div class="matie-choice-fields${layout}">${fields}${review}</div>
  <div class="viz-row"><button class="btn btn-primary" type="button" data-action="submit" disabled>${copy.send}</button>${skip}${playground}</div>
  <div class="matie-answered"><p class="text-small" role="status"></p>
   <button type="button" class="btn btn-ghost" data-amend hidden>${copy.edit}</button>
  </div>
 </form>
 <label class="matie-choice-field" data-manual hidden>${copy.manual}<textarea class="form-control" rows="3" readonly></textarea></label>
</section>
<style>${css}</style>
<script>${script}</script>
`;
 return { html, script, css };
}

async function run() {
 const { readFile, realpath, writeFile } = await import("node:fs/promises");
 if (import.meta.main !== true && await realpath(process.argv[1]).catch(() => null) !== fileURLToPath(import.meta.url)) return;
 let batch, output;
 if (process.argv[2] === "--identity") {
  const [origin, file, lang = "en", avatar] = process.argv.slice(3);
  if (!origin || !file) throw Error("Usage: node onboarding-form.mjs --identity <origin> <form.html> [lang] [collection/slug]");
  output = file;
  batch = await identityForm({ origin, lang, avatar });
 } else {
  const native = process.argv[2] === "--native";
  const [input, file, ...rest] = process.argv.slice(native ? 3 : 2);
  if (!input || !file || rest.length) throw new Error("Usage: node onboarding-form.mjs [--native] <batch.json> <output>");
  output = file;
  const source = await readFile(input, "utf8");
  let spec;
  try { spec = JSON.parse(source); }
  catch { throw new Error("The form specification is not valid JSON."); }
  const stages = { identity: identityForm, account: accountForm, roster: rosterForm, "first-taste": firstTasteForm, "first-meal": firstMealForm };
  if (native && !Object.hasOwn(stages, spec.stage)) throw Error("Choose a supported onboarding stage.");
  batch = Object.hasOwn(stages, spec.stage) ? await stages[spec.stage](spec) : spec;
  if (native) {
   validate(batch);
   await writeFile(output, JSON.stringify(batch) + "\n", { flag: "wx", mode: 0o600 });
   return;
  }
 }
 const { html } = renderOnboardingForm(batch);
 await writeFile(output, html, { flag: "wx", mode: 0o600 });
}

// A server bundle can be the main module even when it imports only the form renderer.
if (import.meta.url?.startsWith("file:") && process.argv?.[1]?.endsWith("onboarding-form.mjs")) {
 run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
 });
}
