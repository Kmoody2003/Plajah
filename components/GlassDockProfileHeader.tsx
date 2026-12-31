/**
 * GlassDockProfileHeader — the "Glass Dock" identity block for the 2026 shell
 * redesign (gated behind {@link useShellNext}). It is a drop-in visual
 * replacement for the classic floating info block in UserProfileView: the
 * cinematic hero above it and every section below it (Pinned, Latest Releases,
 * tabs, tab content) are unchanged.
 *
 * Design: the identity floats inside a rounded glass panel (radius ~28px) with
 * backdrop-blur and a 1px brand-gradient hairline border (#6B0099 → #D40055 →
 * #FF8C00, drawn with the mask-composite technique). It LOSES NO FEATURE from
 * the classic header — avatar (+ own-profile photo upload, live dot, standing
 * VRM), the per-character rotateY flip-in display name (reused verbatim), the
 * stats row, the Pioneer badge, every action pill (own + visitor variants),
 * the social links row, the live/radio/channel strip, and the bio/quote +
 * relationship status + RSS viewer.
 *
 * Everything it needs is passed via props so the component stays presentational
 * and the classic branch in UserProfileView is left byte-for-byte intact.
 */
import React from 'react';
import { ChallengeButton } from './games/social/ChallengeButton';
import { InviteToPartyButton } from './games/together/InviteToPartyButton';
import { motion } from 'motion/react';
import {
  Camera,
  UserPlus,
  UserMinus,
  Mail,
  HeartHandshake,
  MessageSquare,
  Shield,
  Sparkles,
  Heart,
  Lock,
  AtSign,
  Rocket,
  GraduationCap,
  Ticket,
  ChevronDown,
  MoreHorizontal,
  Plus,
  LayoutGrid,
  Tv,
} from 'lucide-react';
import { UserProfile, AppView, Album, MerchItem, FeaturedProjectRef } from '../types';
import { getSocialLinks } from '../services/socialLinks';
import { resolveAcademiaHubs } from '../services/academiaHubs';
import { isPartneredStatus, statusLabel, canHaveRelationshipStatus } from '../services/relationships';
import PioneerGoldFrame from './PioneerGoldFrame';
import SafeAvatarViewer from './SafeAvatarViewer';
import { CharacterAvatarFlip } from './avatar/CharacterAvatarFlip';
import ThreeDImage from './ThreeDImage';
import ShareButton from './ShareButton';
import PlajahPlusButton from './PlajahPlusButton';
import CreateEventButton from './events/CreateEventButton';
import RssFeedViewer from './RssFeedViewer';
import BlueskyFollowButton from './profile/BlueskyFollowButton';
import ProfileFeaturedProject from './profile/ProfileFeaturedProject';
import ProfileSupportRail from './profile/ProfileSupportRail';
import ProfileOrgBanner from './elevate/ProfileOrgBanner';
import ProfileMenu, { MenuHead, MenuItem, MenuDivider, MENU_ITEM_CLS } from './profile/ProfileMenu';
import { isAdminDockOff, setAdminDockOff } from '../services/admin/adminDock';
import { TeacherBadge } from './TeacherVerification';
import {
  useRadioNowPlaying,
  useChannelNowPlaying,
  useSanctuarySummary,
  resolveFeaturedProject,
} from '../hooks/useProfileMarquee';

interface GlassDockProfileHeaderProps {
  profile: UserProfile;
  uid: string;
  isOwnProfile: boolean;
  isMobile: boolean;
  showArtistMode: boolean;
  following: boolean;
  isSubscribed: boolean;
  hasFastContent: boolean;
  onProfileUpdate: (type: 'photo' | 'cover', file: File) => void;
  onFollowToggle: () => void;
  onMailingListToggle: () => void;
  onMessage?: (uid: string) => void;
  onVisitUser: (uid: string) => void;
  onNavigate?: (view: AppView) => void;
  onOpenOrg?: (orgId: string) => void;
  onShowStatCard: () => void;
  onOpenDonation: () => void;
  onOpenPlajahPlusLanding: () => void;
  onShowFastChannel: () => void;
  onShowFastChannelManager: () => void;
  // ── Marquee (the reworked card body) ──
  /** The account's own content — already loaded by the profile, so the marquee never refetches. */
  albums: Album[];
  videos: any[];
  articles: any[];
  merch: MerchItem[];
  onOpenRadio: () => void;
  onSetFeatured: (ref: FeaturedProjectRef | null) => void;
  onPlayAlbum: (album: Album) => void;
  onOpenAlbum: (album: Album) => void;
  onOpenVideo: (video: any) => void;
  onOpenArticle: (article: any) => void;
  onOpenSanctuary: () => void;
  onOpenMerch: () => void;
  /** Why uploading isn't possible on this device (a TV), else falsy — hides Upload in the Creator menu. */
  uploadUnavailable?: string | null | false;
}

