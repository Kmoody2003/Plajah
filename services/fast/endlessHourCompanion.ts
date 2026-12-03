// The Endless Hour companion: a phone tells one screen how its viewer is arriving.
//
// Screen side: `openCompanionRoom()` → show `companionUrl(code)` as a QR + the code, then
// `pollCompanion()` every few seconds. Phone side: `sendCheckIn()`.
//
// What a check-in DOES lives in EndlessHour.attune(): a private session for that screen only,
// shaped by the answer. The shared broadcast is untouched; nobody else's channel changes.
// See the privacy note on the server routes — a feeling is deleted the moment it is collected.

import type { Intention } from '../ora/stillness/autonomousProducer';
import type { ArrivalMood } from '../ora/stillness/emotionalEngine';

export interface CheckIn { feeling: ArrivalMood; intention: Intention }

/** The question, in the order the phone asks it. Copy kept plain and unclinical. */
export const FEELINGS: Array<{ value: ArrivalMood; label: string; hint: string }> = [
  { value: 1, label: 'Rough', hint: 'wound up, overwhelmed' },
  { value: 2, label: 'Tense', hint: 'busy mind, tight' },
  { value: 3, label: 'Okay', hint: 'somewhere in the middle' },
  { value: 4, label: 'Calm', hint: 'already settling' },
  { value: 5, label: 'Bright', hint: 'light, open' },
];

export const INTENTIONS: Array<{ value: Intention; label: string; hint: string }> = [
  { value: 'rest', label: 'Rest', hint: 'just stop for a while' },
  { value: 'ease', label: 'Ease', hint: 'loosen worry or tension' },
  { value: 'release', label: 'Release', hint: 'let something heavy move' },
  { value: 'clarity', label: 'Clarity', hint: 'a clear, unhurried mind' },
  { value: 'sleep', label: 'Sleep', hint: 'wind all the way down' },
];

export interface CompanionRoom { code: string; secret: string; expiresAt: number }

export async function openCompanionRoom(): Promise<CompanionRoom | null> {
  try {
    const r = await fetch('/api/endless-hour/companion/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json();
    if (!j?.ok) return null;
    return { code: j.code, secret: j.secret, expiresAt: Date.now() + Number(j.expiresInSec || 0) * 1000 };
  } catch {
    return null;
  }
}

export type PollResult = { status: 'waiting' } | { status: 'expired' } | { status: 'checkin'; checkIn: CheckIn } | { status: 'error' };

export async function pollCompanion(room: CompanionRoom): Promise<PollResult> {
  try {
    const r = await fetch('/api/endless-hour/companion/poll', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: room.code, secret: room.secret }),
    });
    if (!r.ok) return { status: 'error' };
    const j = await r.json();
    if (j.status === 'checkin' && j.checkIn) return { status: 'checkin', checkIn: j.checkIn as CheckIn };
    if (j.status === 'expired') return { status: 'expired' };
    return { status: 'waiting' };
  } catch {
    return { status: 'error' };
  }
}

export async function sendCheckIn(code: string, checkIn: CheckIn): Promise<{ ok: boolean; message?: string }> {
  try {
    const r = await fetch('/api/endless-hour/companion/checkin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, ...checkIn }),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: !!j?.ok, message: j?.message };
  } catch {
    return { ok: false, message: 'Could not reach the channel. Check your connection.' };
  }
}

export function companionUrl(code: string): string {
  const base = (typeof window !== 'undefined' && window.location?.origin && !/^capacitor:|^file:/.test(window.location.origin))
    ? window.location.origin : 'https://plajah.com';
  return `${base}/?ehTune=${encodeURIComponent(code)}`;
}
