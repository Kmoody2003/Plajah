// The phone side of the Endless Hour companion (?ehTune=CODE).
//
// Two questions, one screen each, no account: how are you arriving, and what would help. The
// answer goes to the one screen that showed the code; that screen's channel answers with a session
// shaped to it. Styled in the Plajah design language (deep black, glass, purple → magenta).

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { FEELINGS, INTENTIONS, sendCheckIn, type CheckIn } from '../../services/fast/endlessHourCompanion';

const EndlessHourCompanionView: React.FC<{ code: string; onClose: () => void }> = ({ code, onClose }) => {
  const [feeling, setFeeling] = useState<CheckIn['feeling'] | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const choose = async (intention: CheckIn['intention']) => {
    if (!feeling) return;
    setBusy(true); setErr(null);
    const r = await sendCheckIn(code, { feeling, intention });
    setBusy(false);
    if (r.ok) setDone(true); else setErr(r.message || 'That did not reach the channel. Try again.');
  };

  const card = 'w-full text-left rounded-2xl px-5 py-4 border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] active:scale-[0.99] transition disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-5" style={{ background: '#020202', fontFamily: 'Outfit, system-ui, sans-serif' }}>
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(60% 50% at 50% 0%, rgba(139,92,246,0.18), transparent 70%), radial-gradient(50% 40% at 80% 100%, rgba(217,70,239,0.10), transparent 70%)' }} />
      <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 p-2 rounded-full text-white/50 hover:text-white"><X size={20} /></button>
      <div className="relative w-full max-w-sm">
        <div className="text-[10px] tracking-[0.2em] uppercase text-white/40 mb-2">8.1 · The Endless Hour</div>
        {done ? (
          <div>
            <h1 className="text-2xl font-light text-white/90 leading-snug">The channel is turning toward you.</h1>
            <p className="text-sm text-white/50 mt-3 leading-relaxed">Over the next minute the picture and the sound will shift, on that screen only. You can put the phone down.</p>
            <button className={card + ' mt-8 text-center text-white/70'} onClick={() => { setDone(false); setFeeling(null); }}>Check in again</button>
          </div>
        ) : !feeling ? (
          <div>
            <h1 className="text-2xl font-light text-white/90 mb-6">How are you arriving?</h1>
            <div className="space-y-2">
              {FEELINGS.map((f) => (
                <button key={f.value} className={card} onClick={() => setFeeling(f.value)}>
                  <div className="text-white/90">{f.label}</div>
                  <div className="text-xs text-white/40">{f.hint}</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div>
            <button className="text-xs text-white/40 mb-3" onClick={() => setFeeling(null)}>← back</button>
            <h1 className="text-2xl font-light text-white/90 mb-6">What would help right now?</h1>
            <div className="space-y-2">
              {INTENTIONS.map((i) => (
                <button key={i.value} className={card} disabled={busy} onClick={() => void choose(i.value)}>
                  <div className="text-white/90">{i.label}</div>
                  <div className="text-xs text-white/40">{i.hint}</div>
                </button>
              ))}
            </div>
            {err && <p className="text-sm mt-4" style={{ color: '#F0ABFC' }}>{err}</p>}
          </div>
        )}
        <p className="text-[11px] text-white/30 mt-8 leading-relaxed">Only that screen hears your answer. It isn't saved to your account and is deleted as soon as the channel receives it.</p>
      </div>
    </div>
  );
};

export default EndlessHourCompanionView;
