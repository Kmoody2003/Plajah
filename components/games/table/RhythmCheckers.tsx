// Rhythm Checkers: a backing groove plays, glowing notes stream down the dark squares one row per beat, and a
// move that lands on a note's square as the note arrives, on the beat, scores a hit (PERFECT / GOOD), builds a
// combo and a multiplier, and fires a chord stab. The rules of checkers are untouched — rhythm only scores
// how you play, so it works vs the CPU and in online matches alike.
import React, { useEffect, useRef, useState } from 'react';
import { Music2 } from 'lucide-react';
import {
  GROOVE_TEMPOS, blankScore, judgeLanding, multiplier, notePos, noteCellAt, planNote, randomNote, scoreMove,
  type Cell, type GrooveNote, type GrooveQuality, type GrooveScore, type GrooveTempo,
} from '../../../services/gamerNet/rhythm/checkersGroove';
import { GrooveEngine } from '../../../services/gamerNet/rhythm/grooveEngine';
import { grooveBest, recordGroove, useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import { startParlorSync } from '../../../services/gamerNet/cosmetics/cloud';

export interface RhythmSettings { tempo: GrooveTempo; onTempo(t: GrooveTempo): void; ended: boolean }

// Best scores live in the Parlor style, so signed-in players keep them on every device (cosmetics/cloud.ts).
// Builds before that kept them in their own key on the device: fold those in once.
const LEGACY_KEY = 'plajah.parlor.groove.v1';
function foldLegacyBests() {
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
    if (old && typeof old === 'object') for (const [t, n] of Object.entries(old)) recordGroove(t, Number(n));
    localStorage.removeItem(LEGACY_KEY);
  } catch { /* private mode */ }
}
const saveBest = (tempo: string, score: number) => { recordGroove(tempo, score); };

interface Pop { id: number; cell: Cell; q: GrooveQuality; gained: number; at: number }

export class GrooveSession {
  engine: GrooveEngine;
  notes: GrooveNote[] = [];
  score: GrooveScore = blankScore();
  pops: Pop[] = [];
  targets: Cell[] = [];
  best: number;
  private nextId = 1;
  private lastBeat = -1;
  constructor(public tempo: GrooveTempo) {
    const t = GROOVE_TEMPOS.find(x => x.id === tempo) ?? GROOVE_TEMPOS[1];
    this.engine = new GrooveEngine(t.id, t.bpm);
    this.best = grooveBest(tempo);
  }
  start() { return this.engine.start(); }
  stop() { this.engine.stop(); saveBest(this.tempo, this.score.score); }

  /** Advance to the beat being heard; spawn and retire notes. Returns that beat. */
  tick(): number {
    const beat = this.engine.beatNow();
    const whole = Math.floor(beat);
    for (let b = this.lastBeat + 1; b <= whole; b++) {
      if (b >= 0 && b % 2 === 0) this.spawn(b);
    }
    if (whole > this.lastBeat) this.lastBeat = whole;
    this.notes = this.notes.filter(n => beat - n.entry < 8.6);
    this.pops = this.pops.filter(p => performance.now() - p.at < 900);
    return beat;
  }

  private spawn(b: number) {
    if (!this.engine.running) return;
    // Most notes are aimed at a square you can actually land on, arriving 4–6 beats from now (after the count-in).
    const lead = 4 + Math.floor(Math.random() * 3);
    if (this.targets.length && Math.random() < 0.75) {
      const tgt = this.targets[Math.floor(Math.random() * this.targets.length)];
      const n = planNote(this.nextId, tgt, b, lead);
      if (n && n.entry + tgt.row >= 4 && !this.notes.some(x => noteCellAt(x, n.entry + tgt.row)?.row === tgt.row && noteCellAt(x, n.entry + tgt.row)?.col === tgt.col)) {
        this.nextId++; this.notes.push(n); return;
      }
    }
    if (b + 1 >= 4) this.notes.push(randomNote(this.nextId++, b + 1));
  }

