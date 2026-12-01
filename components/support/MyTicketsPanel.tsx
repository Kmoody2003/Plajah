// components/support/MyTicketsPanel.tsx — Settings → Help & support.
// Start a chat with Aria, and see every ticket with where it stands. Opening one continues it in the
// Aria Support chat (BugReportButton listens for OPEN_BUG_REPORT).
import React, { useEffect, useState } from 'react';
import { ChevronRight, Loader2, MessageCircle, Sparkles } from 'lucide-react';
import { supportClient, type SupportClient } from '../../services/support/supportClient';
import type { TicketView } from '../../services/support/supportTypes';

const glass: React.CSSProperties = { background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)', backdropFilter: 'blur(var(--pj-glass-blur, 18px)) saturate(160%)' };
const onBrand: React.CSSProperties = { background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)', color: '#fff' };
const eyebrow: React.CSSProperties = { color: 'var(--pj-accent-ink, var(--pj-orange))' };
const STATUS: Record<TicketView['status'], { label: string; color: string }> = {
  open: { label: 'Aria is on it', color: 'var(--pj-info)' },
  waiting_on_you: { label: 'Waiting on you', color: 'var(--pj-warning)' },
  waiting_on_owner: { label: 'With a person', color: 'var(--pj-lilac)' },
  resolved: { label: 'Solved', color: 'var(--pj-success)' },
  closed: { label: 'Closed', color: 'var(--pj-text-faint)' },
};

const openChat = (ticketId?: string) => window.dispatchEvent(new CustomEvent('OPEN_BUG_REPORT', { detail: ticketId ? { ticketId } : {} }));

export default function MyTicketsPanel({ client = supportClient }: { client?: SupportClient }) {
  const [tickets, setTickets] = useState<TicketView[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    const load = () => client.mine().then(r => { if (!live) return; if (r.ok) { setTickets(r.tickets); setErr(''); } else { setTickets([]); setErr(r.error); } });
    void load();
    // Refresh when the chat closes or the tab comes back, so new replies show without a reload.
    const onFocus = () => { void load(); };
    window.addEventListener('focus', onFocus);
    return () => { live = false; window.removeEventListener('focus', onFocus); };
  }, [client]);

  const active = (tickets || []).filter(t => t.status !== 'resolved' && t.status !== 'closed');
  const done = (tickets || []).filter(t => t.status === 'resolved' || t.status === 'closed');

  return (
    <div className="space-y-6" style={{ color: 'var(--pj-text)' }}>
      <section className="rounded-[24px] p-5 flex flex-wrap items-center gap-4" style={glass}>
        <span className="w-11 h-11 rounded-full grid place-items-center shrink-0" style={onBrand} aria-hidden><Sparkles size={18} /></span>
        <div className="flex-1 min-w-[14rem]">
          <p className="text-[10px] font-bold uppercase tracking-[0.4em]" style={eyebrow}>Help & support</p>
          <p className="mt-1 text-sm font-semibold">Ask Aria — Plajah’s AI support</p>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--pj-text-muted)' }}>She answers right away, fixes what she can, and hands anything about money, safety or your account’s security to a person.</p>
        </div>
        <button type="button" onClick={() => openChat()} className="h-[38px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-2" style={onBrand}>
          <MessageCircle size={14} /> Start a chat
        </button>
      </section>

      {tickets === null ? (
        <div className="py-8 grid place-items-center" style={{ color: 'var(--pj-text-faint)' }}><Loader2 size={18} className="animate-spin" /></div>
      ) : (
        <>
          <TicketList title="Open" tickets={active} empty={err || 'Nothing open. If something goes wrong, start a chat and Aria will pick it up.'} />
          {done.length > 0 && <TicketList title="Solved" tickets={done} />}
        </>
      )}
    </div>
  );
}

function TicketList({ title, tickets, empty }: { title: string; tickets: TicketView[]; empty?: string }) {
  return (
    <section className="rounded-[24px] p-5" style={glass} aria-label={`${title} tickets`}>
      <p className="text-[10px] font-bold uppercase tracking-[0.4em]" style={eyebrow}>{title}</p>
      {tickets.length === 0 ? (
        <p className="mt-3 text-sm" style={{ color: 'var(--pj-text-muted)' }}>{empty}</p>
      ) : (
        <ul className="mt-2 divide-y" style={{ borderColor: 'var(--pj-edge)' }}>
          {tickets.map(t => {
            const last = [...t.messages].reverse().find(m => m.from !== 'system');
            return (
              <li key={t.id} style={{ borderColor: 'var(--pj-edge)' }}>
                <button type="button" onClick={() => openChat(t.id)} className="w-full py-3 flex items-center gap-3 text-left">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {t.unread && <span className="inline-block w-2 h-2 rounded-full mr-2 align-middle" style={{ background: 'var(--pj-magenta)' }} aria-label="New reply" />}
                      {t.subject}
                    </p>
                    <p className="text-xs truncate mt-0.5" style={{ color: 'var(--pj-text-muted)' }}>
                      {last ? `${last.from === 'user' ? 'You' : last.from === 'owner' ? 'Plajah' : 'Aria'}: ${last.text}` : ''}
                    </p>
                    <p className="text-[11px] mt-1" style={{ color: 'var(--pj-text-faint)' }}>
                      <span style={{ color: STATUS[t.status].color }}>●</span> {STATUS[t.status].label} · {t.ref} · {new Date(t.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <ChevronRight size={15} style={{ color: 'var(--pj-text-faint)' }} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
