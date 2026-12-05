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

/** One claimable song: its button, its plain-language deadline and its countdown. */
const RemixRow: React.FC<{ song: PulseRemixSong; now: number; user: User | null; onAir: boolean }> = ({ song, now, user, onAir }) => {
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

  if (sent) {
    const tv = onTv();
    return (
      <div className="rounded-xl bg-black/55 backdrop-blur-md border border-white/10 p-3" role="status">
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

  return (
    <div className="rounded-xl bg-black/55 backdrop-blur-md border border-white/10 p-3">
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
      <p className="text-[10px] text-white/45 mt-1">Some songs play at a lighter quality live, so every screen keeps up. Like this one? Save it and hear the full-quality version from your Chora playlist, or remix it in Chora Studio, with every part as its own track.</p>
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

  if (!current && !showPrev) return null;
  return (
    <div className="absolute top-6 right-6 w-[290px] max-w-[calc(100%-3rem)] flex flex-col gap-2 pointer-events-auto z-10">
      {/* One keyed list, so a song keeps its "sent" state when it moves from on air to just ended. */}
      {[current, showPrev ? previous : null].map((s, i) => s && (
        <RemixRow key={keyOf(s.ticket)} song={s} now={now} user={user} onAir={i === 0} />
      ))}
    </div>
  );
};

export default PulseRemixCard;
