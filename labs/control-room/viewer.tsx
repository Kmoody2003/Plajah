// What a viewer of a channel sees while its live feed comes and goes. HLS=<folder with index.m3u8> holds the feed; it is
// told to the player the way routes/fastLiveFeed.ts does. ?tv = the Plajah TV page, ?key = the channel key card,
// ?break=<when it began, in seconds> = one break as a player draws it, ?nofeed = no live feed, so the player puts the breaks together itself.
import '../../index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
const root = createRoot(document.getElementById('root')!), q = new URLSearchParams(location.search), id = 'plajah_horror_classics';
if (q.has('light')) document.documentElement.classList.add('theme-light');
if (q.has('nofeed')) { const real = window.fetch; window.fetch = async (u: any, o?: any) => (String(u).includes('/live-feeds') ? new Response('{"feeds":[]}') : real(u, o)); }
if (q.has('key')) {
  let on = false; const real = window.fetch;
  window.fetch = async (u: any, o?: any) => { if (!String(u).includes('/live-feed/key')) return real(u, o); if (o?.method === 'POST') on = true; if (o?.method === 'DELETE') on = false; return new Response(JSON.stringify(o?.method === 'POST' ? { key: `plf_${'practice'.repeat(5)}` } : { on, since: on ? 1 : null, live: false })); };
  import('../../components/broadcast/ChannelKeyCard').then((m) => root.render(<div style={{ padding: 24, minHeight: '100vh', background: 'var(--bg-color)' }}><m.default ownerId={id} /></div>));
} else if (q.has('break')) import('../../components/tv/AdBreakBumper').then((m) => root.render(<m.default channelName="Plajah Horror Classics" durationSec={120} breakKey={`${id}|b|${q.get('break')}`} onComplete={() => {}} />));
else if (q.has('tv')) import('../../components/LiveTvPlus').then((m) => root.render(<m.default onBack={() => {}} feeds={[]} liveArtists={[]} fastChannels={[{ ownerId: id, name: 'Plajah Horror Classics', number: 66 } as any]} focusOwnerId={id} />));
else import('../../components/FastChannelPlayer').then((m) => root.render(<m.default profile={{ uid: id, displayName: 'Plajah Horror Classics' } as any} onClose={() => {}} />));
