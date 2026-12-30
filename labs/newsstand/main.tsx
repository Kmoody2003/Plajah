// Newsstand lab: the real screens over made-up outlets. Pick one with the address: #front #front-empty #front-guest #site=ledger #design=ledger #studio #studio=ledger #sheet=article #tutto
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import '../../styles/plajah-ds.css';
import { NewsstandBar } from '../../components/newstand/NewsstandBar';
import FrontPage, { type FrontPageData } from '../../components/newstand/FrontPage';
import PublicationPage from '../../components/journalist/PublicationPage';
import PublicationStudio from '../../components/publication/PublicationStudio';
import StartWriting, { type WriteKind } from '../../components/writing/StartWriting';
import { TemplateShelf } from '../../components/writing/TemplateShelf';
import { progressOf } from '../../components/publication/issuePlanClient';
import * as store from './store';
import { FRONT, PAPERS, PUBS } from './example';

const you = { uid: 'you', displayName: 'Sam Okafor' } as any, [first, arg] = location.hash.slice(1).split('=');
if (new URLSearchParams(location.search).get('theme') === 'light') document.body.classList.add('theme-light');
document.body.style.background = 'var(--bg-color)';
const none = first === 'front-empty', guest = first === 'front-guest';
const Lab = () => {
  const [at, setAt] = useState<{ view: string; arg?: any }>({ view: first.startsWith('front') || !first ? 'front' : first, arg }), [write, setWrite] = useState<WriteKind | null>(null), [find, setFind] = useState('');
  const [data, setData] = useState<FrontPageData>({ articles: null, issues: null, papers: null, followed: [], outlets: null, mine: null });
  useEffect(() => { void (async () => {
    const issues = await store.listPublishedIssues(), mine = guest || none ? [] : await store.listMyPeriodicals(), staff = await store.listIssuesForStaff(), next = (id: string) => staff.find(i => i.publicationId === id && i.status !== 'published'), plans = await progressOf(staff.map(i => i.id));
    setData({ articles: none ? [] : FRONT, issues, papers: none ? [] : PAPERS, followed: await store.followedPublicationIds(), outlets: none ? [] : PUBS, mine: mine.map(pub => ({ pub, next: next(pub.id), plan: next(pub.id) && plans[next(pub.id)!.id] })) });
  })(); }, [at]);
  useEffect(() => {
    const on: Record<string, (d: any) => void> = { 'plajah:openOutlet': d => setAt({ view: d.design ? 'design' : 'site', arg: d.publicationId }), 'plajah:openPublicationStudio': d => setAt({ view: 'studio', arg: d.start }) };
    const hs = Object.entries(on).map(([n, f]) => { const h = (e: Event) => f((e as CustomEvent).detail ?? {}); addEventListener(n, h); return () => removeEventListener(n, h); });
    for (const n of ['plajah:openTela', 'plajah:openPlan', 'plajah:openArticleEditor', 'plajah:openIssue', 'plajah:open-experience']) { const h = (e: Event) => { ((window as any).__events ??= []).push([n, (e as CustomEvent).detail]); }; addEventListener(n, h); hs.push(() => removeEventListener(n, h)); }
    return () => hs.forEach(f => f());
  }, []);
  const front = () => setAt({ view: 'front' });
  if (at.view === 'site' || at.view === 'design') return <PublicationPage key={at.arg + at.view} publicationId={at.arg} currentUser={you} design={at.view === 'design'} onBack={front} onSelectArticle={() => {}} />;
  if (at.view === 'studio') return <div className="ps-shell"><header><button type="button" className="pj-btn pj-btn--ghost pj-btn--md" onClick={front}>Back</button><h1>Publication Studio</h1></header><PublicationStudio tier="pro" user={you} start={typeof at.arg === 'string' ? { publicationId: at.arg } : at.arg} /></div>;
  if (at.view === 'shelf') return <div style={{ padding: 24 }}><TemplateShelf onPick={k => setAt({ view: 'sheet', arg: k })} /></div>;
  return <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column' }}>
    <NewsstandBar tab="COMMUNITY_ARTICLES" onTab={() => {}} find={find} onFind={setFind} onWrite={() => setWrite('article')} onDesk={() => {}} />
    <div className="ns"><FrontPage data={data} find={find} onArticle={() => {}} onAuthor={() => {}} onIssue={() => {}} onPaper={() => {}} onFollow={store.setFollowing} onWrite={setWrite} onMuseion={() => {}} onDesk={() => {}} onOutlet={id => setAt({ view: 'site', arg: id })} /></div>
    {(write || at.view === 'sheet') && <StartWriting kind={write ?? at.arg} uid="you" onClose={() => { setWrite(null); front(); }} onArticle={() => {}} />}
  </div>;
};
createRoot(document.getElementById('root')!).render(<Lab />);
