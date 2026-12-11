// "Send on Plajah": pick a conversation and the invite lands there as a Join card.
import React, { useState } from 'react';
import ChatForwardPicker from '../../chat/ChatForwardPicker';
import { sendGameInviteToRoom } from '../../../services/gamerNet/gameInviteSend';
import { gameTitle, type GameInvite } from '../../../services/gamerNet/gameInvite';

export default function SendGameInviteToChat({ invite, onClose }: { invite: GameInvite; onClose(): void }) {
  const [sentTo, setSentTo] = useState('');
  if (sentTo) return (
    <div className="fixed inset-0 z-[400] flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose} role="status">
      <div className="w-full max-w-sm rounded-2xl border border-emerald-400/40 bg-[#07110e] p-5 text-center text-white shadow-2xl">
        <div className="text-3xl">✅</div>
        <p className="mt-2 font-bold">Invite sent to {sentTo}</p>
        <p className="mt-1 text-sm text-white/65">They tap Join and sit right down at your {gameTitle(invite.game)} table.</p>
        <button type="button" onClick={onClose} className="mt-4 min-h-[44px] w-full rounded-xl bg-white/10 font-bold">Done</button>
      </div>
    </div>
  );
  return (
    <ChatForwardPicker
      heading={`Invite to ${gameTitle(invite.game)}`}
      previewLabel={`${invite.host} has invited you to play ${gameTitle(invite.game)} with them on Plajah`}
      layer={400}
      includePeople
      onSend={roomId => sendGameInviteToRoom(roomId, invite)}
      onClose={onClose}
      onForwarded={name => setSentTo(name)}
    />
  );
}
