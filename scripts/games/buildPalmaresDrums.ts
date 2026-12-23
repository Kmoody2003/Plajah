/**
 * The drums of Palmares (Era Clash, Zumbi's campaign), played by SOMA, Plajah's physical drum model.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/games/buildPalmaresDrums.ts [cue ...]
 *
 * Every stroke is a hand or a stick on a modelled skin: one engine per player, each with its own seat in the circle,
 * its own timing and its own weight of hand. Cues are loops; each file is the loop with a little of its own end before it
 * and its own start after it, so a loop of exactly `loop` seconds taken anywhere inside is seamless whatever delay the
 * MP3 decoder adds. Layers of one set share a length and can be faded in and out over each other.
 *
 * The melodies sit beside the drums, never over them: a flute, a thumb piano, a marimba, a gourd bow (a cousin of Angola's
 * hungu), a trough zither, horn calls for the raid, and a quiet cello as the one piece of film scoring. Each is a separate
 * `tune` layer, levelled against the drums it belongs to (`under`), so the drums can always be heard alone.
 *
 * The music is original. It uses the twelve-pulse timeline and the interlocking parts common to much Central and West
 * African drumming; it is not a transcription, and no record of what was played at Palmares survives. The tall hand drums
 * are SOMA's tumba, conga and quinto (whose ancestors are Kongo-Angola drums), over a big stick-played double-headed bass.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { SM, RV, veilDecayForHall } from '../../services/melos/instruments/soma/params';
import { SOMA_PRESETS, expandSomaMacros } from '../../services/melos/instruments/soma/presets';
import { sing, strike, type Note } from './palmaresVoices';
import { SOMA_STROKES, type SomaStroke } from '../../services/melos/instruments/soma/handMap';

const SR = 48000, PAD = 0.25, TAIL = 5;
const OUT = path.resolve('public/games/era-clash/3d/assets/music/palmares');
const TMP = process.env.PALMARES_CACHE || 'D:/plajah-tmp/palmares-drums';
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(TMP, { recursive: true });
const wasm = new WebAssembly.Module(fs.readFileSync(path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));

/* ── the players ─────────────────────────────────────────────────────────────────────────────────────────── */
interface Drum { preset: string; note: number; pan: number; gain: number; hall: number; stick?: boolean; late: number; loose: number }
const DRUMS: Record<string, Drum> = {
  bass: { preset: 'dundun-dununba', note: 41, pan: 0, gain: 0.85, hall: 0.16, stick: true, late: 0.004, loose: 0.005 },
  low: { preset: 'dundun-dununba', note: 36, pan: -0.12, gain: 0.9, hall: 0.24, stick: true, late: 0.002, loose: 0.006 },
  tumba: { preset: 'tumba-palma-bass', note: 45, pan: -0.42, gain: 1.15, hall: 0.12, late: 0.006, loose: 0.006 },
  conga: { preset: 'conga-habana-open', note: 52, pan: 0.36, gain: 1.5, hall: 0.11, late: 0.003, loose: 0.007 },
  quinto: { preset: 'quinto-slap-sec', note: 60, pan: 0.1, gain: 1.75, hall: 0.13, late: -0.003, loose: 0.008 },
  bassE: { preset: 'dundun-dununba', note: 40, pan: 0, gain: 0.85, hall: 0.16, stick: true, late: 0.004, loose: 0.005 },
  shell: { preset: 'quinto-slap-sec', note: 69, pan: -0.62, gain: 0.85, hall: 0.1, stick: true, late: 0, loose: 0.003 },
};
/** One letter is one pulse. Capitals are leaned on. Two letters in brackets share a pulse. */
const STROKE: Record<string, SomaStroke> = { b: 'bass', t: 'tone', s: 'slap', m: 'muted', h: 'heel', e: 'toe', p: 'tip', r: 'rim' };
type Part = [drum: keyof typeof DRUMS, vel: number, bars: string[]];
/** A melodic line: voice, level in dB beside the others, seat, room, and bars of `note/pulses`; `r` rests, `^` leans on it. */
type Line = [voice: string, db: number, pan: number, room: number, bars: string[]];
interface Cue { pulse: number; bars: number; parts: Part[]; set: string; tune?: Line[]; under?: string; rel?: number }
const rep = (n: number, ...b: string[]) => Array.from({ length: n }, () => b).flat();
const REST = '............';

