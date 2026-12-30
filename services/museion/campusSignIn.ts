// Signing in through a university's own login (SAML or OpenID Connect), using the connection Plajah set up for that campus.
import { OAuthProvider, SAMLAuthProvider, linkWithPopup, signInWithPopup } from 'firebase/auth';
import { auth } from '../backendService';

export async function campusSignIn(provider: string): Promise<void> {
  const p = provider.startsWith('saml.') ? new SAMLAuthProvider(provider) : new OAuthProvider(provider);
  try { if (auth.currentUser && !auth.currentUser.isAnonymous) { await linkWithPopup(auth.currentUser, p); await auth.currentUser.getIdToken(true); } else await signInWithPopup(auth, p); }
  catch (e: any) {
    const c = e?.code ?? ''; if (c === 'auth/provider-already-linked') return; if (/popup-closed|cancelled-popup/.test(c)) throw new Error('The sign-in window was closed.');
    if (c === 'auth/credential-already-in-use') throw new Error('That campus login already belongs to another Plajah account.'); if (/operation-not-allowed|invalid-oauth/.test(c)) throw new Error('Your campus sign-in is not switched on yet. Use a verified campus email for now.'); throw new Error('Your campus sign-in did not finish. Try again.');
  }
}