  judge(cell: Cell, jumps: number) {
    const beat = this.engine.beatNow();
    const j = judgeLanding(this.notes, cell, beat, this.engine.beatSec);
    if (j.note) j.note.hit = j.quality;
    const { next, gained } = scoreMove(this.score, j.quality, jumps);
    this.score = next;
    this.pops.push({ id: this.nextId++, cell, q: j.quality, gained, at: performance.now() });
    this.engine.stab(j.quality);
    return j;
  }
}

/** One groove session per board while rhythm is on; restarts when the tempo changes; stops at game end. */
export function useGrooveSession(rhythm: RhythmSettings | null | undefined, targets: Cell[]) {
  const [session, setSession] = useState<GrooveSession | null>(null);
  const on = !!rhythm && !rhythm.ended;
  useEffect(() => { if (rhythm) { foldLegacyBests(); startParlorSync(); } }, [!!rhythm]); // eslint-disable-line react-hooks/exhaustive-deps
  const tempo = rhythm?.tempo ?? 'groove';
  useEffect(() => {
    if (!on) return;
    const s = new GrooveSession(tempo);
    if (!s.start()) return;
    setSession(s);
    return () => { s.stop(); };
  }, [on, tempo]);
  useEffect(() => { if (rhythm?.ended && session) saveBest(session.tempo, session.score.score); }, [rhythm?.ended, session]);
  if (session) session.targets = targets;
  return rhythm ? session : null;
}

const Q_STYLE: Record<GrooveQuality, string> = {
  PERFECT: 'text-fuchsia-200 drop-shadow-[0_0_10px_rgba(232,121,249,0.95)]',
  GOOD: 'text-cyan-200 drop-shadow-[0_0_8px_rgba(103,232,249,0.9)]',
  BEAT: 'text-amber-200',
  MISS: 'text-white/50',
};

/** The note highway drawn over the 8×8 grid. Re-renders itself every frame; the board does not. */
export function GrooveLayer({ session, myTurn }: { session: GrooveSession; myTurn: boolean }) {
  const [, setFrame] = useState(0);
  const beatRef = useRef(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => { beatRef.current = session.tick(); setFrame(f => (f + 1) & 0xffff); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [session]);
  const beat = beatRef.current;
  const phase = beat - Math.floor(beat);
  const pulse = beat >= 0 ? Math.exp(-phase * 5) : 0;
  const pct = (v: number) => `${v * 12.5}%`;
  // Approach rings: a note will sit on one of your landing squares on the coming beat.
  const coming = Math.ceil(beat);
  const rings = myTurn ? session.notes.filter(n => !n.hit).map(n => noteCellAt(n, coming)).filter((c): c is Cell => !!c && session.targets.some(t => t.row === c.row && t.col === c.col)) : [];
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg" data-testid="groove-layer" aria-hidden>
      <div className="absolute inset-0 rounded-lg ring-2 ring-inset ring-fuchsia-400/70" style={{ opacity: 0.15 + pulse * 0.6 }} />
      {beat >= 0 && beat < 4 && <div className="absolute inset-0 flex items-center justify-center text-4xl font-black uppercase tracking-widest text-fuchsia-100/80 drop-shadow-[0_0_14px_rgba(232,121,249,0.9)]">{4 - Math.floor(beat)}</div>}
      {rings.map((c, i) => (
        <span key={`r${i}`} className="absolute flex items-center justify-center" style={{ left: pct(c.col), top: pct(c.row), width: '12.5%', height: '12.5%' }}>
          <span className="block h-[86%] w-[86%] rounded-full border-[3px] border-cyan-300" style={{ transform: `scale(${1 + (1 - phase) * 0.9})`, opacity: 0.35 + phase * 0.65, boxShadow: '0 0 14px rgba(103,232,249,0.85)' }} />
        </span>
      ))}
      {session.notes.map(n => {
        const p = notePos(n, beat);
        if (p.row < -1 || p.row > 7.9) return null;
        const fade = p.row < 0 ? 1 + p.row : p.row > 7 ? 7.9 - p.row : 1;
        const hit = n.hit === 'PERFECT' || n.hit === 'GOOD';
        return (
          <span key={n.id} data-note="" className="absolute flex items-center justify-center" style={{ left: pct(p.col), top: pct(Math.max(0, p.row)), width: '12.5%', height: '12.5%', opacity: Math.max(0, fade) * (hit ? 0.25 : 1) }}>
            <span className="absolute h-[150%] w-[38%] -translate-y-[38%] rounded-full bg-gradient-to-t from-fuchsia-400/45 to-transparent blur-[2px]" />
            <span className="relative block h-[46%] w-[46%] rotate-45 rounded-[22%] border-2 border-white/90 bg-gradient-to-br from-fuchsia-300 via-violet-500 to-cyan-400" style={{ boxShadow: `0 0 ${10 + pulse * 14}px rgba(232,121,249,0.95)` }} />
          </span>
        );
      })}
      {session.pops.map(pp => {
        const age = (performance.now() - pp.at) / 900;
        return (
          <span key={pp.id} className={`absolute flex flex-col items-center justify-center text-center font-black leading-none ${Q_STYLE[pp.q]}`} style={{ left: pct(pp.cell.col - 0.75), top: pct(pp.cell.row - 0.2 - age * 0.8), width: '31%', height: '12.5%', opacity: 1 - age }}>
            <span className="text-[clamp(11px,2.6vw,17px)] tracking-wider">{pp.q === 'BEAT' ? 'ON BEAT' : pp.q}</span>
            {pp.gained > 0 && <span className="text-[clamp(9px,2vw,13px)]">+{pp.gained}</span>}
          </span>
        );
      })}
    </div>
  );
}

