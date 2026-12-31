/**
 * Onboarding — the short setup shown AFTER the Welcome Package letter on first login.
 *
 *   1. "What are you into?" — pick any number of mediums (multi-select, nothing preselected).
 *   2. "Find your people" — follow suggested people matched to those picks (only when a viewer
 *      profile is supplied). This is what makes the feed worth opening on day one.
 *   3. "Where things live" — the Homes & Studios map, with the member's picks highlighted.
 *
 * Every path ends on Plajah Social (FEED): a familiar feed that points into the rest of
 * Plajah, instead of the all-homes dashboard that new members found overwhelming. The
 * dashboard is still one tap away ("Show me everything" here, and Explore in the nav).
 * Deliberately skippable — nothing here is a wall.
 */
import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight, Music2, Clapperboard, BookOpen, GraduationCap, Trophy, Gamepad2,
  SlidersHorizontal, Film, Play, Scissors, PenTool, Compass, Check,
} from 'lucide-react';
import type { UserProfile } from '../types';
import OnboardingFollowStep from './discovery/OnboardingFollowStep';
import { saveOnboardingPicks } from '../services/onboardingPicks';

/** Where onboarding lands people: the social feed. */
export const ONBOARDING_LANDING_VIEW = 'FEED';
/** The escape hatch for people who want every home at once. */
export const ONBOARDING_EVERYTHING_VIEW = 'DASHBOARD';
import { CANVAS_BRAND, CANVAS_TAGLINE, MUSIC_ENGINE_BRAND } from '../services/tela/telaBrand';

export type StartScope = 'starter' | 'full';

interface OnboardingProps {
  /** Called when the user finishes (or skips): the AppView id to land on, and how much of Plajah to
   *  show at first ('starter' = the core spaces for the first week, 'full' = everything). */
  onDone: (homeView: string, scope: StartScope) => void;
  /** Optional: when given, adds the "Find your people" follow step as page two. */
  viewer?: UserProfile | null;
}

type Pick = {
  key: string; label: string; desc: string; icon: React.ComponentType<any>; color: string;
  /** The home this pick maps to (pinned/prioritised later). */
  home: string;
  /** Interest tags seeded into "Find your people" (must match OnboardingFollowStep's list). */
  interests: string[];
  /** The Homes & Studios row this pick highlights, if any. */
  medium?: string;
};

export const PICKS: Pick[] = [
  { key: 'music', label: 'Music', desc: `Listen on Chora, make it in ${MUSIC_ENGINE_BRAND}.`, icon: Music2, color: '#8B5CF6', home: 'MUSIC', interests: ['Music'], medium: 'Music' },
  { key: 'film', label: 'Film & Video', desc: 'Cinema, Reello shorts and the Fabula editor.', icon: Clapperboard, color: '#D40055', home: 'MOVIES_TV', interests: ['Film'], medium: 'Film · Video' },
  { key: 'books', label: 'Books & Writing', desc: `Read in Lorea, write in ${CANVAS_BRAND}.`, icon: BookOpen, color: '#FF9E2C', home: 'BOOKS', interests: ['Books'], medium: 'Books' },
  { key: 'learn', label: 'Learning', desc: 'Academia — courses, classrooms, science.', icon: GraduationCap, color: '#3FB98E', home: 'CLASSROOMS', interests: ['Learning', 'Science'], medium: 'Learn' },
  { key: 'sports', label: 'Sports', desc: 'Teams, scores and highlights.', icon: Trophy, color: '#2E7BFF', home: 'PLAJAH_SPORTS', interests: ['Sports'] },
  { key: 'games', label: 'Games', desc: 'Play right in the browser, with friends.', icon: Gamepad2, color: '#22D3AA', home: 'GAMES', interests: ['Gaming'] },
];

type App = { name: string; kind: 'Home' | 'Studio'; desc: string; icon: React.ComponentType<any>; color: string };
type Row = { medium: string; apps: App[] };

