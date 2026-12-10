// Lorea → Tela hand-off. Lorea's "write a screenplay" (and every older route to the Script Studio) lands here,
// which makes or finds the script in Lorea and opens it in Tela's script mode. One writing environment.
import React, { useEffect, useRef, useState } from 'react';
import { Film } from 'lucide-react';
import { openScreenplay } from '../../services/script/openScript';
import type { ScriptFormat } from '../../types';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

export default function ScreenplayToTela({ scriptId, format, worldId, onBack, onOpened }: { scriptId?: string; format?: ScriptFormat; worldId?: string; onBack: () => void; onOpened?: (scriptId: string) => void }) {
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;   // StrictMode runs effects twice; make one script, not two
    started.current = true;
    openScreenplay({ scriptId, format, worldId, returnTo: { label: 'Lorea', view: 'BOOKS' } }).then(s => onOpened?.(s.id)).catch(e => setError(e instanceof Error ? e.message : 'Could not open the screenplay.'));
  }, [scriptId, format, worldId]);
  return (
    <div style={{ flex: 1, display: 'grid', placeItems: 'center', minHeight: '60vh', background: '#020202', color: '#fff', font: '15px Outfit, system-ui, sans-serif' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, maxWidth: 420, textAlign: 'center', padding: 24 }}>
        <span style={{ width: 44, height: 44, borderRadius: 14, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg,#6B0099,#D40055)' }}><Film size={20} /></span>
        {error ? (
          <>
            <p style={{ margin: 0 }}>{error}</p>
            <button type="button" onClick={onBack} style={{ padding: '9px 16px', borderRadius: 999, border: '1px solid rgba(255,255,255,.18)', background: 'none', color: '#fff', font: '600 13px Outfit, sans-serif', cursor: 'pointer' }}>Back to Lorea</button>
          </>
        ) : <p style={{ margin: 0, color: 'rgba(255,255,255,.7)' }}>Opening your screenplay in {CANVAS_BRAND}…</p>}
      </div>
    </div>
  );
}
