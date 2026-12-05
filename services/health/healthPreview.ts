// Health features stay hidden until the privacy policy section and disclaimer are approved and published and the
// firestore rules are deployed (docs/vigor/health-privacy-draft.md). To try them before then, on one device:
//   localStorage.setItem('plajah_health_preview', '1')
const HEALTH_RELEASED: boolean = false;

export function healthEnabled(): boolean {
  if (HEALTH_RELEASED) return true;
  try { return window.localStorage.getItem('plajah_health_preview') === '1'; } catch { return false; }
}
