import React, { useState, useEffect, useRef } from 'react';
import { THEME_OPTIONS } from './settings/themeOptions';
import ThemeStudio from './settings/ThemeStudio';
import { setUserThemeSpec, isOrgThemeOptedOut, setOrgThemeOptOut } from '../services/themeRuntime';
import { resolveBgControls, BLEND_MODES } from '../services/backgroundControls';
import { previewProfile, clearProfilePreview } from '../services/appearancePreview';
import { createPortal } from 'react-dom';
import { UserProfile, Album, Video, Photo, Track, MerchItem, IPWorld, ThemeType } from '../types';
import {
  fetchUserProfile, updateUserProfile, updateLiveStreamConfig,
  fetchUserAlbums, deleteCloudAlbum, fetchUserPhotos, deletePhoto,
  bulkDeletePhotos, addPhotosToAlbum, updateAccountType, fetchArtistMerch,
  fetchUserWorlds, createIPWorld, propagateDisplayName, serverResyncDisplayName,
  updateFastChannelEnabled
} from '../services/backendService';
import { accountFlagUpdate, hasCapability, capabilitiesFor, ACCOUNT_TYPE_META, type Capability } from '../services/accountCapabilities';
import FastChannelManager from './FastChannelManager';
import LinkedStationsManager from './radio/LinkedStationsManager';
import BroadcastMultiview from './radio/BroadcastMultiview';
import ChannelLogoManager from './broadcast/ChannelLogoManager';
import BroadcastDestinations from './radio/BroadcastDestinations';

// Human labels for the capabilities shown in the "your account unlocks" panel.
const CAP_LABELS: Record<Capability, string> = {
  CREATE_MUSIC: 'Publish music', CREATE_VIDEO: 'Publish video & film', CREATE_BOOK: 'Self-publish books',
  CREATE_ARTICLE: 'Write articles', CREATE_PHOTO: 'Photo galleries', CREATE_GAME: 'Publish games',
  RUN_RADIO: 'Run a radio station', LIVE_STREAM: 'Go live', SELL_MERCH: 'Sell merch', MONETIZE: 'Monetize',
  MANAGE_BRAND: 'Manage a brand', MANAGE_ORG: 'Run an organization',
  TEACH: 'Create classrooms', ENROLL: 'Enroll in classes', PROVISION_LEARNERS: 'Provision learners',
  MANAGE_FAMILY: 'Manage family accounts', ATHLETE_PROFILE: 'Athlete profile', PARTNER_INTEGRATIONS: 'Partner integrations',
};
import StoreProductManager from './StoreProductManager';
import RelationshipSettings from './RelationshipSettings';
import { TeacherVerificationCard } from './TeacherVerification';
import { claimsTeacher } from '../services/teacherVerification';
import ProfileLinksSettings from './ProfileLinksSettings';
import MyOrgRoles from './elevate/MyOrgRoles';
import { invalidProfileLinks } from '../services/socialLinks';
import CreatorPaymentDashboard from './CreatorPaymentDashboard';
import WorldManagerView from './WorldManagerView';
import { ThemePresetManager } from './ThemePresetManager';
import {
  User, Settings, Database, Video as VideoIcon, Music, Music2, Image as ImageIcon, BookOpen,
  CreditCard, Globe, Shield, Bell, LogOut, Save, Plus, Trash2, X,
  ExternalLink, Play, Sparkles, Radio, Tv, Search, Notebook, Mail,
  CheckSquare, Square, Check, FolderPlus, LayoutGrid, Eye, EyeOff, ChevronUp, ChevronDown, Building2, ShoppingBag, Pen, Box, Heart, HeartHandshake, Trophy, Baby, DollarSign, UploadCloud, LayoutTemplate, Share2, ArrowRight,
  Film, BarChart2, FileText, Users, Activity, ChevronLeft, Fingerprint, KeyRound,
} from 'lucide-react';
import { useViewport } from '../hooks/useViewport';
import { SettingsSidebar, SettingsPhoneMenu, SettingsPageTabs, SettingsPageHeader } from './settings/SettingsNav';
import { SETTINGS_TAB_LABELS, SETTINGS_PAGES, groupOfPage, visiblePages } from './settings/settingsMap';
import FediverseSettings from './FediverseSettings';
import ConnectedServicesSettings from './ConnectedServicesSettings';
import FediverseHub from './FediverseHub';
import { motion } from 'motion/react';

import AlbumCreator from './AlbumCreator';
import BusinessLaunchModal from './business/BusinessLaunchModal';
import ContentAssetManager from './ContentAssetManager';
import { HqFilesTab } from './ContentHQ';
const ProductionRoomPicker = React.lazy(() => import('./productionRooms/ProductionRoomPicker'));
import InterestsNotebook from './InterestsNotebook';
import MailingListManager from './MailingListManager';
import FileUploader from './FileUploader';
import FilmOnboardingWizard from './FilmOnboardingWizard';
import FilmDistributionHub from './FilmDistributionHub';
import FamilyAccountManager from './FamilyAccountManager';
import FilmRightsDashboard from './FilmRightsDashboard';
import FilmAnalyticsView from './FilmAnalyticsView';
// Music Studio
import MusicDistributionHub from './MusicDistributionHub';
import ArtistRadioBuilder from './ArtistRadioBuilder';
import PodcastRssSettings from './PodcastRssSettings';
import AudioHealthPanel from './AudioHealthPanel';
import NetworkDiagnosticsPanel from './NetworkDiagnosticsPanel';
import EarlyAccessPanel from './settings/EarlyAccessPanel';
import AppThemeSettings, { useThemePrefs } from './settings/AppThemeSettings';
// Books Studio
import BookCreatorWizard from './BookCreatorWizard';
import SerialScheduler from './SerialScheduler';
import BookClubCreator from './BookClubCreator';
// Classrooms
import ClassroomAnalyticsView from './ClassroomAnalyticsView';
import CertificateGenerator from './CertificateGenerator';
import OrganizationAccountModal from './elevate/OrganizationAccountModal';
import { useFaithContentScope } from '../hooks/useFaithContentScope';
import { MyPlajahIdCard } from './PlajahIdCard';
// Content & Safety
const LazyContentSafetySettings = React.lazy(() => import('./safety/ContentSafetySettings'));
const LazyNotificationSettings = React.lazy(() => import('./NotificationSettings'));
const LazyPasskeysPanel = React.lazy(() => import('./settings/PasskeysPanel'));
const LazyPlansBillingPanel = React.lazy(() => import('./settings/PlansBillingPanel'));
const LazySupportPanel = React.lazy(() => import('./support/MyTicketsPanel'));
const loadMyOrgs = (uid: string) => import('../services/organizationService').then(m => m.fetchUserOrganizations(uid)).then(l => l.map(o => ({ id: o.id, name: o.name })));
// Settings → Plans & billing opens a store tab: the store reads ?store= when it mounts.
const openStoreTab = (tab: 'plans' | 'saved' | 'orders' | 'cart') => {
  try { window.history.pushState(null, '', `/?view=store&store=${tab}`); } catch { /* sandboxed */ }
  window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'STORE_HUB' } }));
};
// Opt-in rights layer: the switch, plus every work that already has a record.
const LazyRegistrySettings = React.lazy(() => import('./registry/RegistrySettings'));
const LazyFediverseIdentityCard = React.lazy(() => import('./networks/FediverseIdentityCard'));
const LazyNostrPanel = React.lazy(() => import('./networks/NostrPanel'));
const LazyOpenNetworksPanel = React.lazy(() => import('./networks/OpenNetworksPanel'));

interface UserDashboardProps {
  user: any;
  onBack: () => void;
  currentTheme?: ThemeType;
  onSetTheme?: (t: ThemeType) => void;
  onOpenTVStudio?: () => void;
  onOpenScriptStudio?: (format?: string) => void;
  initialTab?: string;
  /** Open an organization in OrgHub (App wires this to setOrgHubInitial + ORG_HUB view). */
  onOpenOrg?: (orgId: string) => void;
}


