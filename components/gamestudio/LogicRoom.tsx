// The Logic room: say what happens in a level, without code. Each rule reads as one sentence
// ("When every enemy is down, win the level"); every part of it is a chip you can change by picking.
// Changes are ordinary Studio ops, so everything can be undone. Rules run in the game through RulePlayer.

import React, { useMemo, useState } from 'react';
import { Check, Plus, Trash2, X, AlertTriangle, Zap } from 'lucide-react';
import type { GameLevel, GameProject, ParamValue, Rule } from '../../services/gamestudio/schema';
import type { Op } from '../../services/gamestudio/ops';
import { ACTIONS, EVENTS, ruleSentence } from '../../services/gamestudio/rules';
import { storyNames } from '../../services/gamestudio/story/build';
import { ACTION_CHOICES, EVENT_CHOICES, RULE_STARTERS, addAction, addCondition, choicesFor, removeAction, removeCondition, ruleFromStarter, ruleProblems, setAction, setActionParam, setCondition, setEvent, setWhenParam, type ParamKind } from '../../services/gamestudio/ruleEditor';

type Level = 'simple' | 'pro';
const C = { panel: '#15131d', panel2: '#1a1724', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8', when: '#a78bfa', do: '#34d399', if: '#fbbf24', bad: '#f87171' };

export function LogicRoom({ project, level, apply, uiLevel }: { project: GameProject; level: GameLevel; apply: (op: Op) => boolean; uiLevel: Level }) {
  const names = useMemo(() => storyNames(project.story ?? null, project), [project]);
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const pro = uiLevel === 'pro';
  const put = (r: Rule) => apply({ op: 'putRule', levelId: level.id, rule: r });
  const add = (starter: string) => { const r = ruleFromStarter(level, starter); if (put(r)) { setOpen(r.id); setPicking(false); } };

  return <div className="flex-1 min-h-0 overflow-auto" data-testid="gs-logic">
    <div className="max-w-[920px] mx-auto p-5 space-y-4">
      <header className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[260px]">
          <div className="text-[11px] font-bold tracking-[.16em] uppercase" style={{ color: C.accent }}>Logic · {level.name}</div>
          <h2 className="text-[28px] font-black tracking-tight" style={{ fontFamily: 'Outfit, Inter, sans-serif' }}>What happens here</h2>
          <p className="text-[13px]" style={{ color: C.dim }}>Each rule is a sentence. Click any part of it to change it. No code.</p>
        </div>
        <button onClick={() => setPicking(p => !p)} className="h-10 px-4 rounded-xl flex items-center gap-2 text-[13.5px] font-bold" style={{ background: 'linear-gradient(95deg,#0ea5e9,#6366f1)', color: '#fff' }} data-testid="gs-logic-new"><Plus size={15}/>New rule</button>
      </header>

      {picking && <section className="p-3 rounded-2xl grid gap-2" style={{ background: C.panel2, border: `1px solid ${C.accent}`, gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))' }} data-testid="gs-logic-starters">
        {RULE_STARTERS.map(s => <button key={s.id} onClick={() => add(s.id)} className="text-left p-3 rounded-xl text-[13px] font-semibold" style={{ background: C.panel, border: `1px solid ${C.line}` }} data-testid={`gs-logic-starter-${s.id}`}>{s.label}</button>)}
      </section>}

      {level.rules.length === 0 && !picking && <div className="p-6 rounded-2xl text-center text-[13.5px]" style={{ background: C.panel, border: `1px dashed ${C.line}`, color: C.dim }} data-testid="gs-logic-empty">
        This level has no rules yet. Press <b style={{ color: C.text }}>New rule</b> and start from “Win when every enemy is down”.
      </div>}

      <ol className="space-y-2">
        {level.rules.map(r => {
          const problems = ruleProblems(r, project, level);
          const isOpen = open === r.id;
          return <li key={r.id} className="rounded-2xl" style={{ background: C.panel, border: `1px solid ${isOpen ? C.accent : problems.length ? 'rgba(251,191,36,.4)' : C.line}` }} data-testid={`gs-rule-${r.id}`}>
            <div className="flex items-start gap-3 p-3">
              <button onClick={() => put({ ...r, enabled: !r.enabled })} aria-pressed={r.enabled} aria-label={r.enabled ? 'Rule is on' : 'Rule is off'} className="mt-0.5 w-9 h-5 rounded-full relative shrink-0" style={{ background: r.enabled ? C.do : 'rgba(255,255,255,.15)' }}>
                <span className="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all" style={{ left: r.enabled ? 18 : 2 }}/>
              </button>
              <button onClick={() => setOpen(isOpen ? null : r.id)} className="flex-1 text-left text-[14px] leading-snug" style={{ color: r.enabled ? C.text : C.dim }} data-testid={`gs-rule-sentence-${r.id}`}>
                {ruleSentence({ ...r, enabled: true }, names)}
                {problems.length > 0 && <span className="ml-2 inline-flex items-center gap-1 text-[11.5px]" style={{ color: C.if }}><AlertTriangle size={12}/>{problems.length} to fill in</span>}
              </button>
              <button onClick={() => apply({ op: 'removeRule', levelId: level.id, ruleId: r.id })} aria-label="Delete rule" className="h-7 w-7 grid place-items-center rounded-md shrink-0" style={{ color: C.dim }}><Trash2 size={13}/></button>
            </div>
            {isOpen && <RuleEditor r={r} project={project} level={level} pro={pro} onChange={put} problems={problems} onDone={() => setOpen(null)}/>}
          </li>;
        })}
      </ol>
      <p className="text-[12px]" style={{ color: C.dim }}><Zap size={12} className="inline -mt-0.5 mr-1"/>Press Play to try them. The rules that fire show at the bottom left of the game.</p>
    </div>
  </div>;
}

function RuleEditor({ r, project, level, pro, onChange, problems, onDone }: { r: Rule; project: GameProject; level: GameLevel; pro: boolean; onChange: (r: Rule) => void; problems: string[]; onDone: () => void }) {
  const ev = EVENTS[r.when.event];
  return <div className="px-3 pb-3 space-y-3" style={{ borderTop: `1px solid ${C.line}` }} data-testid={`gs-rule-editor-${r.id}`}>
    <Row label="When" tone={C.when}>
      <Pick value={r.when.event} options={EVENT_CHOICES.map(e => ({ id: e.id, name: e.says }))} onPick={v => onChange(setEvent(r, v))} tone={C.when} testid="gs-rule-event"/>
      {Object.entries(ev?.params ?? {}).map(([k, kind]) => <Blank key={k} k={k} kind={kind} value={r.when[k]} project={project} level={level} onSet={v => onChange(setWhenParam(r, k, v))} tone={C.when}/>)}
    </Row>

    {(pro || r.if.length > 0) && <Row label="Only if" tone={C.if}>
      {r.if.map((c, i) => <span key={i} className="inline-flex items-center gap-1">
        <input aria-label="Value name" value={c.var} onChange={e => onChange(setCondition(r, i, { ...c, var: e.target.value }))} className="h-8 w-[110px] px-2 rounded-lg text-[12.5px] outline-none" style={{ background: 'rgba(251,191,36,.08)', border: `1px solid ${C.if}55`, color: C.text }}/>
        <select aria-label="Compare" value={c.op} onChange={e => onChange(setCondition(r, i, { ...c, op: e.target.value as any }))} className="h-8 px-1 rounded-lg text-[12.5px] outline-none" style={{ background: C.panel2, border: `1px solid ${C.line}`, color: C.text }}>
          {(['==', '!=', '<', '<=', '>', '>='] as const).map(o => <option key={o} value={o}>{{ '==': 'is', '!=': 'is not', '<': 'under', '<=': 'at most', '>': 'over', '>=': 'at least' }[o]}</option>)}
        </select>
        <input aria-label="Value" value={String(c.value)} onChange={e => onChange(setCondition(r, i, { ...c, value: Number.isFinite(Number(e.target.value)) && e.target.value !== '' ? Number(e.target.value) : e.target.value }))} className="h-8 w-[80px] px-2 rounded-lg text-[12.5px] outline-none" style={{ background: 'rgba(251,191,36,.08)', border: `1px solid ${C.if}55`, color: C.text }}/>
        <button onClick={() => onChange(removeCondition(r, i))} aria-label="Remove condition" style={{ color: C.dim }}><X size={13}/></button>
      </span>)}
      {pro && <button onClick={() => onChange(addCondition(r))} className="h-8 px-2.5 rounded-lg text-[12px] font-semibold" style={{ border: `1px dashed ${C.if}77`, color: C.if }}>+ condition</button>}
    </Row>}

    {r.do.map((a, i) => <Row key={i} label={i === 0 ? 'Do' : 'and'} tone={C.do}>
      <Pick value={a.action} options={ACTION_CHOICES.map(x => ({ id: x.id, name: x.says }))} onPick={v => onChange(setAction(r, i, v))} tone={C.do} testid={`gs-rule-action-${i}`}/>
      {Object.entries(ACTIONS[a.action]?.params ?? {}).map(([k, kind]) => <Blank key={k} k={k} kind={kind} value={a[k]} project={project} level={level} optional={a.action === 'winLevel' && k === 'next'} onSet={v => onChange(setActionParam(r, i, k, v))} tone={C.do}/>)}
      {r.do.length > 1 && <button onClick={() => onChange(removeAction(r, i))} aria-label="Remove this action" style={{ color: C.dim }}><X size={13}/></button>}
    </Row>)}
    <button onClick={() => onChange(addAction(r))} className="h-8 px-3 rounded-lg text-[12px] font-semibold" style={{ border: `1px dashed ${C.do}77`, color: C.do }} data-testid="gs-rule-add-action">+ and also…</button>

    {problems.length > 0 && <ul className="text-[12px] space-y-0.5" style={{ color: C.if }}>{problems.map(p => <li key={p}>• {p}</li>)}</ul>}
    <div><button onClick={onDone} className="h-8 px-3 rounded-lg text-[12.5px] font-semibold flex items-center gap-1.5" style={{ border: `1px solid ${C.line}` }}><Check size={13}/>Done</button></div>
  </div>;
}

const Row = ({ label, tone, children }: { label: string; tone: string; children: React.ReactNode }) =>
  <div className="flex flex-wrap items-center gap-2 pt-3"><span className="w-[58px] shrink-0 text-[11px] font-black uppercase tracking-wider" style={{ color: tone }}>{label}</span>{children}</div>;

function Pick({ value, options, onPick, tone, testid }: { value: string; options: { id: string; name: string }[]; onPick: (v: string) => void; tone: string; testid?: string }) {
  return <select value={value} onChange={e => onPick(e.target.value)} className="h-8 px-2.5 rounded-lg text-[13px] font-semibold outline-none max-w-[280px]" style={{ background: `${tone}1f`, border: `1px solid ${tone}66`, color: '#fff' }} data-testid={testid}>
    {options.map(o => <option key={o.id} value={o.id} style={{ background: '#15131d' }}>{o.name}</option>)}
  </select>;
}

function Blank({ k, kind, value, project, level, onSet, tone, optional }: { k: string; kind: ParamKind; value: ParamValue | undefined; project: GameProject; level: GameLevel; onSet: (v: ParamValue | undefined) => void; tone: string; optional?: boolean }) {
  const list = choicesFor(kind, project, level);
  const style = { background: `${tone}14`, border: `1px dashed ${value === undefined || value === '' ? C.if : `${tone}66`}`, color: C.text };
  const label = kind === 'zone' ? 'place' : kind === 'cast' ? 'who' : kind === 'seconds' ? 'seconds' : kind === 'level' ? (optional ? 'then go to (optional)' : 'level') : k;
  if (list && list.length === 0 && !optional) return <span className="text-[12px] px-2 py-1 rounded-lg" style={{ border: `1px dashed ${C.if}`, color: C.if }}>
    {kind === 'zone' ? 'This level has no places yet. Add one in World.' : kind === 'cast' ? 'No cast yet. Add them in Story.' : 'Nothing to pick yet.'}
  </span>;
  if (list) return <select aria-label={label} value={typeof value === 'string' ? value : ''} onChange={e => onSet(e.target.value || undefined)} className="h-8 px-2 rounded-lg text-[12.5px] outline-none max-w-[220px]" style={style}>
    <option value="">{optional ? 'then stay (optional)' : `choose ${label}…`}</option>
    {list.map(o => <option key={o.id} value={o.id} style={{ background: '#15131d' }}>{o.name}</option>)}
  </select>;
  if (kind === 'number' || kind === 'seconds') return <label className="inline-flex items-center gap-1 text-[12px]" style={{ color: C.dim }}>
    <input aria-label={label} type="number" min={0} value={typeof value === 'number' ? value : ''} onChange={e => onSet(e.target.value === '' ? undefined : Number(e.target.value))} className="h-8 w-[76px] px-2 rounded-lg text-[12.5px] outline-none" style={style}/>{kind === 'seconds' ? 's' : ''}
  </label>;
  return <input aria-label={label} value={typeof value === 'string' ? value : ''} placeholder={kind === 'cast' ? 'who (e.g. Dracula)' : kind === 'item' ? 'what (e.g. keys)' : 'type it'} onChange={e => onSet(e.target.value)} className="h-8 w-[200px] px-2 rounded-lg text-[12.5px] outline-none" style={style}/>;
}