const ROWS: Row[] = [
  { medium: 'Music', apps: [
    { name: 'Chora', kind: 'Home', desc: 'Stream, release & build your music world.', icon: Music2, color: '#8B5CF6' },
    { name: MUSIC_ENGINE_BRAND, kind: 'Studio', desc: 'The full production room — beats, instruments, mixing.', icon: SlidersHorizontal, color: '#00DAF3' },
  ] },
  { medium: 'Film · Video', apps: [
    { name: 'Cinema', kind: 'Home', desc: 'Cinema-grade movies & series.', icon: Film, color: '#D40055' },
    { name: 'Reello', kind: 'Home', desc: 'Shorts, a channel, going live.', icon: Play, color: '#2E7BFF' },
    { name: 'Fabula', kind: 'Studio', desc: 'The AI film editor — cut, grade, finish.', icon: Scissors, color: '#FF4D8D' },
  ] },
  { medium: 'Books', apps: [
    { name: 'Lorea', kind: 'Home', desc: 'Read & publish novels, comics, manga.', icon: BookOpen, color: '#FF9E2C' },
    { name: CANVAS_BRAND, kind: 'Studio', desc: `${CANVAS_TAGLINE} Write, design, present and play in one place.`, icon: PenTool, color: '#22D3AA' },
  ] },
  { medium: 'Learn', apps: [
    { name: 'Academia', kind: 'Home', desc: 'Classrooms, courses & a learner record.', icon: GraduationCap, color: '#3FB98E' },
  ] },
];

