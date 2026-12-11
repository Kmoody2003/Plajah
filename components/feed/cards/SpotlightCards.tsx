/**
 * Plajah spotlight cards: the timeline cards from across Plajah (services/feedSpotlightCore.ts).
 *
 * Visual cards (game, playlist, Reello, Cinema, Lorea, museum) lead with full-bleed art; the interactive ones
 * (Conservatory ear game, factoid, museum "look closer") do something right in the feed before they send you on.
 * Routing is the caller's: every primary button calls onOpen(item) — see FeedView.openFeedCard.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Gamepad2, Play, AlertTriangle, ListMusic, Clapperboard, BookOpen, GraduationCap, Sparkles, Landmark,
  Music4, Lightbulb, X, Check, RotateCcw, Eye, Headphones, FlaskConical,
} from 'lucide-react';
import FeedCardFrame from './FeedCardFrame';
import type {
  FeedCardItem, GameSpotlightData, ChoraPlaylistData, NewVideoData, CinemaPickData, LoreaReadData, TeachInviteData,
  SneakPeekData, MuseumPieceData, ConservatoryEarData, FactoidData,
} from '../../../services/feedCardsCore';
import { EDU_FACTOIDS } from '../../../data/eduFactoids';
import { midiToHz } from '../../../services/feedSpotlightCore';

interface P<D> {
  item: Extract<FeedCardItem, { data: D }>;
  onOpen: (item: FeedCardItem) => void;
  onDismiss?: (item: FeedCardItem) => void;
}

const kickerCls = 'text-[10px] font-black uppercase tracking-[0.18em]';

/** Full-bleed hero card: art on top fading into the body, one gradient CTA. */
const HeroCard: React.FC<{
  art?: string; artFocus?: string; tint?: string; aspect?: string;
  icon: React.ReactNode; kicker: string; badge?: React.ReactNode;
  cta: string; ctaIcon?: React.ReactNode; onOpen: () => void; onDismiss?: () => void;
  overlay?: React.ReactNode; children: React.ReactNode; secondary?: React.ReactNode;
}> = ({ art, artFocus, tint, aspect = '16 / 9', icon, kicker, badge, cta, ctaIcon, onOpen, onDismiss, overlay, children, secondary }) => {
  const [broken, setBroken] = useState(false);
  return (
    <article className="group relative overflow-hidden rounded-3xl border"
      style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)', boxShadow: 'var(--pj-elev-1)' }}>
      <button type="button" onClick={onOpen} className="relative block w-full overflow-hidden text-left" style={{ aspectRatio: aspect, background: tint ?? 'var(--pj-glass-2)' }} aria-label={cta}>
        {art && !broken && (
          <img src={art} alt="" loading="lazy" onError={() => setBroken(true)}
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
            style={{ objectPosition: artFocus }} />
        )}
        {(!art || broken) && <span className="absolute inset-0" style={{ background: 'var(--pj-grad-brand)', opacity: 0.55 }} aria-hidden />}
        <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/10" aria-hidden />
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-white backdrop-blur-md">
          {icon}<span className={kickerCls}>{kicker}</span>
        </span>
        {badge && <span className="absolute right-3 top-3">{badge}</span>}
        {overlay}
      </button>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={`Hide ${kicker} cards`}
          className="absolute right-3 top-3 z-10 hidden rounded-full bg-black/55 p-1 text-white/70 backdrop-blur-md hover:text-white group-hover:block">
          <X size={14} />
        </button>
      )}
      <div className="p-4">
        {children}
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onOpen}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-full px-4 text-xs font-black uppercase tracking-widest text-white transition-transform active:scale-95"
            style={{ height: 'var(--pj-ctl-h-sm)', background: 'var(--pj-grad-ember)' }}>
            {ctaIcon}{cta}
          </button>
          {secondary}
        </div>
      </div>
    </article>
  );
};

const Title: React.FC<{ children: React.ReactNode; big?: boolean }> = ({ children, big }) => (
  <p className={`line-clamp-2 font-black leading-tight ${big ? 'text-lg' : 'text-base'}`} style={{ color: 'var(--text-main, inherit)' }}>{children}</p>
);
const Meta: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="mt-1 line-clamp-1 text-xs opacity-60">{children}</p>;
const Body: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="mt-2 line-clamp-3 text-sm leading-snug opacity-80">{children}</p>;
const dot = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(' · ');

// ─── Game ────────────────────────────────────────────────────────────────────

