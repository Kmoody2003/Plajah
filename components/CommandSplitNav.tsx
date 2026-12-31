/**
 * CommandSplitNav — the "New" shell navigation pillar (2026 redesign), rendered
 * behind the `useShellNext` beta toggle in place of the classic sidebar.
 *
 * Mechanic ("Command Split"): a slim category rail (Tier 1: 7 sections + pins)
 * drives a labelled sub-column (Tier 2) of that section's destinations, and a
 * command launcher (⌘ / ⌘K) reaches all ~40 destinations by search. The pillar is
 * collapsible — when collapsed, Tier 2 becomes a click-flyout off the rail.
 *
 * It owns its own destination map (ids are AppView route strings) and navigates
 * via `onNavigate`, so App.tsx only has to render it and pass a few handlers —
 * no giant prop surface. The ad billboard, nano player, and layout switcher stay
 * where they are in App.tsx.
 */
import { UserAvatar } from './avatar/UserAvatar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { auth } from '../services/firebase';
import { Anvil,
  User, Settings as SettingsIcon, Music2, Globe, Video as VideoIcon, Film, Zap, Activity,
  Newspaper, BookOpen, Cross, FlaskConical, Radio, AppWindow, Repeat, Gamepad2, Users, UsersRound,
  Heart, Landmark, Shield, ShoppingBag, GraduationCap, Camera, MessageSquare, MessageCircle,
  Mail, Rss, Sparkles, Clapperboard, MonitorPlay, Cctv, Search, HelpCircle, Monitor, Factory, Building2,
  Briefcase, MapPin, TrendingUp, Ticket, Home, LayoutPanelTop, Megaphone,
  Compass, Palette, Trophy, Bell, ChevronLeft,
  ChevronRight, LogOut, Play, X, Disc3, Grid3x3, Lightbulb, CalendarDays, HardDrive, ListChecks,
} from 'lucide-react';
import UniversalCommandResults from './UniversalCommandResults';
import AriaMark from './aria/AriaMark';
import { useGlobalPlayerState } from '../contexts/GlobalPlayerContext';
import '../styles/command-player.css';
import { CANVAS_BRAND } from '../services/tela/telaBrand';

type ViewId = string;

type IconProps = { size?: number; className?: string; style?: React.CSSProperties };
export interface NavDest { id: ViewId; label: string; icon: React.ComponentType<IconProps>; requiresUser?: boolean; /** old names that search should still find */ keywords?: string; }
export interface NavSection { key: string; icon: React.ComponentType<IconProps>; items: NavDest[]; }

// ── Plajah brand-gradient icon treatment ──────────────────────────────────────
// Lucide icons stroke with `currentColor`; an SVG stroke can't take a Tailwind
// gradient, so we register a paint-server once and point icons' stroke at it.
// Same brand ramp as the "P" logo / player chevron (purple → magenta → orange).
export const PLAJAH_ICON_GRAD_ID = 'plajah-icon-grad';
export const plajahIconStroke: React.CSSProperties = { stroke: `url(#${PLAJAH_ICON_GRAD_ID})` };
/** Render ONCE inside a bar so `url(#plajah-icon-grad)` resolves. */
export const PlajahIconGradientDefs: React.FC = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <defs>
      <linearGradient id={PLAJAH_ICON_GRAD_ID} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#6B0099" />
        <stop offset="55%" stopColor="#D40055" />
        <stop offset="100%" stopColor="#FF8C00" />
      </linearGradient>
    </defs>
  </svg>
);

