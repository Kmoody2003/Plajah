// The asset library: every character, prop, motion and material the Studio's rooms make, with where it came
// from, its score against the art and its versions. Finished jobs land here on their own.

import React, { useEffect, useState } from 'react';
import { Library, Loader2, Trash2, X, Lock } from 'lucide-react';
import { assetFileUrl, listAssets, removeAsset } from '../../services/gamestudio/library/client';
import { ASSET_KINDS, latest, type Asset, type AssetKind } from '../../services/gamestudio/library/schema';
import type { GetToken } from '../../services/gamestudio/jobs/client';
import { ModelPreview } from './ModelPreview';

const C = { bg: '#100e16', panel: '#15131d', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8' };
const KIND_LABEL: Record<AssetKind, string> = { character: 'Characters', prop: 'Props', motion: 'Motions', material: 'Materials' };
const PIPE_LABEL: Record<string, string> = { 'character-forge': 'Character Forge', 'forge-rig-mesh': 'Rigged model', 'auto-rig': 'Auto-rig', 'cut-pale': 'Cut from a sheet', 'added-by-hand': 'Added by hand' };

export function LibraryDrawer({ getToken, onClose }: { getToken: GetToken; onClose: () => void }) {
  const [kind, setKind] = useState<AssetKind | undefined>();
  const [text, setText] = useState('');
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [root, setRoot] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<Asset | null>(null);
  const load = () => listAssets(getToken, { kind, text }).then(r => { setAssets(r.assets); setRoot(r.root); setError(null); }).catch(e => setError(e.message));
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [kind, text]);

  return <aside className="absolute right-0 top-0 bottom-0 w-[460px] max-w-full flex flex-col z-20" style={{ background: C.bg, borderLeft: `1px solid ${C.line}`, boxShadow: '-20px 0 40px rgba(0,0,0,.4)' }} data-testid="gs-library">
    <header className="h-12 shrink-0 flex items-center gap-2 px-3" style={{ borderBottom: `1px solid ${C.line}` }}>
      <Library size={16} style={{ color: C.accent }}/><h2 className="text-[14px] font-bold flex-1">Library</h2>
      <button onClick={onClose} aria-label="Close library" className="h-8 w-8 grid place-items-center rounded-lg" style={{ border: `1px solid ${C.line}` }}><X size={15}/></button>
    </header>
    <div className="p-3 space-y-2 shrink-0" style={{ borderBottom: `1px solid ${C.line}` }}>
      <input id="gs-library-search" value={text} onChange={e => setText(e.target.value)} placeholder="Search by name or tag" aria-label="Search the library" className="w-full h-9 px-3 rounded-lg text-[13px] outline-none" style={{ background: C.panel, border: `1px solid ${C.line}`, color: C.text }}/>
      <div className="flex gap-1 flex-wrap" role="group" aria-label="What kind">
        {[undefined, ...ASSET_KINDS].map(k => <button key={k ?? 'all'} onClick={() => setKind(k)} aria-pressed={kind === k} className="h-7 px-3 rounded-full text-[12px] font-semibold" style={{ background: kind === k ? 'rgba(56,189,248,.16)' : 'transparent', border: `1px solid ${kind === k ? C.accent : C.line}` }}>{k ? KIND_LABEL[k] : 'All'}</button>)}
      </div>
    </div>
    <div className="flex-1 overflow-auto p-3 space-y-3">
      {error && <p className="text-[12.5px] p-3 rounded-lg" style={{ background: 'rgba(248,113,113,.08)', border: '1px solid #f87171', color: '#fecaca' }} role="alert">{error}</p>}
      {!assets && !error && <p className="text-[12.5px] flex items-center gap-2" style={{ color: C.dim }}><Loader2 size={14} className="animate-spin"/>Opening the library…</p>}
      {assets && assets.length === 0 && <div className="p-4 rounded-xl text-[13px] leading-relaxed" style={{ background: C.panel, border: `1px dashed ${C.line}`, color: C.dim }} data-testid="gs-library-empty">
        Nothing here yet. Characters from Character Forge, rigged models and cut-outs land here on their own when their job finishes.
      </div>}
      {sel && <section className="p-3 rounded-xl space-y-2" style={{ background: C.panel, border: `1px solid ${C.accent}` }} data-testid="gs-library-detail">
        <div className="flex items-center gap-2"><h3 className="text-[15px] font-bold flex-1">{sel.name}</h3><button onClick={() => setSel(null)} aria-label="Close details" style={{ color: C.dim }}><X size={14}/></button></div>
        {(sel.kind === 'character' || sel.kind === 'prop') && <ModelPreview url={assetFileUrl(sel.id)} getToken={getToken} height={240} testid="gs-library-preview"/>}
        <dl className="text-[12px] grid grid-cols-[90px_1fr] gap-y-1">
          <dt style={{ color: C.dim }}>Made by</dt><dd>{PIPE_LABEL[sel.source.pipeline] ?? sel.source.pipeline}</dd>
          {sel.source.art?.length ? <><dt style={{ color: C.dim }}>From art</dt><dd className="break-all">{sel.source.art.map(a => a.split(/[\\/]/).pop()).join(', ')}</dd></> : null}
          <dt style={{ color: C.dim }}>Versions</dt><dd>{sel.versions.map(v => `v${v.n}${v.score !== undefined ? ` (${v.score}%)` : ''}`).join(' · ')}</dd>
          <dt style={{ color: C.dim }}>Use</dt><dd>{sel.firstParty ? 'First-party only (our games)' : 'Open to creators'}</dd>
        </dl>
        <p className="text-[11.5px]" style={{ color: C.dim }}>Placing it in a level arrives with the level editor.</p>
        <button onClick={async () => { await removeAsset(getToken, sel.id).catch(e => setError(e.message)); setSel(null); load(); }} className="h-8 px-3 rounded-lg text-[12px] flex items-center gap-1.5" style={{ border: `1px solid ${C.line}`, color: C.dim }}><Trash2 size={13}/>Move to the library trash</button>
      </section>}
      {assets && assets.map(a => { const v = latest(a); return <button key={a.id} onClick={() => setSel(a)} className="w-full text-left p-2.5 rounded-lg flex items-center gap-3" style={{ background: C.panel, border: `1px solid ${sel?.id === a.id ? C.accent : C.line}` }} data-testid={`gs-asset-${a.id}`}>
        <div className="w-10 h-10 shrink-0 rounded-lg grid place-items-center text-[10px] font-black uppercase" style={{ background: 'rgba(56,189,248,.1)', color: C.accent }}>{a.kind.slice(0, 4)}</div>
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-semibold truncate flex items-center gap-1.5">{a.name}{a.firstParty && <Lock size={11} style={{ color: C.dim }} aria-label="First-party only"/>}</div>
          <div className="text-[11.5px] truncate" style={{ color: C.dim }}>{PIPE_LABEL[a.source.pipeline] ?? a.source.pipeline} · v{v?.n}{v?.score !== undefined ? ` · ${v.score}%` : ''}</div>
        </div>
      </button>; })}
      {root && <p className="text-[11px] pt-2" style={{ color: C.dim }}>Saved in <span className="font-mono">{root}</span></p>}
    </div>
  </aside>;
}
