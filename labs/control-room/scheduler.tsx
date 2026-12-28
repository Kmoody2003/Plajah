// The channel scheduler as it is in Plajah today, on a copy of a real channel's schedule. Changes stay on this page.
import '../../index.css';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import PlayoutScheduler from '../../components/PlayoutScheduler';
import type { FastChannelSchedule } from '../../types';
const Page: React.FC<{ first: FastChannelSchedule }> = ({ first }) => { const [s, set] = useState(first); return <div style={{ padding: 28, maxWidth: 1500, margin: '0 auto', color: '#fff' }}><PlayoutScheduler schedule={s} onChange={set} videos={[]} bumpers={[]} adDurationSeconds={60} onSave={() => {}} /></div>; };
fetch('/channel-schedule').then((r) => r.json()).then((s) => createRoot(document.getElementById('root')!).render(<Page first={s} />));
