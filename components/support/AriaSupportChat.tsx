// components/support/AriaSupportChat.tsx — "Help & report a problem": chat with Aria (AI support).
// Aria answers from the help articles, files a ticket with the app's recent activity attached, and hands
// anything about money, safety, legal matters, account takeovers or deletion to a person (routes/support.ts).
// Signed-out people get a short form instead; a person writes back by email.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Inbox, Loader2, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { captureContext, supportClient, type SupportClient } from '../../services/support/supportClient';
import type { AriaReply, TicketMessage, TicketView } from '../../services/support/supportTypes';
import { RepairHistory, RepairOfferCard } from './RepairCard';

const glass: React.CSSProperties = { background: 'var(--pj-surface)', border: '1px solid var(--pj-edge)', backdropFilter: 'blur(var(--pj-glass-blur, 18px)) saturate(160%)' };
const onBrand: React.CSSProperties = { background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)', color: '#fff' };
const panelBg: React.CSSProperties = { background: 'var(--bg-color, #020202)', border: '1px solid var(--pj-edge)', color: 'var(--pj-text)' };

const INTRO = 'Hi, I’m Aria — Plajah’s AI support. Tell me what’s going on in your own words. I’ll fix what I can, and anything I can’t (or shouldn’t) goes straight to a person with everything you’ve told me.';
const FEATURE_INTRO: Record<string, string> = {
  'chora-next': 'Hi, I’m Aria. What do you think of the new Chora — what works, what feels off, what’s missing? Everything you write goes to the people building it.',
};
const STATUS_LABEL: Record<TicketView['status'], string> = {
  open: 'Aria is on it', waiting_on_you: 'Waiting on you', waiting_on_owner: 'With a person', resolved: 'Solved', closed: 'Closed',
};

export interface AriaSupportChatProps {
  client?: SupportClient;
  signedIn: boolean;
  currentView?: string;
  /** Beta feedback tag from a "Give feedback" pill. */
  feature?: string;
  /** Open straight onto one of the person's tickets (from a notification). */
  ticketId?: string;
  onClose: () => void;
  /** Backup when the support service can't be reached at all (old server): files a plain bug report. */
  fallbackReport?: (text: string) => Promise<boolean>;
}

type Bubble = { id: string; from: TicketMessage['from']; text: string; pending?: boolean; failed?: boolean };