const RAIL_BTN = 'inline-flex h-[42px] items-center justify-center gap-2 rounded-full px-5 text-[13px] font-bold transition-all';
const ICON_BTN = 'inline-flex h-[42px] w-[42px] items-center justify-center rounded-full border border-white/15 bg-white/5 text-white hover:bg-white/10 transition-all';
/** The one primary action per view (Plajah DS --pj-grad-brand). */
const PRIMARY_GRADIENT = 'linear-gradient(135deg,#6B0099,#D40055)';
const RAIL_GLASS = 'border border-white/15 bg-white/5 text-white hover:bg-white/10';
const BRAND_GRADIENT = 'linear-gradient(135deg,#6B0099,#D40055 55%,#FF8C00)';

const GlassDockProfileHeader: React.FC<GlassDockProfileHeaderProps> = ({
  profile,
  uid,
  isOwnProfile,
  isMobile,
  showArtistMode,
  following,
  isSubscribed,
  hasFastContent,
  onProfileUpdate,
  onFollowToggle,
  onMailingListToggle,
  onMessage,
  onVisitUser,
  onNavigate,
  onOpenOrg,
  onShowStatCard,
  onOpenDonation,
  onOpenPlajahPlusLanding,
  onShowFastChannel,
  onShowFastChannelManager,
  albums,
  videos,
  articles,
  merch,
  onOpenRadio,
  onSetFeatured,
  onPlayAlbum,
  onOpenAlbum,
  onOpenVideo,
  onOpenArticle,
  onOpenSanctuary,
  onOpenMerch,
  uploadUnavailable,
}) => {
  const socialLinks = getSocialLinks(profile);
  const handle = (profile.username || profile.displayName || 'creator')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  // The two live surfaces the marquee previews. Gating is unchanged from the pill strip
  // this replaced — a station/channel that was never set up still shows nothing.
  const showRadio = !!profile.radioSettings?.enabled;
  const showChannel = !!(profile.fastChannelEnabled || hasFastContent || profile.liveStreamConfig?.fastChannelUrl);
  const canManageChannel = !!(profile.fastChannelEnabled || hasFastContent);

  const radioNow = useRadioNowPlaying(uid, profile, albums, showRadio);
  const channelNow = useChannelNowPlaying(uid, showChannel);
  const { sanctuary, campaign, activity } = useSanctuarySummary(uid, isOwnProfile);
  const featured = React.useMemo(
    () => resolveFeaturedProject(profile, albums, videos, articles),
    [profile, albums, videos, articles],
  );

  // "My Academia Hub" identity pill (Concept B) — role-aware, cyan when
  // school-affiliated, brand when a platform learner; popover when multi-role.
  const academiaHubs = React.useMemo(() => resolveAcademiaHubs(profile), [profile]);
  const [bioOpen, setBioOpen] = React.useState(false);
  const blueskyHandle = (profile as any).blueskyHandle as string | undefined;
  const hasSupport = !!sanctuary?.isEnabled || activity.length > 0 || !!campaign
    || (merch || []).some(m => !!m && (m.stock === undefined || m.stock > 0 || m.isDigitalAsset));
  const isTeacher = profile.accountType === 'TEACHER' || (profile as any).isTeacher || (!!profile.teacherVerification && profile.teacherVerification !== 'UNVERIFIED');

  return (
    <div className={`relative ${isMobile ? '' : ''}`}>
      {/* ── Glass dock panel: rounded, backdrop-blurred, 1px brand hairline ── */}
      <div
        className="relative overflow-hidden"
        style={{ borderRadius: 28 }}
      >
        {/* Frosted body */}
        <div
          className="absolute inset-0 backdrop-blur-2xl backdrop-saturate-150"
          style={{
            background:
              'linear-gradient(180deg, rgba(20,18,28,0.62) 0%, rgba(12,10,18,0.5) 100%)',
            borderRadius: 28,
          }}
        />
        {/* Soft brand aura */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-40"
          style={{
            background:
              'radial-gradient(120% 90% at 0% 0%, rgba(107,0,153,0.22), transparent 55%), radial-gradient(120% 90% at 100% 0%, rgba(255,140,0,0.16), transparent 55%)',
            borderRadius: 28,
          }}
        />
        {/* 1px gradient hairline border (mask-composite) */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            borderRadius: 28,
            padding: 1,
            background: BRAND_GRADIENT,
            WebkitMask:
              'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
            WebkitMaskComposite: 'xor',
            maskComposite: 'exclude',
          }}
        />

        {/* ── Dock content (Option A, 2026-12: compact header). One identity row, one Creator menu
              for the owner (every tool that used to be a pill or the "Share your creations" banner
              lives in it), one live strip, a 2-line bio, then the featured project beside
              Backstage/Store. The section tabs sit directly under this card. ── */}
        <div className={`relative z-10 ${isMobile ? 'p-4' : 'p-5 lg:p-6'}`}>
          <div className={`flex ${isMobile ? 'flex-col items-center text-center gap-3' : 'flex-row items-center gap-5'}`}>
            {/* ── Avatar ── */}
            <div className="relative group/avatar shrink-0">
              <PioneerGoldFrame
                active={!!(profile.hasSeenWelcomePackage || profile.isPioneer)}
                size="lg"
                className={isMobile ? 'w-20 h-20' : 'w-24 h-24 lg:w-28 lg:h-28'}
              >
                <div className="relative w-full h-full rounded-full overflow-hidden bg-white/5 p-[3px]" style={{ background: BRAND_GRADIENT }}>
                  <div className="relative w-full h-full rounded-full overflow-hidden bg-[#0b0910]">
                    {profile.avatar?.isActive && profile.avatar.type === 'CHARACTER' ? (
                      <CharacterAvatarFlip
                        photoUrl={profile.customPhotoURL || profile.photoURL || null}
                        characterUrl={profile.avatar.thumbnailUrl}
                        alt={profile.displayName}
                        className="w-full h-full"
                      />
                    ) : profile.avatar?.isActive ? (
                      <SafeAvatarViewer config={profile.avatar} compact autoRotate className="w-full h-full" />
                    ) : (
                      <ThreeDImage
                        src={profile.customPhotoURL || profile.photoURL || null}
                        alt={profile.displayName}
                        className="w-full h-full object-cover"
                      />
                    )}
                    {isOwnProfile && !profile.avatar?.isActive && (
                      <label className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 group-hover/avatar:opacity-100 focus-within:opacity-100 transition-all cursor-pointer backdrop-blur-md" title="Update photo">
                        <Camera size={18} aria-hidden="true" />
                        <span className="sr-only">Update photo</span>
                        <input
                          type="file"
                          className="sr-only"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) onProfileUpdate('photo', file);
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
              </PioneerGoldFrame>
              {profile.liveStreamConfig?.isActive && (
                <span className="absolute top-1 right-1 z-20 w-3.5 h-3.5 bg-red-600 rounded-full shadow-[0_0_12px_rgba(220,38,38,0.8)] border-2 border-white" title="Live now" />
              )}
            </div>

            {/* ── Identity ── */}
            <div className="flex-1 min-w-0 w-full">
              <h1
                key={uid}
                className={`font-black tracking-tight text-white leading-none select-none break-words m-0 ${isMobile ? 'text-center' : ''}`}
                style={{ fontFamily: 'Outfit, var(--font-display, inherit), sans-serif', perspective: '1200px', fontSize: isMobile ? 'clamp(1.5rem, 7vw, 2rem)' : 'clamp(1.75rem, 3.2vw, 2.5rem)', letterSpacing: '-0.03em', overflowWrap: 'anywhere' }}
              >
                {(profile.displayName ?? '').split(' ').map((word, wi, words) => {
                  const charOffset = words.slice(0, wi).reduce((acc, w) => acc + w.length, 0) + wi;
                  return (
                    <span key={wi} className="inline-block whitespace-nowrap">
                      {word.split('').map((char, ci) => (
                        <motion.span
                          key={`${uid}-${wi}-${ci}`}
                          initial={{ rotateY: 90, opacity: 0, display: 'inline-block' }}
                          animate={showArtistMode ? { rotateY: 90, opacity: 0, display: 'inline-block' } : { rotateY: 0, opacity: 1, display: 'inline-block' }}
                          transition={{ delay: showArtistMode ? 0 : 0.03 + (charOffset + ci) * 0.03, duration: 0.9, ease: 'easeOut' }}
                          style={{ transformOrigin: 'left center' }}
                        >
                          {char}
                        </motion.span>
                      ))}
                      {wi < words.length - 1 && <span>&nbsp;</span>}
                    </span>
                  );
                })}
              </h1>

              <div className={`mt-2 flex items-center gap-x-3 gap-y-1 flex-wrap text-[13px] text-white/60 ${isMobile ? 'justify-center' : ''}`}>
                <span className="inline-flex items-center gap-0.5"><AtSign size={12} className="text-small-orange" aria-hidden="true" />{handle}</span>
                <span><b className="font-semibold text-white tabular-nums">{(profile.followerCount ?? 0).toLocaleString()}</b> {profile.followerCount === 1 ? 'follower' : 'followers'}</span>
                <span><b className="font-semibold text-white tabular-nums">{(profile.followingCount ?? 0).toLocaleString()}</b> following</span>
                {typeof (profile as any).totalPlays === 'number' && (
                  <span><b className="font-semibold text-white tabular-nums">{(profile as any).totalPlays.toLocaleString()}</b> plays</span>
                )}
                <TeacherBadge profile={profile} />
                {profile.tier === 'PIONEER' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-gradient-to-r from-yellow-500 to-amber-600 rounded-full text-[10px] font-bold text-white">
                    <Sparkles size={10} aria-hidden="true" /> Pioneer
                  </span>
                )}
              </div>
            </div>

            {/* ── Actions: one primary, one share, the rest in a menu ── */}
            <div className={`flex items-center gap-2 shrink-0 flex-wrap ${isMobile ? 'justify-center w-full' : 'justify-end'}`}>
              {isOwnProfile ? (
                <>
                  <ProfileMenu
                    width={300}
                    align="right"
                    trigger={({ toggle, aria }) => (
                      <button onClick={toggle} {...aria} className={`${RAIL_BTN} text-white border border-transparent hover:brightness-110 shadow-[0_6px_22px_rgba(212,0,85,0.34)]`} style={{ background: PRIMARY_GRADIENT }}>
                        <Sparkles size={14} aria-hidden="true" /> Creator <ChevronDown size={13} aria-hidden="true" />
                      </button>
                    )}
                  >
                    {close => (
                      <>
                        <MenuHead>Publish</MenuHead>
                        {!uploadUnavailable && (
                          <MenuItem title="Upload content" sub="Albums, videos, articles" icon={<Plus size={15} />} onClick={() => { close(); window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'CREATOR' } })); }} />
                        )}
                        <MenuItem title="Manage my content" icon={<LayoutGrid size={15} />} onClick={() => { close(); window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'CONTENT_MANAGER' } })); }} />
                        {onNavigate && (
                          <MenuItem title="Plajah Create" sub="Your daily creator tools" icon={<Rocket size={15} />} onClick={() => { close(); onNavigate('CREATOR_HUB' as AppView); }} />
                        )}
                        {uploadUnavailable && <p className="px-3 py-2 text-[11px] text-white/50">{uploadUnavailable}</p>}
                        <MenuHead>Your page</MenuHead>
                        <MenuItem title="Stat Card" icon={<Sparkles size={15} />} onClick={() => { close(); onShowStatCard(); }} />
                        <MenuItem title="Manage Plajah+" sub="Memberships and perks" icon={<Heart size={15} />} onClick={() => { close(); onOpenPlajahPlusLanding(); }} />
                        {canManageChannel && (
                          <MenuItem title="Manage channel" icon={<Tv size={15} />} onClick={() => { close(); onShowFastChannelManager(); }} />
                        )}
                        {onNavigate && (
                          <MenuItem title="Avatar Studio" icon={<Sparkles size={15} />} onClick={() => { close(); onNavigate('AVATAR_STUDIO'); }} />
                        )}
                        <MenuItem
                          title="Start a Room"
                          sub="Go live with people"
                          icon={<span className="h-2 w-2 rounded-full bg-[#e23b3b]" />}
                          onClick={() => { close(); window.dispatchEvent(new CustomEvent('plajah:start-room')); }}
                        />
                        <CreateEventButton host={{ kind: 'user' }} label="Create event" className={MENU_ITEM_CLS} />
                        {(isTeacher || academiaHubs.length > 0) && <MenuHead>Work and school</MenuHead>}
                        {onNavigate && isTeacher && (
                          <MenuItem title="Teacher Dashboard" icon={<GraduationCap size={15} />} onClick={() => { close(); onNavigate('ACADEMIA_HOME'); }} />
                        )}
                        {onNavigate && academiaHubs.map(h => (
                          <MenuItem key={h.id} title={h.label} sub={h.sub} icon={<span>{h.icon}</span>} onClick={() => { close(); onNavigate(h.view); }} />
                        ))}
                        <MenuDivider />
                        <MenuItem
                          title="Welcome Package"
                          icon={<Ticket size={15} />}
                          onClick={() => { close(); window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'WELCOME_PACKAGE' } })); }}
                        />
                        {(profile.role === 'admin' || profile.role === 'staff') && (
                          <MenuItem
                            title="Admin Panel"
                            sub="Staff and admins only"
                            icon={<Shield size={15} />}
                            onClick={() => { close(); window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'ADMIN_DASHBOARD' } })); }}
                          />
                        )}
                        {(profile.role === 'admin' || profile.role === 'staff') && (
                          <MenuItem
                            title={isAdminDockOff() ? 'Turn admin pill on' : 'Turn admin pill off'}
                            sub="The floating tools, bottom right"
                            icon={<Shield size={15} />}
                            onClick={() => { close(); setAdminDockOff(!isAdminDockOff()); }}
                          />
                        )}
                      </>
                    )}
                  </ProfileMenu>
                  <ShareButton
                    title={`${profile.displayName}'s Profile`}
                    text={`Check out ${profile.displayName} on Plajah!`}
                    url={`${window.location.origin}/profile/${profile.uid}`}
                    imageUrl={profile.statCardImageUrl || profile.photoURL || profile.coverArt}
                    artist={profile.displayName}
                    iconSize={16}
                    className={ICON_BTN}
                  />
                </>
              ) : (
                <>
                  <button
                    onClick={onFollowToggle}
                    className={`${RAIL_BTN} ${following ? `${RAIL_GLASS} hover:bg-red-500/20 hover:text-red-400` : 'text-white border border-transparent hover:brightness-110 shadow-[0_6px_22px_rgba(212,0,85,0.34)]'}`}
                    style={following ? undefined : { background: PRIMARY_GRADIENT }}
                  >
                    {following ? <UserMinus size={14} aria-hidden="true" /> : <UserPlus size={14} aria-hidden="true" />}
                    {following ? 'Following' : 'Follow'}
                  </button>
                  {onMessage && (
                    <button onClick={() => onMessage(uid)} className={`${RAIL_BTN} ${RAIL_GLASS}`}>
                      <MessageSquare size={14} aria-hidden="true" /> Message
                    </button>
                  )}
                  <ShareButton
                    title={`${profile.displayName}'s Profile`}
                    text={`Check out ${profile.displayName} on Plajah!`}
                    url={`${window.location.origin}/profile/${profile.uid}`}
                    imageUrl={profile.statCardImageUrl || profile.photoURL || profile.coverArt}
                    artist={profile.displayName}
                    iconSize={16}
                    className={ICON_BTN}
                  />
                  <ProfileMenu
                    width={300}
                    align="right"
                    trigger={({ toggle, aria }) => (
                      <button onClick={toggle} {...aria} aria-label="More actions" className={ICON_BTN}>
                        <MoreHorizontal size={18} aria-hidden="true" />
                      </button>
                    )}
                  >
                    {close => (
                      <>
                        <MenuHead>More from this creator</MenuHead>
                        <div className="px-1 py-1"><PlajahPlusButton creatorId={profile.uid} creatorName={profile.displayName} isOwnProfile={false} onOpenLanding={onOpenPlajahPlusLanding} /></div>
                        <MenuItem
                          title={isSubscribed ? 'Subscribed to mailing list' : 'Mailing list'}
                          sub={isSubscribed ? 'Tap to unsubscribe' : 'Get their updates by email'}
                          icon={<Mail size={15} />}
                          onClick={() => { onMailingListToggle(); close(); }}
                        />
                        <MenuItem title="Send a gift" sub="Direct to the creator" icon={<HeartHandshake size={15} className="text-small-orange" />} onClick={() => { close(); onOpenDonation(); }} />
                        <MenuItem title="Stat Card" icon={<Sparkles size={15} />} onClick={() => { close(); onShowStatCard(); }} />
                        <MenuDivider />
                        <ChallengeButton uid={profile.uid} name={profile.displayName || 'Player'} source="profile" className={MENU_ITEM_CLS} />
                        <InviteToPartyButton uid={profile.uid} name={profile.displayName || 'Player'} label="Party" className={MENU_ITEM_CLS} />
                        {onNavigate && academiaHubs.length > 0 && <MenuDivider />}
                        {onNavigate && academiaHubs.map(h => (
                          <MenuItem key={h.id} title={h.label} sub={h.sub} icon={<span>{h.icon}</span>} onClick={() => { close(); onNavigate(h.view); }} />
                        ))}
                      </>
                    )}
                  </ProfileMenu>
                </>
              )}
            </div>
          </div>

          {/* ── Bio: two lines, "more" opens the rest ── */}
          {(profile.bio || isOwnProfile) && (
            <div className={`mt-4 max-w-3xl ${isMobile ? 'mx-auto text-center' : ''}`}>
              <p className={`m-0 text-white/60 leading-relaxed ${isMobile ? 'text-[13px]' : 'text-sm'} ${bioOpen ? '' : 'line-clamp-2'}`}>
                {profile.bio || <span className="italic text-white/30">No bio yet.</span>}
              </p>
              {profile.bio && profile.bio.length > (isMobile ? 110 : 190) && (
                <button type="button" onClick={() => setBioOpen(o => !o)} className="mt-1 text-[12px] font-semibold text-small-orange hover:underline">
                  {bioOpen ? 'Less' : 'More'}
                </button>
              )}
            </div>
          )}

          {/* ── Links row: socials, Bluesky follow, affiliations ── */}
          {(socialLinks.length > 0 || blueskyHandle) && (
            <div className={`mt-3 flex items-center gap-2 flex-wrap ${isMobile ? 'justify-center' : ''}`}>
              {!isOwnProfile && blueskyHandle && <BlueskyFollowButton handle={blueskyHandle} />}
              {socialLinks.map(s => (
                <a key={s.platform} href={s.url} target="_blank" rel="noopener noreferrer" title={s.handle}
                  className="h-[34px] inline-flex items-center px-3.5 rounded-full bg-white/[0.06] border border-white/10 text-[12px] font-semibold text-white/70 hover:text-white hover:bg-white/10 transition-all">
                  {s.label}
                </a>
              ))}
            </div>
          )}
          <ProfileOrgBanner profile={profile} isOwnProfile={isOwnProfile} isMobile={isMobile} onOpenOrg={onOpenOrg} />

          {/* Relationship status — personal accounts only */}
          {canHaveRelationshipStatus(profile) && (profile.relationshipPublic || isOwnProfile) && isPartneredStatus(profile.relationshipStatus) && (
            <div className={`mt-2 flex items-center gap-1.5 text-[12px] font-semibold text-rose-300/80 ${isMobile ? 'justify-center' : ''}`}>
              <Heart size={12} fill="currentColor" aria-hidden="true" />
              <span>
                {statusLabel(profile.relationshipStatus)}
                {profile.relationshipPartnerUid ? (
                  <> with <button onClick={() => onVisitUser(profile.relationshipPartnerUid!)} className="underline hover:text-rose-200">{profile.relationshipPartnerName || 'their partner'}</button></>
                ) : profile.relationshipPartnerName ? ` with ${profile.relationshipPartnerName}` : ''}
              </span>
              {isOwnProfile && !profile.relationshipPublic && (
                <span className="flex items-center gap-1 text-[10px] font-bold text-white/40" title="Only you can see your relationship status. Turn it on in settings to make it public."><Lock size={9} aria-hidden="true" /> Only you</span>
              )}
            </div>
          )}

          {/* ── One live strip: the station on air, plus the channel if one is set up. Shows only
                when something is actually on (the three ON AIR / RADIO / ON NOW cards it replaces). ── */}
          {(radioNow || channelNow) && (
            <div className={`mt-4 flex items-center gap-3 rounded-full px-4 py-2 ${isMobile ? 'flex-wrap justify-center rounded-3xl' : ''}`} style={{ background: 'rgba(212,0,85,0.14)' }}>
              <span className="w-2 h-2 rounded-full bg-[#D40055] shadow-[0_0_10px_#D40055] shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-bold uppercase tracking-[0.25em] text-[#FF9EC3] shrink-0">On air</span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-white">
                {radioNow
                  ? <>{radioNow.track?.title || 'Now playing'} <span className="text-white/55">— {radioNow.stationName}</span></>
                  : <>{channelNow!.title} <span className="text-white/55">— {channelNow!.channelName}</span></>}
                {radioNow && channelNow && (
                  <button type="button" onClick={onShowFastChannel} className="ml-2 text-white/55 hover:text-white hover:underline">· on {channelNow.channelName}: {channelNow.title}</button>
                )}
              </span>
              <button
                type="button"
                onClick={radioNow ? onOpenRadio : onShowFastChannel}
                className="h-[30px] shrink-0 px-3.5 rounded-full border border-white/20 text-[12px] font-bold text-white hover:bg-white/10 transition-colors"
              >
                {radioNow ? 'Listen' : 'Watch'}
              </button>
            </div>
          )}

          {/* RSS feed viewer */}
          {profile.podcastRss?.externalFeedUrl && (
            <div className="max-w-2xl mt-3">
              <RssFeedViewer feedUrl={profile.podcastRss.externalFeedUrl} feedTitle={profile.podcastRss.feedTitle} />
            </div>
          )}

          {/* ── Featured project beside Backstage / Store (stacked on phones) ── */}
          {(featured || hasSupport) && (
            <div className={`mt-5 grid gap-4 ${!isMobile && featured && hasSupport ? 'lg:grid-cols-3' : 'grid-cols-1'}`}>
              {featured && (
                <div className={!isMobile && hasSupport ? 'lg:col-span-2 min-w-0' : 'min-w-0'}>
                  <ProfileFeaturedProject
                    compact
                    featured={featured}
                    albums={albums}
                    videos={videos}
                    articles={articles}
                    isOwnProfile={isOwnProfile}
                    isMobile={isMobile}
                    onSetFeatured={onSetFeatured}
                    onPlayAlbum={onPlayAlbum}
                    onOpenAlbum={onOpenAlbum}
                    onOpenVideo={onOpenVideo}
                    onOpenArticle={onOpenArticle}
                  />
                </div>
              )}
              {hasSupport && <div className="min-w-0">
                <ProfileSupportRail
                  stacked={!!featured}
                  sanctuary={sanctuary}
                  campaign={campaign}
                  activity={activity}
                  merch={merch}
                  isOwnProfile={isOwnProfile}
                  isMobile={isMobile}
                  onOpenSanctuary={onOpenSanctuary}
                  onOpenMerch={onOpenMerch}
                />
              </div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default GlassDockProfileHeader;