export const GameSpotlightCard: React.FC<P<GameSpotlightData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  return (
    <HeroCard art={d.thumbnailUrl} icon={<Gamepad2 size={13} />} kicker="Plajah Games" cta="Play now" ctaIcon={<Play size={14} />}
      onOpen={() => onOpen(item)} onDismiss={onDismiss && (() => onDismiss(item))}
      badge={<span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/25 px-2 py-1 text-[9px] font-black uppercase tracking-widest text-amber-200 backdrop-blur-md">
        <AlertTriangle size={10} /> Early development</span>}
      overlay={<span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100" aria-hidden>
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 text-black shadow-2xl"><Play size={28} fill="currentColor" /></span>
      </span>}>
      <Title big>{d.title}</Title>
      <Meta>{dot(d.categoryLabel, d.playersLabel, d.duration)}</Meta>
      {(d.tagline || d.subtitle) && <Body>{d.tagline || d.subtitle}</Body>}
    </HeroCard>
  );
};

// ─── Chora playlist ──────────────────────────────────────────────────────────

export const ChoraPlaylistCard: React.FC<P<ChoraPlaylistData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  const isMoment = !d.playlistId;
  return (
    <HeroCard art={d.coverImage} artFocus={d.artFocus} tint={d.tint} aspect="21 / 10" icon={<ListMusic size={13} />}
      kicker={isMoment ? 'Chora · for right now' : 'Curated on Chora'} cta={isMoment ? 'Start listening' : 'Check it out'} ctaIcon={<Headphones size={14} />}
      onOpen={() => onOpen(item)} onDismiss={onDismiss && (() => onDismiss(item))}
      overlay={<span className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-3 text-white">
        <span className="min-w-0">
          <span className="block truncate text-xl font-black drop-shadow">{d.title}</span>
          <span className="block truncate text-xs opacity-80">{isMoment ? d.description : dot(`by ${d.curator}`, d.trackCount ? `${d.trackCount} songs` : undefined)}</span>
        </span>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-xl" style={{ background: 'var(--pj-grad-ember)' }}><Play size={18} fill="currentColor" /></span>
      </span>}>
      {d.description && !isMoment
        ? <p className="line-clamp-2 text-sm leading-snug opacity-75">{d.description}</p>
        : <p className="text-sm leading-snug opacity-75">A listening journey Chora builds for this moment, from Plajah artists first, then the wider world.</p>}
    </HeroCard>
  );
};

// ─── Reello ──────────────────────────────────────────────────────────────────

const mmss = (s?: number) => (s && s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');

export const ReelloPickCard: React.FC<P<NewVideoData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  return (
    <HeroCard art={d.thumbnailUrl} icon={<Play size={13} />} kicker="Fresh on Reello" cta="Watch" ctaIcon={<Play size={14} />}
      onOpen={() => onOpen(item)} onDismiss={onDismiss && (() => onDismiss(item))}
      badge={mmss(d.durationSec) ? <span className="rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-white">{mmss(d.durationSec)}</span> : undefined}
      overlay={<span className="absolute inset-0 flex items-center justify-center" aria-hidden>
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md transition-transform group-hover:scale-110"><Play size={24} fill="currentColor" /></span>
      </span>}>
      <Title>{d.title}</Title>
      {d.ownerName && <Meta>{d.ownerName}</Meta>}
    </HeroCard>
  );
};

// ─── Cinema ──────────────────────────────────────────────────────────────────

