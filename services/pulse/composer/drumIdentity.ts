// Pulse 8.3 — The song's own drums (songIdentity.ts → the composed hits).
//
// Every genre wrote its drums from 2–3 loops, so two deep-house songs had the same hats, the same
// clap and the same percussion. This pass keeps the genre's kick and backbeat (that IS the genre) and
// rewrites the rest per song:
//   • hats: one of ten families (offbeat, 16ths, gallop, skip, shuffle, 8ths, triplets, trap rolls…),
//     with a second family for the B half of long sections and drop 2 — the 16/32-bar arc
//   • snare: ghost notes, a pickup into 3 or the & of 4, a layered or flammed backbeat
//   • kick: a ghost 16th, a push into the next bar, a skipped 4 on phrase lines (four-floor only)
//   • a percussion lane (congas, bongos, tambourine, clave, cowbell, 3-3-2 woodblock, tribal toms…)
//     that enters across the arc: late in drop 1, from the top of drop 2
// Breakdowns and the listener's section are left to breakdownBeds.ts.

import { mulberry32, swungStepBeat, type PulseDrumHit, type PulseSectionKind } from '../algorithms';
import { bandStepBeat } from './bandGroove';
import type { PulseDrumVoice } from '../pulseKit';
import type { HatFamily, PercLaneId, SongIdentity } from './songIdentity';

export interface DrumSection {
  section: PulseSectionKind;
  startBar: number;
  bars: number;
  isUnique: boolean;
}

interface Step { s: number; v: number; voice?: PulseDrumVoice; semis?: number }

const lane = (str: string, voice?: PulseDrumVoice, semis?: number): Step[] => {
  const out: Step[] = [];
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '.') continue;
    out.push({ s: i, v: c === 'x' ? 1 : Number(c) / 10, voice, semis });
  }
  return out;
};

/** Closed-hat lanes per family (16 or 32 steps), velocity digits 1–9, x = full. */
const HAT_LANES: Record<Exclude<HatFamily, 'ride-swing' | 'trap-roll' | 'drill-332' | 'disco-bark'>, string> = {
  offbeat8: '..8...8...8...8.',
  straight16: '7363736373637363',
  gallop: '7.56..567.56..56',
  skip16: '6.4.6.36.4..6.36',
  shuffle16: '7.3.7.437.3.7.43',
  eighths: '7.5.7.5.7.5.7.5.',
  triplet: '', // written in code (triplet grid)
  'sparse-tick': '..7.......6.....',
};

/** Percussion lanes: [lane, voice, semis]. 32 steps = a 2-bar pattern. */
const PERC_LANES: Record<Exclude<PercLaneId, 'none'>, Array<[string, PulseDrumVoice, number]>> = {
  // Tumbao: slaps on 2 and 4's &, open tones on the & of 4 (low conga a fourth down).
  conga: [['...6..5....7.5..', 'perc', 0], ['......6.......7.', 'perc', -5]],
  bongo: [['5.36.3.45.36.3.4', 'perc', 7], ['....6.......6...', 'perc', 12]],
  tamb16: [['2526252625262526', 'shaker', 0]],
  // Son clave 3-2 over two bars.
  'rim-clave': [['7.....7.....7.......7...7.......', 'rim', 0]],
  'cowbell-off': [['..6...5...6...5.', 'cowbell', 0]],
  'woodblock-332': [['6..5..5.6..5..5.', 'rim', 7]],
  'tom-tribal': [['....6..5......5.....6..5...6.5..', 'tom', 0]],
  'shaker-push': [['3.25.33.3.25.335', 'shaker', 0]],
  // Dembow: 3+3+2 on the rim.
  'rim-dembow': [['...7..6....7..6.', 'rim', 0]],
};

const GHOST_SETS = [[7, 9], [3, 11, 14], [6, 10, 15], [9, 13], [2, 7, 11]];

