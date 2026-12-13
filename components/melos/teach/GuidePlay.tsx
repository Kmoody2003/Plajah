// Chora Teach Me to Play — Guide Play screen. Notes fall toward a keyboard drawn to match the
// controller; the next note glows in its hand colour, the one after is outlined, and the Session
// Band teacher talks between phrases. Input: any MIDI controller (Web MIDI), the computer keyboard,
// or clicking the keys. Scoring lives in services/melos/teach/guidePlay.ts (pure, tested).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GuideSession, type GuideEvent, type GuideMode, type GuideNote, type GuideStats, type HandsChoice } from '../../../services/melos/teach/guidePlay';
import { EXERCISES, displayRange, exerciseById, type Exercise } from '../../../services/melos/teach/exercises';
import { coachAfter, coachOn, type CoachLine } from '../../../services/melos/teach/coach';
import { playerById } from '../../../services/melos/beats/band/roster';
import { subscribeMidi, midiStatus, refreshMidi } from '../../../services/melos/midiInput';
import { midiToName } from '../../../services/melos/theory';

const HAND_COLOR = { R: '#38bdf8', L: '#f59e0b' } as const;
const HIT = '#4ade80';
const WRONG = '#f43f5e';
const LOOKAHEAD_BEATS = 8;
const isBlack = (k: number) => [1, 3, 6, 8, 10].includes(((k % 12) + 12) % 12);

// ── sound: a small built-in voice so the lab needs nothing loaded ───────────────────────────────
let ctx: AudioContext | null = null;
const ac = () => (ctx ??= new AudioContext());
function voice(key: number, vel: number, dur: number, drum?: string) {
  const a = ac();
  if (a.state === 'suspended') void a.resume();
  const t = a.currentTime;
  const g = a.createGain();
  g.connect(a.destination);
  const peak = 0.05 + (vel / 127) * 0.18;
  if (drum) {
    if (drum === 'Kick') {
      const o = a.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      g.gain.setValueAtTime(peak * 2.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); o.start(t); o.stop(t + 0.32);
    } else {
      const len = drum === 'Snare' ? 0.18 : 0.05;
      const buf = a.createBuffer(1, Math.ceil(a.sampleRate * len), a.sampleRate);
      const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const s = a.createBufferSource(); s.buffer = buf;
      const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = drum === 'Snare' ? 1200 : 7000;
      g.gain.setValueAtTime(peak * (drum === 'Snare' ? 1.6 : 0.8), t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      s.connect(f); f.connect(g); s.start(t);
    }
    return;
  }
  const f = 440 * 2 ** ((key - 69) / 12);
  for (const [type, mult, lvl] of [['triangle', 1, 1], ['sine', 2, 0.35]] as const) {
    const o = a.createOscillator(); o.type = type; o.frequency.value = f * mult;
    const og = a.createGain(); og.gain.value = lvl; o.connect(og); og.connect(g);
    o.start(t); o.stop(t + dur + 0.6);
  }
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.008);
  g.gain.exponentialRampToValueAtTime(peak * 0.4, t + 0.25); g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.5);
}
function click(accent: boolean) {
  const a = ac(); const t = a.currentTime;
  const o = a.createOscillator(); const g = a.createGain();
  o.frequency.value = accent ? 1600 : 1100; g.gain.setValueAtTime(accent ? 0.12 : 0.07, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + 0.06);
}

