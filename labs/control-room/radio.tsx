// A design, not a product: what the radio control room could look like. Every song, name and number in it is made up,
// and nothing here is connected to a station.
import '../../index.css';
import '../../components/broadcast/controlRoom.css';
import './radio.css';
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AudioLines, Disc3, Film, FastForward, Hand, Mic, MicVocal, Play, Phone, ListPlus, Square } from 'lucide-react';
if (new URLSearchParams(location.search).has('light')) { document.documentElement.classList.add('theme-light'); document.body.style.background = 'var(--bg-color)'; }

type Kind = 'song' | 'talk' | 'ad' | 'ident' | 'news';
interface Item { id: string; kind: Kind; title: string; by: string; len: number; intro?: number; end?: 'cold' | 'fade'; note?: string }
const COLOR: Record<Kind, string> = { song: '#B45CFF', talk: '#FF8C00', ad: '#FFC83D', ident: '#2BD9E8', news: '#7CC8FF' };
const WORD: Record<Kind, string> = { song: 'Music', talk: 'Talk', ad: 'Adverts', ident: 'Station ID', news: 'News' };
const HOUR: Item[] = [
  { id: 'a', kind: 'ident', title: 'Top of the hour ID', by: 'Station voice', len: 12 },
  { id: 'b', kind: 'news', title: 'News at the hour', by: 'Newsroom', len: 178 },
  { id: 'c', kind: 'song', title: 'Paper Lanterns', by: 'The Harbor Lights', len: 224, intro: 14, end: 'fade' },
  { id: 'd', kind: 'song', title: 'Riverside Drive', by: 'Odessa Vale', len: 251, intro: 9, end: 'cold' },
  { id: 'e', kind: 'talk', title: 'Welcome, weather', by: 'Voice track, recorded 4:12 PM', len: 48 },
  { id: 'f', kind: 'song', title: 'Slow Weather', by: 'June Calloway', len: 268, intro: 21, end: 'fade' },
  { id: 'g', kind: 'ad', title: 'Break one', by: '4 spots, 2 min', len: 120 },
  { id: 'h', kind: 'ident', title: 'Sweeper', by: 'Station voice', len: 8 },
  { id: 'i', kind: 'song', title: 'Copper Sky', by: 'Mercer & Dunn', len: 236, intro: 17, end: 'fade' },
  { id: 'j', kind: 'song', title: 'Second Avenue', by: 'Tallulah Reese', len: 212, intro: 6, end: 'cold', note: 'Request from line 2' },
  { id: 'k', kind: 'talk', title: 'Caller of the hour', by: 'Live', len: 150 },
  { id: 'l', kind: 'song', title: 'Glass Houses', by: 'North Pier', len: 243, intro: 12, end: 'fade' },
  { id: 'm', kind: 'ad', title: 'Break two', by: '5 spots, 2 min 30 s', len: 150 },
  { id: 'n', kind: 'song', title: 'Almost Morning', by: 'Ira Winslow', len: 262, intro: 25, end: 'fade' },
  { id: 'o', kind: 'song', title: 'Small Hours', by: 'The Harbor Lights', len: 239, intro: 11, end: 'fade', note: 'Same artist 38 min ago' },
  { id: 'p', kind: 'talk', title: 'What is next', by: 'Empty voice track', len: 40, note: 'Nobody has recorded this yet' },
  { id: 'q', kind: 'song', title: 'Long Way Down', by: 'Odessa Vale', len: 286, intro: 19, end: 'fade' },
  { id: 'r', kind: 'ad', title: 'Break three', by: '4 spots, 2 min', len: 120 },
  { id: 's', kind: 'song', title: 'Violet Hour', by: 'Cass Merriday', len: 233, intro: 8, end: 'cold' },
];
const CARTS: Array<[string, string, number]> = [['Station ID', '#2BD9E8', 6], ['Sweeper 1', '#2BD9E8', 4], ['Sweeper 2', '#2BD9E8', 5], ['Applause', '#FF8C00', 7], ['Rimshot', '#FF8C00', 2], ['Phone ring', '#FF8C00', 3], ['Weather bed', '#B45CFF', 60], ['Contest bed', '#B45CFF', 45], ['Traffic open', '#7CC8FF', 5], ['Legal ID', '#FFC83D', 8], ['Laugh', '#FF8C00', 3], ['Emergency loop', '#ff5a5a', 120]];
const mmss = (s: number) => { const x = Math.max(0, Math.ceil(s)); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
// The same made-up shape every time for the same song.
const wave = (seed: string, n: number) => { let h = 7; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return Array.from({ length: n }, (_, i) => { h = (h * 1664525 + 1013904223) >>> 0; const t = i / n; return Math.min(1, (0.35 + 0.65 * Math.abs(Math.sin(t * 19 + (h % 7) * 0.12))) * (0.55 + (h % 100) / 220) * Math.min(1, t * 9 + 0.18) * Math.min(1, (1 - t) * 10 + 0.05)); }); };

const Wave: React.FC<{ id: string; at?: number; n?: number; color?: string }> = ({ id, at = 0, n = 110, color = '#fff' }) => { const w = useMemo(() => wave(id, n), [id, n]); return (
  <svg className="rr-wave" viewBox={`0 0 ${n * 4} 100`} preserveAspectRatio="none" aria-hidden="true">{w.map((v, i) => <rect key={i} x={i * 4} width={2.4} y={50 - v * 48} height={v * 96} rx={1.2} fill={color} opacity={i / n < at ? 1 : 0.34} />)}</svg>); };

const Room: React.FC = () => {
  const starts = useMemo(() => { let t = 0; return HOUR.map((i) => { const s = t; t += i.len; return s; }); }, []); const total = starts[starts.length - 1] + HOUR[HOUR.length - 1].len;
  const [t, setT] = useState(starts[8] + 6); const [mic, setMic] = useState(false); const [auto, setAuto] = useState(true); const [cart, setCart] = useState<Record<string, number>>({});
  useEffect(() => { const i = setInterval(() => { setT((x) => (x + 0.1) % total); setCart((c) => Object.fromEntries(Object.entries(c).filter(([, e]) => e > Date.now()))); }, 100); return () => clearInterval(i); }, [total]);
  const k = Math.max(0, starts.findIndex((s, i) => t >= s && t < s + HOUR[i].len)); const on = HOUR[k], next = HOUR[(k + 1) % HOUR.length], pos = t - starts[k], left = on.len - pos; const talk = on.intro && pos < on.intro ? on.intro - pos : 0;
  const R = 150, ring = 2 * Math.PI * R; const now = new Date(); const at = (s: number) => new Date(now.getTime() + (s - t) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const level = 0.62 + 0.2 * Math.abs(Math.sin(t * 5.1)) + (mic ? 0.06 : 0);
  return (
    <div className="cr rr"><div className="cr-in">
      <p className="rr-note">Design with made-up songs and numbers. Not connected to a station yet.</p>
      <header className="cr-top"><div><span className="cr-eyebrow">Radio control room</span><h1>Evening Drive</h1></div>
        <div className="cr-side"><div className="cr-clock cr-num">{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</div><span className="cr-health cr-soft"><i className="cr-dot" />Transmitter and stream both heard</span></div></header>

      <section className="cr-say" data-t="act"><i className="cr-dot" data-t="act" /><div><h2>One voice track is empty, at {at(starts[15])}</h2><p className="cr-soft">Record it now, or the two songs run together without it.</p></div><button className="rr-btn rr-hot"><Mic size={18} />Record it</button></section>

      <section className="rr-hero">
        <div className="rr-air">
          <span className="cr-live"><i />On air</span>
          <div className="rr-title"><h2>{on.title}</h2><p>{on.by}</p></div>
          <Wave id={on.id} at={pos / on.len} />
          <div className="rr-times"><div data-hot={talk ? '1' : undefined}><strong className="cr-num">{talk ? mmss(talk) : on.end === 'cold' ? 'Cold' : 'Fades'}</strong><small>{talk ? 'until the singing starts' : 'how it ends'}</small></div>
            <div className="rr-right"><strong className="cr-num">{mmss(left)}</strong><small>left, ends {at(starts[k] + on.len)}</small></div></div>
          <div className="cr-meter" role="img" aria-label="Sound level"><span style={{ '--off': `${(1 - level) * 100}%` } as React.CSSProperties} /></div>
        </div>

        <div className="rr-dial" role="img" aria-label="This hour, piece by piece">
          <svg viewBox="0 0 360 360"><g transform="rotate(-90 180 180)">{HOUR.map((i, n) => { const a = (starts[n] / total) * ring, w = (i.len / total) * ring; return <circle key={i.id} cx={180} cy={180} r={R} fill="none" stroke={COLOR[i.kind]} strokeWidth={n === k ? 40 : 26} opacity={starts[n] + i.len < t ? 0.28 : 1} strokeDasharray={`${Math.max(1, w - 3)} ${ring}`} strokeDashoffset={-a} />; })}
            <line x1={180 + R - 32} x2={180 + R + 28} y1={180} y2={180} stroke="var(--text-primary)" strokeWidth={3} strokeLinecap="round" transform={`rotate(${(t / total) * 360} 180 180)`} /></g></svg>
          <div className="rr-mid"><small className="cr-soft">The hour ends</small><strong className="cr-num">{total > 3600 ? `${mmss(total - 3600)} over` : total < 3600 ? `${mmss(3600 - total)} short` : 'on time'}</strong><button className="rr-btn">Make it fit</button></div>
          <div className="rr-key">{(Object.keys(COLOR) as Kind[]).map((c) => <span key={c}><i style={{ background: COLOR[c] }} />{WORD[c]}</span>)}</div>
        </div>
      </section>

      <section className="rr-desk">
        <button className="rr-mic" aria-pressed={mic} onClick={() => setMic(!mic)}><Mic size={30} /><strong>{mic ? 'Microphone is live' : 'Talk'}</strong><span>{mic ? 'Music is ducked. Press to close.' : 'Music dips under your voice'}</span></button>
        <button className="cr-act" onClick={() => setT(starts[(k + 1) % HOUR.length])}><i><FastForward size={22} /></i><div><strong>Next now</strong><span className="cr-soft">Blends into {next.title}</span></div></button>
        <button className="cr-act" data-go={auto ? undefined : '1'} onClick={() => setAuto(!auto)}><i>{auto ? <Hand size={22} /> : <Play size={22} />}</i><div><strong>{auto ? 'Take over' : 'Give it back'}</strong><span className="cr-soft">{auto ? 'It waits for you after each piece' : 'It runs itself again'}</span></div></button>
        <button className="cr-act"><i><Phone size={22} /></i><div><strong>Callers</strong><span className="cr-soft">Line 2 is waiting, 1 min 20 s</span></div></button>
      </section>

      <section className="rr-studio" aria-label="From your Plajah studio">
        {([[MicVocal, 'Record a spot', 'Straight into Instant sounds', '#FF8C00', ''], [AudioLines, 'Night Ferry, rough mix', 'Chora project, ready to preview live', '#B45CFF', 'Finished mix stands by'], [Film, 'Clip: council meeting', '0:42, sound to air, picture to the stream', '#7CC8FF', ''], [Disc3, 'DJ Sol is ready', 'Decks connected, 124 beats a minute', '#FF2BD6', 'On at 2:00']] as const).map(([I, a, b, c, d]) =>
          <button key={a} style={{ '--c': c } as React.CSSProperties}><I size={22} /><div><strong>{a}</strong><span>{b}</span>{d && <em>{d}</em>}</div></button>)}
      </section>

      <section className="cr-river rr-blend"><div className="cr-head"><h2>How the next one comes in</h2><span className="cr-soft">Drag to change it, or leave it to the station</span></div>
        <div className="rr-seg"><div className="rr-a"><Wave id={on.id} n={70} at={1} color={COLOR[on.kind]} /><b>{on.title}</b></div><div className="rr-b"><Wave id={next.id} n={70} at={1} color={COLOR[next.kind]} /><b>{next.title}</b></div><u /></div></section>

      <section className="cr-two">
        <div className="cr-panel"><div className="cr-head"><h2>Coming up</h2><button className="rr-btn"><ListPlus size={16} />Put something in</button></div>
          {HOUR.slice(k, k + 9).map((i, n) => <div key={i.id} className="cr-row rr-row" data-on={n === 0 ? '1' : undefined} data-hole={i.by.startsWith('Empty') ? '1' : undefined}><time className="cr-num">{n === 0 ? 'On air' : at(starts[k + n])}</time><i className="rr-kind" style={{ background: COLOR[i.kind] }} title={WORD[i.kind]} />
            <div><h3>{i.title}</h3><p className="cr-soft">{i.by}{i.intro ? `, ${i.intro} s to talk over` : ''}{i.end === 'cold' ? ', ends cold' : ''}</p>{i.note && <p className="cr-warn">{i.note}</p>}</div><span className="cr-num cr-soft">{mmss(i.len)}</span></div>)}</div>
        <div className="rr-stack">
          <div className="cr-panel rr-pad"><div className="cr-head"><h2>Instant sounds</h2></div><div className="rr-carts">{CARTS.map(([name, c, s]) => { const e = cart[name]; return <button key={name} data-on={e ? '1' : undefined} style={{ '--c': c } as React.CSSProperties} onClick={() => setCart((x) => { const y = { ...x }; if (y[name]) delete y[name]; else y[name] = Date.now() + s * 1000; return y; })}><strong>{name}</strong><span className="cr-num">{e ? <><Square size={11} /> {mmss((e - Date.now()) / 1000)}</> : mmss(s)}</span></button>; })}</div></div>
          <div className="cr-panel rr-pad"><div className="cr-head"><h2>What listeners hear</h2></div>
            {[['Sent from here', 0, 'Reference'], ['Web stream', 0.35, '11 s behind, matches'], ['FM, by tuner', 0.7, '3 s behind, matches']].map(([n, s, w]) => <div key={n as string} className="rr-ear"><i className="cr-dot" /><strong>{n}</strong><Wave id={on.id + 'x'} n={46} at={(pos / on.len + (s as number) * 0) % 1} color="var(--text-primary)" /><span className="cr-soft">{w}</span></div>)}
            <p className="cr-soft rr-foot">Recorded all day. Any advert can be played back as proof.</p></div>
        </div>
      </section>
    </div></div>);
};
createRoot(document.getElementById('root')!).render(<Room />);
