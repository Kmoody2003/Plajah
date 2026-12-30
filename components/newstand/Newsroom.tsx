// Running an outlet, from the Newsstand: yours with what is due next, or a way to start one.
import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button, Input } from '../ui';
import type { Periodical, PeriodicalIssue, PeriodicalKind } from '../../services/publication/types';
import type { IssueProgress } from '../../services/publication/issuePlan';
import { siteColors } from '../../services/journalist/outletSite';
import { loadLookFonts } from '../journalist/lookFonts';

export interface MyOutlet { pub: Periodical; next?: PeriodicalIssue; plan?: IssueProgress }
const fire = (name: string, detail: object = {}) => window.dispatchEvent(new CustomEvent(name, { detail }));
const day = (iso: string) => { const d = new Date(`${iso}T12:00`); return isNaN(+d) ? iso : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }); };
const FACE = { broadsheet: "700 var(--_s)/1 'UnifrakturCook', Georgia, serif", magazine: "700 var(--_s)/1 'Bodoni Moda', Didot, serif", daily: "900 var(--_s)/1 Archivo, Arial, sans-serif", letter: "800 var(--_s)/1 'Bricolage Grotesque', Arial, sans-serif" } as const;

/** An outlet's name the way its own website prints it. */
export const Nameplate: React.FC<{ pub: Periodical }> = ({ pub }) => {
  const c = siteColors(pub); useEffect(() => loadLookFonts(c.look), [c.look]);
  return <span className="ns-plate" style={{ background: c.paper, color: c.ink, borderColor: c.accent, font: FACE[c.look], '--_s': `min(30px, calc(150cqi / ${Math.max(6, pub.name.length)}))` } as React.CSSProperties}>{pub.site?.logoUrl ? <img src={pub.site.logoUrl} alt="" /> : pub.name}</span>;
};

export const YourOutlets: React.FC<{ list: MyOutlet[]; onDesk?: () => void }> = ({ list, onDesk }) => (
  <section className="ns-band"><div>
    <div className="ns-head"><div><h2>{list.length === 1 ? 'Your outlet' : 'Your outlets'}</h2></div>{onDesk && <Button variant="ghost" iconRight={<ArrowRight />} onClick={onDesk}>Newsroom desk</Button>}</div>
    <ul className="ns-mine">{list.map(({ pub, next, plan }) => { const at = { tier: pub.tier ?? 'pro', start: { publicationId: pub.id, ...(next ? { issueId: next.id } : {}) } }; return (
      <li key={pub.id}><Nameplate pub={pub} />
        <div>{next ? <><h3>Vol. {next.volume}, No. {next.number}, out {day(next.date)}</h3><p>{plan?.next ? `Next: ${plan.next.title}${plan.next.dueDate ? `, by ${day(plan.next.dueDate)}` : ''}. ${plan.done} of ${plan.total} steps done${plan.late ? `, ${plan.late} late` : ''}.` : plan ? 'Every step is done.' : `${next.stories.length} ${next.stories.length === 1 ? 'story' : 'stories'} so far.`}</p></> : <><h3>No issue in progress</h3><p>Start the next one when you are ready.</p></>}</div>
        <div className="ns-acts"><Button variant="secondary" onClick={() => fire('plajah:openPublicationStudio', at)}>{next ? 'Open the issue' : 'Start an issue'}</Button><Button variant="ghost" onClick={() => fire('plajah:openOutlet', { publicationId: pub.id })}>Website</Button><Button variant="ghost" onClick={() => fire('plajah:openArticleEditor', { article: { publicationId: pub.id } })}>Write a story</Button>{next && plan && <Button variant="ghost" onClick={() => fire('plajah:openPlan', { projectId: plan.next?.projectId ?? undefined })}>Plan</Button>}</div></li>); })}</ul>
  </div></section>
);

const KINDS: [PeriodicalKind, string][] = [['newspaper', 'Newspaper'], ['magazine', 'Magazine'], ['newsletter', 'Newsletter'], ['journal', 'Journal']];
const GETS: [string, string][] = [
  ['A website of your own', 'Your name, colours and layout. Four designs to start from.'],
  ['Issues, on screen and in print', 'Plan the pages, lay them out and send them to a printer.'],
  ['Members who pay you', 'You set the prices, and the money goes straight to you.'],
  ['Deadlines that run themselves', 'Every issue becomes a plan with dates for your staff.'],
];
export const StartOutlet: React.FC = () => {
  const [name, setName] = useState(''), [kind, setKind] = useState<PeriodicalKind>('newspaper');
  return <section className="ns-band ns-start"><div>
    <form onSubmit={e => { e.preventDefault(); fire('plajah:openPublicationStudio', { tier: 'pro', start: { kind, name: name.trim() } }); }}>
      <h2>Run your own outlet</h2>
      <div className="ns-kinds" role="radiogroup" aria-label="Kind of outlet">{KINDS.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)}>{label}</button>)}</div>
      <Input label="What is it called?" maxLength={80} placeholder="The Riverside Ledger" value={name} onChange={e => setName(e.target.value)} />
      <div><Button type="submit" size="lg" variant="secondary">Set it up</Button></div>
    </form>
    <dl>{GETS.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
  </div></section>;
};
