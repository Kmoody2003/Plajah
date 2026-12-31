// Health & Fitness → Local Market.
// Asset-light directory + order-ahead pickup sheds + farm subscriptions + restaurant/org wholesale RFQ board.
// Supports Farms & Produce, Butchers & Meat, Dairy & Creameries, Fresh Seafood, Plant Nurseries (Herbs & Spices), and Pantry.
// Contextual: accepts recipe / herb / mineral ingredient lists from HolisticHealthView or Vigor without touching private health data.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2, Calendar, Check, ExternalLink, Flag, MapPin, Megaphone,
  Repeat, Search, Send, ShieldCheck, Sparkles, Sprout, Store, X,
} from 'lucide-react';
import { ComingSoonNote } from '../../ui/ComingSoonNote';
import { marketApi, type MarketApi } from '../../../services/market/client';
import {
  extractIngredientTerms,
  formatIngredientLabel,
  matchProducersForIngredients,
} from '../../../services/market/ingredientMatch';
import {
  BUYER_TYPES,
  FULFILLMENT_MODES,
  MARKET_DISCLAIMER,
  PRODUCER_CATEGORIES,
  REQUEST_CADENCES,
  categoryMeta,
  cleanStringList,
  emptyRequestDraft,
  type FulfillmentMode,
  type MarketQuote,
  type MarketRequestDraft,
  type ProducerCategory,
  type PublicMarketRequest,
  type PublicProducer,
} from '../../../services/market/types';
import { card, chip, ghost, muted, primary, searchBox } from '../hub/ui';
import { ProducerEditor } from './ProducerEditor';

export interface SourcingContext {
  sourceLabel: string;
  ingredients: string[];
}

interface Props {
  api?: MarketApi;
  sourcing?: SourcingContext | null;
  onClearSourcing?: () => void;
  focusProducerId?: string | null;
  onOpenStore?: (sellerUid: string) => void;
  onOpenAdCreator?: () => void;
  /** Shown only in the preview lab so reviewers know the entries are sample data. */
  previewBanner?: string;
}

type SubView = 'browse' | 'wholesale' | 'mine';

const HOST_LABEL: Record<string, string> = {
  public_market: 'Market Shed',
  farm_stand: 'Farm / Shop',
  elevate_org: 'Elevate Hub',
  trainer_hub: 'Trainer Hub',
  dock_shop: 'Dock / Counter',
};

const field = 'w-full min-h-[42px] rounded-2xl border border-white/15 bg-black/40 px-3.5 py-2 text-sm text-white placeholder:text-[#8E8C9E] focus:outline-none focus:border-[#D40055]';

