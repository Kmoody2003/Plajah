// The Electronics Lab room with no app around it.
//   npx vite --config elec-lab.vite.config.mjs  ->  http://127.0.0.1:3231/
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import ElecRoom from '../../components/elec/ElecRoom';
import ScanPanel from '../../components/elec/ScanPanel';
import { ELEC_CSS } from '../../components/elec/style';
import { circuitSvg } from '../../services/elec/render';
import type { Circuit } from '../../services/elec/circuit';
import * as sim from '../../services/elec/sim';
import * as designs from '../../services/elec/designs';
import * as checks from '../../services/elec/checks';

(window as any).elec = { sim, designs, checks };
// ?scan=1: only the diagram reader, and the circuit it makes.
function ScanLab() { const [got, setGot] = React.useState<{ c: Circuit; said: string } | null>(null); return got ? <div data-testid="scan-lab-done" style={{ background: '#fff', color: '#111', padding: 16, minHeight: '100vh' }}><p>{got.said}</p><button onClick={() => setGot(null)}>Again</button><div dangerouslySetInnerHTML={{ __html: circuitSvg(got.c).svg }}/></div> : <><style>{ELEC_CSS}</style><ScanPanel onClose={() => console.log('[elec-lab] closed')} onMake={(c, said) => { (window as any).made = c; setGot({ c, said }); }}/></>; }
createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).has('scan') ? <ScanLab/> : <ElecRoom
  onAddToTela={async a => { (window as any).lastAdd = a; console.log('[elec-lab] add', a.width, a.height, a.summary); }}
  onSendTable={async (title, rows) => { (window as any).lastTable = { title, rows }; }}/>);
