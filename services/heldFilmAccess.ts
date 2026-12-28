// services/heldFilmAccess.ts — works out from the sign-in who keeps the held films, and tells the gate.
// The account's age comes from Firebase itself, not from anything the person can edit in their profile.
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from './firebase';
import { isPlatformAdmin } from './roleLens';
import { keepsHeldFilms } from '../data/heldFilms';
import { setHeldFilmsOpen } from './heldFilmGate';

let profile: { uid?: string; role?: string } | null = null;

function decide(user: User | null) {
  setHeldFilmsOpen(keepsHeldFilms(user && {
    admin: isPlatformAdmin(user, profile?.uid === user.uid ? profile : null),
    guest: user.isAnonymous,
    createdAt: Date.parse(user.metadata?.creationTime || ''),
  }));
}

/** App.tsx calls this when the signed-in person's profile arrives or changes: it carries the admin role. */
export function heldFilmsProfile(next: any): void { profile = next || null; if (auth.currentUser) decide(auth.currentUser); }

export const watchHeldFilmAccess = (): (() => void) => onAuthStateChanged(auth, decide);
