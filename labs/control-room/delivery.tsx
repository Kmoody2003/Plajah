// The delivery panels with made-up answers, one state after another. ?light
import '../../index.css';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../components/broadcast/controlRoom.css';
import Delivery from '../../components/broadcast/Delivery';
import type { Feed } from '../../services/playout/controlRoom';
if (new URLSearchParams(location.search).has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }
const now = Date.now(); const base: Feed = { on: true, height: 1080, fps: 30, kbps: 5000, spare: true, encoders: [true, true], blank: false, behind_ms: 3000, to: [], captions: true, loud: null, computer: 'STUDIO-1' };
const good: Feed = { ...base, loud: -24, level: -24.3, sizes: [[720, 2800], [480, 1200], [360, 700]], pack: { on: true, to: 'https://live.example.com/horror', public: 'https://live.example.com/horror/channel.m3u8', key: true, now: { at: now, ok: true, pieces: 10, away: true, guide: true, sizes: [1080, 720, 480, 360].map((height) => ({ height, kbps: 1, peak: 1, gaps: 0 })) } }, pair: { on: true, spare: false, with: '', key: true, now: { at: now, on: true, other: true } } };
const bad: Feed = { ...good, level: -19.1, pack: { ...good.pack!, public: '', now: { ...good.pack!.now!, ok: false, why: 'the address does not let us in: the key is wrong', guide: false } }, pair: { on: true, spare: true, with: 'STUDIO-1', key: true, now: { at: now, on: true, other: true } } };
const App = () => { const [, r] = useState(0); return <div className="cr" style={{ padding: 16 }}><div style={{ display: 'grid', gap: 24, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', alignItems: 'start' }}>{[base, good, bad].map((f, i) => <div key={i} className="cr-stack">{<Delivery desk={{ feed: async () => { r((n) => n + 1); } } as any} feed={f} onDone={() => {}} />}</div>)}</div></div>; };
createRoot(document.getElementById('root')!).render(<App />);
