// The Live TV+ player for 8.8, with a segment picker so any part of a block can be seen without waiting.
//   ?sheet=1 every exercise at its working position (&reps=0.5, &ids=squat,plank, or squat@0.25 for a point in a rep)
//   ?at=2026-12-07T18:30   block to show (local time)   ?seg=5&t=3   start at a segment   &freeze=1   hold the clock
import React, { useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import VigorPlayer from '../../components/tv/VigorPlayer';
import { VigorStage } from '../../components/tv/vigor/stage';
import { EXERCISES, type ExerciseId } from '../../services/vigor/exercises';
import { blockStart, buildBlock } from '../../services/vigor/schedule';

const q = new URLSearchParams(location.search);
const base = blockStart(q.get('at') ? new Date(q.get('at')!).getTime() : Date.now());
const block = buildBlock(base);

function Lab() {
  const [muted, setMuted] = useState(false);
  const [freeze, setFreeze] = useState(q.get('freeze') === '1');
  const first = block.segments[Number(q.get('seg') ?? 0)] ?? block.segments[0];
  const [from, setFrom] = useState(first.start + Number(q.get('t') ?? 0));
  const since = useRef(performance.now());
  const held = useRef(0);
  const clock = useMemo(() => () => base + (from + (freeze ? held.current : (performance.now() - since.current) / 1000)) * 1000, [from, freeze]);
  const jump = (seconds: number) => { since.current = performance.now(); held.current = 0; setFrom(seconds); };
  const button = 'px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-[12px]';
  return (
    <div className="fixed inset-0 text-white bg-black">
      <VigorPlayer muted={muted} clock={clock} />
      <div className="absolute top-2 right-2 flex gap-2 z-10">
        <select className={button} onChange={(e) => jump(block.segments[Number(e.target.value)].start)} defaultValue={block.segments.indexOf(first)}>
          {block.segments.map((s, i) => <option key={i} value={i}>{i} · {s.kind} {s.exercise ?? ''} {s.set ? `set ${s.set}` : ''}</option>)}
        </select>
        <button className={button} onClick={() => {
          if (freeze) since.current = performance.now() - held.current * 1000; else held.current = (performance.now() - since.current) / 1000;
          setFreeze((f) => !f);
        }}>{freeze ? 'Play' : 'Hold'}</button>
        <button className={button} onClick={() => setMuted((m) => !m)}>{muted ? 'Sound on' : 'Mute'}</button>
      </div>
    </div>
  );
}
/** One stage, drawn once per exercise into a grid, to check every pose together. */
function sheet() {
  const ids = q.get('ids')?.split(',') ?? Object.keys(EXERCISES);
  const reps = Number(q.get('reps') ?? 0.5), cols = Number(q.get('cols') ?? 3), w = 427, h = 240;
  const source = document.createElement('canvas'), out = document.createElement('canvas');
  source.style.cssText = `position:fixed;left:-9999px;width:${w}px;height:${h}px`;
  out.width = w * cols; out.height = h * Math.ceil(ids.length / cols);
  out.style.width = '100%';
  document.body.append(source, out);
  const stage = new VigorStage(source);
  stage.resize(w, h);
  stage.preload();
  const draw = () => {
    if (!stage.ready) { setTimeout(draw, 500); return; }
    const g = out.getContext('2d')!;
    ids.forEach((label, i) => {
      const [id, at] = label.split('@');
      stage.render({ mode: 'gym', exercise: id as ExerciseId, reps: at ? Number(at) : reps, t: 6, speaking: null }, 0.016);
      const x = (i % cols) * w, y = Math.floor(i / cols) * h;
      g.drawImage(source, x, y, w, h);
      g.fillStyle = '#fff'; g.font = '14px Outfit, sans-serif'; g.fillText(label, x + 8, y + 18);
    });
    document.title = 'sheet ready';
  };
  setTimeout(draw, 3000);
}

if (q.get('sheet')) sheet();
else createRoot(document.getElementById('root')!).render(<Lab />);
