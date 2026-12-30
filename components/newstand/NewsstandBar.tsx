// The Newsstand's bar: search, Write, and the other kinds of news.
import React from 'react';
import { PenLine, Search } from 'lucide-react';
import { Button } from '../ui';
import './newsstand.css';

export const TABS = [['COMMUNITY_ARTICLES', 'Front page'], ['GENERAL', 'World news'], ['LIVE_NEWS', 'Live news'], ['SCIENCE', 'Science'], ['FINANCE', 'Markets'], ['PODCASTS', 'Podcasts'], ['SPORTS_ALL', 'Sports']] as const;
export const NewsstandBar: React.FC<{ tab: string; onTab: (id: string) => void; find: string; onFind: (s: string) => void; onWrite: () => void; onDesk?: () => void }> = ({ tab, onTab, find, onFind, onWrite, onDesk }) => (
  <header className="ns-bar"><div>
    <div className="ns-top">
      <span className="ns-word">The Newsstand</span>
      {tab === 'COMMUNITY_ARTICLES' && <div className="ns-find"><Search size={16} aria-hidden /><input type="search" aria-label="Search the Newsstand" placeholder="Search stories, people, papers" value={find} onChange={e => onFind(e.target.value)} /></div>}
      {onDesk && <Button onClick={onDesk}>Newsroom desk</Button>}
      <Button variant="primary" icon={<PenLine />} onClick={onWrite}>Write</Button>
    </div>
    <nav className="ns-tabs" aria-label="Kinds of news">{TABS.map(([id, label]) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => onTab(id)}>{label}</button>)}</nav>
  </div></header>
);
