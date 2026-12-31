import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Ear, Lock, MessageSquare, Mic, MicOff, PhoneOff, Radio, Send, UserX, Volume2 } from 'lucide-react';
import { callerRoom, lineApi, type CallerView, type LineRef } from '../../services/callers/callerRoom';
import { getAppOutputStream } from '../../services/mediaEngine/bridge';
import { ComingSoonNote } from '../ui/ComingSoonNote';

export const useCallerRoom = () => useSyncExternalStore(callerRoom.subscribe, callerRoom.getState, callerRoom.getState);

const Picture: React.FC<{ feedId: string; name: string; rev: string }> = ({ feedId, name, rev }) => {
  const ref = React.useRef<HTMLVideoElement>(null);
  useEffect(() => { const v = ref.current, s = getAppOutputStream(feedId); if (v && s) { v.srcObject = s; void v.play().catch(() => {}); } }, [feedId, rev]);
  return <video ref={ref} muted playsInline autoPlay aria-label={`${name}, picture`} className="w-full aspect-video object-cover bg-black rounded-lg" />;
};
const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; tone?: string }> = ({ on, tone = '#00DAF3', style, ...p }) => (
  <button type="button" {...p} aria-pressed={on === undefined ? undefined : on} className="min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 border disabled:opacity-40"
    style={{ borderColor: on ? tone : 'rgba(255,255,255,.16)', background: on ? `${tone}33` : 'rgba(255,255,255,.05)', color: '#fff', ...style }} />
);

/**
 * The call room inside Stage and the video switcher. A caller is a source like any other: Cue puts them on Preview, Take puts
 * them on Program, and only then does their sound go out.
 */
