import { browserClient } from "../browser/environment.js";

type City = { id: string; name: string; country: string };
const directories = new WeakMap<Element, { cities: Promise<City[]>; until: number }>();

/** Only the public city directory is shared across open panels. Never cache a selected city or a location. */
export function cityDirectory(root: HTMLElement, path: "travel/cities" | "meal/cities") {
  const workspace = root.closest("matie-personal-workspace") ?? root;
  const cached = directories.get(workspace);
  if (cached && cached.until > Date.now()) return cached.cities;
  const cities = browserClient(root)
    .request<{ cities: City[] }>(path, undefined, AbortSignal.timeout(15_000))
    .then((result) => {
      if (!result.cities?.length) throw new Error("The city directory is unavailable.");
      return result.cities;
    })
    .catch((reason) => {
      directories.delete(workspace);
      throw reason;
    });
  directories.set(workspace, { cities, until: Date.now() + 300_000 });
  return cities;
}

export function fillCities(select: HTMLSelectElement, cities: City[], value: string, country = true) {
  const options = cities.map(
    (city) => new Option(country && city.country ? city.name + ", " + city.country : city.name, city.id),
  );
  if (value && !cities.some((item) => item.id === value)) options.unshift(new Option(value, value));
  select.replaceChildren(new Option("Choose a city", ""), ...options);
  select.value = value;
}
