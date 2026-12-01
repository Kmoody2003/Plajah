// components/parts/PartsShelf.tsx — the organised view of code-built parts: Weapons → Cosmetics → Props, each
// split by family, newest first, with search and filter chips. Pick one to turn it in 3D, see its checks, and
// download the GLB, the manifest or the recipe. Used in Photos › Made ("3D parts") and the parts lab.
import React, { useEffect, useMemo, useState } from 'react';
import { buildPart, type BuiltPart } from '../../playkit/parts/build';
import { validatePart, type Report } from '../../playkit/parts/validate';
import { exportGlb, makeManifest } from '../../playkit/parts/export';
import { getFamily, FAMILIES } from '../../playkit/parts/registry';
import { CATEGORY_LABEL, groupShelf, shelfCounts, type ShelfEntry, type ShelfItem, type ShelfSource } from '../../services/make/partShelf';
import type { PartCategory } from '../../playkit/parts/types';
import PartViewer from './PartViewer';

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

// thumbnails rendered in the page for parts saved without a cover (cached for the session)
const thumbs = new Map<string, Promise<string>>();
function useThumb(item: ShelfItem, source: ShelfSource): string | undefined {
  const [url, setUrl] = useState(item.thumbUrl);
  useEffect(() => {
    if (item.thumbUrl) { setUrl(item.thumbUrl); return; }
    let alive = true;
    let p = thumbs.get(item.id);
    if (!p) {
      p = (async () => {
        const recipe = item.recipe ?? (await source.load(item.id))?.recipe;
        if (!recipe) throw new Error('missing');
        const { renderThumb } = await import('../../playkit/parts/thumb');
        return URL.createObjectURL(await renderThumb(buildPart(recipe), 256));
      })();
      thumbs.set(item.id, p);
      p.catch(() => thumbs.delete(item.id));
    }
    p.then(u => { if (alive) setUrl(u); }).catch(() => {});
    return () => { alive = false; };
  }, [item, source]);
  return url;
}

function Card({ item, source, selected, onSelect }: { item: ShelfItem; source: ShelfSource; selected: boolean; onSelect: () => void }) {
  const thumb = useThumb(item, source);
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected}
      className={`text-left rounded-xl bg-white/[0.04] border p-2 flex flex-col gap-1.5 ${selected ? 'border-[#C4B5FD] outline outline-2 outline-offset-1 outline-[#C4B5FD]/40' : 'border-white/[0.08] hover:border-white/25'}`}>
      <div className="aspect-square rounded-lg bg-[radial-gradient(circle_at_50%_40%,rgba(196,181,253,0.10),transparent_70%)] flex items-center justify-center overflow-hidden">
        {thumb ? <img src={thumb} alt="" className="w-full h-full object-contain" /> : <span className="text-[11px] text-white/40">Rendering…</span>}
      </div>
      <div className="text-[13px] leading-tight text-[#F5F3F7] line-clamp-2">{item.name}</div>
      <div className="text-[11px] text-[#A9A3B3]">{ago(item.updatedAt)}</div>
    </button>
  );
}

const download = (name: string, data: BlobPart, type: string) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