const isHat = (h: PulseDrumHit) => h.drum === 'hatC';
const near = (a: number, b: number, tol = 0.07) => Math.abs(a - b) < tol;

export interface DrumIdentityInput {
  identity: SongIdentity;
  sections: DrumSection[];
  hits: PulseDrumHit[];
  kicks: number[];
  swing: number;
  /** Unified band 8th-note groove bounce / triplet swing (0..1). */
  swing8?: number;
  seed: number;
  fourFloor: boolean;
  /** The song already carries an influence's percussion: no second lane. */
  skipPerc?: boolean;
}

export function applyDrumIdentity(inp: DrumIdentityInput): void {
  const { identity: id, sections, swing } = inp;
  const swing8 = inp.swing8 ?? 0;
  const r = mulberry32((inp.seed ^ 0x5eed_d7a1) >>> 0);
  let hits = inp.hits;
  const add: PulseDrumHit[] = [];
  const addedKickBeats: number[] = [];
  const removeKickBeats = new Set<number>();
  const ghostSet = GHOST_SETS[Math.floor(r() * GHOST_SETS.length)];
  const nGhost = Math.max(1, Math.round(ghostSet.length * Math.min(1, id.ghosts * 1.6)));
  const ghostPattern = [ghostSet.slice(0, nGhost), ghostSet.filter((_, i) => i < nGhost && (i % 2 === 0 || r() < 0.6))];
  const percLane = inp.skipPerc || id.perc === 'none' ? null : PERC_LANES[id.perc];
  let dropNo = 0;

  // Index hits by bar once.
  const byBar = new Map<number, PulseDrumHit[]>();
  for (const h of hits) {
    const b = Math.floor(h.beat / 4 + 1e-6);
    let a = byBar.get(b);
    if (!a) byBar.set(b, (a = []));
    a.push(h);
  }
  const drop = new Set<PulseDrumHit>();

  for (const sec of sections) {
    if (sec.isUnique || sec.section === 'breakdown' || sec.section === 'unique') continue;
    if (sec.section === 'drop') dropNo++;
    const long = sec.bars >= 16;
    for (let k = 0; k < sec.bars; k++) {
      const bar = sec.startBar + k;
      const t0 = bar * 4;
      const inBar = byBar.get(bar) ?? [];
      const lastOfPhrase = (k + 1) % 8 === 0 || k === sec.bars - 1;

      // ── Hats ──
      // Pitched rolls (booty-bass ratchets, build rolls) are the genre's signature: they stay on top.
      const hats = inBar.filter((h) => isHat(h) && !h.semis);
      const thin = hats.length <= 4;
      const fam: HatFamily = sec.section === 'drop'
        ? (dropNo >= 2 ? (k < 8 ? id.hatB : id.hat) : long && k >= 8 ? id.hatB : id.hat)
        : sec.section === 'groove' && long && k >= 8 ? id.hatB : id.hat;
      if (hats.length && !thin && fam !== 'ride-swing' && !(lastOfPhrase && sec.section === 'build')) {
        // The pocket the composer gave the hats (swing + per-voice lean), kept on the new pattern.
        const offs = hats.map((h) => h.beat - (t0 + swungStepBeat(Math.round((h.beat - t0) * 4), swing))).sort((a, b) => a - b);
        const pocket = offs[Math.floor(offs.length / 2)] ?? 0;
        const level = hats.reduce((a, h) => a + h.vel, 0) / hats.length / 0.55;
        for (const h of hats) drop.add(h);
        for (const st of hatSteps(fam, k, lastOfPhrase)) {
          const beat = st.exact !== undefined ? t0 + st.exact : t0 + bandStepBeat(st.s, swing, swing8) + pocket;
          add.push({ beat: Math.max(t0, beat + (r() - 0.5) * 0.008), drum: st.voice ?? 'hatC', vel: clamp(st.v * 0.62 * level * (0.94 + r() * 0.12)), ...(st.semis ? { semis: st.semis } : {}) });
        }
      }

      // ── Backbeat: ghosts, pickups, layering ──
      const groovy = sec.section === 'drop' || sec.section === 'groove';
      const bb = inBar.filter((h) => (h.drum === 'snare' || h.drum === 'clap') && (near(h.beat - t0, 1, 0.12) || near(h.beat - t0, 3, 0.12)));
      if (bb.length && groovy) {
        const bv = bb[0].drum;
        const bbVel = bb[0].vel;
        if (id.ghosts > 0) {
          // The ghosts are part of the loop: one fixed 2-bar pattern for the song, only the touch varies.
          const ghosts = ghostPattern[k % 2];
          for (const s of ghosts) add.push({ beat: Math.max(t0, t0 + bandStepBeat(s, swing, swing8) + (r() - 0.5) * 0.01), drum: 'ghostSnare', vel: clamp(0.14 + r() * 0.16) });
        }
        if (id.pickup !== 'none' && k % 2 === 1 && !lastOfPhrase) {
          const s = id.pickup === 'into3' ? 7 : 15;
          add.push({ beat: t0 + bandStepBeat(s, swing, swing8), drum: bv, vel: clamp(bbVel * 0.42) });
        }
        for (const h of bb) {
          if (id.backbeat === 'layer-snare') add.push({ beat: h.beat + 0.004, drum: bv === 'clap' ? 'snare' : 'clap', vel: clamp(h.vel * 0.5) });
          else if (id.backbeat === 'flam') add.push({ beat: h.beat - 0.022, drum: bv, vel: clamp(h.vel * 0.5) });
        }
      }

      // ── Kick variants: a ghost inside the loop, the push and the skip on the phrase line ──
      const nextIsBreath = k === sec.bars - 1; // the gap before a drop / section change stays clean
      if (groovy && !nextIsBreath) {
        const kicksInBar = inBar.filter((h) => h.drum === 'kick');
        const four = inp.fourFloor && kicksInBar.length >= 4;
        const semis = kicksInBar[0]?.semis;
        const withSemis = semis ? { semis } : {};
        if (four && id.kick === 'ghost16' && k % 2 === 1 && !lastOfPhrase) {
          const kb = t0 + bandStepBeat(15, swing * 0.72, swing8);
          add.push({ beat: kb, drum: 'kick', vel: 0.42, ...withSemis });
          addedKickBeats.push(kb);
        }
        if (id.kick === 'push' && lastOfPhrase) {
          const kb = t0 + bandStepBeat(14, swing * 0.72, swing8);
          add.push({ beat: kb, drum: 'kick', vel: 0.72, ...withSemis });
          addedKickBeats.push(kb);
        }
        if (four && id.kick === 'skip-4' && lastOfPhrase) {
          const k4 = kicksInBar.find((h) => near(h.beat - t0, 3, 0.06));
          if (k4) {
            drop.add(k4);
            removeKickBeats.add(k4.beat);
            const kb = t0 + bandStepBeat(14, swing * 0.72, swing8);
            add.push({ beat: kb, drum: 'kick', vel: k4.vel * 0.9, ...withSemis });
            addedKickBeats.push(kb);
          }
        }
      }

      // ── Percussion lane, entering across the arc ──
      if (percLane && percIn(sec.section, k, sec.bars, dropNo)) {
        for (const [str, voice, semis] of percLane) {
          const steps = lane(str);
          const half = str.length > 16 ? (k % 2) * 16 : 0;
          for (const st of steps) {
            if (st.s < half || st.s >= half + 16) continue;
            const s = st.s - half;
            add.push({ beat: Math.max(t0, t0 + bandStepBeat(s, swing, swing8) + (r() - 0.5) * 0.012), drum: voice, vel: clamp(st.v * (0.62 + r() * 0.12)), ...(semis ? { semis } : {}) });
          }
        }
      }
    }
  }

  const next = (drop.size ? hits.filter((h) => !drop.has(h)) : hits.slice()).concat(add);
  next.sort((a, b) => a.beat - b.beat);
  inp.hits.length = 0;
  inp.hits.push(...next);
  if (removeKickBeats.size || addedKickBeats.length) {
    const keep = inp.kicks.filter((b) => ![...removeKickBeats].some((x) => near(x, b, 0.03)));
    inp.kicks.length = 0;
    inp.kicks.push(...keep, ...addedKickBeats);
    inp.kicks.sort((a, b) => a - b);
  }
}

