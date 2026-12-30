// An outlet's website, rendered on Plajah. It wears the outlet's own type, colour and layout, not Plajah's:
// the only Plajah parts are the slim bar at the top and the line at the bottom.
// PURE view: data in, callbacks out (PublicationPage loads and saves).
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Lock } from 'lucide-react';
import type { Article } from '../../types';
import type { Periodical, PeriodicalIssue } from '../../services/publication/types';
import { STAFF_ROLE_LABEL } from '../../services/publication/types';
import { isMembersOnly } from '../../services/journalist/paywallCore';
import { arrange, liveSections, publishedAt, siteColors } from '../../services/journalist/outletSite';
import ArticleBadges from './ArticleBadges';
import { loadLookFonts } from './lookFonts';
import './outletSite.css';

export interface OutletSiteData { pub: Periodical; articles: Article[]; issues: PeriodicalIssue[] }
interface Props {
  data: OutletSiteData; origin: string;
  member: boolean; following: boolean; viewerUid?: string;
  onBack: () => void; onArticle: (a: Article) => void; onIssue: (id: string) => void;
  onFollow: (on: boolean) => Promise<boolean>; onShare: () => Promise<boolean>;
  /** The outlet's own tiers and join buttons, when it sells memberships. */
  join?: React.ReactNode; badge?: React.ReactNode;
  /** For the people who run it. */
  staffBar?: React.ReactNode;
}
const day = (t: number | string) => { const d = new Date(typeof t === 'string' ? `${t}T12:00` : t); return isNaN(+d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }); };
const web = (u?: string) => (u && /^https?:\/\//.test(u) ? u : undefined);

const Story: React.FC<{ a: Article; as?: 'lead' | 'second' | 'row'; section?: boolean; locked: boolean; onArticle: Props['onArticle'] }> = ({ a, as = 'row', section, locked, onArticle }) => {
  const H = as === 'lead' ? 'h2' : 'h3', dek = a.subtitle || a.preview?.split(/\n/)[0];
  return (
    <article className={`os-story os-${as}`} data-pic={a.coverImage ? '' : undefined}>
      {a.coverImage && <div className="os-pic"><img src={a.coverImage} alt="" loading={as === 'lead' ? 'eager' : 'lazy'} decoding="async" /></div>}
      <div className="os-words">
        {section && a.section && <span className="os-kick">{a.section}</span>}
        <H><button type="button" onClick={() => onArticle(a)}>{a.title}</button></H>
        {dek && <p className="os-dek">{dek}</p>}
        <p className="os-by">{a.authorName}<span>{day(publishedAt(a))}</span>{isMembersOnly(a.access) && <span>{locked && <Lock size={12} aria-hidden />} Members</span>}</p>
        <ArticleBadges article={a} />
      </div>
    </article>
  );
};

export const OutletSite: React.FC<Props> = ({ data: { pub, articles, issues }, origin, member, following, viewerUid, onBack, onArticle, onIssue, onFollow, onShare, join, badge, staffBar }) => {
  const [at, setAt] = useState('front'), [on, setOn] = useState(following), [say, setSay] = useState('');
  const c = siteColors(pub), sections = useMemo(() => liveSections(pub, articles), [pub, articles]);
  const front = useMemo(() => arrange(pub, articles, c.look === 'letter' ? 0 : 4), [pub, articles, c.look]);
  useEffect(() => setOn(following), [following]);
  useEffect(() => loadLookFonts(c.look), [c.look]);
  const follow = async () => { setSay(''); if (await onFollow(!on).catch(() => false)) { setOn(!on); setSay(on ? 'You no longer follow this outlet.' : 'Following. New issues move to the front of your Newsstand.'); } else setSay('That was not saved. Check that you are signed in, then try again.'); };
  const locked = (a: Article) => isMembersOnly(a.access) && !member && viewerUid !== a.authorId;
  const story = (a: Article, as?: 'lead' | 'second' | 'row', section = true) => <Story key={a.id} a={a} as={as} section={section} locked={locked(a)} onArticle={onArticle} />;
  const go = (id: string) => { setAt(id); document.querySelector('.os')?.scrollTo({ top: 0 }); };
  const about = pub.site?.about || pub.staff?.length || pub.editors.length || pub.correctionsPolicy || web(pub.ethicsUrl);
  const nav: [string, string][] = [['front', 'Front'], ...sections.map((s): [string, string] => [`s:${s}`, s]), ...(issues.length ? [['issues', 'Issues'] as [string, string]] : []), ...(join ? [['join', member ? 'Membership' : 'Become a member'] as [string, string]] : []), ...(about ? [['about', 'About'] as [string, string]] : [])];
  const seen = nav.some(([id]) => id === at) ? at : 'front';
  const people = pub.staff?.length ? pub.staff.filter(m => m.name).map(m => ({ name: m.name, title: STAFF_ROLE_LABEL[m.role] })) : pub.editors.map(e => ({ name: e.name, title: e.title }));
  const Issue = (i: PeriodicalIssue) => { const pic = i.stories.find(s => s.imageUrl)?.imageUrl; return <button key={i.id} type="button" className="os-issue" onClick={() => onIssue(i.id)}><span className="os-cover" data-pic={pic ? '' : undefined}>{pic && <img src={pic} alt="" loading="lazy" />}<strong>{pub.name}</strong><em>{i.coverLine || i.stories[0]?.headline}</em></span><b>Vol. {i.volume}, No. {i.number}</b><small>{day(i.date)}</small></button>; };
  const FollowBox = <section className="os-sign"><div><h2>Get every issue</h2><p>Follow {pub.name} and new issues move to the front of your Newsstand.</p></div><button type="button" className="os-cta" aria-pressed={on} onClick={() => void follow()}>{on ? 'Following' : `Follow ${pub.name}`}</button></section>;

  return (
    <div className="os" data-look={c.look} style={{ '--paper': c.paper, '--ink': c.ink, '--soft': c.soft, '--rule': c.line, '--accent': c.accent, '--on-accent': c.onAccent, '--accent-text': c.accentText, '--len': Math.max(6, pub.name.length) } as React.CSSProperties}>
      <div className="os-top"><button type="button" onClick={onBack}><ArrowLeft size={16} aria-hidden /> Newsstand</button><span role="status">{say}</span><button type="button" onClick={async () => setSay(await onShare() ? 'Link copied.' : 'Your browser did not allow copying.')}>Copy link</button><button type="button" aria-pressed={on} onClick={() => void follow()}>{on ? 'Following' : 'Follow'}</button></div>
      {staffBar}
      {pub.site?.notice && <p className="os-notice">{pub.site.notice}</p>}
      <header className="os-mast">
        <h1>{web(pub.site?.logoUrl) || pub.site?.logoUrl?.startsWith('/') ? <img src={pub.site!.logoUrl} alt={pub.name} /> : <button type="button" onClick={() => go('front')}>{pub.name}</button>}</h1>
        {pub.tagline && <p>{pub.tagline}</p>}
        {c.look === 'broadsheet' && <div className="os-folio"><span>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>{issues[0] && <span>Latest printed issue: Vol. {issues[0].volume}, No. {issues[0].number}</span>}</div>}
      </header>
      {nav.length > 1 && <nav className="os-nav" aria-label={pub.name}><div>{nav.map(([id, label]) => <button key={id} type="button" aria-current={seen === id ? 'page' : undefined} onClick={() => go(id)}>{label}</button>)}</div></nav>}

      <main>
        {seen === 'front' && <>
          {c.look === 'letter' && FollowBox}
          {!front.lead && <p className="os-none">{pub.name} has not published a story yet.</p>}
          {front.lead && <section className="os-front" data-seconds={Math.min(4, front.seconds.length)}>{story(front.lead, 'lead')}{front.seconds.length > 0 && <div className="os-seconds">{front.seconds.map(a => story(a, 'second'))}</div>}</section>}
          {front.sections.map(s => <section key={s.name} className="os-section"><h2><button type="button" onClick={() => go(`s:${s.name}`)}>{s.name}</button></h2><div className="os-list">{s.stories.slice(0, 6).map(a => story(a, 'row', false))}</div></section>)}
          {front.rest.length > 0 && <section className="os-section"><h2>{front.sections.length ? 'More stories' : 'Latest'}</h2><div className="os-list">{front.rest.slice(0, 12).map(a => story(a))}</div></section>}
          {issues.length > 0 && <section className="os-section"><h2>In print</h2><div className="os-issues">{issues.slice(0, 6).map(Issue)}</div></section>}
          {c.look !== 'letter' && FollowBox}
        </>}
        {seen.startsWith('s:') && <section className="os-section"><h2>{seen.slice(2)}</h2><div className="os-list">{articles.filter(a => a.section === seen.slice(2)).sort((a, b) => publishedAt(b) - publishedAt(a)).map(a => story(a, 'row', false))}</div></section>}
        {seen === 'issues' && <section className="os-section"><h2>Every issue</h2><div className="os-issues">{issues.map(Issue)}</div></section>}
        {seen === 'join' && <section className="os-section os-join">{member && badge ? badge : join}</section>}
        {seen === 'about' && <section className="os-section os-about">
          <h2>About {pub.name}</h2>{pub.site?.about && pub.site.about.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
          {people.length > 0 && <><h3>Who makes it</h3><ul>{people.map((m, i) => <li key={i}><b>{m.name}</b>{m.title && <span>{m.title}</span>}</li>)}</ul></>}
          {pub.correctionsPolicy && <><h3>When we get it wrong</h3><p>{pub.correctionsPolicy}</p></>}
          {web(pub.ethicsUrl) && <p><a href={pub.ethicsUrl} target="_blank" rel="noopener noreferrer">Ethics and standards</a></p>}
        </section>}
      </main>
      <footer className="os-foot"><b>{pub.name}</b>{pub.publisherLegalName && <span>Published by {pub.publisherLegalName}</span>}{pub.contactEmail && <a href={`mailto:${pub.contactEmail}`}>{pub.contactEmail}</a>}<a href={`${origin}/feeds/publication/${encodeURIComponent(pub.slug)}.rss`} target="_blank" rel="noopener noreferrer">RSS</a><a href={`${origin}/feeds/publication/${encodeURIComponent(pub.slug)}.atom`} target="_blank" rel="noopener noreferrer">Atom</a><span>Published on Plajah</span></footer>
    </div>
  );
};
export default OutletSite;
