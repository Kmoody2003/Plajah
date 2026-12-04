// The dancing, all from code: a pose for each singer at any beat of a song.
import type { Who } from './types';

export interface DancePose {
  armL: number; armR: number; hop: number; squash: number; headTilt: number; lookX: number; wag: number; wing: number; blink: number;
}
export type Move = 'sway' | 'clap' | 'wave' | 'jump';
export const MOVES: Move[] = ['sway', 'clap', 'wave', 'jump'];
const ORDER: Who[] = ['tutto', 'chora', 'reello'];

/** who takes this line; null means everyone sings (the second half of a song) */
export const leadFor = (line: number, lines: number): Who | null => (line >= Math.ceil(lines / 2) ? null : ORDER[line % 3]);

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => k * k * (3 - 2 * k);

function shape(move: Move, who: Who, beats: number): Pick<DancePose, 'armL' | 'armR' | 'hop' | 'squash' | 'headTilt'> {
  const beat = ((beats % 1) + 1) % 1, bounce = Math.sin(beat * Math.PI), odd = Math.floor(beats) & 1;
  const swing = Math.sin(beats * Math.PI);            // one side per beat
  const side = who === 'reello' ? -1 : 1;             // the outer two mirror each other
  const k = ease(Math.min(1, beat * 3));              // arms arrive early in the beat, then hold
  switch (move) {
    case 'sway': return { armL: mix(odd ? 0.8 : 2.3, odd ? 2.3 : 0.8, k), armR: mix(odd ? 2.3 : 0.8, odd ? 0.8 : 2.3, k), hop: bounce * 14, squash: 0.97 + bounce * 0.05, headTilt: swing * 0.13 * side };
    case 'clap': return { armL: 1.5 - bounce * 0.8, armR: 1.5 - bounce * 0.8, hop: bounce * 22, squash: 0.95 + bounce * 0.08, headTilt: swing * 0.06 };
    case 'wave': return { armL: side > 0 ? 0.7 : 2.5 + Math.sin(beats * Math.PI * 2) * 0.35, armR: side > 0 ? 2.5 + Math.sin(beats * Math.PI * 2) * 0.35 : 0.7, hop: bounce * 10, squash: 0.98 + bounce * 0.03, headTilt: 0.12 * side };
    case 'jump': return { armL: 1.2 + bounce * 1.6, armR: 1.2 + bounce * 1.6, hop: bounce * 62, squash: beat < 0.1 || beat > 0.9 ? 0.9 : 1.05, headTilt: swing * 0.05 };
  }
}

/**
 * @param beats  beats since the first sung word (negative in the intro)
 * @param calm   bedtime: a slow sway with eyes closed and no jumping
 * @param gentle toddler songs: the same moves, smaller
 */
export function dance(who: Who, beats: number, calm = false, gentle = false): DancePose {
  const phase = ORDER.indexOf(who);
  if (calm) {
    const s = Math.sin((beats * Math.PI) / 4 + phase * 0.5);
    return { armL: 0.15, armR: 0.15, hop: 0, squash: 1 + s * 0.012, headTilt: s * 0.1, lookX: 0, wag: s * 0.08, wing: s * 0.05, blink: 1 };
  }
  // a new move every four beats; the intro is always a gentle sway
  const bar = Math.max(0, Math.floor(beats / 4));
  const move = beats < 0 ? 'sway' : MOVES[bar % MOVES.length];
  const now = shape(move, who, beats);
  // blend from the previous move over the first half beat so nothing snaps
  const into = beats - bar * 4;
  if (bar > 0 && into < 0.5) {
    const was = shape(MOVES[(bar - 1) % MOVES.length], who, beats), k = ease(into * 2);
    for (const key of Object.keys(now) as (keyof typeof now)[]) now[key] = mix(was[key], now[key], k);
  }
  if (gentle) { now.hop *= 0.45; now.headTilt *= 0.8; now.squash = 1 + (now.squash - 1) * 0.5; }
  const t = beats + phase * 1.3;
  return { ...now, lookX: 0, wag: Math.sin(t * Math.PI) * (gentle ? 0.2 : 0.38), wing: Math.sin(t * Math.PI * 2) * (gentle ? 0.18 : 0.34), blink: ((t % 7) + 7) % 7 < 0.18 ? 1 : 0 };
}
