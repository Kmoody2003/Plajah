// What a channel's live feed may not carry. The feed is one picture for everybody, signed in or not, so films that are
// held back (data/heldFilms.ts) and videos for members only stay out of it: filler covers their time.
import { isHeldFilm } from '../../data/heldFilms';
import type { FastChannelSlot } from '../../types';

/** Why this slot cannot go out to everybody, or null. `members`: ids of the channel's videos for members only. */
export function notForEverybody(slot: FastChannelSlot, members: ReadonlySet<string> = new Set()): 'held film' | 'members only' | null {
  const id = String(slot.videoId || '');
  // A held film can also be named only in its address: a folder or an Internet Archive item.
  if (isHeldFilm(id) || String(slot.videoUrl || '').split(/[?#]/)[0].split('/').some((p) => isHeldFilm(p) || isHeldFilm(p.replace(/\.\w{2,4}$/, '')))) return 'held film';
  return members.has(id) || (slot as any).isExclusive || (slot as any).membersOnly ? 'members only' : null;
}
