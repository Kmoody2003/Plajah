// The week planner on a copy of a real channel's schedule and film list. Nothing leaves this page.  ?light
import '../../index.css';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import WeekPlanner, { type PlannerStore } from '../../components/broadcast/WeekPlanner';
import type { FastChannelSchedule } from '../../types';
import type { Film } from '../../services/fast/weekPlan';
if (new URLSearchParams(location.search).has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }
const store: PlannerStore = { load: async () => JSON.parse(sessionStorage.getItem('wk') || 'null'), save: async (m) => sessionStorage.setItem('wk', JSON.stringify(m)) };
const Page: React.FC<{ first: FastChannelSchedule; films: Film[] }> = ({ first, films }) => { const [s, set] = useState(first); (window as any).schedule = s; return <WeekPlanner schedule={s} films={films} name={(s as any).channelName} store={store} onPublish={async (f) => set((l) => f(l))} />; };
const kind = (id: string) => { const l = id.toLowerCase(); const k = (l.match(/^(anim|noir|western|lang|corman|murnau|keaton|chaplin)/) || [])[0]; return k ? [k === 'anim' ? 'animation' : k] : ['horror']; };
Promise.all(['/channel-schedule', '/channel-media'].map((u) => fetch(u).then((r) => r.json()))).then(([s, m]) => createRoot(document.getElementById('root')!).render(<Page first={s} films={Object.entries<any>(m).filter(([k, x]) => k !== 'filler' && x.seconds).map(([id, x]) => ({ id, title: x.title || id, sec: x.seconds, url: `https://films.example/${id}.mp4`, tags: kind(id) }))} />));
