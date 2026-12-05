// The Trainers section stays hidden until the server is switched on (TRAINERS_ENABLED=1) and the wording has had
// legal review. To try the screens before then, on one device:
//   localStorage.setItem('plajah_trainers_preview', '1')
const TRAINERS_RELEASED: boolean = false;

export function trainersEnabled(): boolean {
  if (TRAINERS_RELEASED) return true;
  try { return window.localStorage.getItem('plajah_trainers_preview') === '1'; } catch { return false; }
}
