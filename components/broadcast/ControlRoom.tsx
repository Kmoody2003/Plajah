import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check as Tick, FastForward, Hand, ListPlus, Play, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { Button, IconButton, Input } from '../ui';
import { Desk, clock, count, effectText, fillFor, firstId, gb, headline, lastId, logText, needs, programmes, span, type Command, type Effect, type Files, type MediaItem, type Need, type Programme, type State } from '../../services/playout/controlRoom';
import AsRun from './AsRun';
import LiveFeed from './LiveFeed';
import Delivery from './Delivery';
import { AlertCard } from './OnCall';
import type { WatchApi } from '../../services/playout/watchClient';
import './controlRoom.css';

/**
 * ControlRoom — one channel on the Plajah playout server, on one screen.
 *
 * Every button says beforehand what it will do (the server works it out without doing it), every change to what is
 * on air waits three seconds in which it can be called off, and everything can be taken back. The screen can be
 * closed, frozen or offline: the channel does not depend on it.
 */

const HOURS = 4;
const MAX = Number.MAX_SAFE_INTEGER;
interface Putting { hole?: Programme; after?: string; now?: boolean; label: string }

const Thumb: React.FC<{ desk: Desk; id?: string | null; hole?: boolean }> = ({ desk, id, hole }) => {
  const [src, set] = useState('');
  useEffect(() => { let on = true; set(''); if (id) desk.thumb(id).then((s) => on && set(s), () => {}); return () => { on = false; }; }, [desk, id]);
  return <span className={`cr-thumb${hole ? ' cr-hatch' : ''}`}>{src && <img src={src} alt="" />}</span>;
};

/** What is really going out, fifteen times a second, and the light it throws on the room. */
const Screen: React.FC<{ desk: Desk; glow: React.RefObject<HTMLCanvasElement | null> }> = ({ desk, glow }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let on = true, timer = 0;
    const next = async () => {
      if (!on) return; const t = performance.now(); let wait = 66;
      if (document.hidden) wait = 1000;
      else try {
        const p = await desk.picture();
        if (p && on) { const c = ref.current?.getContext('2d'); c?.putImageData(new ImageData(p, 480, 270), 0, 0); if (ref.current) glow.current?.getContext('2d')?.drawImage(ref.current, 0, 0, 32, 18); } else wait = 300;
      } catch { wait = 1000; }
      timer = window.setTimeout(next, Math.max(8, wait - (performance.now() - t)));
    };
    next(); return () => { on = false; clearTimeout(timer); };
  }, [desk, glow]);
  return <canvas ref={ref} width={480} height={270} role="img" aria-label="The picture on air" />;
};

