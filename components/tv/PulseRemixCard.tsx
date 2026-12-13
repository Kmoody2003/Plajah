// Pulse 8.3 — "Save to Chora". Saves the song on air to the viewer's account, while it plays and for
// PULSE_REMIX_GRACE_MS after: the full project in Chora Studio, and a track in their private Chora
// playlist "Saved from Pulse 8.3" that plays the song back at full quality from that project
// (services/pulse/savedSongs.ts). Nothing is saved as an audio file; a WAV or MP3 exists only when
// they open the project in Chora Studio and bounce one. Live, songs play lighter so every screen
// keeps up, and the card says so, gently. The countdown here is for
// the viewer; the server (routes/pulseRemix.ts) checks the window on its own clock.
//
// A TV never runs the DAW. The TV sends only which song it heard; the server rebuilds the song and
// writes the whole project (every note, drum pattern, instrument, automation lane, tempo and key) to
// the account. On a TV the card says where to open it instead of launching Chora Studio here.

import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../../services/backendService';
import { getPlatformInfo } from '../../hooks/usePlatform';
import { formatRemixCountdown, songWindow, type PulseRemixTicket } from '../../services/pulse/remix';
import { addSavedSongToChora } from '../../services/pulse/savedSongs';

export interface PulseRemixSong {
  ticket: PulseRemixTicket;
  title: string;
}

type Sent = { prodId: string; grooveId: string; alreadyClaimed: boolean; inPlaylist: boolean };

const clockTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const keyOf = (t: PulseRemixTicket) => `${t.hourMs}:${t.index}`;

/** TVs can't run Chora Studio: the project is opened on a phone, tablet or computer. */
const onTv = (): boolean => { try { return getPlatformInfo().isTV; } catch { return false; } };

/** Phones and narrow windows get the small card: a pill that opens, with a close button. */
function useCompact(): boolean {
  const query = '(max-width: 640px)';
  const [narrow, setNarrow] = useState(() => {
    try { return getPlatformInfo().isMobile || window.matchMedia(query).matches; } catch { return false; }
  });
  useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia(query); } catch { return; }
    const on = () => { try { setNarrow(getPlatformInfo().isMobile || mq.matches); } catch { setNarrow(mq.matches); } };
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

