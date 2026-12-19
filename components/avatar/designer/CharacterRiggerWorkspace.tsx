/**
 * CharacterRiggerWorkspace.tsx — embeddable React mount for the unified Plajah Holistic Character Rigger.
 *
 * Lets Game Studio (Characters room), Fabula (2D/3D cast), Chora (Band & Voice), and Profile/Worlds open the
 * exact same consolidated Character Rigger UI (`avatar-designer.html` + `components/avatar/designer/`) with
 * context theming, Simple/Pro role gating, and live `plajah.character/2` postMessage sync.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import type { DesignerTab, Role } from './context';
import type { PlajahCharacterDoc } from '../../../playkit/character/holisticRig';

export interface CharacterRiggerWorkspaceProps {
  context?: 'platform' | 'forge' | 'apex' | 'eraclash' | 'ravencrest' | 'riftrealm' | 'fabula' | 'chora';
  role?: Role;
  initialTab?: DesignerTab;
  initialDoc?: PlajahCharacterDoc | null;
  /** Optional custom origin/path where `avatar-designer.html` is hosted (defaults to `/avatar-designer.html`). */
  srcBase?: string;
  /** Set true ONLY for verified Plajah-only staff/admin studio accounts (unlocks supervised Plajah IP vault). */
  plajahStudioAccount?: boolean;
  /** Optional single Plajah IP character ID opened explicitly for a supervised build session. */
  supervisedLookId?: string;
  onSaved?: (doc: PlajahCharacterDoc) => void;
  className?: string;
}

export const CharacterRiggerWorkspace: React.FC<CharacterRiggerWorkspaceProps> = ({
  context = 'forge',
  role = 'creator',
  initialTab,
  initialDoc = null,
  srcBase = '/avatar-designer.html',
  plajahStudioAccount = false,
  supervisedLookId,
  onSaved,
  className = '',
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const loadedRef = useRef(false);

  const src = useMemo(() => {
    const q = new URLSearchParams({ context, role });
    if (initialTab) q.set('tab', initialTab);
    if (plajahStudioAccount) q.set('account', 'plajah');
    if (supervisedLookId) {
      q.set('openLook', supervisedLookId);
      q.set('supervision', '1');
    }
    return `${srcBase}?${q.toString()}`;
  }, [context, role, initialTab, srcBase, plajahStudioAccount, supervisedLookId]);

  useEffect(() => {
    if (!onSaved) return;
    const onMsg = (ev: MessageEvent) => {
      if (iframeRef.current && ev.source !== iframeRef.current.contentWindow) return;
      const msg = ev.data;
      if (msg && msg.type === 'PLAJAH_CHARACTER_SAVED' && msg.doc?.schema === 'plajah.character/2') {
        onSaved(msg.doc as PlajahCharacterDoc);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [onSaved]);

  const pushInitialDoc = () => {
    if (!initialDoc || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage({ type: 'PLAJAH_CHARACTER_LOAD', doc: initialDoc }, '*');
  };

  useEffect(() => {
    if (loadedRef.current && initialDoc) pushInitialDoc();
  }, [initialDoc]);

  return (
    <div
      className={`w-full h-full min-h-[560px] rounded-2xl overflow-hidden bg-[#020202] border border-white/10 ${className}`}
      data-testid="plajah-character-rigger-workspace"
    >
      <iframe
        ref={iframeRef}
        title="Plajah Holistic Character Rigger"
        src={src}
        onLoad={() => {
          loadedRef.current = true;
          pushInitialDoc();
        }}
        className="w-full h-full border-0 block"
        allow="camera; microphone; clipboard-write"
      />
    </div>
  );
};

export default CharacterRiggerWorkspace;
