// One download and one parse per region data file, shared by every reader (region.ts reads city.json for the
// grading, pads and buildings; life/index.ts reads it again for the town's people). Readers must not mutate it.
const cache = new Map<string, Promise<unknown>>();
export function regionJson<T = unknown>(url: string): Promise<T | null> {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  return cache.get(url)! as Promise<T | null>;
}