// ── The canonical destination map (mirrors App.tsx's allNavItems, grouped) ──
export const NAV_SECTIONS: NavSection[] = [
  { key: 'Discover', icon: Compass, items: [
    { id: 'USER_PROFILE', label: 'My Profile', icon: User },
    { id: 'DASHBOARD', label: 'Front Row', icon: Home },
    { id: 'FEED', label: 'Plajah Social', icon: Rss },
    { id: 'WORLDS', label: 'Worlds', icon: Globe },
    { id: 'SEARCH', label: 'Find People', icon: Search },
  ]},
  { key: 'Entertainment', icon: Clapperboard, items: [
    { id: 'MUSIC', label: 'Chora', icon: Music2 },
    { id: 'TECHNO_EXHIBIT', label: 'Machine Soul', icon: Landmark },
    { id: 'VIDEOS', label: 'Reello', icon: VideoIcon },
    { id: 'MOVIES_TV', label: 'Cinema', icon: Film },
    { id: 'RADIO', label: 'Radio', icon: Radio },
    { id: 'GAMES', label: 'Games', icon: Gamepad2 },
    { id: 'GLOBAL_PHOTOS', label: 'Photos', icon: Camera },
    { id: 'BOOKS', label: 'Lorea', icon: BookOpen },
    { id: 'LIVE_HUB', label: 'Plajah TV', icon: Sparkles, keywords: 'live hub live tv' },
    { id: 'PPV_EVENTS', label: 'Live Events', icon: Ticket },
  ]},
  { key: 'Sports & News', icon: Trophy, items: [
    { id: 'PLAJAH_SPORTS', label: 'Plajah Sports', icon: Zap },
    { id: 'HEALTH_FITNESS', label: 'Health & Fitness', icon: Activity },
    { id: 'ARTICLES', label: 'The Newstand', icon: Newspaper },
  ]},
  { key: 'Education', icon: GraduationCap, items: [
    { id: 'BOOKS', label: 'Lorea', icon: BookOpen },
    { id: 'CLASSROOMS', label: 'Plajah Academia', icon: GraduationCap },
    { id: 'PLAJAH_LABS', label: 'Museion', icon: FlaskConical },
    { id: 'DOSSIER', label: 'Exhibition Hall', icon: Landmark },
    { id: 'LOREA_EXHIBITS', label: 'Writer’s Craft', icon: BookOpen },
    { id: 'TELA', label: CANVAS_BRAND, icon: LayoutPanelTop },
  ]},
  { key: 'Community', icon: UsersRound, items: [
    { id: 'EVENTS', label: 'Events', icon: CalendarDays },
    { id: 'CLUBS', label: 'Clubs', icon: Users },
    { id: 'CHAT', label: 'Chat', icon: MessageSquare },
    { id: 'DISCUSSION', label: 'Discussion', icon: MessageCircle },
    { id: 'PLAJAH_ELEVATE', label: 'Plajah Elevate', icon: Landmark },
    { id: 'BIBLE', label: 'Verse', icon: Cross },
    { id: 'SACRED_LIBRARY', label: 'Sacred Library', icon: BookOpen },
    { id: 'CHARITY', label: 'Charity', icon: Heart },
    { id: 'PAY_IT_FORWARD', label: 'Pay It Forward', icon: Heart },
    { id: 'SANCTUARY_HUB', label: 'Backstage', icon: Shield },
    { id: 'STORE_HUB', label: 'Plajah Store', icon: ShoppingBag },
  ]},
  { key: 'Creator Tools', icon: Palette, items: [
    { id: 'CREATOR_HUB', label: 'Plajah Create', icon: Clapperboard },
    { id: 'ARTIST_MANAGER', label: 'Artist Manager', icon: Music2, requiresUser: true },
    { id: 'PLAJAH_STUDIO', label: 'Marketing', icon: Megaphone, requiresUser: true },
    { id: 'PLAJAH_BUSINESS', label: 'Plajah Business', icon: Briefcase, requiresUser: true },
    { id: 'TERRA', label: 'Terra', icon: MapPin, requiresUser: true },
    { id: 'PLAJAH_FORGE', label: 'Plajah Forge', icon: Anvil },
    { id: 'TELA', label: CANVAS_BRAND, icon: LayoutPanelTop },
    { id: 'FABULA', label: 'Fabula', icon: Film },
    { id: 'PLAJAH_BUILD', label: 'Plajah Build', icon: Factory },
    { id: 'BOOKS', label: 'Lorea', icon: BookOpen },
    { id: 'DJ_CONSOLE', label: 'DJ Console', icon: Disc3 },
    { id: 'PLAJAH_PIXELS', label: 'Plajah Pixels', icon: Grid3x3 },
    { id: 'TV_STUDIO', label: 'TV Studio', icon: Clapperboard },
    { id: 'AMBO_PRO', label: 'Stage', icon: MonitorPlay },
    { id: 'MEDIA_ROUTER', label: 'Router & Switcher', icon: Cctv },
    { id: 'POSTMAN', label: 'The Postman', icon: Mail },
    { id: 'APPS', label: 'Apps', icon: AppWindow },
    { id: 'CROSSOVER', label: 'Crossover', icon: Repeat },
    { id: 'LD_MODE', label: 'LD', icon: Lightbulb, requiresUser: true },
  ]},
  { key: 'Plajah Business', icon: Building2, items: [
    { id: 'PLAJAH_BUSINESS', label: 'Plajah Business', icon: Briefcase, requiresUser: true },
    { id: 'STORE_HUB', label: 'Plajah Store', icon: ShoppingBag },
    { id: 'PLAJAH_BUILD', label: 'Plajah Build', icon: Factory },
    { id: 'TERRA', label: 'Terra', icon: MapPin, requiresUser: true },
    { id: 'CHAT', label: 'Chat', icon: MessageSquare },
    { id: 'TELA', label: CANVAS_BRAND, icon: LayoutPanelTop },
    { id: 'PLAN', label: 'Plan', icon: ListChecks, requiresUser: true },
  ]},
  { key: 'Platform', icon: Factory, items: [
    { id: 'PLAJAH_HOME', label: 'Plajah Home', icon: Home },
    { id: 'HELP_CENTER', label: 'Help Center', icon: HelpCircle },
    { id: 'BROWSER', label: 'Partner Sites', icon: Monitor },
  ]},
  { key: 'Wellbeing', icon: Sparkles, items: [
    { id: 'ORA', label: 'Ora', icon: Sparkles, requiresUser: true },
  ]},
];

