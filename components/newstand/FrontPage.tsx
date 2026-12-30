// The Newsstand's front page: what people on Plajah publish. Articles, newsletters, magazines and newspapers,
// and papers from Museion. World news, live channels and markets are other tabs (NewstandView).
import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Plus } from 'lucide-react';
import { Button } from '../ui';
import type { Article } from '../../types';
import type { PeriodicalIssue } from '../../services/publication/types';
import { DISCIPLINES, KINDS, type PaperCard } from '../../services/museion/review';
import { templateById } from '../../services/tela/docTemplates/library';
import ArticleBadges from '../journalist/ArticleBadges';
import { Preview } from '../tela/templates/TemplatePreview';
import type { WriteKind } from '../writing/StartWriting';
import { PICKS } from '../writing/TemplateShelf';
import type { Periodical } from '../../services/publication/types';
import { Nameplate, StartOutlet, YourOutlets, type MyOutlet } from './Newsroom';

export type Shelf = 'all' | 'articles' | 'newsletters' | 'issues' | 'research';
const SHELVES: [Shelf, string][] = [['all', 'Everything'], ['articles', 'Articles'], ['newsletters', 'Newsletters'], ['issues', 'Magazines and newspapers'], ['research', 'Research papers']];
/** null means still loading. */
export interface FrontPageData { articles: Article[] | null; issues: PeriodicalIssue[] | null; papers: PaperCard[] | null; papersError?: string; followed: string[]; /** Outlets with something published. */ outlets: Periodical[] | null; /** The reader's own. */ mine: MyOutlet[] | null }
interface Props {
  data: FrontPageData; find: string;
  onArticle: (a: Article) => void; onAuthor: (uid: string) => void; onIssue: (id: string) => void; onPaper: (id: string) => void;
  /** False when it could not be saved, which is almost always because nobody is signed in. */
  onFollow: (publicationId: string, on: boolean) => Promise<boolean>;
  onWrite: (kind: WriteKind) => void; onMuseion: () => void; onOutlet: (publicationId: string) => void; onDesk?: () => void;
}
const day = (t: number | string | undefined) => { const d = new Date(typeof t === 'string' && /^\d{4}-\d\d-\d\d$/.test(t) ? `${t}T12:00` : t ?? NaN); return isNaN(+d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };
const has = (q: string, ...s: (string | undefined)[]) => q.split(/\s+/).every(w => s.some(x => x?.toLowerCase().includes(w)));
const dek = (a: Article) => a.subtitle || a.blocks?.find(b => b.type === 'TEXT')?.content?.replace(/<[^>]+>/g, '') || '';
/** Covers without a picture take one of the brand's colours, always the same one for the same publication. */
const INKS = ['purple', 'magenta', 'orange', 'cyan', 'lilac'];
const inkOf = (s: string) => INKS[[...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % INKS.length];

const By: React.FC<{ a: Article; onAuthor: Props['onAuthor'] }> = ({ a, onAuthor }) => (
  <p className="ns-by">{a.authorId ? <button type="button" onClick={() => onAuthor(a.authorId)}>{a.authorName}</button> : a.authorName}<span>{[day(a.publishedAt || a.timestamp), a.readTime ? `${a.readTime} min read` : ''].filter(Boolean).join(', ')}</span></p>
);
const Story: React.FC<{ a: Article; lead?: boolean; onArticle: Props['onArticle']; onAuthor: Props['onAuthor'] }> = ({ a, lead, onArticle, onAuthor }) => (
  <article className={lead ? 'ns-lead' : 'ns-story'}>
    {a.coverImage && <button type="button" className="ns-pic" tabIndex={-1} aria-hidden onClick={() => onArticle(a)}><img src={a.coverImage} alt="" loading={lead ? 'eager' : 'lazy'} decoding="async" /></button>}
    <div>{lead ? <h1><button type="button" onClick={() => onArticle(a)}>{a.title}</button></h1> : <h3><button type="button" onClick={() => onArticle(a)}>{a.title}</button></h3>}
      {dek(a) && <p className="ns-dek">{dek(a)}</p>}<By a={a} onAuthor={onAuthor} /><ArticleBadges article={a} /></div>
  </article>
);
const Cover: React.FC<{ i: PeriodicalIssue; followed: boolean; onIssue: Props['onIssue'] }> = ({ i, followed, onIssue }) => {
  const pic = i.stories.find(s => s.imageUrl)?.imageUrl, line = i.coverLine || i.stories[0]?.headline, paper = i.kind === 'newspaper';
  return (
    <button type="button" className="ns-issue" onClick={() => onIssue(i.id)} aria-label={`${i.publicationName}, volume ${i.volume}, number ${i.number}`}>
      <div className="ns-cover" data-kind={i.kind} data-ink={inkOf(i.publicationName)} data-pic={!paper && pic ? '' : undefined}>
        {!paper && pic && <img src={pic} alt="" loading="lazy" decoding="async" />}
        <strong>{i.publicationName}</strong><small>Vol. {i.volume}, No. {i.number}</small>
        {paper && pic && <img src={pic} alt="" loading="lazy" decoding="async" />}
        {line && <em>{line}</em>}
      </div>
      <span>{day(i.date)}{i.tier === 'student' ? ', student press' : ''}{followed ? ', following' : ''}</span>
    </button>
  );
};
const Head: React.FC<{ title: string; line?: string; children?: React.ReactNode }> = ({ title, line, children }) => <div className="ns-head"><div><h2>{title}</h2>{line && <p>{line}</p>}</div>{children}</div>;
const Empty: React.FC<{ line: string; label: string; go: () => void }> = ({ line, label, go }) => <div className="ns-empty"><p>{line}</p><Button onClick={go}>{label}</Button></div>;
const Waiting = () => <div className="ns-wait" role="status" aria-label="Loading"><i /><i /><i /></div>;

const Letters: React.FC<{ list: PeriodicalIssue[]; followed: string[]; onIssue: Props['onIssue']; onFollow: Props['onFollow'] }> = ({ list, followed, onIssue, onFollow }) => {
  const [changed, setChanged] = useState<Record<string, boolean>>({}), [note, setNote] = useState('');
  return <><ul className="ns-letters">{list.map(i => { const on = changed[i.publicationId] ?? followed.includes(i.publicationId); return (
    <li key={i.id}><button type="button" className="ns-letter" onClick={() => onIssue(i.id)}><b>{i.publicationName}</b><span>{i.coverLine || i.stories[0]?.headline || `Issue ${i.number}`}</span><small>{day(i.date)}</small></button>
      <Button variant={on ? 'ghost' : 'secondary'} icon={on ? <Check /> : <Plus />} aria-pressed={on} aria-label={`${on ? 'Stop following' : 'Follow'} ${i.publicationName}`}
        onClick={async () => { setNote(''); if (await onFollow(i.publicationId, !on).catch(() => false)) setChanged(c => ({ ...c, [i.publicationId]: !on })); else setNote('That was not saved. Check that you are signed in, then try again.'); }}>{on ? 'Following' : 'Follow'}</Button></li>); })}</ul>
    <p role="status" className="ns-note">{note}</p></>;
};


export const FrontPage: React.FC<Props> = ({ data, find, onArticle, onAuthor, onIssue, onPaper, onFollow, onWrite, onMuseion, onOutlet, onDesk }) => {
  const [shelf, setShelf] = useState<Shelf>('all'), q = find.trim().toLowerCase();
  const { articles, letters, issues, papers } = useMemo(() => ({
    articles: data.articles?.filter(a => a && (!q || has(q, a.title, a.subtitle, a.authorName, a.category, a.tags?.join(' ')))) ?? null,
    letters: data.issues?.filter(i => i.kind === 'newsletter' && (!q || has(q, i.publicationName, i.coverLine, i.stories[0]?.headline))) ?? null,
    issues: data.issues?.filter(i => i.kind !== 'newsletter' && (!q || has(q, i.publicationName, i.coverLine, i.kind, i.stories[0]?.headline))) ?? null,
    papers: data.papers?.filter(p => !q || has(q, p.title, p.authorName, DISCIPLINES[p.discipline], KINDS[p.kind])) ?? null,
  }), [data, q]);
  const outlets = data.outlets?.filter(p => !q || has(q, p.name, p.tagline)) ?? null;
  const all = shelf === 'all', show = (s: Shelf, n: number | undefined) => shelf === s || (all && (!q || n !== 0));
  // The front of the page is only for browsing: a search or one shelf goes straight to the list.
  const front = all && !q, lead = front ? articles?.find(a => a.coverImage) ?? articles?.[0] : undefined, onRack = front ? issues?.slice(0, 3) ?? [] : [];
  const rest = articles?.filter(a => a !== lead) ?? null, shown = rest?.slice(0, all ? 7 : 60) ?? null, moreIssues = issues?.slice(onRack.length) ?? null;
  const nothing = !!q && all && [articles, letters, issues, papers, outlets].every(x => x?.length === 0);

  return <>
    {front && (data.articles === null ? <section className="ns-band ns-front"><div><Waiting /></div></section> : <section className="ns-band ns-front" data-rack={onRack.length ? '' : undefined}><div>
      {lead ? <Story a={lead} lead onArticle={onArticle} onAuthor={onAuthor} /> : <div className="ns-lead ns-first"><h1>The front page is open</h1><p className="ns-dek">Nobody has published a story here yet. Write one, and it leads the Newsstand.</p><div><Button size="lg" onClick={() => onWrite('article')}>Write the first story</Button></div></div>}
      {onRack.length > 0 && <div className="ns-rack" aria-label="Newest issues">{onRack.map(i => <Cover key={i.id} i={i} followed={data.followed.includes(i.publicationId)} onIssue={onIssue} />)}</div>}
    </div></section>)}

    <nav className="ns-shelves" aria-label="Shelves"><div>{SHELVES.map(([id, label]) => <button key={id} type="button" aria-pressed={shelf === id} onClick={() => setShelf(id)}>{label}</button>)}</div></nav>
    {nothing && <section className="ns-band"><div><p className="ns-none" role="status">Nothing on the Newsstand matches “{find.trim()}”.</p></div></section>}

    {show('articles', rest?.length) && !(front && !lead) && (shown === null || shown.length > 0 || !all) && <section className="ns-band"><div><Head title={front ? 'Latest stories' : 'Articles'}>{all && (rest?.length ?? 0) > 7 && <Button variant="ghost" iconRight={<ArrowRight />} onClick={() => setShelf('articles')}>All articles</Button>}</Head>
      {!shown ? <Waiting /> : shown.length ? <div className="ns-stories">{shown.map(a => <Story key={a.id} a={a} onArticle={onArticle} onAuthor={onAuthor} />)}</div> : <Empty line={q ? 'No articles match that search.' : 'No articles yet.'} label="Write an article" go={() => onWrite('article')} />}</div></section>}

    {front && !!data.mine?.length && <YourOutlets list={data.mine} onDesk={onDesk} />}

    {all && !!outlets?.length && <section className="ns-band"><div><Head title="Outlets" line="Each one has its own website here." />
      <div className="ns-outlets">{outlets.slice(0, 12).map(p => <button key={p.id} type="button" onClick={() => onOutlet(p.id)} aria-label={p.name}><Nameplate pub={p} />{p.tagline && <span>{p.tagline}</span>}</button>)}</div></div></section>}

    {show('newsletters', letters?.length) && <section className="ns-band"><div><Head title="Newsletters" line="Follow one and its new issues move to the front of your Newsstand." />
      {!letters ? <Waiting /> : letters.length ? <Letters list={all ? letters.slice(0, 6) : letters} followed={data.followed} onIssue={onIssue} onFollow={onFollow} /> : <Empty line={q ? 'No newsletters match that search.' : 'No newsletters yet. Yours could be the first one here.'} label="Start a newsletter" go={() => onWrite('newsletter')} />}</div></section>}

    {show('issues', issues?.length) && !(front && onRack.length > 0 && !moreIssues?.length) && <section className="ns-band"><div><Head title="Magazines and newspapers" />
      {!moreIssues ? <Waiting /> : moreIssues.length ? <div className="ns-row" data-wrap={all ? undefined : ''}>{(all ? moreIssues.slice(0, 12) : moreIssues).map(i => <Cover key={i.id} i={i} followed={data.followed.includes(i.publicationId)} onIssue={onIssue} />)}</div> : <Empty line={q ? 'No magazines or newspapers match that search.' : 'No issues on the rack yet.'} label="Start a magazine" go={() => onWrite('magazine')} />}</div></section>}

    {show('research', papers?.length) && <section className="ns-band ns-tint"><div><Head title="Papers from Museion" line="New research, reviewed in the open. Each one says how far its review has got."><Button variant="ghost" iconRight={<ArrowRight />} onClick={onMuseion}>Open Museion</Button></Head>
      {data.papersError && !papers?.length ? <p className="ns-none" role="alert">{data.papersError}</p> : !papers ? <Waiting /> : papers.length ? <ul className="ns-papers">{(all ? papers.slice(0, 6) : papers).map(p => <li key={p.id}><button type="button" onClick={() => onPaper(p.id)}><span>{DISCIPLINES[p.discipline] ?? p.discipline}, {KINDS[p.kind].toLowerCase()}</span><b>{p.title}</b><span>{p.authorName}, {day(p.updatedAt)}</span><i data-stage={p.standing.stage}>{p.standing.label}</i></button></li>)}</ul>
        : <Empty line={q ? 'No papers match that search.' : 'No papers yet.'} label="Submit a paper" go={() => onPaper('submit')} />}</div></section>}

    {front && data.mine?.length === 0 && <StartOutlet />}

    {front && <section className="ns-band ns-make"><div><Head title="Start with a page that already looks finished" line="Templates for letters, papers, newsletters and stories. Pick one and replace the words."><Button onClick={() => onWrite('all')}>See every template</Button></Head>
      <div className="ns-pages">{PICKS.map(([id, kind, label]) => { const t = templateById(id); return t && <button key={id} type="button" onClick={() => onWrite(kind)}><Preview t={t} /><b>{label}</b></button>; })}</div></div></section>}
  </>;
};
export default FrontPage;