/** One claimable song: its button, its plain-language deadline and its countdown. */
const RemixRow: React.FC<{ song: PulseRemixSong; now: number; user: User | null; onAir: boolean; compact: boolean; onDismiss: () => void }> = ({ song, now, user, onAir, compact, onDismiss }) => {
  const [expanded, setExpanded] = useState(false);
  const win = useMemo(() => songWindow(song.ticket.hourMs, song.ticket.index), [song.ticket.hourMs, song.ticket.index]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [gone, setGone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  if (!win) return null;
  const closed = gone || now > win.closesAtMs;
  const left = win.closesAtMs - now;
  const signedIn = !!user && !user.isAnonymous;

  const claim = async () => {
    if (!signedIn) { setAskSignIn(true); return; }
    setBusy(true); setErr(null);
    try {
      const token = await user!.getIdToken();
      const res = await fetch('/api/pulse/remix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(song.ticket),
      });
      const data = await res.json().catch(() => ({} as any));
      if (res.status === 410) { setGone(true); return; }
      if (!res.ok) { setErr(data.error || 'Could not send it. Try again.'); return; }
      // The project is saved; the playlist entry is a pointer to it. If that write fails the song is
      // still the viewer's in Chora Studio, so say so rather than call the save failed.
      let inPlaylist = true;
      try { await addSavedSongToChora(user!, { ticket: song.ticket, title: song.title, prodId: data.prodId, grooveId: data.grooveId }); }
      catch (e) { console.warn('[pulse] playlist add failed:', e); inPlaylist = false; }
      setSent({ prodId: data.prodId, grooveId: data.grooveId, alreadyClaimed: !!data.alreadyClaimed, inPlaylist });
    } catch {
      setErr('Could not reach Plajah. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const open = () => {
    if (!sent) return;
    window.dispatchEvent(new CustomEvent('OPEN_MELOS_BEATS', { detail: { grooveId: sent.grooveId, productionId: sent.prodId } }));
  };

  const closeBtn = (
    <button type="button" onClick={onDismiss} aria-label="Hide the save card for this song"
      className="shrink-0 w-6 h-6 rounded-full grid place-items-center text-white/70 hover:text-white hover:bg-white/10 text-[14px] leading-none">
      ×
    </button>
  );

  if (sent) {
    const tv = onTv();
    if (compact && !expanded) {
      return (
        <div className="flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-md border border-white/10 pl-3 pr-1 py-1" role="status">
          <button type="button" onClick={() => setExpanded(true)} className="text-[11px] text-white/85 truncate">Saved to Chora ✓</button>
          {closeBtn}
        </div>
      );
    }
    return (
      <div className="relative rounded-xl bg-black/55 backdrop-blur-md border border-white/10 p-3 pr-8" role="status">
        <div className="absolute top-1.5 right-1.5">{closeBtn}</div>
        <p className="text-[12px] text-white/85">“{song.title}” is {sent.alreadyClaimed ? 'already ' : ''}saved to Chora: every part, note and sound. It’s yours to keep.</p>
        <p className="text-[11px] text-white/65 mt-1">{sent.inPlaylist
          ? 'Play it at full quality from your “Saved from Pulse 8.3” playlist in Chora. To make a WAV or MP3, open it in Chora Studio and bounce it.'
          : 'It’s in Chora Studio. It didn’t reach your Chora playlist this time; you can play it from the project.'}</p>
        {tv ? (
          <p className="text-[11px] text-white/65 mt-2">Open Chora Studio on your phone, tablet or computer to remix it. It’s in My Grooves.</p>
        ) : (
          <button type="button" onClick={open}
            className="mt-2 w-full rounded-lg px-3 py-1.5 text-[12px] font-semibold text-white"
            style={{ background: 'linear-gradient(90deg, #8B5CF6, #FF2BD6)' }}>
            Open in Chora Studio
          </button>
        )}
      </div>
    );
  }
  if (closed) return null;

  // Phones: a small pill (save + countdown) that opens to the full card, and a close button.
  if (compact && !expanded && !askSignIn && !err) {
    return (
      <div className="flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-md border border-white/10 pl-1 pr-1 py-1">
        <button type="button" onClick={() => { void claim(); }} disabled={busy}
          className="rounded-full px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-60 whitespace-nowrap"
          style={{ background: 'linear-gradient(90deg, #8B5CF6, #FF2BD6)' }}>
          {busy ? 'Saving…' : 'Save to Chora'}
        </button>
        <button type="button" onClick={() => setExpanded(true)} aria-label="More about saving this song"
          className="text-[11px] tabular-nums px-1.5" style={{ color: left < 120_000 ? '#FFD166' : 'rgba(255,255,255,0.8)' }}>
          {formatRemixCountdown(left)}
        </button>
        {closeBtn}
      </div>
    );
  }

  return (
    <div className="relative rounded-xl bg-black/55 backdrop-blur-md border border-white/10 p-3 pr-8">
      <div className="absolute top-1.5 right-1.5">{closeBtn}</div>
      {!onAir && <p className="text-[10px] uppercase tracking-[0.14em] text-white/45 mb-1">The song that just ended</p>}
      <button type="button" onClick={() => { void claim(); }} disabled={busy}
        className="w-full rounded-lg px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-60"
        style={{ background: 'linear-gradient(90deg, #8B5CF6, #FF2BD6)' }}
        aria-describedby={`pulse-remix-${keyOf(song.ticket)}`}>
        {busy ? 'Saving to Chora…' : onAir ? 'Save to Chora' : `Save “${song.title}” to Chora`}
      </button>
      <p id={`pulse-remix-${keyOf(song.ticket)}`} className="text-[11px] text-white/70 mt-2 leading-snug">
        This song plays once and never comes back. Save it before {clockTime(win.closesAtMs)}.
      </p>
      <p className="text-[11px] mt-1 font-semibold tabular-nums" style={{ color: left < 120_000 ? '#FFD166' : 'rgba(255,255,255,0.85)' }} aria-live="off">
        {formatRemixCountdown(left)} left to save it
      </p>
      {!compact && <p className="text-[10px] text-white/45 mt-1">Some songs play at a lighter quality live, so every screen keeps up. Like this one? Save it and hear the full-quality version from your Chora playlist, or remix it in Chora Studio, with every part as its own track.</p>}
      {askSignIn && !signedIn && <p className="text-[11px] text-white/80 mt-2" role="alert">Sign in to Plajah on this screen to save this song to Chora before the timer runs out.</p>}
      {err && <p className="text-[11px] mt-2" style={{ color: '#ff8fb8' }} role="alert">{err}</p>}
    </div>
  );
};

/** Shows the song on air and, while its grace window lasts, the one before it. Hides each one when
 *  its window closes. */
export const PulseRemixCard: React.FC<{ current: PulseRemixSong | null }> = ({ current }) => {
  const [now, setNow] = useState(() => Date.now());
  const [user, setUser] = useState<User | null>(() => auth.currentUser);
  const [previous, setPrevious] = useState<PulseRemixSong | null>(null);
  const [last, setLast] = useState<PulseRemixSong | null>(null);
  // Songs the viewer closed the card for (this screen, this session). A new song shows it again.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const compact = useCompact();

  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  // When the song changes, the one that just ended stays claimable through its grace window.
  useEffect(() => {
    if (!current) return;
    if (last && keyOf(last.ticket) !== keyOf(current.ticket)) setPrevious(last);
    setLast(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current && keyOf(current.ticket)]);

  const prevWin = useMemo(() => (previous ? songWindow(previous.ticket.hourMs, previous.ticket.index) : null), [previous]);
  const showPrev = previous && prevWin && now <= prevWin.closesAtMs;

  const rows = [current, showPrev ? previous : null].filter((s, i): s is PulseRemixSong => Boolean(s) && !hidden.has(keyOf(s!.ticket)) && (i === 0 || !compact));
  if (!rows.length) return null;
  return (
    <div className={compact
      ? 'absolute top-3 right-3 max-w-[calc(100%-1.5rem)] flex flex-col items-end gap-1.5 pointer-events-auto z-10'
      : 'absolute top-6 right-6 w-[290px] max-w-[calc(100%-3rem)] flex flex-col gap-2 pointer-events-auto z-10'}>
      {/* One keyed list, so a song keeps its "sent" state when it moves from on air to just ended. */}
      {rows.map((s) => (
        <RemixRow key={keyOf(s.ticket)} song={s} now={now} user={user} onAir={current ? keyOf(s.ticket) === keyOf(current.ticket) : false}
          compact={compact} onDismiss={() => setHidden((h) => new Set(h).add(keyOf(s.ticket)))} />
      ))}
    </div>
  );
};

export default PulseRemixCard;
