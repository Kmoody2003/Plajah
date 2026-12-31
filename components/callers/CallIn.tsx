import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Mic, MicOff, PhoneCall, PhoneOff, Send, Video, VideoOff } from 'lucide-react';
import type { CallerClient, CallState } from '../../services/callers/callerClient';
import type { LineKind } from '../../services/callers/callerRoom';

const POLL_MS = 30_000;
const box: React.CSSProperties = { minHeight: 44, borderRadius: 14, border: '1px solid rgba(255,255,255,.18)', background: 'rgba(255,255,255,.07)', color: '#fff', fontWeight: 700, fontSize: 14, padding: '0 16px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer' };

/** Shows only while this page's production has its line open. */
export const CallInButton: React.FC<{ kind: LineKind; id: string; name: string; className?: string }> = ({ kind, id, name, className }) => {
  const [line, setLine] = useState<{ open: boolean; title: string }>({ open: false, title: '' });
  const [calling, setCalling] = useState(false);
  useEffect(() => {
    let gone = false; setLine({ open: false, title: '' });
    const look = () => { if (document.visibilityState !== 'visible') return; fetch(`/api/caller-line/${kind}/${encodeURIComponent(id)}`).then(r => r.ok ? r.json() : null).then(j => { if (!gone && j) setLine({ open: !!j.open, title: String(j.title || '') }); }).catch(() => {}); };
    look(); const t = setInterval(look, POLL_MS); document.addEventListener('visibilitychange', look);
    return () => { gone = true; clearInterval(t); document.removeEventListener('visibilitychange', look); };
  }, [kind, id]);
  return (
    <>
      {line.open && <button type="button" onClick={() => setCalling(true)} title={line.title || `${name} is taking calls`} className={className ?? 'inline-flex h-[42px] items-center justify-center gap-2 rounded-full px-4 font-black text-[11px] bg-[#D40055] text-white'}><PhoneCall size={13} />Call in live</button>}
      {calling && createPortal(<CallInPanel kind={kind} id={id} name={name} title={line.title} onClose={() => setCalling(false)} />, document.body)}
    </>
  );
};