export const CinemaPickCard: React.FC<P<CinemaPickData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  return (
    <article className="group relative overflow-hidden rounded-3xl border" style={{ borderColor: 'var(--pj-border)', boxShadow: 'var(--pj-elev-1)', background: '#050505' }}>
      {d.thumbnailUrl && <img src={d.thumbnailUrl} alt="" aria-hidden loading="lazy" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-40 blur-2xl" />}
      <span className="absolute inset-0 bg-gradient-to-r from-black via-black/80 to-black/40" aria-hidden />
      <div className="relative flex gap-4 p-4 text-white">
        <button type="button" onClick={() => onOpen(item)} className="relative w-28 shrink-0 overflow-hidden rounded-xl shadow-2xl ring-1 ring-white/10" style={{ aspectRatio: '2 / 3' }} aria-label={`Watch ${d.title}`}>
          {d.thumbnailUrl ? <img src={d.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
            : <span className="absolute inset-0" style={{ background: 'var(--pj-grad-warm)' }} />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-amber-300"><Clapperboard size={13} /><span className={kickerCls}>Tonight on Cinema</span></span>
            {onDismiss && <button type="button" onClick={() => onDismiss(item)} aria-label="Hide Cinema picks" className="rounded-full p-1 opacity-50 hover:opacity-100"><X size={14} /></button>}
          </div>
          <p className="mt-2 line-clamp-2 text-lg font-black leading-tight">{d.title}</p>
          <p className="mt-1 text-xs text-white/60">{dot(d.year, d.genre, d.runtime)}</p>
          {d.director && <p className="text-xs text-white/60">Directed by {d.director}</p>}
          <p className="mt-2 line-clamp-3 text-sm leading-snug text-white/80">{d.description}</p>
          <button type="button" onClick={() => onOpen(item)}
            className="mt-3 inline-flex items-center gap-2 rounded-full bg-white px-4 text-xs font-black uppercase tracking-widest text-black transition-transform active:scale-95"
            style={{ height: 'var(--pj-ctl-h-sm)' }}><Play size={14} fill="currentColor" /> Watch free</button>
        </div>
      </div>
    </article>
  );
};

// ─── Lorea ───────────────────────────────────────────────────────────────────

export const LoreaReadCard: React.FC<P<LoreaReadData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  return (
    <FeedCardFrame icon={<BookOpen size={14} />} kicker="Suggested reading · Lorea" accent="purple" cta="Start reading"
      onOpen={() => onOpen(item)} onDismiss={onDismiss && (() => onDismiss(item))}>
      <div className="flex gap-4">
        <button type="button" onClick={() => onOpen(item)} className="relative w-24 shrink-0 overflow-hidden rounded-md shadow-xl transition-transform hover:-rotate-2 hover:scale-105" style={{ aspectRatio: '2 / 3', background: 'var(--pj-grad-brand)' }} aria-label={`Read ${d.title}`}>
          {d.coverImage && <img src={d.coverImage} alt="" loading="lazy" className="h-full w-full object-cover" />}
          <span className="absolute inset-y-0 left-0 w-1.5 bg-black/30" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <Title>{d.title}</Title>
          <Meta>{d.author}</Meta>
          {d.description && <Body>{d.description}</Body>}
        </div>
      </div>
    </FeedCardFrame>
  );
};

// ─── Teach ───────────────────────────────────────────────────────────────────

export const TeachInviteCard: React.FC<P<TeachInviteData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  return (
    <FeedCardFrame icon={<GraduationCap size={14} />} kicker="An invitation to teach" accent="cyan" cta="Build my course"
      onOpen={() => onOpen(item)} onDismiss={onDismiss && (() => onDismiss(item))}>
      <div className="flex items-center gap-4">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-4xl" style={{ background: 'var(--pj-cyan-soft)' }} aria-hidden>{d.emoji}</span>
        <div className="min-w-0">
          <Title>Teach {d.subject} on Plajah</Title>
          <p className="mt-1 text-sm leading-snug opacity-75">{d.pitch}</p>
        </div>
      </div>
    </FeedCardFrame>
  );
};

// ─── Sneak peek ──────────────────────────────────────────────────────────────

export const SneakPeekCard: React.FC<P<SneakPeekData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  return (
    <article className="relative overflow-hidden rounded-3xl border p-4" style={{ borderColor: 'var(--pj-border)', boxShadow: 'var(--pj-elev-1)', background: 'var(--pj-glass-1)' }}>
      <span className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full blur-3xl" style={{ background: d.tint }} aria-hidden />
      <span className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'repeating-linear-gradient(135deg, currentColor 0 1px, transparent 1px 12px)' }} aria-hidden />
      <header className="relative mb-3 flex items-center gap-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full" style={{ background: 'var(--pj-magenta-soft)', color: 'var(--pj-magenta)' }}><Sparkles size={14} /></span>
        <span className={kickerCls} style={{ color: 'var(--pj-magenta)' }}>Sneak peek · built in the open</span>
        {onDismiss && <button type="button" onClick={() => onDismiss(item)} aria-label="Hide sneak peeks" className="ml-auto rounded-full p-1 opacity-50 hover:opacity-100"><X size={14} /></button>}
      </header>
      <div className="relative flex items-start gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-3xl" style={{ background: 'var(--pj-glass-3)' }} aria-hidden>{d.emoji}</span>
        <div className="min-w-0">
          <Title>{d.title}</Title>
          <span className="mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold" style={{ borderColor: 'var(--pj-border)' }}>
            <FlaskConical size={10} /> {d.status}
          </span>
          <p className="mt-2 text-sm leading-snug opacity-80">{d.blurb}</p>
          <p className="mt-2 text-[11px] opacity-50">Still being built, so things may change or break. Tell us what you think.</p>
        </div>
      </div>
      <button type="button" onClick={() => onOpen(item)}
        className="relative mt-4 inline-flex w-full items-center justify-center rounded-full px-4 text-xs font-black uppercase tracking-widest text-white transition-transform active:scale-95"
        style={{ height: 'var(--pj-ctl-h-sm)', background: 'var(--pj-grad-ember)' }}>Try it</button>
    </article>
  );
};

