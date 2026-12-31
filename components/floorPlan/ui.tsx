import React from 'react';

export const ACCENT = '#FF8C00';
export const usd = (n: number) => `$${Math.round(n).toLocaleString()}`;

export function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between"><h3 className="text-[10px] font-black uppercase tracking-[0.16em] text-white/45">{title}</h3>{right}</div>
      {children}
    </section>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-semibold text-white/60">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-white/35">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-lg bg-white/[0.05] border border-white/10 px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-[#FF8C00]/60 focus:bg-white/[0.07]';

export function Btn({ children, onClick, kind = 'ghost', disabled, title, className = '', type = 'button' }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'subtle'; disabled?: boolean; title?: string; className?: string; type?: 'button' | 'submit' }) {
  const k = { primary: 'bg-[#FF8C00] text-black hover:bg-[#ffa33a]', ghost: 'bg-white/[0.06] text-white/85 hover:bg-white/[0.12] border border-white/10', danger: 'bg-red-500/15 text-red-300 hover:bg-red-500/25 border border-red-500/30', subtle: 'text-white/60 hover:text-white hover:bg-white/[0.06]' }[kind];
  return <button type={type} title={title} disabled={disabled} onClick={onClick} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition disabled:opacity-40 disabled:pointer-events-none ${k} ${className}`}>{children}</button>;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} aria-pressed={on} className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${on ? 'border-[#FF8C00]/50 bg-[#FF8C00]/10 text-white' : 'border-white/10 bg-white/[0.03] text-white/55 hover:text-white/80'}`}>
      <span>{label}</span><span className={`h-3.5 w-6 rounded-full p-0.5 transition ${on ? 'bg-[#FF8C00]' : 'bg-white/15'}`}><span className={`block h-2.5 w-2.5 rounded-full bg-white transition ${on ? 'translate-x-2.5' : ''}`} /></span>
    </button>
  );
}

export function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'good' | 'warn' | 'bad' }) {
  const c = tone === 'good' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-300' : tone === 'bad' ? 'text-red-300' : 'text-white';
  return <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-2.5 py-2"><div className="text-[9px] font-bold uppercase tracking-wider text-white/40">{label}</div><div className={`text-[15px] font-black ${c}`}>{value}</div></div>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-white/10 p-3 text-[11px] leading-relaxed text-white/45">{children}</p>;
}

export function download(name: string, data: string | Blob, mime = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type: mime }) : data;
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
}
