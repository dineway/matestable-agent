import { restaurantActions } from "./chat-restaurant-actions.js";
import { cityDirectory, fillCities } from "./city-options.js";
import { asksForNearbyDining, defaultNearbyRadius, MAX_CHAT_VENUES } from "@matestable/matie-contracts/chat";
import { browserClient, errorMessage } from "../browser/environment.js";
import type { PublicVenue } from "@matestable/matie-contracts/content";
import { tasteCabinets } from "@matestable/matie-contracts/taste-cabinets";

export interface VenueMention {
  id: string;
  name: string;
}
type Result = VenueMention &
  Pick<PublicVenue, "city" | "suburb" | "cuisine" | "latitude" | "longitude"> & {
    distanceKm?: number;
    price?: string;
    recommenderCount?: number;
  };
type Query = { city: string; query: string; nearby?: { latitude: number; longitude: number; radiusKm: number } };
type Targets = { city: string | null; cabinets: VenueMention[] };
type SearchPage = { venues: Result[]; nextOffset: number | null };
type Hooks = { signal: AbortSignal; selected(): VenueMention[]; change(value: VenueMention[]): void };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}
function button(label: string, press: () => void) {
  const control = element("button", label);
  control.type = "button";
  control.onclick = press;
  return control;
}
const subtitle = (venue: Result) =>
  [
    venue.cuisine,
    venue.suburb,
    venue.price,
    venue.recommenderCount ? venue.recommenderCount + " recommended" : "",
    venue.distanceKm != null ? venue.distanceKm + " km" : "",
  ]
    .filter(Boolean)
    .join(" · ");

