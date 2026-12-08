// Parlor style ↔ account sync (browser). On sign-in: pull the account's style, merge it with this device's, save
// the result both places. After that every local change (a finished game, a lesson, a new deck or table) is pushed
// a moment later. Progress played signed out is claimed by the next account to sign in on this device; a different
// account signing in starts from its own saved style instead of inheriting someone else's.
import { auth } from '../../firebase';
import { gamer, failed } from '../client';
import { adoptAccount, localFor, sameStyle, toSynced, type SyncedStyle } from './sync';
import { blankStyle, readStyle, writeStyle, STYLE_EVENT } from './store';

let started = false;
let uid = '';
let lastSaved: SyncedStyle | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

async function pull(forUid: string) {
  const r = await gamer.parlor();
  if (failed(r) || uid !== forUid) return;
  const next = adoptAccount(localFor(forUid, readStyle(), blankStyle()), r.style);
  lastSaved = r.style;
  writeStyle(next);
  if (!sameStyle(toSynced(next), r.style)) push();
}

function push() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    const forUid = uid;
    const s = readStyle();
    if (!forUid || s.owner !== forUid) return;
    const mine = toSynced(s);
    if (lastSaved && sameStyle(mine, lastSaved)) return;
    const r = await gamer.saveParlor(mine);
    if (failed(r) || uid !== forUid) return; // stays on the device; the next change or sign-in retries
    lastSaved = r.style;
    const now = readStyle();
    if (!sameStyle(toSynced(now), r.style)) {
      // Another device was ahead (more XP, or a newer deck choice): take the merged result.
      const merged = adoptAccount(now, r.style);
      lastSaved = toSynced(merged);
      writeStyle(merged);
    }
  }, 1200);
}

/** Start syncing (idempotent). Call from any screen that shows the Parlor look. */
export function startParlorSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener(STYLE_EVENT, () => { if (uid) push(); });
  auth.onAuthStateChanged(u => {
    uid = u?.uid ?? '';
    lastSaved = null;
    if (uid) void pull(uid);
  });
}
