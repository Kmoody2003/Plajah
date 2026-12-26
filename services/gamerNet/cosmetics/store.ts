// Parlor style store (browser): what's equipped, Parlor XP and wins per skin. Kept on this device and, for signed-in
// players, synced to their account (./cloud.ts). Their XP also never drops below what their Gamer Ledger proves.
import { useEffect, useState } from 'react';
import { GROOVE_TEMPOS } from '../rhythm/checkersGroove';
import { blankPool, cleanPool, poolItem, poolOwned, type PoolKind, type PoolProgress } from './pool';
import { DECK_SKINS, VENUES, XP, isUnlocked, skinById, venueById, tierOf, type DeckSkin, type ParlorProgress, type SkinTier, type Venue } from './catalog';

const KEY = 'plajah.parlor.style.v1';
const EVT = 'plajah-parlor-style';

export interface StyleState extends ParlorProgress {
  skin: string;
  venue: string;
  /** XP proven by the Gamer Ledger (floor). */
  ledgerXp: number;
  /** When the deck or table was last chosen; the newest choice wins across devices. */
  chosenAt: number;
  /** Account this device's progress belongs to ('' = played signed out, claimed by the next sign-in). */
  owner: string;
  /** Best Rhythm Checkers score per tempo; synced, higher score wins. */
  groove: Record<string, number>;
  /** Pool lessons, stars, wins and looks. The game writes the same record (./poolStore.ts). */
  pool?: PoolProgress;
}

export const blankStyle = (): StyleState => ({ skin: 'parlor', venue: 'grand-parlor', xp: 0, skinWins: {}, ledgerXp: 0, chosenAt: 0, owner: '', groove: {} });
const blank = blankStyle;

export function readStyle(): StyleState {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v === 'object' ? { ...blank(), ...v } : blank(); } catch { return blank(); }
}
export const STYLE_EVENT = EVT;
export function writeStyle(s: StyleState) { write(s); }
function write(s: StyleState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
  try { window.dispatchEvent(new CustomEvent(EVT)); } catch { /* SSR */ }
}
export const totalXp = (s: StyleState) => Math.max(s.xp, s.ledgerXp);

export function equipSkin(id: string): boolean {
  const s = readStyle(); const sk = DECK_SKINS.find(x => x.id === id);
  if (!sk || !isUnlocked(sk, totalXp(s))) return false;
  write({ ...s, skin: id, chosenAt: Date.now() }); return true;
}
export function equipVenue(id: string): boolean {
  const s = readStyle(); const v = VENUES.find(x => x.id === id);
  if (!v || !isUnlocked(v, totalXp(s))) return false;
  write({ ...s, venue: id, chosenAt: Date.now() }); return true;
}

/** Put on a cue, cloth, ball set or table finish that has been earned. */
export function equipPool(kind: PoolKind, id: string): boolean {
  const s = readStyle(), pool = cleanPool(s.pool ?? blankPool()), item = poolItem(id, kind);
  if (item.id !== id || !poolOwned(item, pool)) return false;
  write({ ...s, pool: { ...pool, worn: { ...pool.worn, [kind]: id }, at: Date.now() } }); return true;
}

/** Record a finished game or lesson. A win also counts toward the equipped skin's upgrade. */
export function recordParlor(kind: 'play' | 'win' | 'lesson') {
  const s = readStyle();
  const xp = s.xp + (kind === 'win' ? XP.play + XP.win : XP[kind]);
  const skinWins = kind === 'win' ? { ...s.skinWins, [s.skin]: (s.skinWins[s.skin] ?? 0) + 1 } : s.skinWins;
  write({ ...s, xp, skinWins });
}

/** Keep a Rhythm Checkers score if it beats this tempo's best. Returns true for a new best. */
export function recordGroove(tempo: string, score: number): boolean {
  const s = readStyle();
  const n = Math.floor(score);
  if (!GROOVE_TEMPOS.some(t => t.id === tempo) || !(n > 0) || n <= (s.groove?.[tempo] ?? 0)) return false;
  write({ ...s, groove: { ...s.groove, [tempo]: n } });
  return true;
}
export const grooveBest = (tempo: string, s = readStyle()) => s.groove?.[tempo] ?? 0;

/** Ledger floor: verified parlor plays and wins (from GET /api/gamer/me). */
export function applyLedger(games: Record<string, { wins: number; losses: number; draws: number }>, localPlays = 0) {
  const PARLOR = ['chess', 'checkers', 'dominoes', 'spades', 'euchre', 'bidwhist', 'hearts', 'tunk', 'holdem', 'ttt', 'solitaire', 'blackjack', 'pool8', 'pool9'];
  let xp = 0;
  for (const id of PARLOR) { const g = games[id]; if (g) xp += (g.wins + g.losses + g.draws) * XP.play + g.wins * XP.win; }
  xp += Math.min(localPlays, 500) * 2;
  const s = readStyle();
  if (xp > s.ledgerXp) write({ ...s, ledgerXp: xp });
}

export interface ParlorLook { skin: DeckSkin; tier: SkinTier; venue: Venue; state: StyleState }
export function currentLook(s = readStyle()): ParlorLook {
  const xp = totalXp(s);
  const skin = isUnlocked(skinById(s.skin), xp) ? skinById(s.skin) : DECK_SKINS[0];
  const venue = isUnlocked(venueById(s.venue), xp) ? venueById(s.venue) : VENUES[0];
  return { skin, venue, tier: tierOf(skin.id, s), state: s };
}

/** The equipped look; re-renders when anything changes it (this tab or another). */
export function useParlorLook(): ParlorLook {
  const [look, setLook] = useState<ParlorLook>(() => currentLook());
  useEffect(() => {
    const on = () => setLook(currentLook());
    window.addEventListener(EVT, on);
    const st = (e: StorageEvent) => { if (e.key === KEY) on(); };
    window.addEventListener('storage', st);
    return () => { window.removeEventListener(EVT, on); window.removeEventListener('storage', st); };
  }, []);
  return look;
}

// ── Nitro mode: more motion and energy at the table (a device setting; respects reduced motion) ──
const NITRO_KEY = 'plajah.parlor.nitro.v1';
const NITRO_EVT = 'plajah-parlor-nitro';
export function readNitro(): boolean { try { return localStorage.getItem(NITRO_KEY) === '1'; } catch { return false; } }
export function setNitro(on: boolean) {
  try { localStorage.setItem(NITRO_KEY, on ? '1' : '0'); } catch { /* private mode */ }
  try { window.dispatchEvent(new CustomEvent(NITRO_EVT)); } catch { /* SSR */ }
}
export function useNitro(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readNitro);
  useEffect(() => {
    const upd = () => setOn(readNitro());
    window.addEventListener(NITRO_EVT, upd);
    const st = (e: StorageEvent) => { if (e.key === NITRO_KEY) upd(); };
    window.addEventListener('storage', st);
    return () => { window.removeEventListener(NITRO_EVT, upd); window.removeEventListener('storage', st); };
  }, []);
  return [on, setNitro];
}
