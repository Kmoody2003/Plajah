// services/staffClient.ts — asks the server whether the signed-in user is Plajah staff (GET /api/staff/me).
// Only used to show the right UI; every limit is enforced again on the server.
import { auth } from './firebase';

const asked = new Map<string, Promise<boolean>>();

export function amIStaff(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return Promise.resolve(false);
  let p = asked.get(user.uid);
  if (!p) {
    p = (async () => {
      const token = await user.getIdToken();
      const base = (import.meta as any).env?.VITE_APP_URL ?? window.location.origin;
      const res = await fetch(`${base}/api/staff/me`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json())?.staff === true;
    })().catch(() => { asked.delete(user.uid); return false; });
    asked.set(user.uid, p);
  }
  return p;
}
