// Shopper lab: Settings → Plans & billing + the store's Saved / Orders tabs, wired to the REAL shopper
// router running in the Vite server (labs/shopper/fixtures.ts). Sign-in is faked with an x-lab-uid header.
//   npx vite --config shopper-lab.vite.config.mjs -> http://127.0.0.1:3259/shopper-lab.html
// ?theme=light|dark · ?view=settings|saved|cart|orders|items|shared&list=<token> · ?out=1 signed out · ?uid=other
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { createShopperClient, setShopperClient, useShopper } from '../../services/store/shopperClient';
import ShopperCenter, { SharedListView } from '../../components/store/ShopperCenter';
import PurchaseHistory from '../../components/store/PurchaseHistory';
import PlansBillingPanel, { type BillingClient } from '../../components/settings/PlansBillingPanel';
import SaveButton from '../../components/store/SaveButton';

const params = new URLSearchParams(location.search);
const uid = params.get('out') ? '' : params.get('uid') || 'lab_user';
const calls: { fn: string; args: unknown[] }[] = [];
(window as any).__shopper = { calls };

const client = createShopperClient({
  token: async () => uid || null,
  fetch: (u, init) => fetch(u, { ...init, headers: { ...(init.headers as any), ...(uid ? { 'x-lab-uid': uid } : {}) } }),
});
setShopperClient(client);
(window as any).__shopper.client = client;
void client.refresh();

const DAY = 86_400_000;
const rec = (fn: string) => async (...args: unknown[]) => { calls.push({ fn, args }); return { ok: false as const, error: `Lab: ${fn} recorded (no Stripe here).`, status: 0 }; };
const billing: BillingClient = {
  mine: async orgId => (!uid ? { ok: false, error: 'Sign in.', status: 401 } : orgId === 'org_grace' ? {
    ok: true, plus: [], personal: { plan: null, addOnSkus: [], subscriptions: [] }, downloadsTopupBytes: 0,
    org: { orgId, plan: 'org', planSku: 'org', extraLocations: 2, poolSkus: [], students: 0, subscriptions: [{ subscriptionId: 'sub_org', status: 'active', lines: [{ sku: 'org', quantity: 1 }, { sku: 'org_location', quantity: 2 }], interval: 'month', cancelAtPeriodEnd: false, currentPeriodEnd: Date.now() + 9 * DAY }] },
  } : {
    ok: true,
    plus: [{ planId: 'all_access', tier: 3, interval: 'month', cancelAtPeriodEnd: false, currentPeriodEnd: Date.now() + 20 * DAY }],
    personal: { plan: null, addOnSkus: ['drive_1t'], subscriptions: [{ subscriptionId: 'sub_drive', status: 'active', lines: [{ sku: 'drive_1t', quantity: 1 }], interval: 'month', cancelAtPeriodEnd: true, currentPeriodEnd: Date.now() + 12 * DAY }] },
    downloadsTopupBytes: 1024 ** 4, org: null,
  }),
  portal: rec('portal') as any, plusPortal: rec('plusPortal') as any, entityPortal: rec('entityPortal') as any,
  entityPlus: async id => ({ ok: true, active: id === 'org_studio', status: id === 'org_studio' ? 'active' : 'none', cancelAtPeriodEnd: false, currentPeriodEnd: Date.now() + 15 * DAY }),
  credits: async () => (uid ? { ok: true, available: 1240, monthly: 1000, bonus: 40, pack: 200, plan: 'all_access' } : { ok: false, error: 'Sign in.', status: 401 }),
};
const loadOrgs = async () => [{ id: 'org_grace', name: 'Grace Community Church' }, { id: 'org_studio', name: 'Moody Studio LLC' }];

const SAMPLE_ITEMS = [
  { kind: 'product' as const, refId: 'p_hoodie', variantId: 'v_m', sellerId: 'shop_sheri', sellerName: 'Sheri Sings Shop', title: 'Tour hoodie (M)', priceCents: 3800 },
  { kind: 'merch' as const, refId: 'm_tee', sellerId: 'shop_moody', sellerName: 'Moody Studio', title: 'Studio tee', priceCents: 2900 },
  { kind: 'plan' as const, refId: 'all_access', sellerName: 'Plajah', title: 'Plajah+ All Access', priceCents: 2000 },
  { kind: 'content' as const, refId: 'album_psalms', sellerId: 'shop_sheri', sellerName: 'Sheri Sings', title: 'Morning Psalms (Deluxe)', priceCents: 999 },
];

