import React, { useEffect, useMemo, useState } from 'react';
import {
  Lock, Play, Video, Music, FileText, Radio, Download, Check, Sparkles, ShoppingBag,
} from 'lucide-react';
import { SanctuaryExclusiveContent, SanctuaryMembership, SanctuaryContentKind } from '../../types';
import { listenToExclusiveContent, hasAccess } from '../../services/sanctuaryService';
import { purchaseSanctuaryUnlock } from '../../services/stripeService';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';
import SanctuaryGallery from './SanctuaryGallery';

const KIND_ICON: Record<SanctuaryContentKind, React.FC<any>> = {
  VIDEO: Video, AUDIO: Music, POST: FileText, ARTICLE: FileText, LIVE: Radio, DOWNLOAD: Download,
  PLAYLIST: Music, REMIX: Music, BOOK: FileText, FILM: Video, DELETED_SCENE: Video, BTS: Video,
  GAME: FileText, WHITEPAPER: FileText, RESEARCH: FileText, CONVERSATION: FileText, COLLAB: Music, LIVESTREAM: Radio,
};

interface Props {
  sanctuaryId: string;
  isOwner?: boolean;
  membership: SanctuaryMembership | null;
  purchasedIds: Set<string>;
  memberDiscountPct?: number;
  onPurchased: (id: string) => void;
}

