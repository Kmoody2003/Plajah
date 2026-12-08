import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Lock, Trash2, Play, Volume2 } from 'lucide-react';
import { SanctuaryGalleryItem, SanctuaryMembership } from '../../types';
import {
  listenToSanctuaryGallery, uploadGatedSanctuaryFile, addSanctuaryGalleryItem, deleteSanctuaryGalleryItem, hasAccess,
} from '../../services/sanctuaryService';
import { purchaseSanctuaryUnlock } from '../../services/stripeService';
import { useGatedMedia } from './useGatedMedia';
import { BACKSTAGE_TOKENS, SanctuaryLockChip, SanctuaryPriceTag } from './SanctuaryIdentity';

interface Props {
  sanctuaryId: string;
  isOwner?: boolean;
  membership?: SanctuaryMembership | null;
  purchasedIds: Set<string>;
  onPurchased: (id: string) => void;
}

const kindOf = (file: File): SanctuaryGalleryItem['type'] =>
  file.type.startsWith('video') ? 'VIDEO' : file.type.startsWith('audio') ? 'AUDIO' : 'PHOTO';

const GalleryMedia: React.FC<{ item: SanctuaryGalleryItem }> = ({ item: it }) => {
  const url = useGatedMedia('sanctuaryGallery', it.id, it.url);
  if (!url) return <div className="w-full h-full animate-pulse" style={{ background: BACKSTAGE_TOKENS.glass2 }} />;
  if (it.type === 'PHOTO') return <img src={url} className="w-full h-full object-cover" alt={it.title || ''} loading="lazy" />;
  if (it.type === 'VIDEO') return <video src={url} className="w-full h-full object-cover" muted playsInline controls />;
  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-3" style={{ background: BACKSTAGE_TOKENS.glass2 }}>
      <Volume2 size={22} style={{ color: BACKSTAGE_TOKENS.eyebrow }} />
      <audio src={url} controls className="w-full h-8" />
    </div>
  );
};

const SanctuaryGallery: React.FC<Props> = ({ sanctuaryId, isOwner, membership, purchasedIds }) => {
  const [items, setItems] = useState<SanctuaryGalleryItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [unlocking, setUnlocking] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => listenToSanctuaryGallery(sanctuaryId, setItems), [sanctuaryId]);

  const ctx = { isOwner, membership, purchasedItemIds: purchasedIds };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadGatedSanctuaryFile(sanctuaryId, 'gallery', file, file.name);
      await addSanctuaryGalleryItem({ sanctuaryId, url, type: kindOf(file), title: file.name, accessType: 'TIER', requiredTierIds: [] });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const unlock = async (it: SanctuaryGalleryItem) => {
    setUnlocking(it.id);
    try {
      await purchaseSanctuaryUnlock({ creatorId: sanctuaryId, itemId: it.id, itemType: 'CONTENT', itemTitle: it.title, price: it.oneTimePrice || 0 });
    } catch {
      setUnlocking('');
    }
  };

  return (
    <div className="space-y-4">
      {isOwner && (
        <>
          <input ref={fileRef} type="file" accept="image/*,video/*,audio/*" onChange={onFile} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-50"
            style={{
              color: BACKSTAGE_TOKENS.text,
              background: BACKSTAGE_TOKENS.surface,
              border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}`,
            }}
          >
            <ImagePlus size={16} style={{ color: BACKSTAGE_TOKENS.eyebrow }} />
            {uploading ? 'Uploading…' : 'Upload to media wall'}
          </button>
        </>
      )}

      {items.length === 0 ? (
        <div
          className="py-12 text-center rounded-[24px]"
          style={{ background: BACKSTAGE_TOKENS.surface, border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}` }}
        >
          <ImagePlus size={26} className="mx-auto mb-2" style={{ color: BACKSTAGE_TOKENS.faint }} />
          <p className="text-sm font-medium" style={{ color: BACKSTAGE_TOKENS.faint }}>No media uploaded yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
          {items.map(it => {
            const open = hasAccess({ accessType: it.accessType, requiredTierIds: it.requiredTierIds }, it.id, ctx);
            return (
              <div
                key={it.id}
                className="relative rounded-2xl overflow-hidden aspect-square group"
                style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, background: BACKSTAGE_TOKENS.glass2 }}
              >
                {open ? (
                  <GalleryMedia item={it} />
                ) : (
                  <button
                    type="button"
                    data-keep-dark="true"
                    onClick={() => it.accessType === 'ONE_TIME' && unlock(it)}
                    disabled={unlocking === it.id}
                    className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65 text-white"
                  >
                    {it.thumbnailUrl && <img src={it.thumbnailUrl} className="absolute inset-0 w-full h-full object-cover opacity-30" alt="" />}
                    <Lock size={20} className="relative" />
                    <span className="relative text-xs font-semibold px-3 py-1 rounded-full bg-black/60">
                      {it.accessType === 'ONE_TIME'
                        ? unlocking === it.id
                          ? 'Unlocking…'
                          : `Unlock · $${it.oneTimePrice}`
                        : 'Members'}
                    </span>
                  </button>
                )}
                <div className="absolute top-2.5 left-2.5">
                  {it.accessType === 'ONE_TIME' ? (
                    <SanctuaryPriceTag price={it.oneTimePrice} />
                  ) : it.accessType === 'FREE' ? (
                    <SanctuaryPriceTag tier="Free" />
                  ) : (
                    <SanctuaryLockChip text="Members" />
                  )}
                </div>
                {open && it.type !== 'PHOTO' && (
                  <div className="absolute bottom-2.5 right-2.5 w-7 h-7 rounded-full bg-black/60 flex items-center justify-center text-white">
                    <Play size={13} fill="currentColor" />
                  </div>
                )}
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => deleteSanctuaryGalleryItem(it.id)}
                    aria-label="Delete item"
                    className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/70 flex items-center justify-center text-white/80 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SanctuaryGallery;