export default function AriaSupportChat({ client = supportClient, signedIn, currentView, feature, ticketId, onClose, fallbackReport }: AriaSupportChatProps) {
  const [mode, setMode] = useState<'chat' | 'list' | 'guest'>(signedIn ? 'chat' : 'guest');
  const [ticket, setTicket] = useState<TicketView | null>(null);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [lastReply, setLastReply] = useState<AriaReply | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [list, setList] = useState<TicketView[] | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const intro = (feature && FEATURE_INTRO[feature]) || INTRO;

  const showTicket = useCallback((t: TicketView) => {
    setTicket(t);
    setBubbles(t.messages.filter(m => m.from !== 'system' || m.text).map(m => ({ id: m.id, from: m.from, text: m.text })));
  }, []);

  useEffect(() => {
    if (!ticketId || !signedIn) return;
    let live = true;
    client.ticket(ticketId).then(r => { if (live && r.ok) { showTicket(r.ticket); setMode('chat'); } });
    return () => { live = false; };
  }, [client, ticketId, signedIn, showTicket]);

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [bubbles, busy]);
  useEffect(() => { if (mode === 'chat') input.current?.focus(); }, [mode, ticket?.id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [busy, onClose]);

  const openList = async () => {
    setMode('list'); setList(null);
    const r = await client.mine();
    setList(r.ok ? r.tickets : []);
    if (!r.ok) setErr(r.error);
  };

  const send = async (textArg?: string) => {
    const text = (textArg ?? draft).trim();
    if (!text || busy) return;
    setErr(''); setBusy(true); setLastReply(null);
    const tempId = `local-${Date.now()}`;
    setBubbles(b => [...b, { id: tempId, from: 'user', text, pending: true }]);
    if (!textArg) setDraft('');
    const r = await client.chat(text, ticket?.id, ticket ? undefined : captureContext(currentView, feature));
    if (r.ok) {
      showTicket(r.ticket);
      setLastReply(r.reply);
    } else if (!ticket && r.status === 404 && fallbackReport && await fallbackReport(text)) {
      // The support service isn't on this server yet: the message still reaches a person as a bug report.
      setBubbles(b => [...b.map(x => (x.id === tempId ? { ...x, pending: false } : x)),
        { id: `${tempId}-a`, from: 'aria', text: 'I couldn’t open a ticket just now, so I sent this to Plajah’s owner as a bug report with the app’s recent activity attached. Thank you for telling me.' }]);
    } else {
      setBubbles(b => b.map(x => (x.id === tempId ? { ...x, pending: false, failed: true } : x)));
      setErr(r.error);
      if (!textArg) setDraft(text);
    }
    setBusy(false);
  };

  const markSolved = async () => {
    if (!ticket || busy) return;
    setBusy(true);
    const r = await client.resolve(ticket.id);
    if (r.ok) { showTicket(r.ticket); setLastReply(null); } else setErr(r.error);
    setBusy(false);
  };

  const startNew = () => { setTicket(null); setBubbles([]); setLastReply(null); setErr(''); setMode('chat'); };

  const header = useMemo(() => (
    <div className="flex items-center gap-3 px-5 pt-4 pb-3" style={{ borderBottom: '1px solid var(--pj-edge)' }}>
      {mode === 'list' || (mode === 'chat' && ticket) ? (
        <button type="button" onClick={mode === 'list' ? () => setMode('chat') : startNew} aria-label={mode === 'list' ? 'Back to chat' : 'New conversation'}
          className="w-8 h-8 rounded-full grid place-items-center" style={{ background: 'var(--pj-surface-2)', color: 'var(--pj-text-muted)' }}>
          <ArrowLeft size={15} />
        </button>
      ) : (
        <span className="w-9 h-9 rounded-full grid place-items-center shrink-0" style={onBrand} aria-hidden><Sparkles size={16} /></span>
      )}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold leading-tight">{mode === 'list' ? 'Your tickets' : 'Aria'}</p>
        <p className="text-[11px] leading-tight truncate" style={{ color: 'var(--pj-text-faint)' }}>
          {mode === 'list' ? 'Everything you’ve asked us about' : ticket ? `${ticket.ref} · ${ticket.where}` : 'AI support · a person steps in when needed'}
        </p>
      </div>
      {signedIn && mode === 'chat' && (
        <button type="button" onClick={openList} className="h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5" style={{ background: 'var(--pj-surface-2)', color: 'var(--pj-text-muted)' }}>
          <Inbox size={13} /> Your tickets
        </button>
      )}
      <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="w-8 h-8 rounded-full grid place-items-center disabled:opacity-40" style={{ background: 'var(--pj-surface-2)', color: 'var(--pj-text-muted)' }}>
        <X size={15} />
      </button>
    </div>
  ), [mode, ticket, signedIn, busy, onClose]);

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center sm:p-4" style={{ background: 'var(--pj-scrim, rgba(0,0,0,0.5))', backdropFilter: 'blur(6px)' }}
      onClick={() => !busy && onClose()} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Aria support" onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-md h-[86vh] sm:h-[640px] rounded-t-[28px] sm:rounded-[28px] overflow-hidden flex flex-col shadow-2xl" style={panelBg}>
        {header}

        {mode === 'list' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {list === null ? (
              <div className="py-10 grid place-items-center" style={{ color: 'var(--pj-text-faint)' }}><Loader2 size={18} className="animate-spin" /></div>
            ) : list.length === 0 ? (
              <p className="text-sm py-8 text-center" style={{ color: 'var(--pj-text-muted)' }}>{err || 'No tickets yet. If anything goes wrong, I’m here.'}</p>
            ) : list.map(t => (
              <button key={t.id} type="button" onClick={() => { showTicket(t); setMode('chat'); void client.ticket(t.id).then(r => r.ok && showTicket(r.ticket)); }}
                className="w-full text-left rounded-2xl p-3.5 flex items-center gap-3" style={glass}>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{t.unread && <span className="inline-block w-2 h-2 rounded-full mr-2 align-middle" style={{ background: 'var(--pj-magenta)' }} aria-label="New reply" />}{t.subject}</p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--pj-text-faint)' }}>{t.ref} · {STATUS_LABEL[t.status]} · {new Date(t.updatedAt).toLocaleDateString()}</p>
                </div>
                <ChevronRight size={15} style={{ color: 'var(--pj-text-faint)' }} />
              </button>
            ))}
          </div>
        )}

        {mode === 'chat' && (
          <>
            <div ref={scroller} className="flex-1 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
              {!ticket && <AriaBubble text={intro} />}
              {bubbles.map(b => (
                b.from === 'user' ? (
                  <div key={b.id} className="flex justify-end">
                    <div className="max-w-[82%] rounded-[20px] rounded-br-md px-3.5 py-2.5 text-sm whitespace-pre-wrap" style={{ ...onBrand, boxShadow: 'none', opacity: b.pending ? 0.7 : 1 }}>
                      {b.text}
                      {b.failed && <span className="block text-[10px] mt-1 opacity-80">Not sent</span>}
                    </div>
                  </div>
                ) : b.from === 'system' ? (
                  <p key={b.id} className="text-center text-[11px]" style={{ color: 'var(--pj-text-faint)' }}>{b.text}</p>
                ) : (
                  <AriaBubble key={b.id} text={b.text} owner={b.from === 'owner'} />
                )
              ))}
              {busy && (
                <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--pj-text-faint)' }}>
                  <span className="w-6 h-6 rounded-full grid place-items-center" style={onBrand}><Sparkles size={11} /></span>
                  <span className="inline-flex gap-1" aria-label="Aria is typing"><Dot d={0} /><Dot d={150} /><Dot d={300} /></span>
                </div>
              )}
              {ticket?.repairs?.length ? (
                <RepairHistory client={client} ticketId={ticket.id} repairs={ticket.repairs} onTicket={t => { showTicket(t); setLastReply(null); }} onError={setErr} />
              ) : null}
              {ticket?.repairOffer && ticket.status !== 'closed' && !busy && (
                <RepairOfferCard key={`${ticket.repairOffer.repairId}-${ticket.repairOffer.at}`} client={client} ticketId={ticket.id} offer={ticket.repairOffer}
                  onTicket={showTicket} onError={setErr} onApplied={() => setLastReply({ text: '', by: 'rules', cites: [], askResolved: true })} />
              )}
              {lastReply?.askResolved && !ticket?.repairOffer && ticket?.status !== 'resolved' && !busy && (
                <div className="flex flex-wrap gap-2 pl-8">
                  <button type="button" onClick={markSolved} className="h-8 px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5" style={onBrand}><Check size={13} /> That fixed it</button>
                  <button type="button" onClick={() => send('That didn’t fix it.')} className="h-8 px-3 rounded-full text-[12px] font-semibold" style={{ ...glass, color: 'var(--pj-text)' }}>Still not working</button>
                </div>
              )}
            </div>

            <div className="px-4 pb-4 pt-2 space-y-2" style={{ borderTop: '1px solid var(--pj-edge)' }}>
              {err && <p className="text-[12px] font-medium" style={{ color: 'var(--pj-danger)' }} role="alert">{err}</p>}
              {ticket?.status === 'closed' ? (
                <button type="button" onClick={startNew} className="w-full h-11 rounded-2xl text-sm font-bold" style={onBrand}>Start a new conversation</button>
              ) : (
                <div className="flex items-end gap-2">
                  <textarea ref={input} value={draft} onChange={e => setDraft(e.target.value)} rows={2} maxLength={4000}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
                    placeholder={ticket ? 'Reply to Aria…' : 'What’s going on?'}
                    className="flex-1 resize-none rounded-2xl px-3.5 py-2.5 text-sm outline-none" style={{ ...glass, color: 'var(--pj-text)' }} aria-label="Message Aria" />
                  <button type="button" onClick={() => void send()} disabled={!draft.trim() || busy} aria-label="Send"
                    className="w-11 h-11 rounded-2xl grid place-items-center disabled:opacity-40 shrink-0" style={onBrand}>
                    {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  </button>
                </div>
              )}
              {!ticket && (
                <p className="flex items-start gap-1.5 text-[10.5px] leading-snug" style={{ color: 'var(--pj-text-faint)' }}>
                  <ShieldCheck size={12} className="shrink-0 mt-[1px]" style={{ color: 'var(--pj-success)' }} />
                  The app’s last few minutes (screens, failed requests, errors) go with your first message so it can be fixed — never your passwords, messages or files.
                </p>
              )}
            </div>
          </>
        )}

        {mode === 'guest' && <GuestForm client={client} currentView={currentView} onDone={onClose} />}
      </div>
    </div>
  );
}

