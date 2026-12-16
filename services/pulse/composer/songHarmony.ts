// The song's harmony as a plan, not a loop.
//
// Before this, every Pulse song played its one 3–4 chord progression from the first bar to the last:
// the breakdown sat on the drop's chords, the build never pulled anywhere, the last drop was the first
// drop again. A composer writes the sections against each other. This module takes the progression the
// council chose (the drop's, which the hook was written on) and lays a whole-song chord map over the
// form:
//
//   • intro / outro       the home progression (DJ-safe), the outro lands on the tonic
//   • groove (verse)      a re-voiced or rotated version of home, or a sibling loop from the pool
//   • breakdown           a contrasting progression that moves away from home (relative major, iv,
//                         borrowed and Phrygian colour), so the return of the drop means something
//   • build               climbs: subdominant → dominant, the last slot is a dominant pulling into the drop
//   • drop 1              home, exactly what the hook was written over
//   • later drops         home, with the second half lifted (substitutions, a secondary dominant
//                         turnaround) so the last drop is the peak, not a repeat
//
// The map is returned as a PulseProgression whose `chords` run the whole song (one per barsPerChord
// slot), so every consumer that reads `chords[floor(bar / bpc) % n]` gets the section's chord with no
// other change. Deterministic per seed; it never depends on the device (the layout is the shared one).

import { parseRomanToken, type PulseProgression, type ResolvedChord } from '../harmony';
import { progressionMode, scaleTonicMode } from './progressionWriter';
import { mulberry32, type PulseSectionKind } from '../algorithms';

export interface HarmonyLayoutSection {
  section: PulseSectionKind;
  label: string;
  bars: number;
}

export interface SongHarmonyPlan {
  /** Whole-song chord map: `chords[slot]`, slot = floor(bar / barsPerChord). */
  progression: PulseProgression;
  /** What each section plays (for the credits, captions and Chora export). */
  sections: Array<{ label: string; startBar: number; bars: number; romans: string[] }>;
  /** One line for the council's change log. */
  summary: string;
}

type Mode = 'major' | 'minor';

// Contrasting progressions per mode. Written as Roman numerals relative to the song key; extensions
// come from the style's colour when the token is a plain triad.
const BREAKDOWN: Record<Mode, string[][]> = {
  minor: [
    ['bVI', 'bIII', 'bVII', 'iv'],
    ['iv', 'bVI', 'bIII', 'bVII'],
    ['bVImaj7', 'bVII', 'v', 'i'],
    ['bII', 'bVI', 'iv', 'v'],
    ['iv9', 'bVII', 'bIIImaj7', 'bVImaj7'],
    ['bIII', 'bVII', 'iv', 'bVI'],
    ['bVI', 'iv', 'bIII', 'bVII', 'bVI', 'iv', 'bII', 'v'],
    // Gospel-tinged descending minor walk & Neo-Soul jazz turnaround
    ['iv9', 'bVII13', 'bIIImaj9', 'bVImaj9'],
  ],
  major: [
    ['vi', 'IV', 'I', 'V'],
    ['ii', 'V', 'iii', 'vi'],
    ['IV', 'iv', 'I', 'V'],
    ['vi', 'iii', 'IV', 'I'],
    ['IVmaj7', 'iii7', 'ii7', 'I'],
    ['bVI', 'bVII', 'I', 'V'],
    ['vi', 'V', 'IV', 'iii', 'ii', 'iii', 'IV', 'V'],
    // 80s City Pop Royal Road + Triumphant Gospel minor-plagal lift
    ['IVmaj7', 'V7', 'iii7', 'vi9'],
    ['IVmaj9', 'iv6', 'bVImaj9', 'bVII13sus4'],
  ],
};

/** Builds climb; the last chord is replaced by the turnaround into the drop.
 *  Includes Deadmau5 / Melodic Techno / Trance tonic pedal-point tension (`bVI/i`, `bVII/i`, `IV/I`)! */
const BUILD: Record<Mode, string[][]> = {
  minor: [
    ['bVI', 'bVII', 'i', 'bVII'],
    ['iv', 'v', 'bVI', 'bVII'],
    ['bVI', 'iv', 'bVII', 'v'],
    ['i', 'bVII', 'bVI', 'bVII'],
    // Tonic pedal-point tension: upper harmony climbs while bass holds tonic until release on Drop!
    ['i9', 'bVI/i', 'bVII/i', 'iv/i'],
  ],
  major: [
    ['IV', 'V', 'vi', 'V'],
    ['ii', 'iii', 'IV', 'V'],
    ['IV', 'I', 'ii', 'V'],
    ['vi', 'IV', 'ii', 'V'],
    // Tonic pedal tension (Progressive / Gospel / City Pop build)
    ['Iadd9', 'IV/I', 'V/I', 'IV/I'],
  ],
};

