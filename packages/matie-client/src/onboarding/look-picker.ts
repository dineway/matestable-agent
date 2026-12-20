import {
  avatarPreset,
  presetCatalog,
  presetPortrait,
  defaultPresetId,
} from "@matestable/matie-contracts/avatar-catalog";
import type { OnboardProgress } from "@matestable/matie-contracts/onboarding";
import { createMatieAvatar } from "../avatar/dom.ts";

interface Choice {
  preset: string;
  revision: number;
  locked: boolean;
}
export function setupLookPicker(root: HTMLElement, signal: AbortSignal) {
  const controls = root.querySelector<HTMLElement>("[data-look-picker]");
  if (!controls) return () => {};
  const back = controls.querySelector<HTMLButtonElement>("[data-look-back]")!,
    random = controls.querySelector<HTMLButtonElement>("[data-look-random]")!;
  const label = controls.querySelector<HTMLElement>("[data-look-label]")!,
    note = controls.querySelector<HTMLElement>("[data-look-note]")!;
  const input = root.querySelector<HTMLTextAreaElement>("[data-onboard-prompt]")!,
    initial = input.defaultValue;
  let run = "",
    key = "",
    revision = 0,
    locked = false,
    pending = false,
    history: string[] = [];
  const storeKey = () => "matie:onboard-look:" + run;
  function render() {
    const pet = avatarPreset(history.at(-1)) ?? avatarPreset(defaultPresetId)!;
    label.textContent = pet.name;
    back.disabled = pending || locked || history.length < 2;
    random.disabled = pending || locked;
    const old = root.querySelector<HTMLElement>("[data-swing-pet] [data-matie-avatar]");
    if (old && old.dataset.preset !== pet.id) {
      const image = createMatieAvatar({ src: presetPortrait(pet), alt: pet.name });
      image.style.width = "100%";
      image.style.height = "100%";
      image.dataset.preset = pet.id;
      old.replaceWith(image);
    }
    if (run === "preview") {
      const prompt = initial + " Use " + pet.name + " (preset " + pet.id + ") as my Matie’s look.";
      if (input.value !== prompt) {
        input.value = prompt;
        const feedback = root.querySelector("[data-onboard-copy-status]");
        if (feedback) feedback.textContent = "";
      }
    }
  }
  function remember() {
    try {
      localStorage.setItem(storeKey(), JSON.stringify(history));
    } catch {}
  }
  async function exchange(method: "GET" | "PUT", preset?: string) {
    const r = await fetch("/api/matie/onboard/look/", {
      method,
      signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: {
        Authorization: "Bearer look." + key,
        ...(method === "PUT" ? { "Content-Type": "application/json" } : {}),
      },
      body: method === "PUT" ? JSON.stringify({ preset, revision }) : undefined,
    });
    if (!r.ok && r.status !== 409)
      throw Error("Could not load your saved look. Reopen your private setup link to retry.");
    const state: Choice = await r.json();
    if (!avatarPreset(state.preset)) throw Error("The saved look is unavailable.");
    return state;
  }
  async function choose(undo: boolean) {
    if (pending || locked || (undo && history.length < 2)) return;
    const choices = presetCatalog.filter((p) => p.id !== history.at(-1));
    const candidate = undo ? history.at(-2)! : choices[Math.floor(Math.random() * choices.length)].id;
    const start = run;
    pending = true;
    note.textContent = "";
    render();
    try {
      if (key) {
        const state = await exchange("PUT", candidate);
        if (run !== start) return;
        revision = state.revision;
        locked = state.locked;
        if (state.preset !== candidate || locked) {
          history = [state.preset];
          note.textContent = locked ? "This look is registered." : "The selection changed in another tab.";
          remember();
          return;
        }
      }
      if (undo) history.pop();
      else history.push(candidate);
      history = history.slice(-100);
      remember();
    } catch {
      note.textContent = "Could not save this look. Try again.";
    } finally {
      if (start === run) {
        pending = false;
        render();
      }
    }
  }
  back.addEventListener("click", () => void choose(true), { signal });
  random.addEventListener("click", () => void choose(false), { signal });
  return (progress: OnboardProgress | null) => {
    const next = progress?.runId ?? "preview";
    const incoming = new URLSearchParams(location.hash.slice(1)).get("look");
    if (next !== "preview" && incoming && /^[a-f0-9]{64}$/.test(incoming))
      try {
        sessionStorage.setItem("matie:look-key:" + next, incoming);
      } catch {}
    let credential = incoming ?? "";
    try {
      credential = sessionStorage.getItem("matie:look-key:" + next) ?? credential;
    } catch {}
    if (progress?.destination) {
      controls.hidden = true;
      key = "";
      run = next;
      locked = true;
      history = [progress.preset ?? defaultPresetId];
      render();
      return;
    }
    if (run === next && key === credential) {
      if (!key && progress?.preset) {
        history = [progress.preset];
        render();
      }
      return;
    }
    run = next;
    key = credential;
    locked = false;
    pending = false;
    note.textContent = "";
    history = [];
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey()) ?? "[]");
      if (Array.isArray(saved))
        history = saved.filter((id) => typeof id === "string" && avatarPreset(id)).slice(-100);
    } catch {}
    if (!history.length || (!key && progress)) history = [progress?.preset ?? defaultPresetId];
    controls.hidden = !!progress && !key;
    render();
    if (key) {
      pending = true;
      render();
      exchange("GET")
        .then((state) => {
          if (run !== next || key !== credential || signal.aborted || controls.hidden) return;
          revision = state.revision;
          locked = state.locked;
          if (history.at(-1) !== state.preset) history = [state.preset];
          remember();
        })
        .catch((error) => {
          locked = true;
          note.textContent = error.message;
        })
        .finally(() => {
          if (run === next) {
            pending = false;
            render();
          }
        });
    }
  };
}
