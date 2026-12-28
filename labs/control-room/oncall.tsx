// The page an alert opens, for the practice radio station. ?as=sam looks as somebody else, ?join=code, ?light
import '../../index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import OnCall from '../../components/broadcast/OnCall';
import { watchOf } from '../../services/playout/watchClient';
const q = new URLSearchParams(location.search); if (q.has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }
const watch = watchOf('practice_radio', async () => ({ 'x-uid': q.get('as') ?? 'practice' }), 'http://127.0.0.1:3304');
createRoot(document.getElementById('root')!).render(<main className="cr oc-page"><div className="cr-in"><header><span className="cr-eyebrow">Alerts</span><h1>Evening Drive</h1></header><OnCall api={watch} code={q.get('join') ?? undefined} /></div></main>);