/* ── the music ───────────────────────────────────────────────────────────────────────────────────────────── */
const TIMELINE = 'R.r.rR.r.r.r';
const CUES: Record<string, Cue> = {
  // walking the hills: a big drum far off, and a low hand drum that answers it
  path: { set: 'day', pulse: 0.2, bars: 16, parts: [
    ['bass', 0.62, rep(2, 'T.....t.....', '......t..T..', 'T.....t.....', '....t.t..t..', 'T.....t.....', '......t..T..', 'T.....T..t..', REST)],
    ['tumba', 0.5, rep(2, '...h.eb.....', '...h.et..t..', '...h.eb.....', '.....hb.t.t.', '...h.eb.....', '...h.et..t..', '......b...tt', 'B..t.t..b...')]] },
  // the village: the timeline struck on a drum's side, and two hand drums locked together under it
  circle: { set: 'day', pulse: 0.2, bars: 16, parts: [
    ['shell', 0.62, rep(16, TIMELINE)],
    ['tumba', 0.7, rep(2, 'B.ht.eB.httt', 'B.ht.eB.ht.e', 'B.ht.eB.httt', 'B.ht.TB.T.tt', 'B.ht.eB.httt', 'B.ht.eB.ht.e', 'B.ht.eB.httt', 'B.TT.TB.tttt')],
    ['conga', 0.66, [...rep(3, 'hetSehetSmtt', 'hetSehetS.mt'), 'hetSehetSmtt', 'S.tS.tS.(tt)Stt', ...rep(3, 'hetSehetSmtt', 'hetSehetS.mt'), 'hetSehetSmtt', '(pp)p(tt)tS.(tt)tS.T.']]] },
  // the lead: calls, leaves room, answers itself, and only opens up near the end
  lead: { set: 'day', pulse: 0.2, bars: 16, parts: [
    ['quinto', 0.74, [
      'S..t.tS.....', REST, 'S..t.tS.ttS.', '......ppp...',
      'T.tT.tS..S..', '...pp.t.t.S.', 'T.tT.tS.S.S.', REST,
      '(pp)p(pp)pt.S.....', '......S.tT.t', 'S.S.S.tttT..', '.........ppp',
      'T.tS.tT.tS.t', 'T.tS.(tt)T.tS.(tt)', 'S(tt)tS(tt)tS(tt)tS.t', 'S..S..T.T.S.']]] },
  // fireside: fingers and palms, slow, the big drum barely touched
  night: { set: 'night', pulse: 0.26, bars: 12, parts: [
    ['bass', 0.34, rep(3, 't...........', '.........t..', 't...........', REST)],
    ['tumba', 0.46, rep(3, 'b..h.et..h.e', 'b..h.et...t.', 'b..h.et..h.e', 'b..t..t.hehe')],
    ['conga', 0.36, rep(3, '..p.pm..p.pm', '..p.pm..t...', '..p.pm..p.pm', '..p.pt.(pp)p.t.')],
    ['shell', 0.24, rep(3, REST, 'r.r.rr.r.r.r', REST, 'r.r.rr.r.r.r')]] },
  // the run home: everything he has, and the big drums under his feet
  drive: { set: 'raid', pulse: 0.15, bars: 20, parts: [
    ['low', 0.92, rep(5, 'T.....T..T..', 'T.....T.T.T.', 'T.....T..T..', 'T..T..T.T.T.')],
    ['bass', 0.82, rep(5, '...t.t...t.t', '...t.t.t.t.t', '...t.t...t.t', '..tT.tT.tTtt')],
    ['tumba', 0.84, rep(5, 'BttBttBttBtt', 'BttBttBtTBtT', 'BttBttBttBtt', 'BtTBtTB.TTTT')],
    ['conga', 0.78, rep(5, 'hSthSthSthSt', 'hSthSthStSSt', 'hSthSthSthSt', 'S.tS.tS(tt)tSSS')],
    ['quinto', 0.86, [REST, '......S.S.S.', REST, 'S..S..S.S.S.', 'T.tT.tS.....', '......S.S.S.', 'T.tT.tS.S.S.', '(tt)t(tt)t(tt)tS.S.S.',
      REST, 'S..S..S.....', REST, 'S..S..SSS...', 'S.tS.tS.tS.t', 'S.tS.tS.tS.t', '(tt)S(tt)S(tt)S(tt)S(tt)S(tt)S', 'S..S..S.S.S.', REST, 'S.S.S.S.....', 'T.tT.tT.tT.t', '(tt)t(tt)t(tt)t(tt)t(tt)tSS']]] },
  // inside the burnt village: one drum
  toll: { set: 'raid', pulse: 0.15, bars: 20, parts: [
    ['low', 0.72, rep(5, 'T.t.........', REST, REST, REST)],
    ['tumba', 0.3, rep(5, REST, REST, '......h..e..', 'b...........')]] },
};
/* the songs: drums and tune are separate layers of the same length */
const FLUTE = 'aulos-concert-flute', ALTO = 'aulos-alto-flute-cinema', THUMB = 'vela-arp-kalimba-organic', MARIMBA = 'rosewood-marimba-arch', BOW = 'tonos-uhadi-chest-vowel', TROUGH = 'tonos-inanga-whisper-trough', HORN = 'cornu-solo-horn', CELLO = 'arco-solo-cello-expressive';
const _ = 'r/12', long = (n: string) => `${n}/12`;
const bowA = '^A2/3 A2/2 A2/1 A2/3 E3/2 A2/1', bowG = '^G2/3 G2/2 G2/1 G2/3 D3/2 G2/1';
const thumb = (a: string, b: string, c: string, d: string) => `^${a}/2 ${d}/1 ${c}/2 ${b}/1 ^${a}/2 ${c}/1 ${d}/2 ${c}/1`;
const TA = thumb('A4', 'G4', 'C5', 'E5'), TG = thumb('G4', 'D4', 'B4', 'D5'), TF = thumb('F4', 'C4', 'A4', 'C5'), TC = thumb('C5', 'G4', 'E5', 'G5');
const root = (a: string, b: string, c: string) => `^${a}/5 ${b}/1 ${c}/3 ${b}/3`;
// two sticks a hand apart, rolling against the timeline
const roll = (a: string, b: string, c: string) => `^${a}/2 ${b}/2 ${c}/1 ${a}/2 ${b}/2 ${c}/2 ${b}/1`;
Object.assign(CUES, {
  // the hunt: he moves, the drums breathe with him, and a flute calls across the valley
  'hunt-drums': { set: 'hunt', pulse: 0.24, bars: 16, parts: [
    ['low', 0.6, rep(2, 'T...........', REST, REST, REST, 'T...........', REST, REST, '......t.t.tt')],
    ['bassE', 0.52, rep(4, 'T.....t..t..', '......t.....', 'T.....t..t..', '...t..t..T..')],
    ['tumba', 0.6, rep(4, 'B.he.eb.het.', 'b.he.eb.t.tt', 'B.he.eb.het.', 'b.t.tTB.t.tt')],
    ['conga', 0.46, [...rep(8, REST), ...rep(4, '..m..m..m.tt', '..m..m..S...')]],
    ['shell', 0.34, rep(8, REST, TIMELINE)]] },
  'hunt-tune': { set: 'hunt', pulse: 0.24, bars: 16, under: 'hunt-drums', rel: -4, parts: [], tune: [
    [BOW, -3, -0.35, 0.12, rep(4, bowA, bowA, bowG, bowA)],
    [FLUTE, 0, 0.3, 0.3, [_, _, 'r/3 ^E5/6 G5/3', 'E5/7 D5/2 C5/3', 'A4/9 r/3', _, 'r/6 C5/3 D5/3', '^E5/9 r/3', 'r/3 ^A5/5 G5/1 E5/3', 'G5/6 E5/3 D5/3', 'C5/3 D5/3 A4/6', _, 'r/6 E5/2 D5/1 C5/3', 'D5/6 G4/6', '^A4/10 r/2', _]],
    [CELLO, -7, 0, 0.34, [...rep(8, _), 'A2/24', '', 'G2/24', '', 'F2/24', '', 'A2/22 r/2', '']]] },
  // the river: thumb piano like water over stones, hand drums close and light
  'river-drums': { set: 'river', pulse: 0.19, bars: 16, parts: [
    ['bassE', 0.56, rep(4, 'T.....t..T..', '....t.t.....', 'T.....t..T..', '....t.T.t.t.')],
    ['tumba', 0.68, rep(4, 'B.te.tB.te.t', 'B.te.tB.t.tt', 'B.te.tB.te.t', 'B.tT.tB.TTtt')],
    ['conga', 0.62, rep(4, 'heSeh.heSett', 'heSeh.S.tt.t', 'heSeh.heSett', 'S.tt.S.tt(tt)S.')],
    ['shell', 0.44, rep(16, TIMELINE)],
    ['quinto', 0.6, [...rep(7, REST), '......S.t.tt', ...rep(3, REST), 'S.t.tS......', ...rep(3, REST), 'T.tT.tS.S.S.']]] },
  'river-tune': { set: 'river', pulse: 0.19, bars: 16, under: 'river-drums', rel: -5, parts: [], tune: [
    [THUMB, 0, -0.3, 0.16, rep(2, TA, TA, TG, TG, TF, TF, TG, TA)],
    [MARIMBA, -5, 0.35, 0.1, rep(2, root('A2', 'E3', 'A3'), root('A2', 'E3', 'C4'), root('G2', 'D3', 'G3'), root('G2', 'D3', 'B3'), root('F2', 'C3', 'F3'), root('F2', 'C3', 'A3'), root('G2', 'D3', 'G3'), root('A2', 'E3', 'A3'))],
    [FLUTE, -2, 0.15, 0.28, [...rep(8, _), '^E5/3 D5/2 C5/1 D5/3 E5/3', 'A4/9 r/3', 'r/3 B4/3 ^D5/5 B4/1', 'G4/9 r/3', '^C5/3 D5/2 E5/1 G5/3 E5/3', 'C5/9 r/3', 'r/3 D5/3 B4/3 D5/3', '^A4/9 r/3']]] },
  // the feast: the whole village, and the lead drum has the last word
  'feast-drums': { set: 'feast', pulse: 0.18, bars: 16, parts: [
    ['low', 0.7, rep(4, 'T.....T.....', '......T..T..', 'T.....T.....', '......T.T.T.')],
    ['bassE', 0.76, rep(4, 'T..t..t..T..', '..t.T.t..T..', 'T..t..t..T..', '..t.T.T.TtT.')],
    ['tumba', 0.8, rep(4, 'B.ttTeB.ttTe', 'B.ttTeB.T.tt', 'B.ttTeB.ttTe', 'B.TT.TB.TTTT')],
    ['conga', 0.76, rep(4, 'hetSehetSmtt', 'hetSehS.tSmt', 'hetSehetSmtt', 'S.tS.tS(tt)tS.S')],
    ['shell', 0.66, rep(16, TIMELINE)],
    ['quinto', 0.84, [REST, REST, REST, 'S.S.tT.tS...', REST, REST, REST, '(tt)t(tt)tS.S.S.S.',
      'T.tT.tS.....', '......T.tS.S', 'T.tT.tS..S..', '(pp)p(pp)p(tt)tS.S...', 'S.tS.tS.tS.t', 'T(tt)tT(tt)tS.S.S.', '(tt)t(tt)t(tt)t(tt)t(tt)tS.', 'S..S..S.S.S.']]] },
  'feast-tune': { set: 'feast', pulse: 0.18, bars: 16, under: 'feast-drums', rel: -6, parts: [], tune: [
    [MARIMBA, 0, -0.35, 0.1, rep(4, roll('C4', 'G4', 'E4'), roll('A3', 'E4', 'C4'), roll('F3', 'C4', 'A3'), roll('G3', 'D4', 'B3'))],
    [THUMB, -3, 0.4, 0.14, rep(4, TC, TA, TF, TG)],
    [FLUTE, 0, 0.1, 0.24, ['^G5/3 E5/2 G5/1 A5/3 G5/3', 'E5/6 r/6', '^A5/3 G5/2 E5/1 D5/3 C5/3', 'D5/6 r/6', '^G5/3 E5/2 G5/1 A5/3 G5/3', 'E5/6 r/6', '^C5/3 D5/2 E5/1 D5/3 B4/3', 'C5/6 r/6', ...rep(4, _), '^G5/3 E5/2 G5/1 A5/3 C6/3', 'A5/6 r/6', '^A5/3 G5/2 E5/1 D5/3 B4/3', '^C5/8 r/4']]] },
  // Kieza's sleep: fingertips, a heel on the skin, and a mother's tune on the thumb piano
  'sleep-drums': { set: 'sleep', pulse: 0.3, bars: 12, parts: [
    ['bassE', 0.4, rep(3, 't.....t.....', '.........t..', 't.....t.....', REST)],
    ['tumba', 0.52, rep(3, 'b..h.et..h.e', 'b..h.et...t.', 'b..h.et..h.e', 'b..t..t.t.he')],
    ['conga', 0.42, rep(3, '..p.pm..p.pm', '..p.pm..t...', '..p.pm..p.pm', '..p.pt..p.t.')]] },
  'sleep-tune': { set: 'sleep', pulse: 0.3, bars: 12, under: 'sleep-drums', rel: -3, parts: [], tune: [
    [THUMB, 0, -0.25, 0.2, ['^E5/3 C5/3 D5/2 C5/1 A4/3', 'G4/3 A4/3 C5/6', '^E5/3 G5/3 E5/2 D5/1 C5/3', 'D5/9 r/3', '^E5/3 C5/3 D5/2 C5/1 A4/3', 'G4/3 A4/3 C5/6', '^D5/3 E5/2 D5/1 C5/3 G4/3', 'A4/9 r/3', '^A4/3 C5/3 E5/3 C5/3', '^G4/3 B4/3 D5/3 B4/3', '^F4/3 A4/3 C5/3 A4/3', '^A4/9 r/3']],
    [TROUGH, -4, 0.3, 0.16, rep(3, '^A2/6 E3/3 A3/3', '^F2/6 C3/3 F3/3', '^C3/6 G3/3 C4/3', '^G2/6 D3/3 G3/3')],
    [ALTO, -4, 0.1, 0.32, [...rep(8, _), 'E4/9 r/3', 'D4/9 r/3', 'C4/6 D4/6', 'A3/10 r/2']]] },
  // the run home, called on by horns
  horns: { set: 'raid', pulse: 0.15, bars: 20, under: 'drive', rel: -7, parts: [], tune: [
    [HORN, 0, -0.4, 0.26, ['^A3/3 A3/3 ^E4/6', 'E4/6 r/6', _, _, '^A3/3 A3/3 ^G4/6', 'E4/9 r/3', _, _, ...rep(4, _), '^A3/6 C4/6', '^C4/6 E4/6', '^G4/12', '^A4/10 r/2', _, _, '^A3/3 A3/3 ^E4/6', 'E4/8 r/4']],
    [HORN, -2, 0.4, 0.26, [_, 'r/6 ^A3/3 A3/3', '^E4/9 r/3', _, _, 'r/6 ^A3/3 A3/3', '^C4/9 r/3', _, ...rep(4, _), '^A3/12', '^A3/12', '^C4/12', '^E4/10 r/2', _, _, _, 'r/6 ^A3/6']],
    [CELLO, -8, 0, 0.3, [...rep(8, _), '^A2/24', '', 'G2/24', '', '^F2/24', '', '^E2/22 r/2', '', ...rep(4, _)]]] },
  // what he finds: a flute that cannot finish its phrase
  lament: { set: 'raid', pulse: 0.15, bars: 20, under: 'toll', rel: -1, parts: [], tune: [
    [ALTO, 0, 0.2, 0.4, [_, _, 'r/6 ^E4/18', '', 'D4/8 C4/4', 'A3/20 r/4', '', _, 'r/6 C4/6', '^E4/18 G4/6', '', 'E4/10 D4/2', 'C4/18 r/6', '', _, _, 'r/6 ^D4/12 C4/6', '', 'A3/20 r/4', '']],
    [CELLO, -6, -0.2, 0.38, ['A2/46 r/2', '', '', '', 'F2/46 r/2', '', '', '', 'A2/46 r/2', '', '', '', 'F2/46 r/2', '', '', '', 'A2/40 r/8', '', '', '']]] },
} satisfies Record<string, Cue>);
/** Short pieces laid over the loops: a new place found, and the call when the raid comes. */
const CALLS: Record<string, Cue> = {
  arrive: { set: 'call', pulse: 0.2, bars: 1, parts: [['quinto', 0.6, ['p.pt.tS.....']], ['tumba', 0.6, ['......B..t..']]] },
  alarm: { set: 'call', pulse: 0.15, bars: 3, parts: [['low', 1, ['T..T..T.....', 'T..T..T.T.T.', 'T...........']], ['bass', 0.95, ['T..T..T.....', 'T..T..T.T.T.', 'T...........']], ['quinto', 0.95, ['......S.S.S.', '......SSSSSS', 'S...........']]] },
};