// ─── Museum ──────────────────────────────────────────────────────────────────

export const MuseumPieceCard: React.FC<P<MuseumPieceData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  const [closer, setCloser] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <article className="relative overflow-hidden rounded-3xl border" style={{ borderColor: 'var(--pj-border)', boxShadow: 'var(--pj-elev-1)', background: '#0b0907' }}>
      <div className="relative flex items-center justify-center overflow-hidden px-6 pb-4 pt-12" style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(255,226,170,0.22), transparent 65%), #0b0907' }}>
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 text-amber-200/90"><Landmark size={13} /><span className={kickerCls}>From the museum · {d.theme}</span></span>
        {onDismiss && <button type="button" onClick={() => onDismiss(item)} aria-label="Hide museum pieces" className="absolute right-3 top-3 rounded-full p-1 text-white/50 hover:text-white"><X size={14} /></button>}
        <button type="button" onClick={() => setCloser(c => !c)} aria-label={closer ? 'Show the whole piece' : 'Look closer'}
          className="relative overflow-hidden rounded-sm shadow-[0_20px_50px_rgba(0,0,0,0.7)] ring-[6px] ring-[#2a2118]" style={{ cursor: closer ? 'zoom-out' : 'zoom-in' }}>
          <img src={closer ? d.imageUrl : d.thumbUrl} alt={d.title} loading="lazy" onError={() => setBroken(true)}
            className="block max-h-[340px] w-auto max-w-full object-contain transition-transform duration-700"
            style={{ transform: closer ? 'scale(1.9)' : 'scale(1)', transformOrigin: '50% 40%' }} />
        </button>
      </div>
      <div className="relative px-4 pb-4 pt-2 text-white">
        <div className="mx-auto max-w-md rounded-md border border-white/10 bg-white/[0.04] px-3 py-2 text-center">
          <p className="line-clamp-2 font-serif text-base font-semibold">{d.title}</p>
          <p className="text-xs text-white/60">{dot(d.culture, d.date)}</p>
          {d.medium && <p className="line-clamp-1 text-[11px] italic text-white/45">{d.medium}</p>}
          <p className="mt-1 text-[10px] uppercase tracking-widest text-white/35">{d.sourceLabel}</p>
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => setCloser(c => !c)}
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 px-4 text-xs font-black uppercase tracking-widest text-white/85 transition-transform active:scale-95"
            style={{ height: 'var(--pj-ctl-h-sm)' }}><Eye size={14} /> {closer ? 'Step back' : 'Look closer'}</button>
          <button type="button" onClick={() => onOpen(item)}
            className="inline-flex flex-1 items-center justify-center rounded-full px-4 text-xs font-black uppercase tracking-widest text-black transition-transform active:scale-95"
            style={{ height: 'var(--pj-ctl-h-sm)', background: 'linear-gradient(135deg,#ffe2aa,#d9a85b)' }}>Walk the gallery</button>
        </div>
      </div>
    </article>
  );
};

// ─── Conservatory ear game ───────────────────────────────────────────────────

let sharedCtx: AudioContext | null = null;
function playTwoNotes(rootMidi: number, semitones: number): void {
  try {
    const AC = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext | undefined;
    if (!AC) return;
    const ctx = sharedCtx ?? (sharedCtx = new AC());
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t0 = ctx.currentTime + 0.05;
    const note = (midi: number, at: number) => {
      const f = midiToHz(midi);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.22, at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, at + 1.1);
      g.connect(ctx.destination);
      // a soft piano-ish tone: fundamental + two quiet partials
      [[1, 1], [2, 0.35], [3, 0.12]].forEach(([mult, amp]) => {
        const o = ctx.createOscillator();
        const og = ctx.createGain();
        o.type = 'sine'; o.frequency.value = f * mult; og.gain.value = amp;
        o.connect(og); og.connect(g); o.start(at); o.stop(at + 1.2);
      });
    };
    note(rootMidi, t0);
    note(rootMidi + semitones, t0 + 0.7);
  } catch { /* no audio */ }
}

