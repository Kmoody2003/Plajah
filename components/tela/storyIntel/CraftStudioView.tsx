// components/tela/storyIntel/CraftStudioView.tsx
//
// Active Cross-Medium Story Craft & Discovery + Stunt & Action Council view inside Tela's
// Story Intelligence workspace. Story Intelligence runs across Games, Fabula Edit, Comics,
// Scripts, and Plajah Worlds — helping creators craft and discover stories along the way,
// not only analyze finished uploads.

import React, { useState } from 'react';
import { Compass, Copy, Flame, Gamepad2, Globe2, Loader2, Sparkles, Swords } from 'lucide-react';
import { craftCrossMedium, craftDiscover } from '../../../services/storyIntel/api';
import {
  deterministicCrossMediumAdaptation,
  deterministicStoryDiscovery,
  type CraftMedium,
  type CrossMediumAdaptationResult,
  type StoryCraftContext,
  type StoryDiscoveryResult,
} from '../../../services/storyIntel/storyCraft';
import {
  ACTION_COUNCIL_SEATS,
  ACTION_STYLES,
  buildDeterministicActionSequence,
  type ActionSequenceBlueprint,
  type ActionStyle,
} from '../../../services/actionCouncil';
import { ruleSentence } from '../../../services/gamestudio/rules';
import type { IntelSourceView } from '../../../services/storyIntel/sources';

const MEDIUMS: Array<{ id: CraftMedium; label: string }> = [
  { id: 'hybrid', label: 'Cross-Medium (All)' },
  { id: 'game', label: 'Plajah Game' },
  { id: 'fabula', label: 'Fabula Edit / Film' },
  { id: 'comic', label: 'Comic / Graphic Novel' },
  { id: 'world', label: 'Plajah World Canon' },
];

