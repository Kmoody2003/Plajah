// Museion lab: the real Peer Review and Integrity Desk screens. Example papers live in memory only.
//   npx vite --config museion-lab.vite.config.mjs -> http://127.0.0.1:3421
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PeerReview from '../../components/museion/research/PeerReview';
import IntegrityDesk from '../../components/museion/research/IntegrityDesk';
import { SIM_IDS } from '../../services/build/sims/catalog';
import { makeCompute } from '../../services/compute/block';
import { configureMuseionClient } from '../../services/museion/client';

configureMuseionClient({ token: async () => 'you' });
// #hub shows the whole Museion home page, to check how the two screens are reached.
const Hub = React.lazy(() => import('../../components/PlajahLabsView'));
// The book reader expects the app's player around it.
const Player = React.lazy(async () => ({ default: (await import('../../contexts/GlobalPlayerContext')).GlobalPlayerProvider as React.FC<{ children: React.ReactNode }> }));
// #sims and #compute show the live simulations and a Compute block on their own.
const Sims = React.lazy(() => import('../../components/build/sims/SimStage')), Compute = React.lazy(() => import('../../components/tela/compute/TelaCompute'));
const Block = () => { const [d, set] = useState(() => makeCompute('lab')); (window as any).__block = d; return <div style={{ maxWidth: 960, margin: '24px auto', background: '#fff' }}><Compute device={d} sheet={n => (n.toLowerCase() === 'sheet 1' ? { A1: '2', A2: '4', A3: '9' } : null)} onChange={p => set(x => ({ ...x, ...p }))} /></div>; };
const Stats = React.lazy(() => import('../../components/museion/stats/StatsDesk'));
// #landing and #social show the doors that lead here from the rest of Plajah.
const Landing = React.lazy(() => import('../../components/LandingPage')), Social = React.lazy(() => (import('../../styles/plajah-social-signal.css'), import('../../components/feed/SocialHeader')));
const LINKED = location.search.includes('view=museion');
const Lab = () => {
  if (location.hash === '#landing') return <React.Suspense fallback={null}><Landing onEnter={() => console.info('[lab] entered')} /></React.Suspense>;
  if (location.hash === '#social') return <React.Suspense fallback={null}><Social lens="ALL" scopeLabel={null} onClearScope={() => {}} onLens={l => console.info('[lab] lens', l)} onBack={() => {}} signedIn sources={[]} onToggleSource={() => {}} onConnect={() => {}} blueskyConnected={false} onSearchBluesky={() => {}} liked={false} dual={false} syncScroll={false} on={{} as any} /></React.Suspense>;
  if (location.hash === '#stats') return <React.Suspense fallback={null}><div className="mu" style={{ padding: 16 }}><Stats uid="you" /></div></React.Suspense>;
  if (location.hash.startsWith('#sims')) return <React.Suspense fallback={null}><div style={{ maxWidth: 1180, margin: '0 auto', padding: 16 }}><Sims start={(location.hash.split('=')[1] || 'bridge') as any} picks={SIM_IDS} /></div></React.Suspense>;
  if (location.hash === '#compute') return <React.Suspense fallback={null}><Block /></React.Suspense>;
  if (LINKED || location.hash === '#hub') return <React.Suspense fallback={null}><Player><Hub currentUser={{ uid: 'you', displayName: 'Lab Visitor' } as any} onNavigate={() => {}} /></Player></React.Suspense>;
  return <Tools />;
};
// The real Tutto screen, opened the way the app opens it.
const Tutto = React.lazy(() => import('../../components/tela/TelaView'));
const Shell = () => {
  const [doc, setDoc] = useState('');
  React.useEffect(() => { const h = (e: Event) => setDoc((e as CustomEvent).detail.docId), q = (e: Event) => console.info('[lab] would open Plan at', JSON.stringify((e as CustomEvent).detail)); addEventListener('plajah:openTela', h); addEventListener('plajah:openPlan', q); return () => { removeEventListener('plajah:openTela', h); removeEventListener('plajah:openPlan', q); }; }, []);
  return <><div hidden={!!doc}><Lab /></div>{doc && <div style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'var(--pj-bg, #000)' }}><React.Suspense fallback={null}><TuttoIn doc={doc} back={() => setDoc('')} /></React.Suspense></div>}</>;
};
const TuttoIn: React.FC<{ doc: string; back: () => void }> = ({ doc, back }) => <Player><Tutto initialDocId={doc} onBack={back} returnTo={{ label: 'Museion', onReturn: back } as any} onDocumentChange={d => { (window as any).__doc = d; }} /></Player>;
const Tools = () => {
  const [desk, setDesk] = useState(location.hash === '#desk');
  return <><div hidden={desk}><PeerReview uid="you" onBack={() => {}} onCheck={() => setDesk(true)} /></div>{desk && <IntegrityDesk signedIn onBack={() => setDesk(false)} />}</>;
};
createRoot(document.getElementById('root')!).render(<Shell />);
