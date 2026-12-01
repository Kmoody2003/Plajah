// components/store/PurchaseHistory.tsx — everything someone bought on Plajah, in one list:
// shop orders, merch, music/films/books, tickets, credit packs, plans, Plajah+ and top-ups.
// Receipts come from Stripe; status and refunds from Plajah's own records (routes/shopperAccount.ts).
import React, { useEffect, useMemo, useState } from 'react';
import { Receipt, Search, Loader2, ExternalLink, FileText, Package, AlertTriangle, RotateCcw } from 'lucide-react';
import { useShopper } from '../../services/store/shopperClient';
import { filterPurchases, KIND_LABEL, money, STATUS_LABEL, type Purchase, type PurchaseKind, type PurchaseStatus } from '../../services/store/shopperCore';

const glass: React.CSSProperties = { background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)', backdropFilter: 'blur(var(--pj-glass-blur, 18px)) saturate(160%)' };
const SOURCE_LABEL: Record<string, string> = { shop: 'shop orders', merch: 'merch', tickets: 'tickets', content: 'music, films and books', stripe: 'receipts from Stripe' };
const KINDS: (PurchaseKind | 'all')[] = ['all', 'shop', 'merch', 'content', 'ticket', 'credits', 'plan', 'plus', 'topup'];

// Status ink is mixed with the theme's text colour, so it stays readable on light and dark grounds.
const ink = (c: string) => `color-mix(in srgb, var(${c}) 62%, var(--pj-text))`;
const tone = (s: PurchaseStatus): React.CSSProperties =>
  s === 'paid' ? { background: 'var(--pj-success-soft)', color: ink('--pj-success') }
  : s === 'refunded' || s === 'partially_refunded' ? { background: 'var(--pj-info-soft)', color: ink('--pj-info') }
  : s === 'pending' ? { background: 'var(--pj-warning-soft)', color: ink('--pj-warning') }
  : { background: 'var(--pj-danger-soft)', color: ink('--pj-danger') };

