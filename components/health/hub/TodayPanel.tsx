// The first screen of Health & Fitness: what is on Vigor now, your workout, a breathing pattern, one herb and the general guides.
import React, { useEffect, useState } from 'react';
import { Dumbbell, Play, Sprout, Wind } from 'lucide-react';
import { BOTANICAL_HERBS } from '../../../data/holisticHealthData';
import { blockStart, buildBlock } from '../../../services/vigor/schedule';
import { card, grad, ghost, muted, pillBase } from './ui';

const GUIDES = [
  { label: 'Moderate cardio', value: '150 min a week', more: 'or 75 min vigorous' },
  { label: 'Strength', value: '2–3 times a week', more: 'build up gradually' },
  { label: 'Sleep (adults)', value: '7–9 hours', more: 'a night' },
  { label: 'Daily steps', value: '7,000–10,000', more: 'more if it suits you' },
  { label: 'Water', value: '2–3 L a day', more: 'more in heat or exercise' },
  { label: 'Protein', value: '0.8 g per kg', more: 'active people often 1.6–2.2 g' },
  { label: 'Resting heart rate', value: '60–100 bpm', more: 'trained people often 50–70' },
];

/** What the Vigor timetable says for this moment. It is the same pure clock the channel plays from. */
export function vigorNow(now: number) {
  const block = buildBlock(now);
  const magazine = block.segments.find(s => s.phase === 'magazine');
  const classEnds = blockStart(now) + (magazine?.start ?? 0) * 1000;
  const next = buildBlock(blockStart(now) + 30 * 60_000);
  return now < classEnds
    ? { title: block.plan.title, level: block.level, focus: block.plan.focus, line: `Class on now · ${Math.max(1, Math.ceil((classEnds - now) / 60_000))} min left`, onNow: true }
    : { title: next.plan.title, level: next.level, focus: next.plan.focus, line: `Next class at ${new Date(blockStart(now) + 30 * 60_000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, onNow: false };
}

/** One herb a day, the same for everyone on that date. */
export const herbOfDay = (now: Date = new Date()) =>
  BOTANICAL_HERBS[Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000) % BOTANICAL_HERBS.length];

interface Props {
  exerciseCount: number;
  onFitness(): void;
  onWorkout?: () => void;
  onBreathe(): void;
  onHerb(id: string): void;
  onMarket?: () => void;
  onVigor?: () => void;
}

export const TodayPanel: React.FC<Props> = ({ exerciseCount, onFitness, onWorkout, onBreathe, onHerb, onMarket, onVigor }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const vigor = vigorNow(now);
  const herb = herbOfDay(new Date(now));
  const tile = `${card} overflow-hidden flex flex-col`;
  const art = `h-32 grid place-items-center ${grad} opacity-90`;

  return (
    <div className="space-y-6">
      {onVigor && (
        <section className="rounded-3xl border border-white/10 bg-gradient-to-br from-[#6B0099]/50 to-[#D40055]/25 p-6 flex flex-wrap items-center gap-5">
          <div className="flex-1 min-w-[15rem] space-y-1.5">
            <p className="text-xs font-semibold text-white/80">Vigor 8.8 · test channel, in development</p>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">{vigor.title}</h2>
            <p className="text-sm text-[#E6DCF5]">{vigor.level} · {vigor.focus}</p>
            <p className="text-sm text-[#E6DCF5]">{vigor.line}</p>
            <p className="text-xs text-white/60">General education, not medical advice. Check with your doctor before you exercise.</p>
          </div>
          <button type="button" onClick={onVigor} className={`${pillBase} bg-white text-[#0B0B10] hover:bg-white/90`}>
            <Play size={15} /> {vigor.onNow ? 'Join the class' : 'Open Vigor'}
          </button>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-xl font-semibold text-white">Pick up where you are</h2>
        <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
          <article className={tile}>
            <div className={art}><Dumbbell size={40} className="text-white/90" /></div>
            <div className="p-4 space-y-2 flex-1 flex flex-col items-start">
              <h3 className="text-lg font-semibold text-white">Strength</h3>
              <p className={`text-sm flex-1 ${muted}`}>{exerciseCount ? `${exerciseCount} move${exerciseCount === 1 ? '' : 's'} in today's workout` : "Today's workout is empty"}</p>
              <button type="button" className={ghost} onClick={exerciseCount && onWorkout ? onWorkout : onFitness}>
                {exerciseCount && onWorkout ? 'Open workout' : 'Find exercises'}
              </button>
            </div>
          </article>
          <article className={tile}>
            <img src="/holistic/nadi-shodhana.jpg" alt="" className="h-32 w-full object-cover" loading="lazy" />
            <div className="p-4 space-y-2 flex-1 flex flex-col items-start">
              <h3 className="text-lg font-semibold text-white flex items-center gap-2"><Wind size={17} /> Breathe</h3>
              <p className={`text-sm flex-1 ${muted}`}>Box breathing, 4-4-4-4. Sit down, and stop if you feel dizzy.</p>
              <button type="button" className={ghost} onClick={onBreathe}>Start</button>
            </div>
          </article>
          {herb && (
            <article className={tile}>
              <img src={herb.imageUrl} alt="" className="h-32 w-full object-cover" loading="lazy" />
              <div className="p-4 space-y-2 flex-1 flex flex-col items-start">
                <h3 className="text-lg font-semibold text-white">{herb.name}</h3>
                <p className={`text-sm flex-1 ${muted}`}>{herb.primaryActions.slice(0, 3).join(' · ')}. Used in {herb.traditions.join(', ')}.</p>
                <button type="button" className={ghost} onClick={() => onHerb(herb.id)}>Benefits and cautions</button>
              </div>
            </article>
          )}
          {onMarket && (
            <article className={tile}>
              <div className="h-32 grid place-items-center bg-gradient-to-br from-emerald-800/70 to-teal-900/60">
                <Sprout size={40} className="text-emerald-200" />
              </div>
              <div className="p-4 space-y-2 flex-1 flex flex-col items-start">
                <h3 className="text-lg font-semibold text-white">Local Market</h3>
                <p className={`text-sm flex-1 ${muted}`}>Farms, butchers, dairies, fresh seafood &amp; herb nurseries — order ahead for local pickup.</p>
                <button type="button" className={ghost} onClick={onMarket}>Browse market</button>
              </div>
            </article>
          )}
        </div>
      </section>

      <section className={`${card} p-5 space-y-4`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold text-white">General guides</h2>
          <p className={`text-xs ${muted}`}>For healthy adults, not personal advice. Your doctor may set different ones.</p>
        </div>
        <dl className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]">
          {GUIDES.map(g => (
            <div key={g.label} className="rounded-2xl bg-white/[0.04] px-4 py-3">
              <dt className={`text-xs ${muted}`}>{g.label}</dt>
              <dd className="text-lg font-semibold text-white">{g.value}</dd>
              <dd className={`text-xs ${muted}`}>{g.more}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
};