/** Score, combo and tempo above the board. */
export function GrooveHud({ session, rhythm }: { session: GrooveSession | null; rhythm: RhythmSettings }) {
  const [, setTick] = useState(0);
  useEffect(() => { const h = setInterval(() => setTick(t => t + 1), 150); return () => clearInterval(h); }, []);
  const s = session?.score ?? blankScore();
  const look = useParlorLook();
  const best = grooveBest(rhythm.tempo, look.state); // synced: updates when another device sets a higher one
  const newBest = !!rhythm.ended && s.score > 0 && s.score > (session?.best ?? 0);
  const accuracy = s.moves ? Math.round((s.hits / s.moves) * 100) : 0;
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fuchsia-400/40 bg-gradient-to-r from-fuchsia-950/70 via-violet-950/60 to-cyan-950/60 px-3 py-2 text-xs text-white shadow-lg shadow-fuchsia-500/10 backdrop-blur-md" data-testid="groove-hud">
      <span className="flex items-center gap-2">
        <Music2 size={15} className="text-fuchsia-300" />
        <span className="text-lg font-black tabular-nums text-fuchsia-100" data-testid="groove-score">{s.score.toLocaleString()}</span>
        <span className={`rounded-full px-2 py-0.5 font-bold tabular-nums ${s.combo >= 3 ? 'bg-cyan-400/25 text-cyan-100' : 'bg-white/10 text-white/70'}`}>
          {s.combo} combo · ×{multiplier(s.combo)}
        </span>
      </span>
      <span className="flex items-center gap-1">
        {GROOVE_TEMPOS.map(t => (
          <button key={t.id} type="button" onClick={() => rhythm.onTempo(t.id)} aria-pressed={rhythm.tempo === t.id}
            className={`pointer-events-auto rounded-full px-2.5 py-0.5 font-bold transition ${rhythm.tempo === t.id ? 'bg-fuchsia-400 text-slate-950' : 'bg-white/10 text-white/75 hover:bg-white/20'}`}>
            {t.name} <span className="opacity-70">{t.bpm}</span>
          </button>
        ))}
      </span>
      {rhythm.ended ? (
        <span className="w-full text-center font-semibold text-fuchsia-100" data-testid="groove-final">
          Groove {s.score.toLocaleString()} · {accuracy}% notes hit · best combo {s.best}{newBest ? ' · new best!' : ` · best ${best.toLocaleString()}`}
        </span>
      ) : (
        <span className="w-full text-center text-[11px] text-white/65">
          Land a move on a glowing note as it reaches the square, on the beat · best {best.toLocaleString()} · {session?.engine.recorded ? 'MEKA Swirly drums' : 'Parlor synth drums'}
        </span>
      )}
    </div>
  );
}
