// FAST channel lab: the real player and guide on a real channel's schedule (read only), with a clock that can be
// moved (?at=2026-12-27T01:27:50Z) and changes that stay on this page: lab.change({ pendingLiveInterrupt: … }).
//   ?view=player | guide   Run: npx vite --config labs/fast-channel/vite.config.mjs
const q = new URLSearchParams(location.search);
const shift = q.get('at') ? Date.parse(q.get('at')!) - Date.now() : 0;
const real = Date.now.bind(Date); Date.now = () => real() + shift;
const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { this.muted = true; return play.call(this); }; // silent
(window as any).AudioContext = class extends AudioContext { get destination() { return this.createGain() as any; } };
// What was on screen, by the channel's clock: lab.seen
(window as any).seen = []; let last = '';
setInterval(() => {
  const v = document.querySelector('video'), t = new Date(Date.now()).toISOString().slice(11, 19);
  const now = `${document.querySelector('iframe[title="Live interruption"],iframe[src^="about:blank#live"]') ? '[live] ' : ''}${v ? '[video] ' : ''}${document.body.innerText.replace(/\s+/g, ' ').slice(0, 230)}`;
  if (now !== last) (window as any).seen.push(`${t} ${v ? v.currentTime.toFixed(1) : '-'} ${last = now}`);
}, 250);
import '../../index.css';
const id = q.get('id') || 'plajah_horror_classics';
(async () => {
  const React = await import('react'); const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  if (q.get('view') === 'guide') { const G = (await import('../../components/tv/PlajahEpgGuide')).default; root.render(React.createElement(G as any, { feeds: [], fastChannels: [], onTune: () => {} })); return; }
  const P = (await import('../../components/FastChannelPlayer')).default;
  root.render(React.createElement(P as any, { profile: { uid: id, displayName: 'Lab', liveStreamConfig: { streamUrl: 'about:blank#live', isActive: true } }, onClose: () => {} }));
})();