type View = 'settings' | 'saved' | 'cart' | 'orders' | 'items' | 'shared';
const VIEWS: View[] = ['settings', 'items', 'saved', 'cart', 'orders', 'shared'];

function Lab() {
  const [theme, setTheme] = useState(params.get('theme') === 'light' ? 'light' : 'dark');
  const [view, setView] = useState<View>((params.get('view') as View) || 'settings');
  const [visited, setVisited] = useState('');
  const { doc } = useShopper();
  const shared = params.get('list') || doc.lists.find(l => l.shareToken)?.shareToken || '';
  useEffect(() => {
    document.body.classList.toggle('theme-light', theme === 'light');
    document.body.style.background = theme === 'light' ? '#dde3ea' : '#020202';
  }, [theme]);
  const nav = { onVisitStore: (s: string) => setVisited(`Opened shop ${s}`), onOpenPlans: () => setVisited('Opened Plans tab'), onOpen: (h: string) => setVisited(`Opened ${h}`) };

  return (
    <div className="min-h-screen" style={{ color: 'var(--pj-text)' }}>
      <div className="sticky top-0 z-50 px-4 py-2 flex flex-wrap items-center gap-2 text-xs" style={{ background: 'var(--pj-surface)', borderBottom: '1px solid var(--pj-edge)', backdropFilter: 'blur(18px)' }}>
        <b>Shopper lab</b>
        {VIEWS.map(v => (
          <button key={v} data-view={v} onClick={() => setView(v)} className="h-7 px-3 rounded-full font-bold" style={view === v ? { background: 'var(--pj-grad-brand)', color: '#fff' } : { background: 'var(--pj-surface-2)' }}>{v}</button>
        ))}
        <button data-theme-toggle onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))} className="h-7 px-3 rounded-full font-bold ml-auto" style={{ background: 'var(--pj-surface-2)' }}>{theme === 'light' ? 'Light' : 'Dark'} theme</button>
        <span style={{ color: 'var(--pj-text-faint)' }}>{uid ? `signed in as ${uid}` : 'signed out'}</span>
      </div>
      {visited && <p className="max-w-5xl mx-auto mt-3 px-4 text-xs" data-visited style={{ color: 'var(--pj-text-muted)' }}>{visited}</p>}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 pb-20">
        {view === 'settings' && (<>
          <h2 className="text-[10px] font-black uppercase tracking-[0.4em] mb-4" style={{ color: 'var(--pj-text-faint)' }}>Plans & billing</h2>
          <PlansBillingPanel client={billing} uid={uid || undefined} loadOrgs={loadOrgs} openStore={t => setView(t === 'plans' ? 'items' : t === 'cart' ? 'cart' : t === 'orders' ? 'orders' : 'saved')} />
        </>)}
        {view === 'items' && (
          <div className="grid gap-3 sm:grid-cols-2">
            {SAMPLE_ITEMS.map(i => (
              <div key={i.refId} className="rounded-[24px] p-4 flex items-center gap-3" style={{ background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)' }}>
                <div className="flex-1 min-w-0"><p className="text-sm font-bold truncate">{i.title}</p><p className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>{i.sellerName} · ${(i.priceCents / 100).toFixed(2)}</p></div>
                <SaveButton item={i} />
                {i.kind === 'product' && (
                  <button data-add-cart={i.refId} onClick={() => client.addLine({ productId: i.refId, variantId: i.variantId, variantName: 'M', quantity: 1, sellerId: i.sellerId!, sellerName: i.sellerName, title: i.title, priceCents: i.priceCents, addedAt: Date.now() })}
                    className="h-[38px] px-4 rounded-full text-xs font-bold text-white" style={{ background: 'var(--pj-grad-brand)' }}>Add to cart</button>
                )}
                {i.kind === 'merch' && (
                  <button data-add-cart={i.refId} onClick={() => client.addLine({ productId: i.refId, quantity: 1, sellerId: i.sellerId!, sellerName: i.sellerName, title: i.title, priceCents: i.priceCents, addedAt: Date.now() })}
                    className="h-[38px] px-4 rounded-full text-xs font-bold text-white" style={{ background: 'var(--pj-grad-brand)' }}>Add to cart</button>
                )}
              </div>
            ))}
          </div>
        )}
        {(view === 'saved' || view === 'cart') && <ShopperCenter section={view === 'cart' ? 'cart' : 'wishlist'} {...nav} />}
        {view === 'orders' && <PurchaseHistory onOpen={nav.onOpen} />}
        {view === 'shared' && (shared ? <SharedListView token={shared} {...nav} /> : <p className="text-sm">Share a list first (Saved → Lists → Share by link).</p>)}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