/* ── playing it ──────────────────────────────────────────────────────────────────────────────────────────── */
let seed = 1; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
interface Hit { at: number; vel: number; stroke: SomaStroke; hand: number }
function hits(part: Part, cue: Cue, name: string): Hit[] {
  const [drum, vel, bars] = part, d = DRUMS[drum], out: Hit[] = []; let hand = 0;
  if (bars.length !== cue.bars) throw new Error(`${name}/${drum}: ${bars.length} bars, wants ${cue.bars}`);
  bars.forEach((bar, b) => {
    const cells = bar.match(/\(..\)|./g) ?? []; if (cells.length !== 12) throw new Error(`${name}/${drum} bar ${b + 1}: ${cells.length} pulses`);
    cells.forEach((cell, p) => { const l = cell.replace(/[()]/g, ''); [...l].forEach((ch, i) => {
      if (ch === '.') return; const stroke = STROKE[ch.toLowerCase()]; if (!stroke) throw new Error(`stroke ${ch}`);
      const strong = ch !== ch.toLowerCase(), beat = p % 3 === 0 ? 1 : p % 3 === 2 ? 0.93 : 0.86;
      // the last pulse of each beat leans toward the next: that is most of the lilt
      const lean = p % 3 === 2 ? 0.035 : p % 3 === 1 ? 0.015 : 0;
      const at = ((b * 12 + p) + i / l.length + lean) * cue.pulse + d.late + (rnd() + rnd() - 1) * d.loose;
      out.push({ at, vel: Math.min(1, vel * (strong ? 1.16 : 0.82) * beat * (l.length > 1 ? 0.84 : 1) * (0.93 + rnd() * 0.14)), stroke, hand: hand++ & 1 });
    }); });
  });
  return out.sort((a, b) => a.at - b.at);
}
type Wasm = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };
function play(drum: string, list: Hit[], frames: number): [Float32Array, Float32Array] {
  const d = DRUMS[drum], pre = SOMA_PRESETS.find((p) => p.id === d.preset)!, x = new WebAssembly.Instance(wasm, {}).exports as unknown as Wasm, eng = x.pa_create(SR);
  const base = expandSomaMacros(pre.params, pre.macros); base[RV.MIX] = d.hall; if (d.preset === 'dundun-dununba') base[SM.STRIKER_HARDNESS] = 0.82; // a wooden stick you can hear on a small speaker
  for (const [k, v] of Object.entries(base)) x.pa_set_param(eng, +k, +k === RV.DECAY ? veilDecayForHall(v) : v);
  const L = new Float32Array(frames), R = new Float32Array(frames), l = x.pa_out_ptr(eng, 0), r = x.pa_out_ptr(eng, 1); let at = 0, id = 1;
  const run = (to: number) => { while (at < to) { const n = Math.min(128, to - at); x.pa_render(eng, n); L.set(new Float32Array(x.memory.buffer, l, n), at); R.set(new Float32Array(x.memory.buffer, r, n), at); at += n; } };
  for (const h of list) {
    run(Math.min(frames, Math.max(0, Math.round(h.at * SR))));
    const s = SOMA_STROKES[h.stroke], set = (k: number, v: number) => x.pa_set_param(eng, k, v);
    set(SM.STRIKE_POS, Math.min(0.94, (d.stick ? (h.stroke === 'rim' ? 0.93 : 0.36) : s.pos) + (rnd() - 0.5) * 0.05)); set(SM.STRIKE_ANGLE, (h.hand ? 0.32 : 0.68) + (rnd() - 0.5) * 0.06); if (!d.stick) set(SM.STRIKER_TYPE, s.striker); else if (h.stroke === 'rim') set(SM.STRIKER_TYPE, 4);
    x.pa_note_on(eng, d.note + (rnd() - 0.5) * 0.12, h.vel * (d.stick ? 1 : s.vel), id++, 0);
  }
  run(frames); x.pa_destroy(eng);
  const a = (d.pan + 1) * Math.PI / 4, gl = Math.cos(a) * Math.SQRT2 * d.gain, gr = Math.sin(a) * Math.SQRT2 * d.gain; for (let i = 0; i < frames; i++) { L[i] *= gl; R[i] *= gr; } return [L, R];
}