// ── progress (local for the lab; moves to the synced learner model in step 4) ──────────────────
interface Progress { best: Record<string, { stars: number; xp: number; bpm: number }>; xp: number; days: string[] }
const PKEY = 'chora_teach_progress_v1';
const loadProgress = (): Progress => { try { return { best: {}, xp: 0, days: [], ...JSON.parse(localStorage.getItem(PKEY) || '{}') }; } catch { return { best: {}, xp: 0, days: [] }; } };
const today = () => new Date().toISOString().slice(0, 10);
function dayStreak(days: string[]): number {
  const set = new Set(days); let n = 0; const d = new Date();
  if (!set.has(today())) d.setDate(d.getDate() - 1);
  while (set.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const starsFor = (s: GuideStats) => (s.accuracy >= 0.95 ? 3 : s.accuracy >= 0.85 ? 2 : s.accuracy >= 0.6 ? 1 : 0);

// ── keyboard geometry ─────────────────────────────────────────────────────────────────────────
interface KeyBox { x: number; w: number; black: boolean }
function keyLayout(lo: number, hi: number, width: number): Map<number, KeyBox> {
  let whites = 0; for (let k = lo; k <= hi; k++) if (!isBlack(k)) whites++;
  const ww = width / whites; const m = new Map<number, KeyBox>(); let wi = 0;
  for (let k = lo; k <= hi; k++) {
    if (isBlack(k)) m.set(k, { x: wi * ww - ww * 0.31, w: ww * 0.62, black: true });
    else { m.set(k, { x: wi * ww, w: ww, black: false }); wi++; }
  }
  return m;
}

const COMPUTER_KEYS = 'awsedftgyhujkolp;\'';

interface Props { initialExerciseId?: string }

export default function GuidePlay({ initialExerciseId }: Props) {
  const [exerciseId, setExerciseId] = useState(initialExerciseId ?? EXERCISES[0].id);
  const ex = exerciseById(exerciseId) ?? EXERCISES[0];
  const [mode, setMode] = useState<GuideMode>('wait');
  const [hands, setHands] = useState<HandsChoice>('both');
  const [bpm, setBpm] = useState(ex.bpm);
  const [loop, setLoop] = useState(false);
  const [metronome, setMetronome] = useState(true);
  const [showNames, setShowNames] = useState(true);
  const [running, setRunning] = useState(false);
  const [demo, setDemo] = useState(false);
  const [stats, setStats] = useState<GuideStats | null>(null);
  const [liveBpm, setLiveBpm] = useState(ex.bpm);
  const [coach, setCoach] = useState<CoachLine>({ tone: 'info', text: ex.intro });
  const [done, setDone] = useState<{ stats: GuideStats; stars: number; line: CoachLine } | null>(null);
  const [devices, setDevices] = useState<string[]>([]);
  const [progress, setProgress] = useState<Progress>(loadProgress);
  const [octave, setOctave] = useState(0);

  const teacher = playerById(ex.teacherId);
  const range = useMemo(() => displayRange(ex.notes), [ex]);
  const bars = Math.ceil(Math.max(...ex.notes.map((n) => n.start + n.len)) / ex.beatsPerBar);
  const [loopBars, setLoopBars] = useState<[number, number]>([1, Math.min(2, bars)]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<GuideSession | null>(null);
  const demoBeat = useRef(-4);
  const flashes = useRef(new Map<number, { color: string; until: number }>());
  const held = useRef(new Set<number>());
  const noteFx = useRef(new Map<number, 'hit' | 'miss'>());
  const lastFrame = useRef(performance.now());
  const runningRef = useRef(running); runningRef.current = running;
  const demoRef = useRef(demo); demoRef.current = demo;

  const reset = useCallback(() => {
    const loopRange: [number, number] | undefined = loop ? [(loopBars[0] - 1) * ex.beatsPerBar, loopBars[1] * ex.beatsPerBar] : undefined;
    sessionRef.current = new GuideSession(ex.notes, { mode, bpm, hands, loop: loopRange, ramp: loop ? 0.05 : 0, targetBpm: ex.targetBpm, leadIn: mode === 'wait' ? 1 : ex.beatsPerBar });
    noteFx.current.clear();
    demoBeat.current = -ex.beatsPerBar;
    setStats(sessionRef.current.stats());
    setLiveBpm(bpm);
    setDone(null);
  }, [ex, mode, bpm, hands, loop, loopBars]);

  useEffect(() => { setBpm(ex.bpm); setCoach({ tone: 'info', text: ex.intro }); setRunning(false); setDemo(false); setLoopBars([1, Math.min(2, bars)]); }, [ex, bars]);
  useEffect(() => { reset(); setRunning(false); }, [reset]);

  const handleEvents = useCallback((evs: GuideEvent[]) => {
    const s = sessionRef.current; if (!s || !evs.length) return;
    const now = performance.now();
    for (const e of evs) {
      if (e.kind === 'hit') { noteFx.current.set(e.note.id, 'hit'); flashes.current.set(e.note.key, { color: HIT, until: now + 220 }); }
      if (e.kind === 'miss') { noteFx.current.set(e.note.id, 'miss'); }
      if (e.kind === 'wrong') { flashes.current.set(e.key, { color: WRONG, until: now + 260 }); const l = coachOn(e); if (l) setCoach(l); }
      if (e.kind === 'pass') {
        setLiveBpm(e.bpm);
        if (s.opts.loop) { noteFx.current.clear(); setCoach(coachAfter(s.stats(), ex.teacherId, { clean: e.clean, bpm: e.bpm, targetBpm: ex.targetBpm, loop: true })); }
      }
      if (e.kind === 'done') {
        const st = e.stats; const stars = starsFor(st);
        const line = coachAfter(st, ex.teacherId, { clean: st.accuracy === 1, bpm: s.bpm, targetBpm: ex.targetBpm });
        setDone({ stats: st, stars, line }); setCoach(line); setRunning(false);
        setProgress((p) => {
          const prev = p.best[ex.id];
          const next: Progress = {
            xp: p.xp + st.xp,
            days: p.days.includes(today()) ? p.days : [...p.days, today()].slice(-60),
            best: { ...p.best, [ex.id]: { stars: Math.max(prev?.stars ?? 0, stars), xp: Math.max(prev?.xp ?? 0, st.xp), bpm: Math.max(prev?.bpm ?? 0, stars ? s.bpm : 0) } },
          };
          try { localStorage.setItem(PKEY, JSON.stringify(next)); } catch { /* private mode */ }
          return next;
        });
      }
    }
    setStats(s.stats());
  }, [ex]);

  /** A key went down — from MIDI, the computer keyboard or a click. */
  const press = useCallback((key: number, vel: number, at = performance.now()) => {
    held.current.add(key);
    voice(key, vel, 0.4, ex.drumNames?.[key]);
    const s = sessionRef.current;
    if (!s || demoRef.current) return;
    if (!runningRef.current && !s.finished) setRunning(true); // playing starts the lesson
    const atBeat = s.beat + Math.max(0, at - lastFrame.current) / s.msPerBeat();
    handleEvents(s.noteOn(key, vel, s.opts.mode === 'flow' ? atBeat : s.beat));
  }, [ex, handleEvents]);
  const release = useCallback((key: number) => { held.current.delete(key); }, []);

  // MIDI in
  useEffect(() => {
    const off = subscribeMidi((e) => {
      if (e.kind === 'noteon' && e.note !== undefined) { if ((e.velocity ?? 0) > 0) press(e.note, e.velocity ?? 100); else release(e.note); }
      if (e.kind === 'noteoff' && e.note !== undefined) release(e.note);
    });
    const poll = () => setDevices(midiStatus().connected.map((d) => d.name));
    void refreshMidi().then(poll);
    const t = setInterval(poll, 2000);
    return () => { off(); clearInterval(t); };
  }, [press, release]);

  // Computer keyboard: A row = white keys from C, W row = black keys; Z / X shift octave; space = start/pause
  useEffect(() => {
    const base = () => (range[0] + 12 <= 60 ? 60 : range[0]) + octave * 12;
    const down = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement)?.tagName === 'SELECT' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === ' ') { e.preventDefault(); setRunning((r) => !r); return; }
      if (e.key === 'z') { setOctave((o) => Math.max(-2, o - 1)); return; }
      if (e.key === 'x') { setOctave((o) => Math.min(2, o + 1)); return; }
      const i = COMPUTER_KEYS.indexOf(e.key.toLowerCase()); if (i < 0) return;
      press(base() + i, 96);
    };
    const up = (e: KeyboardEvent) => { const i = COMPUTER_KEYS.indexOf(e.key.toLowerCase()); if (i >= 0) release(base() + i); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [press, release, range, octave]);

  // Frame loop: advance, auto-play the other hand, click, draw.
  useEffect(() => {
    let raf = 0;
    // Leaving the tab pauses the lesson — nobody should come back to a page of misses.
    const onVis = () => { if (document.hidden) setRunning(false); };
    document.addEventListener('visibilitychange', onVis);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Real elapsed time (a slow machine still keeps the tempo); the cap only guards a stall.
      const dt = Math.min(500, now - lastFrame.current); lastFrame.current = now;
      const s = sessionRef.current; const cv = canvasRef.current;
      if (!s || !cv) return;
      let beat = s.beat;
      if (runningRef.current) {
        const prev = demoRef.current ? demoBeat.current : s.beat;
        if (demoRef.current) {
          demoBeat.current += dt / s.msPerBeat(); beat = demoBeat.current;
          if (beat > s.rangeEnd() + 1) { setRunning(false); setDemo(false); demoBeat.current = -ex.beatsPerBar; }
        } else {
          handleEvents(s.advance(dt)); beat = s.beat;
        }
        // other hand (or everything, in a demo) plays itself
        for (const n of s.notes) {
          if ((demoRef.current || !s.isScored(n)) && n.start > prev && n.start <= beat) {
            voice(n.key, n.vel ?? 90, n.len * s.msPerBeat() / 1000, ex.drumNames?.[n.key]);
            flashes.current.set(n.key, { color: HAND_COLOR[n.hand], until: now + Math.min(400, n.len * s.msPerBeat()) });
          }
        }
        if (metronome && Math.floor(beat) !== Math.floor(prev) && beat < s.rangeEnd()) click(((Math.floor(beat) % ex.beatsPerBar) + ex.beatsPerBar) % ex.beatsPerBar === 0);
      } else if (demoRef.current) beat = demoBeat.current;
      draw(cv, s, demoRef.current ? beat : s.beat, now);
    };
    const draw = (cv: HTMLCanvasElement, s: GuideSession, beat: number, now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const W = cv.clientWidth, H = cv.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const kbH = Math.min(150, H * 0.28); const hitY = H - kbH; const pxBeat = hitY / LOOKAHEAD_BEATS;
      const keys = keyLayout(range[0], range[1], W);
      // lane background + bar lines
      g.fillStyle = '#0d0a14'; g.fillRect(0, 0, W, hitY);
      keys.forEach((b, k) => { if (!b.black) { g.fillStyle = k % 12 === 0 ? '#ffffff0c' : '#ffffff05'; g.fillRect(b.x, 0, 1, hitY); } });
      for (let b = Math.floor(beat) - 1; b < beat + LOOKAHEAD_BEATS + 1; b++) {
        const y = hitY - (b - beat) * pxBeat; if (y < 0 || y > hitY) continue;
        const bar = ((b % ex.beatsPerBar) + ex.beatsPerBar) % ex.beatsPerBar === 0;
        g.fillStyle = bar ? '#ffffff22' : '#ffffff0a'; g.fillRect(0, y, W, 1);
        if (bar && b >= 0) { g.fillStyle = '#ffffff55'; g.font = '11px system-ui'; g.fillText(String(b / ex.beatsPerBar + 1), 4, y - 3); }
      }
      if (s.opts.loop) {
        const [a, z] = s.opts.loop; const ya = hitY - (a - beat) * pxBeat; const yz = hitY - (z - beat) * pxBeat;
        g.fillStyle = '#a855f714'; g.fillRect(0, Math.max(0, yz), W, Math.min(hitY, ya) - Math.max(0, yz));
      }
      const waiting = new Set(demoRef.current ? [] : s.waiting().map((n) => n.id));
      const nextUp = new Set(demoRef.current ? [] : s.upNext().map((n) => n.id));
      const pulse = 0.65 + 0.35 * Math.sin(now / 160);
      // falling notes
      for (const n of s.notes) {
        const yTop = hitY - (n.start + n.len - beat) * pxBeat; const yBot = hitY - (n.start - beat) * pxBeat;
        if (yBot < 0 || yTop > hitY) continue;
        const b = keys.get(n.key); if (!b) continue;
        const scored = s.isScored(n) && !demoRef.current;
        const fx = noteFx.current.get(n.id);
        let color: string = scored ? HAND_COLOR[n.hand] : '#6b6478';
        let alpha = scored ? 0.55 : 0.35;
        if (fx === 'hit') { color = HIT; alpha = 0.35; }
        if (fx === 'miss') { color = WRONG; alpha = 0.3; }
        if (waiting.has(n.id)) alpha = 0.75 + 0.25 * pulse;
        const x = b.x + 2, w = b.w - 4, y = Math.max(0, yTop), h = Math.min(hitY, yBot) - y;
        g.globalAlpha = alpha; g.fillStyle = color;
        if (waiting.has(n.id)) { g.shadowColor = color; g.shadowBlur = 18; }
        roundRect(g, x, y, w, Math.max(4, h - 1), 5); g.fill(); g.shadowBlur = 0; g.globalAlpha = 1;
        if (nextUp.has(n.id)) { g.strokeStyle = '#ffffffaa'; g.lineWidth = 1.5; roundRect(g, x, y, w, Math.max(4, h - 1), 5); g.stroke(); }
        if (scored && h > 16 && w > 12) {
          g.fillStyle = '#0b0710'; g.font = `bold ${Math.min(13, w * 0.5)}px system-ui`; g.textAlign = 'center';
          g.fillText(n.finger ? String(n.finger) : (ex.drumNames?.[n.key]?.[0] ?? midiToName(n.key).replace(/\d+$/, '')), x + w / 2, Math.min(hitY, yBot) - 6);
          g.textAlign = 'left';
        }
      }
      // hit line
      g.fillStyle = '#ffffff40'; g.fillRect(0, hitY - 2, W, 2);
      // keyboard
      const waitKeys = new Map<number, string>(); const nextKeys = new Set<number>();
      if (!demoRef.current) { s.waiting().forEach((n) => waitKeys.set(n.key, HAND_COLOR[n.hand])); s.upNext().forEach((n) => nextKeys.add(n.key)); }
      const drawKey = (k: number, b: KeyBox) => {
        const kh = b.black ? kbH * 0.62 : kbH;
        const fl = flashes.current.get(k); const flash = fl && fl.until > now ? fl.color : null;
        let fill = b.black ? '#1b1722' : '#ece9f1';
        if (held.current.has(k)) fill = b.black ? '#4b4458' : '#c9c3d6';
        g.fillStyle = fill; roundRect(g, b.x + 1, hitY, b.w - 2, kh, 4); g.fill();
        const wc = waitKeys.get(k);
        if (wc) { g.globalAlpha = 0.45 + 0.4 * pulse; g.fillStyle = wc; roundRect(g, b.x + 1, hitY, b.w - 2, kh, 4); g.fill(); g.globalAlpha = 1; }
        else if (nextKeys.has(k)) { g.strokeStyle = '#a78bfa'; g.lineWidth = 2; roundRect(g, b.x + 2, hitY + 1, b.w - 4, kh - 2, 4); g.stroke(); }
        if (flash) { g.globalAlpha = 0.8; g.fillStyle = flash; roundRect(g, b.x + 1, hitY, b.w - 2, kh, 4); g.fill(); g.globalAlpha = 1; }
        if (!b.black && showNames) {
          const label = ex.drumNames?.[k] ?? (k % 12 === 0 ? midiToName(k) : midiToName(k).replace(/\d+$/, ''));
          g.fillStyle = k === 60 ? '#7c3aed' : '#00000088'; g.font = `${k % 12 === 0 || ex.drumNames?.[k] ? 'bold ' : ''}${Math.min(12, b.w * 0.42)}px system-ui`; g.textAlign = 'center';
          g.fillText(label, b.x + b.w / 2, hitY + kh - 8); g.textAlign = 'left';
        } else if (b.black && ex.drumNames?.[k]) {
          g.fillStyle = '#ffffffcc'; g.font = 'bold 10px system-ui'; g.textAlign = 'center'; g.fillText(ex.drumNames[k], b.x + b.w / 2, hitY + kh - 6); g.textAlign = 'left';
        }
      };
      keys.forEach((b, k) => { if (!b.black) drawKey(k, b); });
      keys.forEach((b, k) => { if (b.black) drawKey(k, b); });
      // count-in
      if (beat < 0 && runningRef.current) {
        g.fillStyle = '#ffffffdd'; g.font = 'bold 64px system-ui'; g.textAlign = 'center';
        g.fillText(String(Math.ceil(-beat)), W / 2, hitY / 2); g.textAlign = 'left';
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
  }, [ex, range, metronome, showNames, handleEvents]);

  // click / touch the on-screen keys
  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>, down: boolean) => {
    const cv = canvasRef.current!; const r = cv.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top; const H = r.height; const kbH = Math.min(150, H * 0.28); const hitY = H - kbH;
    if (y < hitY) return;
    const keys = keyLayout(range[0], range[1], r.width);
    let found: number | null = null;
    keys.forEach((b, k) => { if (b.black && y < hitY + kbH * 0.62 && x >= b.x && x < b.x + b.w) found = k; });
    if (found === null) keys.forEach((b, k) => { if (!b.black && x >= b.x && x < b.x + b.w) found = k; });
    if (found === null) return;
    if (down) press(found, 96); else release(found);
  };

  const s = stats;
  const days = dayStreak(progress.days);
  const best = progress.best[ex.id];
  const kontrol = devices.find((d) => /komplete|kontrol/i.test(d));

  return (
    <div className="flex h-full flex-col bg-[#0B0710] text-zinc-100">
      {/* top: teacher + lesson */}
      <div className="flex flex-wrap items-center gap-3 border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-sky-500 text-lg font-bold">{teacher?.name[0] ?? '♪'}</div>
          <div>
            <div className="text-xs uppercase tracking-wider text-zinc-400">Teach me to play · {teacher?.instrument}</div>
            <div className="font-semibold">{teacher?.name}{teacher?.nickname ? ` "${teacher.nickname}"` : ''}</div>
          </div>
        </div>
        <select aria-label="Lesson" className="ml-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm" value={exerciseId} onChange={(e) => setExerciseId(e.target.value)}>
          {EXERCISES.map((x) => <option key={x.id} value={x.id} className="bg-zinc-900">{'★'.repeat(progress.best[x.id]?.stars ?? 0) || '·'} {x.title} — {playerById(x.teacherId)?.name.split(' ')[0]}</option>)}
        </select>
        <div className="ml-auto flex items-center gap-4 text-sm">
          <span title="Days in a row">🔥 {days} day{days === 1 ? '' : 's'}</span>
          <span title="Total XP">⚡ {progress.xp + (s && !done ? s.xp : 0)} XP</span>
          <span className={`rounded-full px-2 py-1 text-xs ${devices.length ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-zinc-400'}`} title={devices.join(', ') || 'No MIDI controller — use the computer keys (A–L, W/E/T/Y/U) or click'}>
            {kontrol ? `🎹 ${kontrol}` : devices.length ? `🎹 ${devices[0]}` : '⌨ Computer keys'}
          </span>
        </div>
      </div>

      {/* teacher bubble */}
      <div className="flex items-start gap-3 px-4 pt-3">
        <div className={`max-w-3xl rounded-2xl rounded-tl-sm px-4 py-2 text-sm leading-relaxed ${coach.tone === 'praise' ? 'bg-emerald-500/15 text-emerald-100' : coach.tone === 'fix' ? 'bg-amber-500/15 text-amber-100' : 'bg-white/[0.06] text-zinc-200'}`}>
          {coach.text}
        </div>
        <div className="ml-auto hidden text-right text-xs text-zinc-400 md:block">
          <div className="font-medium text-zinc-200">{ex.goal}</div>
          {best ? <div>Best: {'★'.repeat(best.stars)}{'☆'.repeat(3 - best.stars)} · {best.xp} XP{best.bpm ? ` · ${best.bpm} bpm` : ''}</div> : <div>Not played yet</div>}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-3 p-4">
        {/* lane + keys */}
        <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl border border-white/10">
          <canvas ref={canvasRef} className="h-full w-full touch-none" onPointerDown={(e) => onPointer(e, true)} onPointerUp={(e) => onPointer(e, false)} />
          {!running && !done && (
            <div className="pointer-events-none absolute inset-x-0 top-6 text-center text-sm text-zinc-300">
              {mode === 'wait' ? 'Play the glowing key to begin — the music waits for you.' : 'Press Start (or space). Four clicks, then play.'}
            </div>
          )}
          {done && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm">
              <div className="w-80 rounded-2xl border border-white/10 bg-zinc-900 p-6 text-center">
                <div className="text-4xl tracking-widest text-amber-300">{'★'.repeat(done.stars)}<span className="text-zinc-600">{'★'.repeat(3 - done.stars)}</span></div>
                <div className="mt-2 text-lg font-semibold">{Math.round(done.stats.accuracy * 100)}% · +{done.stats.xp} XP</div>
                <div className="mt-1 text-xs text-zinc-400">Best streak {done.stats.bestStreak} · {done.stats.perfect} perfect · {done.stats.misses} missed</div>
                <p className="mt-3 text-sm text-zinc-200">{done.line.text}</p>
                <div className="mt-4 flex justify-center gap-2">
                  <button className="rounded-lg bg-white/10 px-4 py-2 text-sm hover:bg-white/15" onClick={() => { reset(); }}>Again</button>
                  {done.stars >= 2 && (
                    <button className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium hover:bg-violet-500" onClick={() => setExerciseId(EXERCISES[(EXERCISES.findIndex((x) => x.id === ex.id) + 1) % EXERCISES.length].id)}>Next lesson</button>
                  )}
                  {done.stars < 2 && (
                    <button className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium hover:bg-violet-500" onClick={() => { setLoop(true); setBpm(Math.max(40, Math.round(bpm * 0.85))); }}>Loop it slower</button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* stats */}
        <div className="hidden w-56 shrink-0 flex-col gap-3 lg:flex">
          <Stat label="Accuracy" value={s ? `${Math.round(s.accuracy * 100)}%` : '—'} />
          <Stat label="Streak" value={s ? `${s.streak}` : '0'} sub={s ? `best ${s.bestStreak}` : undefined} />
          <Stat label="XP this run" value={s ? `${s.xp}` : '0'} />
          <div className="rounded-xl border border-white/10 p-3">
            <div className="text-xs text-zinc-400">Timing</div>
            {mode === 'wait' ? <div className="mt-1 text-xs text-zinc-500">Wait mode teaches the notes. Switch to Flow to score timing.</div> : (
              <>
                <div className="relative mt-2 h-2 rounded-full bg-white/10">
                  <div className="absolute left-1/2 top-[-3px] h-[14px] w-px bg-white/40" />
                  <div className="absolute top-[-2px] h-3 w-3 rounded-full bg-sky-400" style={{ left: `calc(${50 + Math.max(-50, Math.min(50, (s?.biasMs ?? 0) / 2))}% - 6px)` }} />
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-zinc-500"><span>early</span><span>{s?.biasMs ? `${s.biasMs > 0 ? '+' : ''}${s.biasMs} ms` : 'on time'}</span><span>late</span></div>
              </>
            )}
          </div>
          {s && s.troubleKeys.length > 0 && (
            <div className="rounded-xl border border-white/10 p-3 text-xs">
              <div className="text-zinc-400">Watch these</div>
              <div className="mt-1 flex flex-wrap gap-1">{s.troubleKeys.map((t) => <span key={t.key} className="rounded bg-rose-500/15 px-2 py-0.5 text-rose-200">{ex.drumNames?.[t.key] ?? midiToName(t.key)} ×{t.count}</span>)}</div>
            </div>
          )}
          {loop && <Stat label="Loop tempo" value={`${liveBpm} bpm`} sub={`target ${ex.targetBpm} · +5% per clean pass`} />}
        </div>
      </div>

      {/* controls */}
      <div className="flex flex-wrap items-center gap-2 border-t border-white/10 px-4 py-3 text-sm">
        <button className="rounded-lg bg-violet-600 px-4 py-2 font-medium hover:bg-violet-500" onClick={() => { if (done || sessionRef.current?.finished) reset(); setDemo(false); setRunning((r) => !r); }}>{running && !demo ? 'Pause' : 'Start'}</button>
        <button className="rounded-lg bg-white/10 px-3 py-2 hover:bg-white/15" onClick={() => { reset(); setRunning(false); }}>Restart</button>
        <button className="rounded-lg bg-white/10 px-3 py-2 hover:bg-white/15" title="Hear it first" onClick={() => { reset(); setDemo(true); setRunning(true); }}>▶ Listen</button>
        <Seg value={mode} onChange={(v) => setMode(v as GuideMode)} options={[['wait', 'Wait'], ['flow', 'Flow']]} />
        <Seg value={hands} onChange={(v) => setHands(v as HandsChoice)} options={[['both', 'Both'], ['L', 'Left'], ['R', 'Right']]} />
        <label className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5">
          <span className="text-zinc-400">Tempo</span>
          <input type="range" min={40} max={ex.targetBpm + 20} value={bpm} onChange={(e) => setBpm(Number(e.target.value))} className="w-24 accent-violet-500" />
          <span className="w-14 tabular-nums">{bpm} bpm</span>
        </label>
        <label className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5">
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} className="accent-violet-500" /> Loop bars
          <select className="rounded bg-zinc-900 px-1" value={loopBars[0]} onChange={(e) => setLoopBars([Number(e.target.value), Math.max(Number(e.target.value), loopBars[1])])}>{Array.from({ length: bars }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
          –
          <select className="rounded bg-zinc-900 px-1" value={loopBars[1]} onChange={(e) => setLoopBars([Math.min(loopBars[0], Number(e.target.value)), Number(e.target.value)])}>{Array.from({ length: bars }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
        </label>
        <label className="flex items-center gap-1.5 px-2"><input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} className="accent-violet-500" /> Click</label>
        <label className="flex items-center gap-1.5 px-2"><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} className="accent-violet-500" /> Note names</label>
        <span className="ml-auto text-xs text-zinc-500">Keys: A S D F… · W E T Y U for sharps · Z/X octave{octave ? ` (${octave > 0 ? '+' : ''}${octave})` : ''} · Space start</span>
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-white/10 p-3">
      <div className="text-xs text-zinc-400">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

function Seg({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="flex rounded-lg bg-white/5 p-0.5">
      {options.map(([v, l]) => (
        <button key={v} className={`rounded-md px-3 py-1.5 ${value === v ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-zinc-200'}`} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + rr, y); g.arcTo(x + w, y, x + w, y + h, rr); g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr); g.arcTo(x, y, x + w, y, rr); g.closePath();
}

export type { Exercise, GuideNote };