const PINNED_IDS: ViewId[] = ['DASHBOARD', 'FEED', 'MUSIC', 'VIDEOS', 'PLAJAH_SPORTS', 'CHAT'];

// Utility destinations live as icons at the foot of the rail (not inside a category), but
// stay searchable from the Ctrl K launcher.
const FILES_DEST: NavDest = { id: 'PLAJAH_DRIVE', label: 'Files & Drive', icon: HardDrive };

const ALL_DESTS: NavDest[] = [...NAV_SECTIONS.flatMap(s => s.items), FILES_DEST].filter((d, i, all) => all.findIndex(x => x.id === d.id) === i);
const destById = (id: ViewId) => ALL_DESTS.find(d => d.id === id);
const sectionIndexOf = (id: ViewId) => NAV_SECTIONS.findIndex(s => s.items.some(i => i.id === id));

export interface CommandSplitNavProps {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  hasUser?: boolean;
  displayName?: string;
  subtitle?: string;
  avatarUrl?: string;
  accountSlot?: number | null;
  linkedAccounts?: Array<{ uid: string; displayName: string; email: string; photoURL?: string; slot: number }>;
  playerController?: React.ReactNode;
  notificationCount?: number;
  onOpenAria?: () => void;
  onGoLive?: () => void;
  onOpenNotifications?: () => void;
  onOpenAccountSwitcher?: () => void;
  onSignOut?: () => void;
  /** Return to the classic sidebar (flips the beta toggle off). */
  onExitNew?: () => void;
  /** slim = compact desktop / split mode → narrower rails */
  slim?: boolean;
  onVisitUser?: (uid: string) => void;
  onSelectItem?: (item: any) => void;
  onSelectArticle?: (article: any) => void;
  onSelectGame?: (game: any) => void;
  onSelectLiveFeed?: (feed: any) => void;
  /** Shown at the top of the labelled column (the Elevate org pillar: org, my departments, org pages). */
  topSlot?: React.ReactNode;
  /** The org the top slot belongs to. While set, the column is in "org mode": the org pillar replaces the
   *  Pinned list and the category list, with only `orgPinnedIds` under "Pinned · Discover". Picking a
   *  category on the rail shows that category (with a way back); a new org resets to org mode. */
  orgKey?: string;
  orgName?: string;
  orgPinnedIds?: string[];
  /** Shown at the bottom of the labelled column ("Show all of Plajah" for scoped rails). */
  footerSlot?: React.ReactNode;
  /** Experience scope (services/experienceScope): only these destinations show. null = everything. */
  allowedIds?: Set<string> | null;
  /** The person's own Elevate org — shown as an avatar under the P so one click gets them back to it. */
  homeOrg?: { id: string; name: string; logoUrl?: string } | null;
  onOpenHomeOrg?: (orgId: string) => void;
  /** Fold the section panel to the icon rail on arrival without touching the saved choice
   *  (shared music links: visitors land on the music, with the rail there to move on). */
  foldOnArrival?: boolean;
}

/** Lean-back surfaces where the section panel folds to the icon rail on arrival. */
const LEAN_BACK_VIEWS = new Set<string>(['LIVE_HUB']);
const CMDSPLIT_COLLAPSED_KEY = 'plajah_cmdsplit_collapsed_v2';