export function installDining(chat: HTMLElement, input: HTMLTextAreaElement, hooks: Hooks) {
  const { signal, selected, change } = hooks;
  const client = browserClient(chat);
  const saved = restaurantActions(chat, signal);
  const modal = chat.querySelector<HTMLDialogElement>(".chat-dining")!;
  const form = modal.querySelector("form")!,
    city = form.querySelector("select")!,
    query = form.querySelector("input")!;
  const list = modal.querySelector<HTMLElement>("[data-result-list]")!;
  const more = modal.querySelector<HTMLButtonElement>("[data-dining-more]")!;
  const status = modal.querySelector<HTMLElement>("[data-dining-status]")!;
  const details = modal.querySelector<HTMLElement>("[data-dining-detail]")!;
  const back = modal.querySelector<HTMLButtonElement>("[data-dining-back]")!;
  const filters = modal.querySelector<HTMLFormElement>("[data-restaurant-filters]")!;
  const filterButton = modal.querySelector<HTMLButtonElement>("[data-filter]")!;
  const results = modal.querySelector<HTMLElement>(".chat-dining-results")!;
  let prices: string[] = [],
    minimum = 0,
    radiusKm = defaultNearbyRadius,
    lastNearby = "";
  const mapButton = modal.querySelector<HTMLButtonElement>("[data-show-map]")!;
  const mapBox = modal.querySelector<HTMLElement>("[data-dining-map]")!;
  const nearby = modal.querySelector<HTMLButtonElement>("[data-near-me]")!;
  const apply = modal.querySelector<HTMLButtonElement>("[data-dining-apply]")!;
  const badges = chat.querySelector<HTMLElement>("[data-chat-venues]")!;
  const mentions = chat.querySelector<HTMLElement>(".chat-mentions")!;
  let controller: AbortController | undefined, lookup: AbortController | undefined;
  let targets: Promise<Targets> | undefined;
  let choices = new Map<string, VenueMention>(),
    rows: Result[] = [],
    active: Query | undefined,
    offset: number | null = null;
  let map: import("maplibre-gl").Map | undefined,
    viewingSaved = false,
    timer: ReturnType<typeof setTimeout> | undefined;
  let highlighted = 0;
  let mapDeadline: ReturnType<typeof setTimeout> | undefined;
  const mapStatus = modal.querySelector<HTMLElement>("[data-map-status]")!;
  const getTargets = () =>
    (targets ??= client.request<Targets>("chat/targets", undefined, signal).catch(() => {
      targets = undefined;
      return { city: null, cabinets: [] };
    }));
  const tell = (text = "") => {
    status.textContent = text;
    status.hidden = !text;
  };
  const search = (params: Query, offset: number, signal: AbortSignal) =>
    client.request<SearchPage>(
      "chat/venues",
      { ...params, offset, limit: 8, ...(minimum > 0 && { includeRecommendations: true }) },
      signal,
    );
  function render() {
    badges.hidden = selected().length === 0;
    badges.replaceChildren(
      ...selected().map((venue) => {
        const remove = button("", () => {
          change(selected().filter((item) => item.id !== venue.id));
          render();
        });
        remove.setAttribute("aria-label", "Remove " + venue.name);
        remove.append(element("span", venue.name), "×");
        return remove;
      }),
    );
  }
  function resetMap() {
    mapLoad++;
    clearTimeout(mapDeadline);
    mapStatus.hidden = true;
    mapBox.removeAttribute("aria-busy");
    map?.remove();
    map = undefined;
    mapBox.hidden = true;
    mapBox.replaceChildren();
    list.querySelectorAll("[data-map-number]").forEach((item) => item.removeAttribute("data-map-number"));
    mapButton.setAttribute("aria-pressed", "false");
    details.querySelector("[data-locate-venue]")?.setAttribute("aria-pressed", "false");
  }
  function closeMentions() {
    clearTimeout(timer);
    lookup?.abort();
    mentions.replaceChildren();
    mentions.hidden = true;
    input.removeAttribute("aria-controls");
    input.removeAttribute("aria-activedescendant");
  }
  function reset() {
    controller?.abort();
    controller = new AbortController();
    return controller.signal;
  }
  function syncSelection() {
    for (const item of modal.querySelectorAll<HTMLButtonElement>("[data-choose]")) {
      const added = choices.has(item.dataset.choose!);
      item.setAttribute("aria-pressed", String(added));
      item.disabled = !added && choices.size >= MAX_CHAT_VENUES;
      item.textContent = added ? "✓" : "+";
    }
    modal.querySelector("[data-selection-count]")!.textContent = choices.size
      ? choices.size + " selected"
      : "Choose up to " + MAX_CHAT_VENUES;
    apply.textContent = choices.size > 1 ? "Compare in chat" : "Add to chat";
    apply.disabled = !choices.size && !selected().length;
  }
  function selectButton({ id, name }: VenueMention) {
    const toggle = button("", () => {
      if (choices.has(id)) choices.delete(id);
      else if (choices.size < MAX_CHAT_VENUES) choices.set(id, { id, name });
      syncSelection();
    });
    toggle.dataset.choose = id;
    toggle.setAttribute("aria-label", "Select " + name);
    return toggle;
  }
  function filteredRows() {
    return rows.filter(
      (row) => (!prices.length || prices.includes(row.price ?? "")) && (row.recommenderCount ?? 0) >= minimum,
    );
  }
  function drawList() {
    const matching = filteredRows();
    list.replaceChildren(
      ...matching.map((row) => {
        const item = element("li");
        const show = button("", () => void detail(row.id, true));
        show.append(element("strong", row.name), element("small", subtitle(row)));
        item.append(show, selectButton(row));
        return item;
      }),
    );
    more.hidden = offset === null;
    more.disabled = false;
    mapButton.disabled = !matching.some((row) => row.latitude != null && row.longitude != null);
    syncSelection();
  }
  let mapLoad = 0;
  async function showMap(venue?: Result) {
    if (!mapBox.hidden) {
      resetMap();
      return;
    }
    const load = ++mapLoad;
    const matches = venue ? [venue] : filteredRows();
    const points = matches.filter((row) => row.latitude != null && row.longitude != null);
    if (!points.length) {
      tell("No map locations for these results.");
      return;
    }
    tell();
    mapBox.hidden = false;
    const activeButton = venue ? details.querySelector("[data-locate-venue]") : mapButton;
    activeButton?.setAttribute("aria-pressed", "true");
    mapBox.setAttribute("aria-busy", "true");
    mapStatus.hidden = false;
    results.scrollTop = 0;
    const unavailable = () => {
      if (load !== mapLoad) return;
      resetMap();
      tell(venue ? "Map unavailable. See the address below." : "Map unavailable. You can still use the list.");
    };
    mapDeadline = setTimeout(unavailable, 15_000);
    try {
      const runtime = await import("../maps/index.js");
      const library = await runtime.loadMapRuntime();
      if (!modal.open || mapBox.hidden || signal.aborted || map || load !== mapLoad) return;
      const view = (map = new library.Map({ container: mapBox, attributionControl: { compact: true } }));
      view.once("error", () => {
        if (view === map && !view.isStyleLoaded()) unavailable();
      });
      view.once("load", () => {
        if (view !== map) return;
        clearTimeout(mapDeadline);
        mapStatus.hidden = true;
        mapBox.removeAttribute("aria-busy");
      });
      view.setStyle(runtime.MAP_STYLE, { transformStyle: runtime.englishMapStyle });
      const bounds = new library.LngLatBounds();
      for (const [index, row] of points.entries()) {
        const point: [number, number] = [row.longitude!, row.latitude!];
        const pin = button(String(index + 1), () => {
          if (venue) details.querySelector<HTMLElement>("[data-locate-venue]")?.focus();
          else void detail(row.id, true);
        });
        if (!venue) list.children[matches.indexOf(row)]?.setAttribute("data-map-number", String(index + 1));
        pin.setAttribute("aria-label", row.name);
        pin.className = "chat-map-pin";
        new library.Marker({ element: pin }).setLngLat(point).addTo(view);
        bounds.extend(point);
      }
      view.fitBounds(bounds, {
        padding: { left: 26, right: 26, top: 26, bottom: Math.min(76, mapBox.clientHeight / 3) },
        maxZoom: 16,
        animate: false,
      });
    } catch {
      if (modal.open && !mapBox.hidden) unavailable();
    }
  }
  async function find(params: Query, next = 0) {
    const pending = reset();
    resetMap();
    if (!next) {
      rows = [];
      list.replaceChildren();
      offset = null;
      more.hidden = true;
      mapButton.disabled = true;
    }
    active = params;
    more.disabled = true;
    nearby.setAttribute("aria-pressed", String(!!params.nearby));
    const note = modal.querySelector<HTMLElement>("[data-near-note]")!;
    note.hidden = !params.nearby;
    if (params.nearby) note.textContent = "Within " + params.nearby.radiusKm + " km · Approximate location only";
    tell("Finding restaurants…");
    try {
      const page = await search(params, next, pending);
      if (pending.aborted) return;
      rows = rows.concat(page.venues);
      offset = page.nextOffset;
      drawList();
      tell(
        filteredRows().length
          ? ""
          : minimum || prices.length
            ? "No matches in these results. Adjust filters or load more."
            : params.nearby
              ? "No results here. Try a larger radius in Filters."
              : "No matches. Try another area or name.",
      );
    } catch (reason) {
      if (pending.aborted) return;
      tell(errorMessage(reason));
      more.disabled = false;
    }
  }
  async function initSearch(locate = false) {
    const pending = reset();
    void cityDirectory(chat, "meal/cities")
      .then((cities) => {
        if (!signal.aborted) fillCities(city, cities, city.value, false);
      })
      .catch(() => {
        /* The installed list remains usable. */
      });
    const saved = await getTargets();
    if (pending.aborted || !modal.open) return;
    const id = active?.city || saved.city || "";
    if (id && !Array.from(city.options).some((option) => option.value === id)) city.add(new Option(id, id));
    city.value = id;
    if (locate && city.value) locateUser();
    else if (city.value) await find({ city: city.value, query: query.value.trim() });
    else tell("Choose a city to see restaurants.");
  }
  function toggleFilters(show: boolean) {
    filters.hidden = !show;
    results.hidden = show;
    modal.querySelector("footer")!.hidden = show;
    modal.querySelector<HTMLElement>("[data-dining-search]")!.hidden = show;
    filterButton.setAttribute("aria-expanded", String(show));
    back.hidden = !show;
    modal.querySelector("h2")!.textContent = show ? "Filter restaurants" : "Restaurants";
    status.hidden = show || !status.textContent;
    if (show) {
      for (const box of filters.querySelectorAll<HTMLInputElement>("[name=price]"))
        box.checked = prices.includes(box.value);
      filters.querySelector<HTMLInputElement>("[name=minimum]")!.value = String(minimum);
      filters.querySelector<HTMLInputElement>("[name=radius]")!.value = String(radiusKm);
      filters.querySelector("input")?.focus();
    }
  }
  filterButton.addEventListener("click", () => toggleFilters(true), { signal });
  filters.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      const data = new FormData(filters);
      prices = data.getAll("price").map(String);
      minimum = Number(data.get("minimum"));
      radiusKm = Number(data.get("radius"));
      const count = Number(!!prices.length) + Number(minimum > 0) + Number(radiusKm !== defaultNearbyRadius);
      filterButton.textContent = count ? "Filters · " + count : "Filters";
      toggleFilters(false);
      if (!active) return;
      if (active.nearby || (minimum && rows.some((row) => row.recommenderCount === undefined))) {
        void find({ ...active, ...(active.nearby && { nearby: { ...active.nearby, radiusKm } }) });
      } else {
        resetMap();
        drawList();
        tell(filteredRows().length ? "" : "No matches. Change filters or load more.");
      }
      results.scrollTop = 0;
    },
    { signal },
  );
  async function showSaved() {
    viewingSaved = true;
    const pending = reset();
    resetMap();
    modal.querySelector<HTMLElement>("[data-dining-search]")!.hidden = true;
    modal.querySelector("h2")!.textContent = "Saved restaurants";
    back.hidden = list.hidden = false;
    details.hidden = more.hidden = true;
    list.replaceChildren();
    results.scrollTop = 0;
    tell("Loading saved restaurants…");
    try {
      const { venues } = await saved.read(pending);
      if (pending.aborted) return;
      tell(venues.length ? "" : "Open a restaurant and choose Save to find it here.");
      for (const venue of venues) {
        const item = element("li");
        const show = button("", () => void detail(venue.id, true));
        show.append(element("strong", venue.name), element("small", venue.city));
        item.append(show, selectButton(venue));
        if (saved.writable) {
          const remove = button("×", async () => {
            remove.disabled = true;
            try {
              await saved.change(venue, false);
              if (pending.aborted) return;
              item.remove();
              tell(list.children.length ? "" : "No saved restaurants.");
            } catch (error) {
              if (!pending.aborted) tell(errorMessage(error));
            } finally {
              remove.disabled = false;
            }
          });
          remove.setAttribute("aria-label", "Remove " + venue.name + " from saved restaurants");
          remove.className = "chat-unsave";
          item.append(remove);
        }
        list.append(item);
      }
      syncSelection();
    } catch (error) {
      if (pending.aborted) return;
      tell(errorMessage(error));
      status.append(
        " ",
        button("Retry", () => void showSaved()),
      );
    }
  }
  function showSearch(locate = false) {
    viewingSaved = false;
    resetMap();
    modal.querySelector<HTMLElement>("[data-dining-search]")!.hidden = false;
    modal.querySelector("h2")!.textContent = "Restaurants";
    back.hidden = true;
    details.hidden = true;
    list.hidden = false;
    more.hidden = offset === null;
    tell();
    drawList();
    if (!city.value) void initSearch(locate);
    else if (locate) locateUser();
    else if (!rows.length) void find({ city: city.value, query: query.value.trim() });
  }
  function open() {
    closeMentions();
    choices = new Map(selected().map((item) => [item.id, item]));
    if (!modal.open) modal.showModal();
    syncSelection();
  }
  async function detail(id: string, fromList = false) {
    if (!modal.open) open();
    if (!fromList) viewingSaved = false;
    const pending = reset();
    resetMap();
    modal.querySelector<HTMLElement>("[data-dining-search]")!.hidden = true;
    back.hidden = !fromList;
    details.hidden = false;
    list.hidden = more.hidden = true;
    modal.querySelector("h2")!.textContent = "Restaurant";
    details.replaceChildren();
    tell("Getting restaurant details…");
    try {
      const { venue } = await client.request<{ venue: PublicVenue }>(
        "chat/venue?id=" + encodeURIComponent(id),
        undefined,
        pending,
      );
      if (pending.aborted) return;
      tell();
      const name = element("div");
      name.append(element("h3", venue.name), selectButton(venue));
      details.append(name, element("p", [venue.cuisine, venue.address].filter(Boolean).join(" · ")));
      const actions = element("div");
      actions.className = "restaurant-actions";
      if (venue.latitude != null && venue.longitude != null) {
        const locate = button("Map", () => void showMap(venue));
        locate.dataset.locateVenue = "";
        locate.setAttribute("aria-pressed", "false");
        actions.append(locate);
      }
      details.append(actions);
      saved.show(actions, venue, pending);
      if (venue.description) details.append(element("p", venue.description));
      if (venue.canonicalUrl) {
        const link = element("a", "View on Mate’s Table ↗");
        link.href = venue.canonicalUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        details.append(link);
      }
      for (const category of venue.menu.categories.filter((c) => c.items.length)) {
        const group = element("details");
        group.append(element("summary", category.name));
        for (const item of category.items)
          group.append(
            element(
              "p",
              [
                item.name,
                item.rawPrice ??
                  (item.amount == null ? "" : item.amount + " " + (item.currency ?? venue.currency ?? "")),
              ]
                .filter(Boolean)
                .join(" · "),
            ),
          );
        details.append(group);
      }
      syncSelection();
      details.parentElement!.scrollTop = 0;
    } catch (reason) {
      if (!pending.aborted) {
        tell(errorMessage(reason));
        status.append(
          " ",
          button("Try again", () => void detail(id, fromList)),
        );
      }
    }
  }
  chat.addEventListener(
    "click",
    (event) => {
      const control = event.target instanceof Element && event.target.closest<HTMLButtonElement>("button");
      if (!control) return;
      if (control.matches("[data-find-dining]")) {
        open();
        showSearch();
        query.focus();
      }
      if (control.matches("[data-dining-saved]")) void showSaved();
      if (control.dataset.venueDetail) void detail(control.dataset.venueDetail);
      if (control.matches("[data-dining-back]")) {
        if (!filters.hidden) {
          toggleFilters(false);
          filterButton.focus();
        } else if (viewingSaved && !details.hidden) {
          void showSaved();
        } else {
          controller?.abort();
          showSearch();
        }
      }
      if (control.matches("[data-dining-close]")) modal.close();
      if (control.matches("[data-mention-taste]")) {
        input.focus();
        input.setRangeText(
          (input.selectionStart && !/\s$/.test(input.value.slice(0, input.selectionStart)) ? " " : "") + "@",
          input.selectionStart,
          input.selectionEnd,
          "end",
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    },
    { signal },
  );
  modal.addEventListener(
    "close",
    () => {
      toggleFilters(false);
      resetMap();
      controller?.abort();
    },
    { signal },
  );
  form.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      void find({ city: city.value, query: query.value.trim() });
    },
    { signal },
  );
  city.addEventListener(
    "change",
    () => {
      if (city.value) {
        form.requestSubmit();
        return;
      }
      controller?.abort();
      resetMap();
      rows = [];
      active = undefined;
      offset = null;
      drawList();
      nearby.setAttribute("aria-pressed", "false");
      modal.querySelector<HTMLElement>("[data-near-note]")!.hidden = true;
      tell("Choose a city to see restaurants.");
    },
    { signal },
  );
  more.addEventListener(
    "click",
    () => {
      if (active && offset !== null) void find(active, offset);
    },
    { signal },
  );
  mapButton.addEventListener("click", () => void showMap(), { signal });
  nearby.addEventListener(
    "click",
    () => {
      if (active?.nearby) form.requestSubmit();
      else locateUser();
    },
    { signal },
  );
  function locateUser() {
    if (!city.value) {
      city.focus();
      tell("Choose a city first.");
      return;
    }
    if (!navigator.geolocation) {
      tell("Location unavailable. Enter an area instead.");
      return;
    }
    const pending = reset();
    tell("Finding your approximate location…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (pending.aborted || !modal.open) return;
        query.value = "";
        void find({
          city: city.value,
          query: "",
          nearby: {
            latitude: Number(position.coords.latitude.toFixed(3)),
            longitude: Number(position.coords.longitude.toFixed(3)),
            radiusKm,
          },
        });
      },
      () => {
        if (!pending.aborted) tell("Couldn’t get your location. Enter an area or restaurant instead.");
      },
      { timeout: 6500, maximumAge: 60000 },
    );
  }
  apply.addEventListener(
    "click",
    () => {
      change([...choices.values()]);
      render();
      modal.close();
      input.focus();
      if (!input.value.trim() && choices.size) {
        input.value = choices.size > 1 ? "Compare these restaurants for me." : "What should I order here?";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.select();
      }
    },
    { signal },
  );
  function highlight(index: number) {
    const items = mentions.querySelectorAll("button");
    if (!items.length) return;
    highlighted = (index + items.length) % items.length;
    items.forEach((item, i) => item.setAttribute("aria-selected", String(i === highlighted)));
    input.setAttribute("aria-activedescendant", items[highlighted].id);
    items[highlighted].scrollIntoView({ block: "nearest" });
  }
  function renderOptions(start: number, end: number, cabinets: VenueMention[], venues: Result[]) {
    const options = [...cabinets, ...venues];
    mentions.replaceChildren(
      ...options.map((item, index) => {
        const restaurant = index >= cabinets.length;
        const option = button("", () => {
          if (restaurant && !selected().some((row) => row.id === item.id)) {
            if (selected().length >= MAX_CHAT_VENUES) return;
            change([...selected(), { id: item.id, name: item.name }]);
            render();
          }
          input.focus();
          input.setRangeText(restaurant ? "" : "@" + item.name + " ", start, end, "end");
          input.dispatchEvent(new Event("input", { bubbles: true }));
          closeMentions();
        });
        option.id = "chat-target-" + index;
        option.setAttribute("role", "option");
        option.append(
          element("span", item.name),
          element("small", restaurant ? subtitle(item as Result) : "Taste"),
        );
        return option;
      }),
    );
    mentions.hidden = !options.length;
    if (options.length) {
      input.setAttribute("aria-controls", mentions.id);
      highlight(0);
    }
  }
  function suggest() {
    closeMentions();
    const end = input.selectionStart,
      match = /(?:^|\s)@([^@\n]{0,64})$/.exec(input.value.slice(0, end));
    if (!match || end !== input.selectionEnd) return;
    const start = end - match[1].length - 1,
      query = match[1].trim().toLowerCase();
    const request = (lookup = new AbortController());
    const local = tasteCabinets.filter((item) => item.name.toLowerCase().includes(query));
    renderOptions(start, end, local, []);
    timer = setTimeout(async () => {
      const { city, cabinets } = await getTargets();
      if (request.signal.aborted || document.activeElement !== input || input.selectionStart !== end) return;
      const all = [...local, ...cabinets.filter((item) => item.name.toLowerCase().includes(query))];
      if ([...tasteCabinets, ...cabinets].some((item) => query.startsWith(item.name.toLowerCase()))) {
        closeMentions();
        return;
      }
      renderOptions(start, end, all, []);
      if (
        !city ||
        query.length < 2 ||
        all.length ||
        selected().length >= MAX_CHAT_VENUES ||
        query.length > 48 ||
        query.split(/\s+/).length > 6 ||
        !/^[\p{L}\p{N}\p{M} .’'&-]+$/u.test(query)
      )
        return;
      try {
        const results = await search({ city, query }, 0, request.signal);
        if (!request.signal.aborted) renderOptions(start, end, all, results.venues.slice(0, 5));
      } catch {
        /* Restaurant search is also available in the dedicated picker. */
      }
    }, 240);
  }
  input.addEventListener("input", suggest, { signal });
  input.addEventListener(
    "keydown",
    (event) => {
      if (mentions.hidden || event.isComposing || !mentions.childElementCount) return;
      if (!["ArrowDown", "ArrowUp", "Escape", "Enter"].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") closeMentions();
      else if (event.key === "Enter") mentions.querySelectorAll("button")[highlighted].click();
      else highlight(highlighted + (event.key === "ArrowUp" ? -1 : 1));
    },
    { signal, capture: true },
  );
  mentions.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.target !== input && !mentions.contains(event.target as Node)) closeMentions();
    },
    { signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      controller?.abort();
      closeMentions();
      resetMap();
    },
    { once: true },
  );
  render();
  function openNearby() {
    const text = input.value.trim();
    if (!text || input.disabled || text === lastNearby || selected().length || !asksForNearbyDining(text))
      return false;
    lastNearby = text;
    open();
    showSearch(true);
    return true;
  }
  return {
    render,
    openNearby,
    lock(busy: boolean) {
      badges.inert = busy;
      apply.disabled = busy || (!choices.size && !selected().length);
    },
  };
}
