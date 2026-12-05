// Front Row: the tab next to News. Every app on Plajah's main street as a big door, Games first,
// each with what's new inside, a way in and a way to make something. All launches go through launch().
import React from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { launch, type LaunchApp } from '../../services/social/launch';
import { DOORS, type DoorStatus } from './SocialDoors';
import { thumb, THUMB, onThumbError } from '../../src/lib/imageThumb';

const MAKE_LABEL: Record<LaunchApp, string> = {
  games: 'Play with friends',
  chora: 'Make a song',
  reello: 'Post a video',
  cinema: 'Watch party',
  lorea: 'Write',
};

interface Props {
  status: Partial<Record<LaunchApp, DoorStatus>>;
  /** Called just before walking off Social (saves the reader's place). */
  onLeave?: () => void;
  /** Make something in an app (FeedView asks signed-out viewers to sign in first). */
  onMake: (app: LaunchApp) => void;
}

const FrontRow: React.FC<Props> = ({ status, onLeave, onMake }) => (
  <section className="pj-front-row" aria-label="Front Row">
    <header className="pj-front-row-head">
      <h2>Front Row</h2>
      <p>Everything on Plajah, one tap away.</p>
    </header>
    <div className="pj-front-row-grid">
      {DOORS.map(d => {
        const s = status[d.app];
        return (
          <article key={d.app} className={`pj-front-door is-${d.app}`}>
            <button type="button" className="pj-front-door-open" onClick={() => { onLeave?.(); launch({ app: d.app, depth: 'full' }); }}>
              <span className="pj-social-door-icon" aria-hidden>{d.icon}</span>
              <span className="pj-front-door-name"><b>{d.label}</b><small>{d.tagline}</small></span>
              <ArrowRight size={18} className="pj-front-door-arrow" aria-hidden />
            </button>
            {s?.id && (
              <button type="button" className="pj-front-door-feature" onClick={() => { onLeave?.(); launch({ app: d.app, id: s.id, depth: 'full' }); }}>
                {s.cover
                  ? <img src={thumb(s.cover, THUMB.micro) || undefined} onError={onThumbError(s.cover)} alt="" loading="lazy" decoding="async" />
                  : <span className="pj-front-door-cover-blank" aria-hidden />}
                <span><small>{(s.line ?? '').split(' · ')[0] || 'Featured'}</small><b>{s.title ?? s.line}</b></span>
              </button>
            )}
            <button type="button" className="pj-front-door-make" onClick={() => onMake(d.app)}>
              <Plus size={15} /> {MAKE_LABEL[d.app]}
            </button>
          </article>
        );
      })}
    </div>
  </section>
);

export default FrontRow;
