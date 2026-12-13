// Moves that carry MEKA work into the song: a variation of a pattern (A1 → A1 var), and drum
// fills placed on the last bar before every section change. Both edit the doc in place — call
// them inside the doc's mutate() — and both keep the Timeline in step via syncSongFromSections.

import type { GrooveDoc, Pattern, Scene } from './grooveDoc';
import { grooveUid } from './grooveDoc';
import { autoFill } from './grooveTools';
import { patternGroup, SCENE_COLORS, syncSongFromSections } from './songSections';

const FILL_MARK = ' · fill';

/** A small deterministic PRNG so a variation is the same every time it's made from the same pattern. */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const copySteps = (p: Pattern): Pattern['steps'] =>
  Object.fromEntries(Object.entries(p.steps).map(([pad, row]) => [pad, Object.fromEntries(Object.entries(row).map(([s, st]) => [s, { ...st }]))]));
const copyMelo = (p: Pattern): Pattern['melo'] =>
  p.melo ? Object.fromEntries(Object.entries(p.melo).map(([pad, lane]) => [pad, Object.fromEntries(Object.entries(lane).map(([s, ch]) => [s, ch.map((n) => ({ ...n }))]))])) : undefined;

function insertAfter(doc: GrooveDoc, srcId: string, p: Pattern): void {
  const i = doc.patterns.findIndex((x) => x.id === srcId);
  doc.patterns.splice(i < 0 ? doc.patterns.length : i + 1, 0, p);
}

/**
 * A variation of a pattern, inserted right after it in the same Group. 'copy' is an exact
 * duplicate to edit by hand; 'vary' keeps the groove's backbone (downbeat kicks, backbeat snares)
 * and changes the detail: hats thin out and gain a ghost or an open hat, a kick moves a 16th,
 * and a ghost snare appears.
 */
export function makeVariation(doc: GrooveDoc, patternId: string, kind: 'copy' | 'vary' = 'vary'): Pattern | null {
  const src = doc.patterns.find((p) => p.id === patternId);
  if (!src) return null;
  const base = src.name.replace(/ · var( \d+)?$/, '');
  const taken = doc.patterns.filter((p) => p.name === `${base} · var` || p.name.startsWith(`${base} · var `)).length;
  const p: Pattern = { id: grooveUid(), name: taken ? `${base} · var ${taken + 1}` : `${base} · var`, groupIdx: src.groupIdx, length: src.length, steps: copySteps(src), melo: copyMelo(src) };
  if (!p.melo) delete p.melo;
  if (kind === 'vary') {
    const r = rng(`${src.id}:${taken}`);
    const kindOf = (pad: number) => {
      const k = doc.kit[pad];
      const n = (k?.name ?? '').toLowerCase();
      const v = k?.synthVoice ?? k?.drumSynth?.engine ?? '';
      if (/open/.test(n)) return 'open';
      if (/hat|hh|shaker|ride/.test(n) || v === 'hat') return 'hat';
      if (/kick|bd|808/.test(n) || v === 'kick') return 'kick';
      if (/snare|sd|clap|rim/.test(n) || v === 'snare' || v === 'clap') return 'snare';
      return 'other';
    };
    for (const [padKey, row] of Object.entries(p.steps)) {
      const pad = Number(padKey);
      const k = kindOf(pad);
      const hits = Object.keys(row).map(Number).sort((a, b) => a - b);
      if (k === 'hat') {
        for (const s of hits) if (s % 4 !== 0 && r() < 0.2) delete row[s];
        for (let s = 1; s < p.length; s += 2) if (!row[s] && r() < 0.12) row[s] = { v: 38 + Math.floor(r() * 18) };
      } else if (k === 'kick') {
        const movable = hits.filter((s) => s % 8 !== 0);
        if (movable.length) {
          const s = movable[Math.floor(r() * movable.length)];
          const to = s + (r() < 0.5 ? -1 : 1);
          if (to > 0 && to < p.length && !row[to]) { row[to] = row[s]; delete row[s]; }
        } else {
          const to = 8 + 2 + (r() < 0.5 ? 0 : 1);
          if (to < p.length && !row[to]) row[to] = { v: 92 };
        }
      } else if (k === 'snare') {
        const free = Array.from({ length: p.length }, (_, s) => s).filter((s) => s % 2 === 1 && !row[s]);
        if (free.length) row[free[Math.floor(r() * free.length)]] = { v: 34 + Math.floor(r() * 14) };
      } else if (k === 'open') {
        const last = p.length - 2;
        if (!row[last]) row[last] = { v: 96 };
      }
    }
  }
  insertAfter(doc, src.id, p);
  return p;
}

