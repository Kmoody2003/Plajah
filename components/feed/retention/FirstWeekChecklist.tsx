/**
 * FirstWeekChecklist — the newcomer quest card at the top of Plajah Social.
 *
 * Shows during a member's first week (from onboarding), one tap per quest into the part of Plajah it
 * teaches. Progress comes from the account (routes/firstWeek.ts), so it's the same on every device;
 * the device copy just makes ticks appear instantly. Finishing asks the SERVER to verify and pay
 * FIRST_WEEK_REWARD_POINTS once — the client never writes points. Dismissable; nothing here blocks.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, X, Sparkles, ChevronRight } from 'lucide-react';
import type { UserProfile } from '../../../types';
import { readOnboardingPicks } from '../../../services/onboardingPicks';
import {
  FIRST_WEEK_QUESTS, FIRST_WEEK_EVENT, FIRST_WEEK_REWARD_POINTS, CLIENT_REPORTED_QUESTS, type QuestId,
  readFirstWeek, questDone, questProgress, inFirstWeek, dismissFirstWeek, mergeServerMarks,
} from '../../../services/firstWeekQuests';
import { fetchFirstWeek, reportQuest, claimFirstWeek, type FirstWeekServerState } from '../../../services/firstWeekApi';

interface Props {
  uid: string;
  profile: UserProfile | null;
  followCount: number;
  clubCount: number;
  onFindPeople: () => void;
  onCompose: () => void;
}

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
  const p = profile as (UserProfile & { createdAt?: unknown }) | null;
  const startedAt = p?.onboardingStartTimestamp ?? picks?.at ?? (typeof p?.createdAt === 'number' ? p.createdAt : undefined);
  const active = !state.dismissed && inFirstWeek(startedAt, Date.now());

  // The account's view of the checklist. Loaded once per member; re-read after a claim.
  const [server, setServer] = useState<FirstWeekServerState | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    fetchFirstWeek().then(async st => {
      if (!alive) return;
      mergeServerMarks(st.marks);
      // Device marks the account hasn't seen (made offline, or before sign-in) — send them up now.
      const local = readFirstWeek().done;
      const unsent = CLIENT_REPORTED_QUESTS.filter(q => local[q] && !st.marks[q]);
      if (unsent.length) {
        await Promise.all(unsent.map(q => reportQuest(q).catch(() => {})));
        st = { ...st, marks: { ...st.marks, ...Object.fromEntries(unsent.map(q => [q, local[q]])) } };
      }
      if (alive) setServer(st);
    }).catch(() => { /* offline / signed out: the device copy still drives the UI */ });
    return () => { alive = false; };
  }, [uid, active]);

  // Live counts from the feed, or the server's verified facts — whichever is further along.
  const facts = {
    followCount: Math.max(followCount, server?.verified.follow ? 5 : 0),
    clubCount: Math.max(clubCount, server?.verified.club ? 1 : 0),
  };
  const merged = useMemo(() => ({
    ...state,
    done: { ...state.done, ...(server?.marks ?? {}), ...(server?.verified.post ? { post: state.done.post || 1 } : {}) },
  }), [state, server]);
  const progress = questProgress(merged, facts);
  const rewarded = !!server?.rewarded;

  // All ticked → ask the server to verify and pay. It re-checks everything itself and pays at most once.
  const claimedRef = useRef(false);
  useEffect(() => {
    if (!active || !progress.complete || rewarded || claimedRef.current) return;
    claimedRef.current = true;
    claimFirstWeek()
      .then(r => { if (r.rewarded) setServer(s => (s ? { ...s, rewarded: true } : s)); })
      // Not verifiable yet (e.g. a post still indexing): allow another try on the next change.
      .catch(() => { claimedRef.current = false; });
  }, [active, progress.complete, rewarded]);

  if (!active) return null;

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
            {rewarded ? `All done — +${FIRST_WEEK_REWARD_POINTS} points added`
              : progress.complete ? 'All done — adding your points…'
              : `${progress.done} of ${progress.total} · +${FIRST_WEEK_REWARD_POINTS} points when you finish`}
          </p>
        </div>
        <button onClick={dismissFirstWeek} aria-label="Hide checklist" title="Hide checklist" className="p-1.5 rounded-full text-white/35 hover:text-white hover:bg-white/10"><X size={14} /></button>
      </header>
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {FIRST_WEEK_QUESTS.map(q => {
          const done = questDone(q.id, merged, facts);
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
