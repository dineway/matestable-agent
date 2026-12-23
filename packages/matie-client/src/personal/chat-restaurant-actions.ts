import type { SavedVenue } from "@matestable/matie-contracts/chat";
import type { PublicVenue } from "@matestable/matie-contracts/content";
import { browserClient, browserEnvironment, errorMessage } from "../browser/environment.js";

type SavedList = { venues: SavedVenue[] };

export function restaurantActions(chat: HTMLElement, signal: AbortSignal) {
  const client = browserClient(chat);
  const writable = browserEnvironment(chat).writable;
  const endpoint = "chat/saved-venues";
  let updating: Promise<SavedList> | undefined;

  function read(pending: AbortSignal) {
    return updating ?? client.request<SavedList>(endpoint, undefined, pending);
  }

  async function change(item: SavedVenue, saved: boolean) {
    if (updating) await updating;
    const data = saved ? { id: item.id, name: item.name, city: item.city, saved } : { id: item.id, saved };
    updating = client.request<SavedList>(endpoint, data, signal);
    try {
      return await updating;
    } finally {
      updating = undefined;
    }
  }

  function show(actions: HTMLElement, venue: PublicVenue, pending: AbortSignal) {
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    status.hidden = true;
    actions.after(status);
    const note = (text: string) => {
      status.textContent = text;
      status.hidden = !text;
    };
    if (writable) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Save";
      button.disabled = true;
      button.dataset.saveVenue = "";
      actions.prepend(button);
      const update = ({ venues }: SavedList) => {
        const saved = venues.some((item) => item.id === venue.id);
        button.disabled = false;
        button.setAttribute("aria-pressed", String(saved));
        button.textContent = saved ? "Saved" : "Save";
        button.title = saved ? "Remove from saved restaurants" : "Save restaurant";
      };
      void read(pending)
        .then(update)
        .catch((error) => {
          if (!pending.aborted) note(errorMessage(error));
        });
      button.onclick = async () => {
        button.disabled = true;
        note("Saving…");
        try {
          update(await change(venue, button.getAttribute("aria-pressed") !== "true"));
          note(
            button.getAttribute("aria-pressed") === "true"
              ? "Saved to Restaurants."
              : "Removed from saved restaurants.",
          );
        } catch (error) {
          if (!pending.aborted) note(errorMessage(error));
        } finally {
          button.disabled = false;
        }
      };
    }
    const url = venue.canonicalUrl;
    if (!url) return;
    const share = document.createElement("button");
    share.type = "button";
    share.dataset.shareVenue = "";
    share.textContent = typeof navigator.share === "function" ? "Share" : "Copy link";
    actions.append(share);
    share.onclick = async () => {
      note("");
      try {
        if (typeof navigator.share === "function") await navigator.share({ title: venue.name, url });
        else {
          await navigator.clipboard.writeText(url);
          note("Restaurant link copied.");
        }
      } catch (error) {
        if (pending.aborted || (error instanceof Error && error.name === "AbortError")) return;
        note("Copy the public link below.");
        const field = document.createElement("input");
        field.readOnly = true;
        field.value = url;
        field.setAttribute("aria-label", "Public restaurant link");
        status.append(field);
        field.select();
      }
    };
  }
  return { read, change, show, writable };
}