const UserDashboard: React.FC<UserDashboardProps> = ({ user, onBack, currentTheme, onSetTheme, onOpenTVStudio, onOpenScriptStudio, initialTab, onOpenOrg }) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [showOrgAccountModal, setShowOrgAccountModal] = useState(false);
  const [faithScope, setFaithScope] = useFaithContentScope(user?.uid);
  const [activeTab, setActiveTab] = useState<
    'ACCOUNT' | 'ASSETS' | 'PHOTOS' | 'BROADCAST' | 'PAYMENTS' | 'INTERESTS' |
    'MAILING_LIST' | 'SIDEBAR' | 'ALIASES' | 'STORE_MANAGEMENT' | 'REVENUE' |
    'WORLDS' | 'RADIO_MANAGER' | 'THEMES' | 'NETWORKS' | 'CONNECTED_SERVICES' | 'PASSKEYS' |
    'FILM_STUDIO' | 'FILM_RIGHTS' | 'FILM_ANALYTICS' |
    'MUSIC_STUDIO' | 'ARTIST_RADIO' | 'PODCAST_HUB' | 'AUDIO_HEALTH' |
    'BOOKS_STUDIO' | 'SERIAL_SCHEDULER' | 'BOOK_CLUBS' |
    'CLASSROOM_ANALYTICS' | 'CERTIFICATES' | 'SAFETY' | 'FAMILY' | 'RIGHTS_REGISTRY' |
    'NETWORK_DIAGNOSTICS' | 'PROFILE' | 'APPEARANCE' | 'NOTIFICATIONS' | 'PLANS_BILLING' | 'SUPPORT' | 'EARLY_ACCESS'
  >((initialTab as any) || 'ACCOUNT');
  // Phone-only settings shell: a touch-first drill-down replaces the sidebar. 'list' = the grouped
  // menu; 'detail' = one section full-screen with a back header. Deep-linked (initialTab) opens detail.
  const { breakpoint } = useViewport();
  // The tile grid shows the person's own pick; with Match my device on, no tile is selected.
  const { overall: themeOverall } = useThemePrefs();
  const manualTheme = themeOverall === 'AUTO' ? null : themeOverall;
  const isPhone = breakpoint === 'phone';
  const [mobileNav, setMobileNav] = useState<'list' | 'detail'>(initialTab ? 'detail' : 'list');
  const [phoneGroup, setPhoneGroup] = useState<string | null>(null);   // phone: open group screen
  const canUse = React.useCallback((cap?: string) => !cap || hasCapability(profile, cap as Capability), [profile]);
  const [showFilmWizard, setShowFilmWizard]   = useState(false);
  const [showBookWizard, setShowBookWizard]   = useState(false);
  const [showBookClubCreator, setShowBookClubCreator] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [userAlbums, setUserAlbums] = useState<Album[]>([]);
  const [userPhotos, setUserPhotos] = useState<Photo[]>([]);
  const [userMerch, setUserMerch] = useState<MerchItem[]>([]);
  const [userWorlds, setUserWorlds] = useState<IPWorld[]>([]);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [showAlbumSelector, setShowAlbumSelector] = useState(false);
  const [showCreator, setShowCreator] = useState<{ active: boolean; type?: 'MUSIC' | 'VIDEO' | 'BOOK' | 'PHOTO'; album?: Album }>({ active: false });
  const [showWorldCreator, setShowWorldCreator] = useState(false);
  const [audioHealthAlertCount, setAudioHealthAlertCount] = useState(0);

  useEffect(() => {
    loadProfile();
    loadUserAlbums();
    loadUserPhotos();
    loadUserMerch();
    loadUserWorlds();
  }, [user.uid]);

  // Leaving Settings drops any unsaved live preview (saved values come back from the profile).
  useEffect(() => () => clearProfilePreview(), []);

  const loadUserWorlds = async () => {
    const worlds = await fetchUserWorlds(user.uid);
    setUserWorlds(worlds);
  };

  // Business-page launcher (off by default; opt-in from the top of Account settings).
  const [showBusinessLaunch, setShowBusinessLaunch] = useState(false);

  // Display name at load time — compared on save so a rename can be propagated to
  // every denormalized copy across the platform (posts, comments, rooms, etc.).
  const originalDisplayNameRef = useRef<string>('');

  const loadProfile = async () => {
    const p = await fetchUserProfile(user.uid);
    setProfile(p);
    originalDisplayNameRef.current = p?.displayName || '';
  };

  const loadUserAlbums = async () => {
    const albums = await fetchUserAlbums(user.uid);
    setUserAlbums(albums);
  };

  const loadUserPhotos = async () => {
    const photos = await fetchUserPhotos(user.uid);
    setUserPhotos(photos);
  };

  const loadUserMerch = async () => {
    const merch = await fetchArtistMerch(user.uid);
    setUserMerch(merch);
  };

  const handleDeleteAlbum = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this asset?')) {
      await deleteCloudAlbum(id);
      loadUserAlbums();
    }
  };

  const handleDeletePhoto = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this photo?')) {
      await deletePhoto(id);
      loadUserPhotos();
      setSelectedPhotoIds(prev => prev.filter(pid => pid !== id));
    }
  };

  const handleSelectAll = () => {
    if (selectedPhotoIds.length === userPhotos.length) {
      setSelectedPhotoIds([]);
    } else {
      setSelectedPhotoIds(userPhotos.map(p => p.id));
    }
  };

  const handleDeleteAll = async () => {
    if (window.confirm('WARNING: This will delete ALL your uploaded photos. This action cannot be undone. Are you sure?')) {
      const allIds = userPhotos.map(p => p.id);
      await bulkDeletePhotos(allIds);
      loadUserPhotos();
      setSelectedPhotoIds([]);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedPhotoIds.length === 0) return;
    if (window.confirm(`Are you sure you want to delete ${selectedPhotoIds.length} photos?`)) {
      await bulkDeletePhotos(selectedPhotoIds);
      loadUserPhotos();
      setSelectedPhotoIds([]);
    }
  };

  const handleAddToAlbum = async (albumId: string) => {
    if (selectedPhotoIds.length === 0) return;
    try {
      await addPhotosToAlbum(albumId, selectedPhotoIds);
      alert(`Added ${selectedPhotoIds.length} photos to album`);
      setSelectedPhotoIds([]);
      setShowAlbumSelector(false);
    } catch (err) {
      console.error(err);
    }
  };

  const togglePhotoSelection = (id: string) => {
    setSelectedPhotoIds(prev => 
      prev.includes(id) ? prev.filter(pid => pid !== id) : [...prev, id]
    );
  };

  /**
   * Appearance changes (background picture/video, the on/off switches) apply the moment you make
   * them: saved straight to your account, and the app's live profile listener repaints the page.
   * They used to sit in the form as a draft until the separate Save button was pressed — so a
   * picture could be uploaded, never show, and be lost on reload.
   */
  const saveAppearance = async (patch: Partial<UserProfile>) => {
    setProfile(prev => (prev ? { ...prev, ...patch } : prev));
    previewProfile(patch);
    try { await updateUserProfile(user.uid, patch); }
    catch (err) { console.error(err); alert('Could not save that change. Please try again.'); }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const invalidLinks = invalidProfileLinks(profile.socialLinks);
    if (invalidLinks.length) {
      alert(`Check these public links before saving: ${invalidLinks.join(', ')}.`);
      return;
    }
    setIsSaving(true);
    try {
      const newName = (profile.displayName || '').trim();
      const nameChanged = !!newName && newName !== originalDisplayNameRef.current;
      await updateUserProfile(user.uid, profile);

      // A rename must read everywhere the old name was denormalized — re-sync every copy.
      if (nameChanged) {
        const res = await propagateDisplayName(user.uid, newName);
        // Server pass covers comments (collection-group) the client can't reach.
        const srv = await serverResyncDisplayName(user.uid, newName).catch(() => ({ ok: false, total: 0 }));
        originalDisplayNameRef.current = newName;
        const total = res.total + (srv.ok ? srv.total : 0);
        const extra = total > 0 ? ` Name re-synced across ${total} item${total === 1 ? '' : 's'}.` : '';
        alert(`Profile updated successfully.${extra}`);
      } else {
        alert('Profile updated successfully');
      }
    } catch (err) {
      console.error(err);
      alert('Something went wrong saving your profile. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateLiveStream = async (config: UserProfile['liveStreamConfig']) => {
    if (!profile) return;
    setIsSaving(true);
    try {
      await updateLiveStreamConfig(config);
      setProfile({ ...profile, liveStreamConfig: config });
      alert('Live stream configuration updated');
    } catch (err) {
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  // ── Live feeds are ADDITIVE: an account can run any number of live-feed URLs AND its FAST
  // channel at the same time, each with its own active/inactive toggle (no longer either/or).
  type LiveFeedEntry = { id: string; name?: string; url: string; source?: string; isActive: boolean };
  const getLiveFeeds = (): LiveFeedEntry[] => {
    const c = profile?.liveStreamConfig;
    if (c?.liveFeeds && c.liveFeeds.length) return c.liveFeeds;
    // Migrate a legacy single streamUrl into the list so existing config still shows.
    if (c?.streamUrl) return [{ id: 'legacy', name: c.title || 'Main', url: c.streamUrl, source: c.source, isActive: c.activeStreamType !== 'FAST' ? !!c.isActive : false }];
    return [];
  };
  const patchLive = (patch: Partial<NonNullable<UserProfile['liveStreamConfig']>>) => {
    if (!profile) return;
    const base = profile.liveStreamConfig || { streamUrl: '', title: '', isActive: false, source: 'Custom' };
    setProfile({ ...profile, liveStreamConfig: { ...base, ...patch } });
  };
  const setLiveFeeds = (feeds: LiveFeedEntry[]) => patchLive({ liveFeeds: feeds });
  const addLiveFeed = () => setLiveFeeds([{ id: `feed_${Date.now()}`, name: '', url: '', source: 'Custom', isActive: true }, ...getLiveFeeds()]);
  const updateLiveFeed = (id: string, patch: Partial<LiveFeedEntry>) => setLiveFeeds(getLiveFeeds().map(f => f.id === id ? { ...f, ...patch } : f));
  const removeLiveFeed = (id: string) => setLiveFeeds(getLiveFeeds().filter(f => f.id !== id));
  // FAST channel (the scheduled linear channel) — an independent broadcast source alongside live
  // feeds. Its active/inactive state IS `fastChannelEnabled` (what gates guide listing).
  const [showScheduler, setShowScheduler] = useState(false);
  const toggleFastChannel = async () => {
    if (!profile) return;
    const next = !profile.fastChannelEnabled;
    setProfile({ ...profile, fastChannelEnabled: next });
    try { await updateFastChannelEnabled(profile.uid, next); } catch (e) { console.error(e); }
  };

  const saveBroadcastConfig = () => {
    if (!profile) return;
    const c = profile.liveStreamConfig || { streamUrl: '', title: '', isActive: false, source: 'Custom' };
    const feeds = getLiveFeeds();
    const firstActive = feeds.find(f => f.isActive);
    const fastActive = !!c.fastActive;
    // Derive the legacy single-URL fields so older surfaces (LandingPage, Live Hub cards, search) keep working.
    handleUpdateLiveStream({
      ...c,
      liveFeeds: feeds,
      fastActive,
      streamUrl: firstActive?.url || c.streamUrl || '',
      source: firstActive?.source || c.source || 'Custom',
      activeStreamType: firstActive ? 'LIVE' : (fastActive ? 'FAST' : (c.activeStreamType || 'LIVE')),
      isActive: fastActive || feeds.some(f => f.isActive),
    });
  };

  if (!profile) return null;

  const whoAmI = {
    displayName: profile?.displayName || (user as any)?.displayName,
    handle: (profile as any)?.handle || (profile as any)?.username,
    avatarUrl: (profile as any)?.avatarUrl || (profile as any)?.photoURL || (user as any)?.photoURL,
  };
  const navBadges = audioHealthAlertCount > 0 ? { AUDIO_HEALTH: audioHealthAlertCount } : {};
  const goTo = (target: string) => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target } }));

  return (
    <div className="pj-settings-root flex-1 flex flex-col lg:flex-row h-screen overflow-hidden bg-[#020202] relative">
      {/* Phone: touch-first drill-down (groups → pages) replaces the sidebar. */}
      {isPhone && mobileNav === 'list' && (
        <SettingsPhoneMenu
          who={whoAmI}
          can={canUse}
          badges={navBadges}
          groupId={phoneGroup}
          onGroupChange={setPhoneGroup}
          onSelect={(id) => { setActiveTab(id as any); setMobileNav('detail'); }}
          onNavigate={goTo}
          onExit={onBack}
        />
      )}
      {/* Sidebar (desktop/tablet only) */}
      <SettingsSidebar
        who={whoAmI}
        can={canUse}
        badges={navBadges}
        activeTab={activeTab}
        onSelect={(id) => setActiveTab(id as any)}
        onNavigate={goTo}
        onExit={onBack}
        isStaff={profile?.role === 'admin' || profile?.role === 'staff'}
        onAdmin={() => goTo('ADMIN_DASHBOARD')}
      />

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-8 lg:p-16">
        {/* Phone: sticky back header for the drilled-in section. */}
        {isPhone && (
          <div className="lg:hidden sticky top-0 z-30 -mx-4 -mt-4 mb-4 px-2 py-2 bg-[#020202]/90 backdrop-blur-xl border-b border-white/8 flex items-center gap-1"
            style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
            <button onClick={() => { const g = groupOfPage(activeTab); setPhoneGroup(g && visiblePages(g, canUse).length > 1 ? g.id : null); setMobileNav('list'); }} className="h-10 pl-1 pr-2 rounded-full flex items-center gap-1 text-white active:bg-white/10" aria-label="Back">
              <ChevronLeft size={24} /><span className="text-sm font-semibold">{(() => { const g = groupOfPage(activeTab); return g && visiblePages(g, canUse).length > 1 ? g.title : 'Settings'; })()}</span>
            </button>
            <span className="ml-1 text-base font-bold text-white/90 truncate">{SETTINGS_TAB_LABELS[activeTab] || ''}</span>
          </div>
        )}
        <div className="st-page max-w-4xl mx-auto">
          <SettingsPageTabs activeTab={activeTab} can={canUse} badges={navBadges} onSelect={(id) => setActiveTab(id as any)} onNavigate={goTo} />
          <SettingsPageHeader activeTab={activeTab} />
          {showCreator.active && createPortal(
            // Portal to <body>: the dashboard sits inside motion/animated ancestors whose `transform`
            // turns `position: fixed` into "fixed relative to that ancestor", which anchored the editor
            // above the user's scroll and forced them to scroll up. Rendered at the body root it's truly
            // viewport-fixed and centered, so it opens over wherever the user is.
            <div className="fixed inset-0 z-[100] bg-black/55 p-4 lg:p-12 overflow-y-auto flex justify-center items-start" style={{ backdropFilter: 'blur(4px)' }}
              onMouseDown={(e) => { if (e.target === e.currentTarget) setShowCreator({ active: false }); }}>
              <div className="max-w-6xl w-full mx-auto relative my-auto">
                <AlbumCreator
                  onCreated={(album) => {
                    setShowCreator({ active: false });
                    loadUserAlbums();
                    // Declaring a film or TV series sends it to the Taleo experience.
                    if (album?.type === 'VIDEO') window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'MOVIES_TV' } }));
                  }}
                  onCancel={() => setShowCreator({ active: false })}
                  onMinimize={() => setShowCreator({ active: false })}
                  initialAlbum={showCreator.album || (showCreator.type ? { type: showCreator.type } as any : undefined)}
                />
              </div>
            </div>,
            document.body,
          )}
          {activeTab === 'ALIASES' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Emails & Aliases</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Manage your master email and bridge accounts</p>
              </header>

              <div className="space-y-8">
                {/* Master Email */}
                <section className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5">
                  <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-6">Master Account</h3>
                  <div className="flex items-center justify-between p-6 bg-black/40 rounded-3xl border border-white/10">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center">
                        <Shield size={24} className="text-white/40" />
                      </div>
                      <div>
                        <p className="text-sm font-black uppercase tracking-tight text-white">{profile.masterEmail || profile.email}</p>
                        <p className="text-[10px] font-black uppercase tracking-widest text-white/20">Primary Identity Account</p>
                      </div>
                    </div>
                    <button className="px-6 py-2 bg-white/5 hover:bg-white/10 rounded-full text-[9px] font-black uppercase tracking-widest text-white transition-all">Change</button>
                  </div>
                </section>

                {/* Aliases */}
                <section className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5">
                  <div className="flex items-center justify-between mb-8">
                    <h3 className="text-xs font-black uppercase tracking-widest text-small-orange">Alias Accounts</h3>
                    <button 
                      onClick={() => {
                        const email = prompt('Enter alias email:');
                        const provider = prompt('Enter provider (e.g. Gmail, OneDrive, Outlook):');
                        if (email && provider) {
                          const newAlias = { id: Math.random().toString(36).substr(2, 9), email, provider, isVerified: false };
                          setProfile({ ...profile, aliases: [...(profile.aliases || []), newAlias] });
                        }
                      }}
                      className="flex items-center gap-2 px-6 py-2 bg-white text-black rounded-full font-black text-[10px] uppercase tracking-widest hover:scale-105 transition-all"
                    >
                      <Plus size={14} /> Add Alias
                    </button>
                  </div>

                  <div className="space-y-4">
                    {(profile.aliases || []).map(alias => (
                      <div key={alias.id} className="flex items-center justify-between p-6 bg-black/40 rounded-3xl border border-white/10 group">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center">
                            <Mail size={24} className="text-white/40" />
                          </div>
                          <div>
                            <p className="text-sm font-black uppercase tracking-tight text-white">{alias.email}</p>
                            <div className="flex items-center gap-3">
                              <span className="text-[9px] font-black uppercase tracking-widest text-white/20">{alias.provider}</span>
                              {alias.isVerified ? (
                                <span className="text-[8px] font-black uppercase tracking-widest text-green-500 flex items-center gap-1">
                                  <Shield size={10} /> Verified
                                </span>
                              ) : (
                                <button className="text-[8px] font-black uppercase tracking-widest text-small-orange hover:underline">Verify Now</button>
                              )}
                            </div>
                          </div>
                        </div>
                        <button 
                          onClick={() => setProfile({ ...profile, aliases: (profile.aliases || []).filter(a => a.id !== alias.id) })}
                          className="p-3 text-white/20 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    ))}
                    {(profile.aliases || []).length === 0 && (
                      <div className="py-12 text-center opacity-20 border-2 border-dashed border-white/5 rounded-[2rem]">
                        <p className="text-[10px] font-black uppercase tracking-widest">No alias accounts connected</p>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </motion.div>
          )}
          {activeTab === 'RADIO_MANAGER' && profile && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12 pb-32">
              <header>
                <div className="flex items-center gap-4 mb-4">
                  <div className="p-3 bg-[#00DAF3]/20 rounded-2xl">
                    <Radio size={24} className="text-[#00DAF3]" />
                  </div>
                  <div>
                    <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Artist Radio Station</h1>
                    <p className="text-white/40 text-[10px] font-black uppercase tracking-widest">Personalize your broadcast & engagement</p>
                  </div>
                </div>
              </header>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Basic Settings */}
                <section className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5 space-y-6">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-black uppercase tracking-widest text-[#00DAF3]">Station Settings</h3>
                    <div 
                      onClick={() => {
                        const nextSettings = { 
                          ...profile.radioSettings, 
                          enabled: !profile.radioSettings?.enabled 
                        } as any;
                        setProfile({ ...profile, radioSettings: nextSettings });
                      }}
                      className={`w-12 h-6 rounded-full transition-all cursor-pointer relative ${profile.radioSettings?.enabled ? 'bg-[#00DAF3]' : 'bg-white/10'}`}
                    >
                      <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${profile.radioSettings?.enabled ? 'right-1' : 'left-1'}`} />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-[8px] font-black uppercase tracking-widest text-white/40 mb-2">Station Name</label>
                      <input 
                        type="text"
                        value={profile.radioSettings?.stationName || ''}
                        onChange={(e) => {
                          const nextSettings = { ...profile.radioSettings, stationName: e.target.value } as any;
                          setProfile({ ...profile, radioSettings: nextSettings });
                        }}
                        placeholder={`${profile.displayName} Radio`}
                        className="w-full p-4 bg-black/40 border border-white/10 rounded-2xl text-sm focus:border-[#00DAF3] transition-all"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[8px] font-black uppercase tracking-widest text-white/40 mb-2">Stinger Freq (Songs)</label>
                        <input 
                          type="number"
                          value={profile.radioSettings?.stingerFrequency || 5}
                          onChange={(e) => {
                            const nextSettings = { ...profile.radioSettings, stingerFrequency: parseInt(e.target.value) } as any;
                            setProfile({ ...profile, radioSettings: nextSettings });
                          }}
                          className="w-full p-4 bg-black/40 border border-white/10 rounded-2xl text-sm focus:border-[#00DAF3] transition-all"
                        />
                      </div>
                      <div>
                        <label className="block text-[8px] font-black uppercase tracking-widest text-white/40 mb-2">Ad Freq (Songs)</label>
                        <input 
                          type="number"
                          value={profile.radioSettings?.adFrequency || 20}
                          onChange={(e) => {
                            const nextSettings = { ...profile.radioSettings, adFrequency: parseInt(e.target.value) } as any;
                            setProfile({ ...profile, radioSettings: nextSettings });
                          }}
                          className="w-full p-4 bg-black/40 border border-white/10 rounded-2xl text-sm focus:border-[#00DAF3] transition-all"
                        />
                      </div>
                    </div>
                  </div>
                </section>

                {/* Automation & Events */}
                <section className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5 flex flex-col gap-6">
                   <h3 className="text-xs font-black uppercase tracking-widest text-small-orange">Live Breakout Events</h3>
                   <div className="flex-1 space-y-4">
                      {profile.radioSettings?.scheduledEvents?.map(event => (
                        <div key={event.id} className="p-4 bg-black/40 border border-white/5 rounded-2xl flex items-center justify-between">
                          <div>
                            <p className="text-[10px] font-black uppercase tracking-tight">{event.title}</p>
                            <p className="text-[8px] font-bold text-white/40 uppercase tracking-widest">
                              {new Date(event.startTime).toLocaleString()} • {event.type}
                            </p>
                          </div>
                          <button 
                            onClick={() => {
                              const nextEvents = profile.radioSettings?.scheduledEvents?.filter(e => e.id !== event.id);
                              setProfile({ ...profile, radioSettings: { ...profile.radioSettings!, scheduledEvents: nextEvents } });
                            }}
                            className="p-2 text-white/20 hover:text-red-500"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}

                      {(!profile.radioSettings?.scheduledEvents || profile.radioSettings.scheduledEvents.length === 0) && (
                        <div className="flex-1 flex flex-col items-center justify-center p-8 border-2 border-dashed border-white/5 rounded-[2rem]">
                          <Tv className="text-white/10 mb-4" size={32} />
                          <p className="text-[8px] font-bold uppercase tracking-widest text-white/20">No Events Scheduled</p>
                        </div>
                      )}
                   </div>
                   <button 
                    onClick={() => {
                      const id = Math.random().toString(36).substr(2, 9);
                      const title = prompt('Event Title:');
                      if (title) {
                        const type = window.confirm('Is this a Live Stream? (Cancel for Live Talk)') ? 'LIVE_STREAM' : 'LIVE_TALK';
                        const nextEvents = [...(profile.radioSettings?.scheduledEvents || []), { id, title, startTime: Date.now() + 3600000, type }];
                        setProfile({ ...profile, radioSettings: { ...profile.radioSettings!, scheduledEvents: nextEvents as any } });
                      }
                    }}
                    className="w-full py-4 bg-white/5 hover:bg-white/10 border border-white/10 rounded-2xl flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest transition-all"
                   >
                     <Plus size={16} /> Schedule Live Event
                   </button>
                </section>
              </div>

              {/* Media Management */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                 {/* Stingers & Drops */}
                 <section className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5 space-y-6">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-purple-400 mb-2">Drops & Stingers</h3>
                      <p className="text-[8px] font-bold text-white/40 uppercase tracking-widest mb-6">Played every {profile.radioSettings?.stingerFrequency || 5} songs</p>
                    </div>

                    <div className="space-y-3">
                      {profile.radioSettings?.stingers?.map((url, i) => (
                        <div key={i} className="group p-4 bg-black/40 border border-white/5 rounded-2xl flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center text-purple-400">
                              <Music size={14} />
                            </div>
                            <span className="text-[10px] font-bold text-white/60 truncate max-w-[150px]">{url.split('/').pop()}</span>
                          </div>
                          <button 
                            onClick={() => {
                              const next = profile.radioSettings?.stingers?.filter((_, idx) => idx !== i);
                              setProfile({ ...profile, radioSettings: { ...profile.radioSettings!, stingers: next || [] } });
                            }}
                            className="p-2 opacity-0 group-hover:opacity-100 transition-all text-white/20 hover:text-red-500"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                      <FileUploader 
                        onUploadComplete={(url) => {
                          const next = [...(profile.radioSettings?.stingers || []), url];
                          setProfile({ ...profile, radioSettings: { ...profile.radioSettings!, stingers: next } });
                        }}
                        label="Upload Stinger"
                        type="MUSIC"
                      />
                    </div>
                 </section>

                 {/* Sourced Ads */}
                 <section className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5 space-y-6">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-amber-400 mb-2">Custom Commercials</h3>
                      <p className="text-[8px] font-bold text-white/40 uppercase tracking-widest mb-6">Played every {profile.radioSettings?.adFrequency || 20} songs</p>
                    </div>

                    <div className="space-y-3">
                      {profile.radioSettings?.ads?.map((url, i) => (
                        <div key={i} className="group p-4 bg-black/40 border border-white/5 rounded-2xl flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-400">
                              <DollarSign size={14} />
                            </div>
                            <span className="text-[10px] font-bold text-white/60 truncate max-w-[150px]">{url.split('/').pop()}</span>
                          </div>
                          <button 
                            onClick={() => {
                              const next = profile.radioSettings?.ads?.filter((_, idx) => idx !== i);
                              setProfile({ ...profile, radioSettings: { ...profile.radioSettings!, ads: next || [] } });
                            }}
                            className="p-2 opacity-0 group-hover:opacity-100 transition-all text-white/20 hover:text-red-500"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                      <FileUploader 
                        onUploadComplete={(url) => {
                          const next = [...(profile.radioSettings?.ads || []), url];
                          setProfile({ ...profile, radioSettings: { ...profile.radioSettings!, ads: next } });
                        }}
                        label="Upload Advertisement"
                        type="MUSIC"
                      />
                    </div>
                 </section>
              </div>

              <div className="flex justify-end pt-8">
                <button 
                  onClick={async () => {
                    setIsSaving(true);
                    try {
                      await updateUserProfile(user.uid, { radioSettings: profile.radioSettings });
                      alert('Station settings saved successfully!');
                    } catch (err) {
                      console.error(err);
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  disabled={isSaving}
                  className="px-12 py-5 bg-gradient-to-r from-[#00DAF3] to-[#00A8FF] text-black font-black uppercase tracking-widest rounded-full shadow-2xl hover:scale-105 active:scale-95 transition-all disabled:opacity-50"
                >
                  {isSaving ? 'Synchronizing Station...' : 'Go Live / Save Content'}
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'FAMILY' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
              <header>
                <h1 className="text-5xl md:text-[8rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Family</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest mt-2">Kid accounts, parental controls & screen-time</p>
              </header>
              {user?.uid && <FamilyAccountManager guardianUid={user.uid} />}
            </motion.div>
          )}

          {activeTab === 'RIGHTS_REGISTRY' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <React.Suspense fallback={<div className="w-8 h-8 border-2 border-white/10 border-t-white rounded-full animate-spin" />}>
                <LazyRegistrySettings />
              </React.Suspense>
            </motion.div>
          )}

          {activeTab === 'SAFETY' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-5xl md:text-[8rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Content & Safety</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest mt-2">Control what you see — filters, mutes, and community guidelines</p>
              </header>
              {/* Faith content: hymns & prayers tailored to the member's church, or from every tradition. Saves immediately. */}
              <section aria-labelledby="faith-scope-title" className="p-5 rounded-3xl border border-white/10 bg-white/[0.03] space-y-3">
                <div>
                  <p id="faith-scope-title" className="text-sm font-black uppercase tracking-widest text-white">Hymns &amp; prayers</p>
                  <p className="text-[12px] text-white/50 font-medium mt-1">
                    In your church's member home, hymns and prayers follow your church's tradition. Turn this on to see them from every tradition.
                  </p>
                </div>
                <label className="flex items-center gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="w-5 h-5 accent-[#7A1FC0]"
                    checked={faithScope === 'ALL'}
                    onChange={e => {
                      const next = e.target.checked ? 'ALL' : 'ORG';
                      setFaithScope(next);
                      // The profile form below saves the whole profile, so keep its copy in step.
                      setProfile(prev => (prev ? { ...prev, faithContentScope: next } : prev));
                    }}
                  />
                  <span className="text-sm font-bold text-white">Show hymns &amp; prayers from every tradition</span>
                </label>
                <p className="text-[11px] text-white/40 m-0">{faithScope === 'ALL' ? 'On · saved to your profile' : 'Off · tailored to each church you belong to'}</p>
              </section>
              <React.Suspense fallback={<div className="w-8 h-8 border-2 border-white/10 border-t-white rounded-full animate-spin" />}>
                <LazyContentSafetySettings />
              </React.Suspense>
            </motion.div>
          )}

          {activeTab === 'NOTIFICATIONS' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
              <div className="rounded-[2rem] border border-white/5 bg-white/[0.02] overflow-hidden min-h-[70vh] flex flex-col">
                <React.Suspense fallback={<div className="m-8 w-8 h-8 border-2 border-white/10 border-t-white rounded-full animate-spin" />}>
                  <LazyNotificationSettings onClose={() => (isPhone ? setMobileNav('list') : setActiveTab('PROFILE'))} />
                </React.Suspense>
              </div>
            </motion.div>
          )}


          {(activeTab === 'PROFILE' || activeTab === 'ACCOUNT' || activeTab === 'APPEARANCE') && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">

              {activeTab === 'ACCOUNT' && (<>
              {/* Plajah ID — the permanent identity above every login (docs/plajah-id.md). */}
              <MyPlajahIdCard uid={user?.uid} />
              {/* Launch a Business Page — business capability is OFF by default; this is the opt-in. */}
              <button
                type="button"
                onClick={() => setShowBusinessLaunch(true)}
                className="w-full flex items-center gap-4 p-5 rounded-3xl border border-white/10 hover:border-white/25 transition-all text-left group"
                style={{ background: 'linear-gradient(135deg, rgba(0,112,255,0.12), rgba(255,212,0,0.10))' }}
              >
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: 'linear-gradient(135deg,#0070FF,#FFD400)' }}>
                  <Building2 size={22} className="text-white" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-black uppercase tracking-widest text-white">Launch a Business Page</p>
                  <p className="text-[11px] text-white/50 font-medium mt-0.5">Record label, film studio, publisher, real estate, restaurant, club — with built-in roles for your team.</p>
                </div>
                <ArrowRight size={18} className="text-white/40 group-hover:text-white group-hover:translate-x-1 transition-all shrink-0" />
              </button>
              </>)}


              <form onSubmit={handleUpdateProfile} className="space-y-8">
                {activeTab === 'PROFILE' && (<>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Display Name</label>
                      <input 
                        type="text" 
                        value={profile.displayName}
                        onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
                        className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Featured Artist Photo (High Quality)</label>
                      <div className="flex gap-4">
                        <input 
                          type="text" 
                          value={profile.featuredArtistPhoto || ''}
                          onChange={(e) => setProfile({ ...profile, featuredArtistPhoto: e.target.value })}
                          placeholder="https://..."
                          className="flex-1 bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                        />
                        <FileUploader 
                          type="PHOTO" 
                          onUploadComplete={(url) => setProfile({ ...profile, featuredArtistPhoto: url })}
                          className="shrink-0"
                        />
                      </div>
                    </div>
                  </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Bio / Artist Statement</label>
                  <textarea 
                    rows={4}
                    value={profile.bio || ''}
                    onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                    className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all resize-none"
                    placeholder="Tell the world about your creative vision..."
                  />
                </div>

                <RelationshipSettings
                  me={{ ...profile, uid: user.uid } as UserProfile}
                  onSwitchedToPersonal={(patch) => setProfile(prev => prev ? { ...prev, ...patch } : null)}
                />

                <ProfileLinksSettings
                  value={profile.socialLinks}
                  onChange={(socialLinks) => setProfile({ ...profile, socialLinks })}
                />

                <MyOrgRoles uid={user.uid} />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">X (Twitter) Handle</label>
                    <div className="relative">
                      <span className="absolute left-5 top-1/2 -translate-y-1/2 text-white/20 font-bold text-sm">@</span>
                      <input 
                        type="text" 
                        value={profile.xHandle || ''}
                        onChange={(e) => setProfile({ ...profile, xHandle: e.target.value.replace('@', '') })}
                        placeholder="username"
                        className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 pl-10 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">X Profile URL</label>
                    <input 
                      type="text" 
                      value={profile.xUrl || ''}
                      onChange={(e) => setProfile({ ...profile, xUrl: e.target.value })}
                      placeholder="https://x.com/username"
                      className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">X Embed HTML (Raw Signal)</label>
                  <textarea 
                    rows={4}
                    value={profile.xEmbedHtml || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const updates: Partial<typeof profile> = { xEmbedHtml: val };
                      
                      // Auto-read handle from publish code if handle is empty
                      if (val && !profile.xHandle) {
                        const handleMatch = val.match(/twitter\.com\/([^/?#\s"]+)/i);
                        if (handleMatch && handleMatch[1] && handleMatch[1] !== 'widgets.js') {
                          updates.xHandle = handleMatch[1];
                          updates.xUrl = `https://x.com/${handleMatch[1]}`;
                        }
                      }
                      
                      setProfile({ ...profile, ...updates });
                    }}
                    className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-xs font-mono outline-none focus:ring-2 ring-white/20 transition-all resize-none"
                    placeholder="Paste HTML from publish.twitter.com here..."
                  />
                  <p className="mt-3 text-[9px] font-bold text-white/40 uppercase tracking-widest ml-2 flex items-center gap-2">
                    <Sparkles size={10} className="text-small-orange" />
                    When you paste your Raw Signal (Embed Code), we will automatically attempt to read your handle and profile link.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Mastodon Handle</label>
                    <input 
                      type="text" 
                      value={profile.mastodonHandle || ''}
                      onChange={(e) => setProfile({ ...profile, mastodonHandle: e.target.value })}
                      placeholder="e.g. username"
                      className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Mastodon Instance</label>
                    <input 
                      type="text" 
                      value={profile.mastodonInstance || ''}
                      onChange={(e) => setProfile({ ...profile, mastodonInstance: e.target.value })}
                      placeholder="e.g. mastodon.social"
                      className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Bluesky Handle</label>
                    <input 
                      type="text" 
                      value={profile.blueskyHandle || ''}
                      onChange={(e) => setProfile({ ...profile, blueskyHandle: e.target.value })}
                      placeholder="e.g. username.bsky.social"
                      className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Threads Handle</label>
                    <input 
                      type="text" 
                      value={profile.threadsHandle || ''}
                      onChange={(e) => setProfile({ ...profile, threadsHandle: e.target.value })}
                      placeholder="e.g. username"
                      className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div>
                    <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Default Profile Tab</label>
                    <select 
                      value={profile.defaultProfileTab || 'FEED'}
                      onChange={(e) => setProfile({ ...profile, defaultProfileTab: e.target.value as any })}
                      className="w-full bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all appearance-none"
                    >
                    {[
                      { id: 'FEED', label: 'Social Feed' },
                      { id: 'CONTENT', label: 'Creations / Music' },
                      { id: 'ARTICLES', label: 'Articles' },
                      { id: 'PHOTOS', label: 'Photos' },
                      { id: 'VIDEOS', label: 'Videos' },
                      { id: 'TV', label: 'TV Channel' },
                      { id: 'GAMES', label: 'Games' },
                      { id: 'LIVE_CHAT', label: 'Live Chat' },
                      { id: 'MERCH', label: 'Store' },
                      { id: 'FOLLOWING', label: 'Following' },
                      { id: 'FRIENDS', label: 'Friends' },
                      { id: 'INTERESTS', label: 'Interests' },
                      { id: 'MEMBERS', label: 'Backstage' }
                    ].map(tab => (
                      <option key={tab.id} value={tab.id} className="bg-[#0a0a0a]">{tab.label}</option>
                    ))}
                  </select>
                  <p className="mt-3 text-[9px] font-bold text-white/20 uppercase tracking-widest ml-2">This is the first tab visitors will see when they land on your profile.</p>
                </div>
              </div>
                {hasCapability(profile, 'MONETIZE') && (
                <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5">
                    <div className="flex items-start justify-between gap-6 ">
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-widest text-[#c084fc] mb-1">Artist Mode Landing Page</h3>
                        <p className="text-[10px] font-bold text-white/20 uppercase tracking-widest leading-relaxed">
                          Visitors see a 30-second immersive showcase before your full profile loads.{' '}
                          <span className="text-white/30">On by default — </span>
                          <button
                            type="button"
                            onClick={() => setProfile({ ...profile, artistModeEnabled: false })}
                            className="text-[#c084fc]/60 hover:text-[#c084fc] underline underline-offset-2 transition-colors"
                          >
                            click here to turn it off
                          </button>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setProfile({ ...profile, artistModeEnabled: profile.artistModeEnabled === false ? true : false })}
                        className={`w-14 h-8 rounded-full transition-all relative shrink-0 mt-0.5 ${profile.artistModeEnabled !== false ? 'bg-[#6B0099]' : 'bg-white/10'}`}
                      >
                        <div className={`absolute top-1 w-6 h-6 rounded-full bg-white transition-all ${profile.artistModeEnabled !== false ? 'left-7' : 'left-1'}`} />
                      </button>
                    </div>
                </div>
                )}
                </>)}

                {activeTab === 'APPEARANCE' && (<>
                {onSetTheme && (
                  <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5">
                    <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-6 flex items-center gap-2">
                      <Sparkles size={14} /> Interface Theme
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {THEME_OPTIONS.map(t => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onSetTheme(t.id)}
                          className={`group relative h-24 rounded-2xl overflow-hidden border-2 transition-all ${manualTheme === t.id ? 'border-small-orange scale-[1.03] shadow-[0_0_20px_rgba(255,140,0,0.3)]' : 'border-white/10 hover:border-white/30'}`}
                          style={{ background: t.bg }}
                        >
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
                            <span className="text-[9px] font-black uppercase tracking-widest" style={{ color: t.text }}>{t.label}</span>
                            {manualTheme === t.id && (
                              <div className="w-4 h-4 rounded-full bg-small-orange flex items-center justify-center">
                                <Check size={10} className="text-white" />
                              </div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                    <p className="mt-3 text-[9px] font-bold text-white/20 uppercase tracking-widest ml-2">Theme is saved to your account and persists across devices.</p>
                  </div>
                )}
                <AppThemeSettings uid={profile?.uid} uiSettings={(profile as any)?.uiSettings} onManualTheme={onSetTheme} />

                <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5">
                  <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-2 flex items-center gap-2">
                    <Sparkles size={14} /> Custom Theme
                  </h3>
                  <p className="text-xs text-white/60 mb-5">Set your accent colours, generate a palette from any colour, and use a solid, gradient, pattern, photo, video or slideshow background. Text colours are picked for you so everything stays readable.</p>
                  {profile && (
                    <ThemeStudio
                      scope="user"
                      value={profile.themeSpec ? { ...profile.themeSpec, base: currentTheme ?? profile.themeSpec.base } : (currentTheme ? { base: currentTheme } : undefined)}
                      onBaseChange={onSetTheme}
                      uploadPath={`themes/${profile.uid}`}
                      onSave={async (spec) => {
                        await updateUserProfile(profile.uid, { themeSpec: spec });
                        setProfile({ ...profile, themeSpec: spec });
                        setUserThemeSpec(spec);
                      }}
                      footer={
                        <label className="flex items-center gap-3 text-sm text-white/80 cursor-pointer">
                          <input type="checkbox" className="w-4 h-4 accent-[#FF8C00]" defaultChecked={!isOrgThemeOptedOut('*')} onChange={e => setOrgThemeOptOut('*', !e.target.checked)} />
                          Let organizations add their colours and background on their page (my own custom theme and Light/Dark choice always win)
                        </label>
                      }
                    />
                  )}
                </div>

                <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5">
                  <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-6 flex items-center gap-2">
                    <Sparkles size={14} /> Global Theme
                  </h3>
                  <div className="space-y-8">
                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Frosted Background Image (Omnipresent)</label>
                      <div className="flex flex-col gap-4">
                        <div className="flex gap-4">
                          <input 
                            type="text" 
                            value={profile.frostedBackground || ''}
                            onChange={(e) => setProfile({ ...profile, frostedBackground: e.target.value })}
                            onBlur={(e) => saveAppearance({ frostedBackground: e.target.value.trim(), ...(e.target.value.trim() ? { customBgEnabled: true } : {}) })}
                            placeholder="https://images.unsplash.com/..."
                            className="flex-1 bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all font-mono"
                          />
                          <FileUploader 
                            type="PHOTO" 
                            onUploadComplete={(url) => saveAppearance({ frostedBackground: url, customBgEnabled: true })}
                            className="shrink-0"
                          />
                        </div>
                        {profile.frostedBackground && (
                          <div className="relative w-full h-32 rounded-2xl overflow-hidden border border-white/10 group bg-black">
                             <img loading="lazy" decoding="async" src={profile.frostedBackground || null} className="w-full h-full object-cover blur-sm opacity-50 group-hover:blur-0 group-hover:opacity-100 transition-all" />
                             <button 
                               type="button"
                               onClick={() => saveAppearance({ frostedBackground: '' })}
                               className="absolute top-2 right-2 p-2 bg-black/60 text-white rounded-full hover:bg-red-500 transition-all"
                             >
                               <Trash2 size={14} />
                             </button>
                          </div>
                        )}
                        <p className="mt-1 text-[9px] font-bold text-white/20 uppercase tracking-widest ml-2">This image will follow your visitors as a blurred, atmospheric backdrop.</p>
                      </div>
                    </div>

                    <div className="pt-8 border-t border-white/5">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 ml-2">Looping Background Video (Profile Only)</label>
                      <div className="flex flex-col gap-4">
                        <div className="flex gap-4">
                          <input 
                            type="text" 
                            value={profile.videoBackgroundUrl || ''}
                            onChange={(e) => setProfile({ ...profile, videoBackgroundUrl: e.target.value })}
                            onBlur={(e) => saveAppearance({ videoBackgroundUrl: e.target.value.trim(), ...(e.target.value.trim() ? { customBgEnabled: true } : {}) })}
                            placeholder="https://...mp4"
                            className="flex-1 bg-white/5 border border-white/10 rounded-2xl p-5 text-sm font-bold outline-none focus:ring-2 ring-white/20 transition-all font-mono"
                          />
                          <FileUploader 
                            type="VIDEO" 
                            onUploadComplete={(url) => saveAppearance({ videoBackgroundUrl: url, customBgEnabled: true })}
                            className="shrink-0"
                          />
                        </div>
                        
                        <div className="flex items-center gap-6 p-4 bg-black/40 rounded-2xl">
                          <div className="flex items-center gap-3">
                            <button 
                              type="button"
                              onClick={() => saveAppearance({ videoBackgroundBlur: profile.videoBackgroundBlur === false })}
                              className={`w-10 h-6 rounded-full transition-all relative ${profile.videoBackgroundBlur !== false ? 'bg-small-orange' : 'bg-white/10'}`}
                            >
                              <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${profile.videoBackgroundBlur !== false ? 'left-5' : 'left-1'}`} />
                            </button>
                            <span className="text-[9px] font-black uppercase tracking-widest text-white">Blur Effect</span>
                          </div>

                          <div className="flex items-center gap-3">
                            <button 
                              type="button"
                              onClick={() => saveAppearance({ videoBackgroundFrosted: profile.videoBackgroundFrosted === false })}
                              className={`w-10 h-6 rounded-full transition-all relative ${profile.videoBackgroundFrosted !== false ? 'bg-small-orange' : 'bg-white/10'}`}
                            >
                              <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${profile.videoBackgroundFrosted !== false ? 'left-5' : 'left-1'}`} />
                            </button>
                            <span className="text-[9px] font-black uppercase tracking-widest text-white">Frosted Effect</span>
                          </div>
                        </div>

                        {profile.videoBackgroundUrl && (
                          <div className="relative w-full aspect-video rounded-2xl overflow-hidden border border-white/10 bg-black group">
                             <video 
                               src={profile.videoBackgroundUrl || undefined} 
                               autoPlay muted loop playsInline
                               className={`w-full h-full object-cover transition-all duration-700 ${profile.videoBackgroundBlur !== false ? 'blur-xl scale-110' : ''}`} 
                             />
                             {profile.videoBackgroundFrosted !== false && (
                               <div className="absolute inset-0 bg-black/20 backdrop-blur-3xl" />
                             )}
                             <button 
                               type="button"
                               onClick={() => saveAppearance({ videoBackgroundUrl: '' })}
                               className="absolute top-4 right-4 p-2 bg-black/60 text-white rounded-full hover:bg-red-500 transition-all opacity-0 group-hover:opacity-100"
                             >
                               <Trash2 size={14} />
                             </button>
                          </div>
                        )}
                        <p className="mt-1 text-[9px] font-bold text-white/20 uppercase tracking-widest ml-2">Profile background video loops for visitors. Immersion filters are recommended.</p>
                      </div>
                    </div>
                  </div>
                </div>

                {(() => {
                  // Background layers: how much of the picture/video you can actually SEE under the theme.
                  const c = resolveBgControls(profile);
                  const hasStill = !!profile.frostedBackground;
                  const hasVideo = !!profile.videoBackgroundUrl;
                  type NumKey = 'bgThemeOpacity' | 'bgBlurPx' | 'bgFrostPct' | 'bgVeilPct' | 'bgUiAlphaPct';
                  const slider = (label: string, hint: string, key: NumKey, value: number, min: number, max: number, unit: string) => (
                    <label className="block">
                      <div className="flex items-baseline justify-between gap-3 mb-1">
                        <span className="text-[11px] font-black uppercase tracking-widest text-white/70">{label}</span>
                        <span className="text-xs font-bold tabular-nums text-white/60">{value}{unit}</span>
                      </div>
                      <input type="range" min={min} max={max} value={value} className="w-full accent-[#FF8C00]"
                        onChange={e => { setProfile({ ...profile, [key]: +e.target.value } as typeof profile); previewProfile({ [key]: +e.target.value } as Partial<typeof profile>); }}
                        onPointerUp={e => saveAppearance({ [key]: +(e.currentTarget as HTMLInputElement).value } as Partial<typeof profile>)}
                        onKeyUp={e => saveAppearance({ [key]: +(e.currentTarget as HTMLInputElement).value } as Partial<typeof profile>)} />
                      <div className="text-[10px] text-white/45 mt-0.5">{hint}</div>
                    </label>
                  );
                  return (
                    <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5 mb-8 space-y-6">
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-1">Background Layers</h3>
                        <p className="text-[10px] font-bold text-white/30 uppercase tracking-widest">Choose what shows, and how much of it you can see under the theme</p>
                      </div>
                      {/* Live preview: the same layer stack the page uses, so every slider moves something you can see. */}
                      {(hasStill || hasVideo) && (() => {
                        const showVideo = hasVideo && (c.source === 'video' || (c.source === 'auto' && !!profile.videoBackgroundUrl));
                        const mediaStyle: React.CSSProperties = { filter: c.blurPx ? `blur(${c.blurPx}px)` : undefined, transform: c.blurPx ? `scale(${1 + c.blurPx / 300})` : undefined };
                        return (
                          <div className="relative h-44 rounded-2xl overflow-hidden border border-white/10 bg-black">
                            {showVideo
                              ? <video src={profile.videoBackgroundUrl} autoPlay loop muted playsInline className="absolute inset-0 w-full h-full object-cover" style={mediaStyle} />
                              : <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${profile.frostedBackground})`, ...mediaStyle }} />}
                            {c.themeOpacity > 0 && <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg,var(--pj-a1,#6B0099),var(--pj-a2,#D40055))', opacity: c.themeOpacity / 100, mixBlendMode: c.blend as React.CSSProperties['mixBlendMode'] }} />}
                            {c.frostPct > 0 && <div className="absolute inset-0" style={{ backdropFilter: `blur(${Math.round(c.frostPct * 0.6)}px)`, background: `rgba(0,0,0,${(c.frostPct / 300).toFixed(3)})` }} />}
                            <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.55)', opacity: c.veilPct / 100 }} />
                            <div className="absolute left-4 bottom-4 right-4 rounded-xl border border-white/20 px-4 py-3 text-xs font-bold text-white" style={{ background: `rgba(20,20,28,${c.uiPct / 100})`, backdropFilter: 'blur(10px)' }}>
                              Preview: a panel over your background
                            </div>
                          </div>
                        );
                      })()}
                      {hasStill && hasVideo && (
                        <div>
                          <div className="text-[11px] font-black uppercase tracking-widest text-white/70 mb-2">Show</div>
                          <div className="inline-flex rounded-full border border-white/15 p-1 gap-1" role="group" aria-label="Background source">
                            {([['auto', 'Auto'], ['image', 'Still picture'], ['video', 'Video']] as const).map(([id, label]) => (
                              <button key={id} type="button" aria-pressed={c.source === id} onClick={() => saveAppearance({ bgSource: id })}
                                className="px-4 py-1.5 rounded-full text-xs font-black text-white/70">{label}</button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
                        {slider('Blur', 'Soften the picture or video itself. 0 keeps it sharp.', 'bgBlurPx', c.blurPx, 0, 60, 'px')}
                        {slider('Frost', 'A frosted-glass veil right over the media.', 'bgFrostPct', c.frostPct, 0, 100, '%')}
                        {slider('Theme colour over it', 'Lay the theme’s own gradient over the media. 0 shows the media only.', 'bgThemeOpacity', c.themeOpacity, 0, 100, '%')}
                        {slider('Readability veil', 'Tint between the background and your pages, to keep text clear.', 'bgVeilPct', c.veilPct, 0, 100, '%')}
                        {slider('Panel opacity', 'Lower it to let the background show through panels and cards.', 'bgUiAlphaPct', c.uiPct, 20, 100, '%')}
                        <label className="block">
                          <div className="text-[11px] font-black uppercase tracking-widest text-white/70 mb-1">Blend</div>
                          <select value={c.blend} disabled={c.themeOpacity === 0}
                            onChange={e => saveAppearance({ bgBlend: e.target.value })}
                            className="w-full bg-white/10 border border-white/15 rounded-xl px-3 py-2 text-sm font-bold text-white outline-none disabled:opacity-40">
                            {BLEND_MODES.map(b => <option key={b.id} value={b.id} className="bg-[#14141a]">{b.label}</option>)}
                          </select>
                          <div className="text-[10px] text-white/45 mt-0.5">How the theme colour mixes into the media (needs “Theme colour over it” above 0).</div>
                        </label>
                      </div>
                      <button type="button" className="text-xs font-bold text-white/60 underline"
                        onClick={() => saveAppearance({ bgSource: 'auto', bgThemeOpacity: 0, bgBlend: 'normal', bgBlurPx: 12, bgFrostPct: 10, bgVeilPct: 55, bgUiAlphaPct: 100 })}>
                        Reset to defaults
                      </button>
                    </div>
                  );
                })()}

                <div className="p-8 bg-white/5 rounded-[2.5rem] border border-white/5 mb-8 space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-1">Custom Background</h3>
                      <p className="text-[10px] font-bold text-white/20 uppercase tracking-widest">Show your frosted photo / video background across the app</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => saveAppearance({ customBgEnabled: profile.customBgEnabled === false })}
                      className={`w-14 h-8 rounded-full transition-all relative shrink-0 ${profile.customBgEnabled !== false ? 'bg-small-orange' : 'bg-white/10'}`}
                    >
                      <div className={`absolute top-1 w-6 h-6 rounded-full bg-white transition-all ${profile.customBgEnabled !== false ? 'left-7' : 'left-1'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-1">Custom Theme Slideshow</h3>
                      <p className="text-[10px] font-bold text-white/20 uppercase tracking-widest">Use your active theme preset photos &amp; videos as the background</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => saveAppearance({ customThemeEnabled: profile.customThemeEnabled === false })}
                      className={`w-14 h-8 rounded-full transition-all relative shrink-0 ${profile.customThemeEnabled !== false ? 'bg-small-orange' : 'bg-white/10'}`}
                    >
                      <div className={`absolute top-1 w-6 h-6 rounded-full bg-white transition-all ${profile.customThemeEnabled !== false ? 'left-7' : 'left-1'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-widest text-small-orange mb-1">Help Tooltips</h3>
                      <p className="text-[10px] font-bold text-white/20 uppercase tracking-widest">Show detailed help when hovering for 4 seconds</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProfile({ ...profile, tooltipsEnabled: !profile.tooltipsEnabled })}
                      className={`w-14 h-8 rounded-full transition-all relative shrink-0 ${profile.tooltipsEnabled ? 'bg-small-orange' : 'bg-white/10'}`}
                    >
                      <div className={`absolute top-1 w-6 h-6 rounded-full bg-white transition-all ${profile.tooltipsEnabled ? 'left-7' : 'left-1'}`} />
                    </button>
                  </div>

                </div>
                </>)}

                {activeTab === 'ACCOUNT' && (<>
                {/* Account Identity Section */}
                {showOrgAccountModal && (
                  <OrganizationAccountModal
                    linkedOrgId={(profile as any)?.linkedOrgId}
                    onClose={() => setShowOrgAccountModal(false)}
                    onOpenOrg={onOpenOrg}
                    onDone={(org) => setProfile(prev => prev ? { ...prev, accountType: 'ORGANIZATION' as any, ...accountFlagUpdate('ORGANIZATION' as any), linkedOrgId: org?.id } as any : null)}
                  />
                )}
                <section className="p-8 lg:p-12 bg-white/[0.02] border border-white/5 rounded-[3rem] mb-8">
                  <div className="flex items-center gap-4 mb-8">
                    <div className="p-4 bg-small-orange/20 rounded-2xl">
                      <Shield className="text-small-orange" size={24} />
                    </div>
                    <div>
                      <h3 className="text-2xl font-black uppercase tracking-tightest">Account Identity</h3>
                      <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Define your role on the platform</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {(['FAN', 'ARTIST', 'BRAND', 'ORGANIZATION', 'WRITER', 'STUDENT', 'TEACHER', 'PARTNER', 'ATHLETE', 'PARENT', 'CHILD'] as const)
                      // CHILD is never self-selectable (Firestore rules reject it): child accounts are
                      // created by a guardian (Family) or the learner provisioning flow.
                      .filter((type) => type !== 'CHILD' || profile.accountType === 'CHILD')
                      .map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={async () => {
                          if (type === 'ORGANIZATION') { setShowOrgAccountModal(true); return; }
                          await updateAccountType(type as any);
                          const nonPersonal = ['BRAND', 'ORGANIZATION', 'PARTNER', 'STUDENT', 'TEACHER', 'CHILD', 'EMPLOYEE'].includes(type);
                          // Mirror the SAME derived flags & relationship gating the backend just persisted,
                          // so local state matches Firestore (no more drift).
                          setProfile(prev => {
                            if (!prev) return null;
                            const relPatch: Partial<UserProfile> = {};
                            if (nonPersonal) {
                              if (
                                type === 'TEACHER' &&
                                (prev.relationshipPartnerUid || (prev.relationshipStatus && prev.relationshipStatus !== 'SINGLE'))
                              ) {
                                relPatch.personalRelationshipBackup = {
                                  relationshipStatus: prev.relationshipStatus,
                                  relationshipPartnerUid: prev.relationshipPartnerUid ?? null,
                                  relationshipPartnerName: prev.relationshipPartnerName || '',
                                  relationshipPublic: prev.relationshipPublic ?? false,
                                  relationshipSince: prev.relationshipSince,
                                };
                              }
                              relPatch.relationshipStatus = 'SINGLE';
                              relPatch.relationshipPartnerUid = null;
                              relPatch.relationshipPartnerName = '';
                              relPatch.relationshipPublic = false;
                            } else if (prev.personalRelationshipBackup) {
                              const b = prev.personalRelationshipBackup;
                              relPatch.relationshipStatus = b.relationshipStatus || 'SINGLE';
                              relPatch.relationshipPartnerUid = b.relationshipPartnerUid ?? null;
                              relPatch.relationshipPartnerName = b.relationshipPartnerName || '';
                              relPatch.relationshipPublic = b.relationshipPublic ?? false;
                              relPatch.relationshipSince = b.relationshipSince;
                              relPatch.personalRelationshipBackup = null;
                            }
                            return {
                              ...prev,
                              accountType: type as any,
                              ...accountFlagUpdate(type as any),
                              ...relPatch,
                            };
                          });
                        }}
                        className={`p-6 rounded-[2rem] border transition-all flex flex-col items-center gap-3 ${
                          profile.accountType === type 
                            ? 'bg-white text-black border-white' 
                            : 'bg-white/5 border-white/10 text-white/40 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <div className={`p-3 rounded-xl ${profile.accountType === type ? 'bg-black/10' : 'bg-white/5'}`}>
                          {type === 'FAN' && <Heart size={20} />}
                          {type === 'ARTIST' && <Sparkles size={20} />}
                          {type === 'BRAND' && <Box size={20} />}
                          {type === 'ORGANIZATION' && <Users size={20} />}
                          {type === 'WRITER' && <Pen size={20} />}
                          {type === 'STUDENT' && <Notebook size={20} />}
                          {type === 'TEACHER' && <LayoutGrid size={20} />}
                          {type === 'PARTNER' && <HeartHandshake size={20} />}
                          {type === 'ATHLETE' && <Trophy size={20} />}
                          {type === 'PARENT' && <Users size={20} />}
                          {type === 'CHILD' && <Baby size={20} />}
                        </div>
                        <span className="text-[10px] font-black uppercase tracking-widest">{type}</span>
                      </button>
                    ))}
                  </div>

                  {claimsTeacher(profile) && <div className="mt-6"><TeacherVerificationCard /></div>}

                  {/* What this account type unlocks — the capability map made visible */}
                  {profile.accountType && (
                    <div className="mt-6 p-5 rounded-[2rem] bg-white/[0.03] border border-white/10">
                      <div className="flex items-center gap-2 mb-1">
                        <Sparkles size={14} className="text-small-orange" />
                        <span className="text-[10px] font-black uppercase tracking-widest text-white">
                          Your {ACCOUNT_TYPE_META[profile.accountType].label} account unlocks
                        </span>
                      </div>
                      <p className="text-[11px] text-white/40 mb-4">{ACCOUNT_TYPE_META[profile.accountType].blurb}</p>
                      <div className="flex flex-wrap gap-2">
                        {[...capabilitiesFor(profile.accountType)].map(cap => (
                          <span key={cap} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-white/70">
                            <Check size={11} className="text-green-400" /> {CAP_LABELS[cap]}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </section>

                <section className="p-6 lg:p-8 bg-white/[0.02] border border-white/5 rounded-[2.5rem] mb-8 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-xs font-black uppercase tracking-widest text-red-400 mb-1">Delete account</h3>
                    <p className="text-[12px] text-white/50">Removes your profile and content. You will confirm on the next page before anything is deleted.</p>
                  </div>
                  <a href="/delete-account" className="px-6 py-3 rounded-full border border-red-500/35 text-red-400 text-[10px] font-black uppercase tracking-widest text-center hover:bg-red-500/10 transition-all">Delete account…</a>
                </section>
                </>)}

                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex items-center gap-3 px-10 py-5 bg-white text-black rounded-full font-black text-xs uppercase tracking-widest hover:scale-105 transition-all active:scale-95 shadow-2xl disabled:opacity-50"
                >
                  <Save size={18} /> {isSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </form>
            </motion.div>
          )}

          {activeTab === 'STORE_MANAGEMENT' && hasCapability(profile, 'SELL_MERCH') && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Store Management</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Manage your merchandise and digital content sales</p>
              </header>
              <StoreProductManager
                ownerId={user.uid}
                sellerName={user.displayName || profile?.displayName || ''}
                settings={profile.storeSettings}
                onSettingsUpdate={(settings) => setProfile(prev => prev ? { ...prev, storeSettings: settings } : null)}
              />
            </motion.div>
          )}

          {activeTab === 'REVENUE' && profile && hasCapability(profile, 'MONETIZE') && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <CreatorPaymentDashboard currentUser={profile} />
            </motion.div>
          )}

          {activeTab === 'INTERESTS' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Interest Notebook</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Define your identity and interests for personalized discovery</p>
              </header>
              <div className="bg-white/[0.02] border border-white/5 rounded-[3rem] overflow-hidden">
                <InterestsNotebook profile={profile} isOwner={true} onUpdate={setProfile} />
              </div>
            </motion.div>
          )}

          {activeTab === 'MAILING_LIST' && (
            <motion.div 
              key="mailing_list"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-12"
            >
              <header className="space-y-2">
                <h2 className="text-4xl font-black uppercase tracking-tightest">Mailing List & The Newstand</h2>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Connect directly with your audience</p>
              </header>
              <div className="bg-white/[0.02] border border-white/5 rounded-[3rem] p-10">
                <MailingListManager artistId={user.uid} />
              </div>
            </motion.div>
          )}

          {activeTab === 'WORLDS' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12 pb-24">
              <header className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                <div>
                  <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">My Worlds</h1>
                  <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Architect your IP Universes and Spaces</p>
                </div>
                <button 
                  onClick={() => setShowWorldCreator(true)}
                  className="px-8 py-4 bg-white text-black rounded-2xl font-black text-xs uppercase tracking-widest hover:scale-105 transition-transform flex items-center justify-center gap-3 shrink-0"
                >
                  <Plus size={16} /> Create A New World
                </button>
              </header>

              {showWorldCreator ? (
                <div className="bg-white/[0.02] border border-white/10 rounded-[3rem] p-6">
                  <div className="flex justify-end mb-4">
                    <button onClick={() => setShowWorldCreator(false)} className="p-4 bg-white/5 rounded-full hover:bg-white/10 text-white/40 hover:text-white">
                      <X size={20} />
                    </button>
                  </div>
                  <WorldManagerView 
                    onSave={async (w) => {
                      const newW = await createIPWorld({ ...w, creatorId: user.uid });
                      setUserWorlds([newW, ...userWorlds]);
                      setShowWorldCreator(false);
                    }} 
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                  {userWorlds.length === 0 ? (
                    <div className="col-span-full py-20 text-center border-2 border-dashed border-white/10 rounded-[3rem]">
                      <p className="text-white/40 font-black uppercase tracking-widest mb-6">You haven't created any worlds yet.</p>
                      <button onClick={() => setShowWorldCreator(true)} className="px-8 py-4 bg-white/5 rounded-2xl text-white font-bold inline-flex items-center gap-2 hover:bg-white/10">
                        <Plus size={16} /> Create First World
                      </button>
                    </div>
                  ) : (
                    userWorlds.map(w => (
                      <div key={w.id} className="relative group rounded-[2.5rem] overflow-hidden border border-white/10 aspect-video glass">
                        {w.coverImage && <img loading="lazy" decoding="async" src={w.coverImage || null} className="absolute inset-0 w-full h-full object-cover opacity-50 group-hover:opacity-70 transition-opacity" />}
                        <div className="absolute inset-0 p-8 flex flex-col justify-end bg-gradient-to-t from-black/80 to-transparent">
                          <h3 className="text-2xl font-black uppercase tracking-wider text-white mb-2">{w.name}</h3>
                          <p className="text-white/60 text-xs font-bold uppercase tracking-widest truncate">{w.description || 'No description provided'}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'ASSETS' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header className="flex items-end justify-between">
                <div>
                  <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">My Assets</h1>
                  <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Global archive of your creative deployments</p>
                </div>
                <button className="p-4 bg-white/5 rounded-2xl text-white/40 hover:text-white transition-all"><Search size={20} /></button>
              </header>

              {/* Upload CTA — always visible, type-select grid */}
              <section className="relative overflow-hidden rounded-[2.5rem] border border-white/10 bg-gradient-to-br from-white/5 to-white/0 p-10">
                {/* Decorative glow */}
                <div className="pointer-events-none absolute -top-32 -right-32 w-96 h-96 rounded-full bg-[#FF8C00]/10 blur-3xl" />
                <div className="pointer-events-none absolute -bottom-32 -left-32 w-96 h-96 rounded-full bg-[#6B0099]/10 blur-3xl" />

                <div className="relative">
                  <p className="text-[10px] font-black uppercase tracking-[0.4em] text-small-orange mb-3">Ready to publish?</p>
                  <h2 className="text-4xl md:text-6xl font-black uppercase tracking-tighter text-white leading-none mb-2">
                    Upload Your<br />Creative Work
                  </h2>
                  <p className="text-white/30 text-sm font-bold uppercase tracking-widest mb-10">
                    Choose a format — we'll handle the rest
                  </p>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {([
                      { type: 'MUSIC', label: 'Music', sub: 'Albums · Singles · Podcasts', icon: Music, color: 'from-[#FF8C00]/20 to-[#FF8C00]/5', border: 'border-[#FF8C00]/20', accent: 'text-[#FF8C00]' },
                      { type: 'VIDEO', label: 'Video', sub: 'Films · Series · Clips', icon: VideoIcon, color: 'from-[#3b82f6]/20 to-[#3b82f6]/5', border: 'border-[#3b82f6]/20', accent: 'text-[#3b82f6]' },
                      { type: 'BOOK', label: 'Books', sub: 'Novels · PDFs · ePubs', icon: BookOpen, color: 'from-[#10b981]/20 to-[#10b981]/5', border: 'border-[#10b981]/20', accent: 'text-[#10b981]' },
                      { type: 'PHOTO', label: 'Photos', sub: 'Gallery · Slideshow', icon: ImageIcon, color: 'from-[#a855f7]/20 to-[#a855f7]/5', border: 'border-[#a855f7]/20', accent: 'text-[#a855f7]' },
                    ] as const).map(({ type, label, sub, icon: Icon, color, border, accent }) => (
                      <motion.button
                        key={type}
                        whileHover={{ scale: 1.03, y: -2 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={() => setShowCreator({ active: true, type })}
                        className={`group relative flex flex-col items-start gap-4 p-6 bg-gradient-to-br ${color} border ${border} rounded-[1.75rem] text-left transition-all hover:border-white/20`}
                      >
                        <div className={`p-3 rounded-2xl bg-white/5 ${accent}`}>
                          <Icon size={24} />
                        </div>
                        <div>
                          <p className="text-base font-black uppercase tracking-tight text-white">{label}</p>
                          <p className={`text-[9px] font-black uppercase tracking-widest ${accent} opacity-70`}>{sub}</p>
                        </div>
                        <UploadCloud size={16} className="absolute top-5 right-5 text-white/10 group-hover:text-white/40 transition-colors" />
                      </motion.button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Production Rooms — persistent private creative workspace (default ON, invite-only) */}
              <section className="mb-8">
                <React.Suspense fallback={null}>
                  <ProductionRoomPicker
                    ownerScopeKind="user"
                    ownerScopeId={user.uid}
                    ownerLabel={user.displayName || 'My'}
                    mode="card"
                  />
                </React.Suspense>
              </section>

              {/* Content HQ — a private DAM for files, brand specs, and documents (per-account) */}
              <section className="mb-8">
                <div className="flex items-center gap-2 mb-3">
                  <p className="text-base font-black uppercase tracking-tight text-white">Content HQ</p>
                  <span className="text-[9px] font-black uppercase tracking-widest text-white/30">Private files & docs</span>
                </div>
                <div className="h-[520px] rounded-[1.75rem] border border-white/10 bg-white/[0.02] p-5 overflow-hidden">
                  <HqFilesTab scope={{ kind: 'user', id: user.uid }} canEdit={true} />
                </div>
              </section>

              {/* True content Asset Manager — every asset categorized across the platform */}
              <ContentAssetManager
                uid={user.uid}
                onEditAlbum={(album) => setShowCreator({ active: true, album })}
                onManageStore={() => setActiveTab('STORE_MANAGEMENT')}
                onManageSanctuary={() => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'SANCTUARY' } }))}
                onOpenProject={(kind) => {
                  const target = kind === 'Fabula' ? 'FABULA' : kind === 'Pixels' ? 'PIXELS' : kind === 'Teleprompter' ? 'TELEPROMPTER' : '';
                  if (target) window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target } }));
                }}
              />
            </motion.div>
          )}

          {activeTab === 'PHOTOS' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                <div>
                  <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Photo Management</h1>
                  <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Manage your visual media and gallery assets</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={handleSelectAll}
                      className="flex items-center gap-2 px-6 py-3 bg-white/5 text-white/60 hover:text-white rounded-xl font-black text-[10px] uppercase tracking-widest transition-all"
                    >
                      {selectedPhotoIds.length === userPhotos.length ? 'Deselect All' : 'Select All'}
                    </button>
                    {userPhotos.length > 0 && (
                      <button 
                        onClick={handleDeleteAll}
                        className="flex items-center gap-2 px-6 py-3 bg-red-600/10 text-red-500 border border-red-500/20 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-red-600/20 transition-all"
                      >
                        <Trash2 size={14} /> Delete All
                      </button>
                    )}
                  </div>
                  {selectedPhotoIds.length > 0 && (
                    <div className="flex items-center gap-2 animate-in fade-in slide-in-from-right-4">
                      <button 
                        onClick={() => setShowAlbumSelector(true)}
                        className="flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-blue-700 transition-all"
                      >
                        <FolderPlus size={14} /> Add to Album
                      </button>
                      <button 
                        onClick={handleBulkDelete}
                        className="flex items-center gap-2 px-6 py-3 bg-red-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-red-700 transition-all"
                      >
                        <Trash2 size={14} /> Delete ({selectedPhotoIds.length})
                      </button>
                      <button 
                        onClick={() => setSelectedPhotoIds([])}
                        className="p-3 bg-white/5 text-white/40 hover:text-white rounded-xl transition-all"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  <button 
                    onClick={() => setShowCreator({ active: true, type: 'PHOTO' as any })}
                    className="p-4 bg-white text-black rounded-2xl hover:scale-105 transition-all shadow-xl"
                  >
                    <Plus size={20} />
                  </button>
                </div>
              </header>

              {showAlbumSelector && (
                <div className="p-8 bg-white/5 border border-white/10 rounded-[2.5rem] animate-in zoom-in-95 duration-300">
                  <div className="flex items-center justify-between mb-6">
                    <h3 className="text-xs font-black uppercase tracking-widest text-white/40">Select Album</h3>
                    <button onClick={() => setShowAlbumSelector(false)} className="p-2 bg-white/5 hover:bg-white/10 text-white/40 hover:text-white rounded-full transition-all">
                      <X size={16} />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {userAlbums.map(album => (
                      <button 
                        key={album.id}
                        onClick={() => handleAddToAlbum(album.id)}
                        className="flex items-center gap-4 p-4 bg-white/5 border border-white/5 rounded-2xl hover:bg-white/10 transition-all text-left group"
                      >
                        <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0">
                          <img src={album.coverImage || null} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                        </div>
                        <span className="text-[10px] font-black uppercase tracking-widest truncate group-hover:text-small-orange transition-colors">{album.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {userPhotos.map(photo => (
                  <div 
                    key={photo.id} 
                    className={`group relative aspect-square rounded-2xl overflow-hidden border transition-all cursor-pointer ${selectedPhotoIds.includes(photo.id) ? 'ring-4 ring-small-orange border-small-orange' : 'border-white/5'}`}
                    onClick={() => togglePhotoSelection(photo.id)}
                  >
                    <img src={photo.url || null} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                    <div className="absolute top-4 right-4 z-10">
                      {selectedPhotoIds.includes(photo.id) ? (
                        <div className="p-2 bg-small-orange text-white rounded-lg shadow-xl">
                          <CheckSquare size={16} />
                        </div>
                      ) : (
                        <div className="p-2 bg-black/40 text-white/40 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity">
                          <Square size={16} />
                        </div>
                      )}
                    </div>
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center gap-2">
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleDeletePhoto(photo.id); }}
                        className="p-3 bg-white/10 hover:bg-white/20 rounded-xl text-white transition-all"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
                {userPhotos.length === 0 && (
                  <div className="col-span-full py-20 text-center opacity-20 border-2 border-dashed border-white/5 rounded-[3rem]">
                    <ImageIcon size={48} className="mx-auto mb-4" />
                    <p className="text-[10px] font-black uppercase tracking-widest">No photos uploaded yet.</p>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {activeTab === 'BROADCAST' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">TV & Master Control</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Manage your live stream, FAST channel, and global broadcast status</p>
              </header>

              {/* Smart Multiview — the MCR centerpiece: every output this account is broadcasting. */}
              <BroadcastMultiview profile={profile} />

              {/* Broadcast Out — simulcast destinations (Plajah+ / Business). */}
              <BroadcastDestinations
                profile={profile}
                onUpgrade={() => window.dispatchEvent(new CustomEvent('plajah:open-plajah-plus'))}
              />

              {/* TV Studio launch tile */}
              {onOpenTVStudio && (
                <button
                  onClick={onOpenTVStudio}
                  className="w-full flex items-center gap-6 p-6 rounded-[2rem] bg-gradient-to-r from-[#6B0099]/30 to-[#D40055]/20 border border-[#6B0099]/40 hover:border-[#6B0099]/70 hover:from-[#6B0099]/40 hover:to-[#D40055]/30 transition-all group text-left"
                >
                  <div className="w-14 h-14 rounded-2xl bg-[#6B0099]/30 border border-[#6B0099]/40 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Tv size={26} className="text-[#a855f7]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-base font-black text-white tracking-tight">TV Studio</p>
                    <p className="text-sm text-white/40 mt-0.5">Browser production switcher — cameras, graphics, transitions, audio mixing, EDL export</p>
                  </div>
                  <div className="px-4 py-2 rounded-xl bg-[#6B0099] text-white text-xs font-black uppercase tracking-widest shrink-0 group-hover:bg-[#7d00b4] transition-colors">
                    Open
                  </div>
                </button>
              )}

              {/* FAST Channel + Playout Scheduler — a broadcast source alongside live feeds, with its
                  own active/inactive toggle (fastChannelEnabled = guide listing) and the scheduler. */}
              <div className="w-full flex flex-col sm:flex-row items-stretch sm:items-center gap-4 p-6 rounded-[2rem] bg-white/5 border border-white/10">
                <div className="w-14 h-14 rounded-2xl bg-small-orange/20 border border-small-orange/30 flex items-center justify-center shrink-0">
                  <Radio size={24} className="text-small-orange" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-base font-black text-white tracking-tight">FAST Channel & Playout Scheduler</p>
                  <p className="text-sm text-white/40 mt-0.5">Your 24/7 linear channel — drag-and-drop programs, ad breaks, bumpers & promos; per-day schedules; as-run reports</p>
                </div>
                <button
                  onClick={toggleFastChannel}
                  className={`px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-colors shrink-0 ${profile.fastChannelEnabled ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-white/5 border-white/10 text-white/40'}`}
                >
                  {profile.fastChannelEnabled ? '● Active' : 'Inactive'}
                </button>
                <button
                  onClick={() => setShowScheduler(true)}
                  className="px-4 py-2.5 rounded-xl bg-small-orange text-white text-[10px] font-black uppercase tracking-widest shrink-0 hover:opacity-90"
                >
                  Open Scheduler
                </button>
              </div>

              {/* Channel logos — one per channel in the TV+ guide (default: profile photo, then the Plajah chevron). */}
              <ChannelLogoManager profile={profile} />

              {/* Linked internet-radio stations — bring-your-station-by-link management. */}
              <LinkedStationsManager uid={profile.uid} ownerName={profile.displayName} ownerAvatar={profile.photoURL || undefined} />

              {(() => {
                const feeds = getLiveFeeds();
                const fastUrl = profile.liveStreamConfig?.fastChannelUrl || '';
                const fastActive = !!profile.liveStreamConfig?.fastActive;
                const activeCount = feeds.filter(f => f.isActive).length + (fastActive && fastUrl ? 1 : 0);
                const anyOn = activeCount > 0;
                return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="space-y-8">
                  <div className="p-8 bg-white/5 border border-white/5 rounded-[2.5rem] space-y-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-[10px] font-black uppercase tracking-widest text-small-orange">Live Feed URLs</h3>
                        <p className="text-[9px] font-bold uppercase tracking-widest text-white/30 mt-1">YouTube / Twitch / HLS · each toggles on independently</p>
                      </div>
                      <button
                        onClick={addLiveFeed}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-small-orange text-white text-[10px] font-black uppercase tracking-widest hover:opacity-90 transition-opacity shrink-0"
                      >
                        <Plus size={14} /> Add Stream
                      </button>
                    </div>

                    <div className="space-y-3">
                      {feeds.length === 0 && (
                        <button onClick={addLiveFeed} className="w-full p-6 rounded-2xl border border-dashed border-white/15 text-[10px] font-black uppercase tracking-widest text-white/40 hover:bg-white/5 hover:text-white/60 transition-colors flex items-center justify-center gap-2">
                          <Plus size={14} /> Add your first stream URL
                        </button>
                      )}
                      {feeds.map(f => (
                        <div key={f.id} className={`p-4 rounded-2xl border space-y-3 transition-colors ${f.isActive ? 'bg-red-500/[0.06] border-red-500/25' : 'bg-black/20 border-white/10'}`}>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={f.name || ''}
                              onChange={(e) => updateLiveFeed(f.id, { name: e.target.value })}
                              className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:ring-2 ring-small-orange/40"
                              placeholder="Feed name (e.g. Main, ASL, Español)"
                            />
                            <button
                              onClick={() => updateLiveFeed(f.id, { isActive: !f.isActive })}
                              className={`px-3 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-colors shrink-0 ${f.isActive ? 'bg-red-600 border-red-500 text-white' : 'bg-white/5 border-white/10 text-white/40'}`}
                            >
                              {f.isActive ? '● Live' : 'Off'}
                            </button>
                            <button onClick={() => removeLiveFeed(f.id)} className="p-2 rounded-xl bg-red-500/10 text-red-400 hover:bg-red-500/20 shrink-0"><Trash2 size={14} /></button>
                          </div>
                          <input
                            type="text"
                            value={f.url}
                            onChange={(e) => updateLiveFeed(f.id, { url: e.target.value })}
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-[11px] outline-none focus:ring-2 ring-small-orange/40"
                            placeholder="https://…/stream.m3u8  (or YouTube / Twitch)"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-white/5 space-y-3">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-small-orange">Instant FAST Channel URL</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={fastUrl}
                          onChange={(e) => patchLive({ fastChannelUrl: e.target.value })}
                          className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-[11px] outline-none focus:ring-2 ring-small-orange/40"
                          placeholder="https://…  (24/7 FAST loop)"
                        />
                        <button
                          onClick={() => patchLive({ fastActive: !fastActive })}
                          disabled={!fastUrl}
                          className={`px-3 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-colors shrink-0 disabled:opacity-30 ${fastActive ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-white/5 border-white/10 text-white/40'}`}
                        >
                          {fastActive ? '● On Air' : 'Off'}
                        </button>
                      </div>
                      <p className="text-[9px] font-bold uppercase tracking-widest text-white/25 leading-relaxed">Live feeds and the FAST channel run <span className="text-white/50">together</span> — flip on any combination.</p>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase tracking-widest text-white/40 mb-2 ml-2">Broadcast Title</label>
                      <input
                        type="text"
                        value={profile.liveStreamConfig?.title || ''}
                        onChange={(e) => patchLive({ title: e.target.value })}
                        className="w-full bg-white/5 border border-white/10 rounded-2xl p-4 text-xs font-bold outline-none focus:ring-2 ring-small-orange/50"
                        placeholder="My Live Show"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-8">
                  <div className="p-8 bg-white/5 border border-white/5 rounded-[2.5rem] space-y-6">
                    <h3 className="text-[10px] font-black uppercase tracking-widest text-small-orange">Broadcast Controls</h3>

                    <div className="space-y-6">
                      <div className="flex items-center justify-between p-4 bg-black/20 rounded-2xl border border-white/5">
                        <div className="flex items-center gap-3">
                          <div className={`w-2 h-2 rounded-full ${anyOn ? 'bg-red-500 animate-pulse' : 'bg-white/10'}`} />
                          <span className="text-[10px] font-black uppercase tracking-widest text-white/60">Broadcast Status</span>
                        </div>
                        <span className={`text-[10px] font-black uppercase tracking-widest ${anyOn ? 'text-red-500' : 'text-white/20'}`}>
                          {anyOn ? `${activeCount} ON AIR` : 'OFFLINE'}
                        </span>
                      </div>

                      <button
                        onClick={saveBroadcastConfig}
                        className="w-full py-5 bg-white text-black rounded-2xl font-black text-xs uppercase tracking-widest hover:opacity-90 transition-all flex items-center justify-center gap-3"
                      >
                        <Save size={18} /> Save Broadcast Settings
                      </button>

                      {anyOn && (
                        <button
                          onClick={() => {
                            const off = getLiveFeeds().map(f => ({ ...f, isActive: false }));
                            handleUpdateLiveStream({ ...(profile.liveStreamConfig || { streamUrl: '', title: '', isActive: false, source: 'Custom' }), liveFeeds: off, fastActive: false, isActive: false });
                          }}
                          className="w-full py-5 rounded-2xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-3 bg-red-600 text-white shadow-[0_0_30px_rgba(220,38,38,0.3)]"
                        >
                          <Radio size={18} /> Stop All Broadcasting
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-8 bg-small-orange/5 border border-small-orange/10 rounded-[2.5rem]">
                    <div className="flex items-center gap-4 mb-4">
                      <Sparkles className="text-small-orange" size={20} />
                      <h4 className="text-[10px] font-black uppercase tracking-widest text-small-orange">Broadcast Tip</h4>
                    </div>
                    <p className="text-[10px] font-bold text-white/40 uppercase leading-relaxed tracking-widest">
                      When you are "On Air", your profile will show a live indicator across the platform, and your stream will be featured in Plajah TV and Search results.
                    </p>
                  </div>
                </div>
              </div>
                );
              })()}
            </motion.div>
          )}

          {activeTab === 'SIDEBAR' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Sidebar Customization</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Reorder and toggle visibility of your side panel sections</p>
              </header>

              <div className="bg-white/5 border border-white/10 rounded-[3rem] p-10 space-y-6">
                <div className="space-y-4">
                  {(profile.sidebarConfig || [
                    { id: 'USER_PROFILE', order: 0, isVisible: true },
                    { id: 'DASHBOARD', order: 1, isVisible: true },
                    { id: 'MUSIC', order: 2, isVisible: true },
                    { id: 'VIDEOS', order: 3, isVisible: true },
                    { id: 'BOOKS', order: 4, isVisible: true },
                    { id: 'RADIO', order: 5, isVisible: true },
                    { id: 'TV', order: 6, isVisible: true },
                    { id: 'GAMES', order: 7, isVisible: true },
                    { id: 'CLASSROOMS', order: 8, isVisible: true },
                    { id: 'PPV_EVENTS', order: 9, isVisible: true },
                    { id: 'GLOBAL_PHOTOS', order: 10, isVisible: true },
                    { id: 'PAY_IT_FORWARD', order: 12, isVisible: true },
                    { id: 'CHAT', order: 13, isVisible: true },
                    { id: 'FEED', order: 14, isVisible: true },
                    { id: 'LIVE_HUB', order: 15, isVisible: true },
                    { id: 'SEARCH', order: 16, isVisible: true }
                  ]).sort((a, b) => a.order - b.order).map((item, idx, arr) => (
                    <div key={item.id} className="flex items-center justify-between p-6 bg-white/5 border border-white/10 rounded-2xl group">
                      <div className="flex items-center gap-6">
                        <span className="text-xs font-black text-white/20 w-6">{idx + 1}</span>
                        <h4 className="text-sm font-black uppercase tracking-widest text-white">{item.id.replace(/_/g, ' ')}</h4>
                      </div>
                      
                      <div className="flex items-center gap-4">
                        <button 
                          onClick={() => {
                            const newConfig = [...(profile.sidebarConfig || arr)];
                            const itemIdx = newConfig.findIndex(i => i.id === item.id);
                            newConfig[itemIdx] = { ...newConfig[itemIdx], isVisible: !newConfig[itemIdx].isVisible };
                            setProfile({ ...profile, sidebarConfig: newConfig });
                          }}
                          className={`p-3 rounded-xl transition-all ${item.isVisible ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'}`}
                          title={item.isVisible ? 'Hide Section' : 'Show Section'}
                        >
                          {item.isVisible ? <Eye size={18} /> : <EyeOff size={18} />}
                        </button>
                        
                        <div className="flex flex-col gap-1">
                          <button 
                            disabled={idx === 0}
                            onClick={() => {
                              const newConfig = [...(profile.sidebarConfig || arr)].sort((a, b) => a.order - b.order);
                              const prev = newConfig[idx - 1];
                              const curr = newConfig[idx];
                              const tempOrder = prev.order;
                              prev.order = curr.order;
                              curr.order = tempOrder;
                              setProfile({ ...profile, sidebarConfig: newConfig });
                            }}
                            className="p-1 text-white/20 hover:text-white disabled:opacity-0 transition-all"
                          >
                            <ChevronUp size={16} />
                          </button>
                          <button 
                            disabled={idx === arr.length - 1}
                            onClick={() => {
                              const newConfig = [...(profile.sidebarConfig || arr)].sort((a, b) => a.order - b.order);
                              const next = newConfig[idx + 1];
                              const curr = newConfig[idx];
                              const tempOrder = next.order;
                              next.order = curr.order;
                              curr.order = tempOrder;
                              setProfile({ ...profile, sidebarConfig: newConfig });
                            }}
                            className="p-1 text-white/20 hover:text-white disabled:opacity-0 transition-all"
                          >
                            <ChevronDown size={16} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <button 
                  onClick={handleUpdateProfile}
                  disabled={isSaving}
                  className="w-full py-5 bg-white text-black rounded-full font-black text-xs uppercase tracking-widest hover:scale-[1.02] transition-all shadow-2xl disabled:opacity-50"
                >
                  {isSaving ? 'Saving Configuration...' : 'Save Sidebar Layout'}
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'MAILING_LIST' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Mailing List</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Connect directly with your audience through newsletters</p>
              </header>
              <MailingListManager artistId={user.uid} />
            </motion.div>
          )}

          {activeTab === 'STORE_MANAGEMENT' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Store Manager</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Manage your merchandise and digital assets</p>
              </header>
              <StoreProductManager
                ownerId={user.uid}
                sellerName={user.displayName || profile?.displayName || ''}
                settings={profile?.storeSettings}
                onSettingsUpdate={(s) => setProfile(prev => prev ? { ...prev, storeSettings: s } : null)}
              />
            </motion.div>
          )}

          {activeTab === 'THEMES' && profile && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="h-full">
              <ThemePresetManager currentUser={profile} />
            </motion.div>
          )}

          {activeTab === 'NETWORKS' && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-12">
              <header>
                <h1 className="text-6xl md:text-[12rem] font-black uppercase tracking-tighter text-white leading-[0.8] italic select-none">Social Networks</h1>
                <p className="text-white/40 text-sm font-bold uppercase tracking-widest">Connect Mastodon, Bluesky, Threads &amp; Audius to unify your presence</p>
              </header>

              {/* ── Connect Bluesky / Threads / Mastodon — first thing on the page ── */}
              <section>
                <FediverseSettings />
              </section>

              {/* ── Open networks: your @handle@plajah on the fediverse, Nostr (opt-in), Mobilizon/Lemmy/BookWyrm/Owncast/Matrix ── */}
              <React.Suspense fallback={null}>
                <section className="space-y-6">
                  <LazyFediverseIdentityCard />
                  <LazyNostrPanel />
                  <LazyOpenNetworksPanel />
                </section>
              </React.Suspense>

              {/* ── Audius Settings ── */}
              <section className="space-y-6">
                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full flex items-center justify-center" style={{ background: '#7e22ce' }}><Music2 size={12} className="text-purple-200" /></div>
                  <h2 className="text-[10px] font-black uppercase tracking-[0.4em]" style={{ color: '#a855f7' }}>Audius — Decentralized Music</h2>
                </div>

                <div className="p-6 rounded-[2rem] space-y-5"
                  style={{ background: (profile?.uiSettings?.audiusEnabled !== false) ? 'rgba(126,34,206,0.12)' : 'rgba(255,255,255,0.03)', border: (profile?.uiSettings?.audiusEnabled !== false) ? '1px solid rgba(168,85,247,0.4)' : '1px solid rgba(255,255,255,0.08)' }}>

                  {/* Enable / Disable toggle */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-2xl flex items-center justify-center border" style={{ background: 'rgba(126,34,206,0.15)', borderColor: 'rgba(168,85,247,0.3)' }}>
                        <Music2 size={18} style={{ color: '#a855f7' }} />
                      </div>
                      <div>
                        <p className="text-xs font-black uppercase tracking-widest">Audius Mode in Chora</p>
                        <p className="text-[9px] font-bold uppercase tracking-widest mt-0.5" style={{ color: 'rgba(168,85,247,0.6)' }}>
                          {(profile?.uiSettings?.audiusEnabled !== false) ? 'ON (default) — Audius woven into Chora alongside Plajah artists' : 'OFF — Plajah-only content'}
                        </p>
                      </div>
                    </div>
                    <button role="switch" aria-checked={profile?.uiSettings?.audiusEnabled !== false} aria-label="Audius in Chora"
                      type="button"
                      onClick={async () => {
                        if (!profile) return;
                        const next = profile.uiSettings?.audiusEnabled === false;
                        const updated = { ...profile, uiSettings: { ...profile.uiSettings, audiusEnabled: next } };
                        setProfile(updated);
                        localStorage.setItem('chora_audiusEnabled', JSON.stringify(next));
                        await updateUserProfile(user.uid, { uiSettings: updated.uiSettings });
                      }}
                      className="w-12 h-7 rounded-full transition-all relative shrink-0"
                      style={{ background: (profile?.uiSettings?.audiusEnabled !== false) ? '#7e22ce' : 'rgba(255,255,255,0.1)' }}
                    >
                      <div className={`absolute top-0.5 w-6 h-6 bg-white rounded-full transition-all ${(profile?.uiSettings?.audiusEnabled !== false) ? 'left-5' : 'left-0.5'}`} />
                    </button>
                  </div>

                  {/* Audius handle (optional) */}
                  <div className="space-y-2 pt-1 border-t border-purple-900/30">
                    <label className="text-[9px] font-black uppercase tracking-widest" style={{ color: 'rgba(168,85,247,0.7)' }}>Your Audius Handle (optional)</label>
                    <div className="flex gap-3">
                      <input
                        type="text"
                        placeholder="@yourhandle"
                        defaultValue={profile?.audiusHandle ?? ''}
                        className="flex-1 bg-white/[0.04] border border-white/10 rounded-2xl px-4 py-3 text-xs font-bold focus:outline-none focus:border-purple-500/50 transition-all"
                        style={{ color: 'rgba(255,255,255,0.8)' }}
                        onBlur={async (e) => {
                          if (!profile) return;
                          const handle = e.target.value.trim();
                          const updated = { ...profile, audiusHandle: handle || undefined };
                          setProfile(updated);
                          await updateUserProfile(user.uid, { audiusHandle: handle || undefined });
                        }}
                      />
                      <a href="https://audius.co" target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-2 px-4 py-3 rounded-2xl text-[9px] font-black uppercase tracking-widest shrink-0"
                        style={{ background: '#7e22ce', color: '#e9d5ff' }}>
                        <ExternalLink size={11} /> Audius.co
                      </a>
                    </div>
                    <p className="text-[8px]" style={{ color: 'rgba(168,85,247,0.5)' }}>
                      Linking your handle lets Chora surface your Audius catalog on your profile and enables direct publishing from the album editor.
                    </p>
                  </div>

                  {/* Legal notice */}
                  <div className="px-4 py-3 rounded-2xl" style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(168,85,247,0.15)' }}>
                    <p className="text-[8px] font-black uppercase tracking-widest mb-1.5" style={{ color: 'rgba(168,85,247,0.6)' }}>⚖ Audius Legal Disclaimer</p>
                    <p className="text-[8px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.35)' }}>
                      Enabling Audius streams third-party content from the Audius decentralized network. Plajah is not responsible for the content, legality, or rights status of tracks
                      served by Audius discovery nodes. When publishing your own music to Audius via Plajah you confirm you hold all rights and accept{' '}
                      <button onClick={() => window.open('https://audius.co/legal/terms-of-use','_blank')} className="underline font-black" style={{ color: 'rgba(168,85,247,0.7)' }}>Audius Terms of Use</button>.
                      $AUDIO token earnings are governed solely by Audius's creator reward rules — Plajah receives no portion of those earnings.
                    </p>
                  </div>

                  {/* Info chips */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {[
                      '⚡ Trending tracks on every tab',
                      '◈ Decentralized streaming',
                      '💜 Artists earn $AUDIO tokens',
                      '🎵 Curated genre charts',
                      '▶ Playlist playback',
                    ].map(chip => (
                      <span key={chip} className="px-3 py-1 rounded-full text-[8px] font-black uppercase tracking-widest" style={{ background: 'rgba(126,34,206,0.15)', color: 'rgba(168,85,247,0.8)', border: '1px solid rgba(168,85,247,0.2)' }}>
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              </section>

              {/* ── Fediverse Hub — native feed + DMs + compose ── */}
              <section className="space-y-4">
                <FediverseHub onOpenSettings={() => setActiveTab('NETWORKS')} />
              </section>

            </motion.div>
          )}

          {/* ── Connected Services — API keys for external creative services (Fabula generation) ── */}
          {activeTab === 'CONNECTED_SERVICES' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              <div>
                <h2 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/30 mb-2">Connected Services</h2>
                <p className="text-[11px] text-white/40 leading-relaxed max-w-xl">
                  Link your own accounts at external creative services so Fabula can generate on them.
                  Work runs on your account and your credits — Plajah never uses a shared key.
                </p>
              </div>
              <ConnectedServicesSettings />
            </motion.div>
          )}

          {/* ── Plans & billing — Plajah+, store plans, credits, purchases (components/settings/PlansBillingPanel) ── */}
          {activeTab === 'PLANS_BILLING' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              <React.Suspense fallback={<p className="text-[12px] text-[color:var(--pj-text-faint)]">Loading…</p>}>
                <LazyPlansBillingPanel openStore={openStoreTab} uid={profile?.uid} loadOrgs={loadMyOrgs} />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Help & support — Aria chat + the person's tickets (components/support/MyTicketsPanel) ── */}
          {activeTab === 'SUPPORT' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              <React.Suspense fallback={<p className="text-[12px] text-[color:var(--pj-text-faint)]">Loading…</p>}>
                <LazySupportPanel />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Passkeys — fingerprint, face, Windows Hello (routes/passkeys.ts) ── */}
          {activeTab === 'PASSKEYS' && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              <h2 className="text-[10px] font-black uppercase tracking-[0.4em] text-white/30">Passkeys</h2>
              <React.Suspense fallback={<p className="text-[12px] text-white/40">Loading…</p>}><LazyPasskeysPanel /></React.Suspense>
            </motion.div>
          )}

          {/* ── Film Studio Tabs ─────────────────────────────────────────── */}
          {activeTab === 'FILM_STUDIO' && profile && (
            <FilmDistributionHub
              user={profile}
              onDistributeFilm={() => setShowCreator({ active: true, type: 'VIDEO' })}
              onEditFilm={(album) => setShowCreator({ active: true, album })}
            />
          )}

          {activeTab === 'FILM_RIGHTS' && (
            <FilmRightsDashboard />
          )}

          {activeTab === 'FILM_ANALYTICS' && (
            <FilmAnalyticsView />
          )}

          {/* ── Music Studio Tabs ─────────────────────────────────────────── */}
          {activeTab === 'MUSIC_STUDIO' && profile && (
            <MusicDistributionHub
              user={profile}
              onCreateAlbum={() => setShowCreator({ active: true, type: 'MUSIC' })}
            />
          )}
          {activeTab === 'ARTIST_RADIO' && profile && (
            <ArtistRadioBuilder user={profile} />
          )}
          {activeTab === 'PODCAST_HUB' && (
            <PodcastRssSettings />
          )}
          {activeTab === 'AUDIO_HEALTH' && (
            <AudioHealthPanel
              albums={userAlbums}
              onAlbumUpdated={(albumId) => {
                // Refresh the album list so updated URLs take effect
                loadUserAlbums();
              }}
            />
          )}
          {activeTab === 'NETWORK_DIAGNOSTICS' && (
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              <div>
                <h1 className="text-4xl md:text-6xl font-black uppercase tracking-tighter leading-none text-white">Network<br />Health</h1>
                <p className="text-white/30 text-sm font-bold uppercase tracking-widest mt-2">Live connection quality · private to this device</p>
              </div>
              <NetworkDiagnosticsPanel />
            </motion.div>
          )}
          {activeTab === 'EARLY_ACCESS' && (
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
              <EarlyAccessPanel />
            </motion.div>
          )}

          {/* ── Books Studio Tabs ─────────────────────────────────────────── */}
          {activeTab === 'BOOKS_STUDIO' && (
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
              <div>
                <h1 className="text-5xl md:text-7xl font-black uppercase tracking-tighter leading-none text-white">Books<br />Studio</h1>
                <p className="text-white/30 text-sm font-bold uppercase tracking-widest mt-2">Create · Serialize · Sell · Build community</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  { label: 'Publish a Book',        desc: 'Guided wizard: novel, serial, graphic novel, textbook', action: () => setShowBookWizard(true),           color: '#f59e0b' },
                  { label: 'Serial Scheduler',      desc: 'Schedule chapter drops — weekly, bi-weekly, custom',   action: () => setActiveTab('SERIAL_SCHEDULER'),  color: '#818cf8' },
                  { label: 'Book Clubs',            desc: 'Create fan communities linked to your books',          action: () => setActiveTab('BOOK_CLUBS'),         color: '#22c55e' },
                ].map(item => (
                  <button key={item.label} onClick={item.action}
                    className="flex flex-col gap-4 p-7 rounded-[2rem] border border-white/5 bg-white/[0.02] hover:bg-white/[0.04] transition-all text-left group">
                    <div className="w-10 h-10 rounded-2xl flex items-center justify-center" style={{ background: `${item.color}15` }}>
                      <BookOpen size={18} style={{ color: item.color }} />
                    </div>
                    <div>
                      <p className="text-sm font-black uppercase tracking-widest text-white">{item.label}</p>
                      <p className="text-[10px] text-white/30 mt-1">{item.desc}</p>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
          {activeTab === 'SERIAL_SCHEDULER' && (
            <SerialScheduler />
          )}
          {activeTab === 'BOOK_CLUBS' && (
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                  <h1 className="text-5xl md:text-7xl font-black uppercase tracking-tighter leading-none text-white">Book<br />Clubs</h1>
                  <p className="text-white/30 text-sm font-bold uppercase tracking-widest mt-2">Reader communities linked to your books</p>
                </div>
                <button onClick={() => setShowBookClubCreator(true)}
                  className="flex items-center gap-2 px-7 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest bg-amber-400 text-black hover:scale-105 transition-all">
                  <BookOpen size={14} /> Create Book Club
                </button>
              </div>
              <div className="p-8 rounded-[2.5rem] border border-dashed border-white/8 text-center">
                <p className="text-[10px] font-black uppercase tracking-widest text-white/20">Your book clubs will appear here</p>
                <p className="text-[9px] text-white/12 mt-1">Create a book club above or from any book's page</p>
              </div>
            </motion.div>
          )}

          {/* ── Classroom Tabs ────────────────────────────────────────────── */}
          {activeTab === 'CLASSROOM_ANALYTICS' && (
            <ClassroomAnalyticsView />
          )}
          {activeTab === 'CERTIFICATES' && (
            <CertificateGenerator />
          )}
        </div>
      </main>

      {/* Film Onboarding Wizard */}
      {showFilmWizard && (
        <FilmOnboardingWizard
          onCancel={() => setShowFilmWizard(false)}
          onLaunchCreator={(albumPartial) => {
            setShowFilmWizard(false);
            setShowCreator({ active: true, album: albumPartial as any });
          }}
        />
      )}

      {/* Book Creator Wizard */}
      {showBookWizard && (
        <BookCreatorWizard
          uid={user.uid}
          onCancel={() => setShowBookWizard(false)}
          onLaunchCreator={(albumPartial) => {
            setShowBookWizard(false);
            setShowCreator({ active: true, album: albumPartial as any });
          }}
          onOpenScriptStudio={(fmt) => {
            setShowBookWizard(false);
            onOpenScriptStudio?.(fmt);
          }}
        />
      )}

      {/* Book Club Creator */}
      {showBookClubCreator && (
        <BookClubCreator
          onClose={() => setShowBookClubCreator(false)}
        />
      )}

      {/* Launch a Business Page */}
      {showBusinessLaunch && createPortal(
        <BusinessLaunchModal onClose={() => setShowBusinessLaunch(false)} />,
        document.body,
      )}

      {showScheduler && profile && createPortal(
        <div className="fixed inset-0 z-[300] bg-black overflow-y-auto">
          <FastChannelManager user={profile} onBack={() => setShowScheduler(false)} />
        </div>,
        document.body,
      )}
    </div>
  );
};

export default UserDashboard;
