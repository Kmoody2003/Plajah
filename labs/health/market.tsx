// Interactive pilot lab for Plajah Local Market on in-memory sample Detroit producers.
//   npx vite --config health-lab.vite.config.mjs  ->  http://127.0.0.1:3352/health-market-lab.html  (?out = signed out)

import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { LocalMarketPanel, type SourcingContext } from '../../components/health/market/LocalMarketPanel';
import { FUNCTIONAL_FOODS, BOTANICAL_HERBS } from '../../data/holisticHealthData';
import type { MarketApi, MyProducerResponse } from '../../services/market/client';
import { SAMPLE_PILOT_PRODUCERS, SAMPLE_PILOT_QUOTES, SAMPLE_PILOT_REQUESTS } from '../../services/market/sampleData';
import {
  MARKET_TERMS_VERSION,
  missingToListProducer,
  parseMarketQuote,
  parseMarketRequest,
  parseProducerDraft,
  toPublicProducer,
  type MarketProducer,
  type MarketQuote,
  type PublicMarketRequest,
  type PublicProducer,
} from '../../services/market/types';

let producers: PublicProducer[] = structuredClone(SAMPLE_PILOT_PRODUCERS);
let myProducer: MarketProducer | null = null;
let requests: Array<PublicMarketRequest & { ownerUid: string }> = SAMPLE_PILOT_REQUESTS.map((r, i) => ({
  ...structuredClone(r),
  ownerUid: i === 0 ? 'me' : 'other-org',
  isMine: i === 0,
}));
const quotes: Record<string, MarketQuote[]> = structuredClone(SAMPLE_PILOT_QUOTES);
let seq = 10;

const labApi: MarketApi = {
  watchSignedIn: cb => { cb(!location.search.includes('out')); return () => {}; },
  listProducers: async () => {
    const minePub = myProducer ? toPublicProducer(myProducer) : null;
    const base = producers.filter(p => p.uid !== 'me');
    return minePub ? [minePub, ...base] : base;
  },
  myProducer: async (): Promise<MyProducerResponse> => {
    if (!myProducer) return { producer: null, missing: [], listed: false };
    const missing = missingToListProducer(myProducer);
    return { producer: structuredClone(myProducer), missing, listed: myProducer.listed && missing.length === 0 };
  },
  saveProducer: async draft => {
    const parsed = parseProducerDraft(draft);
    const now = Date.now();
    myProducer = {
      ...parsed,
      uid: 'me',
      termsVersion: parsed.safetyAck ? MARKET_TERMS_VERSION : undefined,
      createdAt: myProducer?.createdAt ?? now,
      updatedAt: now,
    };
    const missing = missingToListProducer(myProducer);
    if (missing.length > 0 && myProducer.listed) myProducer.listed = false;
    return { producer: structuredClone(myProducer), missing, listed: myProducer.listed && missing.length === 0 };
  },
  deleteProducer: async () => { myProducer = null; },
  listRequests: async (filter = {}) => requests
    .filter(r => r.status === 'open')
    .filter(r => !filter.category || r.categories.includes(filter.category))
    .filter(r => !filter.city || `${r.city} ${r.region}`.toLowerCase().includes(filter.city.toLowerCase())),
  postRequest: async draft => {
    const parsed = parseMarketRequest(draft);
    const id = `req-lab-${++seq}`;
    const now = Date.now();
    requests = [{ ...parsed, id, ownerUid: 'me', isMine: true, status: 'open', quoteCount: 0, createdAt: now, updatedAt: now }, ...requests];
    return { id };
  },
  closeRequest: async id => {
    requests = requests.map(r => (r.id === id ? { ...r, status: 'closed' } : r));
  },
  listQuotes: async id => structuredClone(quotes[id] ?? []),
  postQuote: async (requestId, draft) => {
    const pub = myProducer ? toPublicProducer(myProducer) : null;
    if (!pub) throw new Error('Publish your own listing in "List my farm / shop" first to send quotes.');
    const parsed = parseMarketQuote(draft);
    const id = `q-lab-${++seq}`;
    const row: MarketQuote = {
      ...parsed,
      id,
      requestId,
      producerUid: 'me',
      producerName: pub.name,
      producerCategories: pub.categories,
      usePlajahStore: pub.usePlajahStore,
      createdAt: Date.now(),
    };
    quotes[requestId] = [row, ...(quotes[requestId] ?? [])];
    requests = requests.map(r => (r.id === requestId ? { ...r, quoteCount: (r.quoteCount ?? 0) + 1 } : r));
    return { id };
  },
  reportProducer: async () => ({ duplicate: false }),
};

const LabApp: React.FC = () => {
  const [sourcing, setSourcing] = useState<SourcingContext | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const goldenMilk = FUNCTIONAL_FOODS[0];
  const tulsi = BOTANICAL_HERBS.find(h => h.id === 'holy-basil-tulsi') ?? BOTANICAL_HERBS[0];

  return (
    <div className="min-h-screen bg-[#020202] text-white px-4 py-6">
      <div className="max-w-[1040px] mx-auto space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs">
          <span className="font-semibold text-[#DAD8E6]">Test contextual Health → Market bridge:</span>
          {goldenMilk && (
            <button
              type="button"
              onClick={() => setSourcing({ sourceLabel: goldenMilk.name, ingredients: goldenMilk.recipeOrRitual.ingredients })}
              className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              Match “{goldenMilk.name}” recipe
            </button>
          )}
          {tulsi && (
            <button
              type="button"
              onClick={() => setSourcing({ sourceLabel: tulsi.name, ingredients: [tulsi.name, tulsi.botanicalName] })}
              className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              Find fresh “{tulsi.name}” nursery
            </button>
          )}
          <button
            type="button"
            onClick={() => setSourcing({ sourceLabel: 'High-protein omega dinner', ingredients: ['2 lb wild salmon or lake whitefish', '1 bunch leafy greens', 'grass-fed butter', 'fresh rosemary'] })}
            className="rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1 font-semibold text-sky-200 hover:bg-sky-500/25"
          >
            Match Seafood + Dairy + Herb dinner
          </button>
          {toast && <span className="ml-auto text-amber-200">{toast}</span>}
        </div>

        <LocalMarketPanel
          api={labApi}
          sourcing={sourcing}
          onClearSourcing={() => setSourcing(null)}
          onOpenStore={uid => setToast(`Would open Plajah Store for ${uid} (Stripe Connect direct 0%–5%)`)}
          onOpenAdCreator={() => setToast('Would open Plajah Ad Creator with Local Market promoted type')}
          previewBanner="Preview Lab — Metro Detroit sample producers (produce farm, pasture butcher, creamery, Great Lakes fishery, herb nursery, apiary) & wholesale requests. Production reads live data from /api/market."
        />
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<LabApp />);
