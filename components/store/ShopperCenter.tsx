// components/store/ShopperCenter.tsx — the store's "Saved" area: wishlist, shopping lists and the cart.
// Everything is synced to the account (services/store/shopperClient), so it matches on every device.
// The cart spans shops, but each shop checks out on its own: money goes straight to that shop.
import React, { useEffect, useState } from 'react';
import { Heart, List, ShoppingCart, Trash2, Share2, Link2, Pencil, Check, X, Minus, Plus, Store, Loader2, Copy, Sparkles } from 'lucide-react';
import { useShopper } from '../../services/store/shopperClient';
import { cartByShop, cartKey, money, savedKey, type SavedItem, type ShoppingList } from '../../services/store/shopperCore';
import { Empty } from './PurchaseHistory';

const glass: React.CSSProperties = { background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)', backdropFilter: 'blur(var(--pj-glass-blur, 18px)) saturate(160%)' };
const onBrand: React.CSSProperties = { background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)', color: '#fff' };
const soft: React.CSSProperties = { background: 'var(--pj-surface-2)', border: '1px solid var(--pj-edge)', color: 'var(--pj-text)' };
const display: React.CSSProperties = { fontFamily: 'Outfit, Inter, sans-serif' };

export type SavedSection = 'wishlist' | 'lists' | 'cart';

export interface ShopperNav {
  /** Open a shop (its page runs that shop's checkout). */
  onVisitStore: (sellerId: string) => void;
  /** Open Plajah's Plans tab (for saved plans). */
  onOpenPlans?: () => void;
  /** Open an in-app link saved with an item. */
  onOpen?: (href: string) => void;
}

export default function ShopperCenter({ section: start = 'wishlist', ...nav }: { section?: SavedSection } & ShopperNav) {
  const { doc, ready, signedIn, error } = useShopper();
  const [section, setSection] = useState<SavedSection>(start);
  useEffect(() => setSection(start), [start]);
  const count = { wishlist: doc.wishlist.length, lists: doc.lists.length, cart: doc.cart.reduce((t, l) => t + l.quantity, 0) };
  const TABS: { id: SavedSection; label: string; icon: React.ReactNode }[] = [
    { id: 'wishlist', label: 'Wishlist', icon: <Heart size={14} /> },
    { id: 'lists', label: 'Lists', icon: <List size={14} /> },
    { id: 'cart', label: 'Cart', icon: <ShoppingCart size={14} /> },
  ];

  return (
    <div style={{ color: 'var(--pj-text)' }} className="pb-16">
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <div className="flex p-1 rounded-full" style={glass} role="tablist" aria-label="Saved">
          {TABS.map(t => (
            <button key={t.id} role="tab" aria-selected={section === t.id} onClick={() => setSection(t.id)}
              className="h-[34px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-2"
              style={section === t.id ? onBrand : { color: 'var(--pj-text-muted)' }}>
              {t.icon}{t.label}{count[t.id] ? <span className="text-[10px] opacity-80">{count[t.id]}</span> : null}
            </button>
          ))}
        </div>
        <p className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>
          {!ready ? 'Loading…' : error && signedIn ? 'Can’t reach your account right now. Changes may not save until it’s back.' : signedIn ? 'Saved to your account. Same on every device.' : 'Saved on this device. Sign in to keep it on every device.'}
        </p>
      </div>
      {error && <p className="mb-3 text-xs rounded-2xl px-4 py-2" style={{ background: 'var(--pj-danger-soft)', color: 'var(--pj-danger)' }}>{error}</p>}
      {section === 'wishlist' && <Wishlist {...nav} />}
      {section === 'lists' && <Lists {...nav} />}
      {section === 'cart' && <Cart {...nav} />}
    </div>
  );
}

// ── Items ────────────────────────────────────────────────────────────────────────────────────────

