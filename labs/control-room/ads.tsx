// The ad desk on the practice channel, against labs/control-room/ads-server.ts. Nothing leaves this computer.  ?light
import '../../index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import AdDesk from '../../components/broadcast/AdDesk';
import { adDeskOf, type StationCrm } from '../../services/fast/adSalesClient';
if (new URLSearchParams(location.search).has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }
const notes: any[] = []; (window as any).notes = notes; const desk = adDeskOf('plajah_horror_classics', async () => ({ 'x-uid': 'practice' }));
const crm: StationCrm = { pages: async () => [{ id: 'biz1', name: 'Practice Media' }], contacts: async () => [{ id: 'c1', businessId: 'biz1', name: 'Dana Reed', company: 'Corktown Furniture', email: 'dana@example.com', tags: [], notes: '', rewardPoints: 0, totalSpend: 0, visitCount: 0, createdAt: 0 }], keep: async (_p, a) => { notes.push(['keep', a.name]); return a.crmId ?? 'c9'; }, note: async (_p, id, n) => { notes.push([id, n]); } };
Promise.all(['/channel-schedule', '/channel-media'].map((u) => fetch(u).then((r) => r.json()))).then(([s, m]) => createRoot(document.getElementById('root')!).render(<AdDesk desk={desk} schedule={s} name={s.channelName || 'Horror Classics'} crm={crm} films={Object.entries<any>(m).filter(([k, x]) => k !== 'filler' && x.seconds).map(([id, x]) => ({ id, title: x.title || id, sec: x.seconds, url: x.from || `https://example.com/${id}.mp4`, tags: [] }))} />));
