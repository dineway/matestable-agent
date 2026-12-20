import {
  avatarPreset,
  presetCatalog,
  presetPortrait,
  defaultPresetId,
} from "@matestable/matie-contracts/avatar-catalog";
import type { OnboardProgress } from "@matestable/matie-contracts/onboarding";
import { createMatieAvatar } from "../avatar/dom.ts";

// A preview can suggest a look in the opening prompt. Only the Agent can update a run.
export function setupLookPicker(root: HTMLElement, signal: AbortSignal) {
  const controls = root.querySelector<HTMLElement>("[data-look-picker]");
  if (!controls) return () => {};
  const back = controls.querySelector<HTMLButtonElement>("[data-look-back]")!;
  const random = controls.querySelector<HTMLButtonElement>("[data-look-random]")!;
  const label = controls.querySelector<HTMLElement>("[data-look-label]")!;
  const input = root.querySelector<HTMLTextAreaElement>("[data-onboard-prompt]")!;
  const initial = input.defaultValue;
  const previewKey = "matie:onboard-look:preview";
  let history: string[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(previewKey) ?? "[]");
    if (Array.isArray(saved)) history = saved.filter((id) => typeof id === "string" && avatarPreset(id)).slice(-100);
  } catch {
    /* Preview still works without browser storage. */
  }
  if (!history.length) history.push(defaultPresetId);

  function show(progress: OnboardProgress | null) {
    const preset = progress ? progress.preset : history.at(-1);
    const pet = avatarPreset(preset) ?? avatarPreset(defaultPresetId)!;
    controls!.hidden = Boolean(progress);
    const old = root.querySelector<HTMLElement>("[data-swing-pet] [data-matie-avatar]");
    if (old && old.dataset.preset !== pet.id) {
      const image = createMatieAvatar({ src: presetPortrait(pet), alt: pet.name });
      image.style.width = "100%";
      image.style.height = "100%";
      image.dataset.preset = pet.id;
      old.replaceWith(image);
    }
    if (progress) return;
    label.textContent = pet.name;
    back.disabled = history.length < 2;
    const prompt = history.length > 1 ? `${initial} Use ${pet.name} (preset ${pet.id}) as my suggested look.` : initial;
    for (const link of root.querySelectorAll<HTMLAnchorElement>("[data-start-chat]")) {
      link.href = "https://chatgpt.com/?" + new URLSearchParams({ q: prompt });
    }
    if (input.value === prompt) return;
    input.value = prompt;
    const feedback = root.querySelector("[data-onboard-copy-status]");
    if (feedback) feedback.textContent = "";
  }

  function choose(undo: boolean) {
    if (controls!.hidden) return;
    if (undo) {
      if (history.length < 2) return;
      history.pop();
    } else {
      const choices = presetCatalog.filter((pet) => pet.id !== history.at(-1));
      history.push(choices[Math.floor(Math.random() * choices.length)].id);
      history = history.slice(-100);
    }
    try {
      localStorage.setItem(previewKey, JSON.stringify(history));
    } catch {}
    show(null);
  }
  back.addEventListener("click", () => choose(true), { signal });
  random.addEventListener("click", () => choose(false), { signal });
  return show;
}
