// Lab stand-in for services/firebase: one signed-in person whose uid and role the lab switches.
// The role travels to the lab's responses API in a header (the real server reads it from coedit/{pid}).

const listeners = new Set<(u: unknown) => void>();
export const lab = { uid: 'viewer1', role: 'viewer' as string };

const user = () => ({
  uid: lab.uid,
  displayName: lab.uid === 'owner1' ? 'Kenne Moody' : 'Jordan Rivers',
  isAnonymous: false,
  getIdToken: async () => 'lab-token',
});

export const auth: any = {
  get currentUser() { return user(); },
  onAuthStateChanged: (cb: (u: unknown) => void) => { listeners.add(cb); cb(user()); return () => listeners.delete(cb); },
};
export const app = {};
export const db = {};
export const opsDb = {};
export const storage = {};
export const dbFor = () => db;

const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/api/coedit/')) init = { ...init, headers: { ...(init.headers as Record<string, string> || {}), 'x-lab-uid': lab.uid, 'x-lab-role': lab.role } };
  return realFetch(input, init);
};
