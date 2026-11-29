// WorkbookPanels — the side panels and pop-up menus of the Grid workbook UI (TelaWorkbook):
// Find & replace, Name Manager, conditional-format rules, data validation, the column
// filter menu and the right-click menu. Each panel edits through pure sheet ops and hands
// the new workbook to `commit`, so every change is one undo step in the Tela document.

import React, { useMemo, useState } from 'react';
import {
  addConditionalFormat, addDataValidation, deleteName, engineSource, filterColumnValues, findAll, parseRange, rangeToA1,
  removeConditionalFormat, removeDataValidation, replaceAll, setFilter, setName, sortRange, validateName,
  type CellStyle, type ConditionalRule, type DataValidation, type FilterColumn, type FindMatch, type SheetEngine, type Sheet, type Workbook,
} from '../../../services/tela/sheet';
import type { Rect } from './selection';

export type Commit = (next: Workbook, label: string) => void;

const C = {
  bg: '#FFFFFF', line: '#E3DCEB', muted: '#6E6480', fg: '#1B1523', accent: '#7A1FB0', accentSoft: '#F1E6F8', danger: '#B3261E',
};
const panelStyle: React.CSSProperties = {
  position: 'absolute', top: 8, right: 22, zIndex: 40, width: 310, maxHeight: 'calc(100% - 16px)', overflowY: 'auto',
  background: C.bg, border: `1px solid ${C.line}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(40,20,60,0.18)',
  padding: 12, fontSize: 12, color: C.fg, userSelect: 'text',
};
const input: React.CSSProperties = { height: 26, border: `1px solid ${C.line}`, borderRadius: 6, padding: '0 7px', fontSize: 12, color: C.fg, background: '#FFFFFF', minWidth: 0 };
const small: React.CSSProperties = { height: 26, padding: '0 10px', borderRadius: 6, border: `1px solid ${C.line}`, background: '#FFFFFF', color: C.fg, fontSize: 12, fontWeight: 600, cursor: 'pointer' };
const primary: React.CSSProperties = { ...small, background: C.accent, borderColor: C.accent, color: '#FFFFFF' };
const label: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.04em' };

function Header({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
      <strong style={{ fontSize: 13.5, flex: 1 }}>{title}</strong>
      <button type="button" aria-label="Close" onClick={onClose} style={{ border: 'none', background: 'transparent', fontSize: 16, color: C.muted, cursor: 'pointer' }}>×</button>
    </div>
  );
}

/** Stop grid shortcuts from firing while typing in a panel. */
const stopKeys = (e: React.KeyboardEvent) => e.stopPropagation();

export const quoteSheet = (name: string) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);
export function absoluteRef(sheetName: string, r: Rect): string {
  const a = rangeToA1(r).split(':').map(p => p.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2')).join(':');
  return `${quoteSheet(sheetName)}!${a}`;
}

// ── Find & replace ───────────────────────────────────────────────────────────

export function FindPanel({ wb, engine, sheet, replaceMode, commit, onGo, onHits, onClose }: {
  wb: Workbook; engine: SheetEngine; sheet: Sheet; replaceMode: boolean; commit: Commit;
  onGo: (m: FindMatch) => void; onHits: (hits: FindMatch[]) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [rep, setRep] = useState('');
  const [showRep, setShowRep] = useState(replaceMode);
  const [matchCase, setMatchCase] = useState(false);
  const [entire, setEntire] = useState(false);
  const [regex, setRegex] = useState(false);
  const [scope, setScope] = useState<'sheet' | 'book'>('sheet');
  const [lookIn, setLookIn] = useState<'values' | 'formulas'>('values');
  const [idx, setIdx] = useState(-1);
  const [msg, setMsg] = useState('');
  const opts = { matchCase, entireCell: entire, regex, lookIn, sheetId: scope === 'sheet' ? sheet.id : undefined, values: engineSource(engine) };
  const hits = useMemo(() => { try { return q ? findAll(wb, q, opts) : []; } catch { return []; } },
    [wb, q, matchCase, entire, regex, scope, lookIn, sheet.id]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { onHits(hits); }, [hits]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = (dir: 1 | -1) => {
    if (!hits.length) { setMsg(q ? 'No matches.' : ''); return; }
    const i = (idx + dir + hits.length) % hits.length;
    setIdx(i); setMsg(`${i + 1} of ${hits.length}`); onGo(hits[i]);
  };
  const doReplaceAll = () => {
    try {
      const out = replaceAll(wb, q, rep, { ...opts, lookIn: 'formulas' });
      if (out.count) commit(out.workbook, `Replace ${out.count}`);
      setMsg(out.count ? `Replaced ${out.count} cell${out.count === 1 ? '' : 's'}.` : 'Nothing to replace.');
    } catch (err) { setMsg(err instanceof Error ? err.message : 'Replace failed.'); }
  };
  return (
    <div style={panelStyle} onKeyDown={stopKeys} data-testid="tela-wb-find">
      <Header title={showRep ? 'Find and replace' : 'Find'} onClose={onClose} />
      <div style={{ display: 'grid', gap: 8 }}>
        <input autoFocus aria-label="Find" placeholder="Find" style={input} value={q} onChange={e => { setQ(e.target.value); setIdx(-1); setMsg(''); }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); next(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') onClose(); }} />
        {showRep && <input aria-label="Replace with" placeholder="Replace with" style={input} value={rep} onChange={e => setRep(e.target.value)} />}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
          <label><input type="checkbox" checked={matchCase} onChange={e => setMatchCase(e.target.checked)} /> Match case</label>
          <label><input type="checkbox" checked={entire} onChange={e => setEntire(e.target.checked)} /> Whole cell</label>
          <label><input type="checkbox" checked={regex} onChange={e => setRegex(e.target.checked)} /> Regular expression</label>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select aria-label="Search in" style={{ ...input, flex: 1 }} value={scope} onChange={e => setScope(e.target.value as 'sheet' | 'book')}><option value="sheet">This sheet</option><option value="book">All sheets</option></select>
          {!showRep && <select aria-label="Look in" style={{ ...input, flex: 1 }} value={lookIn} onChange={e => setLookIn(e.target.value as 'values' | 'formulas')}><option value="values">Values</option><option value="formulas">Formulas</option></select>}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" style={small} onClick={() => next(-1)}>Previous</button>
          <button type="button" style={primary} onClick={() => next(1)}>Find next</button>
          {showRep ? <button type="button" style={small} onClick={doReplaceAll} disabled={!q}>Replace all</button>
            : <button type="button" style={small} onClick={() => setShowRep(true)}>Replace…</button>}
        </div>
        <div aria-live="polite" style={{ color: C.muted, minHeight: 16 }}>{msg || (q ? `${hits.length} match${hits.length === 1 ? '' : 'es'}` : '')}</div>
      </div>
    </div>
  );
}

// ── Name Manager ─────────────────────────────────────────────────────────────

export function NamesPanel({ wb, sheet, selRect, commit, onGo, onClose }: {
  wb: Workbook; sheet: Sheet; selRect: Rect; commit: Commit; onGo: (sheetName: string | null, ref: string) => void; onClose: () => void;
}) {
  const [name, setNameText] = useState('');
  const [ref, setRef] = useState(() => absoluteRef(sheet.name, selRect));
  const [local, setLocal] = useState(false);
  const [err, setErr] = useState('');
  React.useEffect(() => { setRef(absoluteRef(sheet.name, selRect)); }, [sheet.name, selRect.r1, selRect.c1, selRect.r2, selRect.c2]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = () => {
    const n = name.trim(); const r = ref.trim().replace(/^=/, '');
    const bad = validateName(wb, n, local ? sheet.id : undefined);
    if (bad) { setErr(bad); return; }
    if (!r) { setErr('Say what the name refers to.'); return; }
    try { commit(setName(wb, { name: n, ref: r, ...(local ? { sheetId: sheet.id } : {}) }).workbook, `Name ${n}`); setNameText(''); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not add the name.'); }
  };
  const sheetName = (id?: string) => (id ? wb.sheets.find(s => s.id === id)?.name ?? '?' : 'Workbook');
  return (
    <div style={panelStyle} onKeyDown={stopKeys} data-testid="tela-wb-names">
      <Header title="Named ranges" onClose={onClose} />
      <div style={{ display: 'grid', gap: 6 }}>
        <span style={label}>New name</span>
        <input aria-label="Name" placeholder="TaxRate" style={input} value={name} onChange={e => setNameText(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
        <input aria-label="Refers to" placeholder="Sheet1!$A$1:$A$10 or 0.07" style={input} value={ref} onChange={e => setRef(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
        <label><input type="checkbox" checked={local} onChange={e => setLocal(e.target.checked)} /> Only on {sheet.name}</label>
        <div style={{ display: 'flex', gap: 6 }}><button type="button" style={primary} onClick={add}>Add name</button></div>
        {err && <div role="alert" style={{ color: C.danger }}>{err}</div>}
      </div>
      <div style={{ marginTop: 12, display: 'grid', gap: 4 }}>
        <span style={label}>{wb.names.length} name{wb.names.length === 1 ? '' : 's'}</span>
        {wb.names.length === 0 && <div style={{ color: C.muted }}>Names make formulas readable: =Total*TaxRate.</div>}
        {wb.names.map(n => (
          <div key={`${n.sheetId ?? ''}:${n.name}`} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 4, padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 6 }}>
            <button type="button" onClick={() => onGo(null, n.ref)} style={{ textAlign: 'left', border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', color: C.fg, minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{n.name}</div>
              <div style={{ fontFamily: 'ui-monospace, Consolas, monospace', color: C.muted, overflowWrap: 'anywhere' }}>={n.ref}</div>
              <div style={{ color: C.muted, fontSize: 11 }}>{sheetName(n.sheetId)}</div>
            </button>
            <button type="button" aria-label={`Delete ${n.name}`} style={{ ...small, color: C.danger }} onClick={() => commit(deleteName(wb, n.name, n.sheetId).workbook, `Delete name ${n.name}`)}>Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Conditional formatting ───────────────────────────────────────────────────

type CfKind = 'gt' | 'lt' | 'between' | 'eq' | 'text' | 'dup' | 'top' | 'scale' | 'bar' | 'formula';
const CF_KINDS: { id: CfKind; label: string }[] = [
  { id: 'gt', label: 'Greater than' }, { id: 'lt', label: 'Less than' }, { id: 'between', label: 'Between' }, { id: 'eq', label: 'Equal to' },
  { id: 'text', label: 'Text contains' }, { id: 'dup', label: 'Duplicate values' }, { id: 'top', label: 'Top 10 items' },
  { id: 'scale', label: 'Colour scale' }, { id: 'bar', label: 'Data bars' }, { id: 'formula', label: 'Custom formula' },
];

function describeRule(r: ConditionalRule): string {
  switch (r.type) {
    case 'cellIs': return `Cell ${r.operator.replace(/([A-Z])/g, ' $1').toLowerCase()} ${r.formulas.join(' and ')}`;
    case 'expression': return `Formula =${r.formula}`;
    case 'containsText': return `Text contains "${r.text}"`;
    case 'duplicateValues': return 'Duplicate values';
    case 'top10': return `${r.bottom ? 'Bottom' : 'Top'} ${r.rank}${r.percent ? '%' : ''}`;
    case 'colorScale': return `Colour scale (${r.colors.length} colours)`;
    case 'dataBar': return 'Data bars';
    default: return r.type;
  }
}

export function CfPanel({ wb, sheet, ranges, commit, onClose }: { wb: Workbook; sheet: Sheet; ranges: string[]; commit: Commit; onClose: () => void }) {
  const [kind, setKind] = useState<CfKind>('gt');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [fill, setFill] = useState('#FCE4E4');
  const [color, setColor] = useState('#9C1C1C');
  const [lo, setLo] = useState('#F8696B');
  const [hi, setHi] = useState('#63BE7B');
  const [err, setErr] = useState('');
  const style: CellStyle = { fill: { color: fill }, font: { color } };
  const needsA = ['gt', 'lt', 'between', 'eq', 'text', 'top', 'formula'].includes(kind);
  const add = () => {
    let rule: ConditionalRule;
    const v = a.trim().replace(/^=/, '');
    if (needsA && !v) { setErr('Enter a value.'); return; }
    if (kind === 'gt') rule = { type: 'cellIs', operator: 'greaterThan', formulas: [v], style };
    else if (kind === 'lt') rule = { type: 'cellIs', operator: 'lessThan', formulas: [v], style };
    else if (kind === 'eq') rule = { type: 'cellIs', operator: 'equal', formulas: [/^-?\d/.test(v) ? v : `"${v.replace(/"/g, '""')}"`], style };
    else if (kind === 'between') { if (!b.trim()) { setErr('Enter both values.'); return; } rule = { type: 'cellIs', operator: 'between', formulas: [v, b.trim().replace(/^=/, '')], style }; }
    else if (kind === 'text') rule = { type: 'containsText', text: a.trim(), style };
    else if (kind === 'dup') rule = { type: 'duplicateValues', style };
    else if (kind === 'top') rule = { type: 'top10', rank: Math.max(1, parseInt(v, 10) || 10), style };
    else if (kind === 'scale') rule = { type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'max' }], colors: [lo, hi] };
    else if (kind === 'bar') rule = { type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: fill === '#FCE4E4' ? '#9B5DE5' : fill };
    else rule = { type: 'expression', formula: v, style };
    try { commit(addConditionalFormat(wb, sheet.id, { ranges: ranges.join(' '), rule }).workbook, 'Conditional format'); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not add the rule.'); }
  };
  const rules = sheet.conditionalFormats ?? [];
  return (
    <div style={panelStyle} onKeyDown={stopKeys} data-testid="tela-wb-cf">
      <Header title="Conditional formatting" onClose={onClose} />
      <div style={{ display: 'grid', gap: 6 }}>
        <span style={label}>Apply to {ranges.join(', ')}</span>
        <select aria-label="Rule" style={input} value={kind} onChange={e => setKind(e.target.value as CfKind)}>{CF_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        {needsA && <input aria-label="Value" style={input} placeholder={kind === 'formula' ? '=$B2>100' : kind === 'top' ? '10' : 'Value or cell, e.g. 100 or $B$1'} value={a} onChange={e => setA(e.target.value)} />}
        {kind === 'between' && <input aria-label="And" style={input} placeholder="and" value={b} onChange={e => setB(e.target.value)} />}
        {kind === 'scale' ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <label>Low <input type="color" value={lo} onChange={e => setLo(e.target.value)} /></label>
            <label>High <input type="color" value={hi} onChange={e => setHi(e.target.value)} /></label>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <label>{kind === 'bar' ? 'Bar' : 'Fill'} <input type="color" value={fill} onChange={e => setFill(e.target.value)} /></label>
            {kind !== 'bar' && <label>Text <input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>}
          </div>
        )}
        <div><button type="button" style={primary} onClick={add}>Add rule</button></div>
        {err && <div role="alert" style={{ color: C.danger }}>{err}</div>}
      </div>
      <div style={{ marginTop: 12, display: 'grid', gap: 4 }}>
        <span style={label}>Rules on {sheet.name}</span>
        {rules.length === 0 && <div style={{ color: C.muted }}>No rules yet.</div>}
        {rules.map(cf => (
          <div key={cf.id} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 6 }}>
            <span style={{ width: 14, height: 14, borderRadius: 3, flex: 'none', background: 'style' in cf.rule ? cf.rule.style.fill?.color ?? '#fff' : cf.rule.type === 'colorScale' ? `linear-gradient(90deg, ${cf.rule.colors.join(',')})` : cf.rule.type === 'dataBar' ? cf.rule.color : '#fff', border: `1px solid ${C.line}` }} />
            <span style={{ flex: 1, minWidth: 0 }}><div>{describeRule(cf.rule)}</div><div style={{ color: C.muted, fontFamily: 'ui-monospace, Consolas, monospace' }}>{cf.ranges}</div></span>
            <button type="button" aria-label="Delete rule" style={{ ...small, color: C.danger }} onClick={() => commit(removeConditionalFormat(wb, sheet.id, cf.id).workbook, 'Remove rule')}>Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Data validation ──────────────────────────────────────────────────────────

type DvKind = 'list' | 'listRange' | 'whole' | 'decimal' | 'textLength' | 'custom';
export function DvPanel({ wb, sheet, ranges, commit, onClose }: { wb: Workbook; sheet: Sheet; ranges: string[]; commit: Commit; onClose: () => void }) {
  const [kind, setKind] = useState<DvKind>('list');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [stop, setStop] = useState<'stop' | 'warning' | 'information'>('stop');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const add = () => {
    const v = a.trim().replace(/^=/, ''), w = b.trim().replace(/^=/, '');
    if (!v) { setErr(kind === 'list' ? 'Enter the choices, separated by commas.' : 'Enter a value.'); return; }
    let dv: Omit<DataValidation, 'id'>;
    const base = { ranges: ranges.join(' '), allowBlank: true, errorStyle: stop, ...(msg.trim() ? { error: msg.trim(), errorTitle: 'Check this value' } : {}) };
    if (kind === 'list') dv = { ...base, type: 'list', list: v.split(',').map(s => s.trim()).filter(Boolean), showDropdown: true };
    else if (kind === 'listRange') dv = { ...base, type: 'list', formula1: v, showDropdown: true };
    else if (kind === 'custom') dv = { ...base, type: 'custom', formula1: v };
    else dv = { ...base, type: kind, operator: w ? 'between' : 'greaterThanOrEqual', formula1: v, ...(w ? { formula2: w } : {}) };
    try { commit(addDataValidation(wb, sheet.id, dv).workbook, 'Data validation'); setErr(''); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not add the rule.'); }
  };
  const list = sheet.dataValidations ?? [];
  const describe = (d: DataValidation) => d.type === 'list' ? (d.list ? `List: ${d.list.join(', ')}` : `List from ${d.formula1}`) : d.type === 'custom' ? `Formula =${d.formula1}` : `${d.type} ${d.formula2 ? `between ${d.formula1} and ${d.formula2}` : `≥ ${d.formula1}`}`;
  return (
    <div style={panelStyle} onKeyDown={stopKeys} data-testid="tela-wb-dv">
      <Header title="Data validation" onClose={onClose} />
      <div style={{ display: 'grid', gap: 6 }}>
        <span style={label}>Apply to {ranges.join(', ')}</span>
        <select aria-label="Allow" style={input} value={kind} onChange={e => setKind(e.target.value as DvKind)}>
          <option value="list">Dropdown list (typed choices)</option>
          <option value="listRange">Dropdown list (from cells)</option>
          <option value="whole">Whole number</option>
          <option value="decimal">Decimal number</option>
          <option value="textLength">Text length</option>
          <option value="custom">Custom formula</option>
        </select>
        <input aria-label="Criteria" style={input} value={a} onChange={e => setA(e.target.value)}
          placeholder={kind === 'list' ? 'Yes, No, Maybe' : kind === 'listRange' ? '$A$2:$A$10' : kind === 'custom' ? 'ISNUMBER(A1)' : 'Minimum'} />
        {['whole', 'decimal', 'textLength'].includes(kind) && <input aria-label="Maximum" style={input} placeholder="Maximum (optional)" value={b} onChange={e => setB(e.target.value)} />}
        <select aria-label="When the value is wrong" style={input} value={stop} onChange={e => setStop(e.target.value as typeof stop)}>
          <option value="stop">Reject the value</option>
          <option value="warning">Warn, but allow</option>
          <option value="information">Inform, and allow</option>
        </select>
        <input aria-label="Error message" style={input} placeholder="Message to show (optional)" value={msg} onChange={e => setMsg(e.target.value)} />
        <div><button type="button" style={primary} onClick={add}>Add rule</button></div>
        {err && <div role="alert" style={{ color: C.danger }}>{err}</div>}
      </div>
      <div style={{ marginTop: 12, display: 'grid', gap: 4 }}>
        <span style={label}>Rules on {sheet.name}</span>
        {list.length === 0 && <div style={{ color: C.muted }}>No rules yet.</div>}
        {list.map(d => (
          <div key={d.id} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 6 }}>
            <span style={{ flex: 1, minWidth: 0 }}><div>{describe(d)}</div><div style={{ color: C.muted, fontFamily: 'ui-monospace, Consolas, monospace' }}>{d.ranges}</div></span>
            <button type="button" aria-label="Delete rule" style={{ ...small, color: C.danger }} onClick={() => commit(removeDataValidation(wb, sheet.id, d.id).workbook, 'Remove validation')}>Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Column filter menu ───────────────────────────────────────────────────────

export function FilterMenu({ wb, engine, sheet, col, x, y, commit, onClose }: {
  wb: Workbook; engine: SheetEngine; sheet: Sheet; col: number; x: number; y: number; commit: Commit; onClose: () => void;
}) {
  const filter = sheet.filter!;
  const src = useMemo(() => engineSource(engine), [engine]);
  const values = useMemo(() => filterColumnValues(sheet, filter, col, src), [sheet, filter, col, src]);
  const current = filter.columns.find(c => c.col === col);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(current?.values ?? values));
  const [search, setSearch] = useState('');
  const [contains, setContains] = useState(current?.conditions?.[0]?.op === 'contains' ? String(current.conditions[0].value ?? '') : '');
  const shown = values.filter(v => v.toLowerCase().includes(search.toLowerCase()));
  const range = parseRange(filter.range)!;
  const dataRange = rangeToA1({ ...range, r1: range.r1 + 1 });

  const apply = (colFilter: FilterColumn | null) => {
    const cols = filter.columns.filter(c => c.col !== col);
    if (colFilter) cols.push(colFilter);
    commit(setFilter(wb, sheet.id, { ...filter, columns: cols }, src).workbook, 'Filter');
    onClose();
  };
  const ok = () => {
    if (contains.trim()) return apply({ col, conditions: [{ op: 'contains', value: contains.trim() }] });
    if (checked.size === values.length) return apply(null);
    apply({ col, values: values.filter(v => checked.has(v)) });
  };
  const sort = (descending: boolean) => {
    commit(sortRange(wb, sheet.id, dataRange, [{ col, descending }], { values: src }).workbook, descending ? 'Sort Z to A' : 'Sort A to Z');
    onClose();
  };
  return (
    <div role="dialog" aria-label="Filter column" data-testid="tela-wb-filtermenu" onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }} onPointerDown={e => e.stopPropagation()}
      style={{ ...panelStyle, position: 'absolute', left: x, top: y, right: 'auto', width: 250 }}>
      <div style={{ display: 'grid', gap: 4 }}>
        <button type="button" style={{ ...small, textAlign: 'left' }} onClick={() => sort(false)}>Sort A → Z</button>
        <button type="button" style={{ ...small, textAlign: 'left' }} onClick={() => sort(true)}>Sort Z → A</button>
      </div>
      <div style={{ ...label, marginTop: 10 }}>Text contains</div>
      <input aria-label="Text contains" style={{ ...input, width: '100%', boxSizing: 'border-box' }} value={contains} onChange={e => setContains(e.target.value)} placeholder="Leave empty to pick values" />
      <div style={{ ...label, marginTop: 10 }}>Values</div>
      <input aria-label="Search values" style={{ ...input, width: '100%', boxSizing: 'border-box', marginBottom: 4 }} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search" />
      <label style={{ display: 'block', padding: '2px 0' }}><input type="checkbox" checked={checked.size === values.length} onChange={e => setChecked(e.target.checked ? new Set(values) : new Set())} /> (Select all)</label>
      <div style={{ maxHeight: 180, overflowY: 'auto', border: `1px solid ${C.line}`, borderRadius: 6, padding: '2px 6px' }}>
        {shown.map(v => (
          <label key={v} style={{ display: 'block', padding: '2px 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            <input type="checkbox" checked={checked.has(v)} onChange={e => { const n = new Set(checked); if (e.target.checked) n.add(v); else n.delete(v); setChecked(n); }} /> {v === '' ? '(Blanks)' : v}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 10, justifyContent: 'flex-end' }}>
        {current && <button type="button" style={small} onClick={() => apply(null)}>Clear</button>}
        <button type="button" style={small} onClick={onClose}>Cancel</button>
        <button type="button" style={primary} onClick={ok}>OK</button>
      </div>
    </div>
  );
}

// ── Right-click menu ─────────────────────────────────────────────────────────

export interface MenuItem { label: string; onSelect?: () => void; separator?: boolean; disabled?: boolean; hint?: string }

export function ContextMenu({ x, y, items, maxHeight, onClose }: { x: number; y: number; items: MenuItem[]; maxHeight?: number; onClose: () => void }) {
  return (
    <div role="menu" data-testid="tela-wb-menu" onPointerDown={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}
      style={{ position: 'absolute', left: x, top: y, zIndex: 50, minWidth: 210, maxHeight, overflowY: 'auto', background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, boxShadow: '0 12px 32px rgba(40,20,60,0.2)', padding: 4, fontSize: 12.5, color: C.fg }}>
      {items.map((it, i) => it.separator ? <div key={i} style={{ height: 1, background: C.line, margin: '4px 2px' }} /> : (
        <button key={i} type="button" role="menuitem" disabled={it.disabled} autoFocus={i === 0}
          onClick={() => { onClose(); it.onSelect?.(); }}
          style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 12, padding: '6px 10px', border: 'none', borderRadius: 5, background: 'transparent', color: it.disabled ? '#B5ACC2' : C.fg, cursor: it.disabled ? 'default' : 'pointer', textAlign: 'left', fontSize: 12.5 }}
          onMouseEnter={e => { if (!it.disabled) (e.currentTarget.style.background = C.accentSoft); }} onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
          <span style={{ flex: 1 }}>{it.label}</span>{it.hint && <span style={{ color: C.muted, fontSize: 11 }}>{it.hint}</span>}
        </button>
      ))}
    </div>
  );
}
