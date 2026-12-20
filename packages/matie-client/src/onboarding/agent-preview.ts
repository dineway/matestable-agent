import { scenes, type TasteScene } from "./taste-scenes.ts";
import { pixelSweep } from "./pixel-sweep.ts";

const cueTimes = [1450, 1820, 2210];
const promptDuration = 1100;
const sendTime = 1310;
const replyDuration = 1500;

class MatieAgentPreview extends HTMLElement {
 private dispose?: () => void;

 connectedCallback() {
  this.dispose?.();
  const events = new AbortController(), options = { signal: events.signal };
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const tabs = Array.from(this.querySelectorAll<HTMLButtonElement>("[data-demo-tab]"));
  const links = Array.from(this.querySelectorAll<HTMLAnchorElement>("[data-demo-open]"));
  const panels = Array.from(this.querySelectorAll<HTMLElement>("[data-demo-panel]"));
  const shell = this.querySelector<HTMLElement>("[data-demo-window]")!;
  const title = this.querySelector<HTMLElement>("[data-demo-title]")!;
  const replay = this.querySelector<HTMLButtonElement>("[data-demo-replay]")!;
  const sweep = this.querySelector<HTMLCanvasElement>("[data-demo-sweep]")!;
  let selected = 0;
  let pause = () => {};
  let stop = () => {};
  let endTransition = () => {};
  let observer: IntersectionObserver | undefined;
  let resize: ResizeObserver | undefined;
  const slot = this.parentElement;
  if (slot && !CSS.supports("zoom", "calc(1px / 1px)")) {
   const fit = () => {
    if (!slot.clientWidth) return;
    shell.style.width = "420px";
    shell.style.zoom = String(Math.min(1, slot.clientWidth / 420));
   };
   resize = new ResizeObserver(fit);
   resize.observe(slot);
   fit();
  }

  const play = () => {
   observer?.disconnect();
   stop();
   const panel = panels[selected];
   if (motion.matches || document.hidden || this.closest("[hidden]")) return;
   const transcript = panel.querySelector<HTMLElement>("[data-demo-transcript]")!;
   const result = panel.querySelector<HTMLElement>("[data-result]")!;
   const composer = panel.querySelector<HTMLElement>("[data-demo-composer]")!;
   const input = panel.querySelector<HTMLElement>("[data-demo-input]")!;
   const placeholder = input.dataset.placeholder ?? "";
   const command = Array.from(panel.querySelector("[data-demo-command]")!.textContent ?? "");
   const lines = Array.from(transcript.querySelectorAll<HTMLElement>("[data-demo-line]"), (row, index) => {
    const typing = row.querySelector<HTMLElement>("[data-demo-type]");
    const letters = Array.from(typing?.textContent ?? "");
    row.hidden = true;
    if (typing) typing.textContent = "";
    return { row, typing, letters, start: cueTimes[index] };
   });
   let frame = 0;
   let started: number | undefined;
   replay.textContent = "Show full demo";
   result.hidden = true;
   transcript.scrollTop = 0;
   transcript.dataset.playing = "";

   pause = () => cancelAnimationFrame(frame);
   stop = function finish() {
    cancelAnimationFrame(frame);
    for (const { row, typing, letters } of lines) {
     row.hidden = false;
     if (typing) { typing.textContent = letters.join(""); typing.removeAttribute("data-demo-caret"); }
    }
    delete transcript.dataset.playing;
    result.hidden = false;
    transcript.scrollTop = transcript.scrollHeight;
    delete composer.dataset.draft;
    input.textContent = placeholder;
    input.removeAttribute("data-demo-caret");
    if (stop === finish) {
     replay.textContent = "Replay demo";
     stop = () => {};
     pause = () => {};
    }
   };

   const tick = (now: number) => {
    started ??= now;
    const elapsed = now - started;
    if (elapsed >= cueTimes[2] + replyDuration || this.closest("[hidden]")) { stop(); return; }
    const composing = elapsed < cueTimes[0];
    const typedCharacters = Math.floor(elapsed * command.length / promptDuration);
    const draft = composing ? command.slice(0, typedCharacters).join("") : placeholder;
    if (input.textContent !== draft) {
     input.textContent = draft;
     input.scrollTop = composing ? input.scrollHeight : 0;
    }
    const draftState = !composing ? undefined
     : elapsed < promptDuration ? "typing"
     : elapsed < sendTime ? "ready" : "sending";
    input.toggleAttribute("data-demo-caret", draftState === "typing");
    if (draftState !== composer.dataset.draft) {
     if (draftState) composer.dataset.draft = draftState;
     else delete composer.dataset.draft;
    }
    let changed = false;
    for (const { row, typing, letters, start } of lines) {
     if (elapsed < start) break;
     if (row.hidden) { row.hidden = false; changed = true; }
     if (!typing) continue;
     const count = Math.min(letters.length, 1 + Math.floor((elapsed - start) * letters.length / replyDuration));
     const text = letters.slice(0, count).join("");
     if (typing.textContent !== text) { typing.textContent = text; changed = true; }
     typing.toggleAttribute("data-demo-caret", count < letters.length);
    }
    if (changed) transcript.scrollTop = transcript.scrollHeight;
    frame = requestAnimationFrame(tick);
   };
   frame = requestAnimationFrame(tick);
  };

  const changeScene = (panel: HTMLElement, key: TasteScene, replayPrompt = false) => {
   stop();
   const scene = scenes[key];
   panel.querySelector<HTMLElement>("[data-result]")!.dataset.view = key;
   panel.querySelector<HTMLElement>("[data-demo-photo]")!.hidden = key !== "photo";
   panel.querySelector("[data-demo-composer]")!.toggleAttribute("data-has-photo", key === "photo");
   panel.querySelector("[data-demo-command]")!.textContent = scene.prompt;
   panel.querySelector("[data-demo-memory]")!.textContent = scene.memory;
   panel.querySelector("[data-demo-type]")!.textContent = scene.reply;
   panel.querySelector("[data-demo-summary]")!.textContent = [scene.prompt, scene.memory, scene.reply].join(" ");
   panel.querySelectorAll("details[open]").forEach(tool => tool.removeAttribute("open"));
   panel.focus({ preventScroll: true });
   if (replayPrompt) play();
  };
  const clock = (minutes: number) => Math.floor(minutes / 60) - 12 + ":" + String(minutes % 60).padStart(2, "0") + " pm";
  panels.forEach(panel => {
   const time = panel.querySelector<HTMLInputElement>("[data-demo-time]")!;
   panel.querySelectorAll<HTMLButtonElement>("[data-scene]").forEach(control => {
    control.addEventListener("click", () => changeScene(panel, control.dataset.scene as TasteScene, control.dataset.scene === "photo"), options);
   });
   time.addEventListener("input", () => {
    const dinner = time.valueAsNumber;
    const times = [dinner - 20, dinner, dinner + 75].map(clock);
    for (const preview of panels) {
     const slider = preview.querySelector<HTMLInputElement>("[data-demo-time]")!;
     slider.value = time.value;
     slider.setAttribute("aria-valuetext", times[1]);
     preview.querySelectorAll("[data-plan-time]").forEach((node, i) => { node.textContent = times[i]; });
    }
   }, options);
  });
  const closeTools = (event: Event) => {
   if (!(event.target instanceof Element)) return;
   for (const tool of this.querySelectorAll<HTMLDetailsElement>("details[open]")) {
    if (!tool.contains(event.target)) tool.open = false;
   }
  };
  document.addEventListener("click", closeTools, options);
  this.addEventListener("keydown", event => {
   if (event.key !== "Escape") return;
   const tool = this.querySelector<HTMLDetailsElement>("details[open]");
   if (tool) { tool.open = false; tool.querySelector("summary")?.focus(); }
  }, options);

  const select = (index: number) => {
   endTransition();
   const outgoing = panels[selected];
   const incoming = panels[index];
   const animate = outgoing !== incoming && !motion.matches && !document.hidden;
   const finishOutgoing = stop;
   if (animate) {
    pause();
    stop = () => {};
   }
   selected = index;
   this.style.setProperty("--selected-tab", String(index));
   shell.dataset.agent = tabs[index].dataset.demoTab;
   title.textContent = tabs[index].getAttribute("aria-label");
   tabs.forEach((tab, i) => {
    links[i].hidden = i !== index || links[i].hasAttribute("data-start-chat");
    tab.tabIndex = i === index ? 0 : -1;
    tab.setAttribute("aria-selected", String(i === index));
    const panel = panels[i];
    panel.hidden = i !== index && !(animate && panel === outgoing);
    panel.inert = i !== index;
   });
   play();
   if (!animate) return;
   const cancelSweep = pixelSweep(sweep, incoming, () => endTransition());
   endTransition = () => {
    outgoing.hidden = true;
    finishOutgoing();
    cancelSweep();
    endTransition = () => {};
   };
  };

  tabs.forEach((tab, i) => {
   tab.addEventListener("click", () => select(i), options);
   tab.addEventListener("keydown", event => {
    const positions: Record<string, number> = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 };
    if (!Object.hasOwn(positions, event.key)) return;
    event.preventDefault();
    const index = (positions[event.key] + tabs.length) % tabs.length;
    select(index);
    tabs[index].focus();
   }, options);
  });
  const updateMotion = () => {
   if (motion.matches) { endTransition(); stop(); }
   replay.hidden = motion.matches;
  };
  replay.addEventListener("click", () => {
   if (panels[selected].querySelector("[data-playing]")) stop();
   else play();
  }, options);
  document.addEventListener("visibilitychange", () => { if (document.hidden) { endTransition(); stop(); } }, options);
  motion.addEventListener("change", updateMotion, options);
  updateMotion();

  observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) play(); }, { threshold: .3 });
  observer.observe(this);
  this.dispose = () => { events.abort(); observer?.disconnect(); resize?.disconnect(); endTransition(); stop(); };
 }

 disconnectedCallback() { this.dispose?.(); }
}

if (!customElements.get("matie-agent-preview")) customElements.define("matie-agent-preview", MatieAgentPreview);