/** Where the percussion plays: the arc brings it in, it never starts on bar 1 of the song. */
function percIn(section: PulseSectionKind, k: number, bars: number, dropNo: number): boolean {
  switch (section) {
    case 'intro': return k >= bars / 2;
    case 'groove': return k >= 8;
    case 'build': return k < bars / 2;
    // The arc: drop 1 adds it on its second 8-bar line, drop 2 has it from the top.
    case 'drop': return dropNo >= 2 ? true : k >= 8;
    case 'outro': return k < bars / 2;
    default: return false;
  }
}

interface HatStep { s: number; v: number; exact?: number; semis?: number; voice?: PulseDrumVoice }

function hatSteps(fam: HatFamily, k: number, lastOfPhrase: boolean): HatStep[] {
  if (fam === 'triplet') {
    // 8th-note triplets, the first of each beat accented.
    const out: HatStep[] = [];
    for (let i = 0; i < 12; i++) out.push({ s: 0, v: i % 3 === 0 ? 0.8 : 0.48, exact: i / 3 });
    return out;
  }
  if (fam === 'drill-332') {
    // Authentic UK / NY Drill 3-3-2 syncopated gallop with descending-pitch triplet rolls into Beat 3 & 4!
    const out: HatStep[] = lane('8..6..7.8..6..7.').map((s) => ({ s: s.s, v: s.v }));
    if (k % 2 === 1 || lastOfPhrase) {
      const kept = out.filter((s) => s.s < 12);
      const per = lastOfPhrase ? 6 : 4;
      for (let i = 0; i < per; i++) {
        kept.push({ s: 12, exact: 3 + i / per, v: 0.78 - i * 0.06, semis: -i * 1.2 });
      }
      return kept;
    }
    return out;
  }
  if (fam === 'disco-bark') {
    // Earl Young Philly Disco hi-hat bark: tight 16th closed strokes with crisp open-hat lifts on every &!
    const out: HatStep[] = [];
    for (let s = 0; s < 16; s++) {
      if (s % 4 === 2) out.push({ s, v: 0.82, voice: 'hatO' });
      else out.push({ s, v: s % 4 === 0 ? 0.68 : 0.36, voice: 'hatC' });
    }
    if (lastOfPhrase) out.push({ s: 14, v: 0.94, voice: 'hatO' });
    return out;
  }
  if (fam === 'trap-roll') {
    const out: HatStep[] = lane('7.5.7.5.7.5.7.5.').map((s) => ({ s: s.s, v: s.v }));
    // Every other bar a roll on the last beat; on phrase lines a triplet / 32nd roll that climbs.
    if (k % 2 === 1 || lastOfPhrase) {
      const kept = out.filter((s) => s.s < 12);
      const per = lastOfPhrase ? 8 : k % 4 === 3 ? 6 : 4;
      for (let i = 0; i < per; i++) kept.push({ s: 12, exact: 3 + i / per, v: 0.42 + 0.4 * (i / per), semis: lastOfPhrase ? i * 0.5 : 0 });
      return kept;
    }
    return out;
  }
  const str = HAT_LANES[fam as keyof typeof HAT_LANES];
  const out = lane(str).map((s) => ({ s: s.s, v: s.v }));
  // Phrase endings open up: the last two 16ths of an 8-bar phrase lift.
  if (lastOfPhrase) for (const s of out) if (s.s >= 12) s.v = Math.min(1, s.v + 0.15);
  return out;
}

const clamp = (v: number) => Math.max(0.06, Math.min(1, v));
