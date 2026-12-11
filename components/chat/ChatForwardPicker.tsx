import React, { useEffect, useMemo, useState } from 'react';
import { Forward, Search, X, Hash, User } from 'lucide-react';
import Portal from '../Portal';
import { UserAvatar } from '../avatar/UserAvatar';
import { auth, listenToChatRooms, fetchUserProfiles, fetchFollowingIds, createChatRoom } from '../../services/backendService';
import { searchUsersSafe } from '../../services/searchUsersSafe';
import { forwardMessage } from '../../services/chat/chatActions';
import type { ChatMessage, ChatRoom, UserProfile } from '../../types';

interface Props {
  /** The message as shown (text already decrypted). Omit and pass `onSend` to send something else. */
  message?: ChatMessage;
  /** Send-in-chat mode (ShareButton "Send in Chat"): called with the picked room instead of forwarding. */
  onSend?: (roomId: string) => Promise<void>;
  /** Line under the header in send mode (what is being sent). */
  previewLabel?: string;
  heading?: string;
  /** z-index when opened over another overlay (e.g. the share sheet at 1000). */
  layer?: number;
  currentRoomId?: string;
  onClose: () => void;
  onForwarded: (roomName: string) => void;
  /** Also list people you follow (and search everyone) who you have no chat with yet; picking one opens the DM
   *  first (createChatRoom applies the student and trust rules). Send mode only. */
  includePeople?: boolean;
}

