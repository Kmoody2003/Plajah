// Channel 8.8 Vigor on screen: the scheduled gym class and the health magazine, drawn from the clock.

import React, { useEffect, useRef, useState } from 'react';
import { loadBank } from '../../data/practice';
import { MEDICINE_NOTICE } from '../../data/practice/courseKit';
import { COURSE_MODULE } from '../../data/practice/courses/med-g912';
import {
  HOSTS, NOT_ADVICE, TEST_NOTICE, bodyTopic, herbCard, linesFor, mineralCard, newsLines, recipeCard, type Card, type Line,
} from '../../services/vigor/content';
import { EXERCISES } from '../../services/vigor/exercises';
import { MOCAP, MOCAP_CREDIT } from '../../services/vigor/mocap';
import { healthHeadlines, type Headline } from '../../services/vigor/news';
import { positionAt, vigorEpg, type Position } from '../../services/vigor/schedule';
import { VigorAudio } from './vigor/audio';
import { VigorStage, type StageView } from './vigor/stage';
import { useResumeAudio } from './useResumeAudio';
import type { ClassInfo } from '../health/HeartRateDock';

interface Question { prompt: string; choices: string[]; answer: number; explanation: string }
interface Props {
  muted?: boolean;
  /** lab only: a different "now" */ clock?: () => number;
  /** the heart rate dock, supplied by the host (Live TV+, or a lab on a made-up account) */ healthDock?: (info: ClassInfo, over: boolean) => React.ReactNode;
}

const WARMUP_TEMPO_FALLBACK = 2;
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function viewFor(pos: Position, line: Line | null): StageView {
  const s = pos.segment;
  const speaking = line && pos.t - line.at < 1 + line.text.length / 15 ? line.who : null;
  const base: StageView = { mode: 'gym', reps: 0, t: pos.t, speaking };
  const tempo = s.exercise ? EXERCISES[s.exercise].tempo || WARMUP_TEMPO_FALLBACK : WARMUP_TEMPO_FALLBACK;
  switch (s.kind) {
    case 'work': return { ...base, exercise: s.exercise, reps: s.reps ? Math.min(pos.t / tempo, s.reps - 0.001) : pos.t / tempo };
    case 'preview': return { ...base, exercise: s.exercise, reps: pos.t / tempo, muscles: s.phase === 'main' };
    case 'rest': return { ...base, muscles: true, exercise: undefined };
    case 'welcome': case 'finish': return base;
    case 'herb': case 'mineral': case 'recipe': return { ...base, mode: 'host', host: 'guide' };
    case 'news': return { ...base, mode: 'host', host: 'anchor' };
    case 'body': { const t = bodyTopic(s.pick!); return { ...base, mode: 'body', anatomy: { system: t.system, highlight: t.highlight } }; }
    case 'board': return { ...base, mode: 'board' };
  }
}

const Panel: React.FC<{ children: React.ReactNode; wide?: boolean }> = ({ children, wide }) => (
  <div className="absolute left-[3%] top-[13%] bottom-[17%] overflow-hidden rounded-2xl border border-white/10 bg-black/55 backdrop-blur-md p-[2%] flex flex-col gap-[1.2%]"
    style={{ width: wide ? '70%' : '48%' }}>{children}</div>
);
const Eyebrow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="uppercase tracking-[0.18em] text-fuchsia-300/90" style={{ fontSize: '1.1cqw' }}>{children}</div>
);

const CardPanel: React.FC<{ card: Card }> = ({ card }) => (
  <Panel>
    <Eyebrow>{card.eyebrow}</Eyebrow>
    <div className="flex items-center gap-[3%]">
      {card.image && <img src={card.image} alt="" className="rounded-xl object-cover shrink-0" style={{ width: '6.5cqw', height: '6.5cqw' }} />}
      <div>
        <div className="font-semibold leading-tight" style={{ fontSize: '2.8cqw' }}>{card.title}</div>
        {card.subtitle && <div className="text-white/60 italic" style={{ fontSize: '1.3cqw' }}>{card.subtitle}</div>}
      </div>
    </div>
    <div className="min-h-0 overflow-hidden flex flex-col gap-[0.7cqw]">
      {card.points.map((p) => (
        <div key={p.head} style={{ fontSize: card.points.length > 4 ? '1.1cqw' : '1.2cqw' }}>
          <span className="text-fuchsia-200 font-semibold">{p.head}. </span><span className="text-white/85">{p.text}</span>
        </div>
      ))}
    </div>
    {card.caution && (
      <div className="mt-auto shrink-0 rounded-lg border border-amber-300/40 bg-amber-400/10 px-[2%] py-[1%] text-amber-100" style={{ fontSize: '1.05cqw' }}>
        <b>Take care: </b>{card.caution}
      </div>
    )}
    <div className="text-white/40" style={{ fontSize: '0.9cqw' }}>Source: {card.source}</div>
  </Panel>
);

