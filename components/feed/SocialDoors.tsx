// The doors on Social's main street: one per app, each saying what's happening inside right now.
// Sits under the sticky header and scrolls away with the feed. Every door goes through launch().
import React from 'react';
import { BookOpen, Clapperboard, Film, Gamepad2, Music2 } from 'lucide-react';
import { launch, type LaunchApp } from '../../services/social/launch';

export interface DoorStatus {
  /** Short live line, e.g. "New · Midnight Run". Without one the door shows the app's tagline. */
  line?: string;
  /** The item the live line is about; tapping the line opens it. */
  id?: string;
  /** Its cover art, shown on the Front Row page. */
  cover?: string;
  /** Its title alone, for the Front Row page. */
  title?: string;
}

export const DOORS: Array<{ app: LaunchApp; label: string; tagline: string; icon: React.ReactNode }> = [
  { app: 'games',  label: 'Games',  tagline: 'Play now, solo or with friends', icon: <Gamepad2 size={18} /> },
  { app: 'chora',  label: 'Chora',  tagline: 'Music, radio and the studio',  icon: <Music2 size={18} /> },
  { app: 'reello', label: 'Reello', tagline: 'Shorts and creators',          icon: <Clapperboard size={18} /> },
  { app: 'cinema', label: 'Cinema', tagline: 'Films, series, watch parties', icon: <Film size={18} /> },
  { app: 'lorea',  label: 'Lorea',  tagline: 'Books, comics and scripts',    icon: <BookOpen size={18} /> },
];

interface Props {
  status: Partial<Record<LaunchApp, DoorStatus>>;
  /** Called just before walking off Social (FeedView saves the reader's place here). */
  onLeave?: () => void;
}

const SocialDoors: React.FC<Props> = ({ status, onLeave }) => (
  <nav className="pj-social-doors" aria-label="Plajah apps">
    {DOORS.map(d => {
      const s = status[d.app];
      return (
        <div key={d.app} className={`pj-social-door is-${d.app}`}>
          <button type="button" className="pj-social-door-main" onClick={() => { onLeave?.(); launch({ app: d.app, depth: 'full' }); }}>
            <span className="pj-social-door-icon" aria-hidden>{d.icon}</span>
            <b>{d.label}</b>
          </button>
          {s?.line && s.id ? (
            <button type="button" className="pj-social-door-line is-live" onClick={() => { onLeave?.(); launch({ app: d.app, id: s.id, depth: 'full' }); }}>
              <i aria-hidden /> {s.line}
            </button>
          ) : (
            <span className={`pj-social-door-line ${s?.line ? 'is-live' : ''}`}>{s?.line ? <><i aria-hidden /> {s.line}</> : d.tagline}</span>
          )}
        </div>
      );
    })}
  </nav>
);

export default SocialDoors;
