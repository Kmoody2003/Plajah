// The player's name on the broadcast: the driver name they chose in the game (saved with the garage, so it follows them to every device),
// else their Plajah name when they are signed in (asked of the Plajah page the game runs in), else "Driver".

export type NameSource = 'chosen' | 'plajah' | 'default';

/** trims, collapses spaces, drops control characters and anything that is not a letter, digit, space or . ' - ; at most 20 characters; null if nothing is left */
export function cleanDriverName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.normalize('NFC').replace(/[^\p{L}\p{N} .'-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
  return t.length >= 2 ? t : null;
}

export function resolveDriverName(chosen: string | null | undefined, plajah: string | null | undefined): { name: string; source: NameSource } {
  const c = cleanDriverName(chosen);
  if (c) return { name: c, source: 'chosen' };
  const p = cleanDriverName(plajah);
  if (p) return { name: p, source: 'plajah' };
  return { name: 'Driver', source: 'default' };
}

/**
 * Asks the Plajah page this game is embedded in for the signed-in player's display name (components/games/IframeGameFrame.tsx answers
 * { type: 'plajah.player', name }). Resolves null for a guest, a standalone tab, or no answer within the timeout.
 */
export function requestPlajahName(timeoutMs = 1500): Promise<string | null> {
  if (typeof window === 'undefined' || window.parent === window) return Promise.resolve(null);
  return new Promise((res) => {
    const done = (v: string | null): void => { clearTimeout(t); removeEventListener('message', on); res(v); };
    const on = (e: MessageEvent): void => {
      if (e.source !== window.parent || e.origin !== location.origin) return;
      const d = e.data as { type?: unknown; name?: unknown } | null;
      if (d?.type === 'plajah.player') done(typeof d.name === 'string' ? d.name : null);
    };
    const t = setTimeout(() => done(null), timeoutMs);
    addEventListener('message', on);
    try { window.parent.postMessage({ type: 'plajah.player.request' }, location.origin); } catch { done(null); }
  });
}
