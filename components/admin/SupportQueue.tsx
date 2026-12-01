// components/admin/SupportQueue.tsx — Admin → Support. The owner's side of Plajah Support (routes/support.ts):
// the queue (owner work first), one ticket with the app activity attached, replies and internal notes,
// earlier bug reports / login failures to turn into tickets, and the help articles Aria answers from.
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Bot, Check, ChevronDown, Inbox, Loader2, Lock, Plus, RefreshCw, RotateCcw, Save, Send, Trash2, User, Wrench } from 'lucide-react';
import { supportClient, type IntakeItem, type QueueCounts, type RepairAuditEntry, type Result, type SupportClient } from '../../services/support/supportClient';
import type { HelpArticle, SupportTicket, TicketCategory, TicketPriority, TicketStatus } from '../../services/support/supportTypes';

const card = 'bg-white/[0.03] border border-white/10 rounded-2xl';
const PRIORITY_COLOR: Record<TicketPriority, string> = { urgent: '#EF4444', high: '#F59E0B', normal: '#3B82F6', low: '#6B7280' };
const STATUS_LABEL: Record<TicketStatus, string> = { open: 'Aria on it', waiting_on_you: 'Waiting on person', waiting_on_owner: 'Needs you', resolved: 'Resolved', closed: 'Closed' };
const CATEGORIES: TicketCategory[] = ['bug', 'login', 'account', 'billing', 'content', 'safety', 'copyright', 'feature', 'question', 'other'];
const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };

type Tab = 'queue' | 'done' | 'intake' | 'repairs' | 'kb';

export default function SupportQueue({ client = supportClient }: { client?: SupportClient }) {
  const [tab, setTab] = useState<Tab>('queue');
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [counts, setCounts] = useState<QueueCounts | undefined>();
  const [hasModel, setHasModel] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async (which: Tab = tab) => {
    if (which !== 'queue' && which !== 'done') return;
    setTickets(null); setErr('');
    const r = await client.queue(which === 'done' ? 'done' : 'active');
    if (r.ok) { setTickets(r.tickets); if (r.counts) setCounts(r.counts); setHasModel(r.model); } else { setTickets([]); setErr(r.error); }
  }, [client, tab]);

  useEffect(() => { void load(tab); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-5 text-white">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[16rem]">
          <h2 className="text-xl font-black">Support</h2>
          <p className="text-[12px] text-white/45 mt-1">Aria answers first. Anything about money, safety, legal matters, account takeovers or deletion comes to you with the whole conversation.</p>
        </div>
        {counts && (
          <div className="flex gap-2">
            <Stat label="Needs you" value={counts.withOwner} tone={counts.withOwner ? '#D40055' : undefined} />
            <Stat label="Urgent" value={counts.urgent} tone={counts.urgent ? '#EF4444' : undefined} />
            <Stat label="Unread" value={counts.unread} />
            <Stat label="With Aria" value={counts.withAria} />
          </div>
        )}
      </div>
      {!hasModel && (
        <p className="text-[12px] text-amber-300/90 flex items-center gap-2"><AlertTriangle size={14} /> No cloud model is configured on this server, so Aria is replying from the help articles and rules only.</p>
      )}

      <div className="flex gap-1.5 flex-wrap">
        {([['queue', 'Queue'], ['done', 'Resolved'], ['intake', 'Earlier reports'], ['repairs', 'Repairs'], ['kb', 'Help articles']] as [Tab, string][]).map(([id, label]) => (
          <button key={id} type="button" onClick={() => { setTab(id); setOpenId(null); }}
            className={`h-8 px-3.5 rounded-full text-[11px] font-bold ${tab === id ? 'bg-white text-black' : 'bg-white/[0.06] text-white/60 hover:text-white'}`}>{label}</button>
        ))}
        {(tab === 'queue' || tab === 'done') && (
          <button type="button" onClick={() => load()} className="h-8 w-8 rounded-full grid place-items-center bg-white/[0.06] text-white/60 hover:text-white" aria-label="Refresh"><RefreshCw size={13} /></button>
        )}
      </div>

      {(tab === 'queue' || tab === 'done') && (openId ? (
        <TicketDetail client={client} id={openId} onBack={() => { setOpenId(null); void load(); }} />
      ) : (
        <div className={`${card} divide-y divide-white/5`}>
          {tickets === null ? <Spinner /> : tickets.length === 0 ? (
            <p className="p-6 text-sm text-white/45">{err || (tab === 'queue' ? 'Nothing open. Aria will put anything that needs you at the top.' : 'Nothing resolved yet.')}</p>
          ) : tickets.map(t => (
            <button key={t.id} type="button" onClick={() => setOpenId(t.id)} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-white/[0.03]">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: PRIORITY_COLOR[t.priority] }} title={t.priority} />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">{t.unreadForOwner && <span className="text-[#D40055] mr-1.5">●</span>}{t.subject}</p>
                <p className="text-[11px] text-white/40 truncate">
                  {t.ref} · {t.category} · {t.holder === 'owner' ? `needs you${t.escalation ? ` (${t.escalation.reason.replace(/_/g, ' ')})` : ''}` : STATUS_LABEL[t.status]} · {t.name || t.email || (t.uid ? 'signed in' : 'guest')}
                </p>
              </div>
              <span className="text-[11px] text-white/35 shrink-0">{ago(t.updatedAt)}</span>
            </button>
          ))}
        </div>
      ))}

      {tab === 'intake' && <Intake client={client} onTicket={id => { setTab('queue'); setOpenId(id); }} />}
      {tab === 'repairs' && <RepairLog client={client} onTicket={id => { setTab('queue'); setOpenId(id); }} />}
      {tab === 'kb' && <Articles client={client} />}
    </div>
  );
}

