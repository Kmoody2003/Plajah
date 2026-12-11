import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { Cast } from 'lucide-react';
import { CastingHubModal } from '../../components/casting/CastingHubModal';
import { useUnifiedCasting } from '../../hooks/useUnifiedCasting';

(window as any).__castLab = (window as any).__castLab || { sends: [] };

const Lab = () => {
  const [open, setOpen] = useState(false);
  const [clicks, setClicks] = useState(0);
  const { isCasting, activeDevice } = useUnifiedCasting();
  return (
    <div>
      <div className="p-8 space-y-4 max-w-3xl">
        <h1 className="text-2xl font-bold">Feed page (behind the cast sheet)</h1>
        <button id="page-btn" className="px-3 py-2 rounded bg-white/10" onClick={() => setClicks(c => c + 1)}>Page button clicked {clicks}×</button>
        {Array.from({ length: 30 }, (_, i) => <p key={i} className="text-white/60">Post {i + 1}: lorem ipsum, the page keeps scrolling while the cast sheet is open.</p>)}
      </div>
      <div className="fixed bottom-0 inset-x-0 h-20 bg-[#111] border-t border-white/10 flex items-center gap-4 px-6">
        <audio id="lab-audio" src="/audio/anthems/alg.mp3" controls loop />
        <span className="flex-1 text-sm">Anthem test track</span>
        <button data-cast-trigger aria-label="Cast" onClick={() => setOpen(true)} className={`p-2 rounded-xl ${isCasting ? 'bg-cyan-500/20 text-cyan-400' : 'bg-white/5'}`}><Cast size={18} /></button>
        <span id="sheet-state" className="hidden">{String(open)}</span>
        <span id="cast-status" className="text-xs text-white/50">{isCasting ? `Casting to ${activeDevice?.name}` : 'Not casting'}</span>
      </div>
      <CastingHubModal isOpen={open} onClose={() => setOpen(false)} media={{ title: 'Algeria Anthem', artist: 'Plajah Anthems', contentUrl: '/audio/anthems/alg.mp3', mediaType: 'audio' }} />
    </div>
  );
};
createRoot(document.getElementById('root')!).render(<Lab />);
