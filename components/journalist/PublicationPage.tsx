// An outlet's website: loads the outlet, its stories and issues, and lets the people who run it redesign the page in place.
import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../ui';
import type { Article, UserProfile } from '../../types';
import { getOutletMembership, type OutletMembershipView } from '../../services/journalist/outletClient';
import { outletUrl, type OutletSite as Site } from '../../services/journalist/outletSite';
import OutletSite, { type OutletSiteData } from './OutletSite';
import { OutletJoinCard, OutletMembershipBadge } from './OutletJoinCard';
import './outletDesigner.css';

const Designer = React.lazy(() => import('./OutletDesigner'));
const store = () => import('../../services/publication/periodicalStore');
const fire = (name: string, detail: object = {}) => window.dispatchEvent(new CustomEvent(name, { detail }));
interface Props {
  publicationId: string; currentUser: UserProfile | null;
  /** Open with the designer already showing. */
  design?: boolean;
  onBack: () => void; onSelectArticle: (a: Article) => void;
}
export const PublicationPage: React.FC<Props> = ({ publicationId, currentUser, design, onBack, onSelectArticle }) => {
  const uid = currentUser?.uid, [data, setData] = useState<OutletSiteData | null | 'loading' | 'failed'>('loading');
  const [draft, setDraft] = useState<Site | null>(null), [designing, setDesigning] = useState(!!design), [following, setFollowing] = useState(false), [membership, setMembership] = useState<OutletMembershipView | null>(null);
  const load = useCallback(() => { setData('loading'); store().then(s => s.loadOutlet(publicationId, uid)).then(setData, () => setData('failed')); }, [publicationId, uid]);
  useEffect(load, [load]);
  useEffect(() => {
    let on = true; setFollowing(false); setMembership(null);
    store().then(s => s.isFollowing(publicationId)).then(f => on && setFollowing(f), () => {});
    getOutletMembership(publicationId).then(m => on && setMembership(m), () => {});
    return () => { on = false; };
  }, [publicationId, uid]);

  if (data === 'loading') return <div className="op"><p className="op-wait" role="status">Opening…</p></div>;
  if (data === null || data === 'failed') return <div className="op"><div className="op-wait"><p>{data ? 'This outlet did not load. Check your connection.' : 'This outlet is not here any more.'}</p>{data && <Button variant="primary" onClick={load}>Try again</Button>}<Button onClick={onBack}>Back to the Newsstand</Button></div></div>;
  const pub = draft ? { ...data.pub, site: draft } : data.pub, mine = !!uid && (pub.ownerId === uid || !!membership?.canManage);
  const save = async () => { const site = draft ?? {}; await (await store()).saveOutletSite(pub.id, site); setData({ ...data, pub: { ...data.pub, site } }); setDraft(null); };
  const sells = pub.access === 'SUBSCRIBERS' && !!membership?.tiers.length, member = !!membership?.mine?.active;
  return (
    <div className="op">
      <OutletSite data={{ ...data, pub }} origin={window.location.origin} member={member} following={following} viewerUid={uid} onBack={onBack} onArticle={onSelectArticle}
        onIssue={issueId => fire('plajah:openIssue', { issueId })} onFollow={async on => (await store()).setFollowing(pub.id, on)}
        onShare={() => navigator.clipboard.writeText(outletUrl(window.location.origin, pub.id)).then(() => true, () => false)}
        badge={sells && member ? <OutletMembershipBadge publicationId={pub.id} /> : undefined} join={sells ? <OutletJoinCard page publicationId={pub.id} signedIn={!!uid} /> : undefined}
        staffBar={mine && !designing ? <div className="os-staff"><span>You run this outlet.</span><button type="button" onClick={() => setDesigning(true)}>Design the website</button><button type="button" onClick={() => fire('plajah:openPublicationStudio', { tier: pub.tier ?? 'pro', start: { publicationId: pub.id } })}>Issues and staff</button><button type="button" onClick={() => fire('plajah:openArticleEditor', { article: { publicationId: pub.id } })}>Write a story</button></div> : undefined} />
      {mine && designing && <React.Suspense fallback={null}><Designer pub={pub} articles={data.articles} dirty={!!draft} onChange={setDraft} onSave={save} onClose={() => { if (!draft || window.confirm('Leave without saving your changes?')) { setDraft(null); setDesigning(false); } }}
        onLogo={async f => (await import('../../services/backendService')).uploadChannelLogo(uid!, f)} /></React.Suspense>}
    </div>
  );
};
export default PublicationPage;