function Inspector({ item, source }: { item: ShelfItem; source: ShelfSource }) {
  const [state, setState] = useState<{ entry: ShelfEntry; part: BuiltPart; report: Report } | { error: string } | null>(null);
  const [overlay, setOverlay] = useState<'none' | 'sockets' | 'collision'>('none');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    setState(null);
    (async () => {
      const entry = item.recipe ? { recipe: item.recipe, name: item.name } : await source.load(item.id);
      if (!entry) throw new Error('This part could not be opened.');
      const part = buildPart(entry.recipe);
      return { entry, part, report: validatePart(part, { determinism: false }) };
    })().then(s => alive && setState(s), e => alive && setState({ error: e instanceof Error ? e.message : 'Could not open it.' }));
    return () => { alive = false; };
  }, [item, source]);
  if (!state) return <div className="m-auto text-sm text-[#A9A3B3]">Building…</div>;
  if ('error' in state) return <div className="m-auto text-sm text-orange-300">{state.error}</div>;
  const { part, report, entry } = state;
  const passed = report.checks.filter(c => c.ok).length;
  const fam = getFamily(part.family.id)!;
  const dlGlb = () => { const m = makeManifest(part, report); download(`${m.id}.glb`, exportGlb(part, m) as BlobPart, 'model/gltf-binary'); };
  const dlJson = () => { const m = makeManifest(part, report); download(`${m.id}.json`, JSON.stringify(m, null, 1), 'application/json'); };
  const copy = async () => { try { await navigator.clipboard.writeText(JSON.stringify(part.recipe)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } };
  return (
    <div className="flex flex-col gap-3">
      <PartViewer part={part} sockets={overlay === 'sockets'} collision={overlay === 'collision'} className="aspect-square rounded-xl bg-white/[0.03] border border-white/[0.08]" />
      <div role="group" aria-label="Show" className="flex gap-1.5">
        {(['none', 'sockets', 'collision'] as const).map(o => (
          <button key={o} type="button" aria-pressed={overlay === o} onClick={() => setOverlay(o)}
            className={`h-8 px-3 rounded-2xl text-xs ${overlay === o ? 'bg-[#F5F3F7] text-black' : 'border border-white/[0.14] text-[#D6D1DD] hover:bg-white/5'}`}>{o === 'none' ? 'Part' : o === 'sockets' ? 'Sockets' : 'Collision'}</button>
        ))}
      </div>
      <div>
        <div className="text-[15px] font-medium">{entry.name}</div>
        <div className="text-[13px] text-[#A9A3B3]">{fam.label} · {CATEGORY_LABEL[fam.category]} · {ago(item.updatedAt)}</div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] m-0">
        <dt className="text-[#A9A3B3]">Checks</dt><dd className={`m-0 ${report.ok ? 'text-emerald-300' : 'text-orange-300'}`}>{passed} of {report.checks.length} pass</dd>
        <dt className="text-[#A9A3B3]">Triangles</dt><dd className="m-0">{part.lods.map(l => l.triangles).join(' / ')} (LOD 0/1/2)</dd>
        <dt className="text-[#A9A3B3]">Draws</dt><dd className="m-0">{part.lods[0].draws} · {part.materials.map(m => m.label).join(', ')}</dd>
        <dt className="text-[#A9A3B3]">Sockets</dt><dd className="m-0">{part.sockets.map(s => s.name).join(', ')}</dd>
        <dt className="text-[#A9A3B3]">Size</dt><dd className="m-0">{[0, 1, 2].map(k => Math.round((part.bounds.max[k] - part.bounds.min[k]) * 100)).join(' × ')} cm</dd>
      </dl>
      {!report.ok && <ul className="text-xs text-orange-300 m-0 pl-4">{report.checks.filter(c => !c.ok).map(c => <li key={c.id}>{c.label}: {c.detail}</li>)}</ul>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={dlGlb} className="h-11 rounded-xl bg-[#8B5CF6] text-white text-sm font-semibold">Download GLB</button>
        <button type="button" onClick={dlJson} className="h-11 rounded-xl border border-white/[0.12] bg-white/[0.04] text-sm hover:bg-white/[0.08]">Manifest</button>
        <button type="button" onClick={copy} className="col-span-2 h-11 rounded-xl border border-white/[0.12] bg-white/[0.04] text-sm hover:bg-white/[0.08]">{copied ? 'Recipe copied' : 'Copy recipe (for a game)'}</button>
      </div>
      <p className="text-xs text-[#A9A3B3] leading-relaxed m-0">Built from its recipe on this device. The same recipe gives the same part everywhere (hash {part.hash}).</p>
    </div>
  );
}

