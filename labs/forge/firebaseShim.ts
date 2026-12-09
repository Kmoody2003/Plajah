// Lab stand-in for services/firebase: a signed-in fake account, no Firebase project.
// Open the page with ?as=member to be a Free member instead of Plajah staff.
const token = new URLSearchParams(window.location.search).get('as') === 'member' ? 'member-token' : 'staff-token';
export const auth: any = { currentUser: { uid: token === 'staff-token' ? 'lab-staff' : 'lab-member', displayName: 'Lab User', photoURL: '', getIdToken: async () => token },
  onAuthStateChanged: (cb: (u: any) => void) => { setTimeout(() => cb(auth.currentUser)); return () => {}; } };
export const db: any = {};
export const storage: any = {};
export const app: any = {};
export const opsDb: any = {};
export const dbFor = (_p: string): any => db;