/** The chord that pulls into a drop (last slot of a build). */
const TURNAROUND: Record<Mode, string[]> = {
  minor: ['V7', 'Vsus4', 'bVII', 'V', 'V7#5#9'],
  major: ['V7', 'V13sus4', 'Vsus4', 'V', 'iii7'],
};

/** Substitutes for the second half of a later drop: home chord roman → lifted alternative. */
const LIFT: Record<Mode, Record<string, string[]>> = {
  minor: { bVI: ['iv9', 'bII'], bVII: ['V7', 'v9'], bIII: ['bIIImaj7', 'v'], iv: ['bVI', 'ii7b5'], v: ['V7'], i: ['i9'] },
  major: { IV: ['ii9', 'iv'], V: ['V7', 'V/V'], vi: ['vi9', 'iii7'], ii: ['IV', 'II7'], iii: ['V/vi', 'iii7'], I: ['Imaj9'] },
};

function numeral(roman: string): string {
  const m = roman.match(/^([b#♭♯]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)/);
  return m ? m[1].replace('♭', 'b').replace('♯', '#') + m[2] : roman;
}

function parseAll(romans: string[], keyPc: number, colour: 0 | 1 | 2 | 3): ResolvedChord[] | null {
  const out: ResolvedChord[] = [];
  for (const t of romans) {
    // "V/V" (secondary dominant) is not a slash chord here: it is II7 in the key.
    const tok = t === 'V/V' ? 'II7' : t === 'V/vi' ? 'III7' : t;
    const c = parseRomanToken(tok, keyPc, colour);
    if (!c) return null;
    out.push({ ...c, roman: t });
  }
  return out;
}

export function planSongHarmony(opts: {
  home: PulseProgression;
  pool: PulseProgression[];
  layout: HarmonyLayoutSection[];
  barsPerChord: number;
  keyPc: number;
  scaleId: string;
  colour: 0 | 1 | 2 | 3;
  seed: number;
  /** 0 polite … 1 wild (track.character.edge): wilder songs take the darker / borrowed options. */
  edge?: number;
}): SongHarmonyPlan {
  const { home, layout, keyPc, colour } = opts;
  const bpc = Math.max(1, opts.barsPerChord);
  const r = mulberry32((opts.seed ^ 0x5a17_c0de) >>> 0);
  const mode: Mode = progressionMode(home) ?? scaleTonicMode(opts.scaleId) ?? 'minor';
  const edge = opts.edge ?? 0.5;
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length) % xs.length];
  // Wilder songs lean to the later (more borrowed / modal) options of each list.
  const pickEdgy = <T,>(xs: T[]): T => {
    const u = Math.min(0.999, Math.max(0, r() * 0.7 + edge * 0.3));
    return xs[Math.floor(u * xs.length)];
  };

  const homeChords = home.chords.length ? home.chords : (parseAll(mode === 'minor' ? ['i', 'bVI', 'bIII', 'bVII'] : ['I', 'V', 'vi', 'IV'], keyPc, colour) ?? []);
  const homeRomans = homeChords.map((c) => c.roman);
  const homeSet = new Set(homeRomans.map(numeral));

  // A breakdown that actually leaves home: prefer options sharing at most one numeral with the drop.
  const bdOptions = BREAKDOWN[mode].filter((p) => p.filter((t) => homeSet.has(numeral(t))).length <= 2);
  const breakdownRomans = pickEdgy(bdOptions.length ? bdOptions : BREAKDOWN[mode]);
  const buildRomans = pick(BUILD[mode]);
  const turn = pickEdgy(TURNAROUND[mode]);
  // The verse/groove: a sibling loop from the genre pool (different chords, same world), else home
  // rotated to start on its second chord.
  const siblings = opts.pool.filter((p) => p.id !== home.id && p.chords.length >= 3 && p.chords.some((c) => !homeSet.has(numeral(c.roman))));
  const sibling = siblings.length ? siblings[Math.floor(r() * siblings.length)] : null;
  const grooveChords = sibling?.chords ?? [...homeChords.slice(1), homeChords[0]];

  const liftChords = (base: ResolvedChord[]): ResolvedChord[] => {
    const subs = LIFT[mode];
    return base.map((c, i) => {
      if (i < Math.ceil(base.length / 2)) return c;
      const alts = subs[numeral(c.roman)];
      if (!alts || r() < 0.35) return c;
      const p = parseAll([pick(alts)], keyPc, colour);
      return p ? p[0] : c;
    });
  };

  const bd = parseAll(breakdownRomans, keyPc, colour) ?? homeChords;
  const bu = parseAll(buildRomans, keyPc, colour) ?? homeChords;
  const tn = parseAll([turn], keyPc, colour)?.[0] ?? homeChords[homeChords.length - 1];
  const tonic = parseAll([mode === 'minor' ? 'i' : 'I'], keyPc, colour)?.[0] ?? homeChords[0];

  const chords: ResolvedChord[] = [];
  const plan: SongHarmonyPlan['sections'] = [];
  const totalDrops = layout.filter((s) => s.section === 'drop').length;
  let dropNo = 0;
  let bar = 0;
  for (let i = 0; i < layout.length; i++) {
    const s = layout[i];
    const slots = Math.max(1, Math.round(s.bars / bpc));
    const next = layout[i + 1];
    let src: ResolvedChord[];
    switch (s.section) {
      case 'breakdown':
      case 'unique':
        src = bd; break;
      case 'build':
        src = bu; break;
      case 'groove':
        src = grooveChords; break;
      case 'drop':
        dropNo++;
        src = dropNo >= 2 && dropNo === totalDrops ? [...homeChords, ...liftChords(homeChords)] : homeChords;
        break;
      default:
        src = homeChords;
    }
    const secChords: ResolvedChord[] = [];
    for (let k = 0; k < slots; k++) secChords.push(src[k % src.length]);
    // Pull into a drop: the last slot before it is the dominant / turnaround.
    if (next?.section === 'drop' && s.section !== 'drop' && slots >= 2) secChords[slots - 1] = tn;
    // The song ends home.
    if (s.section === 'outro' && !next) secChords[slots - 1] = tonic;
    chords.push(...secChords);
    plan.push({ label: s.label, startBar: bar, bars: s.bars, romans: secChords.map((c) => c.roman) });
    bar += s.bars;
  }

  const uniq = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) === i);
  const display = [
    `Drop: ${homeRomans.join(' – ')}`,
    `Breakdown: ${breakdownRomans.join(' – ')}`,
    `Build: ${buildRomans.slice(0, -1).join(' – ')} – ${turn}`,
    sibling ? `Verse: ${uniq(sibling.chords.map((c) => c.roman)).join(' – ')}` : null,
  ].filter(Boolean).join(' · ');
  return {
    progression: { ...home, id: `${home.id}+song`, romanDisplay: display, chords },
    sections: plan,
    summary: `Wrote the song's harmony section by section (breakdown ${breakdownRomans.join('–')}, builds turn on ${turn}${totalDrops >= 2 ? ', the last drop lifted' : ''})`,
  };
}

