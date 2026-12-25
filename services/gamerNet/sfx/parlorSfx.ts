// The Parlor's sound switch and volume (per device, plajah.parlor.sfx.v1) over Playkit's tabletop sound engine.
// The context starts suspended until the first user gesture; playing before that is a no-op, not an error.
import { useEffect, useState } from 'react';
import { TabletopSound, type PlayOpts, type RoomSound, type SfxName } from '../../../playkit/tabletop/sound';
export type { SfxName } from '../../../playkit/tabletop/sound';

const KEY = 'plajah.parlor.sfx.v1';
const EVT = 'plajah:parlor-sfx';
interface SfxPrefs { on: boolean; vol: number }
function readPrefs(): SfxPrefs {
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); if (p && typeof p.on === 'boolean') return { on: p.on, vol: clamp(Number(p.vol ?? 0.8), 0, 1) }; } catch { /* default */ }
  return { on: true, vol: 0.8 };
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
let prefs: SfxPrefs = typeof window === 'undefined' ? { on: true, vol: 0.8 } : readPrefs();

const sound = new TabletopSound(prefs.on ? prefs.vol : 0);

export function setSfxPrefs(next: Partial<SfxPrefs>) {
  prefs = { on: next.on ?? prefs.on, vol: clamp(next.vol ?? prefs.vol, 0, 1) };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
  sound.setLevel(prefs.on ? prefs.vol : 0);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVT));
}
export function useSfxPrefs(): [SfxPrefs, (p: Partial<SfxPrefs>) => void] {
  const [p, setP] = useState(prefs);
  useEffect(() => { const h = () => setP(prefs); window.addEventListener(EVT, h); return () => window.removeEventListener(EVT, h); }, []);
  return [p, setSfxPrefs];
}

/** The Parlor's AudioContext (created on first use). Returns null where Web Audio is missing. */
export const parlorAudio = () => sound.audio();
/** Play one Parlor sound now (or `delay` seconds from now). */
export const playSfx = (name: SfxName, delay = 0, o?: PlayOpts) => sound.play(name, delay, o);
/** Play a short run of sounds, spaced out. */
export function playSfxSeq(names: SfxName[], gap = 0.09) { names.forEach((n, i) => playSfx(n, i * Math.max(0.03, gap))); }

/** How each venue answers a knock on the table. */
const ROOM: Record<string, RoomSound> = {
  'grand-parlor': { seconds: 0.7, wet: 0.16, bright: 3200 },
  'blue-lantern-club': { seconds: 1.3, wet: 0.22, bright: 2600 },
  'midnight-express': { seconds: 0.32, wet: 0.14, bright: 2400 },
  'rooftop-dusk': { seconds: 0.25, wet: 0.05, bright: 5000 },
  'moon-garden': { seconds: 1.7, wet: 0.2, bright: 4800 },
  'lantern-lake': { seconds: 1.9, wet: 0.15, bright: 3800 },
};
export const setSfxRoom = (venueId: string) => sound.setRoom(ROOM[venueId] ?? ROOM['grand-parlor']);
