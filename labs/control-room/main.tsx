// The control room on a channel running on this computer. ?light shows the light theme.
//   CHANNEL=D:/plajah-tmp/control npx vite --config labs/control-room/vite.config.mjs
import '../../index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import ControlRoom from '../../components/broadcast/ControlRoom';
import { watchOf } from '../../services/playout/watchClient';
const watch = watchOf('practice_tv', async () => ({ 'x-uid': new URLSearchParams(location.search).get('as') ?? 'practice' }), 'http://127.0.0.1:3304');
if (new URLSearchParams(location.search).has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }
const root = createRoot(document.getElementById('root')!);
const go = async () => { const l = await fetch('/channel-link').then((r) => (r.ok ? r.json() : null)).catch(() => null); if (l) root.render(<ControlRoom url={`http://127.0.0.1:${l.port}`} pairing={l.key} watch={watch} />); else { root.render(<ControlRoom url="http://127.0.0.1:1" pairing="" />); setTimeout(go, 2000); } };
go();