const isFillScene = (sc: Scene | undefined) => !!sc && sc.name.endsWith(FILL_MARK);

/**
 * Put a drum fill on the last bar(s) before every change of scene in the song. For each section
 * that is followed by a different scene, the Group's pattern is copied, a fill is written into the
 * copy, and the section's last pattern-length is split off into a fill section playing it. Run it
 * again and it skips changes that already have a fill. Returns how many fills it placed.
 */
export function fillsBeforeChanges(doc: GrooveDoc, group = 0): number {
  const sections = doc.sections ?? [];
  const scenes = doc.scenes ?? [];
  const sceneOf = (id: string) => scenes.find((s) => s.id === id);
  const fillFor = new Map<string, string>(); // source pattern id → fill pattern id (one fill per pattern)
  let placed = 0;
  for (let i = 0; i < sections.length - 1; i++) {
    const sec = sections[i];
    const next = sections[i + 1];
    if (next.sceneId === sec.sceneId) continue;
    const sc = sceneOf(sec.sceneId);
    if (!sc || isFillScene(sc) || isFillScene(sceneOf(next.sceneId))) continue;
    const pid = sc.slots[group];
    const src = pid ? doc.patterns.find((p) => p.id === pid) : undefined;
    if (!src || patternGroup(src) !== group) continue;
    const fillBars = Math.max(1, src.length / 16);
    if (sec.bars <= fillBars) continue;

    let fillId = fillFor.get(src.id);
    if (!fillId) {
      const fill: Pattern = { id: grooveUid(), name: `${src.name} fill`, groupIdx: src.groupIdx, length: src.length, steps: copySteps(src), melo: copyMelo(src) };
      if (!fill.melo) delete fill.melo;
      autoFill(doc, fill, src.length >= 32 ? 8 : 4);
      insertAfter(doc, src.id, fill);
      fillId = fill.id;
      fillFor.set(src.id, fillId);
    }
    const fillScene: Scene = { id: grooveUid(), name: `${sc.name}${FILL_MARK}`, color: sc.color, slots: { ...sc.slots, [group]: fillId } };
    (doc.scenes ??= []).push(fillScene);
    sec.bars -= fillBars;
    sections.splice(i + 1, 0, { id: grooveUid(), sceneId: fillScene.id, bars: fillBars, name: 'Fill' });
    i++; // skip the fill section just inserted
    placed++;
  }
  if (placed) syncSongFromSections(doc);
  return placed;
}

// ── pattern → scene, in one move (MEKA's pad view) ───────────────────────────

/** Put a pattern in a scene's slot for its Group (null = that Group is silent in the scene). */
export function assignToScene(doc: GrooveDoc, sceneId: string, group: number, patternId: string | null): void {
  const sc = doc.scenes?.find((s) => s.id === sceneId);
  if (!sc) return;
  if (patternId) {
    const p = doc.patterns.find((x) => x.id === patternId);
    if (!p || patternGroup(p) !== group) return;
  }
  sc.slots = { ...sc.slots, [group]: patternId };
  syncSongFromSections(doc);
}

/** An exact copy of a pattern, right after it in its Group, named "<name> copy". */
export function duplicatePattern(doc: GrooveDoc, patternId: string): Pattern | null {
  const p = makeVariation(doc, patternId, 'copy');
  const src = doc.patterns.find((x) => x.id === patternId);
  if (p && src) {
    const taken = new Set(doc.patterns.map((x) => x.name));
    let name = `${src.name} copy`;
    for (let i = 2; taken.has(name); i++) name = `${src.name} copy ${i}`;
    p.name = name;
  }
  return p;
}

/** A new empty scene, named "Scene N", that plays `slots` (default: nothing yet). */
export function newEmptyScene(doc: GrooveDoc, slots: Record<number, string | null> = {}): Scene {
  const scenes = (doc.scenes ??= []);
  const taken = new Set(scenes.map((s) => s.name));
  let n = scenes.length + 1;
  while (taken.has(`Scene ${n}`)) n++;
  const sc: Scene = { id: grooveUid() + grooveUid(), name: `Scene ${n}`, color: SCENE_COLORS[scenes.length % SCENE_COLORS.length], slots: { ...slots } };
  scenes.push(sc);
  return sc;
}

/** Scenes that play a pattern (for the little scene dots on a pattern chip). */
export function scenesUsing(doc: GrooveDoc, patternId: string): Scene[] {
  return (doc.scenes ?? []).filter((s) => Object.values(s.slots).includes(patternId));
}
