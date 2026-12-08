import { UserAvatar } from '../avatar/UserAvatar';
import React, { useEffect, useRef, useState } from 'react';
import { Send, Lock } from 'lucide-react';
import { SanctuaryChatMessage } from '../../types';
import { listenToSanctuaryChat, sendSanctuaryChat } from '../../services/sanctuaryService';
import { auth } from '../../services/firebase';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

export interface SanctuaryChatChannel { id?: string; label: string; canAccess: boolean; }

const SanctuaryChat: React.FC<{
  sanctuaryId: string;
  canChat: boolean;
  lockReason?: string;
  channels?: SanctuaryChatChannel[];
}> = ({ sanctuaryId, canChat, lockReason = 'Join a tier to enter the lounge', channels }) => {
  const [msgs, setMsgs] = useState<SanctuaryChatMessage[]>([]);
  const [text, setText] = useState('');
  const [channelId, setChannelId] = useState<string | undefined>(undefined);
  const endRef = useRef<HTMLDivElement>(null);
  const uid = auth.currentUser?.uid;

  useEffect(() => listenToSanctuaryChat(sanctuaryId, setMsgs, channelId), [sanctuaryId, channelId]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs.length]);

  const activeChannel = channels?.find(c => c.id === channelId);
  const canPost = channels ? Boolean(activeChannel?.canAccess) : canChat;

  const send = async () => {
    if (!text.trim()) return;
    const body = text.trim();
    setText('');
    await sendSanctuaryChat(sanctuaryId, body, channelId);
  };

  return (
    <div
      className="rounded-[24px] overflow-hidden flex flex-col"
      style={{
        background: BACKSTAGE_TOKENS.surface,
        border: `1px solid ${BACKSTAGE_TOKENS.border}`,
        boxShadow: BACKSTAGE_TOKENS.elev2,
        height: 460,
      }}
    >
      {channels && channels.length > 1 && (
        <div
          className="flex items-center gap-1.5 p-2.5 border-b overflow-x-auto scrollbar-hide"
          style={{ borderColor: BACKSTAGE_TOKENS.border }}
        >
          {channels.map(ch => {
            const active = ch.id === channelId;
            return (
              <button
                key={ch.id ?? 'lounge'}
                type="button"
                onClick={() => setChannelId(ch.id)}
                className="shrink-0 min-h-[36px] flex items-center gap-1.5 px-3.5 rounded-full text-xs font-semibold transition-all"
                style={
                  active
                    ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                    : { color: BACKSTAGE_TOKENS.muted, border: `1px solid ${BACKSTAGE_TOKENS.border}` }
                }
              >
                {!ch.canAccess && <Lock size={11} />} {ch.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex-1 overflow-y-auto scrollbar-hide p-4 space-y-3">
        {msgs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-1.5 text-center">
            <p className="font-[family-name:var(--font-display)] font-semibold text-base" style={{ color: BACKSTAGE_TOKENS.text }}>
              The lounge is quiet
            </p>
            <p className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
              Be the first to say hello to the room.
            </p>
          </div>
        ) : (
          msgs.map(m => {
            const mine = m.senderId === uid;
            return (
              <div key={m.id} className={`flex items-end gap-2.5 ${mine ? 'flex-row-reverse' : ''}`}>
                <UserAvatar
                  uid={m.senderId}
                  src={m.senderPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.senderId}`}
                  className="w-7 h-7 rounded-full shrink-0"
                  alt=""
                />
                <div className={`max-w-[78%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                  <span className="text-[11px] font-medium px-1.5 mb-0.5" style={{ color: BACKSTAGE_TOKENS.faint }}>
                    {mine ? 'You' : m.senderName}
                  </span>
                  <div
                    className="px-3.5 py-2.5 rounded-2xl text-sm leading-snug"
                    style={
                      mine
                        ? { background: 'var(--pj-magenta-soft)', color: BACKSTAGE_TOKENS.text, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}` }
                        : { background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.text, border: `1px solid ${BACKSTAGE_TOKENS.border}` }
                    }
                  >
                    {m.content}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {canPost ? (
        <div className="flex items-center gap-2 p-3 border-t" style={{ borderColor: BACKSTAGE_TOKENS.border }}>
          <input
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') send(); }}
            placeholder={activeChannel ? `Message ${activeChannel.label}…` : 'Message the lounge…'}
            className="flex-1 min-h-[44px] rounded-full px-4 text-sm outline-none"
            style={{
              background: BACKSTAGE_TOKENS.glass2,
              border: `1px solid ${BACKSTAGE_TOKENS.border}`,
              color: BACKSTAGE_TOKENS.text,
            }}
          />
          <button
            type="button"
            onClick={send}
            disabled={!text.trim()}
            aria-label="Send message"
            className="w-11 h-11 rounded-full flex items-center justify-center disabled:opacity-35 shrink-0"
            style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
          >
            <Send size={16} />
          </button>
        </div>
      ) : (
        <div
          className="flex items-center justify-center gap-2 p-4 border-t text-xs font-semibold"
          style={{ borderColor: BACKSTAGE_TOKENS.border, color: BACKSTAGE_TOKENS.muted }}
        >
          <Lock size={14} style={{ color: BACKSTAGE_TOKENS.eyebrow }} />
          {activeChannel && !activeChannel.canAccess ? `${activeChannel.label} is tier-locked` : lockReason}
        </div>
      )}
    </div>
  );
};

export default SanctuaryChat;
