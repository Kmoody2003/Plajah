// The real HealthBackend: users/{uid}/health_sessions and health_profile/consent (owner only, firestore.rules).
// Never userHealth/{uid}: that is crash telemetry and admins read it.
import { collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { HealthSession } from './healthCore';
import { createHealthStore, type Consent, type HealthBackend, type HealthStore } from './healthStore';

function firestoreBackend(uid: string): HealthBackend {
  // the same doc services/userPrivate.ts keeps; not imported, so the health type check stays small
  const privateRef = doc(db, 'users', uid, 'private', 'profile');
  const consentRef = doc(db, 'users', uid, 'health_profile', 'consent');
  const sessions = collection(db, 'users', uid, 'health_sessions');
  return {
    async profile() {
      // read directly: a failed read must show as "unavailable", not as "no birth date, please type one"
      const [pub, priv] = await Promise.all([getDoc(doc(db, 'users', uid)), getDoc(privateRef)]);
      return { pub: pub.data() ?? {}, priv: priv.data() ?? {} };
    },
    declareBirthDate: (ms) => setDoc(privateRef, { dateOfBirth: ms }, { merge: true }),
    async getConsent() {
      const s = await getDoc(consentRef);
      return s.exists() ? (s.data() as Consent) : null;
    },
    setConsent: (c) => setDoc(consentRef, c),
    deleteConsent: () => deleteDoc(consentRef),
    putSession: (s) => setDoc(doc(sessions, s.id), s),
    async listSessions() {
      return (await getDocs(query(sessions, orderBy('startedAt', 'desc')))).docs.map((d) => d.data() as HealthSession);
    },
    deleteSession: (id) => deleteDoc(doc(sessions, id)),
  };
}

const stores = new Map<string, HealthStore>();
export function healthStoreFor(uid: string): HealthStore {
  let s = stores.get(uid);
  if (!s) stores.set(uid, (s = createHealthStore(uid, firestoreBackend(uid), window.localStorage)));
  return s;
}
