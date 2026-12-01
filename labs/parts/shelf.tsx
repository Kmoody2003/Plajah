// Parts shelf lab: the same PartsShelf the app shows in Photos › Made › 3D parts, over a browser-local shelf
// (the app's is the user's cloud). "Add samples" fills it with a spread of recipes so grouping and search show.
import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PartsShelf from '../../components/parts/PartsShelf';
import { localShelf } from '../../services/make/partShelf';
import { buildPart } from '../../playkit/parts/build';
import { partId } from '../../playkit/parts/export';
import { parsePartRequest } from '../../services/make/parts';

const SAMPLES = [
  'rune-etched bone dagger, 40 cm, Void Stalker tier', 'greatsword 150 cm, aegis', 'curved sabre 90 cm, pyre', 'bearded axe 70 cm, sylva',
  'war hammer 1 m', 'flanged mace for the game, seraph', 'oak longbow 175 cm', 'recurve bow, stalker', 'crystal staff 160 cm, seraph',
  'crescent staff, pyre 3d', 'wand 35 cm, stalker', 'spiked pauldron 3d, aegis', 'light pauldron, pyre 3d', 'star amulet for the game, stalker',
  'round clasp 4 cm, seraph', 'treasure chest 80 cm, aegis', 'crate 60 cm', 'strongbox 3d, pyre', 'hexagonal lantern, 30 cm', 'cage lantern with a hook 3d',
];

function Lab() {
  const shelf = useMemo(() => localShelf(), []);
  const [key, setKey] = useState(0);
  const addSamples = () => {
    SAMPLES.forEach((t, i) => {
      const req = parsePartRequest(t);
      if (!req) return;
      const part = buildPart(req.recipe);
      shelf.put({ id: partId(part), name: part.name, family: part.family.id, category: part.family.category, updatedAt: Date.now() - i * 3.6e6, recipe: part.recipe });
    });
    setKey(k => k + 1);
  };
  const clear = () => { localStorage.removeItem('plajah.parts.shelf'); setKey(k => k + 1); };
  return (
    <div className="h-full flex flex-col bg-[#020202]">
      <header className="h-14 flex items-center gap-3 px-5 border-b border-white/[0.08] text-[#F5F3F7]">
        <div className="w-6 h-6 rounded-lg" style={{ background: 'linear-gradient(135deg,#6B0099,#D40055)' }} aria-hidden="true" />
        <h1 className="m-0 text-base font-semibold">Parts shelf</h1><span className="text-[13px] text-[#A9A3B3]">lab · same component as Photos › Made › 3D parts</span>
        <span className="flex-1" />
        <a href="/parts-lab.html" className="h-10 px-4 inline-flex items-center rounded-full border border-white/[0.16] text-sm no-underline text-inherit">Parts lab</a>
        <button type="button" onClick={addSamples} className="h-10 px-4 rounded-full border border-white/[0.16] text-sm">Add samples</button>
        <button type="button" onClick={clear} className="h-10 px-4 rounded-full border border-white/[0.16] text-sm">Empty shelf</button>
      </header>
      <div className="flex-1 min-h-0"><PartsShelf source={shelf} reloadKey={key} /></div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