const CommandSplitNav: React.FC<CommandSplitNavProps> = ({
  view, onNavigate, hasUser, displayName, subtitle, avatarUrl, accountSlot, linkedAccounts = [], playerController,
  notificationCount = 0, onOpenAria, onGoLive, onOpenNotifications, onOpenAccountSwitcher,
  onSignOut, onExitNew, slim, onVisitUser, onSelectItem, onSelectArticle, onSelectGame, onSelectLiveFeed,
  topSlot, footerSlot, allowedIds, orgKey, orgName, orgPinnedIds, homeOrg, onOpenHomeOrg, foldOnArrival,
}) => {
  const [catPicked, setCatPicked] = useState(false);
  // Arriving on an org (or the Elevate directory) always opens the org view, even for the same org as before.
  useEffect(() => { setCatPicked(false); }, [orgKey]);
  useEffect(() => { if (view === 'ORG_HUB' || view === 'PLAJAH_ELEVATE') setCatPicked(false); }, [view]);
  const allowed = (id: string) => !allowedIds || allowedIds.has(id);
  // The person's own expand/collapse choice (saved). Collapsed to the icon rail by default everywhere
  // (Kenne, 12-05); a fresh key because the old one stored "open" for nearly everyone. Lean-back views
  // — Live TV+ — fold the panel on top of that without touching the saved choice.
  const [savedCollapsed, setSavedCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(CMDSPLIT_COLLAPSED_KEY) !== '0'; } catch { return true; }
  });
  const leanBack = LEAN_BACK_VIEWS.has(view as string) || !!foldOnArrival;
  const [leanOpen, setLeanOpen] = useState(false);
  useEffect(() => { setLeanOpen(false); }, [view]);
  const collapsed = savedCollapsed || (leanBack && !leanOpen);
  // Collapsed rail: once the full player bar is minimized, a play button pops the nano controller out.
  const [nanoPop, setNanoPop] = useState(false);
  const nowPlaying = !!useGlobalPlayerState().isPlaying;
  useEffect(() => { if (!playerController || !collapsed) setNanoPop(false); }, [playerController, collapsed]);
  const toggleCollapsed = () => {
    if (collapsed) { setSavedCollapsed(false); if (leanBack) setLeanOpen(true); }
    else if (leanBack) setLeanOpen(false);
    else setSavedCollapsed(true);
  };
  const [openCat, setOpenCat] = useState<number>(() => Math.max(0, sectionIndexOf(view)));
  const [flyoutOpen, setFlyoutOpen] = useState(false);
  const [launcher, setLauncher] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // keep the open category following the active view
  // A destination can live in several sections; stay put if the open one has it.
  useEffect(() => { const si = sectionIndexOf(view); if (si >= 0) setOpenCat(cur => NAV_SECTIONS[cur]?.items.some(i => i.id === view) ? cur : si); }, [view]);

  // ⌘K / Ctrl-K opens the launcher; Esc closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openLauncher(); }
      if (e.key === 'Escape') setLauncher(false);
    };
    const onOpenCmd = (e: Event) => { e.preventDefault(); openLauncher(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('plajah:open-command', onOpenCmd);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('plajah:open-command', onOpenCmd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try { localStorage.setItem(CMDSPLIT_COLLAPSED_KEY, savedCollapsed ? '1' : '0'); } catch { /* */ }
  }, [savedCollapsed]);
  useEffect(() => { if (!collapsed) setFlyoutOpen(false); }, [collapsed]);

  const openLauncher = () => { setLauncher(true); setQuery(''); setTimeout(() => inputRef.current?.focus(), 40); };

  const go = (id: ViewId) => { setLauncher(false); setFlyoutOpen(false); onNavigate(id); if (!collapsed) foldBack(); };

  // Expanding is temporary: the panel folds back to the icon rail after a pick, or once the
  // pointer and keyboard have been idle on it for a few seconds (not while the launcher is open
  // or a search is being typed).
  const foldBack = () => { if (leanBack) setLeanOpen(false); else setSavedCollapsed(true); };
  const idleRef = useRef<number | undefined>(undefined);
  const busyRef = useRef(false);
  busyRef.current = launcher || query.trim().length > 0;
  const bumpIdle = () => {
    window.clearTimeout(idleRef.current);
    if (collapsed) return;
    idleRef.current = window.setTimeout(() => { if (busyRef.current) bumpIdle(); else foldBack(); }, 6000);
  };
  useEffect(() => { bumpIdle(); return () => window.clearTimeout(idleRef.current); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [collapsed]);

  // The P is home: Plajah Social (Kenne, 12-05). Already on the feed → back to the top.
  // A scoped rail without Social falls back to its own home.
  const goHome = () => {
    if (view === 'FEED') {
      setLauncher(false); setFlyoutOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      document.querySelectorAll<HTMLElement>('main, [data-scroll-root]').forEach(el => el.scrollTo?.({ top: 0, behavior: 'smooth' }));
      return;
    }
    go(allowed('FEED') ? 'FEED' : 'DASHBOARD');
  };
  const onOrgHome = !!homeOrg && view === 'ORG_HUB' && orgKey === homeOrg.id;

  const visibleSection = (s: NavSection): NavDest[] => s.items.filter(i => (!i.requiresUser || hasUser) && allowed(i.id));
  // A scoped rail pins exactly its spaces; otherwise the usual pins.
  const orgMode = !!topSlot && !catPicked;
  const pinnedIds: ViewId[] = orgMode && orgPinnedIds
    ? (orgPinnedIds as ViewId[]).filter(id => !!destById(id) && allowed(id))
    : allowedIds ? (Array.from(allowedIds) as ViewId[]).filter(id => !!destById(id)) : PINNED_IDS;
  const sectionShown = (i: number) => visibleSection(NAV_SECTIONS[i]).length > 0;
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [] as NavDest[];
    return ALL_DESTS.filter(d => (!d.requiresUser || hasUser) && allowed(d.id) && (d.label.toLowerCase().includes(q) || d.keywords?.includes(q)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, hasUser, allowedIds]);

  const tier1W = slim ? 60 : 68;
  const tier2W = slim ? 190 : 212;

  const IconBtn: React.FC<{ title: string; onClick?: () => void; active?: boolean; children: React.ReactNode; className?: string; badge?: number }> =
    ({ title, onClick, active, children, className = '', badge }) => (
    <button title={title} onClick={onClick}
      className={`pj-rail-btn relative grid place-items-center w-11 h-11 rounded-[13px] transition-colors shrink-0 ${active ? 'text-white' : 'text-white/55 hover:text-white hover:bg-white/[0.08]'} ${className}`}
      style={active ? { background: 'linear-gradient(135deg,#6B0099,#D40055)', boxShadow: '0 6px 22px rgba(212,0,85,.32)' } : undefined}>
      {children}
      {!!badge && badge > 0 && (
        <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-[3px] grid place-items-center rounded-full bg-[#D40055] text-white text-[9px] font-black">{badge > 99 ? '99+' : badge}</span>
      )}
    </button>
  );

  const Tier2List = (
    <>
      <div className="px-4 pt-3.5 pb-2 font-display italic text-[1.1rem] text-white flex items-center gap-2">
        {React.createElement(orgMode ? Landmark : NAV_SECTIONS[openCat].icon, { size: 17, style: plajahIconStroke })}
        <span>{orgMode ? 'Elevate' : NAV_SECTIONS[openCat].key}</span>
      </div>
      <button onClick={openLauncher}
        className="pj-nav-search mx-3 mb-2 flex items-center gap-2 text-[.75rem] text-white/45 hover:text-white bg-white/[0.045] hover:bg-white/[0.08] border border-white/[0.12] rounded-xl px-3 py-2 transition-colors">
        <Search size={13} /> Jump to anything
        <span className="ml-auto text-[.58rem] font-bold border border-white/15 rounded px-1.5 py-0.5">Ctrl K</span>
      </button>
      <div className="flex-1 overflow-y-auto custom-scrollbar pb-2">
        {orgMode && <div className="px-3 pt-1">{topSlot}</div>}
        {topSlot && !orgMode && (
          <button onClick={() => setCatPicked(false)} className="mx-3 mb-1 flex items-center gap-1.5 text-[.75rem] font-semibold text-[#D0BCFF] hover:text-white">
            <ChevronLeft size={13} /> Back to {orgName || 'your organization'}
          </button>
        )}
        <div className="text-[.58rem] font-black uppercase tracking-[0.2em] text-white/35 px-4 pt-2 pb-1">{orgMode ? 'Pinned · Discover' : 'Pinned'}</div>
        {pinnedIds.map(id => { const d = destById(id); if (!d) return null; const A = d.icon; return (
          <button key={id} onClick={() => go(id)}
            aria-current={view === id ? 'page' : undefined}
            className={`pj-nav-row w-full flex items-center gap-3 px-4 py-2.5 text-[.82rem] font-semibold text-white/90 hover:bg-white/[0.07] transition-colors ${view === id ? 'bg-white/[0.09] shadow-[inset_3px_0_0_#D40055]' : ''}`}>
            <A size={16} className="shrink-0 opacity-80" style={plajahIconStroke} /> {d.label}
          </button>
        ); })}
        {!allowedIds && !orgMode && <div className="text-[.58rem] font-black uppercase tracking-[0.2em] text-white/35 px-4 pt-3 pb-1">{NAV_SECTIONS[openCat].key}</div>}
        {!allowedIds && !orgMode && visibleSection(NAV_SECTIONS[openCat]).map(d => { const A = d.icon; return (
          <button key={d.id} onClick={() => go(d.id)}
            aria-current={view === d.id ? 'page' : undefined}
            className={`pj-nav-row w-full flex items-center gap-3 px-4 py-2.5 text-[.82rem] font-semibold text-white/90 hover:bg-white/[0.07] transition-colors ${view === d.id ? 'bg-white/[0.09] shadow-[inset_3px_0_0_#D40055]' : ''}`}>
            <A size={16} className="shrink-0 opacity-80" style={plajahIconStroke} /> {d.label}
          </button>
        ); })}
      </div>
      {footerSlot && <div className="px-3 pb-2">{footerSlot}</div>}
      {playerController && (
        <div className="px-3 py-3 border-t border-[var(--border-color)]">
          <p className="pj-eyebrow mb-2 text-[var(--on-surface-variant)]">Nano controller</p>
          {playerController}
        </div>
      )}
      {hasUser && (
        <button
          type="button"
          onClick={onOpenAccountSwitcher}
          className="mx-3 mb-3 flex items-center gap-3 rounded-card border border-[var(--border-color)] bg-[var(--glass-2)] p-3 text-left transition-colors hover:bg-[var(--glass-3)]"
          aria-label="Switch account"
        >
          <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[var(--glass-3)] ring-2 ring-[var(--pj-orange-soft)]">
            {avatarUrl ? <UserAvatar uid={auth.currentUser?.uid} src={avatarUrl} alt="" className="h-full w-full object-cover" /> : <User size={18} className="m-3 text-[var(--on-surface-variant)]" />}
            {!!accountSlot && <span className="absolute bottom-0 right-0 grid h-4 w-4 place-items-center rounded-full bg-[var(--pj-orange)] text-[8px] font-black text-black">{accountSlot}</span>}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate type-label-md text-[var(--text-primary)]">{displayName || 'Signed in'}</span>
            <span className="block truncate type-body-sm text-[var(--on-surface-variant)]">{subtitle || 'Manage accounts'}</span>
          </span>
          {linkedAccounts.length > 1 && (
            <span className="flex -space-x-2" aria-label={`${linkedAccounts.length} linked accounts`}>
              {linkedAccounts.filter(a => a.uid !== linkedAccounts.find(x => x.slot === accountSlot)?.uid).slice(0, 3).map(a => (
                <span key={a.uid} className="h-6 w-6 overflow-hidden rounded-full border-2 border-[var(--bg-color)] bg-[var(--glass-3)]">
                  {a.photoURL ? <UserAvatar uid={a.uid} src={a.photoURL} alt="" className="h-full w-full object-cover" /> : <User size={10} className="m-1.5" />}
                </span>
              ))}
            </span>
          )}
          <ChevronRight size={16} className="shrink-0 text-[var(--on-surface-variant)]" />
        </button>
      )}
    </>
  );

  return (
    <>
      <PlajahIconGradientDefs />
      <div className="relative flex sticky top-0 h-screen z-50 shrink-0"
        onPointerMove={bumpIdle} onPointerDown={bumpIdle} onKeyDown={bumpIdle} onWheel={bumpIdle}>
        {/* Tier 1 — category rail */}
        <nav className="pj-rail flex flex-col items-center gap-1.5 py-3.5 h-screen overflow-y-auto custom-scrollbar border-r border-white/[0.07]"
          style={{ width: tier1W, background: 'linear-gradient(180deg,rgba(20,13,32,0.45),rgba(14,10,22,0.50))', backdropFilter: 'blur(28px)', WebkitBackdropFilter: 'blur(28px)' }}>
          <button onClick={toggleCollapsed} title={collapsed ? 'Expand' : 'Collapse'}
            className="grid place-items-center w-10 h-6 rounded-lg text-white/50 hover:text-white hover:bg-white/[0.08] mb-1">
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
          <button onClick={goHome} title="Plajah Social (Home)" aria-label="Plajah Social — home"
            aria-current={view === 'FEED' ? 'page' : undefined}
            className="pj-home-p w-11 h-11 rounded-[13px] grid place-items-center mb-1 bg-white transition-transform hover:-translate-y-px hover:scale-[1.04] active:scale-95"
            style={{ boxShadow: view === 'FEED' ? '0 0 0 2px #D40055, 0 6px 20px rgba(212,0,85,.38)' : '0 4px 16px rgba(107,0,153,.30)' }}>
            <span aria-hidden style={{
              fontFamily: 'var(--font-display, "Outfit", "Space Grotesk", sans-serif)', fontWeight: 900, fontSize: '1.7rem', lineHeight: 1,
              letterSpacing: '-0.04em', transform: 'translateY(-1px)',
              background: 'linear-gradient(135deg,#6B0099 0%,#D40055 55%,#FF8C00 100%)',
              WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextFillColor: 'transparent',
            }}>P</span>
          </button>
          {hasUser && (
            <button onClick={() => go('USER_PROFILE')} title="My profile" aria-label="Open my profile"
              aria-current={view === 'USER_PROFILE' ? 'page' : undefined}
              className="relative w-10 h-10 shrink-0 rounded-full overflow-hidden grid place-items-center mb-1 transition-transform hover:scale-[1.06] active:scale-95 bg-white/[0.10]"
              style={{ boxShadow: view === 'USER_PROFILE' ? '0 0 0 2px #D40055' : '0 0 0 1.5px rgba(255,255,255,.22)' }}>
              {avatarUrl
                ? <UserAvatar uid={auth.currentUser?.uid} src={avatarUrl} alt="" className="w-full h-full object-cover" />
                : <User size={18} className="text-white" />}
            </button>
          )}
          {homeOrg && onOpenHomeOrg && (
            <button onClick={() => { setLauncher(false); setFlyoutOpen(false); onOpenHomeOrg(homeOrg.id); }}
              title={`${homeOrg.name} (your org home)`} aria-label={`Back to ${homeOrg.name}`}
              aria-current={onOrgHome ? 'page' : undefined}
              className="relative w-10 h-10 rounded-full overflow-hidden grid place-items-center mb-1 transition-transform hover:scale-[1.06] active:scale-95 bg-white/[0.10]"
              style={{ boxShadow: onOrgHome ? '0 0 0 2px #D40055' : '0 0 0 1.5px rgba(255,255,255,.22)' }}>
              {homeOrg.logoUrl
                ? <img src={homeOrg.logoUrl} alt="" className="w-full h-full object-cover" />
                : <span className="text-white font-black text-[.95rem]" style={{ fontFamily: 'var(--font-display, sans-serif)' }}>{homeOrg.name.trim().charAt(0).toUpperCase() || <Landmark size={16} />}</span>}
            </button>
          )}
          <div className="w-10 h-px bg-white/[0.08] my-2" />
          {NAV_SECTIONS.map((s, i) => !sectionShown(i) ? null : (
            <button key={s.key} title={s.key}
              onClick={() => { setOpenCat(i); setCatPicked(true); if (collapsed) setFlyoutOpen(true); }}
              className={`pj-rail-btn relative grid place-items-center w-[46px] h-[46px] rounded-[13px] transition-colors shrink-0 ${i === openCat && !orgMode ? 'text-white' : 'text-white/55 hover:text-white hover:bg-white/[0.08]'}`}
              style={i === openCat && !orgMode ? { background: 'linear-gradient(135deg,#6B0099,#00DAF3)', boxShadow: '0 0 18px rgba(0,218,243,.32)' } : undefined}>
              {React.createElement(s.icon, { size: 20, style: i === openCat && !orgMode ? undefined : plajahIconStroke })}
            </button>
          ))}
          <div className="w-10 h-px bg-white/[0.08] my-2" />
          <div className="mt-auto flex flex-col items-center gap-1.5">
            <button title="Ask Aria" aria-label="Open Aria" onClick={onOpenAria}
              className="grid place-items-center w-11 h-11 rounded-[13px] hover:bg-white/[0.08] transition-colors shrink-0">
              <AriaMark size={30} lively />
            </button>
            {allowed('CHAT') && <IconBtn title="Messages" onClick={() => go('CHAT')} active={view === 'CHAT'}><MessageSquare size={18} style={view === 'CHAT' ? undefined : plajahIconStroke} /></IconBtn>}
            <IconBtn title="Go Live" onClick={onGoLive}><Radio size={18} style={plajahIconStroke} /></IconBtn>
            <IconBtn title="Notifications" onClick={onOpenNotifications} badge={notificationCount}><Bell size={18} style={plajahIconStroke} /></IconBtn>
            <IconBtn title="Files & Drive" onClick={() => go('PLAJAH_DRIVE')} active={view === 'PLAJAH_DRIVE'}><HardDrive size={18} style={view === 'PLAJAH_DRIVE' ? undefined : plajahIconStroke} /></IconBtn>
            <IconBtn title="Settings" onClick={() => go('CREATOR')}><SettingsIcon size={18} style={plajahIconStroke} /></IconBtn>
            {hasUser && <IconBtn title="Sign out" onClick={onSignOut}><LogOut size={18} style={plajahIconStroke} /></IconBtn>}
            {playerController && (
              <button title={nanoPop ? 'Hide player controls' : 'Show player controls'} aria-label="Show player controls" aria-expanded={nanoPop}
                onClick={() => setNanoPop(o => !o)}
                className={`pj-transport-reveal grid place-items-center w-11 h-11 rounded-full text-white shrink-0 ${nowPlaying ? 'is-playing' : ''}`}>
                <Play size={18} fill="currentColor" strokeWidth={0} className="ml-0.5" />
              </button>
            )}
            {playerController && nanoPop && createPortal(
              <>
                <div className="fixed inset-0 z-[1090]" onClick={() => setNanoPop(false)} aria-hidden="true" />
                <div className="fixed z-[1100]" style={{ left: slim ? 72 : 84, bottom: 16 }}>{playerController}</div>
              </>,
              document.body,
            )}
            <div className="w-10 h-px bg-white/[0.08] my-1" />
            <button title="Switch account" onClick={onOpenAccountSwitcher}
              className="relative w-10 h-10 rounded-full grid place-items-center font-display italic text-white text-[.8rem] overflow-hidden"
              style={{ background: avatarUrl ? undefined : 'linear-gradient(135deg,#6B0099,#00DAF3)' }}>
              {avatarUrl ? <UserAvatar uid={auth.currentUser?.uid} src={avatarUrl} alt="" className="w-full h-full object-cover" /> : (displayName?.[0]?.toUpperCase() || 'P')}
              {!!accountSlot && (
                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#FF8C00] text-[#2a1500] text-[9px] font-black grid place-items-center border-2 border-[#0E0A16]">{accountSlot}</span>
              )}
            </button>
          </div>
        </nav>

        {/* Tier 2 — labelled sub-column (inline when expanded) */}
        {!collapsed && (
          <div className="pj-pillar flex flex-col h-screen overflow-hidden border-r border-white/[0.07]"
            style={{ width: tier2W, background: 'linear-gradient(160deg,rgba(20,13,32,0.40),rgba(14,10,22,0.45))', backdropFilter: 'blur(28px)', WebkitBackdropFilter: 'blur(28px)' }}>
            {Tier2List}
          </div>
        )}

        {/* Collapsed flyout */}
        {collapsed && (
          <div className={`pj-pillar absolute top-0 h-screen flex flex-col z-40 border-r border-white/[0.14] shadow-2xl transition-all duration-200 ${flyoutOpen ? 'opacity-100 translate-x-0 pointer-events-auto' : 'opacity-0 -translate-x-2 pointer-events-none'}`}
            style={{ left: tier1W, width: tier2W, background: 'linear-gradient(160deg,rgba(20,13,32,0.42),rgba(14,10,22,0.48))', backdropFilter: 'blur(28px)', WebkitBackdropFilter: 'blur(28px)' }}
            onMouseLeave={() => setFlyoutOpen(false)}>
            {Tier2List}
          </div>
        )}
      </div>

      {/* Command launcher */}
      {launcher && (
        <div className="fixed inset-0 z-[400] bg-[rgba(7,6,12,0.72)] backdrop-blur-2xl px-[6%] py-11 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) setLauncher(false); }}>
          <div className="max-w-[720px] mx-auto animate-[fadeInUp_420ms_ease-out]">
            <button className="absolute top-4 right-6 text-white/60 hover:text-white" onClick={() => setLauncher(false)}><X size={22} /></button>
            <div className="rounded-[28px] border border-white/10 bg-[rgba(17,12,25,0.72)] shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop-blur-xl p-3.5">
              <div className="flex items-center gap-3 bg-[rgba(27,19,41,0.85)] border border-white/[0.12] rounded-2xl px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                <Search size={18} className="text-white/60" />
                <input ref={inputRef} value={query} onChange={e => setQuery(e.target.value)}
                  placeholder="Search Plajah — pages, people, music…"
                  className="flex-1 bg-transparent border-0 outline-none text-white text-[1rem] placeholder:text-white/35" />
                <span className="text-[.6rem] font-bold text-white/45 border border-white/15 rounded px-1.5 py-0.5">ESC</span>
              </div>
              {!query && (
                <>
                  <div className="text-[.6rem] font-black uppercase tracking-[0.2em] text-white/40 mt-6 mb-2.5">Recent</div>
                  <div className="flex flex-wrap gap-2">
                    {['FEED', 'MUSIC', 'PLAJAH_SPORTS', 'FABULA'].map(id => { const d = destById(id); if (!d) return null; const A = d.icon; return (
                      <button key={id} onClick={() => go(id)} className="inline-flex items-center gap-1.5 text-[.74rem] font-semibold text-white/85 px-3 py-1.5 rounded-full border border-white/[0.14] bg-white/[0.045] hover:bg-white/[0.09]"><A size={13} style={plajahIconStroke} /> {d.label}</button>
                    ); })}
                  </div>
                </>
              )}
              {query && <UniversalCommandResults query={query} onNavigate={onNavigate} onClose={() => setLauncher(false)} onVisitUser={onVisitUser} onSelectItem={onSelectItem} onSelectArticle={onSelectArticle} onSelectGame={onSelectGame} onSelectLiveFeed={onSelectLiveFeed} />}
              {(query ? [{ key: results.length + ' result' + (results.length === 1 ? '' : 's'), icon: Search, items: results }] as NavSection[] : NAV_SECTIONS.filter(x => visibleSection(x).length > 0)).map((s, si) => (
                <div key={si}>
                  <div className="text-[.6rem] font-black uppercase tracking-[0.2em] text-white/40 mt-5 mb-2.5 flex items-center gap-1.5">{React.createElement(s.icon, { size: 12, style: plajahIconStroke })} {query ? `Pages & tools · ${s.key}` : s.key}</div>
                  <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(92px,1fr))' }}>
                    {(query ? results : visibleSection(s)).map(d => { const A = d.icon; return (
                      <button key={d.id} onClick={() => go(d.id)}
                        className="flex flex-col items-center gap-1.5 text-center p-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.045] hover:bg-white/[0.1] hover:-translate-y-0.5 transition-all">
                        <span className="w-11 h-11 rounded-xl grid place-items-center bg-[#1B1329]"><A size={20} className="text-white/85" style={plajahIconStroke} /></span>
                        <span className="text-[.66rem] font-bold text-white/90 leading-tight">{d.label}</span>
                      </button>
                    ); })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default CommandSplitNav;