const Onboarding: React.FC<OnboardingProps> = ({ onDone, viewer }) => {
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  const [scope, setScope] = useState<StartScope>('starter');
  const chosen = PICKS.filter(p => picks.includes(p.key));
  const chosenInterests = chosen.flatMap(p => p.interests);
  const chosenMediums = new Set(chosen.map(p => p.medium).filter(Boolean) as string[]);

  // Page order: picks → people (only with a viewer) → map. Map is always last.
  const PEOPLE = viewer ? 1 : -1;
  const MAP = viewer ? 2 : 1;
  const lastStep = MAP;

  const togglePick = (key: string) =>
    setPicks(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));

  const finish = (view: string = ONBOARDING_LANDING_VIEW, startScope: StartScope = scope) => {
    saveOnboardingPicks(chosen.map(p => p.key), chosen.map(p => p.home));
    onDone(view, startScope);
  };
  const next = () => (step < lastStep ? setStep(step + 1) : finish());

  // Picked mediums first on the map, so it reads as "here's where your stuff lives".
  const rows = [...ROWS].sort((a, b) => Number(chosenMediums.has(b.medium)) - Number(chosenMediums.has(a.medium)));

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className="fixed inset-0 z-[320] overflow-y-auto bg-black/95 backdrop-blur-2xl"
      style={{ backgroundImage: 'radial-gradient(ellipse at 82% -8%, rgba(212,0,85,0.18), transparent 55%), radial-gradient(ellipse at 4% 4%, rgba(107,0,153,0.22), transparent 60%)' }}
    >
      <div className="min-h-full max-w-4xl mx-auto px-5 py-8 pb-28 flex flex-col">
        {/* progress */}
        <div className="flex items-center gap-2 mb-8">
          <span className="text-[15px] font-black italic uppercase tracking-tight text-white mr-auto">Plajah</span>
          {Array.from({ length: lastStep + 1 }, (_, i) => i).map(i => (
            <span key={i} className={`h-1 rounded-full transition-all ${i <= step ? 'w-9 bg-gradient-to-r from-[#D40055] to-[#FF8C00]' : 'w-6 bg-white/15'}`} />
          ))}
        </div>

        {step === 0 ? (
          <>
            <div className="text-center max-w-xl mx-auto mb-8">
              <p className="text-[10px] font-black uppercase tracking-[0.4em] text-white/40 mb-3">Takes 20 seconds</p>
              <h1 className="text-4xl md:text-5xl font-black uppercase tracking-tighter text-white leading-[0.9]">
                What are you <span className="bg-gradient-to-r from-[#D40055] to-[#FF8C00] bg-clip-text text-transparent">into?</span>
              </h1>
              <p className="text-sm text-white/55 mt-4">Pick as many as you like. We'll build your feed around them — and you can roam anywhere the moment you're in.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {PICKS.map((p, i) => {
                const Icon = p.icon;
                const sel = picks.includes(p.key);
                return (
                  <motion.button
                    key={p.key}
                    initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.05 + i * 0.04 }}
                    onClick={() => togglePick(p.key)}
                    aria-pressed={sel}
                    className="relative text-left rounded-2xl p-5 border transition-all bg-white/[0.04] hover:bg-white/[0.07]"
                    style={sel ? { borderColor: 'transparent', boxShadow: `0 0 0 2px ${p.color}, 0 14px 34px -12px ${p.color}` } : { borderColor: 'rgba(255,255,255,0.1)' }}
                  >
                    <span className="absolute top-3 right-3 w-5 h-5 rounded-full border flex items-center justify-center transition-colors" style={sel ? { backgroundColor: p.color, borderColor: p.color, color: '#000' } : { borderColor: 'rgba(255,255,255,0.25)', color: 'transparent' }}><Check size={12} /></span>
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-3" style={{ backgroundColor: `${p.color}22`, border: `1px solid ${p.color}55` }}>
                      <Icon size={18} style={{ color: p.color }} />
                    </div>
                    <p className="text-base font-black text-white">{p.label}</p>
                    <p className="text-[12px] text-white/45 leading-snug mt-1">{p.desc}</p>
                  </motion.button>
                );
              })}
            </div>
            {/* How much at once: a calm first week, or everything from day one. */}
            <div className="mt-9">
              <p className="text-center text-[10px] font-black uppercase tracking-[0.4em] text-white/40 mb-3">How would you like to start?</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="How would you like to start?">
                {([
                  { k: 'starter' as const, label: 'Start simple', badge: 'Recommended', desc: 'A calm first week with the essentials: Social, Chora, Reello, Cinema, Lorea and Museion. More opens up on day 8.' },
                  { k: 'full' as const, label: 'Full Pro experience', desc: 'Everything from day one — every space, every studio and creator tool.' },
                ]).map(o => {
                  const sel = scope === o.k;
                  return (
                    <button key={o.k} role="radio" aria-checked={sel} onClick={() => setScope(o.k)} data-testid={`start-${o.k}`}
                      className="relative text-left rounded-2xl p-5 border transition-all bg-white/[0.04] hover:bg-white/[0.07]"
                      style={sel ? { borderColor: 'transparent', boxShadow: '0 0 0 2px #D0BCFF' } : { borderColor: 'rgba(255,255,255,0.1)' }}>
                      {o.badge && <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-[#D0BCFF] text-black text-[7px] font-black uppercase tracking-widest">{o.badge}</span>}
                      <p className="text-base font-black text-white">{o.label}</p>
                      <p className="text-[12px] text-white/50 leading-snug mt-1">{o.desc}</p>
                    </button>
                  );
                })}
              </div>
              <p className="text-center text-[11px] text-white/35 mt-3">You can change this any time, and “Show all of Plajah” is always one tap away.</p>
            </div>
            <button onClick={() => finish(ONBOARDING_EVERYTHING_VIEW, 'full')} className="mx-auto mt-6 text-[11px] font-bold uppercase tracking-widest text-white/40 hover:text-white transition-colors">
              Just show me everything →
            </button>
          </>
        ) : step === PEOPLE && viewer ? (
          <OnboardingFollowStep
            viewer={viewer}
            initialInterests={chosenInterests}
            skipInterests={chosenInterests.length > 0}
            onDone={next}
          />
        ) : (
          <>
            <div className="text-center max-w-2xl mx-auto mb-7">
              <p className="text-[10px] font-black uppercase tracking-[0.4em] text-white/40 mb-3">Where things live</p>
              <h1 className="text-3xl md:text-5xl font-black uppercase tracking-tighter text-white leading-[0.9]">
                Every craft gets a stage — <span className="bg-gradient-to-r from-[#D40055] to-[#FF8C00] bg-clip-text text-transparent">and a studio.</span>
              </h1>
              <p className="text-sm text-white/55 mt-4">You'll start in Social — your feed will point you to all of this as you go. Every home is one tap away under <span className="text-white font-bold">Front Row</span>.</p>
            </div>
            <div className="flex items-center justify-center gap-5 mb-5 text-[11px] font-bold uppercase tracking-widest text-white/45">
              <span className="inline-flex items-center gap-2"><i className="w-2.5 h-2.5 rounded-sm bg-white" /> Home · where it lives</span>
              <span className="inline-flex items-center gap-2"><i className="w-2.5 h-2.5 rounded-sm border border-dashed border-white/60" /> Studio · where it's made</span>
            </div>
            <div className="flex flex-col gap-3">
              {rows.map(row => {
                const mine = chosenMediums.has(row.medium);
                return (
                <div key={row.medium} className={`rounded-2xl border p-4 ${mine ? 'border-[#FF8C00]/50 bg-[#FF8C00]/[0.05]' : 'border-white/10 bg-white/[0.03]'}`}>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/50 mb-3 flex items-center gap-2">{row.medium}
                    {mine && <span className="px-1.5 py-0.5 rounded-full bg-[#FF8C00] text-black text-[8px] tracking-widest">Your pick</span>}
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {row.apps.map(a => {
                      const Icon = a.icon;
                      const studio = a.kind === 'Studio';
                      return (
                        <div key={a.name} className="flex-1 min-w-[200px] flex gap-3 items-start p-3 rounded-xl bg-white/[0.02] border border-white/10">
                          <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={studio ? { color: a.color, border: `1.5px dashed ${a.color}88` } : { backgroundColor: a.color, color: '#fff' }}>
                            <Icon size={17} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[14px] font-black text-white flex items-center gap-2">{a.name}
                              <span className="text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-full" style={studio ? { color: a.color, border: `1px solid ${a.color}66` } : { color: '#000', backgroundColor: a.color }}>{a.kind}</span>
                            </p>
                            <p className="text-[12px] text-white/45 leading-snug mt-0.5">{a.desc}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                );
              })}
            </div>
            <p className="text-center text-base font-black italic uppercase tracking-tight text-white mt-6">One identity carries all of it. <span className="bg-gradient-to-r from-[#6B0099] via-[#D40055] to-[#FF8C00] bg-clip-text text-transparent">Welcome to yours.</span></p>
          </>
        )}
      </div>

      {/* nav bar */}
      <div className="fixed inset-x-0 bottom-0 flex items-center justify-center gap-3 p-4" style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.85) 40%, transparent)' }}>
        {step === 0 ? (
          <button onClick={() => finish()} className="text-[11px] font-black uppercase tracking-widest text-white/40 hover:text-white transition-colors px-4 py-3.5">Skip</button>
        ) : (
          <button onClick={() => setStep(s => Math.max(0, s - 1))} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 py-3.5 text-[12px] font-black uppercase tracking-widest text-white hover:bg-white/10 transition-all"><span aria-hidden>←</span> Back</button>
        )}
        <button
          onClick={next}
          className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#6B0099] via-[#D40055] to-[#FF8C00] px-8 py-3.5 text-[12px] font-black uppercase tracking-widest text-white shadow-[0_10px_30px_-8px_rgba(212,0,85,0.6)] hover:scale-[1.03] active:scale-95 transition-all"
        >
          {step < lastStep ? <>{step === PEOPLE ? 'Not now' : 'Continue'} <ArrowRight size={15} /></> : <>Take me to my feed <Compass size={15} /></>}
        </button>
      </div>
    </motion.div>
  );
};

export default Onboarding;