/** The playout disk: what is coming in, what is waiting, and what could go. */
const Stock: React.FC<{ f: Files; now: number }> = ({ f, now }) => {
  const [all, setAll] = useState(false); const full = f.disk.limit ? Math.min(1, f.disk.used / f.disk.limit) : 0; const due = f.clear.filter((c) => c.now); const could = f.clear.reduce((n, c) => n + (c.size ?? 0), 0);
  const wait = [...f.no_room.map((q) => ({ ...q, why: 'No room on the playout disk' })), ...f.queue]; const day = (t: number | null) => (t == null ? '' : t <= now ? 'on now' : `airs ${t - now > 20 * 3_600_000 ? `${new Date(t).toLocaleDateString([], { weekday: 'short' })} ` : ''}${clock(t)}`);
  return (
    <div className="cr-panel cr-stock"><div className="cr-head"><h2>Films on the playout disk</h2><span className="cr-soft cr-num">{gb(f.disk.used)} of {gb(f.disk.limit)}</span></div>
      <div className="cr-gauge" data-full={full > 0.9 ? '1' : undefined} role="img" aria-label={`${Math.round(full * 100)} percent used`}><b style={{ transform: `scaleX(${full})` }} /></div>
      {f.moving && <div className="cr-moving"><div><strong>{f.moving.title || f.moving.id}</strong><span className="cr-soft cr-num">{gb(f.moving.done)} of {gb(f.moving.size)}{f.rate ? `, ${gb(f.rate)}/s` : ''}, {day(f.moving.airs)}</span></div><div className="cr-gauge"><b data-go="1" style={{ transform: `scaleX(${f.moving.done / Math.max(1, f.moving.size)})` }} /></div></div>}
      <ul className="cr-wait">{wait.slice(0, all ? 60 : 4).map((q) => <li key={q.id}><strong>{q.title || q.id}</strong><span className={q.why ? 'cr-warn' : 'cr-soft cr-num'}>{q.why ? `${q.why[0].toUpperCase()}${q.why.slice(1)}` : [gb(q.size), day(q.airs)].filter(Boolean).join(', ')}</span></li>)}</ul>
      {wait.length > 4 && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `${wait.length - 4} more waiting`}</Button>}
      {!f.moving && !wait.length && <p className="cr-soft">Everything for the next {Math.round(f.ahead_hours)} hours is here.</p>}
      <p className="cr-soft">{f.hold ? `Nothing can be cleared: ${f.hold}.` : !f.clear.length ? 'Every film here is still needed.' : f.clearing ? `${f.clear.length} ${f.clear.length === 1 ? 'film' : 'films'} can go when room is needed, ${gb(could)}.` : `Clearing is off. ${due.length ? `It would clear ${due.map((c) => c.title || c.id).slice(0, 3).join(', ')}${due.length > 3 ? ` and ${due.length - 3} more` : ''} now` : `${f.clear.length} ${f.clear.length === 1 ? 'film' : 'films'} could go when room is needed`}, ${gb(due.length ? due.reduce((n, c) => n + (c.size ?? 0), 0) : could)}.`}</p>
    </div>);
};

