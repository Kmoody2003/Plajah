// The skimmer on a practice carrier on this computer.
import '../../index.css';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import SkimmerRoom from '../../components/broadcast/SkimmerRoom';
import { SkimDesk } from '../../services/playout/skimmer';
import { watchOf } from '../../services/playout/watchClient';
const watch = watchOf('practice_skim', async () => ({ 'x-uid': new URLSearchParams(location.search).get('as') ?? 'practice' }), 'http://127.0.0.1:3304');
if (new URLSearchParams(location.search).has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }
const App: React.FC = () => { const [d, set] = useState<SkimDesk | null>(null); useEffect(() => { const go = () => fetch('/skim-link').then((r) => r.json()).then((l) => set(new SkimDesk(`http://127.0.0.1:${l.port}`, l.key)), () => setTimeout(go, 1500)); void go(); }, []); return d ? <SkimmerRoom desk={d} watch={watch} /> : <p style={{ padding: 32, color: '#999', fontFamily: 'sans-serif' }}>The practice skimmer is not running.</p>; };
createRoot(document.getElementById('root')!).render(<App />);