const SanctuaryVault: React.FC<Props> = ({
  sanctuaryId,
  isOwner,
  membership,
  purchasedIds,
  memberDiscountPct = 0,
  onPurchased,
}) => {
  const [content, setContent] = useState<SanctuaryExclusiveContent[]>([]);
  const [unlocking, setUnlocking] = useState('');

  useEffect(() => listenToExclusiveContent(sanctuaryId, setContent), [sanctuaryId]);

  const ctx = useMemo(
    () => ({ isOwner, membership, purchasedItemIds: purchasedIds }),
    [isOwner, membership, purchasedIds],
  );

  const unlock = async (item: SanctuaryExclusiveContent) => {
    setUnlocking(item.id);
    try {
      await purchaseSanctuaryUnlock({
        creatorId: sanctuaryId,
        itemId: item.id,
        itemType: 'CONTENT',
        itemTitle: item.title,
        price: item.oneTimePrice || 0,
      });
    } catch {
      setUnlocking('');
    }
  };

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
              Shop & Vault
            </span>
            <h2 className="font-[family-name:var(--font-display)] font-bold text-2xl sm:text-3xl mt-0.5" style={{ color: BACKSTAGE_TOKENS.text }}>
              Digital downloads & drops
            </h2>
          </div>
          <div className="flex items-center gap-2 text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
            {memberDiscountPct > 0 && membership && (
              <span className="px-3 py-1 rounded-full font-semibold" style={{ background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }}>
                Members save {memberDiscountPct}%
              </span>
            )}
            <span>{content.length} {content.length === 1 ? 'item' : 'items'}</span>
          </div>
        </div>

        {content.length === 0 ? (
          <div
            className="py-14 px-6 text-center rounded-[24px]"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}` }}
          >
            <ShoppingBag size={28} className="mx-auto mb-2.5" style={{ color: BACKSTAGE_TOKENS.faint }} />
            <p className="font-[family-name:var(--font-display)] font-semibold text-base" style={{ color: BACKSTAGE_TOKENS.text }}>
              The vault is still being filled
            </p>
            <p className="text-sm mt-1" style={{ color: BACKSTAGE_TOKENS.faint }}>
              Exclusive stems, behind-the-scenes videos, and downloadable extras show up here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {content.map(item => {
              const Icon = KIND_ICON[item.type] || FileText;
              const unlocked = hasAccess(
                { accessType: item.accessType, requiredTierIds: item.requiredTierIds, isPublicPreview: item.isPublicPreview },
                item.id,
                ctx,
              );
              const type = item.accessType || (item.isPublicPreview ? 'FREE' : 'TIER');
              const basePrice = Number(item.oneTimePrice) || 0;
              const discountedPrice =
                membership && memberDiscountPct > 0 && basePrice > 0
                  ? Math.round(basePrice * (1 - memberDiscountPct / 100) * 100) / 100
                  : basePrice;

              return (
                <article
                  key={item.id}
                  className="relative rounded-[24px] overflow-hidden group flex flex-col"
                  style={{
                    background: BACKSTAGE_TOKENS.surface,
                    border: `1px solid ${BACKSTAGE_TOKENS.border}`,
                    boxShadow: BACKSTAGE_TOKENS.elev2,
                  }}
                >
                  <div className="aspect-video relative overflow-hidden" style={{ background: BACKSTAGE_TOKENS.glass3 }}>
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className={`w-full h-full object-cover transition-all duration-500 ${
                          unlocked ? 'group-hover:scale-105' : 'grayscale opacity-50'
                        }`}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Icon size={32} style={{ color: BACKSTAGE_TOKENS.faint }} />
                      </div>
                    )}

                    <div
                      data-keep-dark="true"
                      className="absolute top-3 left-3 px-2.5 py-1 rounded-full flex items-center gap-1.5 text-[11px] font-semibold text-white"
                      style={{ background: 'rgba(15,23,42,0.72)', backdropFilter: 'blur(8px)' }}
                    >
                      <Icon size={11} />
                      <span>{item.type.replace('_', ' ')}</span>
                    </div>

                    {unlocked ? (
                      <a
                        href={item.contentUrl || '#'}
                        target={item.contentUrl ? '_blank' : undefined}
                        rel="noopener noreferrer"
                        className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-all flex items-center justify-center opacity-0 group-hover:opacity-100"
                      >
                        <div className="w-12 h-12 rounded-full bg-black/65 backdrop-blur-md flex items-center justify-center text-white">
                          <Play size={18} fill="currentColor" />
                        </div>
                      </a>
                    ) : (
                      <button
                        type="button"
                        data-keep-dark="true"
                        onClick={() => type === 'ONE_TIME' && unlock(item)}
                        disabled={unlocking === item.id || type !== 'ONE_TIME'}
                        className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 backdrop-blur-[4px] text-white"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/60 flex items-center justify-center">
                          <Lock size={18} />
                        </span>
                        <span className="text-xs font-semibold px-3 py-1 rounded-full bg-black/65">
                          {type === 'ONE_TIME'
                            ? unlocking === item.id
                              ? 'Opening checkout…'
                              : `Unlock · $${discountedPrice.toFixed(discountedPrice % 1 ? 2 : 0)}`
                            : 'Members only'}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="p-4 flex flex-col gap-1.5 flex-1">
                    <h4 className="font-[family-name:var(--font-display)] font-semibold text-base leading-snug line-clamp-1" style={{ color: BACKSTAGE_TOKENS.text }}>
                      {item.title}
                    </h4>
                    {item.description && (
                      <p className="text-xs leading-relaxed line-clamp-2 flex-1" style={{ color: BACKSTAGE_TOKENS.muted }}>
                        {item.description}
                      </p>
                    )}
                    <div className="pt-1 text-xs font-semibold">
                      {type === 'FREE' || item.isPublicPreview ? (
                        <span className="inline-flex items-center gap-1" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                          <Sparkles size={12} /> Free preview
                        </span>
                      ) : type === 'ONE_TIME' ? (
                        <span className="inline-flex items-center gap-1.5" style={{ color: BACKSTAGE_TOKENS.text }}>
                          <span>${discountedPrice.toFixed(discountedPrice % 1 ? 2 : 0)} once</span>
                          {discountedPrice < basePrice && (
                            <s style={{ color: BACKSTAGE_TOKENS.faint }}>${basePrice}</s>
                          )}
                        </span>
                      ) : unlocked ? (
                        <span className="inline-flex items-center gap-1" style={{ color: BACKSTAGE_TOKENS.success }}>
                          <Check size={13} /> Unlocked with membership
                        </span>
                      ) : (
                        <span style={{ color: BACKSTAGE_TOKENS.muted }}>Included with membership</span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
            Gallery
          </span>
          <h3 className="font-[family-name:var(--font-display)] font-bold text-xl sm:text-2xl mt-0.5" style={{ color: BACKSTAGE_TOKENS.text }}>
            Media wall
          </h3>
        </div>
        <SanctuaryGallery
          sanctuaryId={sanctuaryId}
          isOwner={isOwner}
          membership={membership}
          purchasedIds={purchasedIds}
          onPurchased={onPurchased}
        />
      </section>
    </div>
  );
};

export default SanctuaryVault;
