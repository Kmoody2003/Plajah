// Opt-in shot detail for any Playkit asset. Games own their art, budgets and asset URLs.
// Each slot resolves independently. A late download must never re-enable a finished shot.
export class ShotDetail {
  private active = false;
  private slots: Array<(on: boolean) => void> = [];

  register<T>(load: () => Promise<T>, apply: (value: T) => void, restore: () => void): void {
    let ready: { value: T } | undefined;
    let loading = false;
    let applied = false;
    const sync = (on: boolean) => {
      if (!on) {
        if (applied) restore();
        applied = false;
      } else if (ready) {
        if (!applied) apply(ready.value);
        applied = true;
      } else if (!loading) {
        loading = true;
        void load().then(value => {
          loading = false;
          ready = { value };
          sync(this.active);
        }, () => { loading = false; }); // keep the base asset, retry next shot
      }
    };
    this.slots.push(sync);
    if (this.active) sync(true);
  }

  setActive(on: boolean): void {
    if (this.active === on) return;
    this.active = on;
    for (const sync of this.slots) sync(on);
  }
}

/** Coalesce simultaneous requests, retaining successful assets in the caller's cache. */
export function sharedAsset<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing;
  const request = load();
  cache.set(key, request);
  void request.catch(() => { if (cache.get(key) === request) cache.delete(key); });
  return request;
}
