import React, { useEffect, useRef, useState } from 'react';
import { Send, Loader2, Cpu, Cloud, Zap, Image as ImageIcon, Wand2, Share2, Paperclip } from 'lucide-react';
import { askAgent, DECOR_EDIT_ENGINE, imgUrl, RenderBlocked, renderDecor, type Lane, type Render } from '../../services/floorPlan/client';
import { genCloud, failed, PLAN_LABEL, type BalanceView, type PackView } from '../../services/genCloud/client';
import { applyOps, type AgentTurn } from '../../services/floorPlan/agent';
import { DECOR_PRESETS } from '../../services/floorPlan/decor';
import type { FloorPlan } from '../../services/floorPlan/model';
import { Btn, Empty, Section, inputCls } from './ui';

const LANES: { key: Lane; label: string; icon: React.ReactNode; note: string }[] = [
  { key: 'RULES', label: 'Offline', icon: <Zap size={11} />, note: 'Instant rule parser — no model, works with no signal' },
  { key: 'LOCAL', label: 'On-device', icon: <Cpu size={11} />, note: 'Your PC\'s GPU via the Plajah desktop app — nothing leaves the machine' },
  { key: 'CLOUD', label: 'Cloud', icon: <Cloud size={11} />, note: 'Gemini on Plajah\'s server' },
];

export function LanePicker({ lane, setLane, only }: { lane: Lane; setLane: (l: Lane) => void; only?: Lane[] }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Model lane">
      {LANES.filter(l => !only || only.includes(l.key)).map(l => <button key={l.key} type="button" role="radio" aria-checked={lane === l.key} title={l.note} onClick={() => setLane(l.key)} className={`flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${lane === l.key ? 'bg-white text-black' : 'bg-white/[0.06] text-white/55 hover:text-white'}`}>{l.icon}{l.label}</button>)}
    </div>
  );
}

const SUGGEST = ['Make it 180 guests with a dance floor', 'Use 72 inch rounds and gold chiavari chairs', 'Blush lamour linens, floor length', 'Add a second bar near the entrance', 'Add a lounge and a photo booth', 'How can I fit more guests without losing the dance floor?', 'Render it as a garden romance'];