const Stat = ({ label, value, tone }: { label: string; value: number; tone?: string }) => (
  <div className={`${card} px-3.5 py-2 text-center min-w-[72px]`}>
    <p className="text-lg font-black" style={tone ? { color: tone } : undefined}>{value}</p>
    <p className="text-[9px] uppercase tracking-widest text-white/40 font-bold">{label}</p>
  </div>
);
const Spinner = () => <div className="p-8 grid place-items-center text-white/40"><Loader2 size={18} className="animate-spin" /></div>;

function TicketDetail({ client, id, onBack }: { client: SupportClient; id: string; onBack: () => void }) {
  const [t, setT] = useState<SupportTicket | null>(null);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showTrace, setShowTrace] = useState(false);

  useEffect(() => { client.adminTicket(id).then(r => (r.ok ? setT(r.ticket) : setErr(r.error))); }, [client, id]);

  const act = async (p: Promise<Result<{ ticket: SupportTicket }>>) => {
    setBusy(true); setErr('');
    const r = await p;
    if (r.ok) setT(r.ticket); else setErr(r.error);
    setBusy(false);
    return r.ok;
  };
  const reply = async (status?: TicketStatus, giveBackToAria?: boolean) => {
    if (!text.trim()) return;
    if (await act(client.adminReply(id, { text: text.trim(), internal, status, giveBackToAria }))) setText('');
  };

  if (!t) return <div className={card}>{err ? <p className="p-6 text-sm text-red-400">{err}</p> : <Spinner />}</div>;
  return (
    <div className="grid lg:grid-cols-[1fr_300px] gap-4">
      <div className={`${card} flex flex-col min-h-[480px]`}>
        <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
          <button type="button" onClick={onBack} className="w-8 h-8 rounded-full grid place-items-center bg-white/[0.06]" aria-label="Back to queue"><ArrowLeft size={14} /></button>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold truncate">{t.subject}</p>
            <p className="text-[11px] text-white/40">{t.ref} · opened {new Date(t.createdAt).toLocaleString()} · {t.source}</p>
          </div>
        </div>
        {t.escalation && (
          <p className="mx-4 mt-3 text-[12px] rounded-xl px-3 py-2 bg-[#D40055]/10 border border-[#D40055]/30 text-white/80">
            Handed to you: <b>{t.escalation.reason.replace(/_/g, ' ')}</b>{t.escalation.note ? ` — ${t.escalation.note}` : ''}
          </p>
        )}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {t.messages.map(m => (
            <div key={m.id} className={`flex gap-2 ${m.from === 'user' ? '' : 'flex-row-reverse text-right'}`}>
              <span className="w-6 h-6 rounded-full grid place-items-center shrink-0 bg-white/[0.08] text-white/60">
                {m.from === 'user' ? <User size={12} /> : m.from === 'aria' ? <Bot size={12} /> : m.internal ? <Lock size={11} /> : 'P'}
              </span>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-[13px] whitespace-pre-wrap text-left ${m.internal ? 'bg-amber-400/10 border border-amber-400/30' : m.from === 'user' ? 'bg-white/[0.06]' : 'bg-[#6B0099]/25'}`}>
                <p className="text-[10px] text-white/40 mb-0.5">
                  {m.from === 'user' ? (t.name || 'Person') : m.from === 'aria' ? `Aria${m.by === 'rules' ? ' (rules)' : ''}` : m.from === 'owner' ? (m.internal ? 'Note (only you)' : 'You') : 'System'} · {new Date(m.at).toLocaleString()}
                  {m.cites?.length ? ` · from ${m.cites.join(', ')}` : ''}
                </p>
                {m.text}
              </div>
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-white/10 space-y-2">
          {err && <p className="text-[12px] text-red-400">{err}</p>}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder={internal ? 'Internal note — the person never sees this' : t.uid ? 'Reply to the person (they get a notification)…' : `Signed-out ticket — the app can’t reach them. Email ${t.email} and log what you said here.`}
            className={`w-full resize-none rounded-xl px-3 py-2 text-[13px] outline-none bg-white/[0.05] border ${internal ? 'border-amber-400/40' : 'border-white/10'}`} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] text-white/60 mr-auto">
              <input type="checkbox" checked={internal} onChange={e => setInternal(e.target.checked)} /> Internal note
            </label>
            <button type="button" disabled={busy || !text.trim()} onClick={() => reply()} className="h-8 px-3 rounded-full text-[11px] font-bold bg-white text-black disabled:opacity-40 inline-flex items-center gap-1.5"><Send size={12} /> {internal ? 'Save note' : 'Send'}</button>
            {!internal && <button type="button" disabled={busy || !text.trim()} onClick={() => reply('resolved')} className="h-8 px-3 rounded-full text-[11px] font-bold bg-white/[0.08] disabled:opacity-40 inline-flex items-center gap-1.5"><Check size={12} /> Send & resolve</button>}
            {!internal && <button type="button" disabled={busy || !text.trim()} onClick={() => reply('open', true)} className="h-8 px-3 rounded-full text-[11px] font-bold bg-white/[0.08] disabled:opacity-40 inline-flex items-center gap-1.5"><Bot size={12} /> Send & give back to Aria</button>}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className={`${card} p-4 space-y-3 text-[12px]`}>
          <Field label="Status">
            <select value={t.status} disabled={busy} onChange={e => act(client.adminUpdate(id, { status: e.target.value }))} className="w-full bg-white/[0.05] border border-white/10 rounded-lg px-2 py-1.5">
              {(Object.keys(STATUS_LABEL) as TicketStatus[]).map(s => <option key={s} value={s} className="bg-black">{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
          <Field label="Priority">
            <select value={t.priority} disabled={busy} onChange={e => act(client.adminUpdate(id, { priority: e.target.value }))} className="w-full bg-white/[0.05] border border-white/10 rounded-lg px-2 py-1.5">
              {(['urgent', 'high', 'normal', 'low'] as TicketPriority[]).map(p => <option key={p} value={p} className="bg-black">{p}</option>)}
            </select>
          </Field>
          <Field label="Category">
            <select value={t.category} disabled={busy} onChange={e => act(client.adminUpdate(id, { category: e.target.value }))} className="w-full bg-white/[0.05] border border-white/10 rounded-lg px-2 py-1.5">
              {CATEGORIES.map(c => <option key={c} value={c} className="bg-black">{c}</option>)}
            </select>
          </Field>
          <Field label="Held by">
            <div className="flex gap-1.5">
              {(['aria', 'owner'] as const).map(h => (
                <button key={h} type="button" disabled={busy || t.holder === h} onClick={() => act(client.adminUpdate(id, { holder: h }))}
                  className={`flex-1 h-8 rounded-lg text-[11px] font-bold ${t.holder === h ? 'bg-white text-black' : 'bg-white/[0.06] text-white/60'}`}>{h === 'aria' ? 'Aria' : 'You'}</button>
              ))}
            </div>
          </Field>
        </div>
        {!!t.repairs?.length && (
          <div className={`${card} p-4 text-[12px] space-y-2.5`}>
            <p className="text-[10px] uppercase tracking-widest text-white/40 font-bold inline-flex items-center gap-1.5"><Wrench size={11} /> Fixer repairs</p>
            {t.repairs.map(r => (
              <div key={r.id} className="space-y-1">
                <p className={`font-semibold ${r.status === 'undone' ? 'line-through text-white/40' : ''}`}>{r.title}</p>
                <p className="text-white/70">{r.result}</p>
                {r.changes.map((c, i) => <p key={i} className="text-white/45 text-[11px]">• {c}</p>)}
                <p className="text-white/35 text-[10.5px]">
                  {new Date(r.appliedAt).toLocaleString()} · {r.status === 'undone' ? `undone by ${r.undoneBy === 'owner' ? 'you' : 'the person'}${r.undoResult ? ` — ${r.undoResult}` : ''}` : 'applied'}
                </p>
                {r.status === 'applied' && (
                  <button type="button" disabled={busy} onClick={() => act(client.adminRepairUndo(id, r.id))}
                    className="h-7 px-2.5 rounded-full text-[11px] font-bold bg-white/[0.08] disabled:opacity-40 inline-flex items-center gap-1.5"><RotateCcw size={11} /> Undo</button>
                )}
              </div>
            ))}
          </div>
        )}
        {t.repairOffer && (
          <p className={`${card} p-3 text-[11.5px] text-white/60`}>Aria offered: <b className="text-white/80">{t.repairOffer.title}</b> — waiting for the person to confirm.</p>
        )}
        <div className={`${card} p-4 text-[12px] space-y-1.5`}>
          <p className="text-[10px] uppercase tracking-widest text-white/40 font-bold mb-1">Person</p>
          <p>{t.name || '—'}</p>
          <p className="text-white/60 break-all">{t.email || 'no email'}</p>
          <p className="text-white/40 break-all">{t.uid ? `uid ${t.uid}` : 'signed out'}</p>
        </div>
        <div className={`${card} p-4 text-[12px] space-y-1.5`}>
          <p className="text-[10px] uppercase tracking-widest text-white/40 font-bold mb-1">App context</p>
          {t.context.view && <p>Screen: {t.context.view}</p>}
          {t.context.feature && <p>Feature: {t.context.feature}</p>}
          {t.context.platform && <p>Platform: {t.context.platform}{t.context.appVersion ? ` · ${t.context.appVersion}` : ''}</p>}
          {t.context.viewport && <p>Viewport: {t.context.viewport}</p>}
          {t.context.url && <p className="text-white/50 break-all">{t.context.url}</p>}
          {!!t.context.netFailures?.length && (
            <div><p className="text-white/60 mt-1">Failed requests</p>{t.context.netFailures.slice(-8).map((n, i) => <p key={i} className="font-mono text-[10.5px] text-red-300/80 break-all">{n}</p>)}</div>
          )}
          {t.context.traceText && (
            <>
              <button type="button" onClick={() => setShowTrace(s => !s)} className="mt-1 inline-flex items-center gap-1 text-white/60 hover:text-white"><ChevronDown size={12} className={showTrace ? 'rotate-180' : ''} /> Last 5 minutes</button>
              {showTrace && <pre className="mt-1 max-h-72 overflow-auto text-[10.5px] leading-snug whitespace-pre-wrap text-white/60 bg-black/40 rounded-lg p-2">{t.context.traceText}</pre>}
            </>
          )}
          {!t.context.view && !t.context.traceText && <p className="text-white/40">Nothing attached.</p>}
        </div>
      </div>
    </div>
  );
}

function RepairLog({ client, onTicket }: { client: SupportClient; onTicket: (id: string) => void }) {
  const [rows, setRows] = useState<RepairAuditEntry[] | null>(null);
  const [on, setOn] = useState(true);
  const [err, setErr] = useState('');
  useEffect(() => { client.repairLog().then(r => { if (r.ok) { setRows(r.entries); setOn(r.on); } else { setRows([]); setErr(r.error); } }); }, [client]);
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-white/45">
        Every change the Fixer made on someone’s own data, newest first. Each one was shown to the person as a dry run and ran only when they tapped Fix it. Open the ticket to undo.
        {!on && ' Repairs are switched off on this server.'}
      </p>
      <div className={`${card} divide-y divide-white/5`}>
        {rows === null ? <Spinner /> : rows.length === 0 ? <p className="p-6 text-sm text-white/45">{err || 'No repairs yet.'}</p> : rows.map(e => (
          <button key={e.id} type="button" onClick={() => onTicket(e.ticketId)} className="w-full text-left px-4 py-3 hover:bg-white/[0.03]">
            <p className="text-sm font-semibold">{e.action === 'undo' ? <span className="text-amber-300/90">Undo · </span> : null}{e.title}</p>
            <p className="text-[12px] text-white/60">{e.result}</p>
            <p className="text-[11px] text-white/35">{e.ref} · {e.action === 'undo' ? `by ${e.by === 'owner' ? 'you' : 'the person'}` : 'confirmed by the person'} · {new Date(e.at).toLocaleString()}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><p className="text-[10px] uppercase tracking-widest text-white/40 font-bold mb-1">{label}</p>{children}</div>
);

function Intake({ client, onTicket }: { client: SupportClient; onTicket: (id: string) => void }) {
  const [items, setItems] = useState<IntakeItem[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { client.intake().then(r => { if (r.ok) setItems(r.items); else { setItems([]); setErr(r.error); } }); }, [client]);
  const make = async (it: IntakeItem) => {
    setBusy(it.id);
    const r = await client.intakeTicket(it.kind, it.id);
    setBusy('');
    if (r.ok) onTicket(r.ticket.id); else setErr(r.error);
  };
  return (
    <div className={`${card} divide-y divide-white/5`}>
      <p className="px-4 py-3 text-[12px] text-white/45">Bug reports filed with the old form and sign-in failures that aren’t tickets yet. Making one a ticket keeps its activity log, and the person sees your reply in Settings → Help & support.</p>
      {err && <p className="px-4 py-2 text-[12px] text-red-400">{err}</p>}
      {items === null ? <Spinner /> : items.length === 0 ? <p className="p-6 text-sm text-white/45">Nothing waiting.</p> : items.map(it => (
        <div key={`${it.kind}-${it.id}`} className="px-4 py-3 flex items-center gap-3">
          <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${it.kind === 'login' ? 'bg-amber-400/15 text-amber-300' : 'bg-red-400/15 text-red-300'}`}>{it.kind === 'login' ? 'Sign-in' : 'Bug'}</span>
          <div className="flex-1 min-w-0">
            <p className="text-[13px] truncate">{it.text}</p>
            <p className="text-[11px] text-white/40 truncate">{it.who}{it.view ? ` · ${it.view}` : ''}{it.feature ? ` · ${it.feature}` : ''} · {ago(it.at)}</p>
          </div>
          <button type="button" disabled={!!busy} onClick={() => make(it)} className="h-8 px-3 rounded-full text-[11px] font-bold bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 inline-flex items-center gap-1.5">
            {busy === it.id ? <Loader2 size={12} className="animate-spin" /> : <Inbox size={12} />} Make ticket
          </button>
        </div>
      ))}
    </div>
  );
}