function ItemRow({ item, onRemove, nav, extra }: { item: SavedItem; onRemove?: () => void; nav: ShopperNav; extra?: React.ReactNode }) {
  const open = () => {
    if (item.kind === 'plan') return nav.onOpenPlans?.();
    if (item.href) return nav.onOpen ? nav.onOpen(item.href) : window.location.assign(item.href);
    if (item.sellerId) nav.onVisitStore(item.sellerId);
  };
  return (
    <li className="rounded-[20px] p-3 flex items-center gap-3" style={glass}>
      <button type="button" onClick={open} className="flex items-center gap-3 flex-1 min-w-0 text-left">
        <span className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 grid place-items-center" style={{ background: 'var(--pj-surface-2)' }}>
          {item.image ? <img src={item.image} alt="" className="w-full h-full object-cover" loading="lazy" /> : item.kind === 'plan' ? <Sparkles size={18} style={{ color: 'var(--pj-magenta)' }} /> : <Store size={18} style={{ color: 'var(--pj-text-faint)' }} />}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-bold truncate">{item.title}</span>
          <span className="block text-xs truncate" style={{ color: 'var(--pj-text-faint)' }}>
            {item.kind === 'plan' ? 'Plajah plan' : item.sellerName || 'Shop'}{item.priceCents !== undefined ? ` · ${money(item.priceCents)}` : ''}
          </span>
          {item.note && <span className="block text-xs truncate" style={{ color: 'var(--pj-text-muted)' }}>{item.note}</span>}
        </span>
      </button>
      {extra}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${item.title}`} className="w-9 h-9 rounded-full grid place-items-center shrink-0" style={soft}><Trash2 size={14} /></button>
      )}
    </li>
  );
}

function Wishlist(nav: ShopperNav) {
  const { doc, client } = useShopper();
  if (!doc.wishlist.length) return <Empty title="Your wishlist is empty" body="Tap the heart on anything in a shop or on the Plans tab to save it here." />;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {doc.wishlist.map(i => <ItemRow key={savedKey(i)} item={i} nav={nav} onRemove={() => client.unsave(savedKey(i))} />)}
    </ul>
  );
}

// ── Lists ────────────────────────────────────────────────────────────────────────────────────────

function Lists(nav: ShopperNav) {
  const { doc, client, signedIn } = useShopper();
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<string>('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const current = doc.lists.find(l => l.id === openId);

  if (!signedIn) return <Empty title="Sign in to make shopping lists" body="Lists sync to your account and can be shared with a link: gift ideas, a supply run, a church event." />;
  if (current) return <ListDetail list={current} nav={nav} onBack={() => setOpenId('')} />;

  return (
    <div>
      <form className="flex gap-2 mb-4" onSubmit={async e => {
        e.preventDefault(); if (!name.trim()) return;
        setBusy(true); setErr('');
        const r = await client.createList(name);
        setBusy(false);
        if (r.ok === false) setErr(r.error); else setName('');
      }}>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="New list, like “Birthday ideas”" aria-label="New list name"
          className="flex-1 min-w-0 h-[42px] px-4 rounded-full text-sm outline-none" style={{ ...glass, color: 'var(--pj-text)' }} />
        <button type="submit" disabled={!name.trim() || busy} className="h-[42px] px-5 rounded-full text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50" style={onBrand}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Make list
        </button>
      </form>
      {err && <p className="mb-3 text-xs" style={{ color: 'var(--pj-danger)' }}>{err}</p>}
      {!doc.lists.length ? <Empty title="No lists yet" body="Make a list, then use “Add to a list” on any item." /> : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {doc.lists.map(l => (
            <li key={l.id}>
              <button type="button" onClick={() => setOpenId(l.id)} className="w-full text-left rounded-[24px] p-4" style={glass}>
                <div className="flex -space-x-2 mb-3 h-10">
                  {l.items.slice(0, 4).map(i => (
                    <span key={savedKey(i)} className="w-10 h-10 rounded-xl overflow-hidden grid place-items-center" style={{ background: 'var(--pj-surface-2)', border: '2px solid var(--bg-color, #000)' }}>
                      {i.image ? <img src={i.image} alt="" className="w-full h-full object-cover" /> : <Store size={14} style={{ color: 'var(--pj-text-faint)' }} />}
                    </span>
                  ))}
                </div>
                <p className="text-base font-black truncate" style={display}>{l.name}</p>
                <p className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>{l.items.length} item{l.items.length === 1 ? '' : 's'}{l.shareToken ? ' · Shared by link' : ''}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const shareUrl = (token: string) => `${typeof window !== 'undefined' ? window.location.origin : ''}/?view=store&list=${token}`;

function ListDetail({ list, nav, onBack }: { list: ShoppingList; nav: ShopperNav; onBack: () => void }) {
  const { client } = useShopper();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(list.name);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState('');
  const run = async (p: Promise<{ ok: boolean; error?: string }>) => { setErr(''); const r: any = await p; if (r.ok === false) setErr(r.error); return r.ok; };

  return (
    <div>
      <button type="button" onClick={onBack} className="text-xs font-bold mb-3" style={{ color: 'var(--pj-text-muted)' }}>← All lists</button>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {editing ? (
          <form className="flex gap-2 flex-1 min-w-[14rem]" onSubmit={async e => { e.preventDefault(); if (await run(client.renameList(list.id, name))) setEditing(false); }}>
            <input value={name} onChange={e => setName(e.target.value)} maxLength={80} aria-label="List name" autoFocus
              className="flex-1 min-w-0 h-[42px] px-4 rounded-full text-sm outline-none" style={{ ...glass, color: 'var(--pj-text)' }} />
            <button type="submit" aria-label="Save name" className="w-[42px] h-[42px] rounded-full grid place-items-center" style={onBrand}><Check size={16} /></button>
            <button type="button" aria-label="Cancel" onClick={() => { setEditing(false); setName(list.name); }} className="w-[42px] h-[42px] rounded-full grid place-items-center" style={soft}><X size={16} /></button>
          </form>
        ) : (
          <h3 className="text-2xl font-black flex-1 min-w-0 truncate" style={display}>{list.name}</h3>
        )}
        {!editing && <button type="button" onClick={() => setEditing(true)} className="h-[34px] px-3 rounded-full text-xs font-bold inline-flex items-center gap-1.5" style={soft}><Pencil size={12} /> Rename</button>}
        {confirmDelete ? (
          <span className="inline-flex gap-1.5">
            <button type="button" onClick={async () => { if (await run(client.deleteList(list.id))) onBack(); }} className="h-[34px] px-3 rounded-full text-xs font-bold text-white" style={{ background: 'var(--pj-danger)' }}>Delete list</button>
            <button type="button" onClick={() => setConfirmDelete(false)} className="h-[34px] px-3 rounded-full text-xs font-bold" style={soft}>Keep</button>
          </span>
        ) : <button type="button" onClick={() => setConfirmDelete(true)} className="h-[34px] px-3 rounded-full text-xs font-bold inline-flex items-center gap-1.5" style={soft}><Trash2 size={12} /> Delete</button>}
      </div>

      <div className="rounded-[20px] p-4 mb-4 flex flex-wrap items-center gap-3" style={glass}>
        <Share2 size={16} style={{ color: 'var(--pj-text-muted)' }} />
        <div className="flex-1 min-w-[12rem]">
          <p className="text-sm font-bold">{list.shareToken ? 'Anyone with the link can view this list' : 'Only you can see this list'}</p>
          <p className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>{list.shareToken ? 'They see items and prices, not your notes. Turning sharing off breaks the link for good.' : 'Share it for gift ideas or a group shopping run.'}</p>
        </div>
        {list.shareToken && (
          <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(shareUrl(list.shareToken!)); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { setErr(shareUrl(list.shareToken!)); } }}
            className="h-[34px] px-3 rounded-full text-xs font-bold inline-flex items-center gap-1.5" style={soft}>
            {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy link'}
          </button>
        )}
        <button type="button" onClick={() => run(client.shareList(list.id, !list.shareToken))} className="h-[34px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5" style={list.shareToken ? soft : onBrand}>
          <Link2 size={12} /> {list.shareToken ? 'Stop sharing' : 'Share by link'}
        </button>
      </div>
      {err && <p className="mb-3 text-xs break-all" style={{ color: 'var(--pj-danger)' }}>{err}</p>}

      {!list.items.length ? <Empty title="This list is empty" body="Use “Add to a list” on any item in a shop or on the Plans tab." /> : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {list.items.map(i => <ItemRow key={savedKey(i)} item={i} nav={nav} onRemove={() => client.removeFromList(list.id, savedKey(i))} />)}
        </ul>
      )}
    </div>
  );
}

// ── Cart ─────────────────────────────────────────────────────────────────────────────────────────

function Cart(nav: ShopperNav) {
  const { doc, client } = useShopper();
  const groups = cartByShop(doc.cart);
  if (!groups.length) return <Empty title="Your cart is empty" body="Add things from any shop. Your cart follows you to every device." />;
  return (
    <div className="space-y-4">
      <p className="text-xs" style={{ color: 'var(--pj-text-muted)' }}>
        Your cart can hold items from several shops. Each shop checks out on its own because your money goes straight to that shop. The shop confirms prices and stock at checkout.
      </p>
      {groups.map(g => (
        <section key={g.sellerId} className="rounded-[24px] p-4" style={glass} aria-label={`${g.sellerName} cart`}>
          <div className="flex items-center gap-2 mb-3">
            <Store size={16} style={{ color: 'var(--pj-text-muted)' }} />
            <h3 className="flex-1 text-base font-black truncate" style={display}>{g.sellerName}</h3>
            <span className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>{g.count} item{g.count === 1 ? '' : 's'}</span>
          </div>
          <ul className="space-y-2">
            {g.lines.map(l => {
              const k = cartKey(l);
              return (
                <li key={k} className="flex items-center gap-3">
                  <span className="w-12 h-12 rounded-xl overflow-hidden shrink-0 grid place-items-center" style={{ background: 'var(--pj-surface-2)' }}>
                    {l.image ? <img src={l.image} alt="" className="w-full h-full object-cover" loading="lazy" /> : <Store size={14} style={{ color: 'var(--pj-text-faint)' }} />}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold truncate">{l.title}</p>
                    <p className="text-xs" style={{ color: 'var(--pj-text-faint)' }}>{l.variantName ? `${l.variantName} · ` : ''}{money(l.priceCents)} each</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label={`One fewer ${l.title}`} disabled={l.quantity <= 1} onClick={() => client.setQty(k, l.quantity - 1)} className="w-8 h-8 rounded-full grid place-items-center disabled:opacity-40" style={soft}><Minus size={12} /></button>
                    <span className="w-6 text-center text-sm font-bold tabular-nums" aria-label="Quantity">{l.quantity}</span>
                    <button type="button" aria-label={`One more ${l.title}`} onClick={() => client.setQty(k, l.quantity + 1)} className="w-8 h-8 rounded-full grid place-items-center" style={soft}><Plus size={12} /></button>
                  </div>
                  <button type="button" aria-label={`Remove ${l.title}`} onClick={() => client.removeLine(k)} className="w-8 h-8 rounded-full grid place-items-center" style={soft}><Trash2 size={12} /></button>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p className="flex-1 text-sm" style={{ color: 'var(--pj-text-muted)' }}>Subtotal <span className="font-black text-base" style={{ ...display, color: 'var(--pj-text)' }}>{money(g.subtotalCents)}</span> <span className="text-xs">before shipping and tax</span></p>
            <button type="button" onClick={() => nav.onVisitStore(g.sellerId)} className="h-[42px] px-5 rounded-full text-sm font-bold inline-flex items-center gap-2" style={onBrand}>
              <ShoppingCart size={14} /> Check out at {g.sellerName}
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}

// ── Shared list (public link) ────────────────────────────────────────────────────────────────────

export function SharedListView({ token, ...nav }: { token: string } & ShopperNav) {
  const { client } = useShopper();
  const [state, setState] = useState<{ list?: { name: string; ownerName: string; updatedAt: number; items: SavedItem[] }; error?: string } | null>(null);
  useEffect(() => { let live = true; client.sharedList(token).then(r => { if (live) setState(r.ok === false ? { error: r.error } : { list: r.list }); }); return () => { live = false; }; }, [client, token]);
  if (!state) return <div className="py-16 grid place-items-center" style={{ color: 'var(--pj-text-faint)' }}><Loader2 className="animate-spin" size={20} /></div>;
  if (state.error || !state.list) return <Empty title="This list isn’t available" body={state.error || 'The owner may have stopped sharing it.'} />;
  const l = state.list;
  return (
    <div style={{ color: 'var(--pj-text)' }} className="pb-16">
      <p className="text-[10px] font-bold uppercase tracking-[0.4em]" style={{ color: 'var(--pj-accent-ink, var(--pj-orange))' }}>Shared list</p>
      <h2 className="mt-2 text-3xl font-black" style={display}>{l.name}</h2>
      <p className="text-xs mb-5" style={{ color: 'var(--pj-text-faint)' }}>{l.ownerName ? `From ${l.ownerName} · ` : ''}{l.items.length} item{l.items.length === 1 ? '' : 's'}</p>
      <SharedItems items={l.items} nav={nav} />
    </div>
  );
}

function SharedItems({ items, nav }: { items: SavedItem[]; nav: ShopperNav }) {
  const { client } = useShopper();
  if (!items.length) return <Empty title="Nothing on this list yet" body="Check back later." />;
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {items.map(i => (
        <ItemRow key={savedKey(i)} item={i} nav={nav}
          extra={<button type="button" onClick={() => client.toggleSave(i)} aria-label={`Save ${i.title} to your wishlist`} className="w-9 h-9 rounded-full grid place-items-center shrink-0" style={soft}><Heart size={14} fill={client.isSaved(i) ? 'currentColor' : 'none'} /></button>} />
      ))}
    </ul>
  );
}
