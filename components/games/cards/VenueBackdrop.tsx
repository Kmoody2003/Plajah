// Art-directed rooms behind every Plajah table ("levels"). Three are photoreal stills rendered offline
// (scripts/parlor-art/rooms.js), the rest layered CSS + SVG; each has its own ambient motion: dust in a spotlight,
// string lights, fireflies, rain, rising lanterns. Also the felt table surface itself, dressed per venue.
import React from 'react';
import './venues.css';
import { LyingTable, inPlace } from '../table/LyingTable';
import type { Venue } from '../../../services/gamerNet/cosmetics/catalog';

/** Venues with a rendered room in public/games/parlor/art. */
const ROOMS = new Set(['grand-parlor', 'blue-lantern-club', 'midnight-express']);

/** Deterministic 0..1 for particle i (no Math.random, so layouts don't jump between renders). */
const rnd = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

function Particles({ kind, n }: { kind: string; n: number }) {
  return (
    <div className={`vb-particles vb-${kind}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} style={{ '--x': `${rnd(i, 1) * 100}%`, '--y': `${rnd(i, 2) * 100}%`, '--d': `${6 + rnd(i, 3) * 10}s`, '--dl': `${-rnd(i, 4) * 12}s`, '--s': `${0.5 + rnd(i, 5)}` } as React.CSSProperties} />
      ))}
    </div>
  );
}

const Skyline = () => (
  <svg className="vb-skyline" viewBox="0 0 1200 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path fill="#140a1e" d="M0 260 V190 h40 v-30 h30 v40 h50 v-70 h24 v-20 h20 v20 h18 v90 h40 v-50 h36 v-40 h12 v40 h30 v60 h28 v-110 h14 v-18 h10 v18 h14 v110 h40
      v-62 h22 v-34 h26 v96 h30 v-130 h12 v-40 h4 v40 h12 v130 h22 v-80 h50 v80 h26 v-150 a24 24 0 0 1 48 0 v-30 a18 18 0 0 1 36 0 v30 a24 24 0 0 1 48 0 v150
      h30 v-60 h40 v-30 h18 v90 h30 v-120 h22 v120 h40 v-45 h36 v-25 h20 v70 h44 v-50 h28 v50 h60 V260Z" />
    <g fill="#ffcf7a" opacity=".55">
      {Array.from({ length: 70 }, (_, i) => <rect key={i} x={40 + rnd(i, 7) * 1120} y={120 + rnd(i, 8) * 120} width="3" height="4" opacity={0.3 + rnd(i, 9) * 0.7} />)}
    </g>
  </svg>
);

const Dome = () => (
  <svg className="vb-dome" viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <g stroke="#cfe3ff" strokeOpacity=".16" fill="none" strokeWidth="2">
      {[-500, -300, -100, 100, 300, 500].map(x => <path key={x} d={`M${600 + x * 1.2} 700 Q ${600 + x * 0.35} 120 600 40`} />)}
      {[160, 300, 440, 580].map(y => <path key={y} d={`M0 ${y + 80} Q 600 ${y - 120} 1200 ${y + 80}`} />)}
    </g>
  </svg>
);

const Ferns = () => (
  <svg className="vb-ferns" viewBox="0 0 1200 240" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    {Array.from({ length: 14 }, (_, i) => {
      const x = i * 90 + rnd(i, 2) * 40, h = 120 + rnd(i, 3) * 110, lean = (rnd(i, 4) - 0.5) * 60;
      return (
        <g key={i} stroke="#07160f" strokeWidth="3" fill="none" strokeLinecap="round">
          <path d={`M${x} 240 Q ${x + lean * 0.5} ${240 - h * 0.6} ${x + lean} ${240 - h}`} />
          {Array.from({ length: 8 }, (_, k) => { const t = (k + 1) / 9; const px = x + lean * t * t, py = 240 - h * t; return <path key={k} d={`M${px} ${py} q ${-26 * (1 - t)} ${-6} ${-34 * (1 - t)} ${10} M${px} ${py} q ${26 * (1 - t)} ${-6} ${34 * (1 - t)} ${10}`} />; })}
        </g>
      );
    })}
  </svg>
);

const Pavilion = () => (
  <svg className="vb-pavilion" viewBox="0 0 1200 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path fill="#070b18" d="M0 300 V230 Q 300 210 600 222 T 1200 228 V300Z" />
    <path fill="#0a1022" d="M860 230 v-60 h-30 l90 -40 90 40 h-30 v60 z M880 230 v-55 M960 230 v-55" />
  </svg>
);

export function VenueBackdrop({ venue, className = '' }: { venue: Venue; className?: string }) {
  return (
    <div className={`vb vb-v-${venue.id} ${className}`} aria-hidden="true">
      {ROOMS.has(venue.id) && <div className="vb-room" style={{ backgroundImage: `url(/games/parlor/art/room-${venue.id}.webp)` }} />}
      {venue.id === 'grand-parlor' && <div className="vb-fire" />}
      {venue.id === 'blue-lantern-club' && <><div className="vb-stage" /><div className="vb-haze" /></>}
      {venue.id === 'midnight-express' && <div className="vb-passing" />}
      {venue.id === 'rooftop-dusk' && (<><div className="vb-sun" /><Skyline /><svg className="vb-strings" viewBox="0 0 1200 200" preserveAspectRatio="none">
        {[0, 1].map(r => <path key={r} d={`M-20 ${30 + r * 40} Q 600 ${150 + r * 30} 1220 ${30 + r * 40}`} stroke="#2a1608" strokeWidth="1.5" fill="none" />)}
      </svg><div className="vb-bulbs">{Array.from({ length: 30 }, (_, i) => {
        const row = i % 2, t = (Math.floor(i / 2) + 0.5) / 15;
        const y0 = 30 + row * 40, yc = 150 + row * 30, y = (1 - t) ** 2 * y0 + 2 * t * (1 - t) * yc + t * t * y0;
        return <span key={i} style={{ left: `${((-20 + 1240 * t) / 1200) * 100}%`, top: `${(y / 200) * 100}%`, '--dl': `${-rnd(i, 3) * 3}s` } as React.CSSProperties} />;
      })}</div></>)}
      {venue.id === 'moon-garden' && (<><div className="vb-moon" /><Dome /><Ferns /></>)}
      {venue.id === 'lantern-lake' && (<><div className="vb-lakeglow" /><Pavilion /><div className="vb-water" /></>)}
      {venue.ambient === 'dust' && <Particles kind="dust" n={26} />}
      {venue.ambient === 'fireflies' && <Particles kind="fireflies" n={22} />}
      {venue.ambient === 'lanterns' && <Particles kind="lanterns" n={20} />}
      {venue.ambient === 'lights' && <Particles kind="dust" n={10} />}
      <div className="vb-vignette" />
    </div>
  );
}

/** The table surface: felt, a padded rail and an inlaid ring, dressed for the venue. */
export function FeltTable({ venue, children, className = '', shape = 'oval', testId, fit, flat }: { venue: Venue; children: React.ReactNode; className?: string; shape?: 'oval' | 'rect'; testId?: string;
  /** its rows can outgrow it (LyingTable) */ fit?: boolean; /** a picture of a table, not one to play at */ flat?: boolean }) {
  const style = { '--felt-c': venue.felt.center, '--felt-m': venue.felt.mid, '--felt-e': venue.felt.edge, '--rail': venue.rail } as React.CSSProperties;
  if (!flat && inPlace()) return <LyingTable testId={testId} fit={fit} top={<div className={`vt vt-${shape} vt-v-${venue.id}`} style={style} aria-hidden="true"><div className="vt-felt"><div className="vt-lamp" /></div></div>}>{children}</LyingTable>;
  return (
    <div className={`vt vt-${shape} vt-v-${venue.id} ${className}`} style={style}>
      <div className="vt-felt" data-testid={testId}>
        <div className="vt-lamp" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}
