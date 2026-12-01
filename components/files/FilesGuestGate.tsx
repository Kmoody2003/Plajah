import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Lock, X } from 'lucide-react';
import { auth } from '../../services/firebase';
import AuthExperience from '../AuthExperience';

// Plajah Files, Drive, Send, Sync and Connected Locations need a Plajah account (2026-12-01).
// Guests can open the screen and look around (and scroll), but every click, drop, key press or
// paste inside it is caught here and answered with a sign-in sheet instead. The server already
// refuses anonymous logins on /api/drive and /api/drive/transfers; this covers the parts that run
// on the device (local files, FTP/SFTP/WebDAV/NAS, drag-and-drop) and keeps the UI honest.
// Elements marked data-guest-ok (the Back button) still work.

function isRealAccount(u: User | null) { return !!u && !u.isAnonymous; }

export function useHasPlajahAccount(): boolean {
  const [ok, setOk] = useState(() => isRealAccount(auth.currentUser));
  useEffect(() => onAuthStateChanged(auth, u => setOk(isRealAccount(u))), []);
  return ok;
}

const FilesGuestGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const signedIn = useHasPlajahAccount();
  const [sheet, setSheet] = useState(false);
  const [authMode, setAuthMode] = useState<'SIGN_IN' | 'REGISTER' | null>(null);

  useEffect(() => { if (signedIn) { setSheet(false); setAuthMode(null); } }, [signedIn]);

  const allowed = (e: React.SyntheticEvent) => !!(e.target as HTMLElement | null)?.closest?.('[data-guest-ok]');

  // Swallow the event before any file control sees it; `ask` also opens the sign-in sheet.
  const block = useCallback((ask: boolean) => (e: React.SyntheticEvent) => {
    if (allowed(e)) return;
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    if (ask) setSheet(true);
  }, []);
  const stopOnly = useCallback((e: React.SyntheticEvent) => { if (!allowed(e)) e.stopPropagation(); }, []);

  if (signedIn) return <>{children}</>;

  const ask = block(true);
  const quiet = block(false);
  return (
    <>
      <div
        className="contents"
        onPointerDownCapture={stopOnly}
        onMouseDownCapture={stopOnly}
        onClickCapture={ask}
        onDoubleClickCapture={ask}
        onContextMenuCapture={ask}
        onKeyDownCapture={e => { if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key.startsWith('Page')) return; ask(e); }}
        onPasteCapture={ask}
        onDragStartCapture={quiet}
        onDragEnterCapture={quiet}
        onDragOverCapture={quiet}
        onDropCapture={ask}
        onSubmitCapture={ask}
      >
        {children}
      </div>

      {/* Standing note so a guest knows why nothing responds. */}
      {!sheet && !authMode && (
        <button
          type="button"
          onClick={() => setSheet(true)}
          className="fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-6 z-[1200] flex items-center gap-2 pl-3 pr-4 h-10 rounded-full bg-black/80 backdrop-blur-xl border border-white/15 text-white text-[13px] font-semibold shadow-[0_8px_30px_rgba(0,0,0,0.45)] pj-dark-stage"
        >
          <Lock size={14} className="text-small-orange shrink-0" />
          <span>Browsing as a guest · Sign in to use Files</span>
        </button>
      )}

      {sheet && !authMode && (
        <div className="fixed inset-0 z-[1300] flex items-end md:items-center justify-center bg-black/55 backdrop-blur-sm p-4" onClick={() => setSheet(false)}>
          <div
            role="dialog" aria-modal="true" aria-labelledby="files-guest-title"
            onClick={e => e.stopPropagation()}
            className="relative w-full max-w-sm rounded-[28px] bg-[#0b0b10]/95 border border-white/10 p-6 text-center shadow-[0_20px_60px_rgba(0,0,0,0.6)] pj-dark-stage"
          >
            <button type="button" onClick={() => setSheet(false)} aria-label="Close" className="absolute top-3 right-3 w-8 h-8 grid place-items-center rounded-full text-white/50 hover:text-white hover:bg-white/10"><X size={16} /></button>
            <div className="mx-auto mb-4 w-12 h-12 rounded-2xl bg-white/[0.07] border border-white/10 grid place-items-center"><Lock size={20} className="text-small-orange" /></div>
            <h2 id="files-guest-title" className="text-xl font-black tracking-tight text-white">Sign in to use Plajah Files</h2>
            <p className="mt-2 text-sm text-white/60 leading-snug">You can look around. Sending, uploading, opening, moving and syncing files needs a free Plajah account.</p>
            <div className="mt-5 flex flex-col gap-2">
              <button type="button" onClick={() => setAuthMode('SIGN_IN')} className="h-11 rounded-full bg-gradient-to-r from-[#6B0099] to-[#D40055] text-white text-sm font-bold shadow-[0_6px_22px_rgba(212,0,85,0.34)]">Sign in</button>
              <button type="button" onClick={() => setAuthMode('REGISTER')} className="h-11 rounded-full bg-white/[0.07] border border-white/10 text-white text-sm font-bold hover:bg-white/[0.12]">Create a free account</button>
              <button type="button" onClick={() => setSheet(false)} className="h-9 text-white/50 text-xs font-semibold hover:text-white">Keep looking</button>
            </div>
          </div>
        </div>
      )}

      {authMode && (
        <AuthExperience
          initialMode={authMode}
          onClose={() => setAuthMode(null)}
          onAuthenticated={() => { setAuthMode(null); setSheet(false); }}
        />
      )}
    </>
  );
};

export default FilesGuestGate;
