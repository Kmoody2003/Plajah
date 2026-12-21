// Where Lexicon's learning record lives (plan §10): a local cache on the device, and, when the game runs inside Plajah with a
// signed-in player, the first-party cloud game save (services/gameSaves.ts, `plajah.save.*` bridge) under the key `learning`.
// Guests stay on the device. Two devices' copies merge with mergeLearner() (more attempts per skill wins; logs union).
import { emptyLearner, mergeLearner, saneLearner, type LearnerState } from '../../../../playkit/learning/mastery';
import type { LearningStore } from './loop';

const GAME_ID = 'lexicon';
const LOCAL_KEY = 'plajah.lexicon.learning.v1';
const PUSH_DELAY_MS = 4000;

type Result = { type: 'plajah.save.result'; reqId: string; op: 'load' | 'store'; ok: boolean; rev: number; data: string | null; conflict?: boolean; error?: string };

export interface LearningCloud extends LearningStore {
  /** true = synced to the Plajah account; false = this device only (guest or outside Plajah); null = not known yet */
  readonly available: boolean | null;
  /** Pulls the cloud copy, merges, and calls onMerged with the result. */
  sync(onMerged: (s: LearnerState) => void): Promise<void>;
  /** Clears the local cache and the cloud key (parent/teacher delete). */
  erase(): Promise<void>;
}

export function createLearningCloud(): LearningCloud {
  const embedded = () => typeof window !== 'undefined' && window.parent !== window;
  let available: boolean | null = embedded() ? null : false;
  let rev = 0;
  let other: Record<string, unknown> = {};     // the rest of the shared cloud doc, kept as-is
  let current: LearnerState = emptyLearner();
  let seq = 0;
  let timer = 0;
  let pushing: Promise<void> | null = null, again = false;
  let merged: ((s: LearnerState) => void) | null = null;

  const readLocal = (): LearnerState | null => {
    try { const raw = localStorage.getItem(LOCAL_KEY); return raw ? saneLearner(JSON.parse(raw)) : null; } catch { return null; }
  };
  const writeLocal = (s: LearnerState) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(s)); } catch { /* private mode */ } };

  function ask<T>(msg: Record<string, unknown>, match: (d: any) => boolean, ms = 5000): Promise<T | null> {
    return new Promise((resolve) => {
      const on = (e: MessageEvent) => { if (e.source !== window.parent || !match(e.data)) return; window.removeEventListener('message', on); clearTimeout(t); resolve(e.data as T); };
      const t = window.setTimeout(() => { window.removeEventListener('message', on); resolve(null); }, ms);
      window.addEventListener('message', on);
      window.parent.postMessage({ ...msg, gameId: GAME_ID }, '*');
    });
  }
  const request = (type: 'plajah.save.load' | 'plajah.save.store', extra: Record<string, unknown> = {}) => {
    const reqId = `lex-learn-${Date.now()}-${++seq}`;
    return ask<Result>({ type, reqId, ...extra }, (d) => d?.type === 'plajah.save.result' && d.reqId === reqId);
  };
  async function hello(): Promise<boolean> {
    if (!embedded()) available = false;
    if (available === null) {
      const h = await ask<{ available: boolean }>({ type: 'plajah.save.hello' }, (d) => d?.type === 'plajah.save.hello.result', 3000);
      available = !!h?.available;
    }
    return available;
  }
  /** Merge a cloud doc in; returns true when the cloud had a learning record. */
  function absorb(data: string | null): boolean {
    if (!data) return false;
    try {
      const { learning, ...rest } = JSON.parse(data) as Record<string, unknown>;
      other = rest;
      if (!learning) return false;
      const next = mergeLearner(current, saneLearner(learning));
      if (JSON.stringify(next) !== JSON.stringify(current)) { current = next; writeLocal(current); merged?.(current); }
      return true;
    } catch { return false; }
  }
  async function push(): Promise<void> {
    if (!embedded() || available === false) return;
    if (pushing) { again = true; return pushing; }
    pushing = (async () => {
      if (!(await hello())) return;
      for (let tries = 0; tries < 2; tries++) {
        const r = await request('plajah.save.store', { baseRev: rev, data: JSON.stringify({ ...other, learning: current }) });
        if (!r) return;
        if (r.ok) { rev = r.rev; return; }
        if (r.conflict) { rev = r.rev; absorb(r.data); continue; }
        return;                              // too fast / too large: the local copy is safe; the next answer pushes again
      }
    })().finally(() => { pushing = null; if (again) { again = false; schedulePush(); } });
    return pushing;
  }
  function schedulePush() {
    if (!embedded() || available === false) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void push(), PUSH_DELAY_MS);
  }

  return {
    get available() { return available; },
    load() { current = readLocal() ?? emptyLearner(); return current; },
    save(s) { current = s; writeLocal(s); schedulePush(); },
    async sync(onMerged) {
      merged = onMerged;
      if (!(await hello())) return;
      const r = await request('plajah.save.load');
      if (!r?.ok) return;
      rev = r.rev;
      const had = absorb(r.data);
      if (had || current.recent.length) await push();   // the device may have attempts the cloud lacks
    },
    async erase() {
      current = emptyLearner();
      try { localStorage.removeItem(LOCAL_KEY); } catch { /* ignore */ }
      if (await hello()) {
        const r = await request('plajah.save.store', { baseRev: rev, data: JSON.stringify({ ...other }) });
        if (r?.ok) rev = r.rev;
      }
      merged?.(current);
    },
  };
}
