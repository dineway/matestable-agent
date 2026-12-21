import { fileURLToPath } from "node:url";

/** @typedef {{ value: string, label: string, image?: string, detail?: string }} Option */
/** @typedef {{ id: string, label: string, type: "text" | "textarea" | "email" | "url" | "select" | "radio" | "checklist", required?: boolean, options?: Option[], moreOptions?: Option[][], source?: "first-choices" | "fallback", value?: string, help?: string, maxLength?: number, otherLabel?: string, when?: {field: string, value: string | string[]}, stacked?: boolean }} Field */
/** @typedef {{ id: string, lang?: "en" | "zh", title: string, summary?: string[], fields: Field[], allowSkip?: boolean }} OnboardingForm */
/** @typedef {{ sendFollowUpMessage?: (message: { prompt: string, title: string }) => Promise<unknown>, widgetState?: object, setWidgetState?: (state: object) => Promise<void> }} ChoiceHost */

const textEscape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const identifier = /^[a-z][a-z0-9-]{0,49}$/;
const fieldTypes = new Set(["text", "textarea", "email", "url", "select", "radio", "checklist"]);
const otherChoice = "__other__";
const imageData = /^data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/;
const presetId = /^[a-z0-9-]+\/[a-z0-9-]+$/;

function lookSets(field) {
 const rest = field?.moreOptions ?? [];
 if (!Array.isArray(rest) || rest.length > 3 || !Array.isArray(field?.options) ||
     (rest.length && field.options.length !== 5) || rest.some(set => !Array.isArray(set) || set.length !== 5))
  throw Error("Use up to four sets of five official looks.");
 return [field.options, ...rest];
}