function Articles({ client }: { client: SupportClient }) {
  const [rows, setRows] = useState<HelpArticle[] | null>(null);
  const [isDefault, setIsDefault] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { client.kb().then(r => { if (r.ok) { setRows(r.articles); setIsDefault(r.isDefault); } else { setRows([]); setMsg(r.error); } }); }, [client]);
  const edit = (i: number, patch: Partial<HelpArticle>) => { setRows(rs => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r))); setDirty(true); };
  const save = async () => {
    setBusy(true); setMsg('');
    const r = await client.saveKb(rows || []);
    if (r.ok) { setRows(r.articles); setIsDefault(false); setDirty(false); setMsg('Saved. Aria uses these from her next reply.'); } else setMsg(r.error);
    setBusy(false);
  };
  if (rows === null) return <div className={card}><Spinner /></div>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[12px] text-white/45 flex-1 min-w-[16rem]">
          Aria may only state facts, steps, menu paths, numbers and links that are written here. {isDefault && <b className="text-amber-300/90">These are the starter articles — check each one is right, then save.</b>}
        </p>
        <button type="button" onClick={() => { setRows(rs => [...(rs || []), { id: '', title: '', body: '', category: 'question' }]); setDirty(true); }} className="h-8 px-3 rounded-full text-[11px] font-bold bg-white/[0.08] inline-flex items-center gap-1.5"><Plus size={12} /> Add article</button>
        <button type="button" disabled={busy || (!dirty && !isDefault)} onClick={save} className="h-8 px-3 rounded-full text-[11px] font-bold bg-white text-black disabled:opacity-40 inline-flex items-center gap-1.5">{busy ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save</button>
      </div>
      {msg && <p className="text-[12px] text-white/70">{msg}</p>}
      {rows.map((a, i) => (
        <div key={i} className={`${card} p-4 space-y-2`}>
          <div className="flex gap-2">
            <input value={a.title} onChange={e => edit(i, { title: e.target.value })} placeholder="Title" className="flex-1 bg-white/[0.05] border border-white/10 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold outline-none" />
            <select value={a.category} onChange={e => edit(i, { category: e.target.value as TicketCategory })} className="bg-white/[0.05] border border-white/10 rounded-lg px-2 text-[12px]">
              {CATEGORIES.map(c => <option key={c} value={c} className="bg-black">{c}</option>)}
            </select>
            <button type="button" onClick={() => { setRows(rs => rs!.filter((_, j) => j !== i)); setDirty(true); }} className="w-8 grid place-items-center rounded-lg bg-white/[0.05] text-white/50 hover:text-red-300" aria-label="Remove article"><Trash2 size={13} /></button>
          </div>
          <textarea value={a.body} onChange={e => edit(i, { body: e.target.value })} rows={3} placeholder="What to tell people — plain steps" className="w-full resize-y bg-white/[0.05] border border-white/10 rounded-lg px-2.5 py-1.5 text-[13px] outline-none" />
          <input value={a.keywords || ''} onChange={e => edit(i, { keywords: e.target.value })} placeholder="Other words people use (helps Aria find it)" className="w-full bg-white/[0.05] border border-white/10 rounded-lg px-2.5 py-1.5 text-[12px] outline-none text-white/70" />
        </div>
      ))}
    </div>
  );
}