const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function notes(line: Line, cue: Cue, name: string): Note[] {
  const [voice, , , , bars] = line, blown = /aulos|cornu|arco/.test(voice), out: Note[] = []; let p = 0; if (bars.length !== cue.bars) throw new Error(`${name}/${voice}: ${bars.length} bars, wants ${cue.bars}`);
  for (const tok of bars.join(' ').split(/\s+/).filter(Boolean)) {
    const m = /^(\^?)(?:r|([A-G])(\d))\/(\d+)$/.exec(tok); if (!m) throw new Error(`${name}: ${tok}`); const n = +m[4];
    if (m[2]) { const beat = p % 3 === 0; out.push({ at: (p + (p % 3 === 2 ? 0.035 : p % 3 === 1 ? 0.015 : 0)) * cue.pulse + (!blown ? 0.004 : /aulos/.test(voice) ? (+m[3] < 5 ? -0.09 : -0.045) : -0.03) + (rnd() - 0.5) * 0.016, dur: n * cue.pulse * (blown ? 0.97 : 0.85), key: NOTE[m[2]] + 12 * (+m[3] + 1), vel: Math.min(1, (m[1] ? 0.78 : beat ? 0.64 : 0.55) * (0.93 + rnd() * 0.14)) }); } p += n; }
  if (p !== cue.bars * 12) throw new Error(`${name}/${voice}: ${p} pulses, wants ${cue.bars * 12}`); return out;
}
/** Level of a line while it is sounding, so a sparse one is not turned up for its rests. */
function sounding(L: Float32Array, R: Float32Array): number { const w: number[] = []; for (let i = 0; i + 4800 < L.length; i += 4800) { let e = 0; for (let j = i; j < i + 4800; j++) e += L[j] ** 2 + R[j] ** 2; w.push(e / 9600); } const m = Math.max(...w), k = w.filter((v) => v > m * 0.01); return Math.sqrt(k.reduce((a, b) => a + b, 0) / k.length); }

