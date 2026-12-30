// Simulate something real, then do the maths on it. Both run Plajah Build's solvers; Compute is the same block Tutto documents use.
import React, { Suspense, lazy, useEffect, useState } from 'react';
import type { TelaComputeCell, TelaComputeDevice } from '../../../types';
import { Button } from '../../ui';
import { SIM_IDS } from '../../../services/build/sims/catalog';
import { codeCell, makeCompute } from '../../../services/compute/block';
import { Problem, Tabs } from '../research/parts';
import { openCompute } from '../workspace/tools';

const SimStage = lazy(() => import('../../build/sims/SimStage')), TelaCompute = lazy(() => import('../../tela/compute/TelaCompute')), Formulas = lazy(() => import('./Formulas')), StatsDesk = lazy(() => import('../stats/StatsDesk'));
/** Something another part of the page wants worked out. n changes for each new request. */
export interface Ask { cells: TelaComputeCell[]; n: number }
type Way = 'simulate' | 'stats' | 'formulas' | 'compute';
export const ComputeBand: React.FC<{ uid?: string; ask: Ask | null }> = ({ uid, ask }) => {
  const [way, setWay] = useState<Way>('simulate'), [dev, setDev] = useState<TelaComputeDevice>(() => makeCompute('museion')), [go, setGo] = useState(0), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const take = (cells: TelaComputeCell[]) => { setDev(d => ({ ...d, cells: [...d.cells.filter(c => c.text.trim()), ...cells] })); setGo(n => n + 1); setWay('compute'); };
  useEffect(() => { if (ask) take(ask.cells); }, [ask?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = async () => { setErr(''); setBusy(true); try { await openCompute(uid ?? '', 'Compute', dev.cells); } catch (e: any) { setErr(e?.message || 'That did not open. Try again.'); } setBusy(false); }, some = dev.cells.some(c => c.text.trim());
  return <>
    <div className="mu-row" style={{ justifyContent: 'space-between', gap: 16, marginBottom: 18 }}>
      <div style={{ flex: '1 1 420px' }}><h2>Compute</h2><p style={{ marginTop: 6, maxWidth: '62ch', fontSize: 18 }}>Load a bridge until it strains, or pick a ready formula from any of the sixteen fields and change its numbers. It runs on your device, with Plajah Build’s own solvers.</p></div>
      {way === 'compute' && uid && <Button loading={busy} disabled={!some} onClick={() => void keep()}>Keep it in Tutto</Button>}
    </div>
    <Tabs<Way> label="Compute" items={[['simulate', 'Simulate'], ['stats', 'Test and fit'], ['formulas', 'Formulas'], ['compute', 'Solve and chart']] as const} value={way} onChange={setWay} />
    <Problem>{err}</Problem>
    <div role="tabpanel"><Suspense fallback={<p className="mu-dim" style={{ minHeight: 320 }}>Loading…</p>}>
      {way === 'stats' ? <StatsDesk uid={uid} /> : way === 'formulas' ? <Formulas uid={uid} onCompute={take} /> : way === 'simulate' ? <SimStage start="bridge" picks={SIM_IDS} onCompute={code => take([codeCell(code)])} />
        : <div className="cx-host"><TelaCompute device={dev} runAt={go} onChange={patch => setDev(d => ({ ...d, ...patch }))} /></div>}
    </Suspense></div>
  </>;
};
