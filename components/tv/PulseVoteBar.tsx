// Pulse 8.3 — thumbs up / down on the song on air. Votes teach the channel (services/pulse/taste.ts):
// the producers, influences, guest players and dares in songs people like get picked more often.
// The server rebuilds the song itself and counts the vote for its choices (routes/pulseTaste.ts).

import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../../services/backendService';
import type { PulseRemixSong } from './PulseRemixCard';

type Vote = -1 | 0 | 1;
const keyOf = (s: PulseRemixSong) => `plajah:pulseVote:${s.ticket.hourMs}:${s.ticket.index}`;

function storedVote(s: PulseRemixSong | null): Vote {
  if (!s) return 0;
  try { const v = Number(localStorage.getItem(keyOf(s))); return v === 1 || v === -1 ? v : 0; } catch { return 0; }
}

export const PulseVoteBar: React.FC<{ current: PulseRemixSong | null, onDown?: (ticket: PulseRemixSong["ticket"]) => boolean }> = ({ current, onDown }) => {
  const [user, setUser] = useState<User | null>(() => auth.currentUser);
  const [vote, setVote] = useState<Vote>(() => storedVote(current));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => onAuthStateChanged(auth, setUser), []);
  // A new song starts unvoted (or as you left it).
  useEffect(() => { setVote(storedVote(current)); setNote(null); }, [current?.ticket.hourMs, current?.ticket.index]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!current) return null;
  const signedIn = !!user && !user.isAnonymous;

  const cast = async (pressed: 1 | -1) => {
    const changing = pressed === -1 && (!signedIn || vote !== -1) && onDown?.(current.ticket);
    if (changing) setNote('Mixing into the next song.');
    if (!signedIn && changing) { setNote('Mixing into the next song. Sign in to save ratings.'); return; }
    if (!signedIn) { setNote('Sign in to Plajah to vote. Your votes shape what Pulse makes next.'); return; }
    const next: Vote = vote === pressed ? 0 : pressed; // press again to take it back
    setBusy(true); if (!changing) setNote(null);
    try {
      const token = await user!.getIdToken();
      const { hourMs, index, tasteDay } = current.ticket;
      const res = await fetch('/api/pulse/vote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ hourMs, index, vote: next, ...(tasteDay ? { tasteDay } : {}) }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) { setNote(data.error || 'Could not save your vote. Try again.'); return; }
      setVote(next);
      try { next ? localStorage.setItem(keyOf(current), String(next)) : localStorage.removeItem(keyOf(current)); } catch { /* private mode */ }
      if (next) setNote(next === 1
        ? 'Thanks. More songs like this one: Pulse learns from every vote, and you’ll hear it within a couple of days.'
        : changing ? 'Rating saved. Mixing into the next song.' : 'Got it. Pulse will make fewer songs like this one. You’ll hear the change within a couple of days.');
    } catch {
      setNote('Could not reach Plajah. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const btn = (v: 1 | -1, label: string, glyph: string) => (
    <button type="button" onClick={() => { void cast(v); }} disabled={busy} aria-pressed={vote === v} aria-label={label} title={label}
      className="h-10 w-10 rounded-full text-[18px] flex items-center justify-center transition-colors disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
      style={{
        background: vote === v ? 'linear-gradient(135deg, #8B5CF6, #FF2BD6)' : 'rgba(0,0,0,0.5)',
        border: '1px solid rgba(255,255,255,0.14)',
      }}>
      <span aria-hidden="true">{glyph}</span>
    </button>
  );

  return (
    <div className="absolute right-6 bottom-20 flex flex-col items-end gap-2 pointer-events-auto z-10 max-w-[260px]">
      <div className="flex gap-2 backdrop-blur-md rounded-full p-1" role="group" aria-label={`Rate “${current.title}”`}>
        {btn(1, 'More songs like this', '👍')}
        {btn(-1, 'Fewer like this and mix into the next song', '👎')}
      </div>
      {note && <p className="text-[11px] text-white/75 text-right leading-snug bg-black/50 rounded-lg px-2 py-1" role="status">{note}</p>}
    </div>
  );
};

export default PulseVoteBar;
