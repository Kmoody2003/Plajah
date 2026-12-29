// The formula library: pick one, change its numbers, see the answer. Each is a Compute cell, so it can go on to Tutto as it stands.
import React, { useEffect, useState } from 'react';
import type { TelaComputeCell, TelaComputeDevice } from '../../../types';
import type { Template } from '../../../data/museion/templates';
import { codeCell, makeCompute } from '../../../services/compute/block';
import { Button } from '../../ui';
import { TelaCompute } from '../../tela/compute/TelaCompute';
import { TemplatePicker, useTemplates } from '../../tela/compute/TemplatePicker';
import { Problem } from '../research/parts';
import { openCompute } from '../workspace/tools';

const Formulas: React.FC<{ field?: string; uid?: string; onCompute?: (cells: TelaComputeCell[]) => void }> = ({ field, uid, onCompute }) => {
  const all = useTemplates(), [t, setT] = useState<Template | null>(null), [dev, setDev] = useState<TelaComputeDevice | null>(null), [go, setGo] = useState(0), [list, setList] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const pick = (x: Template) => { setT(x); setDev(makeCompute(`formula_${x.id}`, [codeCell(x.code)])); setGo(n => n + 1); setList(false); setErr(''); };
  // Start with something on show: the field's first dating tool, or its first common formula.
  useEffect(() => { if (!all) return; const mine = field ? all.filter(x => x.fields.includes(field)).sort((a, b) => a.fields.indexOf(field) - b.fields.indexOf(field)) : all; const first = mine.find(x => x.dating && field === 'archaeology') ?? mine.find(x => x.level === 'common' && !x.dating && !/simulate\(/.test(x.code)) ?? mine[0]; if (first) pick(first); }, [all, field]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = async () => { if (!dev || !t) return; setErr(''); setBusy(true); try { await openCompute(uid ?? '', t.title, dev.cells); } catch (e: any) { setErr(e?.message || 'That did not open. Try again.'); } setBusy(false); };
  return <div className="cx-host cx-lib cx" data-list={list || undefined}>
    <div className="cx-lib-list"><TemplatePicker field={field} fixed={!!field} chosen={t?.id} onPick={pick} /></div>
    <div className="cx-lib-card">
      <div className="cx-lib-more"><Button onClick={() => setList(!list)} aria-expanded={list}>{list ? 'Back to the formula' : 'Choose another formula'}</Button></div>
      {dev && <TelaCompute key={dev.id} device={dev} bare runAt={go} onChange={p => setDev(d => (d ? { ...d, ...p } : d))} />}
      <Problem>{err}</Problem>
      {dev && <div className="mu-row" style={{ marginTop: 12 }}>{uid && <Button loading={busy} onClick={() => void keep()}>Keep it in Tutto</Button>}{onCompute && <Button variant="ghost" onClick={() => onCompute(dev.cells.map(c => codeCell(c.text)))}>Open in Compute</Button>}</div>}
    </div>
  </div>;
};
export default Formulas;