const CallInPanel: React.FC<{ kind: LineKind; id: string; name: string; title: string; onClose: () => void }> = ({ kind, id, name, title, onClose }) => {
  const [s, setS] = useState<CallState | null>(null);
  const [text, setText] = useState('');
  const call = useRef<CallerClient | null>(null);
  const me = useRef<HTMLVideoElement>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; call.current?.end(); }; }, []);
  const start = async (camera: boolean) => {
    setS({ status: 'connecting', with: '', muted: false, camera: false, error: '', chat: [] });
    const { CallerClient } = await import('../../services/callers/callerClient'); if (!alive.current) return;
    const c = call.current = new CallerClient(kind, id, x => { if (alive.current && call.current === c) setS(x); }); void c.start(camera);
  };
  useEffect(() => { const t = call.current?.video; if (me.current && t && !me.current.srcObject) { me.current.srcObject = new MediaStream([t]); void me.current.play().catch(() => {}); } }, [s]);
  const on = s && s.status !== 'ended' && s.status !== 'connecting';
  const say = !s ? '' : s.status === 'connecting' ? 'Connecting…' : s.status === 'live' ? 'You are LIVE' : s.status === 'private' ? `Private talk with ${s.with}` : s.status === 'ended' ? s.error || 'Call ended' : 'You are waiting. You are not on air.';
  return (
    <div role="dialog" aria-modal="true" aria-label={`Call ${name}`} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,.72)', display: 'grid', placeItems: 'center', padding: 12 }}>
      <div style={{ width: 420, maxWidth: '100%', maxHeight: '100%', overflow: 'auto', borderRadius: 22, padding: 18, background: '#13131c', color: '#fff', border: `2px solid ${s?.status === 'live' ? '#FF3B5C' : s?.status === 'private' ? '#c084fc' : 'rgba(255,255,255,.14)'}` }}>
        <h2 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>Call {name}</h2>
        {title && <p style={{ margin: '4px 0 0', color: 'rgba(255,255,255,.75)', fontSize: 14 }}>{title}</p>}
        {(!s || s.status === 'ended') && <>
          {s && <p role="alert" style={{ fontSize: 14, color: '#FFB27A', margin: '12px 0 0' }}>{say}</p>}
          <p style={{ fontSize: 14, lineHeight: 1.5, color: 'rgba(255,255,255,.8)' }}>You will talk to the production team first. If they take you live, everyone watching sees and hears you, and the show may be recorded. By calling you agree to that.</p>
          <div style={{ display: 'grid', gap: 8 }}>
            <button type="button" style={{ ...box, background: '#D40055' }} onClick={() => void start(true)}><Video size={16} />Call with video</button>
            <button type="button" style={box} onClick={() => void start(false)}><Mic size={16} />Call with voice only</button>
            <button type="button" style={{ ...box, background: 'transparent' }} onClick={onClose}>{s ? 'Close' : 'Not now'}</button>
          </div>
        </>}
        {s && s.status !== 'ended' && <>
          <p role="status" style={{ margin: '12px 0', padding: '10px 14px', borderRadius: 12, fontWeight: 800, fontSize: 15, background: s.status === 'live' ? '#D40055' : s.status === 'private' ? '#6d28d9' : 'rgba(255,255,255,.08)', display: 'flex', gap: 8, alignItems: 'center' }}>{s.status === 'private' && <Lock size={15} />}{say}</p>
          <video ref={me} muted playsInline style={{ display: s.camera ? 'block' : 'none', width: '100%', aspectRatio: '16/9', objectFit: 'cover', borderRadius: 14, background: '#000', transform: 'scaleX(-1)' }} />
          <p style={{ fontSize: 13, color: 'rgba(255,255,255,.65)', margin: '10px 0' }}>Headphones keep the show from echoing. You hear the show here, so mute the stream you were watching.</p>
          {on && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={box} aria-pressed={s.muted} onClick={() => call.current?.setMuted(!s.muted)}>{s.muted ? <MicOff size={16} /> : <Mic size={16} />}{s.muted ? 'Unmute' : 'Mute'}</button>
            {call.current?.video && <button type="button" style={box} aria-pressed={!s.camera} onClick={() => void call.current?.setCamera(!s.camera)}>{s.camera ? <Video size={16} /> : <VideoOff size={16} />}{s.camera ? 'Camera off' : 'Camera on'}</button>}
            <button type="button" style={{ ...box, background: '#7f1d1d' }} onClick={() => { call.current?.end(); onClose(); }}><PhoneOff size={16} />Hang up</button>
          </div>}
          {s.status === 'connecting' && <button type="button" style={box} onClick={() => { call.current?.end(); onClose(); }}>Cancel</button>}
          {on && <section aria-label="Private chat with the production team" style={{ marginTop: 12 }}>
            <div aria-live="polite" style={{ maxHeight: 130, overflow: 'auto', fontSize: 14 }}>{s.chat.map((m, i) => <p key={i} style={{ margin: '4px 0', overflowWrap: 'anywhere' }}><b style={{ color: m.team ? '#00DAF3' : '#FFB27A' }}>{m.from}{m.to ? ' (only you)' : ''}</b> {m.text}</p>)}</div>
            <form style={{ display: 'flex', gap: 8, marginTop: 6 }} onSubmit={e => { e.preventDefault(); call.current?.say(text); setText(''); }}><input value={text} onChange={e => setText(e.target.value)} maxLength={400} aria-label="Message to the call room" placeholder="Message the call room" style={{ ...box, flex: 1, minWidth: 0, fontWeight: 500, justifyContent: 'flex-start', cursor: 'text' }} /><button type="submit" aria-label="Send" style={box}><Send size={16} /></button></form>
          </section>}
        </>}
      </div>
    </div>
  );
};
export default CallInButton;