// ── Sung songs ─────────────────────────────────────────────────────────────────────────────────
// When Vesper sings a song on Pulse, the song brings its own chords (services/singer/pulseSongMusic.ts)
// and its vocal stem (verse 1, chorus, verse 2, bridge, each sung once). The band is new every airing;
// the harmony under her is the song's. This places the stem's sections in the form and writes the
// chord map so every bar under a sung section plays exactly the chart she was sung over.

export interface VocalSongInput {
  vocalist?: { id: string; name: string; voice: string; songId: string };
  /** Chart per stem section, one Roman token per bar ("i7 | i7 | iv7 | ..."). */
  charts: Record<'verse' | 'chorus' | 'bridge', string>;
  /** Where each section sits in the stem (seconds) and how many bars it lasts. */
  stem: Array<{ section: 'verse' | 'chorus' | 'bridge'; index: number; startSec: number; durSec: number; bars: number }>;
}

export interface VocalPlacement {
  /** Bar of the track where the sung section starts. */
  bar: number;
  bars: number;
  /** Which stem section (index into the stem layout) and where it starts in the stem file. */
  stemIndex: number;
  stemStartSec: number;
  stemDurSec: number;
  section: 'verse' | 'chorus' | 'bridge';
}

export function planVocalSong(opts: {
  layout: HarmonyLayoutSection[];
  song: VocalSongInput;
  barsPerChord: number;
  keyPc: number;
  home: PulseProgression;
}): { progression: PulseProgression; placements: VocalPlacement[]; summary: string } {
  const { layout, song } = opts;
  const bpc = Math.max(1, opts.barsPerChord);
  const bars = (chart: string) => chart.split('|').map((b) => b.trim().split(/\s+/)[0]).filter(Boolean);
  const chartChords = (sec: 'verse' | 'chorus' | 'bridge') => bars(song.charts[sec]).map((t) => {
    const c = parseRomanToken(t, opts.keyPc, 0);
    return c ? { ...c, roman: t } : opts.home.chords[0];
  });
  const stemOf = (sec: 'verse' | 'chorus' | 'bridge', nth = 0) => song.stem.filter((s) => s.section === sec)[nth] ?? song.stem.find((s) => s.section === sec)!;

  // Bars of the form, and the stretches between drops (groove/build/breakdown runs; never the intro
  // or outro, which stay instrumental for the DJ's mix). Each sung verse or bridge ends exactly where a
  // drop begins, so the verse leads into the chorus; the chorus opens every drop long enough for it.
  const total = layout.reduce((a, s) => a + s.bars, 0);
  const kindAt: PulseSectionKind[] = [];
  const dropStarts: number[] = [];
  let at = 0;
  for (const s of layout) {
    if (s.section === 'drop') dropStarts.push(at);
    for (let k = 0; k < s.bars; k++) kindAt.push(s.section);
    at += s.bars;
  }
  const placements: VocalPlacement[] = [];
  const order: Array<{ section: 'verse' | 'bridge'; nth: number }> = [{ section: 'verse', nth: 0 }, { section: 'verse', nth: 1 }, { section: 'bridge', nth: 0 }];
  let next = 0;
  const chorus = stemOf('chorus');
  dropStarts.forEach((d, di) => {
    // the quiet run before this drop (stops at the intro, a unique section or the previous drop)
    let run = 0;
    while (d - run - 1 >= 0 && !['drop', 'intro', 'outro', 'unique'].includes(kindAt[d - run - 1])) run++;
    const lastStretch = di === dropStarts.length - 1;
    const want: typeof order = [];
    if (next < order.length) want.push(order[next]);
    // the last stretch before the last drop takes verse + bridge when there's room and the bridge is left
    if (lastStretch && next + 1 < order.length) want.splice(0, 1, ...order.slice(Math.max(next, order.length - 2)));
    // keep the earliest parts that fit (verse before bridge), sung back to back into the drop
    while (want.length && want.reduce((n, w) => n + stemOf(w.section, w.nth).bars, 0) > run) want.pop();
    let end = d;
    for (const w of [...want].reverse()) {
      const st = stemOf(w.section, w.nth);
      placements.push({ bar: end - st.bars, bars: st.bars, stemIndex: st.index, stemStartSec: st.startSec, stemDurSec: st.durSec, section: w.section });
      end -= st.bars;
    }
    next = Math.min(order.length, next + placements.filter((p) => p.section !== 'chorus' && p.bar >= d - run && p.bar < d).length);
    const dropLen = kindAt.slice(d).findIndex((k) => k !== 'drop');
    if ((dropLen < 0 ? total - d : dropLen) >= chorus.bars) placements.push({ bar: d, bars: chorus.bars, stemIndex: chorus.index, stemStartSec: chorus.startSec, stemDurSec: chorus.durSec, section: 'chorus' });
  });
  placements.sort((x, y) => x.bar - y.bar);

  // The chord under every bar: a sung section plays its own chart from its first bar; drops play the
  // chorus chart from the drop's first bar; everything else plays the verse chart, phased so it meets
  // the next sung verse on its first bar.
  const perBar: ResolvedChord[] = [];
  const charts = { verse: chartChords('verse'), chorus: chartChords('chorus'), bridge: chartChords('bridge') };
  for (let b = 0; b < total; b++) {
    const p = placements.find((x) => b >= x.bar && b < x.bar + x.bars);
    if (p) { perBar.push(charts[p.section][(b - p.bar) % charts[p.section].length]); continue; }
    if (kindAt[b] === 'drop') {
      const d0 = Math.max(...dropStarts.filter((d) => d <= b));
      perBar.push(charts.chorus[(b - d0) % charts.chorus.length]);
      continue;
    }
    const ahead = placements.find((x) => x.bar > b);
    const anchor = ahead ? ahead.bar : 0;
    const n = charts.verse.length;
    perBar.push(charts.verse[(((b - anchor) % n) + n) % n]);
  }
  const chords: ResolvedChord[] = [];
  for (let b = 0; b < perBar.length; b += bpc) chords.push(perBar[b]);
  const show = (sec: 'verse' | 'chorus' | 'bridge') => bars(song.charts[sec]).filter((x, i, a) => i === 0 || x !== a[i - 1]).join(' – ');
  return {
    progression: { ...opts.home, id: `${opts.home.id}+sung`, romanDisplay: `Verse: ${show('verse')} · Chorus: ${show('chorus')} · Bridge: ${show('bridge')}`, chords },
    placements,
    summary: `Built the track around the song: ${placements.map((p) => p.section).join(' → ')} over the song's own chords`,
  };
}