/** Pick a conversation to forward a message into. */
const ChatForwardPicker: React.FC<Props> = ({ message, onSend, previewLabel, heading, layer, currentRoomId, onClose, onForwarded, includePeople }) => {
  const uid = auth.currentUser?.uid;
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => listenToChatRooms(setRooms), []);

  // People with no chat yet: who you follow, plus anyone matching the search.
  const [followed, setFollowed] = useState<UserProfile[]>([]);
  const [found, setFound] = useState<UserProfile[]>([]);
  const people = !!includePeople && !!onSend;
  useEffect(() => {
    if (!people || !uid) return;
    let alive = true;
    fetchFollowingIds(uid, 60).then(ids => ids.length ? fetchUserProfiles(ids) : []).then(ps => { if (alive) setFollowed(ps); }).catch(() => {});
    return () => { alive = false; };
  }, [people, uid]);
  useEffect(() => {
    const q = query.trim();
    if (!people || q.length < 2) { setFound([]); return; }
    let alive = true;
    const t = setTimeout(() => { searchUsersSafe(q).then(ps => { if (alive) setFound(ps.slice(0, 12)); }).catch(() => {}); }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [people, query]);

  const postable = useMemo(() => rooms.filter(r =>
    r.id !== currentRoomId && r.type !== 'PUBLIC_LIVE' && (r as any).type !== 'SYSTEM_INBOX' &&
    ((r as any).postingPolicy !== 'PRODUCTION_LEADS' || (!!uid && ((r as any).productionLeadUids || []).includes(uid)))
  ), [rooms, currentRoomId, uid]);

  useEffect(() => {
    const others = Array.from(new Set(postable.filter(r => r.type === 'PRIVATE')
      .map(r => r.participants.find(p => p !== uid)).filter((p): p is string => !!p && !profiles[p])));
    if (!others.length) return;
    fetchUserProfiles(others).then(ps => setProfiles(prev => {
      const next = { ...prev };
      ps.forEach(p => { next[p.uid] = p; });
      return next;
    })).catch(() => {});
  }, [postable]); // eslint-disable-line react-hooks/exhaustive-deps

  const nameOf = (r: ChatRoom) => {
    if (r.type === 'PRIVATE') {
      const other = r.participants.find(p => p !== uid);
      return (other && profiles[other]?.displayName) || 'Direct message';
    }
    return r.name || 'Group chat';
  };

  const shown = postable.filter(r => !query.trim() || nameOf(r).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 60);

  const dmWith = useMemo(() => new Set(postable.filter(r => r.type === 'PRIVATE' && r.participants.length === 2)
    .map(r => r.participants.find(p => p !== uid)).filter(Boolean) as string[]), [postable, uid]);
  const q = query.trim().toLowerCase();
  const newPeople = people ? Array.from(new Map([...followed.filter(p => !q || (p.displayName || '').toLowerCase().includes(q)), ...found]
    .filter(p => p.uid && p.uid !== uid && !dmWith.has(p.uid)).map(p => [p.uid, p] as const)).values()).slice(0, 40) : [];

  const sendToPerson = async (p: UserProfile) => {
    if (busyId || !uid || !onSend) return;
    setBusyId(`u:${p.uid}`);
    setError('');
    try {
      const roomId = await createChatRoom([uid, p.uid], 'PRIVATE');
      await onSend(roomId);
      onForwarded(p.displayName || 'your friend');
    } catch (e: any) {
      setError(e?.message || 'That did not send. Try again.');
      setBusyId(null);
    }
  };

  const send = async (r: ChatRoom) => {
    if (busyId) return;
    setBusyId(r.id);
    setError('');
    try {
      if (onSend) await onSend(r.id);
      else if (message) await forwardMessage(r.id, message as any);
      onForwarded(nameOf(r));
    } catch (e: any) {
      setError(e?.message || 'That did not forward. Try again.');
      setBusyId(null);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[320] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" style={layer ? { zIndex: layer } : undefined} onClick={onClose} role="dialog" aria-modal="true" aria-label={heading || 'Forward message'}>
        <div className="w-full max-w-sm max-h-[80vh] flex flex-col rounded-2xl bg-[#121212] border border-white/10 shadow-2xl" onClick={e => e.stopPropagation()}>
          <div className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
            <Forward size={15} className="text-small-orange" />
            <h2 className="text-xs font-black uppercase tracking-widest text-white flex-1">{heading || 'Forward to…'}</h2>
            <button onClick={onClose} aria-label="Close" className="p-1 rounded-lg hover:bg-white/10"><X size={15} /></button>
          </div>
          <div className="px-4 pt-3">
            <p className="text-[11px] text-white/50 truncate mb-2">“{previewLabel || message?.text || message?.attachment?.name || 'Media'}”</p>
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
              <input id="forward-search" autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={people ? 'Search chats and people' : 'Search conversations'}
                className="w-full bg-white/[0.06] border border-white/10 rounded-xl pl-8 pr-3 py-2 text-sm text-white placeholder-white/30 outline-none focus:border-small-orange/40" />
            </div>
            {error && <p className="text-[11px] text-red-400 mt-2">{error}</p>}
          </div>
          <div className="flex-1 overflow-y-auto p-2 mt-2">
            {shown.map(r => {
              const other = r.type === 'PRIVATE' ? r.participants.find(p => p !== uid) : undefined;
              const photo = other ? profiles[other]?.photoURL : undefined;
              return (
                <button key={r.id} onClick={() => send(r)} disabled={!!busyId}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.06] disabled:opacity-50 text-left transition-colors">
                  <div className="w-8 h-8 rounded-lg overflow-hidden bg-white/10 grid place-items-center shrink-0">
                    {photo ? <UserAvatar uid={other} src={photo} alt="" className="w-full h-full object-cover" />
                      : r.type === 'PRIVATE' ? <User size={13} className="text-white/40" /> : <Hash size={13} className="text-white/40" />}
                  </div>
                  <span className="flex-1 min-w-0 text-sm text-white truncate">{nameOf(r)}</span>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-small-orange">{busyId === r.id ? 'Sending…' : 'Send'}</span>
                </button>
              );
            })}
            {newPeople.length > 0 && <p className="px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-white/40">{q ? 'People' : 'People you follow'}</p>}
            {newPeople.map(p => (
              <button key={p.uid} onClick={() => sendToPerson(p)} disabled={!!busyId}
                className="w-full flex items-center gap-3 px-3 py-2.5 min-h-[48px] rounded-xl hover:bg-white/[0.06] disabled:opacity-50 text-left transition-colors">
                <div className="w-8 h-8 rounded-lg overflow-hidden bg-white/10 grid place-items-center shrink-0">
                  {p.photoURL ? <UserAvatar uid={p.uid} src={p.photoURL} alt="" className="w-full h-full object-cover" /> : <User size={13} className="text-white/40" />}
                </div>
                <span className="flex-1 min-w-0 text-sm text-white truncate">{p.displayName || 'Plajah member'}</span>
                <span className="text-[10px] font-bold uppercase tracking-widest text-small-orange">{busyId === `u:${p.uid}` ? 'Sending…' : 'Send'}</span>
              </button>
            ))}
            {!shown.length && !newPeople.length && <p className="text-[12px] text-white/40 text-center py-8">{people && q.length < 2 ? 'No chats yet — search for a friend by name.' : people ? 'No chats or people match.' : 'No conversations match.'}</p>}
          </div>
        </div>
      </div>
    </Portal>
  );
};

export default ChatForwardPicker;
