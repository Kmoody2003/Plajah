// The one-tap invite panel for Parlor table games. The table (and its code) already exists when this
// shows, so every button just sends the same link: Plajah chat, a text message on phones, the system
// share sheet, a post on your feed, or copy. Big rows, thumb-sized, no code typing for anyone.
import React, { useState } from 'react';
import { Check, Copy, Link2, MessageCircle, MessageSquareText, Megaphone, Share2 } from 'lucide-react';
import { canNativeShare, copyInvite, inviteLine, inviteUrl, isPhone, nativeShare, smsHref, inviteMessage, type GameInvite } from '../../../services/gamerNet/gameInvite';
import SendGameInviteToChat from './SendGameInviteToChat';
import { postGameInvite } from '../../../services/gamerNet/gameInviteSend';

const row = 'flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left font-bold transition active:scale-[0.99] min-h-[56px]';

export default function GameInviteSheet({ invite, compact }: { invite: GameInvite; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [picker, setPicker] = useState(false);
  const [posted, setPosted] = useState<'idle' | 'busy' | 'done' | 'err'>('idle');
  const phone = isPhone();

  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-amber-400/40 bg-black/60 p-4 text-left shadow-2xl backdrop-blur-md" data-testid="invite-sheet">
      <div className="text-center">
        <div className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-300/85">Your table is open</div>
        <p className="mt-1 text-sm text-white/80">{inviteLine(invite.host, invite.game)}</p>
      </div>
      <div className="mt-3 grid gap-2">
        <button type="button" onClick={() => setPicker(true)} data-testid="invite-chat" className={`${row} border-emerald-400/50 bg-emerald-500/20 hover:bg-emerald-500/30`}>
          <MessageCircle size={22} className="shrink-0 text-emerald-300" />
          <span><span className="block text-base">Send on Plajah</span><span className="block text-xs font-normal text-white/70">Pick a friend or chat · they tap Join and they're in</span></span>
        </button>
        {phone && (
          <a href={smsHref(inviteMessage(invite))} data-testid="invite-sms" className={`${row} border-sky-400/45 bg-sky-500/15 hover:bg-sky-500/25`}>
            <MessageSquareText size={22} className="shrink-0 text-sky-300" />
            <span><span className="block text-base">Text message</span><span className="block text-xs font-normal text-white/70">Opens your messages app with the link filled in</span></span>
          </a>
        )}
        {canNativeShare() && (
          <button type="button" onClick={() => void nativeShare(invite)} data-testid="invite-share" className={`${row} border-white/15 bg-white/5 hover:bg-white/10`}>
            <Share2 size={22} className="shrink-0 text-amber-200" />
            <span><span className="block text-base">Share…</span><span className="block text-xs font-normal text-white/70">WhatsApp, Messenger, email and more</span></span>
          </button>
        )}
        {!compact && (
          <button type="button" disabled={posted === 'busy' || posted === 'done'} data-testid="invite-post"
            onClick={async () => { setPosted('busy'); setPosted((await postGameInvite(invite)) ? 'done' : 'err'); }}
            className={`${row} border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-70`}>
            {posted === 'done' ? <Check size={22} className="shrink-0 text-emerald-300" /> : <Megaphone size={22} className="shrink-0 text-amber-200" />}
            <span><span className="block text-base">{posted === 'done' ? 'Posted to your feed' : posted === 'busy' ? 'Posting…' : 'Post to my feed'}</span>
              <span className="block text-xs font-normal text-white/70">{posted === 'err' ? 'Could not post — try again' : 'First friend to tap Join takes the seat'}</span></span>
          </button>
        )}
        <button type="button" data-testid="invite-copy"
          onClick={async () => { if (await copyInvite(invite)) { setCopied(true); setTimeout(() => setCopied(false), 1600); } }}
          className={`${row} border-white/10 bg-transparent hover:bg-white/5`}>
          {copied ? <Check size={22} className="shrink-0 text-emerald-300" /> : <Copy size={22} className="shrink-0 text-white/70" />}
          <span className="min-w-0"><span className="block text-base">{copied ? 'Link copied' : 'Copy link'}</span>
            <span className="flex items-center gap-1 truncate text-xs font-normal text-white/55"><Link2 size={11} className="shrink-0" />{inviteUrl(invite.code).replace(/^https?:\/\//, '')}</span></span>
        </button>
      </div>
      <p className="mt-3 text-center text-xs text-white/55">Table code <b className="font-mono tracking-[0.2em] text-amber-100">{invite.code}</b> · waiting for your friend to sit down…</p>
      {picker && <SendGameInviteToChat invite={invite} onClose={() => setPicker(false)} />}
    </div>
  );
}
