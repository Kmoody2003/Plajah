import React, { useState } from 'react';
import { RefreshCw, ExternalLink } from 'lucide-react';
import { auth } from '../../services/backendService';
import { Header, Stat, Panel, Btn, Empty, Pill, when, cents, useLoad } from './adminUi';

/**
 * Plajah store alerts (routes/planStore.ts → server-only planStoreAlerts): money moments a person must look at.
 * Written by the Stripe webhook when it charged someone but couldn't grant, refunded a duplicate plan, cancelled a
 * disputed plan, or ended a plan still billing a deleted organization.
 */

interface StoreAlert {
  id: string; kind: string; createdAt?: number; resolved?: boolean; resolvedAt?: number; note?: string;
  subscriptionId?: string; sessionId?: string; chargeId?: string; uid?: string; orgId?: string; sku?: string;
  paidCents?: number; expectedCents?: number; tb?: number;
}

const KIND: Record<string, { label: string; tone: 'bad' | 'warn' | 'info'; what: (a: StoreAlert) => string; todo: string }> = {
  topup_amount_mismatch: {
    label: 'Charged, not granted', tone: 'bad',
    what: a => `Someone paid ${cents(a.paidCents)} for ${a.tb ?? '?'} TB of downloads, but the catalog price is ${cents(a.expectedCents)}. Nothing was granted.`,
    todo: 'Grant the downloads by hand or refund the payment in Stripe, then fix the price so the catalog and Stripe match.',
  },
  duplicate_plan: {
    label: 'Duplicate plan refunded', tone: 'warn',
    what: a => `A second ${a.sku || 'base'} plan was bought for the same ${a.orgId ? 'organization' : 'person'}. It was cancelled and refunded automatically.`,
    todo: 'Check in Stripe that the refund went through. The buyer may want to know why.',
  },
  disputed_plan_cancelled: {
    label: 'Dispute: plan cancelled', tone: 'warn',
    what: () => 'A payment for a store plan was disputed, so the plan was cancelled.',
    todo: 'Respond to the dispute in Stripe with evidence if the charge was valid.',
  },
  deleted_org_plan_ended: {
    label: 'Deleted org still billed', tone: 'info',
    what: () => 'A plan renewed for an organization that no longer exists. It was set to end at the close of this period.',
    todo: 'Usually nothing to do. Refund the last renewal if the org was deleted before it.',
  },
};

async function call<T>(method: string, path: string, body?: object): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const res = await fetch(`/api/admin/store-alerts${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json();
}

const stripeLink = (a: StoreAlert) =>
  a.subscriptionId ? `https://dashboard.stripe.com/subscriptions/${a.subscriptionId}`
    : a.chargeId ? `https://dashboard.stripe.com/payments/${a.chargeId}`
      : a.sessionId ? `https://dashboard.stripe.com/checkout/sessions/${a.sessionId}` : '';

export default function AdminStoreAlerts() {
  const { data, error, loading, reload } = useLoad(() => call<{ alerts: StoreAlert[] }>('GET', ''));
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const alerts = data?.alerts ?? [];
  const open = alerts.filter(a => !a.resolved);

  const resolve = async (a: StoreAlert) => {
    const note = window.prompt('What did you do? (optional)', '') ?? null;
    if (note === null) return;
    setBusy(a.id); setMsg('');
    try { await call('POST', `/${encodeURIComponent(a.id)}/resolve`, { note }); await reload(); }
    catch (e: any) { setMsg(e?.message || 'Could not save.'); }
    finally { setBusy(''); }
  };

  return (
    <div>
      <Header title="Store alerts" sub="Payments the store couldn't finish on its own"
        right={<Btn onClick={() => void reload()} disabled={loading}><RefreshCw size={12} className="inline mr-1.5" />Refresh</Btn>} />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Stat label="Open" value={open.length} tone={open.some(a => KIND[a.kind]?.tone === 'bad') ? 'bad' : open.length ? 'warn' : 'good'} />
        <Stat label="Charged, not granted" value={open.filter(a => a.kind === 'topup_amount_mismatch').length} tone={open.some(a => a.kind === 'topup_amount_mismatch') ? 'bad' : 'default'} />
        <Stat label="Duplicates refunded" value={alerts.filter(a => a.kind === 'duplicate_plan').length} />
        <Stat label="Resolved" value={alerts.length - open.length} />
      </div>
      {msg && <p className="mb-4 text-xs text-red-300">{msg}</p>}
      <Panel title="Alerts" sub="Open first. Each one says what happened and what to do.">
        {loading && !data ? <Empty>Loading…</Empty> : error ? <Empty>{error}</Empty> : !alerts.length ? <Empty>No store alerts. Every payment was granted cleanly.</Empty> : (
          <ul className="divide-y divide-white/5">
            {alerts.map(a => {
              const k = KIND[a.kind] ?? { label: a.kind, tone: 'info' as const, what: () => 'Unrecognized alert.', todo: 'Look it up in Stripe.' };
              const link = stripeLink(a);
              return (
                <li key={a.id} className={'py-4 flex flex-wrap gap-4 ' + (a.resolved ? 'opacity-50' : '')}>
                  <div className="flex-1 min-w-[16rem]">
                    <div className="flex items-center gap-2 mb-1">
                      <Pill tone={a.resolved ? 'mute' : k.tone}>{a.resolved ? 'Resolved' : k.label}</Pill>
                      <span className="text-[10px] text-white/30">{when(a.createdAt)}</span>
                    </div>
                    <p className="text-sm text-white/85">{k.what(a)}</p>
                    {!a.resolved && <p className="text-xs text-white/50 mt-1">{k.todo}</p>}
                    {a.resolved && a.note && <p className="text-xs text-white/50 mt-1">Note: {a.note}</p>}
                    <p className="text-[10px] text-white/30 mt-1 font-mono break-all">
                      {[a.orgId && `org ${a.orgId}`, a.uid && `user ${a.uid}`, a.subscriptionId, a.sessionId, a.chargeId].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="flex items-start gap-2">
                    {link && <a href={link} target="_blank" rel="noreferrer" className="px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-widest bg-white/5 text-white/70 hover:bg-white/10 inline-flex items-center gap-1.5">Stripe <ExternalLink size={11} /></a>}
                    {!a.resolved && <Btn tone="primary" disabled={busy === a.id} onClick={() => void resolve(a)}>{busy === a.id ? 'Saving…' : 'Mark resolved'}</Btn>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