export default function CraftStudioView({
  sources,
  notify,
}: {
  sources: IntelSourceView[];
  notify: (text: string, bad?: boolean) => void;
}) {
  const [medium, setMedium] = useState<CraftMedium>('hybrid');
  const [title, setTitle] = useState(sources[0]?.title || '');
  const [premise, setPremise] = useState('');
  const [castLine, setCastLine] = useState('');
  const [placesLine, setPlacesLine] = useState('');
  const [ask, setAsk] = useState('');
  const [actionStyle, setActionStyle] = useState<ActionStyle>('boss_encounter');
  const [busy, setBusy] = useState('');
  const [discovery, setDiscovery] = useState<StoryDiscoveryResult | null>(null);
  const [crossMedium, setCrossMedium] = useState<CrossMediumAdaptationResult | null>(null);
  const [actionSeq, setActionSeq] = useState<ActionSequenceBlueprint | null>(null);

  const seedFromSource = (src: IntelSourceView) => {
    setTitle(src.title);
    setMedium(src.kind === 'game' ? 'game' : src.kind === 'film' ? 'fabula' : 'hybrid');
    const chars = src.findings.filter((f) => f.kind === 'character').map((f) => f.title).slice(0, 6);
    const locs = src.findings.filter((f) => f.kind === 'lore' && f.loreType === 'LOCATION').map((f) => f.title).slice(0, 5);
    setCastLine(chars.join(', '));
    setPlacesLine(locs.join(', '));
    setPremise(`Continuing and deepening the story of "${src.title}" across mediums.`);
    notify(`Loaded "${src.title}" (${chars.length} characters, ${locs.length} places) into Craft & Discover.`);
  };

  const buildContext = (): StoryCraftContext => {
    const cleanTitle = title.trim() || 'Untitled Living Story';
    const characters = castLine
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name, i) => ({ id: `c-${i + 1}`, name, role: i === 0 ? 'hero' : i === 1 ? 'rival' : 'ally' }));
    const places = placesLine
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name, i) => ({ id: `p-${i + 1}`, name }));
    return {
      medium,
      title: cleanTitle,
      premise: premise.trim() || `An evolving ${medium} story centered on ${cleanTitle}.`,
      characters,
      places,
      beats: [{ id: 'beat-1', title: 'Current Focus Beat', summary: premise.trim() || cleanTitle, intensity: 4 }],
      creatorAsk: ask.trim() || undefined,
    };
  };

  const runDiscover = async () => {
    const ctx = buildContext();
    setBusy('Story Intelligence is discovering story layers & character arcs…');
    try {
      const res = await craftDiscover(ctx).catch(() => null);
      setDiscovery(res?.discovery ?? deterministicStoryDiscovery(ctx));
    } finally {
      setBusy('');
    }
  };

  const runCrossMedium = async () => {
    const ctx = buildContext();
    setBusy('Building cross-medium adaptation (Game · Fabula Edit · Comic · World)…');
    try {
      const res = await craftCrossMedium(ctx).catch(() => null);
      setCrossMedium(res?.adaptation ?? deterministicCrossMediumAdaptation(ctx));
    } finally {
      setBusy('');
    }
  };

  const runActionCouncil = () => {
    const ctx = buildContext();
    const bp = buildDeterministicActionSequence({
      medium: medium === 'game' ? 'game' : medium === 'fabula' ? 'fabula' : 'hybrid',
      title: `${ctx.title} — Action Sequence`,
      location: ctx.places[0]?.name || 'Key Set Piece Arena',
      premise: ctx.premise || ctx.title,
      actionStyle,
      participants: ctx.characters.map((c, i) => ({
        id: c.id,
        name: c.name,
        role: i === 0 ? 'protagonist' : i === 1 ? 'antagonist' : 'ally',
      })),
      environmentHazards: ctx.places[0] ? [`shifting geometry of ${ctx.places[0].name}`] : ['collapsing environment'],
      keyProps: ['the personal relic at stake'],
      emotionalStake: ask.trim() || `What permanently changes between the characters inside ${ctx.title}`,
      interactive: medium === 'game' || medium === 'hybrid',
      storyContext: { projectTitle: ctx.title, logline: ctx.premise },
    });
    setActionSeq(bp);
    notify(`Stunt & Action Council choreographed "${bp.title}" (${bp.beats.length} beats).`);
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(label);
    } catch {
      notify('Could not copy to clipboard.', true);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-3 sm:px-6 py-5">
      <div className="max-w-5xl mx-auto grid gap-4">
        <section className="p-4 rounded-2xl border border-white/10 bg-white/[.03] grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Compass size={16} className="text-[#b9a4ff]" />
            <h2 className="text-[16px] font-bold flex-1">Craft, Discover &amp; Choreograph Across Mediums</h2>
            <span className="text-[11px] uppercase tracking-[.08em] px-2 py-0.5 rounded-full bg-[#7c5cff]/20 text-[#d8c9ff] font-semibold">
              Games · Fabula · Comics · Worlds
            </span>
          </div>
          <p className="text-[12.5px] text-white/65">
            Story Intelligence doesn’t wait until a project is finished. Shape a living story seed here — or pull from any read game, film, video, or album — to discover character depth, bridge across Plajah mediums, and convene the Stunt &amp; Action Council.
          </p>

          {sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] uppercase tracking-[.08em] text-white/45 font-semibold mr-1">Pull from reading:</span>
              {sources.slice(0, 6).map((s) => (
                <button
                  key={`${s.kind}:${s.id}`}
                  onClick={() => seedFromSource(s)}
                  className="h-7 px-2.5 rounded-full text-[11.5px] bg-white/[.06] hover:bg-white/15 border border-white/10 text-white/80"
                >
                  {s.kind === 'game' ? '🎮 ' : ''}{s.title}
                </button>
              ))}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-2.5">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Story / Game / Film title…"
              className="h-9 rounded-lg bg-white/[.06] border border-white/15 px-3 text-[13px]"
            />
            <select
              value={medium}
              onChange={(e) => setMedium(e.target.value as CraftMedium)}
              className="h-9 rounded-lg bg-white/[.08] border border-white/15 px-3 text-[13px]"
            >
              {MEDIUMS.map((m) => (
                <option key={m.id} value={m.id} className="bg-[#16151d]">
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <textarea
            value={premise}
            onChange={(e) => setPremise(e.target.value)}
            rows={3}
            placeholder="Describe where the story is right now — a premise, a level conflict, a scene you want to deepen, or a character dilemma…"
            className="rounded-lg bg-white/[.06] border border-white/15 px-3 py-2 text-[13px]"
          />

          <div className="grid sm:grid-cols-2 gap-2.5">
            <input
              value={castLine}
              onChange={(e) => setCastLine(e.target.value)}
              placeholder="Characters (comma-separated, e.g. Jack Thorne, Elise, Vesper)"
              className="h-9 rounded-lg bg-white/[.06] border border-white/15 px-3 text-[12.5px]"
            />
            <input
              value={placesLine}
              onChange={(e) => setPlacesLine(e.target.value)}
              placeholder="Key locations (comma-separated, e.g. Ashmoor Bell Tower, Hollow Pines)"
              className="h-9 rounded-lg bg-white/[.06] border border-white/15 px-3 text-[12.5px]"
            />
          </div>

          <div className="grid sm:grid-cols-[1fr_200px] gap-2.5">
            <input
              value={ask}
              onChange={(e) => setAsk(e.target.value)}
              placeholder="Optional question for Story Intelligence or emotional stake for the Action Council…"
              className="h-9 rounded-lg bg-white/[.06] border border-white/15 px-3 text-[12.5px]"
            />
            <select
              value={actionStyle}
              onChange={(e) => setActionStyle(e.target.value as ActionStyle)}
              className="h-9 rounded-lg bg-white/[.08] border border-white/15 px-2.5 text-[12.5px]"
            >
              {ACTION_STYLES.map((st) => (
                <option key={st} value={st} className="bg-[#16151d]">
                  Action: {st.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              disabled={!!busy}
              onClick={() => void runDiscover()}
              className="h-9 px-3.5 rounded-lg text-[12.5px] font-bold inline-flex items-center gap-1.5 bg-[#7c5cff] hover:brightness-110 disabled:opacity-40"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              Discover Story Layers
            </button>
            <button
              disabled={!!busy}
              onClick={() => void runCrossMedium()}
              className="h-9 px-3.5 rounded-lg text-[12.5px] font-semibold inline-flex items-center gap-1.5 bg-white/[.08] hover:bg-white/15 border border-white/15 disabled:opacity-40"
            >
              <Globe2 size={13} />
              Bridge Across Mediums
            </button>
            <button
              disabled={!!busy}
              onClick={runActionCouncil}
              className="h-9 px-3.5 rounded-lg text-[12.5px] font-bold inline-flex items-center gap-1.5 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-100 disabled:opacity-40"
            >
              <Swords size={13} />
              Convene Stunt &amp; Action Council
            </button>
          </div>
          {busy && <p className="text-[12px] text-[#b9a4ff]">{busy}</p>}
        </section>

        {discovery && (
          <section className="p-4 rounded-2xl border border-[#7c5cff]/35 bg-[#7c5cff]/[0.06] grid gap-3">
            <h3 className="text-[14px] font-bold flex items-center gap-2"><Sparkles size={14} className="text-[#b9a4ff]" />Story Discovery</h3>
            <p className="text-[13.5px] text-white/90">{discovery.northStar}</p>
            <div className="grid md:grid-cols-2 gap-2.5">
              {discovery.threads.map((th) => (
                <article key={th.id} className="p-3 rounded-xl bg-black/25 border border-white/10 grid gap-1">
                  <span className="text-[10.5px] uppercase tracking-[.08em] font-bold text-[#c4b5fd]">{th.kind.replace(/_/g, ' ')}</span>
                  <h4 className="text-[13px] font-bold">{th.title}</h4>
                  <p className="text-[12.5px] text-white/80">{th.prompt}</p>
                  <p className="text-[12px] text-white/55">Payoff: {th.payoff}</p>
                </article>
              ))}
            </div>
            {discovery.nextQuestions.length > 0 && (
              <div className="text-[12px] text-amber-100/90 bg-amber-500/10 border border-amber-400/20 rounded-lg px-3 py-2">
                <b>Next craft questions:</b> {discovery.nextQuestions.join(' · ')}
              </div>
            )}
          </section>
        )}

        {crossMedium && (
          <section className="p-4 rounded-2xl border border-sky-400/30 bg-sky-500/[0.06] grid gap-3">
            <h3 className="text-[14px] font-bold flex items-center gap-2"><Globe2 size={14} className="text-sky-300" />Cross-Medium Story Architecture</h3>
            <p className="text-[13px] text-white/85">{crossMedium.coreThesis}</p>
            <div className="grid md:grid-cols-2 gap-2.5 text-[12.5px]">
              <div className="p-3 rounded-xl bg-black/25 border border-white/10">
                <div className="font-bold text-sky-300 mb-1 flex items-center gap-1.5"><Gamepad2 size={13} />Game</div>
                <p className="text-white/80">{crossMedium.adaptations.game.playableLoop}</p>
                <p className="text-white/60 mt-1">{crossMedium.adaptations.game.setPieceHook}</p>
              </div>
              <div className="p-3 rounded-xl bg-black/25 border border-white/10">
                <div className="font-bold text-purple-300 mb-1">Fabula Edit / Film</div>
                <p className="text-white/80">{crossMedium.adaptations.fabula.sceneSlugline} — {crossMedium.adaptations.fabula.visualGrammar}</p>
                <p className="text-white/60 mt-1">{crossMedium.adaptations.fabula.openingShotPrompt}</p>
              </div>
              <div className="p-3 rounded-xl bg-black/25 border border-white/10">
                <div className="font-bold text-amber-300 mb-1">Comic / Graphic Novel</div>
                <p className="text-white/80">{crossMedium.adaptations.comic.pageArchetype}</p>
                <p className="text-white/60 mt-1">{crossMedium.adaptations.comic.splashMoment}</p>
              </div>
              <div className="p-3 rounded-xl bg-black/25 border border-white/10">
                <div className="font-bold text-emerald-300 mb-1">Plajah World Canon</div>
                <p className="text-white/80">{crossMedium.adaptations.world.timelineEvent}</p>
                <p className="text-white/60 mt-1">{crossMedium.adaptations.world.loreHooks.join(' · ')}</p>
              </div>
            </div>
          </section>
        )}

        {actionSeq && (
          <section className="p-4 rounded-2xl border border-rose-400/35 bg-rose-500/[0.06] grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Flame size={15} className="text-rose-300" />
              <h3 className="text-[14px] font-bold flex-1">{actionSeq.title}</h3>
              <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-200">
                Lead: {ACTION_COUNCIL_SEATS[actionSeq.deliberation.lead]?.epithet}
              </span>
            </div>
            <p className="text-[13px] text-white/90">{actionSeq.storyFleshOut.dramaticQuestion}</p>
            <p className="text-[12px] text-white/65">{actionSeq.deliberation.synthesis}</p>
            <div className="grid gap-2">
              {actionSeq.beats.map((b) => (
                <div key={b.id} className="p-3 rounded-xl bg-black/25 border border-white/10 grid gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200">{b.slug} · {b.phase}</span>
                    <b className="text-[13px] flex-1">{b.title}</b>
                    <span className="text-[11.5px] text-white/50">{b.camera.framing} · {b.camera.lens} · {b.durationSec}s</span>
                    <button onClick={() => void copy(b.fabulaPrompts.videoPrompt, `Copied ${b.slug} Fabula prompt.`)} className="text-[11px] text-sky-300 hover:underline inline-flex items-center gap-1">
                      <Copy size={11} />Copy Prompt
                    </button>
                  </div>
                  <p className="text-[12.5px] text-white/85">{b.choreography}</p>
                  <p className="text-[12px] text-purple-200">Character &amp; story layer: {b.characterLayer}</p>
                </div>
              ))}
            </div>
            {actionSeq.interactiveProgram && (
              <div className="p-3 rounded-xl bg-black/30 border border-sky-400/25 grid gap-1.5">
                <div className="flex items-center justify-between">
                  <b className="text-[12.5px] text-sky-300">Interactive Set-Piece Logic</b>
                  <button onClick={() => void copy(actionSeq.interactiveProgram!.playkitScript, 'Copied Playkit TS controller.')} className="text-[11.5px] text-sky-300 hover:underline inline-flex items-center gap-1">
                    <Copy size={11} />Copy Playkit TS
                  </button>
                </div>
                {actionSeq.interactiveProgram.rules.map((r) => (
                  <div key={r.id} className="text-[12px] text-white/75">• {ruleSentence(r)}</div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
