// Cast lab: a signed-in user, nothing else.
const user = { uid: 'lab-user' };
export const auth: any = {
  currentUser: new URLSearchParams(location.search).has('signedOut') ? null : user,
  onAuthStateChanged(cb: (u: any) => void) { cb(this.currentUser); return () => {}; },
};
export const db: any = {};
