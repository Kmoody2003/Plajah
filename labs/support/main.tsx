// Support lab: the Aria Support chat, Settings → Help & support, and Admin → Support, wired to the REAL
// support router running in the Vite server (labs/support/fixtures.ts). Sign-in is faked (token = uid).
//   npx vite --config support-lab.vite.config.mjs -> http://127.0.0.1:3263/support-lab.html
// ?view=chat|settings|admin|guest · ?theme=light|dark · ?uid=other
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { configureSupportClient } from '../../services/support/supportClient';
import AriaSupportChat from '../../components/support/AriaSupportChat';
import MyTicketsPanel from '../../components/support/MyTicketsPanel';
import SupportQueue from '../../components/admin/SupportQueue';

const params = new URLSearchParams(location.search);
const initialView = params.get('view') || 'chat';
const theme = params.get('theme') || 'dark';
document.body.classList.add(theme === 'light' ? 'theme-light' : 'theme-dark');

function Lab() {
  const [view, setView] = useState(initialView);
  const uid = view === 'admin' ? 'kenne' : view === 'guest' ? '' : params.get('uid') || 'lab_user';
  configureSupportClient({ token: async () => uid || null });
  const [chat, setChat] = useState<{ ticketId?: string } | null>(view === 'chat' || view === 'guest' ? {} : null);
  useEffect(() => {
    const h = (e: Event) => setChat({ ticketId: (e as CustomEvent).detail?.ticketId });
    window.addEventListener('OPEN_BUG_REPORT', h);
    return () => window.removeEventListener('OPEN_BUG_REPORT', h);
  }, []);
  return (
    <div className="min-h-screen p-6" style={{ background: 'var(--bg-color, #020202)', color: 'var(--pj-text)' }}>
      <div className="flex gap-2 mb-6 flex-wrap">
        {['chat', 'settings', 'admin', 'guest'].map(v => (
          <button key={v} type="button" onClick={() => { setView(v); setChat(v === 'chat' || v === 'guest' ? {} : null); }}
            className={`h-8 px-3 rounded-full text-xs font-bold ${view === v ? 'bg-white text-black' : 'bg-white/10'}`}>{v}</button>
        ))}
      </div>
      {view === 'settings' && <div className="max-w-2xl"><MyTicketsPanel key={String(!!chat)} /></div>}
      {view === 'admin' && <div className="max-w-6xl rounded-3xl p-6 bg-[#0a0a0a]"><SupportQueue /></div>}
      {chat && <AriaSupportChat key={`${view}-${chat.ticketId || 'new'}`} signedIn={view !== 'guest'} currentView={view.toUpperCase()} ticketId={chat.ticketId} onClose={() => setChat(null)} />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
