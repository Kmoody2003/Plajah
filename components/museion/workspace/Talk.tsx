// The team's chat, calls and meetings, inside the project. It is the same room people see in Plajah Chat.
import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { CalendarPlus, Phone, Video, X } from 'lucide-react';
import type { ChatRoom } from '../../../types';
import { Button, IconButton } from '../../ui';
import { auth, db } from '../../../services/firebase';
import { useCallOptional } from '../../../contexts/CallContext';
import { museionApi } from '../../../services/museion/client';
import ChatWindow from '../../ChatWindow';
import { ScheduleMeetingDialog } from '../../meetings/ScheduleMeeting';
import { Problem } from '../research/parts';

export type TalkStart = 'chat' | 'call' | 'meet';
export const Talk: React.FC<{ id: string; title: string; start: TalkStart; onClose: () => void }> = ({ id, title, start, onClose }) => {
  const [room, setRoom] = useState<ChatRoom | null>(null), [err, setErr] = useState(''), [meet, setMeet] = useState(start === 'meet'), call = useCallOptional(), rang = React.useRef(false);
  useEffect(() => {
    let on = true, off = () => {}; museionApi.room(id).then(({ roomId }) => { if (!on) return; if (!auth.currentUser) return setErr('Sign in to Plajah to talk with your team.'); off = onSnapshot(doc(db, 'chat_rooms', roomId), s => s.exists() && setRoom({ ...(s.data() as ChatRoom), id: s.id }), () => setErr('The chat could not be opened. Try again in a moment.')); }, e => on && setErr(e.message));
    return () => { on = false; off(); };
  }, [id]);
  useEffect(() => { if (room && start === 'call' && !rang.current) { rang.current = true; void call?.placeCall(room, 'VIDEO'); } }, [room, start, call]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !meet) onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose, meet]);
  return <aside className="mu-talk" role="dialog" aria-label={`Talk about ${title}`}>
    <header className="mu-row"><b style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</b>
      {room && call && <><IconButton aria-label="Call the team" variant="ghost" onClick={() => void call.placeCall(room, 'AUDIO')}><Phone /></IconButton><IconButton aria-label="Video call the team" variant="ghost" onClick={() => void call.placeCall(room, 'VIDEO')}><Video /></IconButton></>}
      {room && <IconButton aria-label="Plan a meeting" variant="ghost" onClick={() => setMeet(true)}><CalendarPlus /></IconButton>}
      <IconButton aria-label="Close the chat" variant="ghost" onClick={onClose} autoFocus><X /></IconButton></header>
    <div className="mu-talk-in">{room ? <ChatWindow room={room} onBack={onClose} onOpenCollab={() => {}} onStartVideo={() => void call?.placeCall(room, 'VIDEO')} onStartAudio={() => void call?.placeCall(room, 'AUDIO')} /> : <div style={{ padding: 20 }}>{err ? <><Problem>{err}</Problem><Button style={{ marginTop: 12 }} onClick={onClose}>Close</Button></> : <p role="status" className="mu-dim">Opening the chat…</p>}</div>}</div>
    {room && meet && <ScheduleMeetingDialog roomId={room.id} roomName={title} onClose={() => setMeet(false)} onScheduled={() => setMeet(false)} />}
  </aside>;
};
export default Talk;