/** @param {OnboardingForm} spec */
function validate(spec, native = false) {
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
   const options = spec.id === "identity" && field.id === "avatar" ? lookSets(field).flat() : field.options;
   if (!Array.isArray(options) || !options.length || (spec.id !== "roster" && options.length > 32) ||
       options.some(option => !option || typeof option.value !== "string" || !option.value || option.value === otherChoice || typeof option.label !== "string" || !option.label.trim()) ||
       new Set(options.map(option => option.value)).size !== options.length)
    throw new Error(`Supply distinct options for ${field.id}.`);
   if (options.some(option => option.image !== undefined && (field.type !== "radio" || typeof option.image !== "string" || !(imageData.test(option.image) || native && spec.id === "identity" && field.id === "avatar" && /^https?:\/\//.test(option.image)))))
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
  more: "Show 5 more", previous: "Previous 5", first: "First 5", keeping: "Keeping {look} until you choose another look.",
  retry: "Retry official looks", request: "Ask for more looks", ask: "Please fetch more Matie looks from the official first-choices API. Keep this draft open. I haven’t submitted it.",
  unavailable: "The official looks couldn’t load. These are backup names.",
  edit: "Edit", choose: "Choose an option", send: "Send to Agent", copy: "Copy reply", copied: "Copied. Paste your reply into the Agent chat.",
  manual: "Copy this reply into the Agent chat", skip: "Skip for now", blank: "Enter a value.", tooLong: "Use {limit} characters or fewer.",
  custom: "Your answer", sent: "Check your chat for the reply.", empty: "I haven’t answered this step yet.",
  prompt: "Here are my answers.", skipped: "I’d like to skip this step for now.", clear: "Clear answer", sending: "Sending…",
 },
 zh: {
  more: "换一批", previous: "上一批", first: "回到首批", keeping: "已保留 {look}，可直接发送或改选。",
  retry: "重试官网", request: "请 Agent 获取更多", ask: "请从官网 first-choices 接口再取一批 Matie 头像。保留当前草稿，暂不提交。",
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
   const sets = lookSets(field);
   const multiple = sets.length > 1;
   const browse = multiple ? `<span class="matie-browse">
    <button type="button" class="btn btn-ghost" data-previous hidden>${copy.previous}</button>
    <button type="button" class="btn btn-ghost" data-more><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10a8 8 0 0 0-14-3L3 10m0-6v6h6M4 14a8 8 0 0 0 14 3l3-3m0 6v-6h-6"/></svg><span>${copy.more}</span><span hidden>${copy.first}</span></button>
   </span>` : "";
   const pages = sets.map((set, i) => `<div class="matie-looks" data-look-set="${i}"${i ? " hidden" : ""}>${renderOptions(set)}</div>`).join("");
   const request = multiple || field.source ? `<button type="button" class="btn btn-ghost" data-action="refresh" data-request="${textEscape(copy.ask)}"${multiple ? " hidden" : ""}>${field.source === "fallback" ? copy.retry : copy.request}</button>` : "";
   return `<fieldset class="matie-choice-field" ${fieldAttributes}${helpAttr} aria-labelledby="${id}-title">
    <legend class="matie-look-title"><span><span id="${id}-title">${label}</span>${browse}</span></legend>
    ${pages}${help}
    <div class="matie-look-note"><p class="text-small" data-keeping="${copy.keeping}" aria-live="polite"></p>${request}</div>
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

function connectForm(rootId) {
 const root = document.getElementById(rootId);
 const form = root.querySelector("form");
 const fields = [...form.querySelectorAll("[data-field]")];
 const buttons = [...form.querySelectorAll("button[data-action]")];
 const sendButton = form.querySelector('[data-action="submit"]');
 const amend = root.querySelector("[data-amend]");
 const controls = form.querySelector(".matie-choice-fields");
 const actions = form.querySelector(".viz-row");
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
     const set = looks.length > 5 ? String(Math.floor(index / 5) + 1) : "";
     prefix = set + String.fromCharCode(65 + index % 5) + ". ";
    }
   }
   const question = field.dataset.label;
   answers.push(`- ${question} — ${prefix}${value.replaceAll("\n", "\n  ")}`);
  }
  return answers;
 };

 const refresh = () => {
  if (!sending) sendButton.textContent = direct() ? root.dataset.send : root.dataset.copy;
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
  const sets = [...form.querySelectorAll("[data-look-set]")];
  const more = form.querySelector("[data-more]");
  const previous = form.querySelector("[data-previous]");
  const request = form.querySelector('[data-action="refresh"]');
  const keeping = form.querySelector("[data-keeping]");
  let page = Math.max(0, sets.findIndex(set => set.querySelector("input:checked")));
  const portrait = preview.querySelector("img");
  const touched = new Set();
  const draw = () => {
   const look = looks.find(input => input.checked);
   if (more) {
    sets.forEach((set, i) => { set.hidden = i !== page; });
    previous.hidden = page === 0;
    const last = page === sets.length - 1;
    request.hidden = !last;
    more.querySelector("span").hidden = last;
    more.lastElementChild.hidden = !last;
    const offPage = look && !sets[page].contains(look);
    const note = offPage ? keeping.dataset.keeping.replace("{look}", label(look)) : "";
    if (keeping.textContent !== note) keeping.textContent = note;
   }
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
   if (draft?.id !== root.dataset.draft) return;
   for (const field of [name, city]) {
    const value = draft[field.name];
    if (!touched.has(field.name) && typeof value === "string" && value.length <= field.maxLength && value !== field.value) {
     field.value = value;
     field.setCustomValidity("");
    }
   }
   const saved = looks.find(input => input.value === draft.avatar);
   if (saved && !touched.has("avatar")) saved.checked = true;
   if (!touched.has("page") && Number.isInteger(draft.page) && sets[draft.page]) page = draft.page;
  };
  const save = async () => {
   const privateContent = { id: root.dataset.draft, name: name.value, city: city.value, avatar: looks.find(input => input.checked)?.value ?? null, ...(more && { page }) };
   try { await host()?.setWidgetState?.({ modelContent: null, privateContent }); }
   catch { /* Private state is optional. The form remains editable in this reply. */ }
  };
  restore(host()?.widgetState);
  draw();
  const browse = delta => {
   touched.add("page");
   page = (page + delta + sets.length) % sets.length;
   draw();
   if (delta < 0 && !page) more.focus();
   void save();
  };
  more?.addEventListener("click", () => browse(1));
  previous?.addEventListener("click", () => browse(-1));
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
   if (event.target.name === "avatar") touched.add("page");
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
  if (action === "submit" && !form.reportValidity()) return;
  const answers = action === "submit" ? readAnswers() : [];
  if (!answers) return;
  const reply = action === "skip" ? root.dataset.skipped
   : answers.length ? [root.dataset.prompt, answers.join("\n")].join("\n\n") : root.dataset.empty;
  const prompt = action === "refresh" ? button.dataset.request : title + "\n\n" + reply;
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
     status.textContent = root.dataset.sent;
     if (action !== "refresh") {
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
.matie-onboarding-form header, .matie-onboarding-form ul { margin-block-end: var(--font-size-base, 1rem); }
.matie-onboarding-form [data-preview] { display: flex; align-items: center; gap: 1rem; }
.matie-onboarding-form [data-preview] img { inline-size: 5rem; block-size: 5rem; object-fit: contain; }
.matie-onboarding-form [data-preview] h2 { margin: 0; }
.matie-choice-fields--identity { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.matie-choice-fields--identity fieldset { grid-column: 1 / -1; }
.matie-choice-field { display: grid; align-content: start; gap: .4rem; min-inline-size: 0; }
.matie-edit.btn { display: flex; justify-content: space-between; gap: 1rem; width: 100%; height: auto; white-space: normal; text-align: start; }
.matie-edit [data-answer] { color: var(--foreground, CanvasText); flex: 1; }
.matie-choice-fields--taste { gap: .8rem; }
.matie-choice-fields--taste .matie-feedback { justify-content: end; }
.matie-choice-fields--taste [data-clear] { font-size: .8rem; padding-block: .2rem; height: auto; }
.matie-options { display: grid; grid-template-columns: minmax(0, 1fr); text-wrap: pretty; word-break: keep-all; }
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
.matie-look-title > span, .matie-look-note, .matie-browse { display: flex; align-items: center; flex-wrap: wrap; gap: .3rem; }
.matie-look-title > span, .matie-look-note { justify-content: space-between; }
.matie-look-note:not(:has(p:not(:empty), button:not([hidden]))) { display: none; }
.matie-browse, .matie-look-note button { margin-inline-start: auto; }
.matie-browse .btn, .matie-look-note .btn { display: inline-flex; gap: .35rem; align-items: center; min-block-size: 2.4rem; padding-inline: .55rem; font-size: var(--font-size-sm, .9rem); }
.matie-browse [data-more] { background: var(--secondary, ButtonFace); color: var(--secondary-foreground, ButtonText); }
.matie-browse [data-more]:hover { background: var(--accent, ButtonFace); }
.matie-look-note p:empty { display: none; }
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
 .matie-browse .btn { min-block-size: 44px; }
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

// Fetch only public choices. Names, city overrides and answers stay in the Agent workspace.
export async function identityForm({ origin = "https://matestable.com", lang = "en", avatar, name, city, batch, exclude = [] }, { embedPortraits = true } = {}) {
 const base = new URL(origin);
 if (base.href !== base.origin + "/" || (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))))
  throw Error("Use the official HTTPS origin or a local development origin.");
 const url = new URL("/api/matie/agent/first-choices", base);
 url.searchParams.set("lang", lang === "zh" ? "zh" : "en");
 url.searchParams.set("batches", "4");
 if (avatar) {
  if (!presetId.test(avatar)) throw Error("Use a public collection/slug for the look.");
  url.searchParams.set("include", avatar);
 }
 if (!Array.isArray(exclude) || exclude.length > 5 || exclude.some(id => typeof id !== "string" || !presetId.test(id)))
  throw Error("Exclude only the last five public preset IDs.");
 if (exclude.length) url.searchParams.set("exclude", exclude.join(","));
 let spec = batch && batch.fields?.[2]?.source !== "fallback" && structuredClone(batch);
 for (let attempt = 0; !spec && attempt < 2; attempt++) {
  const result = await fetch(url, { cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(4000) }).catch(() => null);
  if (result?.ok) spec = await result.json().catch(()=>null);
  else if (result && result.status < 500) break;
 }
 const offline = !spec;
 if (offline) spec = offlineIdentity(lang);
 const [start, pet, look] = spec.fields ?? [];
 if (spec.id !== "identity" || spec.fields?.length !== 3 || start?.id !== "city" || pet?.id !== "name" || look?.id !== "avatar" || !Array.isArray(look.options) || look.options.length !== 5)
  throw Error("Expected the starting city, name and five available looks.");
 if (city !== undefined) { start.value = city; delete start.help; }
 if (name !== undefined) pet.value = name;
 const sets = lookSets(look);
 if (avatar && sets.flat().some(option => option.value === avatar)) look.value = avatar;
 else if (avatar) delete look.value;
 if (offline) return spec;
 look.source = "first-choices";
 validate(spec, true);
 for (const { value, image } of sets.flat()) {
  if (!presetId.test(value) || image !== new URL("/images/matie/avatar/" + value + "/avatar.webp", base).href)
   throw Error("Invalid avatar choice.");
 }
 if (!embedPortraits) return spec;
 const embed = async ({ value, label, image }) => {
  for (let attempt = 0; attempt < 2; attempt++) {
   try {
    const response = await fetch(new URL(image), { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(5000) });
    if (response.status >= 500) continue;
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/webp")) break;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 120000) break;
    return { value, label, image: "data:image/webp;base64," + bytes.toString("base64") };
   } catch { /* Retry this portrait only. Its official label works even without an image. */ }
  }
  return { value, label };
 };
 const [first, ...more] = await Promise.all(sets.map(set => Promise.all(set.map(embed))));
 look.options = first;
 if (more.length) look.moreOptions = more;
 return spec;
}

export function accountForm({ name, lang = "en", playground, custody, signInOnly = false }) {
 const zh = lang === "zh";
 const destinations = [
  { value: "official", label: zh ? "在 Mate’s Table 玩" : "Play on Mate’s Table",
   detail: zh ? "官方管理游戏、旅行和城市编号。可以选择口味保存位置。" : "Mate’s Table manages the game, trips and city number. Choose where to keep your preferences." },
  { value: "connected", label: zh ? "用自己的游乐场，连接 Mate’s Table" : "My Playground connected to Mate’s Table",
   detail: zh ? "自己设计界面。游戏、旅行和编号仍在 Mate’s Table。" : "Design your own site. Mate’s Table keeps your game, trips and number." },
  { value: "self-hosted", label: zh ? "在自己的站点独立运行" : "Run everything on my site",
   detail: zh ? "游戏和口味都留在自己的站点。无需 Mate’s Table 账号，没有官方编号。" : "Your site keeps the game and your preferences. No Mate’s Table account or official number." },
 ];
 if (playground && !destinations.some(option => option.value === playground)) throw Error("Choose a supported Playground.");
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
 fields.push(
  { id: "setup", type: "radio", required: true, ...signedInModes, label: zh ? "登录 Mate’s Table" : "Sign in to Mate’s Table",
   options: [
    { value: "email", label: zh ? "邮箱验证码" : "Email code" },
    { value: "x", label: zh ? "用 X 继续" : "Continue with X",
     detail: zh ? "在网页完成登录。这里不需要填写邮箱。" : "Finish signing in on the website. No email needed here." },
   ] },
  { id: "email", type: "email", required: true, when: { field: "setup", value: "email" }, label: zh ? "你的邮箱" : "Your email address",
   help: zh ? "已有账号请用注册邮箱。第一次使用？验证邮箱后会自动创建账号。" : "Already have an account? Use its email. New here? We’ll create an account when you verify your email." },
 );
 return { id: "account", lang, title: zh ? `设置 ${name}` : `Set up ${name}`, fields };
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

export function firstMealForm({name, questions, lang = "en"}) {
 if (!Array.isArray(questions) || questions.length < 2 || questions.length > 3 ||
     questions.some(q => typeof q !== "string" || !q.trim() || q.trim().length > 1000) || new Set(questions).size !== questions.length)
  throw Error("Write two or three distinct meal decisions from this owner’s current context.");
 const zh = lang === "zh";
 return {id:"first-meal",lang,summary:[zh ? "选中的问题也会放入专属聊天框。你可以修改，点发送后才会发出。" : "Your question will also open in your private chat as an editable, unsent draft."],title:zh ? `让 ${name} 帮你选一餐` : `Plan a meal with ${name}`,
  fields:[{id:"meal",type:"radio",maxLength:1000,label:zh ? "这次想解决什么？" : "What would help right now?",required:true,
   options:questions.map((label,index)=>({value:String(index+1),label})),otherLabel:zh ? "我有别的想法" : "I have something else in mind"}]};
}

/** @param {OnboardingForm} spec */
export function renderOnboardingForm(spec) {
 validate(spec);
 const rootId = `matie-onboarding-${spec.id}`;
 const lang = spec.lang === "zh" ? "zh" : "en";
 const copy = labels[lang];
 const fields = spec.fields.map(field => renderField(field, rootId, copy, spec.id === "first-taste")).join("\n");
 const summary = spec.summary?.length === 1 ? `<p class="matie-summary">${textEscape(spec.summary[0])}</p>`
  : spec.summary?.length ? `<ul>${spec.summary.map(line => `<li>${textEscape(line)}</li>`).join("")}</ul>` : "";
 const skip = spec.allowSkip ? `<button class="btn" type="button" data-action="skip" disabled>${copy.skip}</button>` : "";
 const script = `(${connectForm.toString()})(${JSON.stringify(rootId)});`;
 const identity = spec.id === "identity";
 const layout = identity ? " matie-choice-fields--identity" : spec.id === "first-taste" ? " matie-choice-fields--taste" : "";
 const title = `<h2>${textEscape(spec.title)}</h2>`;
 const header = identity
  ? `<header data-preview><img alt="" hidden><div>${title}<p class="text-muted"></p></div></header>`
  : `<header>${title}</header>`;
 const html = `<section class="matie-onboarding-form" id="${rootId}" lang="${lang}"${identity ? ` data-draft="${crypto.randomUUID()}"` : ""} data-send="${copy.send}" data-copy="${copy.copy}" data-copied="${copy.copied}" data-sent="${copy.sent}" data-sending="${copy.sending}" data-blank="${copy.blank}" data-too-long="${copy.tooLong}" data-prompt="${copy.prompt}" data-skipped="${copy.skipped}" data-empty="${copy.empty}">
 ${header}
 ${summary}
 <form method="dialog">
  <div class="matie-choice-fields${layout}">${fields}</div>
  <div class="viz-row"><button class="btn btn-primary" type="button" data-action="submit" disabled>${copy.send}</button>${skip}</div>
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
  batch = Object.hasOwn(stages, spec.stage) ? await stages[spec.stage](spec, { embedPortraits: !native }) : spec;
  if (native) {
   validate(batch, true);
   await writeFile(output, JSON.stringify(batch) + "\n", { flag: "wx", mode: 0o600 });
   return;
  }
 }
 const { html } = renderOnboardingForm(batch);
 await writeFile(output, html, { flag: "wx", mode: 0o600 });
}

if (import.meta.main ?? (import.meta.url?.startsWith("file:") && process.argv[1]?.endsWith("onboarding-form.mjs"))) {
 run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
 });
}
