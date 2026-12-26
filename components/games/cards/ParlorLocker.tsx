// The Style locker: browse, preview and equip deck skins and table venues. Skins unlock with Parlor level and
// upgrade (Standard → Gilded → Living) as you win with them equipped. Everything is earned by playing.
import React, { useMemo, useState } from 'react';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import { DECK_SKINS, VENUES, TIER_NAME, TIER_WINS, XP, isUnlocked, levelProgress, tierOf, type DeckSkin, type SkinTier, type Venue } from '../../../services/gamerNet/cosmetics/catalog';
import { POOL_ITEMS, POOL_KINDS, blankPool, cleanPool, poolAsk, poolOwned, poolToward, poolWorn } from '../../../services/gamerNet/cosmetics/pool';
import { swatch } from '../../../services/gamerNet/cosmetics/poolSwatch';
import { equipPool, equipSkin, equipVenue, totalXp, useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import PlayingCard from './PlayingCard';
import { FeltTable, VenueBackdrop } from './VenueBackdrop';

type Tab = 'decks' | 'tables' | 'pool';
const FAN = ['AS', 'KH', 'QD', '7C'];

function DeckFan({ skin, tier }: { skin: DeckSkin; tier: SkinTier }) {
  return (
    <div className="relative mx-auto flex h-[8.4rem] w-[15rem] items-end justify-center">
      <div className="absolute left-1 top-1 rotate-[-10deg]"><PlayingCard c="AS" faceDown size="md" skin={skin} tier={tier} /></div>
      {FAN.map((c, i) => (
        <div key={c} className="relative -ml-7 first:ml-8" style={{ transform: `rotate(${(i - 1.5) * 9}deg) translateY(${Math.abs(i - 1.5) * 5}px)` }}>
          <PlayingCard c={c} size="md" skin={skin} tier={tier} />
        </div>
      ))}
    </div>
  );
}

/** Pool cues, cloths, ball sets and table woods: the same record the pool game reads. */
function PoolShelf({ raw }: { raw: unknown }) {
  const p = cleanPool(raw ?? blankPool()), worn = poolWorn(p);
  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4" data-testid="locker-pool">
      {POOL_KINDS.map(([kind, name]) => (
        <section key={kind}>
          <h3 className="mb-2 font-bold text-amber-100">{name}</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {POOL_ITEMS.filter(i => i.kind === kind).map(i => {
              const open = poolOwned(i, p); const on = worn[kind].id === i.id; const [have, need] = poolToward(i.need, p);
              return (
                <button key={i.id} type="button" aria-current={on || undefined} disabled={!open} onClick={() => equipPool(kind, i.id)} data-testid={`pool-${i.id}`}
                  className={`rounded-2xl border p-3 text-left ${on ? 'border-amber-300/60 bg-amber-400/10' : 'border-white/10 bg-white/[0.03] enabled:hover:bg-white/[0.07]'}`}>
                  <span className={`block max-w-[9rem] ${open ? '' : 'opacity-40'}`} dangerouslySetInnerHTML={{ __html: swatch(i) }} />
                  <span className="mt-1 block font-bold">{i.name}</span>
                  <span className="block text-xs text-white/65">{open ? i.about : `${poolAsk(i.need)}${need > 1 ? ` (${Math.min(have, need)} of ${need})` : ''}`}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function ParlorLocker({ onClose }: { onClose(): void }) {
  const look = useParlorLook();
  const xp = totalXp(look.state);
  const lp = levelProgress(xp);
  const [tab, setTab] = useState<Tab>('decks');
  const [sel, setSel] = useState<string>(look.skin.id);
  const [vsel, setVsel] = useState<string>(look.venue.id);
  const skin = DECK_SKINS.find(s => s.id === sel) ?? DECK_SKINS[0];
  const earned = tierOf(skin.id, look.state);
  const [previewTier, setPreviewTier] = useState<SkinTier | null>(null);
  const shownTier = previewTier ?? earned;
  const venue = VENUES.find(v => v.id === vsel) ?? VENUES[0];
  const wins = look.state.skinWins[skin.id] ?? 0;
  const nextTier = (earned < 3 ? (earned + 1) as SkinTier : null);

  const pickSkin = (s: DeckSkin) => { setSel(s.id); setPreviewTier(null); };

  return (
    <div className="fixed inset-0 z-[120] flex items-stretch justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Parlor style" data-testid="locker">
      <div className="relative flex h-full w-full max-w-4xl flex-col overflow-hidden border-amber-400/25 bg-[#07070c] text-white shadow-2xl sm:h-[min(94dvh,820px)] sm:rounded-3xl sm:border">
        <header className="flex items-center gap-3 border-b border-amber-400/20 bg-black/50 px-4 py-3">
          <Sparkles size={20} className="text-amber-300" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-amber-300/80">Grand Parlor · Style</div>
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-black">Parlor level {lp.level}</h2>
              <div className="hidden h-2 w-40 overflow-hidden rounded-full bg-white/10 sm:block" title={`${lp.into} / ${lp.need} XP`}>
                <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-400" style={{ width: `${Math.round((lp.into / lp.need) * 100)}%` }} />
              </div>
              <span className="hidden text-xs text-white/55 sm:inline">{lp.into}/{lp.need} XP</span>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Close" data-testid="locker-close"><X size={20} /></button>
        </header>
        <div className="flex gap-1 border-b border-white/10 px-3 pt-2">
          {(['decks', 'tables', 'pool'] as const).map(k => (
            <button key={k} type="button" onClick={() => setTab(k)} data-testid={`locker-tab-${k}`} className={`rounded-t-xl px-4 py-2 text-sm font-bold ${tab === k ? 'bg-amber-400/15 text-amber-100 shadow-[inset_0_-2px_0_#fbbf24]' : 'text-white/60 hover:text-white'}`}>
              {k === 'decks' ? 'Card decks' : k === 'tables' ? 'Tables' : 'Pool'}
            </button>
          ))}
          <span className="ml-auto self-center pb-1 text-[11px] text-white/45">Earn XP: play +{XP.play} · win +{XP.win} · lesson +{XP.lesson}</span>
        </div>

        {tab === 'pool' ? <PoolShelf raw={look.state.pool} /> : <div className="grid flex-1 overflow-hidden md:grid-cols-[1.25fr_1fr]">
          {/* stage */}
          <div className="relative min-h-[300px] overflow-hidden border-b border-white/10 md:border-b-0 md:border-r">
            <VenueBackdrop venue={tab === 'tables' ? venue : look.venue} />
            <div className="relative z-10 flex h-full flex-col items-center justify-center gap-4 p-5">
              {tab === 'decks' ? (
                <>
                  <FeltTable flat venue={look.venue} className="w-full max-w-sm"><div className="py-6"><DeckFan skin={skin} tier={shownTier} /></div></FeltTable>
                  <div className="max-w-sm rounded-2xl border border-white/10 bg-black/55 p-3 text-center backdrop-blur-md">
                    <div className="font-black text-amber-100">{skin.name} <span className="ml-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-200">{TIER_NAME[shownTier]}{previewTier && previewTier !== earned ? ' · preview' : ''}</span></div>
                    <p className="mt-1 text-xs text-white/70">{skin.story}</p>
                    <div className="mt-2 flex justify-center gap-1.5">
                      {([1, 2, 3] as SkinTier[]).map(t => (
                        <button key={t} type="button" onClick={() => setPreviewTier(t)} className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${shownTier === t ? 'border-amber-300 bg-amber-400/25 text-amber-50' : 'border-white/15 text-white/60 hover:text-white'}`}>
                          {earned >= t ? '' : '🔒 '}{TIER_NAME[t]}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <FeltTable flat venue={venue} className="w-full max-w-sm"><div className="flex h-36 items-center justify-center gap-2">{['KH', 'AS', 'QD'].map(c => <PlayingCard key={c} c={c} size="sm" />)}</div></FeltTable>
                  <div className="max-w-sm rounded-2xl border border-white/10 bg-black/55 p-3 text-center backdrop-blur-md">
                    <div className="font-black text-amber-100">{venue.name}</div>
                    <p className="mt-1 text-xs text-white/70">{venue.story}</p>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* list */}
          <div className="flex flex-col overflow-hidden">
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {tab === 'decks' ? DECK_SKINS.map(s => {
                const open = isUnlocked(s, xp); const on = look.skin.id === s.id; const t = tierOf(s.id, look.state);
                return (
                  <button key={s.id} type="button" onClick={() => pickSkin(s)} data-testid={`skin-${s.id}`}
                    className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition ${sel === s.id ? 'border-amber-300/60 bg-amber-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'}`}>
                    <span className={open ? '' : 'opacity-40 grayscale'}><PlayingCard c="AS" faceDown size="xs" skin={s} tier={t} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{s.name}</span>
                      <span className="block text-xs text-white/55">{open ? `${TIER_NAME[t]} · ${look.state.skinWins[s.id] ?? 0} wins` : `Unlocks at Parlor level ${s.level}`}</span>
                    </span>
                    {on ? <Check size={18} className="text-emerald-300" /> : !open ? <Lock size={16} className="text-white/40" /> : null}
                  </button>
                );
              }) : VENUES.map(v => {
                const open = isUnlocked(v, xp); const on = look.venue.id === v.id;
                return (
                  <button key={v.id} type="button" onClick={() => setVsel(v.id)} data-testid={`venue-${v.id}`}
                    className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition ${vsel === v.id ? 'border-amber-300/60 bg-amber-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'}`}>
                    <span className={`relative h-12 w-16 shrink-0 overflow-hidden rounded-lg ${open ? '' : 'opacity-40 grayscale'}`}><VenueBackdrop venue={v} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{v.name}</span>
                      <span className="block truncate text-xs text-white/55">{open ? v.story : `Unlocks at Parlor level ${v.level}`}</span>
                    </span>
                    {on ? <Check size={18} className="text-emerald-300" /> : !open ? <Lock size={16} className="text-white/40" /> : null}
                  </button>
                );
              })}
            </div>
            <div className="border-t border-white/10 bg-black/40 p-3">
              {tab === 'decks' ? (
                isUnlocked(skin, xp) ? (
                  <>
                    {nextTier && <p className="mb-2 text-center text-xs text-white/60">{TIER_NAME[nextTier]} at {TIER_WINS[nextTier]} wins with this deck ({wins}/{TIER_WINS[nextTier]})</p>}
                    <button type="button" disabled={look.skin.id === skin.id} onClick={() => equipSkin(skin.id)} data-testid="equip"
                      className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 font-bold text-slate-950 disabled:opacity-50">{look.skin.id === skin.id ? 'Equipped' : `Use ${skin.name}`}</button>
                  </>
                ) : <p className="text-center text-sm text-white/65"><Lock size={14} className="mr-1 inline" />Reach Parlor level {skin.level} to unlock — you're level {lp.level}.</p>
              ) : isUnlocked(venue, xp) ? (
                <button type="button" disabled={look.venue.id === venue.id} onClick={() => equipVenue(venue.id)} data-testid="equip"
                  className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 font-bold text-slate-950 disabled:opacity-50">{look.venue.id === venue.id ? 'Your table' : `Play at ${venue.name}`}</button>
              ) : <p className="text-center text-sm text-white/65"><Lock size={14} className="mr-1 inline" />Reach Parlor level {venue.level} to unlock — you're level {lp.level}.</p>}
            </div>
          </div>
        </div>}
      </div>
    </div>
  );
}

export const useLockerXp = () => { const look = useParlorLook(); return useMemo(() => levelProgress(totalXp(look.state)), [look.state]); };