const ProducerCard: React.FC<{
  producer: PublicProducer;
  matchedTerms: string[];
  highlighted: boolean;
  canReport: boolean;
  api: MarketApi;
  onOpenStore?: (uid: string) => void;
}> = ({ producer, matchedTerms, highlighted, canReport, api, onOpenStore }) => {
  const [open, setOpen] = useState(highlighted);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState<string | null>(null);

  const report = async (reason: 'scam_impersonation' | 'misinformation' | 'harassment') => {
    setReporting(false);
    try {
      const { duplicate } = await api.reportProducer(producer, reason);
      setReported(duplicate ? 'You already reported this listing.' : 'Report sent. Thank you.');
    } catch {
      setReported('The report could not be sent right now.');
    }
  };

  return (
    <article
      className={`${card} p-5 space-y-3.5 transition-colors ${highlighted ? 'ring-2 ring-[#06D6A0]/60 bg-white/[0.07]' : ''}`}
      data-testid={`producer-card-${producer.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
            {producer.categories.map(catId => {
              const meta = categoryMeta(catId);
              return (
                <span
                  key={catId}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{ background: `${meta.accent}20`, color: meta.accent, border: `1px solid ${meta.accent}40` }}
                >
                  {meta.short}
                </span>
              );
            })}
            {producer.acceptsEbt && (
              <span className="rounded-full bg-emerald-500/15 border border-emerald-400/35 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                EBT at pickup{producer.acceptsDoubleUp ? ' · Double Up' : ''}
              </span>
            )}
          </div>
          <h3 className="text-lg font-semibold text-white leading-snug break-words">{producer.name}</h3>
          {producer.tagline && <p className="text-sm text-[#E6DCF5] break-words mt-0.5">{producer.tagline}</p>}
        </div>
        <span className={`inline-flex items-center gap-1 text-xs shrink-0 ${muted}`}>
          <MapPin size={13} /> {[producer.city, producer.region].filter(Boolean).join(', ')}
        </span>
      </div>

      {/* Contextual recipe/herb match pill */}
      {matchedTerms.length > 0 && (
        <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold text-emerald-300 inline-flex items-center gap-1">
            <Sparkles size={13} /> Matches:
          </span>
          {matchedTerms.map(t => (
            <span key={t} className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-emerald-100 font-medium">
              {formatIngredientLabel(t)}
            </span>
          ))}
        </div>
      )}

      {/* Offerings chips */}
      <div className="flex flex-wrap gap-1.5">
        {producer.offerings.slice(0, open ? 30 : 8).map(item => (
          <span key={item} className="rounded-full bg-white/[0.07] px-2.5 py-1 text-xs text-[#DAD8E6]">
            {item}
          </span>
        ))}
        {!open && producer.offerings.length > 8 && (
          <span className={`px-2 py-1 text-xs ${muted}`}>+{producer.offerings.length - 8} more</span>
        )}
      </div>

      {/* Pickup sheds */}
      {producer.pickupSheds.length > 0 && (
        <div className="space-y-1.5">
          {producer.pickupSheds.slice(0, open ? 6 : 2).map((shed, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-2xl bg-black/35 border border-white/8 px-3 py-2 text-xs">
              <span className="font-semibold text-white">{shed.name}</span>
              {shed.hostKind && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-[#E6DCF5]">
                  {HOST_LABEL[shed.hostKind] ?? shed.hostKind}
                </span>
              )}
              {shed.window && <span className="text-emerald-300 inline-flex items-center gap-1"><Calendar size={11} /> {shed.window}</span>}
              {shed.area && <span className={muted}>· {shed.area}</span>}
            </div>
          ))}
        </div>
      )}

      {/* Optional subscription / CSA summary */}
      {producer.subscription && (
        <div className="rounded-2xl border border-[#D40055]/25 bg-gradient-to-r from-[#6B0099]/20 to-[#D40055]/15 px-3.5 py-2.5 text-xs space-y-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white inline-flex items-center gap-1.5">
              <Repeat size={13} className="text-[#FF8C00]" /> {producer.subscription.title}
            </span>
            {producer.subscription.priceHint && <span className="font-semibold text-[#F4B860]">{producer.subscription.priceHint}</span>}
          </div>
          {producer.subscription.summary && <p className="text-[#DAD8E6] leading-relaxed">{producer.subscription.summary}</p>}
        </div>
      )}

      {producer.about && (
        <p className={`text-sm leading-relaxed whitespace-pre-line break-words ${muted} ${open ? '' : 'line-clamp-2'}`}>
          {producer.about}
        </p>
      )}

      {open && producer.certifications.length > 0 && (
        <div className={`text-xs space-y-1 pt-1 border-t border-white/8 ${muted}`}>
          <p className="inline-flex items-center gap-1.5 text-[#DAD8E6] font-medium">
            <ShieldCheck size={13} className="text-[#06D6A0]" />
            Stated by producer (not inspected by Plajah):
          </p>
          <p>{producer.certifications.join(' · ')}</p>
        </div>
      )}

      {/* Direct action bar (zero Plajah payment custody) */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {producer.usePlajahStore && onOpenStore && (
          <button type="button" className={primary} onClick={() => onOpenStore(producer.uid)}>
            <Store size={14} /> Plajah Store
          </button>
        )}
        {producer.orderUrl && (
          <a href={producer.orderUrl} target="_blank" rel="noreferrer" className={producer.usePlajahStore && onOpenStore ? ghost : primary}>
            Order ahead <ExternalLink size={13} />
          </a>
        )}
        {producer.subscriptionUrl && (
          <a href={producer.subscriptionUrl} target="_blank" rel="noreferrer" className={ghost}>
            Farm plan <ExternalLink size={13} />
          </a>
        )}
        {producer.website && !producer.orderUrl && (
          <a href={producer.website} target="_blank" rel="noreferrer" className={ghost}>
            Website <ExternalLink size={13} />
          </a>
        )}
        <button type="button" className={ghost} aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open ? 'Less' : 'Details'}
        </button>
        {canReport && !reported && (
          <button
            type="button"
            aria-expanded={reporting}
            onClick={() => setReporting(r => !r)}
            className={`ml-auto inline-flex items-center gap-1.5 h-10 px-3 text-xs ${muted} hover:text-white`}
          >
            <Flag size={13} /> Report
          </button>
        )}
      </div>

      {open && producer.contact && (
        <p className={`text-xs ${muted}`}>Direct contact: <span className="text-white select-all">{producer.contact}</span></p>
      )}

      {reporting && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(false)} onClick={() => report('scam_impersonation')}>Fake listing or scam</button>
          <button type="button" className={chip(false)} onClick={() => report('misinformation')}>False food claims</button>
          <button type="button" className={chip(false)} onClick={() => report('harassment')}>Abusive</button>
        </div>
      )}
      {reported && <p role="status" className={`text-xs ${muted}`}>{reported}</p>}
    </article>
  );
};

export const LocalMarketPanel: React.FC<Props> = ({
  api = marketApi,
  sourcing = null,
  onClearSourcing,
  focusProducerId = null,
  onOpenStore,
  onOpenAdCreator,
  previewBanner,
}) => {
  const [view, setView] = useState<SubView>('browse');
  const [signedIn, setSignedIn] = useState(false);

  // Browse directory state
  const [producers, setProducers] = useState<PublicProducer[] | null>(null);
  const [dirError, setDirError] = useState<string | null>(null);
  const [category, setCategory] = useState<ProducerCategory | ''>('');
  const [mode, setMode] = useState<FulfillmentMode | ''>('');
  const [ebtOnly, setEbtOnly] = useState(false);
  const [city, setCity] = useState('');
  const [query, setQuery] = useState('');

  // Wholesale / Restaurant / Org RFQ state
  const [requests, setRequests] = useState<PublicMarketRequest[] | null>(null);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqCat, setReqCat] = useState<ProducerCategory | ''>('');
  const [reqCity, setReqCity] = useState('');
  const [reqDraft, setReqDraft] = useState<MarketRequestDraft>(emptyRequestDraft);
  const [reqItemsText, setReqItemsText] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqMsg, setReqMsg] = useState<string | null>(null);

  // Quoting state
  const [quotingId, setQuotingId] = useState<string | null>(null);
  const [quoteForm, setQuoteForm] = useState({ priceNote: '', leadDays: 2, fulfillmentNote: '', payLink: '', contact: '' });
  const [quotesForId, setQuotesForId] = useState<string | null>(null);
  const [quotesList, setQuotesList] = useState<MarketQuote[] | null>(null);
  const [quoteMsg, setQuoteMsg] = useState<string | null>(null);

  useEffect(() => api.watchSignedIn(setSignedIn), [api]);

  const loadProducers = useCallback(async () => {
    setDirError(null);
    try {
      const list = await api.listProducers();
      setProducers(list);
    } catch (e) {
      setDirError(e instanceof Error ? e.message : 'Could not load Local Market right now.');
      setProducers([]);
    }
  }, [api]);

  const loadRequests = useCallback(async () => {
    setReqError(null);
    try {
      const list = await api.listRequests({ category: reqCat, city: reqCity });
      setRequests(list);
    } catch (e) {
      setReqError(e instanceof Error ? e.message : 'Could not load harvest requests.');
      setRequests([]);
    }
  }, [api, reqCat, reqCity]);

  useEffect(() => {
    if (view === 'browse') void loadProducers();
    if (view === 'wholesale') void loadRequests();
  }, [view, loadProducers, loadRequests]);

  // If contextual sourcing arrives from HolisticHealthView or an ad click focuses a producer, jump to Browse.
  useEffect(() => {
    if (sourcing || focusProducerId) setView('browse');
  }, [sourcing, focusProducerId]);

  const extractedTerms = useMemo(
    () => (sourcing ? extractIngredientTerms(sourcing.ingredients, 12) : []),
    [sourcing],
  );

  const rankedProducers = useMemo(() => {
    const list = (producers ?? []).filter(p => {
      if (category && !p.categories.includes(category)) return false;
      if (mode && !p.modes.includes(mode)) return false;
      if (ebtOnly && !p.acceptsEbt) return false;
      if (city.trim() && !`${p.city} ${p.region}`.toLowerCase().includes(city.trim().toLowerCase())) return false;
      return true;
    });

    // Combine contextual recipe/herb ingredients with any typed query
    const searchLines = [
      ...(sourcing?.ingredients ?? []),
      ...(query.trim() ? query.split(/[,;]+/) : []),
    ];

    if (searchLines.length > 0) {
      const matched = matchProducersForIngredients(list, searchLines, {
        includeCategoryFallback: !!sourcing && !query.trim(),
      });
      if (query.trim() && !sourcing) {
        const qLow = query.trim().toLowerCase();
        const seen = new Set(matched.map(m => m.producer.id));
        const textExtras = list
          .filter(p => !seen.has(p.id) && `${p.name} ${p.tagline} ${p.about} ${p.city} ${p.offerings.join(' ')} ${p.pickupSheds.map(s => `${s.name} ${s.area}`).join(' ')}`.toLowerCase().includes(qLow))
          .map(producer => ({ producer, matchedTerms: [], matchedCategories: [], score: 1 }));
        return [...matched, ...textExtras];
      }
      return matched;
    }

    const sorted = [...list].sort((a, b) => {
      if (focusProducerId && a.id === focusProducerId) return -1;
      if (focusProducerId && b.id === focusProducerId) return 1;
      return b.updatedAt - a.updatedAt;
    });
    return sorted.map(producer => ({ producer, matchedTerms: [], matchedCategories: [], score: 0 }));
  }, [producers, category, mode, ebtOnly, city, query, sourcing, focusProducerId]);

  const submitRequest = async () => {
    setReqBusy(true);
    setReqMsg(null);
    try {
      await api.postRequest({
        ...reqDraft,
        itemsNeeded: cleanStringList(reqItemsText, 20, 48),
      });
      setReqDraft(emptyRequestDraft());
      setReqItemsText('');
      setReqMsg('Harvest request posted. Listed local producers can send you direct quotes.');
      await loadRequests();
    } catch (e) {
      setReqMsg(e instanceof Error ? e.message : 'Could not post request.');
    } finally {
      setReqBusy(false);
    }
  };

  const sendQuote = async (requestId: string) => {
    setQuoteMsg(null);
    try {
      await api.postQuote(requestId, quoteForm);
      setQuotingId(null);
      setQuoteForm({ priceNote: '', leadDays: 2, fulfillmentNote: '', payLink: '', contact: '' });
      setQuoteMsg('Direct quote sent to the buyer.');
      await loadRequests();
    } catch (e) {
      setQuoteMsg(e instanceof Error ? e.message : 'Could not send quote.');
    }
  };

  const openQuotes = async (requestId: string) => {
    if (quotesForId === requestId) {
      setQuotesForId(null);
      return;
    }
    setQuotesForId(requestId);
    setQuotesList(null);
    setQuoteMsg(null);
    try {
      const q = await api.listQuotes(requestId);
      setQuotesList(q);
    } catch (e) {
      setQuotesList([]);
      setQuoteMsg(e instanceof Error ? e.message : 'Could not load quotes.');
    }
  };

  const closeReq = async (requestId: string) => {
    try {
      await api.closeRequest(requestId);
      await loadRequests();
    } catch (e) {
      setReqMsg(e instanceof Error ? e.message : 'Could not close request.');
    }
  };

  return (
    <div className="space-y-5">
      {previewBanner && (
        <div role="note" className="rounded-2xl border border-amber-300/35 bg-amber-300/[0.08] px-4 py-3 text-xs text-amber-100">
          {previewBanner}
        </div>
      )}

      {/* Header + 3 sub-views */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
            <Sprout size={20} className="text-[#06D6A0]" /> Local Market
          </h2>
          <p className={`text-xs mt-0.5 ${muted}`}>
            Local farms, butchers, dairies, fresh seafood &amp; herb nurseries. Order ahead for pickup, join a share, or source wholesale.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 rounded-full border border-white/10 bg-white/[0.04] p-1">
          {([
            ['browse', 'Browse market'],
            ['wholesale', 'Wholesale & orgs'],
            ['mine', 'List my farm / shop'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              aria-current={view === id ? 'page' : undefined}
              className={`h-9 px-3.5 rounded-full text-xs font-semibold transition-colors ${view === id ? 'bg-white text-[#0B0B10]' : 'text-[#DAD8E6] hover:text-white'}`}
              data-testid={`market-subtab-${id}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!previewBanner && <ComingSoonNote className={muted}>We are signing up the first farms and shops. You can look around and list yours today.</ComingSoonNote>}
      <p className={`text-xs leading-relaxed ${muted}`}>{MARKET_DISCLAIMER}</p>

      {/* ── BROWSE MARKET VIEW ──────────────────────────────────────────── */}
      {view === 'browse' && (
        <div className="space-y-4">
          {sourcing && (
            <div className="rounded-3xl border border-emerald-400/35 bg-emerald-950/25 p-4 flex flex-wrap items-start justify-between gap-3" data-testid="sourcing-banner">
              <div className="space-y-2 flex-1 min-w-[14rem]">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                  <Sparkles size={13} /> Sourcing locally for {sourcing.sourceLabel}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {extractedTerms.map(term => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setQuery(q => (q.toLowerCase() === term ? '' : term))}
                      className={`rounded-full px-2.5 py-1 text-xs font-medium border transition-colors ${query.toLowerCase() === term ? 'bg-emerald-400 text-[#08120e] border-emerald-300' : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-100 hover:border-emerald-300'}`}
                    >
                      {formatIngredientLabel(term)}
                    </button>
                  ))}
                </div>
              </div>
              {onClearSourcing && (
                <button type="button" onClick={onClearSourcing} className={ghost} aria-label="Clear recipe filter">
                  <X size={14} /> Clear
                </button>
              )}
            </div>
          )}

          {/* Search & city bar */}
          <div className="grid gap-2.5 sm:grid-cols-[1fr_200px]">
            <div className="relative">
              <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8E8C9E] pointer-events-none" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search produce, grass-fed beef, milk, whitefish, fresh herbs, spices…"
                aria-label="Search local market"
                className={searchBox}
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#A9A7B8] hover:text-white">
                  <X size={15} />
                </button>
              )}
            </div>
            <input
              value={city}
              onChange={e => setCity(e.target.value)}
              placeholder="City or region"
              aria-label="Filter by city"
              className="w-full h-12 px-4 rounded-full border border-white/15 bg-white/[0.05] text-sm text-white placeholder:text-[#8E8C9E] focus:outline-none focus:border-[#D40055]"
            />
          </div>

          {/* Category pills */}
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1" role="group" aria-label="Producer categories">
            <button type="button" aria-pressed={category === ''} className={chip(category === '')} onClick={() => setCategory('')}>
              All
            </button>
            {PRODUCER_CATEGORIES.map(c => (
              <button
                key={c.id}
                type="button"
                aria-pressed={category === c.id}
                className={chip(category === c.id)}
                onClick={() => setCategory(v => (v === c.id ? '' : c.id))}
                data-testid={`market-cat-${c.id}`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {/* Mode & EBT pills */}
          <div className="flex flex-wrap items-center gap-2">
            {FULFILLMENT_MODES.map(m => (
              <button
                key={m.id}
                type="button"
                aria-pressed={mode === m.id}
                onClick={() => setMode(v => (v === m.id ? '' : m.id))}
                className={`h-8 px-3 rounded-full border text-xs font-medium transition-colors ${mode === m.id ? 'border-[#D40055] bg-[#D40055]/20 text-white' : 'border-white/12 text-[#C7C5D4] hover:border-white/30'}`}
              >
                {m.label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={ebtOnly}
              onClick={() => setEbtOnly(v => !v)}
              className={`h-8 px-3 rounded-full border text-xs font-medium transition-colors ${ebtOnly ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200' : 'border-white/12 text-[#C7C5D4] hover:border-white/30'}`}
            >
              SNAP / EBT at pickup
            </button>
          </div>

          {/* Results */}
          {dirError ? (
            <div role="status" className={`${card} p-5 text-sm ${muted}`}>{dirError}</div>
          ) : producers === null ? (
            <p role="status" className={`text-sm ${muted}`}>Loading local farms, butchers, dairies, fisheries &amp; nurseries…</p>
          ) : rankedProducers.length === 0 ? (
            <div className={`${card} p-6 space-y-3 text-center`}>
              <Sprout size={28} className="text-[#06D6A0]/70 mx-auto" />
              <h3 className="text-base font-semibold text-white">
                {producers.length ? 'No local producers match these filters yet.' : 'Local Market is opening for spring & summer pilots'}
              </h3>
              <p className={`text-sm max-w-lg mx-auto ${muted}`}>
                {producers.length
                  ? 'Try clearing a category or city filter, or post a harvest request in Wholesale & Orgs so nearby growers know what you are looking for.'
                  : 'Grow produce, run a butcher counter, creamery, fresh fishery, or herb & plant nursery? List your pickup schedule, farm plan, or wholesale availability — zero custody, direct to your customers.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button type="button" className={primary} onClick={() => setView('mine')}>List my farm or shop</button>
                <button type="button" className={ghost} onClick={() => setView('wholesale')}>Post a wholesale request</button>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {rankedProducers.map(({ producer, matchedTerms }) => (
                <ProducerCard
                  key={producer.id}
                  producer={producer}
                  matchedTerms={matchedTerms}
                  highlighted={focusProducerId === producer.id}
                  canReport={signedIn}
                  api={api}
                  onOpenStore={onOpenStore}
                />
              ))}
            </div>
          )}

          {/* Organic growth & advertising callout */}
          <section className={`${card} p-5 flex flex-wrap items-center justify-between gap-4`}>
            <div className="space-y-1 flex-1 min-w-[16rem]">
              <p className="text-sm font-semibold text-white flex items-center gap-2">
                <Megaphone size={15} className="text-[#FF8C00]" /> Grow locally with Plajah Elevate &amp; Plajah Ads
              </p>
              <p className={`text-xs leading-relaxed ${muted}`}>
                Churches, gyms, and neighborhood orgs can host weekly pickup sheds with zero logistics overhead. Listed farms, butchers, dairies, fisheries, and nurseries can promote weekly drops across Plajah.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={ghost} onClick={() => setView('mine')}>List a producer</button>
              {onOpenAdCreator && (
                <button type="button" className={ghost} onClick={onOpenAdCreator}>Create a Plajah Ad</button>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ── WHOLESALE / RESTAURANTS / ORGS RFQ VIEW ─────────────────────── */}
      {view === 'wholesale' && (
        <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
          <div className="space-y-4 min-w-0">
            <div className="flex flex-wrap gap-2">
              <select
                value={reqCat}
                aria-label="Filter requests by category"
                onChange={e => setReqCat(e.target.value as ProducerCategory | '')}
                className="h-10 rounded-full border border-white/15 bg-[#0B0B10] px-4 text-xs text-white"
              >
                <option value="">All categories</option>
                {PRODUCER_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <input
                value={reqCity}
                onChange={e => setReqCity(e.target.value)}
                placeholder="Filter by city"
                aria-label="Filter requests by city"
                className="h-10 rounded-full border border-white/15 bg-white/[0.05] px-4 text-xs text-white placeholder:text-[#8E8C9E]"
              />
            </div>

            {quoteMsg && <p role="status" className="text-xs text-emerald-300">{quoteMsg}</p>}
            {reqError ? (
              <div className={`${card} p-5 text-sm ${muted}`}>{reqError}</div>
            ) : requests === null ? (
              <p className={`text-sm ${muted}`}>Loading open harvest requests…</p>
            ) : requests.length === 0 ? (
              <div className={`${card} p-5 text-sm ${muted}`}>
                No open wholesale or organization requests match right now. Restaurants, churches, and buying clubs can post standing or one-time harvest needs on the right.
              </div>
            ) : (
              <div className="space-y-3">
                {requests.map(req => (
                  <article key={req.id} className={`${card} p-5 space-y-3`} data-testid={`market-request-${req.id}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                            <Building2 size={11} /> {BUYER_TYPES.find(b => b.id === req.buyerType)?.label ?? req.buyerType}
                          </span>
                          <span className="rounded-full bg-[#6B0099]/30 border border-[#D40055]/30 px-2.5 py-0.5 text-[11px] text-[#E6DCF5]">
                            {REQUEST_CADENCES.find(c => c.id === req.cadence)?.label ?? req.cadence}
                          </span>
                          {req.categories.map(c => (
                            <span key={c} className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-[#DAD8E6]">
                              {categoryMeta(c).short}
                            </span>
                          ))}
                        </div>
                        <h3 className="text-base font-semibold text-white">{req.title}</h3>
                        {req.buyerName && <p className={`text-xs ${muted}`}>Posted by {req.buyerName}</p>}
                      </div>
                      <span className={`text-xs inline-flex items-center gap-1 ${muted}`}>
                        <MapPin size={12} /> {[req.city, req.region].filter(Boolean).join(', ')}
                      </span>
                    </div>

                    {(req.qtyNote || req.needBy) && (
                      <p className="text-xs text-emerald-300">
                        {[req.qtyNote, req.needBy && `Need by: ${req.needBy}`].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    {req.itemsNeeded.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {req.itemsNeeded.map(item => (
                          <span key={item} className="rounded-full bg-white/[0.07] px-2.5 py-0.5 text-xs text-[#DAD8E6]">{item}</span>
                        ))}
                      </div>
                    )}

                    {req.details && <p className={`text-sm whitespace-pre-line ${muted}`}>{req.details}</p>}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {signedIn && !req.isMine && (
                        <button type="button" className={primary} onClick={() => setQuotingId(id => (id === req.id ? null : req.id))}>
                          {quotingId === req.id ? 'Cancel quote' : 'Send direct quote'}
                        </button>
                      )}
                      {signedIn && (req.isMine || (req.quoteCount ?? 0) > 0) && (
                        <button type="button" className={ghost} onClick={() => void openQuotes(req.id)}>
                          {quotesForId === req.id ? 'Hide quotes' : `View quotes (${req.quoteCount ?? 0})`}
                        </button>
                      )}
                      {req.isMine && (
                        <button type="button" className={`${ghost} ml-auto`} onClick={() => void closeReq(req.id)}>
                          <Check size={14} /> Mark fulfilled
                        </button>
                      )}
                    </div>

                    {/* Inline quote submission form for listed producers */}
                    {quotingId === req.id && (
                      <div className="rounded-2xl border border-white/15 bg-black/40 p-4 space-y-2.5">
                        <p className="text-xs font-semibold text-white">Send a direct quote (you must have a live producer listing)</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input className={field} value={quoteForm.priceNote} placeholder="Price / case rate (e.g. $2.85/lb · 20 lb case)" onChange={e => setQuoteForm(f => ({ ...f, priceNote: e.target.value }))} />
                          <input className={field} type="number" min={0} max={180} value={quoteForm.leadDays} placeholder="Lead days" aria-label="Lead days" onChange={e => setQuoteForm(f => ({ ...f, leadDays: Number(e.target.value) || 0 }))} />
                        </div>
                        <textarea className={`${field} min-h-[70px]`} value={quoteForm.fulfillmentNote} placeholder="Pickup shed, morning dock window, harvest notes, minimums…" onChange={e => setQuoteForm(f => ({ ...f, fulfillmentNote: e.target.value }))} />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input className={field} value={quoteForm.payLink} placeholder="Optional invoice / order link (https://)" onChange={e => setQuoteForm(f => ({ ...f, payLink: e.target.value }))} />
                          <input className={field} value={quoteForm.contact} placeholder="Direct contact (defaults to your listing)" onChange={e => setQuoteForm(f => ({ ...f, contact: e.target.value }))} />
                        </div>
                        <button type="button" className={primary} disabled={!quoteForm.priceNote.trim()} onClick={() => void sendQuote(req.id)}>
                          <Send size={14} /> Submit quote
                        </button>
                      </div>
                    )}

                    {/* Quotes list */}
                    {quotesForId === req.id && (
                      <div className="rounded-2xl border border-white/10 bg-black/35 p-3.5 space-y-2">
                        <p className="text-xs font-semibold text-[#DAD8E6]">Direct producer quotes</p>
                        {quotesList === null ? (
                          <p className={`text-xs ${muted}`}>Loading quotes…</p>
                        ) : quotesList.length === 0 ? (
                          <p className={`text-xs ${muted}`}>No quotes visible yet.</p>
                        ) : (
                          quotesList.map(q => (
                            <div key={q.id} className="rounded-xl border border-white/8 bg-white/[0.03] p-3 space-y-1 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-white">{q.producerName}</span>
                                <span className="text-emerald-300 font-semibold">{q.priceNote}</span>
                              </div>
                              <p className={muted}>Lead time: ~{q.leadDays} day{q.leadDays === 1 ? '' : 's'}</p>
                              {q.fulfillmentNote && <p className="text-[#DAD8E6]">{q.fulfillmentNote}</p>}
                              <div className="flex flex-wrap items-center gap-3 pt-1">
                                {q.payLink && <a href={q.payLink} target="_blank" rel="noreferrer" className="text-[#06D6A0] underline">Order / invoice link</a>}
                                {q.contact && <span className="text-white select-all">{q.contact}</span>}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>

          {/* Post a harvest request card */}
          <aside className={`${card} p-5 space-y-3 h-fit`}>
            <h3 className="text-base font-semibold text-white">Post a wholesale or org request</h3>
            <p className={`text-xs leading-relaxed ${muted}`}>
              Restaurants, chefs, churches/Elevate orgs, and neighborhood buying clubs: describe what you need and local producers quote you directly. Plajah never holds payments.
            </p>
            {!signedIn ? (
              <p className="text-xs text-amber-200">Sign in with your Plajah account to post a harvest request.</p>
            ) : (
              <div className="space-y-2.5">
                <input className={field} value={reqDraft.title} placeholder="What do you need? (e.g. Weekly tomatoes & herbs)" onChange={e => setReqDraft(d => ({ ...d, title: e.target.value }))} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input className={field} value={reqDraft.buyerName} placeholder="Restaurant or org name" onChange={e => setReqDraft(d => ({ ...d, buyerName: e.target.value }))} />
                  <select className={field} value={reqDraft.buyerType} aria-label="Buyer type" onChange={e => setReqDraft(d => ({ ...d, buyerType: e.target.value as MarketRequestDraft['buyerType'] }))}>
                    {BUYER_TYPES.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
                  </select>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {PRODUCER_CATEGORIES.map(c => {
                    const on = reqDraft.categories.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setReqDraft(d => ({
                          ...d,
                          categories: on ? d.categories.filter(x => x !== c.id) : [...d.categories, c.id].slice(0, 4),
                        }))}
                        className={`h-8 px-2.5 rounded-full border text-xs ${on ? 'bg-white text-[#0B0B10] border-white font-semibold' : 'border-white/15 text-[#DAD8E6]'}`}
                      >
                        {c.short}
                      </button>
                    );
                  })}
                </div>
                <input className={field} value={reqItemsText} placeholder="Items needed (comma-separated: beef, whitefish, basil…)" onChange={e => setReqItemsText(e.target.value)} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <input className={field} value={reqDraft.qtyNote} placeholder="Qty (e.g. 40 lb / wk)" onChange={e => setReqDraft(d => ({ ...d, qtyNote: e.target.value }))} />
                  <select className={field} value={reqDraft.cadence} aria-label="Order cadence" onChange={e => setReqDraft(d => ({ ...d, cadence: e.target.value as MarketRequestDraft['cadence'] }))}>
                    {REQUEST_CADENCES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input className={field} value={reqDraft.city} placeholder="City (e.g. Detroit)" onChange={e => setReqDraft(d => ({ ...d, city: e.target.value }))} />
                  <input className={field} value={reqDraft.needBy} placeholder="Need by (e.g. Tue 7 AM)" onChange={e => setReqDraft(d => ({ ...d, needBy: e.target.value }))} />
                </div>
                <textarea className={`${field} min-h-[84px]`} value={reqDraft.details} placeholder="Pickup vs dock drop, preferred cuts/grades, standing order details…" onChange={e => setReqDraft(d => ({ ...d, details: e.target.value }))} />
                {reqMsg && <p role="status" className="text-xs text-emerald-300">{reqMsg}</p>}
                <button
                  type="button"
                  disabled={reqBusy || !reqDraft.title.trim() || !reqDraft.city.trim() || !reqDraft.categories.length}
                  className={`${primary} w-full`}
                  onClick={() => void submitRequest()}
                >
                  <Send size={14} /> {reqBusy ? 'Posting…' : 'Post harvest request'}
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* ── LIST MY FARM / SHOP VIEW ────────────────────────────────────── */}
      {view === 'mine' && (
        signedIn ? (
          <ProducerEditor api={api} onOpenAdCreator={onOpenAdCreator} onSaved={() => void loadProducers()} />
        ) : (
          <div className={`${card} p-6 space-y-2`}>
            <h3 className="text-base font-semibold text-white">Sign in to list your farm, butcher, dairy, fishery, or nursery</h3>
            <p className={`text-sm ${muted}`}>
              Listing is free. Connect your existing Plajah Store (0% fee with Plajah+, 5% standard) or your own pre-order / CSA link so buyers pay you directly.
            </p>
          </div>
        )
      )}
    </div>
  );
};

export default LocalMarketPanel;
