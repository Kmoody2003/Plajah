// playkit/tabletop/moments.ts
//
// What a moment at the table looks and sounds like. A game says WHAT happened ("capture", "trump"); this file is
// the one place that says how big it feels, so every table game shares the same language.
import type { Burst } from './particles';
import type { SfxName } from './sound';

export type MomentName =
  | 'land' | 'capture' | 'crown' | 'check' | 'mate' | 'tile' | 'card' | 'trick' | 'trump' | 'omen' | 'chips' | 'allin' | 'pot' | 'spread' | 'tunk' | 'home' | 'banner' | 'win';

export interface Moment { sound?: SfxName; bursts?: Burst[]; /** A jolt of the table, px. */ shake?: number; /** Colour of a brief wash over the screen edges. */ flash?: string; /** Colour of the words, if the cue brings any. */ ink?: string }

const GOLD = ['#fff3c4', '#ffd166', '#ffb02e'], EMBER = ['#fff0cf', '#ffb35c', '#ff7a2e'], RED = ['#ffd0d0', '#ff5d6c', '#c81e3a'], MINT = ['#eafff6', '#7df0c0', '#34d39a'];
const DUST = ['rgba(236,214,176,.5)', 'rgba(200,170,130,.45)'];
const PARTY = ['#ffd166', '#ff7a2e', '#ff4d6d', '#5eead4', '#7cc4ff', '#c4a1ff', '#fff3c4'];
const UP = -Math.PI / 2;

const puff = (n: number): Burst => ({ kind: 'dust', n, colors: DUST, speed: [30, 95], size: [5, 11], life: [0.3, 0.55], drag: 4, grow: 22, r: 16 });
const ring = (color: string, size = 14, grow = 190): Burst => ({ kind: 'ring', n: 1, colors: [color], speed: [0, 0], size: [size, size], life: [0.42, 0.42], grow });
const sparks = (n: number, colors: string[], v: [number, number] = [160, 460]): Burst => ({ kind: 'spark', n, colors, speed: v, size: [1.4, 3], life: [0.28, 0.6], drag: 3.2, g: 420 });
const glow = (color: string, size = 90): Burst => ({ kind: 'glow', n: 1, colors: [color], speed: [0, 0], size: [size, size], life: [0.35, 0.35], grow: 120 });

export const MOMENTS: Record<MomentName, Moment> = {
  land: { sound: 'wood', bursts: [puff(7)] },
  tile: { sound: 'domino', bursts: [puff(8), ring('rgba(255,236,190,.7)', 18, 130)], shake: 1.5 },
  card: { sound: 'card', bursts: [{ ...puff(4), r: 30 }] },
  capture: { sound: 'capture', bursts: [glow('rgba(255,170,80,.75)', 60), sparks(22, EMBER), { kind: 'shard', n: 8, colors: EMBER, speed: [110, 300], size: [3, 7], life: [0.45, 0.8], g: 900, drag: 1 }, ring('rgba(255,205,130,.95)')], shake: 4 },
  crown: { sound: 'crown', bursts: [glow('rgba(255,215,110,.8)', 80), { ...sparks(30, GOLD, [120, 420]), dir: UP, spread: 1.1, g: 520, life: [0.6, 1.1] }, ring('rgba(255,230,150,.95)', 16, 260)], ink: '#ffe08a' },
  check: { sound: 'check', flash: 'rgba(255,40,70,.42)', bursts: [ring('rgba(255,90,110,.95)', 16, 240)], ink: '#ff8b98' },
  mate: { sound: 'slam', flash: 'rgba(255,40,70,.6)', bursts: [glow('rgba(255,80,90,.8)', 110), sparks(40, RED, [200, 640]), ring('rgba(255,120,130,.95)', 18, 420)], shake: 9, ink: '#ffb0b8' },
  trick: { sound: 'trick', bursts: [sparks(14, GOLD, [90, 260])] },
  trump: { sound: 'trump', bursts: [glow('rgba(255,200,90,.8)', 90), sparks(30, GOLD, [180, 560]), ring('rgba(255,222,130,.95)', 20, 330)], shake: 5, ink: '#ffe08a' },
  omen: { sound: 'omen', flash: 'rgba(190,10,50,.45)', bursts: [{ kind: 'shard', n: 26, colors: RED, speed: [140, 420], size: [4, 9], life: [0.6, 1.1], g: 620, drag: 1 }], shake: 3, ink: '#ff9aa6' },
  chips: { sound: 'chips', bursts: [sparks(8, GOLD, [70, 200])] },
  allin: { sound: 'slam', flash: 'rgba(255,170,40,.42)', bursts: [{ kind: 'coin', n: 20, colors: GOLD, speed: [220, 520], size: [6, 9], life: [0.8, 1.3], dir: UP, spread: 0.9, g: 1100 }, ring('rgba(255,214,110,.95)', 24, 420)], shake: 7, ink: '#ffd166' },
  pot: { sound: 'jackpot', bursts: [{ kind: 'coin', n: 18, colors: GOLD, speed: [120, 420], size: [6, 9], life: [0.55, 0.95] }], ink: '#ffe08a' },
  spread: { sound: 'trick', bursts: [sparks(18, MINT, [110, 320]), ring('rgba(140,255,210,.85)', 24, 220)], ink: '#a7f3d0' },
  tunk: { sound: 'slam', flash: 'rgba(255,170,40,.35)', bursts: [sparks(34, GOLD, [200, 600]), ring('rgba(255,222,130,.95)', 24, 420)], shake: 7, ink: '#ffd166' },
  home: { sound: 'chime', bursts: [sparks(16, GOLD, [90, 280]), ring('rgba(255,230,150,.8)', 20, 150)] },
  banner: { ink: '#ffe9bd' },
  win: { sound: 'win', flash: 'rgba(255,205,90,.4)', ink: '#ffe08a', bursts: [
    { kind: 'confetti', n: 40, colors: PARTY, speed: [260, 760], size: [7, 13], life: [1.6, 2.8], dir: UP, spread: 1.2, g: 520, drag: 1.1 },
    { ...sparks(36, GOLD, [260, 760]), life: [0.6, 1.2] },
  ] },
};

/** A win also fires from both lower corners of the window, aimed up and in. */
export const CANNON: Burst = { kind: 'confetti', n: 60, colors: PARTY, speed: [700, 1750], size: [8, 15], life: [1.9, 3.2], spread: 0.3, g: 620, drag: 1.25 };