const args = process.argv.slice(2), one = args[0] === '--one' ? args[1] : '', only = one ? [one] : args, ALL = { ...CUES, ...CALLS };
if (!one) { // each cue in its own process, all at once
  const names = Object.keys(ALL).filter((n) => !only.length || only.includes(n));
  await Promise.all(names.map((n) => new Promise<void>((ok, no) => spawn(process.execPath, [...process.execArgv, process.argv[1], '--one', n], { stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(n)) : ok())))));
  console.log(execFileSync('python', [path.resolve('scripts/games/masterPalmaresDrums.py'), TMP, OUT], { encoding: 'utf8' })); process.exit(0);
}
for (const [name, cue] of Object.entries(ALL)) {
  if (only.length && !only.includes(name)) continue;
  seed = [...name].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const loop = Math.round(cue.pulse * 12 * cue.bars * SR), n = loop + TAIL * SR, L = new Float32Array(n), R = new Float32Array(n), t0 = Date.now(), solo: Record<string, number> = {};
  for (const part of cue.parts) { const [a, b] = play(part[0], hits(part, cue, name), n); let e = 0; for (let i = 0; i < n; i++) { L[i] += a[i]; R[i] += b[i]; e += a[i] ** 2 + b[i] ** 2; } solo[part[0]] = +(10 * Math.log10(e / n / 2 + 1e-12)).toFixed(1); }
  for (const line of cue.tune ?? []) { const [voice, dB, pan, room] = line, [a, b] = (/kalimba|marimba/.test(voice) ? strike : sing)(wasm, SR, voice, notes(line, cue, name), n, room), g = 0.1 * 10 ** (dB / 20) / sounding(a, b), q = (pan + 1) * Math.PI / 4, gl = g * Math.cos(q) * Math.SQRT2, gr = g * Math.sin(q) * Math.SQRT2; for (let i = 0; i < n; i++) { L[i] += a[i] * gl; R[i] += b[i] * gr; } solo[voice] = +(20 * Math.log10(1 / g)).toFixed(1); }
  const call = cue.set === 'call', pad = call ? 0 : Math.round(PAD * SR), len = call ? n : loop + 2 * pad, out = new Float32Array(len * 2);
  // the ring past the end belongs to the start of the next time round
  if (!call) for (let i = loop; i < n; i++) { L[i - loop] += L[i]; R[i - loop] += R[i]; }
  for (let i = 0; i < len; i++) { const j = call ? i : (i - pad + loop) % loop; out[i * 2] = L[j]; out[i * 2 + 1] = R[j]; }
  fs.writeFileSync(path.join(TMP, `${name}.f32`), Buffer.from(out.buffer));
  const report = { set: cue.set, loop: loop / SR, pulse: cue.pulse, call, under: cue.under, rel: cue.rel }; fs.writeFileSync(path.join(TMP, `${name}.json`), JSON.stringify(report)); console.log(name.padEnd(8), `${(loop / SR).toFixed(1)} s  made in ${((Date.now() - t0) / 1000).toFixed(1)} s`, solo);
}