function AriaBubble({ text, owner }: { text: string; owner?: boolean }) {
  return (
    <div className="flex items-end gap-2">
      <span className="w-6 h-6 rounded-full grid place-items-center shrink-0 text-[10px] font-bold" style={owner ? { background: 'var(--pj-surface-2)', color: 'var(--pj-text)' } : onBrand} aria-hidden>
        {owner ? 'P' : <Sparkles size={11} />}
      </span>
      <div className="max-w-[82%]">
        {owner && <p className="text-[10px] font-semibold mb-0.5" style={{ color: 'var(--pj-text-faint)' }}>Plajah (a person)</p>}
        <div className="rounded-[20px] rounded-bl-md px-3.5 py-2.5 text-sm whitespace-pre-wrap leading-relaxed" style={{ ...glass, color: 'var(--pj-text)' }}>{text}</div>
      </div>
    </div>
  );
}

const Dot = ({ d }: { d: number }) => <span className="w-1.5 h-1.5 rounded-full animate-bounce" style={{ background: 'var(--pj-text-faint)', animationDelay: `${d}ms` }} />;

function GuestForm({ client, currentView, onDone }: { client: SupportClient; currentView?: string; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [reply, setReply] = useState<string>('');
  const submit = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    const r = await client.guest(email.trim(), text.trim(), undefined, captureContext(currentView));
    if (r.ok) setReply(r.reply.text); else setErr(r.error);
    setBusy(false);
  };
  if (reply) {
    return (
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        <AriaBubble text={reply} />
        <button type="button" onClick={onDone} className="w-full h-11 rounded-2xl text-sm font-bold" style={onBrand}>Done</button>
      </div>
    );
  }
  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-4">
      <AriaBubble text="Hi, I’m Aria — Plajah’s AI support. You’re not signed in, so tell me what’s wrong and where a person can reach you. If you can’t sign in, say what you tried and what you saw." />
      <label className="block text-[11px] font-semibold" style={{ color: 'var(--pj-text-muted)' }}>
        Your email
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" className="mt-1 w-full h-11 rounded-2xl px-3.5 text-sm outline-none" style={{ ...glass, color: 'var(--pj-text)' }} />
      </label>
      <label className="block text-[11px] font-semibold" style={{ color: 'var(--pj-text-muted)' }}>
        What’s going on?
        <textarea value={text} onChange={e => setText(e.target.value)} rows={5} maxLength={4000} className="mt-1 w-full resize-none rounded-2xl px-3.5 py-2.5 text-sm outline-none" style={{ ...glass, color: 'var(--pj-text)' }} />
      </label>
      {err && <p className="text-[12px] font-medium" style={{ color: 'var(--pj-danger)' }} role="alert">{err}</p>}
      <button type="button" onClick={submit} disabled={busy || !email.trim() || text.trim().length < 5} className="w-full h-11 rounded-2xl text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-40" style={onBrand}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : null} Send to Plajah
      </button>
    </div>
  );
}
