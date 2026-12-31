// Lorea's script shelf (inside Tela's Writing Studio): start a screenplay or pick one up. Every script opens in
// Tela's script mode — there is no second screenwriter. "Add to this canvas" drops a live script page into the
// document that is open (for pitch decks, lookbooks, mixed documents).
import React, { useEffect, useState } from 'react';
import { Film, LayoutTemplate, Plus, RefreshCw } from 'lucide-react';
import type { ScriptData, ScriptFormat } from '../../types';
import { FORMAT_LABELS, SCRIPT_FORMATS, estimatePages } from '../../services/script/loreaScript';
import { listMyScripts } from '../../services/script/scriptStore';
import { openScreenplay } from '../../services/script/openScript';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

export default function ScriptShelf({ onClose, onAddToCanvas }: { onClose: () => void; onAddToCanvas?: (script: ScriptData) => void }) {
  const [scripts, setScripts] = useState<ScriptData[] | null>(null);
  const [format, setFormat] = useState<ScriptFormat>('FEATURE_FILM');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { void listMyScripts().then(setScripts); }, []);
  const open = async (key: string, run: () => Promise<unknown>) => {
    setBusy(key); setMsg('');
    try { await run(); onClose(); } catch (e) { setMsg(e instanceof Error ? e.message : 'That did not work.'); } finally { setBusy(null); }
  };
  const card: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 16, background: 'rgba(255,255,255,.04)', border: '1px solid rgba(255,255,255,.08)', color: '#fff', textAlign: 'left', width: '100%', cursor: 'pointer', font: 'inherit' };
  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '28px clamp(16px,4vw,48px)', color: '#fff', font: '14px Inter, system-ui, sans-serif' }}>
      <div style={{ maxWidth: 760, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <p style={{ font: '800 10px Outfit, sans-serif', letterSpacing: '.28em', textTransform: 'uppercase', color: '#FF8C00', margin: 0 }}>Lorea · Screenplays</p>
          <h2 style={{ font: '700 26px Outfit, sans-serif', margin: '6px 0 4px' }}>Write in {CANVAS_BRAND}</h2>
          <p style={{ margin: 0, color: 'rgba(255,255,255,.6)' }}>Your scripts live in Lorea and are written on {CANVAS_BRAND}’s page — scenes, beats, cast, worlds and Aria beside it.</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={format} onChange={e => setFormat(e.target.value as ScriptFormat)} aria-label="Format"
            style={{ height: 40, borderRadius: 12, padding: '0 12px', background: 'rgba(255,255,255,.06)', color: '#fff', border: '1px solid rgba(255,255,255,.12)', font: '600 13px Outfit, sans-serif' }}>
            {SCRIPT_FORMATS.map(f => <option key={f} value={f} style={{ background: '#120f18' }}>{FORMAT_LABELS[f]}</option>)}
          </select>
          <button type="button" disabled={!!busy} onClick={() => void open('new', () => openScreenplay({ format }))}
            style={{ height: 40, padding: '0 18px', borderRadius: 999, border: 0, color: '#fff', cursor: 'pointer', background: 'linear-gradient(135deg,#6B0099,#D40055)', boxShadow: '0 6px 22px rgba(212,0,85,.34)', font: '700 14px Outfit, sans-serif', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {busy === 'new' ? <RefreshCw size={15} /> : <Plus size={15} />} New screenplay
          </button>
        </div>
        {msg && <p role="status" style={{ margin: 0, color: '#fda4af' }}>{msg}</p>}
        <p style={{ font: '800 10px Outfit, sans-serif', letterSpacing: '.28em', textTransform: 'uppercase', color: '#FF8C00', margin: '8px 0 0' }}>Your screenplays</p>
        {scripts === null ? <p style={{ color: 'rgba(255,255,255,.5)', margin: 0 }}>Loading…</p>
          : !scripts.length ? <p style={{ color: 'rgba(255,255,255,.5)', margin: 0 }}>None yet — start one above.</p>
          : scripts.map(s => (
            <div key={s.id} style={{ display: 'flex', gap: 8 }}>
              <button type="button" style={card} disabled={!!busy} onClick={() => void open(s.id, () => openScreenplay({ scriptId: s.id }))}>
                <span style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'rgba(208,188,255,.12)', flex: 'none' }}>{busy === s.id ? <RefreshCw size={15} /> : <Film size={15} />}</span>
                <span style={{ minWidth: 0 }}>
                  <b style={{ display: 'block', font: '700 15px Outfit, sans-serif' }}>{s.titlePage?.title || 'Untitled screenplay'}</b>
                  <small style={{ color: 'rgba(255,255,255,.55)' }}>{FORMAT_LABELS[s.format] ?? 'Screenplay'} · {estimatePages(s.elements ?? [])} pp{s.updatedAt ? ` · ${new Date(s.updatedAt).toLocaleDateString()}` : ''}</small>
                </span>
              </button>
              {onAddToCanvas && (
                <button type="button" title="Add a live page of this script to the open canvas" onClick={() => { onAddToCanvas(s); onClose(); }}
                  style={{ ...card, width: 'auto', flex: 'none', color: 'rgba(255,255,255,.7)', font: '600 12px Outfit, sans-serif' }}><LayoutTemplate size={14} /> Add to canvas</button>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