const ControlRoom: React.FC<{ url: string; pairing: string; who?: string; watch?: WatchApi }> = ({ url, pairing, who, watch }) => {
  const desk = useMemo(() => new Desk(url, pairing), [url, pairing]);
  const [aired, setAired] = useState(false); const [s, setS] = useState<State | null>(null); const [lost, setLost] = useState<string | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]); const [say, setSay] = useState<Record<string, string>>({});
  const [putting, setPutting] = useState<Putting | null>(null); const [armed, setArmed] = useState<{ at: number; text: string } | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [, beat] = useState(0); const [picked, setPicked] = useState('');
  const off = useRef(0); const glow = useRef<HTMLCanvasElement>(null); const good = useRef(0);

  const pull = useCallback(async () => {
    try { const t0 = Date.now(); const x = await desk.state(); off.current = x.now - (t0 + Date.now()) / 2; good.current = Date.now(); setS(x); setLost(null); }
    catch (e: any) { if (Date.now() - good.current > 3000) setLost(/paired/.test(e?.message) ? 'key' : 'gone'); }
  }, [desk]);
  useEffect(() => { let on = true, id = 0; const go = async () => { await pull(); if (on) id = window.setTimeout(go, 500); }; go(); return () => { on = false; clearTimeout(id); }; }, [pull]);
  useEffect(() => { const id = setInterval(() => beat((n) => n + 1), 200); return () => clearInterval(id); }, []);
  useEffect(() => { const go = () => desk.media().then(setMedia, () => {}); go(); const id = setInterval(go, putting ? 3000 : 20_000); return () => clearInterval(id); }, [desk, putting]);
  useEffect(() => { if (error) { const id = setTimeout(() => setError(''), 7000); return () => clearTimeout(id); } }, [error]);

  const now = Date.now() + off.current;
  const ps = useMemo(() => (s ? programmes(s.list) : []), [s]);
  const on = ps.find((p) => p.since <= now && now < p.to) ?? null; const at = on ? ps.indexOf(on) : -1;
  const next = ps.slice(at + 1).find((p) => p.kind === 'programme') ?? null;
  const between = next ? ps.slice(at + 1, ps.indexOf(next)).reduce((n, p) => n + p.to - p.since, 0) : 0;
  const part = on?.parts.find((e) => (e.since ?? 0) <= now && now < (e.to ?? MAX));
  const onFilm = on?.kind === 'programme' ? on.title : undefined; const held = on?.kind === 'held'; const holds = ps.find((p) => p.kind === 'held'); const willHold = !!holds;
  // Films put into a hole leave the schedule as it was: then there is nothing to go back to.
  const away = !!s && !s.settled && !willHold && (!!on?.extra || ps.some((p) => p.to > now && p.kind === 'programme' && !p.extra && Math.abs(p.late) > 1500));
  const skip: Command = { do: 'go', to: next ? firstId(next) : undefined }; const hold: Command = { do: 'hold', after: on ? lastId(on) : undefined };

  // What each button would do, always there to read. Asked again when anything changes, and as time passes.
  const asked = `${s?.rev}|${on?.key}|${next?.key}|${willHold}|${Math.floor(now / 15_000)}`;
  useEffect(() => {
    if (!s || lost) return; let live = true;
    const put = (k: string, c: Command, title?: string) => desk.tryOut(c).then((e) => live && setSay((x) => ({ ...x, [k]: effectText(e, title) })), (e) => live && setSay((x) => ({ ...x, [k]: e.message })));
    put('skip', skip); if (willHold) put('hold', { do: 'release' }); else put('hold', hold, onFilm); if (away) put('back', { do: 'rejoin' });
    return () => { live = false; };
  }, [asked, desk]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = useCallback(async (c: Command, title?: string) => {
    if (busy) return false; setBusy(true); setError('');
    try { const e = await desk.run({ ...c, rev: s?.rev, by: who }); if (e.at - (Date.now() + off.current) > 1500) setArmed({ at: e.at, text: effectText(e, title) }); else if (c.do === 'undo') setArmed(null); await pull(); return true; }
    catch (e: any) { setError(e?.message || 'The playout server did not answer. Nothing was changed.'); await pull(); return false; } finally { setBusy(false); }
  }, [busy, desk, pull, s?.rev, who]);
  useEffect(() => { if (armed && now > armed.at) setArmed(null); });

  const doSkip = () => run(skip); const doHold = () => (willHold ? run({ do: 'release' }) : run(hold, onFilm)); const doUndo = () => run({ do: 'undo' });
  const openInsert = () => setPutting(on && on.kind === 'programme' ? { after: lastId(on), label: on.title } : { now: true, hole: on ?? undefined, label: '' });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'Escape') { if (putting) setPutting(null); else if (armed) doUndo(); return; }
      if (putting || !s || lost) return; const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (s.undo) doUndo(); } else if (e.ctrlKey || e.metaKey) return;
      else if (armed) return; else if (k === 's') doSkip(); else if (k === 'h') doHold(); else if (k === 'i') openInsert();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });

  if (!s) return (
    <div className="cr"><div className="cr-lost">
      <span className="cr-eyebrow">Control room</span>
      <h2>{lost === 'key' ? 'This screen is not paired' : lost ? 'No playout server here yet' : 'Finding the channel'}</h2>
      {lost && <p className="cr-soft">{lost === 'key' ? 'The channel is protected by a pairing key, and this screen has a different one.' : 'Start the channel on this computer. This screen connects by itself as soon as it is there.'}</p>}
    </div></div>);

  const list = needs(s, ps), head = headline(s, ps, list); const first = list.find((n) => n.level !== 'watch'); const team = s.screen === false ? s.feed?.encoders ?? [] : s.players.map((p) => p.up && p.ready); const both = team.length > 0 && team.every(Boolean); const word = s.screen === false ? 'encoder' : 'player';
  const fix = (n: Need) => {
    if (n.fix === 'release') return void run({ do: 'release' }); const p = n.about; const i = p ? ps.indexOf(p) : -1; const before = ps.slice(0, Math.max(0, i)).reverse().find((x) => x.kind === 'programme');
    if (!p || p.since <= now || !before) setPutting({ now: true, hole: p, label: '' }); else setPutting({ after: lastId(before), hole: p, label: before.title });
  };
  const left = on ? on.to - now : 0; const progress = on && on.to < MAX ? Math.min(1, Math.max(0, (now - on.since) / (on.to - on.since))) : 0;
  const nextBreak = on?.kind === 'programme' ? on.parts.find((e) => !e.id && (e.since ?? 0) > now) : undefined; const inBreak = on?.kind === 'programme' && part && !part.id;
  const t0 = now - 12 * 60_000, wide = HOURS * 3_600_000, x = (ms: number) => `${((Math.min(ms, t0 + wide * 1.02) - t0) / wide) * 100}%`;
  const ticks = Array.from({ length: HOURS * 2 + 1 }, (_, i) => Math.ceil(t0 / 1_800_000) * 1_800_000 + i * 1_800_000).filter((t) => t < t0 + wide * 0.94);
  const coming = ps.filter((p) => p.to > now && p.kind !== 'break'); const lines = s.log.map((l) => ({ l, t: logText(l) })).filter((v) => v.t).slice(0, 40);
  const db = s.peak > 0 ? Math.max(0, Math.min(1, 1 + (20 * Math.log10(s.peak)) / 48)) : 0;
  const late = part?.id ? part.late : 0;

  return (
    <div className="cr" data-lost={lost ? '1' : undefined}>
      <div className="cr-glow" aria-hidden="true"><canvas ref={glow} width={32} height={18} /></div>
      <div className="cr-in">
        <header className="cr-top">
          <div><span className="cr-eyebrow">Control room</span><h1>{s.name || 'Channel'}</h1></div>
          <div className="cr-side"><div className="cr-clock cr-num">{clock(now, true)}</div>
            <span className="cr-health cr-soft"><i className="cr-dot" data-t={both ? undefined : 'act'} />{both ? `Two ${word}s in step` : s.screen === false && !s.feed?.on ? 'The live feed is off' : `One ${word} on air, one restarting`}</span></div>
        </header>

        <section className="cr-say" data-t={lost ? 'act' : head.tone} aria-live="polite">
          <i className="cr-dot" data-t={lost ? 'act' : head.tone === 'good' ? undefined : head.tone} />
          <div><h2>{lost ? 'This screen lost touch with the server' : head.text}</h2><p className="cr-soft">{lost ? 'The channel does not depend on it. It reconnects by itself.' : head.sub}</p></div>
          {!lost && first?.fix && <Button variant={first.fix === 'fill' ? 'accent' : 'secondary'} icon={first.fix === 'fill' ? <Sparkles /> : undefined} onClick={() => fix(first)}>{first.fix === 'fill' ? 'Fill it' : first.fix === 'release' ? 'Let it go on' : 'Choose another'}</Button>}
        </section>

        <section className="cr-hero">
          <div className="cr-screen">
            <Screen desk={desk} glow={glow} /><div className="cr-shade" />
            <span className="cr-live" data-s={s.showing}><i />{s.showing === 'slate' ? 'Slate' : s.showing === 'filler' ? 'Filler on air' : 'On air'}</span>
            {s.sound && <div className="cr-meter" role="img" aria-label="Sound level"><span style={{ '--off': `${(1 - db) * 100}%` } as React.CSSProperties} /></div>}
            <div className="cr-now">
              <h2>{held ? 'Held' : onFilm ?? 'Filler'}</h2>
              <div className="cr-left cr-num">{on && on.to < MAX ? count(left) : clock(now)}</div>
              <small>{held ? 'Filler plays until you let it go on' : inBreak ? `In a break, back in ${count((part.to ?? 0) - now)}` : nextBreak ? `Break in ${count((nextBreak.since ?? 0) - now)}` : on?.kind === 'hole' ? (on.title === 'Nothing planned' ? 'Nothing is planned here' : `In place of ${on.title}`) : on?.extra ? 'Put in by hand' : 'Runs to its end'}{late > 1500 ? ` · ${span(late)} late` : late < -1500 ? ` · ${span(-late)} early` : ''}</small>
              <small>{on && on.to < MAX ? `left, ends ${clock(on.to)}` : ''}</small>
              <div className="cr-bar"><b style={{ transform: `scaleX(${progress})` }} />{on && on.to < MAX && on.parts.filter((e) => !e.id).map((e) => <u key={e.key} style={{ left: `${((e.since! - on.since) / (on.to - on.since)) * 100}%`, width: `${((e.to! - e.since!) / (on.to - on.since)) * 100}%` }} />)}</div>
            </div>
            {armed && <div className="cr-arm" role="alertdialog" aria-label="About to change what is on air"><strong className="cr-num">{Math.max(0, Math.ceil((armed.at - now) / 1000))}</strong><p>{armed.text}</p><Button size="lg" variant="secondary" autoFocus onClick={doUndo}>Call it off</Button></div>}
          </div>

          <div className="cr-desk">
            <div className="cr-next"><Thumb desk={desk} id={next?.thumb} />
              <div><b>Next{next ? <span className="cr-num"> in {count(next.since - now)}</span> : ''}</b><h3>{next?.title ?? (holds ? 'Held' : 'Nothing else is planned')}</h3><p className="cr-soft">{!next && holds && !held ? `From ${clock(holds.since)}, filler plays until you let it go on.` : ''}{next ? `${clock(next.since)}, ${next.to < MAX ? span(next.to - next.since) : ''}${next.trouble ? '' : next.waiting ? ', being checked' : ', checked and ready'}${between > 5000 ? `. ${span(between)} of filler before it` : ''}` : ''}{next?.trouble && <span className="cr-warn">, does not play</span>}</p></div></div>
            <div className="cr-acts">
              <button className="cr-act" onClick={doSkip} disabled={busy || !!armed || !next}><i><FastForward size={22} /></i><div><strong>{held ? 'Start the next one now' : 'Skip to the next one'}</strong><span className="cr-soft">{next ? say.skip : willHold && !held ? 'It holds after this one.' : 'There is nothing to skip to.'}</span></div><kbd>S</kbd></button>
              <button className="cr-act" data-go={willHold ? '1' : undefined} onClick={doHold} disabled={busy || !!armed}><i>{willHold ? <Play size={22} /> : <Hand size={22} />}</i><div><strong>{held ? 'Let it go on' : willHold ? 'Do not hold after all' : onFilm ? 'Hold after this one' : 'Hold here'}</strong><span className="cr-soft">{say.hold}</span></div><kbd>H</kbd></button>
              <button className="cr-act" onClick={openInsert} disabled={busy || !!armed}><i><ListPlus size={22} /></i><div><strong>Put something in</strong><span className="cr-soft">Next, right now, or into a hole. You see what it moves before it goes in.</span></div><kbd>I</kbd></button>
            </div>
          </div>
        </section>

        {(s.undo || away) && <div className="cr-undo">
          {s.undo && <><Button size="sm" variant="secondary" icon={<Undo2 />} disabled={busy} onClick={doUndo}>Undo</Button><p className="cr-soft">Last change: {({ go: 'skipped to', insert: 'put in', drop: 'took out', hold: 'hold after', release: 'let it go on', rejoin: 'back to the schedule' } as Record<string, string>)[s.undo.do] ?? s.undo.do} {['release', 'rejoin'].includes(s.undo.do) ? '' : s.undo.title}</p></>}
          {away && <><p className="cr-soft" style={{ textAlign: 'right' }}>{say.back}</p><Button size="sm" variant="secondary" disabled={busy || !!armed} onClick={() => run({ do: 'rejoin' })}>Back to the schedule</Button></>}
        </div>}

        <section className="cr-river" aria-label="The next hours">
          <div className="cr-head"><h2>The next {HOURS} hours</h2>{list.filter((n) => n.level !== 'watch').length > 1 && <span className="cr-warn">{list.filter((n) => n.level !== 'watch').length} things to look at</span>}</div>
          <div className="cr-flow">
            {ticks.map((t) => <span key={t} className="cr-tick cr-soft cr-num" style={{ left: x(t) }}>{clock(t)}</span>)}
            {ps.filter((p) => p.kind !== 'break' && p.to > t0 && p.since < t0 + wide).map((p) => { const a = Math.max(p.since, t0 - 60_000), w = Math.min(p.to, t0 + wide * 1.02) - a; return (
              <button key={p.key} className={`cr-block${p.kind !== 'programme' ? ' cr-hatch' : ''}`} data-kind={p.kind} data-on={p === on ? '1' : undefined} data-bad={p.trouble ? '1' : undefined} data-extra={p.extra ? '1' : undefined} style={{ left: x(a), width: `calc(${(w / wide) * 100}% - 3px)` }}
                onClick={() => (p.to <= now ? undefined : p.kind === 'hole' ? fix({ about: p } as Need) : (setPicked(p.key), document.getElementById(`cr-${p.key}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })))} aria-label={`${p.title}, ${clock(p.since)}`} title={`${p.title}, ${clock(p.since)}`}>
                {p.kind === 'programme' && <Thumb desk={desk} id={p.thumb} />}{p.kind === 'programme' && p.parts.filter((e) => !e.id).map((e) => <u key={e.key} style={{ left: `${((e.since! - a) / w) * 100}%`, width: `${Math.max(0.6, ((e.to! - e.since!) / w) * 100)}%` }} />)}
                {w / wide > 0.045 && <em>{p.kind === 'hole' ? (p.to > now ? 'Fill this hole' : 'Filler') : p.title}</em>}</button>); })}
            <span className="cr-needle" style={{ left: x(now) }} />
          </div>
        </section>

        <section className="cr-two">
          <div className="cr-panel"><div className="cr-head"><h2>Coming up</h2></div>
            {coming.map((p) => { const mine = p === on; const id = firstId(p); return (
              <div key={p.key} id={`cr-${p.key}`} className="cr-row" data-on={mine ? '1' : undefined} data-hole={p.kind === 'hole' ? '1' : undefined} style={picked === p.key ? { boxShadow: 'inset 3px 0 0 var(--pj-orange)' } : undefined}>
                <time className="cr-num">{mine ? 'On air' : clock(p.since)}</time><Thumb desk={desk} id={p.thumb} hole={p.kind !== 'programme'} />
                <div><h3>{p.kind === 'hole' ? 'Hole' : p.title}</h3><p className="cr-soft">{p.to < MAX ? span(p.to - p.since) : 'Until you let it go on'}{p.parts.length > 1 ? `, ${p.parts.filter((e) => !e.id).length} breaks` : ''}{p.extra ? ', put in by hand' : ''}{p.late > 1500 ? `, ${span(p.late)} late` : p.late < -1500 ? `, ${span(-p.late)} early` : ''}{p.kind === 'hole' && p.title !== 'Nothing planned' ? `, ${p.title} has no file` : ''}{p.coming ? ', on its way from storage' : ''}{p.trouble && <span className="cr-warn">{p.trouble.check === 'missing' ? ', file missing' : p.trouble.check === 'broken' ? ', file does not play' : ', file ends early'}</span>}</p></div>
                <div className="cr-tools">
                  {p.kind === 'hole' && <Button size="sm" variant="accent" icon={<Sparkles />} onClick={() => fix({ about: p } as Need)}>Fill</Button>}
                  {p.kind === 'programme' && !mine && <><IconButton size="sm" variant="ghost" aria-label={`Play ${p.title} now`} title="Play now" disabled={busy || !!armed} onClick={() => run({ do: 'go', to: id })}><Play /></IconButton><IconButton size="sm" variant="ghost" aria-label={`Put something in after ${p.title}`} title="Put something in after this" onClick={() => setPutting({ after: lastId(p), label: p.title })}><ListPlus /></IconButton><IconButton size="sm" variant="ghost" aria-label={`Take out ${p.title}`} title="Take out" disabled={busy} onClick={() => run({ do: 'drop', ids: p.parts.flatMap((e) => (e.id ? [e.id] : [])) })}><Trash2 /></IconButton></>}
                </div>
              </div>); })}
          </div>
          <div className="cr-stack">{s.feed && <LiveFeed desk={desk} feed={s.feed} now={now} who={who} onDone={pull} />}{s.feed && <Delivery desk={desk} feed={s.feed} who={who} onDone={pull} />}
          {s.files && !s.files.broken && s.files.disk && <Stock f={s.files} now={now} />}
          {watch && <AlertCard api={watch} bell={s.bell} kind="tv" name={s.name} onBell={desk.bell} />}
          <div className="cr-panel"><div className="cr-head"><h2>What happened</h2><Button size="sm" variant="ghost" onClick={() => setAired(true)}>What aired</Button></div>
            <ul className="cr-log">{lines.map(({ l, t }, i) => <li key={`${l.utc_ms}-${i}`}><span className="cr-soft cr-num">{clock(l.utc_ms)}</span><i data-t={t!.tone} /><span>{t!.text}</span></li>)}</ul></div></div>
        </section>
      </div>
      {aired && <AsRun desk={desk} name={s.name} onClose={() => setAired(false)} />}
      {putting && <Insert desk={desk} media={media} at={putting} ps={ps} canNow={!putting.hole || putting.hole === on} onClose={() => setPutting(null)} onPut={async (c) => { if (await run(c)) setPutting(null); }} busy={busy} />}
      {error && <div className="cr-toast" role="alert">{error}</div>}
    </div>
  );
};

const Insert: React.FC<{ desk: Desk; media: MediaItem[]; at: Putting; ps: Programme[]; canNow: boolean; busy: boolean; onClose: () => void; onPut: (c: Command) => void }> = ({ desk, media, at, ps, canNow, busy, onClose, onPut }) => {
  const [q, setQ] = useState(''); const [pick, setPick] = useState<string[]>([]); const [now, setNow] = useState(!at.after); const [text, setText] = useState(''); const [ok, setOk] = useState(false); const [lead, setLead] = useState<string[]>([]);
  const room = at.hole ? at.hole.to - Math.max(at.hole.since, Date.now()) : 0; const box = useRef<HTMLDivElement>(null);
  const today = useMemo(() => new Set(ps.filter((p) => p.kind === 'programme').map((p) => p.title)), [ps]);
  const cmd = useMemo<Command | null>(() => (pick.length ? { do: 'insert', media: pick, ...(now ? { now: true } : { after: at.after }) } : null), [pick, now, at.after]);
  useEffect(() => { let on = true; setOk(false); setText(cmd ? 'Working it out' : ''); if (cmd) desk.tryOut(cmd).then((e: Effect) => { if (on) { setText(effectText(e)); setOk(true); } }, (e) => on && setText(e.message)); return () => { on = false; }; }, [cmd, desk]);
  useEffect(() => { box.current?.querySelector('input')?.focus(); }, []);
  const away = pick.filter((id) => media.find((m) => m.id === id)?.check === 'stored');
  const total = pick.reduce((n, id) => n + (media.find((m) => m.id === id)?.seconds ?? 0) * 1000, 0); const fits = room > 0 && room < MAX / 2;
  const rows = useMemo(() => { const w = q.trim().toLowerCase(); const r = media.filter((m) => !w || m.title.toLowerCase().includes(w)); return fits ? [...r].sort((a, b) => { const f = (m: MediaItem) => (lead.includes(m.id) ? lead.indexOf(m.id) - 100 : (m.seconds ?? 0) * 1000 <= room ? 0 : 1); return f(a) - f(b) || (b.seconds ?? 0) - (a.seconds ?? 0); }) : r; }, [media, q, fits, lead, Math.round(room / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  return (<>
    <div className="cr-veil" onClick={onClose} />
    <div className="cr-sheet" role="dialog" aria-modal="true" aria-label="Put something in" ref={box}>
      <header><div><h2>{fits ? `Fill ${span(room)}` : 'Put something in'}</h2><p className="cr-soft">{now ? 'It breaks in, and what it interrupts carries on afterwards.' : `After ${at.label}.`}</p></div><IconButton variant="ghost" aria-label="Close" onClick={onClose}><X /></IconButton></header>
      <div className="cr-how">
        <div className="cr-chips">
          {at.after && canNow && <><button className={`pj-chip${!now ? ' pj-chip--selected' : ''}`} aria-pressed={!now} onClick={() => setNow(false)}>After this one</button><button className={`pj-chip${now ? ' pj-chip--selected' : ''}`} aria-pressed={now} onClick={() => setNow(true)}>Right now</button></>}
          {fits && <button className="pj-chip pj-chip--brand" onClick={() => { const ids = fillFor(room, media, today).map((m) => m.id); setPick(ids); setLead(ids); setQ(''); box.current?.querySelector('.cr-films')?.scrollTo(0, 0); if (!ids.length) setText('Nothing in the library is short enough for this hole.'); }}><Sparkles size={14} />Choose for me</button>}
        </div>
        <Input placeholder="Search the library" aria-label="Search the library" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="cr-films">{rows.map((m) => { const n = pick.indexOf(m.id); const bad = m.check === 'missing' || m.check === 'broken'; return (
        <button key={m.id} className="cr-film" aria-pressed={n >= 0} disabled={bad || !m.seconds} onClick={() => setPick((p) => (n >= 0 ? p.filter((i) => i !== m.id) : [...p, m.id]))}>
          <b>{n >= 0 ? (pick.length > 1 ? n + 1 : <Tick size={14} />) : ''}</b><Thumb desk={desk} id={m.thumb} /><span><strong>{m.title}</strong><span className="cr-soft" style={{ display: 'block', fontSize: 13 }}>{bad ? 'Does not play' : m.check === 'stored' ? `In storage${today.has(m.title) ? ', already on today' : ''}` : today.has(m.title) ? 'Already on today' : ''}</span></span><span className="cr-soft cr-num">{m.seconds ? count(m.seconds * 1000) : ''}</span></button>); })}
        {!rows.length && <p className="cr-soft" style={{ padding: 20 }}>Nothing in this channel's library is called that.</p>}</div>
      <footer><p aria-live="polite">{text || (fits ? 'Choose one or more, or let the server choose what fits best.' : 'Choose one or more. They play in the order you pick them.')}{fits && pick.length > 0 && ok ? (total > room ? '' : room - total < 5000 ? ' The hole is full.' : ` ${span(room - total)} of the hole ${room - total < 90_000 ? 'is' : 'are'} left.`) : ''}</p>
        {away.length > 0 && now ? <Button variant="primary" size="lg" fullWidth disabled={busy} onClick={() => desk.fetch(away).then(() => { setPick([]); setText('Bringing it in. You can put it on as soon as it is here.'); }, (e) => setText(e.message))}>Bring it in first</Button> :
        <Button variant="primary" size="lg" fullWidth disabled={!ok || busy} loading={busy} onClick={() => cmd && onPut(cmd)}>{pick.length > 1 ? `Put in ${pick.length}, ${span(total)}` : 'Put it in'}</Button>}</footer>
    </div></>);
};

export default ControlRoom;