export default function PartsShelf({ source, reloadKey = 0 }: { source: ShelfSource; reloadKey?: number }) {
  const [items, setItems] = useState<ShelfItem[] | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [category, setCategory] = useState<PartCategory | 'all'>('all');
  const [family, setFamily] = useState<string>('');
  const [sel, setSel] = useState<string>('');
  useEffect(() => {
    let alive = true;
    source.list().then(x => { if (alive) { setItems(x); setError(''); } }, () => alive && setError('Could not load your parts. Check the connection and try again.'));
    return () => { alive = false; };
  }, [source, reloadKey]);
  const all = items ?? [];
  const counts = useMemo(() => shelfCounts(all), [all]);
  const groups = useMemo(() => groupShelf(all, { text, category, family: family || undefined }), [all, text, category, family]);
  const selected = all.find(i => i.id === sel);
  const famChips = FAMILIES.filter(f => (category === 'all' || f.category === category) && counts.byFamily[f.id]);

  return (
    <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] text-[#F5F3F7]" style={{ fontFamily: 'Outfit, system-ui, sans-serif' }}>
      <section className="flex flex-col min-w-0 min-h-0" aria-label="Your parts">
        <div className="px-5 lg:px-7 pt-5 pb-4 flex flex-col gap-3 border-b border-white/[0.08]">
          <div className="flex items-center gap-3 flex-wrap">
            <label htmlFor="parts-search" className="sr-only">Search parts</label>
            <input id="parts-search" value={text} onChange={e => setText(e.target.value)} placeholder="Search: dagger, lantern, stalker…" autoComplete="off"
              className="flex-1 min-w-[200px] h-11 rounded-2xl bg-white/[0.05] border border-white/[0.12] px-4 text-[15px] outline-none placeholder:text-[#8E879A]" />
            <span className="text-xs text-[#A9A3B3]">{source.where}</span>
          </div>
          <div role="group" aria-label="Kind" className="flex gap-2 flex-wrap">
            {(['all', 'weapon', 'cosmetic', 'prop'] as const).map(c => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => { setCategory(c); setFamily(''); }}
                className={`h-8 px-3.5 rounded-2xl text-[13px] ${category === c ? 'bg-[#F5F3F7] text-black' : 'border border-white/[0.14] text-[#D6D1DD] hover:bg-white/5'}`}>
                {c === 'all' ? 'All parts' : CATEGORY_LABEL[c]} <span className="opacity-60">{counts.byCat[c] ?? 0}</span>
              </button>
            ))}
          </div>
          {famChips.length > 1 && (
            <div role="group" aria-label="Family" className="flex gap-1.5 flex-wrap">
              {famChips.map(f => (
                <button key={f.id} type="button" aria-pressed={family === f.id} onClick={() => setFamily(family === f.id ? '' : f.id)}
                  className={`h-7 px-3 rounded-2xl text-xs ${family === f.id ? 'bg-[#C4B5FD]/20 border border-[#C4B5FD] text-[#EDE9FE]' : 'border border-white/[0.12] text-[#A9A3B3] hover:bg-white/5'}`}>
                  {f.label} {counts.byFamily[f.id]}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex-1 overflow-auto px-5 lg:px-7 py-5 flex flex-col gap-8">
          {selected && (
            <div className="lg:hidden flex flex-col gap-2 rounded-2xl border border-white/[0.1] p-4">
              <button type="button" onClick={() => setSel('')} className="self-end h-9 px-3 rounded-xl border border-white/[0.14] text-xs">Close</button>
              <Inspector item={selected} source={source} />
            </div>
          )}
          {error && <div className="text-sm text-orange-300">{error}</div>}
          {!items && !error && <div className="text-sm text-[#A9A3B3]">Loading your parts…</div>}
          {items && all.length === 0 && (
            <div className="m-auto text-center text-[#A9A3B3] max-w-sm text-sm leading-relaxed">
              Game parts you make land here, sorted into weapons, cosmetics and props. Ask Make for one, like “rune-etched bone dagger, 40 cm”.
            </div>
          )}
          {items && all.length > 0 && groups.length === 0 && <div className="text-sm text-[#A9A3B3]">Nothing matches “{text}”.</div>}
          {groups.map(g => (
            <section key={g.category} aria-label={g.label} className="flex flex-col gap-4">
              <h2 className="m-0 text-lg font-semibold">{g.label} <span className="text-sm font-normal text-[#A9A3B3]">{g.count}</span></h2>
              {g.families.map(f => (
                <div key={f.family} className="flex flex-col gap-2.5">
                  <h3 className="m-0 text-[13px] font-medium text-[#D6D1DD] uppercase tracking-[0.06em]">{f.label} <span className="text-[#A9A3B3] normal-case tracking-normal">· {f.items.length}</span></h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2.5">
                    {f.items.map(i => <Card key={i.id} item={i} source={source} selected={sel === i.id} onSelect={() => setSel(i.id)} />)}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </section>
      <aside aria-label="Selected part" className="hidden lg:flex flex-col border-l border-white/[0.08] px-5 py-5 overflow-auto">
        {selected ? <Inspector item={selected} source={source} /> : <div className="m-auto text-center text-sm text-[#A9A3B3] max-w-[240px]">Pick a part to turn it in 3D, check it and download it.</div>}
      </aside>
    </div>
  );
}
