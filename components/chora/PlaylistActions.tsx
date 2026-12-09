// Share and "Listen together" for curated playlists: on the cards that open one and on its page.
// Sharing is the platform ShareButton; listening together is the existing listening party.
import React from 'react';
import { Share2, Users } from 'lucide-react';
import ShareButton from '../ShareButton';
import { buildShareUrl, shareText } from '../../services/deepLinkService';
import './playlistActions.css';

export interface PlaylistShareInfo {
  id: string;
  title?: string;
  artist?: string;
  cover?: string;
}

const PlaylistShare: React.FC<PlaylistShareInfo & { className: string; label?: string; iconSize?: number }> = ({ id, title, artist, cover, className, label, iconSize = 15 }) => (
  <ShareButton
    title={title || 'Playlist'}
    artist={artist}
    text={shareText(title, artist)}
    url={buildShareUrl('playlist', id)}
    imageUrl={cover}
    contentType="music"
    className={className}
    iconSize={iconSize}
  >
    <Share2 size={iconSize} aria-hidden="true" />
    {label ? <span>{label}</span> : <span className="sr-only">Share {title || 'playlist'}</span>}
  </ShareButton>
);

// The share sheet is portalled but React still bubbles its clicks to the card, which would open the playlist.
const swallow = { onClick: (e: React.SyntheticEvent) => e.stopPropagation(), onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(), onKeyDown: (e: React.SyntheticEvent) => e.stopPropagation() };

/** Overlay for a playlist cover. The parent must be `position: relative`. */
export const PlaylistCardActions: React.FC<PlaylistShareInfo & { onListenTogether: () => void; share?: boolean }> = ({ onListenTogether, share = true, ...info }) => (
  <div className="pj-pl-card" {...swallow}>
    {share && <div className="pj-pl-card-share"><PlaylistShare {...info} className="pj-pl-onart pj-pl-round" /></div>}
    <button type="button" className="pj-pl-onart pj-pl-card-listen" onClick={onListenTogether} aria-label={`Listen together: ${info.title || 'playlist'}`}>
      <Users size={13} aria-hidden="true" /> <span>Listen together</span>
    </button>
  </div>
);

/** The same two actions as a row, for the playlist page and list-style cards. */
export const PlaylistActionBar: React.FC<PlaylistShareInfo & { onListenTogether?: () => void; hint?: boolean; className?: string }> = ({ onListenTogether, hint = true, className = '', ...info }) => (
  <div className={`pj-pl-bar ${className}`} {...swallow}>
    {hint && onListenTogether && <p className="pj-pl-hint">Better with company. Everyone hears it in sync, with chat and reactions.</p>}
    <div className="pj-pl-btns">
      {onListenTogether && (
        <button type="button" className="pj-pl-btn pj-pl-primary" onClick={onListenTogether}>
          <Users size={15} aria-hidden="true" /> <span>Listen together</span>
        </button>
      )}
      <PlaylistShare {...info} className="pj-pl-btn" label="Share playlist" />
    </div>
  </div>
);

/** Shown to the host once the room is open. */
export const PartyInvite: React.FC<{ url: string; title?: string; cover?: string; className?: string }> = ({ url, title, cover, className = '' }) => (
  <div className={`pj-pl-bar ${className}`}>
    <p className="pj-pl-hint">Your room is open. Send the link so friends can listen with you.</p>
    <div className="pj-pl-btns">
      <ShareButton
        title={`Listen to “${title || 'this playlist'}” with me`}
        text={`Listen to “${title || 'this playlist'}” with me on Plajah`}
        url={url}
        imageUrl={cover}
        contentType="music"
        className="pj-pl-btn pj-pl-primary"
      >
        <Share2 size={15} aria-hidden="true" /> <span>Share the room</span>
      </ShareButton>
    </div>
  </div>
);