export default function PurchaseHistory({ compact = false, limit, onOpen }: { compact?: boolean; limit?: number; onOpen?: (href: string) => void }) {
  const { client, signedIn, ready } = useShopper();
  const [rows, setRows] = useState<Purchase[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [kind, setKind] = useState<PurchaseKind | 'all'>('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!ready) return;
    if (!signedIn) { setRows([]); return; }
    let live = true;
    // Just back from Stripe Checkout: skip the server's one-minute cache so the new purchase shows.
    client.purchases(/[?&](order|checkout)=success/.test(window.location.search)).then(r => {
      if (!live) return;
      if (r.ok === false) { setErr(r.error); setRows([]); return; }
      setRows(r.purchases);
      setFailed(Object.entries(r.sources).filter(([, v]) => v === 'failed').map(([k]) => k));
    });
    return () => { live = false; };
  }, [client, signedIn, ready]);

  const shown = useMemo(() => {
    const f = filterPurchases(rows || [], { kind, q });
    return limit ? f.slice(0, limit) : f;
  }, [rows, kind, q, limit]);
  const kindsPresent = useMemo(() => new Set((rows || []).map(r => r.kind)), [rows]);
  const open = (href: string) => (onOpen ? onOpen(href) : window.location.assign(href));

  if (!ready || rows === null) return <div className="py-16 grid place-items-center" style={{ color: 'var(--pj-text-faint)' }}><Loader2 className="animate-spin" size={20} /></div>;
  if (!signedIn) return <Empty title="Sign in to see your purchases" body="Everything you buy on Plajah shows here with its receipt." />;

  return (
    <div style={{ color: 'var(--pj-text)' }}>
      {!compact && (
        <div className="flex flex-col gap-3 mb-4">
          <label className="flex-1 flex items-center gap-2 h-[42px] px-4 rounded-full" style={glass}>
            <Search size={14} style={{ color: 'var(--pj-text-faint)' }} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search purchases" aria-label="Search purchases"
              className="flex-1 min-w-0 bg-transparent outline-none text-sm border-0 shadow-none" style={{ color: 'var(--pj-text)', background: 'transparent' }} />
          </label>
          <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Purchase type">
            {KINDS.filter(k => k === 'all' || kindsPresent.has(k)).map(k => (
              <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
                className="shrink-0 h-[34px] px-4 rounded-full text-xs font-bold whitespace-nowrap"
                style={kind === k ? { background: 'var(--pj-grad-brand)', color: '#fff', boxShadow: 'var(--pj-glow-brand)' } : { ...glass, color: 'var(--pj-text-muted)' }}>
                {k === 'all' ? 'All' : KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </div>
      )}

      {err && <Notice icon={<AlertTriangle size={14} />} text={err} />}
      {failed.length > 0 && <Notice icon={<AlertTriangle size={14} />} text={`Some purchases couldn’t load right now (${failed.map(f => SOURCE_LABEL[f] || f).join(', ')}). Refresh to try again. Nothing is lost.`} />}

      {shown.length === 0 ? (
        <Empty title={rows.length ? 'Nothing matches' : 'No purchases yet'} body={rows.length ? 'Try another search or type.' : 'When you buy something on Plajah, its receipt lands here.'} />
      ) : (
        <ul className="space-y-2">
          {shown.map(p => (
            <li key={p.id} className="rounded-[20px] p-4 flex flex-col sm:flex-row sm:items-center gap-3" style={glass}>
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <span className="w-10 h-10 rounded-2xl grid place-items-center shrink-0" style={{ background: 'var(--pj-surface-2)' }}>
                  {p.kind === 'shop' || p.kind === 'merch' ? <Package size={16} /> : <Receipt size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold truncate">{p.title}</p>
                  <p className="text-xs truncate" style={{ color: 'var(--pj-text-faint)' }}>
                    {KIND_LABEL[p.kind]}{p.seller ? ` · ${p.seller}` : ''}{p.detail ? ` · ${p.detail}` : ''} · {p.at ? new Date(p.at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : ''}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-[0.15em] px-2 py-0.5 rounded-full" style={tone(p.status)}>{STATUS_LABEL[p.status]}</span>
                    {p.fulfillment && <span className="text-[10px] font-bold uppercase tracking-[0.15em] px-2 py-0.5 rounded-full" style={{ background: 'var(--pj-surface-2)', color: 'var(--pj-text-muted)' }}>{p.fulfillment}</span>}
                    {p.refundedCents > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1" style={{ background: 'var(--pj-info-soft)', color: ink('--pj-info') }}><RotateCcw size={10} /> {money(p.refundedCents, p.currency)} back to your card</span>}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 sm:flex-col sm:items-end">
                <p className="text-base font-black tabular-nums" style={{ fontFamily: 'Outfit, Inter, sans-serif' }}>{money(p.amountCents, p.currency)}</p>
                <div className="flex gap-1.5 ml-auto sm:ml-0">
                  {p.orderUrl && <LinkBtn onClick={() => open(p.orderUrl!)} icon={<Package size={12} />} label="Order" />}
                  {p.receiptUrl && <LinkBtn href={p.receiptUrl} icon={<ExternalLink size={12} />} label="Receipt" />}
                  {p.invoicePdf && <LinkBtn href={p.invoicePdf} icon={<FileText size={12} />} label="PDF" />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!compact && <p className="mt-4 text-xs" style={{ color: 'var(--pj-text-faint)' }}>Refunds go back to the card you paid with. Shop orders are refunded by the shop; ask from the order page.</p>}
    </div>
  );
}

function LinkBtn({ href, onClick, icon, label }: { href?: string; onClick?: () => void; icon: React.ReactNode; label: string }) {
  const cls = 'h-[30px] px-3 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5';
  const style: React.CSSProperties = { background: 'var(--pj-surface-2)', color: 'var(--pj-text)', border: '1px solid var(--pj-edge)' };
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className={cls} style={style}>{icon}{label}</a>
    : <button type="button" onClick={onClick} className={cls} style={style}>{icon}{label}</button>;
}

function Notice({ icon, text }: { icon: React.ReactNode; text: string }) {
  return <p className="mb-3 rounded-2xl px-4 py-2.5 text-xs flex items-center gap-2" style={{ background: 'var(--pj-warning-soft)', color: 'var(--pj-text-2)', border: '1px solid rgba(245,158,11,.3)' }}>{icon}{text}</p>;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="py-14 text-center rounded-[24px]" style={glass}>
      <p className="text-sm font-bold" style={{ color: 'var(--pj-text)' }}>{title}</p>
      <p className="mt-1 text-xs max-w-sm mx-auto" style={{ color: 'var(--pj-text-muted)' }}>{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
