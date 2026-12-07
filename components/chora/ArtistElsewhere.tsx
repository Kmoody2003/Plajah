// ArtistElsewhere: an artist beyond the stream. Where they post (socials they set themselves), what
// they've been sharing on Audius, and where to own their records on vinyl and CD. Store links are
// plain searches on each shop's own site: Plajah takes nothing from those sales.
import React, { useEffect, useState } from 'react';
import { ExternalLink, Disc3, Repeat2, Play } from 'lucide-react';
import type { ArchiveTrack } from '../../services/archiveContentService';
import { fetchAudiusArtistReposts, audiusTrackToNativeAlbum } from '../../services/audiusService';
import { useGlobalPlayerState } from '../../contexts/GlobalPlayerContext';

const display: React.CSSProperties = { fontFamily: "'Outfit', var(--font-display), sans-serif" };
const card: React.CSSProperties = { borderRadius: 24, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.09)' };

export interface SocialLink { label: string; url: string }

/** Socials from Audius handles and/or an album's socialLinks map, normalized to safe https links. */
export function socialLinksFrom(input: {
  twitterHandle?: string; instagramHandle?: string; tiktokHandle?: string; website?: string; donation?: string;
  socialLinks?: Record<string, string | undefined>;
}): SocialLink[] {
  const out: SocialLink[] = [];
  const clean = (h?: string) => (h || '').trim().replace(/^@/, '');
  const safe = (u?: string) => {
    const v = (u || '').trim();
    if (!v) return '';
    const withProto = /^https?:\/\//i.test(v) ? v : `https://${v}`;
    try { const url = new URL(withProto); return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : ''; } catch { return ''; }
  };
  if (clean(input.instagramHandle)) out.push({ label: 'Instagram', url: `https://instagram.com/${encodeURIComponent(clean(input.instagramHandle))}` });
  if (clean(input.twitterHandle)) out.push({ label: 'X', url: `https://x.com/${encodeURIComponent(clean(input.twitterHandle))}` });
  if (clean(input.tiktokHandle)) out.push({ label: 'TikTok', url: `https://www.tiktok.com/@${encodeURIComponent(clean(input.tiktokHandle))}` });
  if (safe(input.website)) out.push({ label: 'Website', url: safe(input.website) });
  if (safe(input.donation)) out.push({ label: 'Support', url: safe(input.donation) });
  for (const [k, v] of Object.entries(input.socialLinks || {})) {
    const u = safe(v);
    if (u && !out.some(o => o.url === u)) out.push({ label: k.charAt(0).toUpperCase() + k.slice(1), url: u });
  }
  return out;
}

/** Where to buy physical copies: each store's own search for the artist (and album, when known). */
export function physicalStoreLinks(artist: string, album?: string): SocialLink[] {
  const q = encodeURIComponent([artist, album].filter(Boolean).join(' '));
  const a = encodeURIComponent(artist);
  return [
    { label: 'Vinyl on Discogs', url: `https://www.discogs.com/search/?q=${q}&type=release&format_exact=Vinyl` },
    { label: 'CD on Discogs', url: `https://www.discogs.com/search/?q=${q}&type=release&format_exact=CD` },
    { label: 'Bandcamp', url: `https://bandcamp.com/search?q=${a}&item_type=a` },
  ];
}

interface Props {
  artistName: string;
  socials: SocialLink[];
  /** Latest release title, to aim the store searches at the new album. */
  latestAlbum?: string;
  /** Audius user id: shows what the artist has been reposting. */
  audiusUserId?: string;
  /** The artist is in this listener's collection (saved, followed or in the Locker). */
  inCollection?: boolean;
  onOpenAlbum?: (album: any) => void;
}

const ArtistElsewhere: React.FC<Props> = ({ artistName, socials, latestAlbum, audiusUserId, inCollection, onOpenAlbum }) => {
  const { playTrack } = useGlobalPlayerState();
  const [reposts, setReposts] = useState<ArchiveTrack[]>([]);
  useEffect(() => {
    if (!audiusUserId) return;
    let alive = true;
    fetchAudiusArtistReposts(audiusUserId, 6).then(r => { if (alive) setReposts(r); });
    return () => { alive = false; };
  }, [audiusUserId]);

  const stores = physicalStoreLinks(artistName, latestAlbum);
  const pill = 'inline-flex items-center gap-1.5 h-[34px] px-3.5 rounded-full text-[13px] font-semibold text-white/85 hover:text-white hover:bg-white/10 transition-colors';

  return (
    <div className="grid gap-4 normal-case text-white" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', fontFamily: 'Inter, sans-serif' }}>
      <section aria-label={`Own ${artistName} on vinyl and CD`} className="p-5 flex flex-col gap-3" style={card}>
        <div className="flex items-center gap-2.5">
          <Disc3 size={18} className="text-[#FF8C00]" aria-hidden="true" />
          <h3 className="m-0 text-base" style={{ ...display, fontWeight: 800 }}>{inCollection ? 'In your collection: own it on vinyl and CD' : 'Own it on vinyl and CD'}</h3>
        </div>
        <p className="m-0 text-xs text-white/60">{latestAlbum ? `Find “${latestAlbum}” and more from ${artistName}.` : `Find physical records from ${artistName}.`} Opens each store's site. Plajah takes nothing from these sales.</p>
        <div className="flex flex-wrap gap-2">
          {stores.map(s => (
            <a key={s.label} href={s.url} target="_blank" rel="noopener noreferrer" className={pill} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.09)' }}>
              {s.label} <ExternalLink size={12} aria-hidden="true" />
            </a>
          ))}
        </div>
      </section>

      {socials.length > 0 && (
        <section aria-label={`${artistName} elsewhere`} className="p-5 flex flex-col gap-3" style={card}>
          <h3 className="m-0 text-base" style={{ ...display, fontWeight: 800 }}>Follow {artistName} elsewhere</h3>
          <div className="flex flex-wrap gap-2">
            {socials.map(s => (
              <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className={pill} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.09)' }}>
                {s.label} <ExternalLink size={12} aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>
      )}

      {reposts.length > 0 && (
        <section aria-label={`What ${artistName} is sharing on Audius`} className="p-5 flex flex-col gap-3" style={card}>
          <div className="flex items-center gap-2.5">
            <Repeat2 size={18} className="text-[#00DAF3]" aria-hidden="true" />
            <h3 className="m-0 text-base" style={{ ...display, fontWeight: 800 }}>Sharing on Audius</h3>
          </div>
          <ul className="m-0 p-0 list-none flex flex-col gap-1">
            {reposts.map(t => (
              <li key={t.id}>
                <button type="button" onClick={() => { const a = audiusTrackToNativeAlbum(t); onOpenAlbum?.(a); playTrack(a.tracks[0], a, 'LIBRARY'); }}
                  className="w-full flex items-center gap-3 p-1.5 rounded-xl text-left hover:bg-white/[0.05]">
                  <img src={t.thumbnailUrl} alt="" loading="lazy" className="w-10 h-10 object-cover rounded-lg shrink-0" />
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold truncate">{t.title}</span><span className="block text-xs text-white/55 truncate">{t.artist}</span></span>
                  <Play size={14} className="text-white/50 shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export default ArtistElsewhere;