export const CallerDesk: React.FC<{ cuedId?: string | null; onCue: (feedId: string, name: string) => void; onTake: (feedId: string, name: string) => void; className?: string }> = ({ cuedId, onCue, onTake, className = '' }) => {
  const s = useCallerRoom();
  const [lines, setLines] = useState<LineRef[] | null>(null);
  const [failed, setFailed] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const loadLines = () => { setFailed(''); lineApi<{ lines: LineRef[] }>('mine').then(r => setLines(r.lines)).catch(e => { setLines([]); setFailed(e.message); }); };
  useEffect(loadLines, []);
  const send = () => { callerRoom.chat(text, to || undefined); setText(''); };

  if (s.status !== 'on') return (
    <div className={`p-4 text-white ${className}`}>
      <h3 className="text-[14px] font-bold">Live callers</h3>
      <p className="text-[12px] text-white/70 mt-1 mb-3 max-w-xl">Join a call room and people can call in from that page while the line is open. Nobody is seen or heard on air until you take them.</p>
      <ComingSoonNote className="mb-3 text-white/70">Try it in a rehearsal before you use it in a show.</ComingSoonNote>
      {(s.error || failed) && <p role="alert" className="text-[12px] text-[#FFB27A] mb-3">{s.error || failed}</p>}
      {!lines && <p className="text-[12px] text-white/60">Loading your pages…</p>}
      <div className="flex flex-wrap gap-2">
        {(lines ?? []).map(l => <Btn key={`${l.kind}_${l.id}`} disabled={s.status === 'connecting'} onClick={() => { setTitle(''); void callerRoom.join(l); }}>{s.status === 'connecting' && s.line?.id === l.id ? 'Joining…' : l.name}<span className="text-white/55 font-medium">{l.kind === 'user' ? 'your profile' : l.kind === 'org' ? 'organization' : 'club'}</span></Btn>)}
        {failed && <Btn onClick={loadLines}>Try again</Btn>}
      </div>
    </div>
  );
  return (
    <div className={`p-3 text-white flex flex-wrap gap-3 overflow-auto ${className}`}>
      <div className="flex-[3_1_360px] min-w-0">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <strong className="text-[13px] truncate max-w-[220px]">{s.line?.name}</strong>
          {!s.open && <input value={title} onChange={e => setTitle(e.target.value)} maxLength={90} aria-label="What the call-in is about" placeholder="What is it about? (shown to callers)" className="min-h-[32px] flex-1 min-w-[160px] rounded-lg px-2.5 text-[12px] bg-black/40 border border-white/15" />}
          <Btn on={s.open} tone="#22c55e" onClick={() => void callerRoom.setOpen(!s.open, title)}>{s.open ? 'Line open: close it' : 'Open the line'}</Btn>
          <Btn on={s.talking} tone="#FF8C00" onClick={() => void callerRoom.talk(!s.talking)} disabled={s.callers.some(c => c.solo)} title="All callers hear you. It never goes on air."><Mic size={13} />{s.talking ? 'Talking to all callers' : 'Talk to all callers'}</Btn>
          <Btn onClick={() => callerRoom.leave()}><PhoneOff size={13} />Leave room</Btn>
        </div>
        {s.error && <p role="alert" className="text-[12px] text-[#FFB27A] mb-2">{s.error}</p>}
        {!s.callers.length && <p className="text-[12px] text-white/60 py-4">{s.open ? 'Waiting for callers. They see a “Call in” button on the page.' : 'Open the line and a “Call in” button appears on the page.'}</p>}
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))' }}>
          {s.callers.map((c: CallerView) => (
            <article key={c.id} aria-label={c.name} className="rounded-xl p-2 border" style={{ borderColor: c.live ? '#FF3B5C' : c.solo ? '#c084fc' : cuedId === c.feedId ? '#00DAF3' : 'rgba(255,255,255,.12)', background: 'rgba(255,255,255,.03)' }}>
              <Picture feedId={c.feedId} name={c.name} rev={`${c.hasVideo}`} />
              <div className="flex items-center gap-1.5 my-1.5 text-[12px]">
                <span className="font-semibold truncate flex-1">{c.name}</span>
                {c.speaking && <Volume2 size={12} aria-label="Speaking" className="text-[#00f5a0]" />}
                <span className="text-[10px] font-black" style={{ color: c.live ? '#FF6B84' : c.solo || c.busy ? '#c084fc' : 'rgba(255,255,255,.6)' }}>{c.live ? 'ON AIR' : c.solo ? 'PRIVATE WITH YOU' : c.busy ? 'PRIVATE TALK' : cuedId === c.feedId ? 'CUED' : 'OFF AIR'}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Btn onClick={() => onCue(c.feedId, c.name)}>Cue</Btn>
                <Btn tone="#FF3B5C" onClick={() => onTake(c.feedId, c.name)} style={{ background: '#D40055' }}><Radio size={12} />Take</Btn>
                <Btn on={c.voice} tone="#FF3B5C" onClick={() => callerRoom.setVoice(c.id, !c.voice)} title="Their voice is on air even when their picture is not on Program">{c.voice ? <Mic size={12} /> : <MicOff size={12} />}Voice on air</Btn>
                <Btn on={c.solo} tone="#c084fc" disabled={c.live || c.busy} onClick={() => void callerRoom.solo(c.solo ? null : c.id)} title={c.live ? 'They are on air. Take them off first.' : 'Talk to this caller alone. Nobody else hears either of you.'}><Lock size={12} />{c.solo ? 'End solo' : 'Solo'}</Btn>
                <Btn on={c.listening} disabled={c.busy} onClick={() => callerRoom.listen(c.id, !c.listening)} title="Hear them on this computer only"><Ear size={12} />Listen</Btn>
                <Btn onClick={() => void callerRoom.remove(c.id)} title="Ends their call. They cannot call this line again for a day."><UserX size={12} />Remove</Btn>
              </div>
            </article>
          ))}
        </div>
      </div>
      <section aria-label="Private chat" className="flex-[1_1_220px] min-w-0 flex flex-col rounded-xl border border-white/10 bg-black/25 p-2 max-h-[340px]">
        <h4 className="text-[12px] font-bold flex items-center gap-1.5"><MessageSquare size={12} />Private chat <span className="text-white/55 font-medium">never on air</span></h4>
        <div className="flex-1 min-h-[80px] overflow-auto my-1.5 text-[12px] space-y-1" aria-live="polite">
          {s.chat.map((m, i) => <p key={i} className="break-words"><b style={{ color: m.team ? '#00DAF3' : '#FFB27A' }}>{m.from}{m.to ? ` to ${m.to}` : ''}</b> {m.text}</p>)}
        </div>
        <select value={to} onChange={e => setTo(e.target.value)} aria-label="Send to" className="min-h-[30px] rounded-lg text-[12px] bg-[#15151d] border border-white/15 px-1.5 mb-1.5"><option value="">Everyone in the room</option>{s.callers.map(c => <option key={c.id} value={c.id}>Only {c.name}</option>)}</select>
        <form className="flex gap-1.5" onSubmit={e => { e.preventDefault(); send(); }}><input value={text} onChange={e => setText(e.target.value)} maxLength={400} aria-label="Message" className="flex-1 min-w-0 min-h-[32px] rounded-lg px-2 text-[12px] bg-black/40 border border-white/15" /><Btn onClick={send} aria-label="Send"><Send size={13} /></Btn></form>
        {!!s.team.length && <p className="text-[11px] text-white/55 mt-1.5">Also on the team here: {s.team.join(', ')}</p>}
      </section>
    </div>
  );
};
export default CallerDesk;
