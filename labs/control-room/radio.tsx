// The radio control room on a practice station on this computer.
import '../../index.css';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import RadioRoom from '../../components/broadcast/RadioRoom';
import { RadioDesk } from '../../services/playout/radioRoom';
import { watchOf } from '../../services/playout/watchClient';
const watch = watchOf('practice_radio', async () => ({ 'x-uid': new URLSearchParams(location.search).get('as') ?? 'practice' }), 'http://127.0.0.1:3304');
if (new URLSearchParams(location.search).has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }
const App: React.FC = () => { const [d, set] = useState<RadioDesk | null>(null); useEffect(() => { const go = () => fetch('/radio-link').then((r) => r.json()).then((l) => set(new RadioDesk(`http://127.0.0.1:${l.port}`, l.key)), () => setTimeout(go, 1500)); void go(); }, []); return d ? <RadioRoom desk={d} watch={watch} who="Practice" /> : <p style={{ padding: 32, color: '#999', fontFamily: 'sans-serif' }}>The practice station is not running.</p>; };
createRoot(document.getElementById('root')!).render(<App />);
