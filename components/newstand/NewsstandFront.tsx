// Fetches what the Newsstand's front page shows. Each shelf loads by itself, so a slow one never holds up the rest.
import React, { useEffect, useState } from 'react';
import type { Article } from '../../types';
import { listenToGlobalArticles } from '../../services/backendService';
import { museionApi } from '../../services/museion/client';
import { openPaperInMuseion } from '../../services/museion/open';
import FrontPage, { type FrontPageData } from './FrontPage';
import type { WriteKind } from '../writing/StartWriting';

const store = () => import('../../services/publication/periodicalStore');
const NewsstandFront: React.FC<{ find: string; uid?: string; onArticle: (a: Article) => void; onAuthor: (uid: string) => void; onWrite: (k: WriteKind) => void; onDesk?: () => void }> = ({ find, uid, onArticle, onAuthor, onWrite, onDesk }) => {
  const [data, setData] = useState<FrontPageData>({ articles: null, issues: null, papers: null, followed: [], outlets: null, mine: null });
  const put = (p: Partial<FrontPageData>) => setData(d => ({ ...d, ...p }));
  useEffect(() => listenToGlobalArticles(articles => put({ articles })), []);
  useEffect(() => {
    let on = true;
    store().then(async s => { const [issues, followed] = await Promise.all([s.listPublishedIssues(60), s.followedPublicationIds().catch(() => [])]); if (on) put({ issues: [...issues].sort((a, b) => Number(followed.includes(b.publicationId)) - Number(followed.includes(a.publicationId))), followed }); }).catch(() => on && put({ issues: [] }));
    museionApi.papers().then(r => on && put({ papers: r.papers.filter(p => p.standing.stage !== 'WITHDRAWN') }), e => on && put({ papers: [], papersError: e.message }));
    return () => { on = false; };
  }, [uid]);
  // Outlets are the ones behind the stories and issues on this page, so an empty masthead is never listed.
  const ids = data.articles && data.issues ? [...new Set([...data.issues, ...data.articles].map(x => x.publicationId).filter((x): x is string => !!x))].slice(0, 12).join() : null;
  useEffect(() => { if (ids === null) return; let on = true; store().then(s => s.getPeriodicals(ids ? ids.split(',') : [])).then(outlets => on && put({ outlets }), () => on && put({ outlets: [] })); return () => { on = false; }; }, [ids]);
  useEffect(() => {
    let on = true;
    if (!uid) { put({ mine: [] }); return; }
    void (async () => {
      const s = await store(), [pubs, issues] = await Promise.all([s.listMyPeriodicals(), s.listIssuesForStaff()]), next = (id: string) => issues.filter(i => i.publicationId === id && i.status !== 'published').sort((a, b) => a.date.localeCompare(b.date))[0];
      const mine = pubs.map(pub => ({ pub, next: next(pub.id) })); if (!on) return; put({ mine });
      const plans = await import('../publication/issuePlanClient').then(m => m.progressOf(mine.flatMap(m => (m.next ? [m.next.id] : [])))).catch(() => ({} as Record<string, never>)); // the page is whole without Plan
      if (on) put({ mine: mine.map(m => ({ ...m, plan: m.next && plans[m.next.id] })) });
    })().catch(() => on && put({ mine: null }));
    return () => { on = false; };
  }, [uid]);
  return <div className="ns"><FrontPage data={data} find={find} onArticle={onArticle} onAuthor={onAuthor} onWrite={onWrite} onDesk={onDesk} onOutlet={publicationId => window.dispatchEvent(new CustomEvent('plajah:openOutlet', { detail: { publicationId } }))}
    onIssue={issueId => window.dispatchEvent(new CustomEvent('plajah:openIssue', { detail: { issueId } }))} onPaper={openPaperInMuseion}
    onFollow={async (id, on) => (await store()).setFollowing(id, on)} onMuseion={() => window.dispatchEvent(new CustomEvent('plajah:open-experience', { detail: { slug: 'museion' } }))} /></div>;
};
export default NewsstandFront;