export const ConservatoryEarCard: React.FC<P<ConservatoryEarData>> = ({ item, onOpen, onDismiss }) => {
  const d = item.data;
  const [picked, setPicked] = useState<number | null>(null);
  const [played, setPlayed] = useState(false);
  const play = useCallback(() => { playTwoNotes(d.rootMidi, d.semitones); setPlayed(true); }, [d.rootMidi, d.semitones]);
  const right = picked === d.answer;
  return (
    <FeedCardFrame icon={<Music4 size={14} />} kicker="Conservatory · ear game" accent="lilac" cta="More ear training"
      onOpen={() => onOpen(item)} onDismiss={onDismiss && (() => onDismiss(item))}>
      <div className="flex items-center gap-4">
        <button type="button" onClick={play} aria-label="Play the two notes"
          className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white shadow-xl transition-transform active:scale-90"
          style={{ background: 'var(--pj-grad-brand)' }}>
          {!played && <span className="absolute inset-0 animate-ping rounded-full opacity-30" style={{ background: 'var(--pj-lilac)' }} aria-hidden />}
          <Play size={26} fill="currentColor" />
        </button>
        <div className="min-w-0">
          <Title>Name that interval</Title>
          <p className="mt-0.5 text-sm opacity-70">{played ? 'Two notes, one after the other. How far apart?' : 'Tap play to hear two notes.'}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {d.choices.map((c, i) => {
          const isAns = i === d.answer;
          const state = picked === null ? 'idle' : isAns ? 'right' : picked === i ? 'wrong' : 'dim';
          return (
            <button key={c} type="button" disabled={picked !== null || !played} onClick={() => setPicked(i)}
              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-2 text-xs font-bold transition-all disabled:cursor-default"
              style={{
                borderColor: state === 'right' ? 'var(--pj-success, #22c55e)' : state === 'wrong' ? 'var(--pj-danger)' : 'var(--pj-border)',
                background: state === 'right' ? 'rgba(34,197,94,0.15)' : state === 'wrong' ? 'rgba(239,68,68,0.12)' : 'var(--pj-glass-2)',
                opacity: state === 'dim' || (!played && picked === null) ? 0.5 : 1,
              }}>
              {state === 'right' && <Check size={13} />}{c}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <div className="mt-3 flex items-center justify-between gap-2 text-sm">
          <span className="font-bold">{right ? 'You have the ear for it.' : `It was a ${d.choices[d.answer]}.`}</span>
          <button type="button" onClick={() => { setPicked(null); play(); }} className="inline-flex items-center gap-1 text-xs font-bold opacity-70 hover:opacity-100"><RotateCcw size={12} /> Hear again</button>
        </div>
      )}
    </FeedCardFrame>
  );
};

// ─── Factoid ─────────────────────────────────────────────────────────────────

export const FactoidCard: React.FC<P<FactoidData>> = ({ item, onOpen, onDismiss }) => {
  const startIdx = Math.max(0, EDU_FACTOIDS.findIndex(f => f.id === item.data.factId));
  const [idx, setIdx] = useState(startIdx);
  const [flip, setFlip] = useState(false);
  const f = EDU_FACTOIDS[idx] ?? item.data;
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const next = () => {
    setFlip(true);
    timer.current = window.setTimeout(() => { setIdx(i => (i + 1) % EDU_FACTOIDS.length); setFlip(false); }, 220);
  };
  return (
    <FeedCardFrame icon={<Lightbulb size={14} />} kicker={`Did you know · ${f.subject}`} accent="orange" cta="Explore more on Learn"
      onOpen={() => onOpen(item)} onDismiss={onDismiss && (() => onDismiss(item))}>
      <div className="flex items-start gap-4 transition-all duration-200" style={{ opacity: flip ? 0 : 1, transform: flip ? 'translateY(6px)' : 'none' }}>
        <span className="text-5xl leading-none" aria-hidden>{f.emoji}</span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-snug">{f.text}</p>
          <p className="mt-2 text-[11px] opacity-50">{f.source}</p>
        </div>
      </div>
      <button type="button" onClick={next} className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold opacity-70 hover:opacity-100" style={{ color: 'var(--pj-orange)' }}>
        <Sparkles size={12} /> Tell me another
      </button>
    </FeedCardFrame>
  );
};
