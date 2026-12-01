// Plans store lab: the real Plans section of the Plajah Store on a fake client (no Firebase, no Stripe).
//   npx vite --config plans-store-lab.vite.config.mjs -> http://127.0.0.1:3257/plans-store-lab.html
// ?out=1 signed out · ?noorg=1 no organizations · ?mine=1 shows "Your plans" · ?checkout=success&sku=org banner · ?support=c2xxxx backs a creator.
// Checkout calls are recorded on window.__plans.calls instead of leaving the page.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PlajahPlansStore from '../../components/store/PlajahPlansStore';
import type { planStore } from '../../services/payments/planStoreClient';

const params = new URLSearchParams(location.search);
// "Support with Plajah+" check: ?support=<uid> links resolve to a backable creator in the lab.
const realFetch = window.fetch.bind(window);
window.fetch = ((u: RequestInfo | URL, init?: RequestInit) => String(u).includes('/api/plus/supportable/')
  ? Promise.resolve(new Response(JSON.stringify({ ok: true, name: 'Sheri Sings' }), { headers: { 'Content-Type': 'application/json' } }))
  : realFetch(u, init)) as typeof fetch;
const calls: { fn: string; args: unknown[] }[] = [];
(window as any).__plans = { calls };
const rec = (fn: string) => async (...args: unknown[]) => { calls.push({ fn, args }); return { ok: false as const, error: `Lab: ${fn} recorded (no Stripe here).`, status: 0 }; };
const DAY = 86_400_000;

const client: typeof planStore = {
  mine: async () => params.get('mine') ? {
    ok: true,
    plus: [{ planId: 'all_access', tier: 3, interval: 'month', cancelAtPeriodEnd: false, currentPeriodEnd: Date.now() + 20 * DAY, subscriptionId: 'sub_labplus', creators: [{ uid: 'c1', name: 'Moody Collective' }] }],
    personal: { plan: null, addOnSkus: ['drive_1t'], subscriptions: [{ subscriptionId: 'sub_lab1', status: 'active', lines: [{ sku: 'drive_1t', quantity: 1 }], interval: 'month', cancelAtPeriodEnd: false, currentPeriodEnd: Date.now() + 12 * DAY }] },
    downloadsTopupBytes: 1024 ** 4,
    org: { orgId: 'org_grace', plan: 'org', planSku: 'org', extraLocations: 2, poolSkus: [], subscriptions: [{ subscriptionId: 'sub_lab2', status: 'active', lines: [{ sku: 'org', quantity: 1 }, { sku: 'org_location', quantity: 2 }], interval: 'month', cancelAtPeriodEnd: false, currentPeriodEnd: Date.now() + 9 * DAY }], students: 0 },
  } : { ok: true, plus: [], personal: { plan: null, addOnSkus: [], subscriptions: [] }, downloadsTopupBytes: 0, org: null },
  checkout: rec('checkout') as any, portal: rec('portal') as any, plus: rec('plus') as any,
  entityPlus: rec('entityPlus') as any, creditPack: rec('creditPack') as any, plusPortal: rec('plusPortal') as any, changeCreators: rec('changeCreators') as any,
  // ?sale=partial: only Spark/Glow monthly, org + locations monthly and 1 TB storage are live (the rest show Coming soon).
  onSale: async () => params.get('sale') === 'partial'
    ? { spark: ['month'], glow: ['month'], org: ['month'], org_location: ['month'], drive_1t: ['month'] }
    : null,
};

createRoot(document.getElementById('root')!).render(
  <div className="min-h-screen bg-black text-white">
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
      <PlajahPlansStore
        currentUserId={params.get('out') ? undefined : 'lab_user'}
        loadOrgs={async () => (params.get('noorg') ? [] : [{ id: 'org_grace', name: 'Grace Community Church' }, { id: 'org_studio', name: 'Moody Studio LLC' }])}
        searchCreators={async q => [{ uid: 'c1', displayName: `${q} Collective`, photoURL: '' }, { uid: 'c2', displayName: 'Sheri Sings', photoURL: '' }]}
        client={client}
      />
    </div>
  </div>,
);
