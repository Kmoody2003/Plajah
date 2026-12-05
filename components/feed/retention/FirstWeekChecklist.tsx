/**
 * FirstWeekChecklist — the newcomer quest card at the top of Plajah Social.
 *
 * Shows during a member's first week (from onboarding), one tap per quest into the part of Plajah it
 * teaches. Finishing every quest pays FIRST_WEEK_REWARD_POINTS once. Dismissable; nothing here blocks.
 * Logic lives in services/firstWeekQuests.ts.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Check, X, Sparkles, ChevronRight } from 'lucide-react';
import type { UserProfile } from '../../../types';
import { updateUserProfile } from '../../../services/backendService';
import { readOnboardingPicks } from '../../../services/onboardingPicks';
import {
  FIRST_WEEK_QUESTS, FIRST_WEEK_EVENT, FIRST_WEEK_REWARD_POINTS, type QuestId,
  readFirstWeek, questDone, questProgress, inFirstWeek, dismissFirstWeek,
} from '../../../services/firstWeekQuests';

interface Props {
  uid: string;
  profile: UserProfile | null;
  followCount: number;
  clubCount: number;
  onFindPeople: () => void;
  onCompose: () => void;
}

const REWARD_GUARD_KEY = 'plajah_first_week_rewarded_v1';
const nav = (target: string) => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target } }));

const FirstWeekChecklist: React.FC<Props> = ({ uid, profile, followCount, clubCount, onFindPeople, onCompose }) => {
  const [state, setState] = useState(readFirstWeek);
  useEffect(() => {
    const sync = () => setState(readFirstWeek());
    window.addEventListener(FIRST_WEEK_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(FIRST_WEEK_EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);

  const picks = useMemo(() => readOnboardingPicks(), []);
  const p = profile as (UserProfile & { createdAt?: unknown; firstWeekRewarded?: boolean }) | null;
  const startedAt = p?.onboardingStartTimestamp ?? picks?.at ?? (typeof p?.createdAt === 'number' ? p.createdAt : undefined);
  const facts = { followCount, clubCount };
  const progress = questProgress(state, facts);

  // Pay the completion bonus once (profile flag + device guard so a slow profile write can't double-pay).
  const rewarded = !!p?.firstWeekRewarded || (() => { try { return localStorage.getItem(REWARD_GUARD_KEY) === uid; } catch { return false; } })();
  useEffect(() => {
    if (!progress.complete || rewarded || !p) return;
    try { localStorage.setItem(REWARD_GUARD_KEY, uid); } catch { /* non-fatal */ }
    updateUserProfile(uid, { totalPoints: (p.totalPoints || 0) + FIRST_WEEK_REWARD_POINTS, firstWeekRewarded: true } as Partial<UserProfile>).catch(() => {});
  }, [progress.complete, rewarded, uid, p]);

  if (state.dismissed || !inFirstWeek(startedAt, Date.now())) return null;

  const go: Record<QuestId, () => void> = {
    follow: onFindPeople,
    listen: () => nav('MUSIC'),
    watch: () => nav('LIVE_HUB'),
    explore: () => nav(picks?.homes[0] || 'DASHBOARD'),
    club: () => nav('CLUBS'),
    post: onCompose,
  };
  const pct = Math.round((progress.done / progress.total) * 100);

  return (
    <section className="relative overflow-hidden rounded-3xl border p-4" style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)', boxShadow: 'var(--pj-elev-1)' }}>
      <div className="absolute inset-x-0 top-0 h-[2px] bg-white/5" aria-hidden>
        <div className="h-full bg-gradient-to-r from-[#6B0099] via-[#D40055] to-[#FF8C00] transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <header className="flex items-center gap-2 mb-3">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FF8C00]/15 text-[#FF8C00]"><Sparkles size={14} /></span>
        <div className="min-w-0 mr-auto">
          <p className="text-[10px] font-black uppercase tracking-[0.25em] text-white/50">Your first week</p>
          <p className="text-sm font-bold text-white">
            {progress.complete ? `All done — +${FIRST_WEEK_REWARD_POINTS} points` : `${progress.done} of ${progress.total} · +${FIRST_WEEK_REWARD_POINTS} points when you finish`}
          </p>
        </div>
        <button onClick={dismissFirstWeek} aria-label="Hide checklist" title="Hide checklist" className="p-1.5 rounded-full text-white/35 hover:text-white hover:bg-white/10"><X size={14} /></button>
      </header>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {FIRST_WEEK_QUESTS.map(q => {
          const done = questDone(q.id, state, facts);
          return (
            <li key={q.id}>
              <button
                onClick={go[q.id]}
                disabled={done}
                className={`w-full flex items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors ${done ? 'opacity-55' : 'hover:bg-white/[0.06]'}`}
              >
                <span className={`w-5 h-5 shrink-0 rounded-full border flex items-center justify-center ${done ? 'bg-[#FF8C00] border-[#FF8C00] text-black' : 'border-white/25 text-transparent'}`}><Check size={12} /></span>
                <span className="min-w-0 mr-auto">
                  <span className={`block text-[13px] font-bold text-white truncate ${done ? 'line-through decoration-white/40' : ''}`}>{q.label}</span>
                  <span className="block text-[11px] text-white/45 truncate">{q.hint}</span>
                </span>
                {!done && <ChevronRight size={14} className="text-white/30 shrink-0" />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default FirstWeekChecklist;