export const VigorPlayer: React.FC<Props> = ({ muted = false, clock, healthDock }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<VigorAudio | null>(null);
  const mutedRef = useRef(muted);
  const newsRef = useRef<Headline[] | null>(null);
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const [ctx, setCtx] = useState<AudioContext | null>(null);
  const [now, setNow] = useState<{ pos: Position; line: Line | null; ms: number } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [questions, setQuestions] = useState<Record<string, Question>>({});
  const [news, setNews] = useState<Headline[] | null>(null);
  const needsGesture = useResumeAudio(ctx);

  useEffect(() => {
    let stage: VigorStage, audio: VigorAudio;
    try {
      stage = new VigorStage(canvasRef.current!);
      audio = new VigorAudio();
    } catch (e) {
      setFailed(String((e as Error)?.message ?? e));
      return;
    }
    audioRef.current = audio;
    audio.setMuted(mutedRef.current);
    setCtx(audio.ctx);
    void audio.ctx.resume().catch(() => {});
    stage.preload();

    let raf = 0, last = performance.now(), prepared = '', position: Position | undefined, spoken = '', beeped = '', shown = '';
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const frame = (stamp: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (stamp - last) / 1000);
      last = stamp;
      const ms = clockRef.current?.() ?? Date.now();
      position = positionAt(ms, position?.block);
      const { segment: s, t, index, block } = position;
      if (prepared !== block.key) {
        prepared = block.key;
        for (const x of block.segments) if (x.kind === 'body') stage.prepare(bodyTopic(x.pick!).system);
      }
      const script = s.kind === 'news' ? [...linesFor(s, block), ...newsLines(newsRef.current ?? [])] : linesFor(s, block);
      const line = [...script].reverse().find((l) => l.at <= t && t - l.at < Math.max(6, l.text.length / 11)) ?? null;

      const key = line ? `${block.key}:${index}:${line.at}` : '';
      // a viewer joining part way through a line reads it rather than hearing it start late
      if (key && key !== spoken) { spoken = key; if (t - line!.at < 2.5) audio.say(line!.who, line!.text); }
      const left = Math.ceil(s.dur - t);
      const timed = s.kind === 'work' || s.kind === 'rest' || s.kind === 'preview';
      if (timed && left <= 3 && left >= 1) {
        const b = `${block.key}:${index}:${left}`;
        if (b !== beeped) { beeped = b; audio.beep(s.kind !== 'work' && left === 1); }
      }
      audio.music(!mutedRef.current && s.phase !== 'magazine', s.phase !== 'cool-down' && s.kind !== 'welcome');

      const box = boxRef.current!;
      stage.resize(box.clientWidth, box.clientHeight);
      const view = viewFor(position, line);
      if (reduced && view.mode === 'body') view.t = 0;
      stage.render(view, dt);

      // React redraws a few times a second; the 3D runs every frame
      const tick = `${block.key}:${index}:${Math.floor(t * 4)}`;
      if (tick !== shown) { shown = tick; setNow({ pos: position, line, ms }); }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      stage.dispose();
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    audioRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    let alive = true;
    void loadBank('med-g912').then((bank) => {
      if (!alive || !bank) return;
      const first: Record<string, Question> = {};
      for (const q of bank.questions) if (q.kind === 'mcq' && !first[q.lessonId]) first[q.lessonId] = q as unknown as Question;
      setQuestions(first);
    });
    return () => { alive = false; };
  }, []);

  const kind = now?.pos.segment.kind;
  useEffect(() => {
    if (kind !== 'news') return;
    let alive = true;
    void healthHeadlines().then((h) => { newsRef.current = h; if (alive) setNews(h); });
    return () => { alive = false; };
  }, [kind]);

  const seg = now?.pos.segment;
  const t = now?.pos.t ?? 0;
  const left = seg ? Math.max(0, Math.ceil(seg.dur - t)) : 0;
  const exercise = seg?.exercise ? EXERCISES[seg.exercise] : null;
  const next = now ? now.pos.block.segments.slice(now.pos.index + 1).find((s) => s.kind === 'work' && s.exercise !== seg?.exercise) : undefined;
  const rep = seg?.reps && seg.kind === 'work' ? Math.min(seg.reps, Math.floor(t / exercise!.tempo) + 1) : null;

  const magazine = () => {
    if (!seg) return null;
    if (seg.kind === 'herb') return <CardPanel card={herbCard(seg.pick!)} />;
    if (seg.kind === 'mineral') return <CardPanel card={mineralCard(seg.pick!)} />;
    if (seg.kind === 'recipe') return <CardPanel card={recipeCard(seg.pick!)} />;
    if (seg.kind === 'body') {
      const topic = bodyTopic(seg.pick!);
      const lesson = COURSE_MODULE.curriculum.tracks.flatMap((tr) => tr.lessons).find((l) => l.id === topic.lessonId);
      const q = questions[topic.lessonId];
      const asking = t >= 40, answered = t >= 90;
      return (<>
        <Panel>
          <Eyebrow>Inside the body</Eyebrow>
          <div className="font-semibold" style={{ fontSize: '2.6cqw' }}>{lesson?.title ?? topic.title}</div>
          <div className="text-white/75" style={{ fontSize: '1.4cqw' }}>{lesson?.blurb}</div>
          {q && asking && (
            <div className="flex flex-col gap-[0.6cqw]" style={{ fontSize: '1.3cqw' }}>
              <div className="font-semibold">{q.prompt}</div>
              {q.choices.map((c, i) => (
                <div key={c} className={`rounded-lg border px-[2%] py-[0.6%] ${answered && i === q.answer ? 'border-emerald-300 bg-emerald-400/20' : 'border-white/15'}`}>{c}</div>
              ))}
              {answered && <div className="text-emerald-100/90" style={{ fontSize: '1.15cqw' }}>{q.explanation}</div>}
            </div>
          )}
        </Panel>
        <div className="absolute right-[2%] bottom-[12%] w-[44%] text-right text-white/40" style={{ fontSize: '0.8cqw' }}>
          From Plajah Academia, {COURSE_MODULE.curriculum.label}. {MEDICINE_NOTICE} 3D anatomy: Z-Anatomy, CC BY-SA 4.0.
        </div>
      </>);
    }
    if (seg.kind === 'news') return (
      <Panel>
        <Eyebrow>Health desk · headlines as published</Eyebrow>
        {news === null ? <div className="text-white/60" style={{ fontSize: '1.4cqw' }}>Fetching headlines…</div>
          : news.length === 0 ? <div className="text-white/60" style={{ fontSize: '1.4cqw' }}>Headlines are not available right now.</div>
            : news.map((h) => (
              <div key={h.url + h.title} className="border-b border-white/10 pb-[1%]">
                <div className="font-medium leading-snug" style={{ fontSize: '1.35cqw' }}>{h.title}</div>
                <div className="text-white/45" style={{ fontSize: '1cqw' }}>{h.source} · {new Date(h.date).toLocaleDateString()}</div>
              </div>
            ))}
        <div className="mt-auto text-white/40" style={{ fontSize: '0.9cqw' }}>Read the full story at the source. Plajah is not affiliated with these agencies.</div>
      </Panel>
    );
    if (seg.kind === 'board') return (
      <Panel wide>
        <Eyebrow>Gym timetable</Eyebrow>
        {vigorEpg(now!.ms, 7).slice(1).map((e) => (
          <div key={e.start} className="flex items-baseline gap-[3%] border-b border-white/10 pb-[0.8%]">
            <div className="tabular-nums text-fuchsia-200" style={{ fontSize: '1.8cqw', width: '14%' }}>{time(e.start)}</div>
            <div className="font-semibold" style={{ fontSize: '1.8cqw', width: '28%' }}>{e.title}</div>
            <div className="text-white/60" style={{ fontSize: '1.2cqw', width: '14%' }}>{e.level}</div>
            <div className="text-white/50" style={{ fontSize: '1.2cqw' }}>{e.focus}</div>
          </div>
        ))}
      </Panel>
    );
    return null;
  };

  const classOn = seg && seg.phase !== 'magazine';

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden text-white" style={{ background: '#07060b', containerType: 'inline-size', fontFamily: 'Outfit, system-ui, sans-serif' }}>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
      {now && (
        <>
          <div className="absolute top-[3%] left-[3%] pointer-events-none select-none">
            <div className="uppercase tracking-[0.18em] text-white/45" style={{ fontSize: '1cqw' }}>8.8 · Vigor</div>
            <div className="inline-block rounded-full border border-amber-300/50 bg-amber-400/15 text-amber-100 px-[0.8cqw] py-[0.15cqw] my-[0.3cqw]" style={{ fontSize: '0.95cqw' }}>{TEST_NOTICE}</div>
            <div className="font-semibold" style={{ fontSize: '2cqw' }}>
              {classOn ? `${now.pos.block.plan.title} · ${now.pos.block.level}` : 'Health magazine'}
            </div>
            {classOn && <div className="text-white/55" style={{ fontSize: '1.1cqw' }}>{{ 'warm-up': 'Warm-up', main: 'Main set', 'cool-down': 'Cool-down', magazine: '' }[seg!.phase]}</div>}
          </div>

          {classOn && exercise && (
            <div className="absolute left-[3%] top-[22%] w-[25%] rounded-2xl border border-white/10 bg-black/50 backdrop-blur-md p-[1.6%] pointer-events-none">
              <Eyebrow>{seg!.kind === 'preview' ? 'Watch first' : seg!.kind === 'rest' ? 'Rest' : seg!.set ? `Set ${seg!.set} of ${seg!.sets}` : seg!.phase}</Eyebrow>
              <div className="font-semibold leading-tight" style={{ fontSize: '2.2cqw' }}>{exercise.name}</div>
              {rep !== null ? (
                <div className="tabular-nums font-bold leading-none" style={{ fontSize: '7cqw' }}>{rep}<span className="text-white/40" style={{ fontSize: '2.4cqw' }}> / {seg!.reps}</span></div>
              ) : (
                <div className="tabular-nums font-bold leading-none" style={{ fontSize: '6cqw' }}>{mmss(left)}</div>
              )}
              {rep !== null && <div className="text-white/50 tabular-nums" style={{ fontSize: '1.2cqw' }}>{mmss(left)} left</div>}
              <div className="mt-[4%] text-white/65" style={{ fontSize: '1.1cqw' }}>Working: {exercise.muscles}</div>
              {exercise.easier && <div className="text-fuchsia-200/90" style={{ fontSize: '1.1cqw' }}>Easier (Marcus): {EXERCISES[exercise.easier].name}</div>}
              {seg!.kind === 'rest' && next?.exercise && <div className="mt-[4%] text-white/85" style={{ fontSize: '1.3cqw' }}>Coming up: {EXERCISES[next.exercise].name}</div>}
            </div>
          )}

          {magazine()}

          {classOn && seg!.kind !== 'rest' && seg!.exercise && MOCAP[seg!.exercise] && (
            <div className="absolute right-[2%] bottom-[12%] text-white/35 pointer-events-none" style={{ fontSize: '0.8cqw' }}>{MOCAP_CREDIT}</div>
          )}

          {classOn && (seg!.kind === 'rest' || (seg!.kind === 'preview' && seg!.phase === 'main')) && (
            <div className="absolute right-[2%] bottom-[15%] text-white/35 pointer-events-none" style={{ fontSize: '0.8cqw' }}>3D anatomy: Z-Anatomy, CC BY-SA 4.0</div>
          )}

          {classOn && (
            <div className="absolute left-0 right-0 bottom-0 h-[0.8%] bg-white/10">
              <div className="h-full" style={{ width: `${Math.min(100, (t / seg!.dur) * 100)}%`, background: 'linear-gradient(90deg,#7b2ff7,#f72fae)' }} />
            </div>
          )}

          {/* starts right of Live TV+'s share card (bottom-left, up to 260px), so the notice is never under it */}
          <div className="absolute left-[24%] right-[10%] bottom-[5%] flex flex-col items-center gap-[0.6cqw] pointer-events-none">
            {now.line && (
              <div className="rounded-lg bg-black/70 px-[1.6%] py-[0.7%] text-center max-w-full" style={{ fontSize: '1.7cqw' }} aria-live="off">
                <span className="text-fuchsia-200">{HOSTS[now.line.who].name}: </span>{now.line.text}
              </div>
            )}
            <div className="text-white/70 text-center" style={{ fontSize: '0.95cqw' }}>{NOT_ADVICE}</div>
          </div>
        </>
      )}
      {now && healthDock && (() => {
        const info: ClassInfo = { source: 'vigor', classId: `${now.pos.block.plan.id}:${now.pos.block.key}`, title: `${now.pos.block.plan.title} · ${now.pos.block.level}` };
        // below the lab's controls and Live TV+'s top bar, clear of the exercise card on the left
        return (
          <div className="absolute right-[2%] top-16 bottom-[12%] z-20 flex items-start justify-end pointer-events-none [&>*]:pointer-events-auto">
            {healthDock(info, !classOn)}
          </div>
        );
      })()}
      {(failed || needsGesture) && (
        <div className="absolute inset-x-0 top-[7%] text-center pointer-events-none" role="status">
          <p className="text-[13px] text-white/60">{failed ? `Vigor could not start: ${failed}` : 'Tap or press any key for sound'}</p>
        </div>
      )}
    </div>
  );
};

export default VigorPlayer;