export function AssistantPanel({ plan, onChange, onDecorate }: { plan: FloorPlan; onChange: (p: FloorPlan, label?: string) => void; onDecorate: (ask: string) => void }) {
  const [turns, setTurns] = useState<AgentTurn[]>([{ role: 'agent', text: 'Tell me what to change — guest count, tables, linens, features, where things go — or ask for advice. I edit the to-scale plan and re-check fire code, ADA routes and the budget after every change.', at: Date.now() }]);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [lane, setLane] = useState<Lane>('CLOUD');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns]);

  const send = async (text = msg) => {
    if (!text.trim() || busy) return;
    const user: AgentTurn = { role: 'user', text, at: Date.now() };
    setTurns(t => [...t, user]); setMsg(''); setBusy(true);
    try {
      const a = await askAgent(plan, [...turns, user], text, lane);
      const r = applyOps(plan, a.ops);
      const changed = a.ops.some(o => o.op !== 'decorate');
      if (changed) onChange(r.plan, `Assistant: ${text.slice(0, 40)}`);
      if (r.decorate) onDecorate(r.decorate);
      setTurns(t => [...t, { role: 'agent', text: [a.reply, ...r.notes.slice(0, 2)].join(' '), ops: a.ops, lane: a.lane, at: Date.now() }]);
    } catch (e: any) { setTurns(t => [...t, { role: 'agent', text: e?.message || 'Something went wrong.', at: Date.now() }]); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <LanePicker lane={lane} setLane={setLane} />
      <div className="flex-1 space-y-2 overflow-y-auto pr-1">
        {turns.map((t, k) => (
          <div key={k} className={`rounded-xl px-3 py-2 text-[12px] leading-relaxed ${t.role === 'user' ? 'ml-6 bg-[#FF8C00]/15 text-white' : 'mr-4 bg-white/[0.05] text-white/85'}`}>
            {t.text}
            {t.ops && t.ops.length > 0 && <div className="mt-1 text-[10px] text-white/35">{t.lane === 'RULES' ? 'offline parser' : t.lane === 'LOCAL' ? 'on-device model' : 'cloud model'} · {t.ops.map(o => o.op).join(', ')}</div>}
          </div>
        ))}
        {busy && <div className="mr-4 flex items-center gap-2 rounded-xl bg-white/[0.05] px-3 py-2 text-[12px] text-white/60"><Loader2 size={12} className="animate-spin" /> Planning…</div>}
        <div ref={end} />
      </div>
      {turns.length < 3 && <div className="flex flex-wrap gap-1">{SUGGEST.map(s => <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-white/10 px-2 py-1 text-[10px] text-white/60 hover:border-[#FF8C00]/50 hover:text-white">{s}</button>)}</div>}
      <form onSubmit={e => { e.preventDefault(); void send(); }} className="flex gap-2">
        <input className={inputCls} placeholder="e.g. move the bar near the entrance" value={msg} onChange={e => setMsg(e.target.value)} aria-label="Message the planning assistant" />
        <Btn kind="primary" type="submit" disabled={busy || !msg.trim()}><Send size={12} /></Btn>
      </form>
    </div>
  );
}

export function DecoratePanel({ plan, fingerprint, snapshot, need3D, initialAsk, onSaveRender, onShareRender }: { plan: FloorPlan; fingerprint?: string; snapshot: (() => string | null) | null; need3D: () => void; initialAsk?: string; onSaveRender?: (r: Render) => void; onShareRender?: (r: Render) => void }) {
  const [ask, setAsk] = useState(initialAsk || ''); const [follow, setFollow] = useState('');
  const [lane, setLane] = useState<Lane>('CLOUD');
  const [view, setView] = useState<'WIDE' | 'TABLESCAPE' | 'FOCAL' | 'ENTRANCE'>('WIDE');
  const [renders, setRenders] = useState<Render[]>([]); const [thread, setThread] = useState<Render[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  // GenCloud: the user's credits (Plajah+ allowance + Stripe packs) and what a render costs.
  const [balance, setBalance] = useState<BalanceView | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<{ upgradeTo?: string; packs: PackView[] } | null>(null);
  const [status, setStatus] = useState('');
  useEffect(() => { if (initialAsk) setAsk(initialAsk); }, [initialAsk]);
  const refreshCredits = () => {
    void genCloud.balance().then(b => { if (!failed(b)) setBalance(b); });
    void genCloud.quote({ engine: DECOR_EDIT_ENGINE, prompt: 'quote', count: 1 }).then(q => { if (!failed(q)) setPrice(q.credits); });
  };
  useEffect(() => { if (lane === 'CLOUD') refreshCredits(); }, [lane]);
  const spent = renders.reduce((n, r) => n + (r.credits || 0), 0);

  const go = async (text: string, edit: boolean) => {
    setBusy(true); setErr(''); setBlocked(null);
    try {
      const shot = !edit ? snapshot?.() : null;
      const reference = shot ? { mimeType: 'image/jpeg', data: shot.split(',')[1] } : undefined;
      const r = await renderDecor(plan, text, { reference, history: edit ? thread : [], prefer: lane, view, onStatus: setStatus });
      setRenders(x => [r, ...x]); setThread(t => (edit ? [...t, r] : [r]));
      if (lane === 'CLOUD') refreshCredits();
    } catch (e: any) {
      setErr(e?.message || String(e));
      // Out of credits or lane locked: offer the real fixes (Stripe credit packs / a Plajah+ upgrade).
      if (e instanceof RenderBlocked) { const pk = await genCloud.packs(); setBlocked({ upgradeTo: e.upgradeTo, packs: !failed(pk) && pk.onSale ? pk.packs : [] }); }
    } finally { setBusy(false); setStatus(''); }
  };
  const current = thread[thread.length - 1];

  return (
    <div className="space-y-4">
      <LanePicker lane={lane} setLane={setLane} only={['CLOUD', 'LOCAL']} />
      {lane === 'CLOUD' && (
        <p className="text-[10px] text-white/45">
          Cloud renders use Plajah credits{price != null ? ` — ${price} per render` : ''}, charged only when a render succeeds.
          {balance ? ` You have ${balance.available.toLocaleString()} (${PLAN_LABEL[balance.plan] || balance.plan}).` : ' Sign in to see your balance.'} Local renders on your GPU are free.
        </p>
      )}
      {!snapshot && <Empty>Switch to the 3D eye-level view so renders use your to-scale layout as the reference — they'll match what actually gets set up. <button type="button" className="font-bold text-[#FF8C00]" onClick={need3D}>Open 3D view</button></Empty>}
      <Section title="Design direction">
        <div className="flex flex-wrap gap-1">{DECOR_PRESETS.map(p => <button key={p.key} type="button" onClick={() => setAsk(p.prompt)} className="rounded-full border border-white/10 px-2 py-1 text-[10px] text-white/65 hover:border-[#FF8C00]/50 hover:text-white">{p.label}</button>)}</div>
        <textarea className={`${inputCls} h-20`} placeholder={`e.g. ${plan.brief.theme}, candlelit, tall white florals`} value={ask} onChange={e => setAsk(e.target.value)} />
        <div className="flex flex-wrap gap-1">{(['WIDE', 'TABLESCAPE', 'FOCAL', 'ENTRANCE'] as const).map(v => <button key={v} type="button" onClick={() => setView(v)} className={`rounded-md px-2 py-1 text-[10px] font-bold ${view === v ? 'bg-white text-black' : 'bg-white/[0.06] text-white/55'}`}>{v.toLowerCase()}</button>)}</div>
        <Btn kind="primary" className="w-full" disabled={busy} onClick={() => go(ask || plan.brief.theme, false)}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />} Render this plan</Btn>
        <p className="text-[10px] text-white/35">The prompt carries your exact counts, table and linen sizes, colours, chairs and lighting, so the render matches the plan and the materials list.</p>
      </Section>
      {current && (
        <Section title="Current render — keep editing in conversation">
          <img src={current.img ? imgUrl(current.img) : current.url} alt={`Render: ${current.ask}`} className="w-full rounded-xl border border-white/10" />
          <form onSubmit={e => { e.preventDefault(); if (follow.trim()) { void go(follow, true); setFollow(''); } }} className="flex gap-2">
            <input className={inputCls} placeholder="taller centerpieces, warmer light…" value={follow} onChange={e => setFollow(e.target.value)} aria-label="Edit the render" />
            <Btn kind="primary" type="submit" disabled={busy || !follow.trim()}><Send size={12} /></Btn>
          </form>
          <div className="flex gap-2">
            {onSaveRender && <Btn onClick={() => onSaveRender(current)}><Paperclip size={12} /> Save to plan files</Btn>}
            {onShareRender && <Btn onClick={() => onShareRender(current)}><Share2 size={12} /> Send to review thread</Btn>}
          </div>
          <p className="text-[10px] text-white/35">{current.lane === 'LOCAL' ? 'Rendered on your GPU · free' : `Plajah cloud · ${current.credits ?? 0} credits · AI-generated`} · {thread.length} turn(s){spent > 0 ? ` · ${spent} credits this session` : ''}</p>
          {fingerprint && current.planFingerprint && current.planFingerprint !== fingerprint && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">The plan changed since this render (#{current.planFingerprint} → #{fingerprint}). Re-render before sharing so the client sees what will actually be set up.</p>}
        </Section>
      )}
      {renders.length > 1 && <Section title="History"><div className="grid grid-cols-3 gap-1">{renders.slice(1).map(r => <button key={r.id} type="button" onClick={() => setThread([r])} title={r.ask}><img src={r.img ? imgUrl(r.img) : r.url} alt={r.ask} className="aspect-video w-full rounded object-cover" /></button>)}</div></Section>}
      {busy && status && <p className="text-[11px] text-white/55">{status}</p>}
      {err && <p role="alert" className="text-[11px] text-red-300">{err}</p>}
      {blocked && (
        <div className="space-y-1.5 rounded-xl border border-[#FF8C00]/30 bg-[#FF8C00]/5 p-2.5">
          {blocked.upgradeTo && <p className="text-[11px] text-white/80">Included with {PLAN_LABEL[blocked.upgradeTo] || blocked.upgradeTo} and up.</p>}
          {blocked.packs.length > 0 && <div className="flex flex-wrap gap-1.5">{blocked.packs.map(pk => <Btn key={pk.id} onClick={async () => { const c = await genCloud.checkout(pk.id); if (!failed(c)) window.location.href = c.url; else setErr(c.error); }}>{pk.credits.toLocaleString()} credits · ${(pk.priceCents / 100).toFixed(0)}</Btn>)}</div>}
          <p className="text-[10px] text-white/40">Or switch to On-device for free renders on your GPU.</p>
        </div>
      )}
      {!renders.length && !busy && <div className="flex items-center gap-2 text-[11px] text-white/35"><ImageIcon size={12} /> Renders appear here.</div>}
    </div>
  );
}
