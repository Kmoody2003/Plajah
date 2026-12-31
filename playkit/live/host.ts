// The game's line to the Plajah page around it (components/games/IframeGameFrame.tsx): that page owns the account, makes the Reello stream and announces it.
let n = 0;
export function askHost<T>(type: string, data: Record<string, unknown> = {}, waitMs = 15_000): Promise<T | null> {
  if (typeof window === 'undefined' || window.parent === window) return Promise.resolve(null);
  const id = `live${++n}-${Math.random().toString(36).slice(2)}`;
  return new Promise(done => {
    const end = (v: T | null): void => { removeEventListener('message', hear); clearTimeout(timer); done(v); };
    const hear = (e: MessageEvent): void => { if (e.source === window.parent && e.origin === location.origin && e.data?.type === `${type}.reply` && e.data.id === id) end(e.data as T); };
    const timer = setTimeout(() => end(null), waitMs);
    addEventListener('message', hear); window.parent.postMessage({ type, id, ...data }, location.origin);
  });
}
