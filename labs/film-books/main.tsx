// Film Production Books lab (slice F1): the workspace on example data, desktop and phone side by side,
// sharing one state so a change in either updates both.
//   npx vite --config film-books-lab.vite.config.mjs -> http://127.0.0.1:3256/film-books-lab.html
// Example data only (a fictional feature). window.__film exposes { state, reset() } for checks.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/plajah-ds.css';
import FilmBooks, { type FilmBooksState } from '../../components/film/FilmBooks';
import { sampleProduction, sampleSpend } from '../../services/film';

const fresh = (): FilmBooksState => {
  const s = sampleSpend();
  return { production: sampleProduction(), spend: s.spend, transfers: s.transfers, etc: s.etc, period: { from: '2026-09-14', to: '2026-09-20' } };
};

function Lab() {
  const [state, setState] = useState<FilmBooksState>(fresh);
  const [phone, setPhone] = useState(true);
  useEffect(() => { (window as any).__film = { state, reset: () => setState(fresh()) }; }, [state]);
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#020202', color: '#fff', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: 12 }}>
        <b style={{ fontFamily: 'Outfit, sans-serif', fontSize: 13 }}>Film Production Books · lab</b>
        <span style={{ color: 'rgba(255,255,255,0.5)' }}>Example data — a fictional feature. Nothing is saved.</span>
        <span style={{ flex: 1 }} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'rgba(255,255,255,0.7)' }}><input type="checkbox" checked={phone} onChange={e => setPhone(e.target.checked)} /> Phone frame</label>
        <button onClick={() => setState(fresh())} style={{ background: 'rgba(255,255,255,0.06)', color: '#fff', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 999, padding: '4px 12px', cursor: 'pointer' }}>Reset</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: 18, padding: phone ? 14 : 0 }}>
        <div data-pane="desktop" style={{ flex: 1, minWidth: 0, borderRadius: phone ? 18 : 0, overflow: 'hidden', border: phone ? '1px solid rgba(255,255,255,0.08)' : 0 }}>
          <FilmBooks state={state} onChange={setState} initialTab="cost" />
        </div>
        {phone && (
          <div data-pane="phone" style={{ width: 390, height: 'min(844px, 100%)', flex: '0 0 390px', borderRadius: 44, border: '10px solid #17171a', boxShadow: '0 30px 60px -12px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.06)', overflow: 'hidden', alignSelf: 'center', display: 'flex', flexDirection: 'column', background: '#020202' }}>
            <div style={{ height: 30, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 22px', fontSize: 12, fontWeight: 600 }}><span>9:41</span><span style={{ width: 90, height: 22, borderRadius: 999, background: '#000' }} /><span>5G</span></div>
            <div style={{ flex: 1, minHeight: 0 }}><FilmBooks state={state} onChange={setState} initialTab="cost" /></div>
          </div>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
