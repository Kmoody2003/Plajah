// components/store/SaveButton.tsx — heart to save to the wishlist, plus "Add to a list".
// Works on any shop item, merch, content or a Plajah plan. Synced to the account (services/store/shopperClient).
import React, { useEffect, useRef, useState } from 'react';
import { Heart, ListPlus, Check, Plus, Loader2 } from 'lucide-react';
import { useShopper } from '../../services/store/shopperClient';
import { savedKey, type SavedItem } from '../../services/store/shopperCore';

type Item = Omit<SavedItem, 'addedAt'>;

export default function SaveButton({ item, size = 'md', showLists = true, className = '' }: { item: Item; size?: 'sm' | 'md'; showLists?: boolean; className?: string }) {
  const { doc, client, signedIn } = useShopper();
  const saved = doc.wishlist.some(w => savedKey(w) === savedKey(item));
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const box = size === 'sm' ? 'w-8 h-8' : 'w-[38px] h-[38px]';
  const icon = size === 'sm' ? 14 : 16;
  const stop = (e: React.SyntheticEvent) => { e.stopPropagation(); e.preventDefault(); };

  return (
    // Only stop the click reaching the card underneath; preventDefault here would also cancel the list form's submit.
    <div className={`relative inline-flex items-center gap-1.5 ${className}`} onClick={e => e.stopPropagation()}>
      <button type="button" aria-pressed={saved} aria-label={saved ? `Remove ${item.title} from wishlist` : `Save ${item.title} to wishlist`}
        title={saved ? 'Saved to your wishlist' : 'Save to wishlist'}
        onClick={async e => { stop(e); const r = await client.toggleSave(item); setMsg(r.ok === false ? r.error : ''); }}
        className={`${box} rounded-full grid place-items-center transition-all backdrop-blur-md`}
        style={{ background: saved ? 'var(--pj-magenta-soft)' : 'var(--pj-surface-2, rgba(255,255,255,.08))', border: '1px solid var(--pj-edge)', color: saved ? '#ff4d8d' : 'var(--pj-text)' }}>
        <Heart size={icon} fill={saved ? 'currentColor' : 'none'} />
      </button>
      {showLists && (
        <button type="button" aria-label={`Add ${item.title} to a list`} aria-expanded={open} title="Add to a list"
          onClick={e => { stop(e); setOpen(o => !o); }}
          className={`${box} rounded-full grid place-items-center transition-all backdrop-blur-md`}
          style={{ background: 'var(--pj-surface-2, rgba(255,255,255,.08))', border: '1px solid var(--pj-edge)', color: 'var(--pj-text)' }}>
          <ListPlus size={icon} />
        </button>
      )}
      {open && <ListMenu item={item} signedIn={signedIn} onClose={() => setOpen(false)} />}
      {msg && <span role="status" className="absolute top-full mt-1 right-0 z-30 w-56 text-[11px] rounded-xl px-3 py-2 shadow-lg" style={{ background: 'var(--card-bg, #111)', border: '1px solid var(--pj-edge)', color: 'var(--pj-text)' }}>{msg}</span>}
    </div>
  );
}

function ListMenu({ item, signedIn, onClose }: { item: Item; signedIn: boolean; onClose: () => void }) {
  const { doc, client } = useShopper();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const key = savedKey(item);

  useEffect(() => {
    const off = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [onClose]);

  const toggle = async (id: string, has: boolean) => {
    setBusy(id); setErr('');
    const r = has ? await client.removeFromList(id, key) : await client.addToList(id, item);
    if (r.ok === false) setErr(r.error);
    setBusy('');
  };
  const make = async () => {
    if (!name.trim()) return;
    setBusy('new'); setErr('');
    const r = await client.createList(name);
    if (r.ok === false) { setErr(r.error); setBusy(''); return; }
    if (r.id) await client.addToList(r.id, item);
    setName(''); setBusy('');
  };

  return (
    <div ref={ref} role="dialog" aria-label="Add to a list"
      className="absolute top-full right-0 mt-2 z-40 w-64 rounded-2xl p-3 shadow-2xl text-left"
      style={{ background: 'var(--card-bg, #121212)', border: '1px solid var(--pj-edge)', color: 'var(--pj-text)', backdropFilter: 'blur(var(--pj-glass-blur, 18px))' }}>
      <p className="text-[10px] font-bold uppercase tracking-[0.3em] mb-2" style={{ color: 'var(--pj-text-faint)' }}>Add to a list</p>
      {!signedIn ? (
        <p className="text-xs" style={{ color: 'var(--pj-text-muted)' }}>Sign in to make lists. They sync to every device you use.</p>
      ) : (
        <>
          <ul className="max-h-52 overflow-y-auto space-y-1">
            {doc.lists.length === 0 && <li className="text-xs py-1" style={{ color: 'var(--pj-text-muted)' }}>No lists yet. Make one below.</li>}
            {doc.lists.map(l => {
              const has = l.items.some(i => savedKey(i) === key);
              return (
                <li key={l.id}>
                  <button type="button" onClick={() => toggle(l.id, has)} className="w-full flex items-center gap-2 px-2 py-2 rounded-xl text-sm hover:bg-[color:var(--pj-surface-2)]">
                    <span className="w-5 h-5 rounded-md grid place-items-center shrink-0" style={has ? { background: 'var(--pj-grad-brand)', color: '#fff' } : { border: '1px solid var(--pj-edge)' }}>
                      {busy === l.id ? <Loader2 size={11} className="animate-spin" /> : has ? <Check size={12} /> : null}
                    </span>
                    <span className="flex-1 truncate text-left">{l.name}</span>
                    <span className="text-[11px]" style={{ color: 'var(--pj-text-faint)' }}>{l.items.length}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <form className="mt-2 flex gap-1.5" onSubmit={e => { e.preventDefault(); void make(); }}>
            <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="New list name" aria-label="New list name"
              className="flex-1 min-w-0 h-9 px-3 rounded-full text-sm outline-none" style={{ background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)', color: 'var(--pj-text)' }} />
            <button type="submit" aria-label="Create list" disabled={!name.trim() || busy === 'new'} className="h-9 w-9 rounded-full grid place-items-center text-white disabled:opacity-50" style={{ background: 'var(--pj-grad-brand)' }}>
              {busy === 'new' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            </button>
          </form>
        </>
      )}
      {err && <p className="mt-2 text-[11px]" style={{ color: 'var(--pj-danger)' }}>{err}</p>}
    </div>
  );
}
