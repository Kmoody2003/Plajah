// How to Play — the rules and interactive lessons for every Plajah card and board game. Opens as a full-screen
// sheet over the game. Lessons are step by step: read a card, then tap the right card/square/tile or pick an
// answer; a wrong tap explains why and lets you try again. Finished lessons are ticked per device.
import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, GraduationCap, Lightbulb, Play, X } from 'lucide-react';
import { howTo, lessonsDone, markLessonDone, markSeen, type Lesson, type Step } from '../../../services/gamerNet/howto';
import { recordParlor } from '../../../services/gamerNet/cosmetics/store';
import LessonVisual from './LessonVisual';

type Tab = 'learn' | 'rules';

export default function HowToPlay({ gameId, onClose, onPractice, initialTab = 'learn' }: { gameId: string; onClose(): void; onPractice?(): void; initialTab?: Tab }) {
  const h = howTo(gameId);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [done, setDone] = useState<string[]>(() => (h ? lessonsDone(h.id) : []));
  useEffect(() => { if (h) markSeen(h.id); }, [h]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (lesson) setLesson(null); else onClose(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [lesson, onClose]);
  if (!h) return null;

  const finish = (id: string) => { if (!done.includes(id)) recordParlor('lesson'); setDone(markLessonDone(h.id, id)); };
  const nextLesson = lesson ? h.lessons[h.lessons.findIndex(l => l.id === lesson.id) + 1] ?? null : null;

  return (
    <div className="fixed inset-0 z-[120] flex items-stretch justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`How to play ${h.title}`} data-testid="howto">
      <div className="relative flex h-full w-full max-w-2xl flex-col overflow-hidden border-amber-400/25 bg-gradient-to-b from-[#0b1712] via-[#081014] to-[#05080f] text-white shadow-2xl sm:h-[min(92dvh,760px)] sm:rounded-3xl sm:border">
        <header className="flex items-center gap-2 border-b border-amber-400/20 bg-black/40 px-4 py-3">
          {lesson ? (
            <button type="button" onClick={() => setLesson(null)} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Back to lessons"><ChevronLeft size={20} /></button>
          ) : <GraduationCap size={20} className="text-amber-300" />}
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-amber-300/80">How to play</div>
            <h2 className="truncate text-lg font-black leading-tight">{lesson ? lesson.title : h.title}</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Close" data-testid="howto-close"><X size={20} /></button>
        </header>

        {!lesson && (
          <div className="flex gap-1 border-b border-white/10 px-3 pt-2">
            {([['learn', 'Lessons', GraduationCap], ['rules', 'Rules', BookOpen]] as const).map(([k, label, Icon]) => (
              <button key={k} type="button" onClick={() => setTab(k)} data-testid={`howto-tab-${k}`}
                className={`flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-sm font-bold transition ${tab === k ? 'bg-amber-400/15 text-amber-100 shadow-[inset_0_-2px_0_#fbbf24]' : 'text-white/60 hover:text-white'}`}>
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {lesson ? (
            <LessonPlayer key={lesson.id} lesson={lesson} onDone={() => finish(lesson.id)}
              onNext={nextLesson ? () => setLesson(nextLesson) : null}
              onPractice={onPractice ? () => { onClose(); onPractice(); } : null} onBack={() => setLesson(null)} />
          ) : tab === 'learn' ? (
            <div className="space-y-3 p-4">
              <div className="rounded-2xl border border-amber-400/25 bg-black/35 p-4">
                <p className="text-sm text-amber-50/90">{h.tagline}</p>
                <p className="mt-2 text-sm"><b className="text-amber-200">Goal:</b> <span className="text-white/85">{h.goal}</span></p>
                <p className="mt-1 text-xs text-white/55">{h.players}</p>
              </div>
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-white/55">
                <span>{h.lessons.length} lessons · about {Math.max(2, Math.round(h.lessons.reduce((n, l) => n + l.steps.length, 0) * 0.4))} min</span>
                <span className="text-emerald-300">{done.filter(d => h.lessons.some(l => l.id === d)).length}/{h.lessons.length} done</span>
              </div>
              {h.lessons.map((l, i) => {
                const ok = done.includes(l.id);
                return (
                  <button key={l.id} type="button" onClick={() => setLesson(l)} data-testid={`lesson-${l.id}`}
                    className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 text-left transition hover:border-amber-300/40 hover:bg-white/[0.08]">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-black ${ok ? 'bg-emerald-500/25 text-emerald-300' : 'bg-amber-400/15 text-amber-200'}`}>{ok ? <Check size={18} /> : i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{l.title}</span>
                      <span className="block truncate text-xs text-white/60">{l.summary}</span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-white/40" />
                  </button>
                );
              })}
              {onPractice && (
                <button type="button" onClick={() => { onClose(); onPractice(); }} data-testid="howto-practice"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-3 font-bold text-slate-950 shadow-lg hover:brightness-105">
                  <Play size={18} /> Practice with the coach
                </button>
              )}
            </div>
          ) : (
            <RulesView id={h.id} />
          )}
        </div>
      </div>
    </div>
  );
}

function RulesView({ id }: { id: string }) {
  const h = howTo(id)!;
  return (
    <div className="space-y-4 p-4 text-sm" data-testid="howto-rules">
      <section className="rounded-2xl border border-amber-400/25 bg-black/35 p-4">
        <h3 className="mb-1 font-black text-amber-200">Goal</h3>
        <p className="text-white/85">{h.goal}</p>
        <h3 className="mb-1 mt-3 font-black text-amber-200">Setup</h3>
        <ul className="list-disc space-y-1 pl-5 text-white/80">{h.setup.map(s => <li key={s}>{s}</li>)}</ul>
      </section>
      {h.sections.map(s => (
        <section key={s.title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <h3 className="mb-1.5 font-black text-amber-100">{s.title}</h3>
          <ul className="list-disc space-y-1 pl-5 text-white/80">{s.points.map(p => <li key={p}>{p}</li>)}</ul>
        </section>
      ))}
      {h.terms?.length ? (
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <h3 className="mb-1.5 font-black text-amber-100">Words to know</h3>
          <dl className="grid gap-1.5 sm:grid-cols-2">{h.terms.map(t => <div key={t.term}><dt className="inline font-bold text-amber-200">{t.term}: </dt><dd className="inline text-white/75">{t.meaning}</dd></div>)}</dl>
        </section>
      ) : null}
      <section className="rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] p-4">
        <h3 className="mb-1.5 flex items-center gap-1.5 font-black text-emerald-200"><Lightbulb size={15} /> Tips</h3>
        <ul className="list-disc space-y-1 pl-5 text-white/80">{h.tips.map(t => <li key={t}>{t}</li>)}</ul>
      </section>
    </div>
  );
}

function LessonPlayer({ lesson, onDone, onNext, onPractice, onBack }: { lesson: Lesson; onDone(): void; onNext: (() => void) | null; onPractice: (() => void) | null; onBack(): void }) {
  const [i, setI] = useState(0);
  const [solved, setSolved] = useState(false);
  const [marked, setMarked] = useState<Record<string, 'right' | 'wrong'>>({});
  const [chosen, setChosen] = useState<number | null>(null);
  const [misses, setMisses] = useState(0);
  const [finished, setFinished] = useState(false);
  const step: Step = lesson.steps[i];
  const interactive = step.kind !== 'read';
  const canNext = !interactive || solved;

  const reset = () => { setSolved(false); setMarked({}); setChosen(null); setMisses(0); };
  const next = () => {
    if (i + 1 < lesson.steps.length) { setI(i + 1); reset(); }
    else { setFinished(true); onDone(); }
  };
  const pick = (id: string) => {
    if (step.kind !== 'pick' || solved) return;
    const right = step.answer.includes(id);
    setMarked(m => ({ ...m, [id]: right ? 'right' : 'wrong' }));
    if (right) setSolved(true); else setMisses(n => n + 1);
  };
  const choose = (k: number) => {
    if (step.kind !== 'choice' || solved) return;
    setChosen(k);
    if (k === step.answer) setSolved(true); else setMisses(n => n + 1);
  };
  const showMe = () => { if (step.kind === 'pick') { setMarked(m => ({ ...m, ...Object.fromEntries(step.answer.map(a => [a, 'right' as const])) })); setSolved(true); } else if (step.kind === 'choice') { setChosen(step.answer); setSolved(true); } };

  const feedback = useMemo(() => {
    if (step.kind === 'read') return null;
    if (solved) return { ok: true, text: step.explain };
    if (misses > 0) return { ok: false, text: step.kind === 'pick' ? (step.hint ?? 'Not quite — try again.') : 'Not quite — try again.' };
    return null;
  }, [step, solved, misses]);

  if (finished) {
    return (
      <div className="flex flex-col items-center gap-4 p-8 text-center" data-testid="lesson-done">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300"><Check size={34} /></div>
        <h3 className="text-2xl font-black">Lesson complete!</h3>
        <p className="text-white/70">{lesson.title} — nice work.</p>
        <div className="flex w-full max-w-xs flex-col gap-2">
          {onNext && <button type="button" onClick={onNext} className="rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 font-bold text-slate-950">Next lesson</button>}
          {onPractice && <button type="button" onClick={onPractice} className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2.5 font-bold text-emerald-100">Practice with the coach</button>}
          <button type="button" onClick={onBack} className="rounded-xl border border-white/15 px-4 py-2.5 font-semibold text-white/80 hover:bg-white/10">All lessons</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col p-4" data-testid="lesson-player">
      <div className="mb-4 flex gap-1" aria-label={`Step ${i + 1} of ${lesson.steps.length}`}>
        {lesson.steps.map((_, k) => <span key={k} className={`h-1.5 flex-1 rounded-full ${k < i ? 'bg-emerald-400' : k === i ? 'bg-amber-300' : 'bg-white/15'}`} />)}
      </div>
      {step.kind === 'read' && step.title && <h3 className="mb-1 text-lg font-black text-amber-100">{step.title}</h3>}
      <p className="mb-4 text-base font-semibold leading-snug text-white" data-testid="step-text">{step.text}</p>

      <div className="space-y-4">
        {step.visual && <LessonVisual v={step.visual} />}
        {step.kind === 'pick' && <LessonVisual v={step.choices} pick={{ onPick: solved ? undefined : pick, marked }} />}
        {step.kind === 'choice' && (
          <div className="grid gap-2">
            {step.options.map((o, k) => {
              const state = chosen === k ? (k === step.answer ? 'right' : 'wrong') : solved && k === step.answer ? 'right' : null;
              return (
                <button key={o} type="button" onClick={() => choose(k)} disabled={solved} data-testid="choice"
                  className={`rounded-xl border px-4 py-2.5 text-left font-semibold transition ${state === 'right' ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100' : state === 'wrong' ? 'border-rose-500 bg-rose-500/15 text-rose-100' : 'border-white/15 bg-white/[0.05] hover:border-amber-300/50 hover:bg-white/10'}`}>
                  {o}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {feedback && (
        <div className={`mt-4 rounded-xl border px-4 py-3 text-sm ${feedback.ok ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-50' : 'border-rose-400/40 bg-rose-500/10 text-rose-50'}`} role="status" data-testid="feedback">
          <b>{feedback.ok ? 'Right! ' : ''}</b>{feedback.text}
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-5">
        <button type="button" disabled={i === 0} onClick={() => { setI(i - 1); reset(); }} className="rounded-xl border border-white/15 px-3 py-2 text-sm font-semibold text-white/75 disabled:opacity-30">Back</button>
        {interactive && !solved && misses >= 2 && <button type="button" onClick={showMe} className="text-sm font-semibold text-amber-200 underline">Show me</button>}
        <button type="button" disabled={!canNext} onClick={next} data-testid="step-next"
          className="rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2 text-sm font-bold text-slate-950 disabled:opacity-35">
          {i + 1 < lesson.steps.length ? (interactive && !solved ? 'Answer to continue' : 'Next') : 'Finish'}
        </button>
      </div>
    </div>
  );
}
