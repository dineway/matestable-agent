/** Switch local tasks without discarding the other forms or their in-progress edits. */
export function installTaskTabs(root: HTMLElement, signal: AbortSignal) {
  root.addEventListener(
    "click",
    (event) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-task]") : null;
      const group = button?.closest<HTMLElement>("[data-tasks]");
      if (!button || !group || !root.contains(group) || event.defaultPrevented) return;
      event.preventDefault();
      for (const element of group.querySelectorAll<HTMLElement>("[data-task],[data-task-content]")) {
        if (element.closest("[data-tasks]") !== group) continue;
        if (element.dataset.task && element.closest(".settings-tabs"))
          element.setAttribute("aria-pressed", String(element.dataset.task === button.dataset.task));
        else if (element.dataset.taskContent) element.hidden = element.dataset.taskContent !== button.dataset.task;
      }
      const body = group.closest(".personal-game-panel__body, .playground-panel-body");
      if (body && !group.parentElement?.closest("[data-tasks]")) body.scrollTop = 0;
      root.dispatchEvent(new CustomEvent("matie:task-change", { detail: button.dataset.task }));
    },
    { signal },
  );
}
