// Whether this device shows the floating admin pill (components/admin/AdminVisualSiteEditor.tsx).
// Turning it off lasts until it is turned back on: Creator menu on your profile, or Alt+Shift+A.
const KEY = 'pj:admin-dock-hidden';
const EVT = 'plajah:admin-dock';

export function isAdminDockOff(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setAdminDockOff(off: boolean) {
  try { off ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent(EVT, { detail: off }));
}

export function subscribeAdminDock(cb: (off: boolean) => void): () => void {
  const onEvt = (e: Event) => cb(!!(e as CustomEvent).detail);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) cb(isAdminDockOff()); };
  window.addEventListener(EVT, onEvt);
  window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVT, onEvt); window.removeEventListener('storage', onStorage); };
}
