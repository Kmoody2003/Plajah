// Small shared pieces for the Museion research screens.
import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { IconButton } from '../../ui';

export const muted: React.CSSProperties = { color: 'var(--on-surface-variant)' };
export const TONE = { good: 'var(--pj-success)', warn: 'var(--pj-warning)', bad: 'var(--pj-danger)', info: 'var(--pj-cyan)', quiet: 'var(--on-surface-variant)' } as const;
export type Tone = keyof typeof TONE;

export const Badge: React.FC<{ tone?: Tone; children: React.ReactNode }> = ({ tone = 'quiet', children }) => (
  <span className="type-body-sm" style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', padding: '4px 10px', borderRadius: 'var(--pj-radius-full)', background: 'var(--pj-glass-2)', border: '1px solid var(--pj-border)', color: 'var(--text-primary)' }}>
    <span aria-hidden style={{ width: 7, height: 7, borderRadius: 99, background: TONE[tone], flexShrink: 0 }} />{children}
  </span>
);

export const Page: React.FC<{ title: string; lead: string; onBack: () => void; children: React.ReactNode }> = ({ title, lead, onBack, children }) => (
  <div style={{ maxWidth: 960, margin: '0 auto', padding: '24px max(16px, env(safe-area-inset-right)) 96px max(16px, env(safe-area-inset-left))', color: 'var(--text-primary)' }}>
    <header style={{ display: 'flex', gap: 14, alignItems: 'flex-start', marginBottom: 24 }}>
      <IconButton aria-label="Back" variant="ghost" onClick={onBack}><ArrowLeft /></IconButton>
      <div style={{ minWidth: 0 }}>
        <h1 className="type-headline-md" style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 800, letterSpacing: '-0.02em', margin: 0 }}>{title}</h1>
        <p className="type-body-md" style={{ ...muted, margin: '6px 0 0', maxWidth: 640 }}>{lead}</p>
      </div>
    </header>
    {children}
  </div>
);

/** Slides a sideways row so the chosen item is in view. */
function useMiddle(at: number) {
  const row = React.useRef<any>(null);
  React.useEffect(() => { const r = row.current as HTMLElement | null, el = r?.children[at] as HTMLElement | undefined; if (r && el) r.scrollLeft += el.getBoundingClientRect().left - r.getBoundingClientRect().left - (r.clientWidth - el.clientWidth) / 2; }, [at]);
  return row;
}
export const Tabs = <T extends string>({ items, value, onChange, label }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; label: string }) => {
  const row = useMiddle(items.findIndex(t => t[0] === value));
  return <div ref={row} role="tablist" aria-label={label} style={{ display: 'flex', gap: 6, overflowX: 'auto', marginBottom: 20, scrollbarWidth: 'none' }}>
    {items.map(([id, text]) => (
      <button key={id} role="tab" aria-selected={value === id} onClick={() => onChange(id)} className="type-label-lg"
        style={{ flexShrink: 0, minHeight: 42, padding: '0 18px', borderRadius: 'var(--pj-radius-full)', cursor: 'pointer', color: 'var(--text-primary)', background: value === id ? 'var(--pj-glass-4)' : 'transparent', border: `1px solid ${value === id ? 'var(--pj-border-strong)' : 'transparent'}` }}>{text}</button>
    ))}
  </div>;
};

export const Select: React.FC<{ label: string; value: string; onChange: (v: string) => void; options: Record<string, string>; placeholder?: string }> = ({ label, value, onChange, options, placeholder }) => (
  <label className="type-label-lg" style={{ display: 'grid', gap: 8 }}>{label}
    <select value={value} onChange={e => onChange(e.target.value)} className="pj-input" style={{ width: '100%', minHeight: 44, padding: '0 14px', borderRadius: 'var(--pj-radius-md)', background: 'var(--pj-glass-2)', color: 'var(--text-primary)', border: '1px solid var(--pj-border)' }}>
      {placeholder && <option value="" style={{ color: '#111', background: '#fff' }}>{placeholder}</option>}
      {Object.entries(options).map(([k, v]) => <option key={k} value={k} style={{ color: '#111', background: '#fff' }}>{v}</option>)}
    </select>
  </label>
);

/** Where a project is, as a strip. On a phone it slides along to the stage you are on. */
export const Stages: React.FC<{ items: readonly (readonly [string, string])[]; now: string }> = ({ items, now }) => {
  const at = items.findIndex(s => s[0] === now), row = useMiddle(at);
  return <ol ref={row} className="mu-list mu-stages" aria-label="Stages">{items.map(([k, l], i) => <li key={k} data-on={i <= at ? '' : undefined} aria-current={i === at ? 'step' : undefined}>{l}</li>)}</ol>;
};
export const Problem: React.FC<{ children?: React.ReactNode }> = ({ children }) => (children ? <p role="alert" className="type-body-md" style={{ color: 'var(--pj-danger)', margin: '12px 0 0' }}>{children}</p> : null);
export const when = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const whenExact = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
/** Only ever link to web addresses. */
export const safeUrl = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);
