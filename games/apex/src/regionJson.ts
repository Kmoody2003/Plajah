// One download and one parse per region data file, shared by every reader (region.ts reads city.json for the
// grading, pads and buildings; life/index.ts reads it again for the town's people). Readers must not mutate it.
const cache = new Map<string, Promise<unknown>>();

export function takeBootPrefetch(url: string): Promise<Response> | null {
  try {
    const map = (window as unknown as { __apexBootPrefetch?: Record<string, Promise<Response>> }).__apexBootPrefetch;
    if (map && url in map) {
      const p = map[url];
      delete map[url];
      return p;
    }
  } catch { /* ignore */ }
  return null;
}

export function regionJson<T = unknown>(url: string): Promise<T | null> {
  if (!cache.has(url)) {
    const req = takeBootPrefetch(url) ?? fetch(url);
    cache.set(url, req.then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return cache.get(url)! as Promise<T | null>;
}
