import React, { useState, useEffect, useRef } from 'react';
import { useGlobalPlayerState, useGlobalPlayerProgress } from '../contexts/GlobalPlayerContext';
import { useUnifiedCasting } from '../hooks/useUnifiedCasting';
import { CastingHubModal } from './casting/CastingHubModal';
import { useViewport } from '../hooks/useViewport';
import { useShellNext } from '../hooks/useShellNext';
import { getPlatformInfo } from '../hooks/usePlatform';
import CommandPlayer from './CommandPlayer';
import TrackReactionButton from './TrackReactionButton';
import { Play, Pause, Activity, SkipBack, SkipForward, Volume2, Music, Radio, X, ChevronUp, ChevronDown, Library, Globe, Cast, Home, Search, MessageSquare, Bell, User as UserIcon, Moon, Sun, Palette, Sparkles, Tv, Repeat, Repeat1, Shuffle, Smartphone, Plus, Settings, LogOut, Upload, Shield, Maximize2, Minimize2, Share2, Users, Heart, Trophy, Layers, RotateCcw, List, Box, Video as VideoIcon, Headphones, ZapOff } from 'lucide-react';
import Logo from './Logo';
import AriaMark from './aria/AriaMark';
import { thumb, heroImage, slideshowImage, onThumbError, THUMB } from '../src/lib/imageThumb';
import { motion, AnimatePresence, useAnimation } from 'motion/react';
import MuxPlayer from '@mux/mux-player-react';
import { auth, listenToChatRooms } from '../services/backendService';
import { buildShareUrl, shareText } from '../services/deepLinkService';
import { UserProfile, ChatRoom } from '../types';
import Visualizer from './Visualizer';
import PaintPoolVisualizer from './PaintPoolVisualizer';
import AnimatedSlideshow from './AnimatedSlideshow';
import { resolveSlideshowImages } from '../services/slideshow';
import ThreeDImage from './ThreeDImage';

import { useAchievements } from '../contexts/AchievementContext';
import { fetchUserProfile } from '../services/backendService';
import { areTooltipsOff, setTooltipsOff } from '../lib/tooltipPref';

interface GlobalPlayerProps {
  onNavigate?: (view: any, params?: any) => void;
  bottomOffset?: string;
  topOffset?: string;
  theme?: string;
  setTheme?: (theme: any) => void;
  currentUser?: any;
  onLogout?: () => void;
  onUpload?: () => void;
  onOpenChat?: () => void;
  onOpenAchievements?: () => void;
  view?: string;
  isMobile?: boolean;
  userProfile?: UserProfile | null;
  onUpdateUserProfile?: (updates: Partial<UserProfile>) => void;
  onOpenAria?: () => void;
  /** Hide the floating nano (kept mounted so playback state survives) — App sets this while the
   *  nav pillar is collapsed and nothing is playing; the rail's play button brings it back. */
  nanoHidden?: boolean;
}

const GlobalPlayer: React.FC<GlobalPlayerProps> = ({
  onNavigate,
  bottomOffset = '0px',
  topOffset,
  theme,
  setTheme,
  currentUser,
  onLogout,
  onUpload,
  onOpenChat,
  onOpenAchievements,
  nanoHidden = false,
  view,
  isMobile = false,
  userProfile,
  onUpdateUserProfile,
  onOpenAria,
}) => {
  const vp = useViewport(); // live breakpoint — reacts to resize/rotate/fold (unlike the static isMobile prop)
  const shellNextGP = useShellNext();
  const isBigScreen = theme === 'BIG_SCREEN';
  const isPhoneMode = theme === 'PHONE' || isMobile || vp.isPhone;
  // On phones the persistent music transport is a distraction on text-centered
  // surfaces (feed, Lorea, chat, profiles, etc.) — only surface it on the music
  // views. Playback keeps running; the bar is display:none'd, not unmounted, so
  // audio/video isn't interrupted and it reappears on Chora/Radio/Player.
  const MUSIC_TRANSPORT_VIEWS = ['MUSIC', 'PLAYER', 'RADIO'];
  const isPhoneSized = theme === 'PHONE' || vp.isPhone; // phones only — tablets keep the bar
  // Hidden on non-music phone views. `transportForced` (set below via the context) can
  // override this at the usage site to reveal the bar (double-tap Chora / swipe-up pill).
  const hideTransportOnPhone = isPhoneSized && !MUSIC_TRANSPORT_VIEWS.includes(view || '');
  const { isCasting, activeDevice, stopCasting } = useUnifiedCasting();
  const [isCastModalOpen, setIsCastModalOpen] = useState(false);
  const { 
    currentTrack, 
    currentAlbum, 
    currentVideo, 
    isPlaying, 
    volume, 
    audioSource,
    pause, 
    resume, 
    togglePlay,
    setVolume, 
    next,
    prev,
    beginScratch,
    scratchBy,
    endScratch,
    resetAudioFx,
    isFxActive,
    toggleFullScreen,
    toggleAppFullScreen,
    repeatMode,
    setRepeatMode,
    isShuffle,
    setIsShuffle,
    playTrack,
    setVideoElement, 
    setCurrentVideo,
    analyser,
    isFrequencyVisualizerEnabled,
    setIsFrequencyVisualizerEnabled,
    visualizerType,
    setVisualizerType,
    isSlideshowActive,
    setIsSlideshowActive,
    isFullscreenSlideshowActive,
    setIsFullscreenSlideshowActive,
    isSlideshowAuto,
    setIsUserActive,
    isUserActive,
    nanoPosition,
    setIsNanoView,
    isNanoView,
    isNanoDocked,
    setIsNanoDocked,
    isShrunk,
    setIsShrunk,
    isMinimized,
    setIsMinimized,
    transportForced,
    setTransportForced,
    isThreeDEnabled,
    setIsThreeDEnabled,
    isSpatialAudioEnabled,
    setSpatialAudioEnabled,
    isTVMode,
    setIsTVMode,
    isMiniPlayerActive,
    setIsMiniPlayerActive,
    setIsPlayerExpanded,
  } = useGlobalPlayerState();
  const { currentTime, duration, seek } = useGlobalPlayerProgress();
  const { triggerAction } = useAchievements();
  // Jog-wheel scratch on the spinning cover: track the pointer's angle around the disc.
  const jogRef = useRef<{ ang: number } | null>(null);
  const jogAngle = (el: HTMLElement, x: number, y: number) => {
    const r = el.getBoundingClientRect();
    return Math.atan2(y - (r.top + r.height / 2), x - (r.left + r.width / 2)) * 180 / Math.PI;
  };

  const [isSpillOverOpen, setIsSpillOverOpen] = useState(false);
  const [tooltipsOff, setTooltipsOffState] = useState(areTooltipsOff());
  const [isLandscape, setIsLandscape] = useState(false);

  // Keep context in sync so Aria panel knows when to push up
  React.useEffect(() => { setIsPlayerExpanded(isSpillOverOpen); }, [isSpillOverOpen, setIsPlayerExpanded]);

  React.useEffect(() => {
    const handleOpenCast = () => setIsCastModalOpen(true);
    window.addEventListener('plajah:open-cast', handleOpenCast);
    return () => window.removeEventListener('plajah:open-cast', handleOpenCast);
  }, []);

  const [showVisualizerDrawer, setShowVisualizerDrawer] = useState(false);

  // ── Music Video Sync ────────────────────────────────────────────────────────
  const musicVideoRef = useRef<HTMLVideoElement | null>(null);
  const [showMusicVideo, setShowMusicVideo] = useState(false);
  const [musicVideoReady, setMusicVideoReady] = useState(false);

  const isPlatformVideoUrl = (url?: string) =>
    !!url && url.includes('firebasestorage.googleapis.com');

  // Preload the linked music video whenever the track changes (platform uploads only)
  useEffect(() => {
    const videoUrl = currentTrack?.videoUrl;
    setShowMusicVideo(false);
    setMusicVideoReady(false);
    if (!videoUrl || !isPlatformVideoUrl(videoUrl)) return;
    const vid = document.createElement('video');
    vid.src = videoUrl;
    vid.preload = 'auto';
    vid.muted = false;
    vid.oncanplaythrough = () => setMusicVideoReady(true);
    musicVideoRef.current = vid;
    return () => { vid.pause(); vid.src = ''; };
  }, [currentTrack?.id, currentTrack?.videoUrl]);

  const switchToMusicVideo = () => {
    const vid = musicVideoRef.current;
    if (!vid || !currentTrack?.videoUrl || !isPlatformVideoUrl(currentTrack.videoUrl)) return;
    const videoDuration = vid.duration || 0;
    if (duration > 0 && videoDuration > 0) {
      const lyrics = currentTrack.lyrics || '';
      const words = lyrics.trim() ? lyrics.split(/\s+/).filter(Boolean) : [];
      let syncTime: number;
      if (words.length > 0) {
        const wordIdx = Math.round((currentTime / duration) * words.length);
        syncTime = (wordIdx / words.length) * videoDuration;
      } else {
        syncTime = (currentTime / duration) * videoDuration;
      }
      vid.currentTime = Math.max(0, Math.min(syncTime, videoDuration - 0.5));
    }
    vid.volume = volume;
    setShowMusicVideo(true);
    vid.play().catch(() => {});
  };

  const closeMusicVideo = () => {
    musicVideoRef.current?.pause();
    setShowMusicVideo(false);
  };

  useEffect(() => {
    const checkOrientation = () => {
      setIsLandscape(window.innerWidth > window.innerHeight && window.innerHeight < 500);
    };
    checkOrientation();
    let t: ReturnType<typeof setTimeout>;
    const onResize = () => { clearTimeout(t); t = setTimeout(checkOrientation, 150); };
    window.addEventListener('resize', onResize, { passive: true });
    return () => { window.removeEventListener('resize', onResize); clearTimeout(t); };
  }, []);
  const [isPlaylistExpanded, setIsPlaylistExpanded] = useState(false);
  const [isEssentialMode, setIsEssentialMode] = useState(false);
  const [pulse, setPulse] = useState(1);
  // Phones: publish how much of the screen bottom the fixed transport (and the tab bar under it)
  // covers, as --pj-phone-bottom-chrome, so full-height surfaces (the album player's tab dock)
  // can stop exactly above it instead of sliding underneath and needing a second page scroll.
  const transportBarRef = useRef<HTMLDivElement>(null);
  const publishPhoneChrome = React.useCallback(() => {
    const root = document.documentElement;
    const el = transportBarRef.current;
    if (!isPhoneMode || !el || el.getClientRects().length === 0) {
      root.style.removeProperty('--pj-phone-bottom-chrome');
      return;
    }
    const gap = Math.max(0, Math.round(window.innerHeight - el.getBoundingClientRect().top));
    root.style.setProperty('--pj-phone-bottom-chrome', `${gap}px`);
  }, [isPhoneMode]);

  const [isMobileSlideshowOpen, setIsMobileSlideshowOpen] = useState(false);
  const [showVolume, setShowVolume] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showPreview, setShowPreview] = useState(true);
  const [latestRooms, setLatestRooms] = useState<ChatRoom[]>([]);
  const [showThemeGallery, setShowThemeGallery] = useState(false);

  // Artist Radio Station Logic
  const [radioStats, setRadioStats] = useState({ songCount: 0, lastCheckTime: Date.now() });
  const [isInterventionPlaying, setIsInterventionPlaying] = useState(false);
  const [interventionMessage, setInterventionMessage] = useState<string | null>(null);

  useEffect(() => {
    if (audioSource === 'RADIO' && currentTrack) {
      setRadioStats(prev => ({ ...prev, songCount: prev.songCount + 1 }));
    }
  }, [currentTrack?.id, audioSource]);

  useEffect(() => {
    const checkInterventions = async () => {
      if (audioSource !== 'RADIO' || isInterventionPlaying) return;

      const artistId = currentAlbum?.id?.startsWith('artist_radio_')
        ? currentAlbum.id.replace('artist_radio_', '')
        : null;
      
      if (!artistId) return;

      try {
        const artist = await fetchUserProfile(artistId);
        if (!artist.radioSettings?.enabled) return;

        const { stingerFrequency = 5, adFrequency = 20, stingers = [], ads = [], scheduledEvents = [] } = artist.radioSettings;

        // Check for scheduled events (2 mins before)
        const now = Date.now();
        const upcomingEvent = scheduledEvents.find(e => {
          const timeToEvent = e.startTime - now;
          return timeToEvent > 0 && timeToEvent <= 120000; // Within 2 mins
        });

        if (upcomingEvent) {
          setIsInterventionPlaying(true);
          setInterventionMessage(`BREAKING: ${upcomingEvent.title} starting in 2 minutes!`);
          pause();
          setTimeout(() => {
            setIsInterventionPlaying(false);
            setInterventionMessage(null);
            resume();
            // In a real app, we'd navigate to the live event here
          }, 10000); // 10s message break for simulation
          return;
        }

        // Check for Ads
        if (radioStats.songCount > 0 && radioStats.songCount % adFrequency === 0) {
          if (ads.length > 0) {
            setIsInterventionPlaying(true);
            setInterventionMessage("PERSONALIZED ADVERTISEMENT");
            pause();
            const adAudio = new Audio(ads[Math.floor(Math.random() * ads.length)]);
            adAudio.play();
            adAudio.onended = () => {
              setIsInterventionPlaying(false);
              setInterventionMessage(null);
              resume();
            };
          }
        } 
        // Check for Stingers
        else if (radioStats.songCount > 0 && radioStats.songCount % stingerFrequency === 0) {
          if (stingers.length > 0) {
            setIsInterventionPlaying(true);
            setInterventionMessage("STATION IDENTIFICATION");
            pause();
            const stingerAudio = new Audio(stingers[Math.floor(Math.random() * stingers.length)]);
            stingerAudio.play();
            stingerAudio.onended = () => {
              setIsInterventionPlaying(false);
              setInterventionMessage(null);
              resume();
            };
          }
        }
      } catch (err) {
        console.error('Radio intervention error:', err);
      }
    };

    checkInterventions();
  }, [radioStats.songCount, audioSource]);

  useEffect(() => {
    // The docked nano runs its own wake-on-activity rule in App.tsx (it starts collapsed and
    // never auto-shrinks on a timer), so leave it alone here.
    if (isNanoDocked) return;
    const nonMusicViews = ['CHAT', 'USER_PROFILE', 'SEARCH', 'FEED', 'DASHBOARD', 'SETTINGS', 'HELP_CENTER'];
    if (nonMusicViews.includes(view) && !isPlaying) {
        setIsMinimized(true);
    } else if (isPlaying) {
        setIsMinimized(false);
    }
  }, [view, isPlaying, isNanoDocked]);

  // A forced-transport reveal is transient: hide it again once the user navigates away.
  useEffect(() => { setTransportForced(false); }, [view, setTransportForced]);

  // Swipe-up on the persistent now-playing pill opens the extra-settings drawer.
  useEffect(() => {
    const openDrawer = () => { setTransportForced(true); setIsSpillOverOpen(true); };
    window.addEventListener('PLAJAH_OPEN_PLAYER_DRAWER', openDrawer);
    return () => window.removeEventListener('PLAJAH_OPEN_PLAYER_DRAWER', openDrawer);
  }, [setTransportForced]);

  useEffect(() => {
    if (currentUser) {
      const unsubscribe = listenToChatRooms((rooms) => {
        setLatestRooms(rooms.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3));
      });
      return () => unsubscribe();
    }
  }, [currentUser]);

  const formatTime = (time: number) => {
    if (isNaN(time)) return '0:00';
    const hrs = Math.floor(time / 3600);
    const mins = Math.floor((time % 3600) / 60);
    const secs = Math.floor(time % 60);
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const progress = (currentTime / duration) * 100 || 0;

  const handleShare = () => {
    // Route through /share so Facebook/X crawl the rich card. A plain /?type= link hits
    // static index.html and previews as the generic Plajah default graphic.
    let shareUrl = window.location.href;
    if (currentVideo) {
      shareUrl = buildShareUrl('video', currentVideo.id);
    } else if (currentAlbum) {
      shareUrl = buildShareUrl((currentAlbum as any).subType === 'PLAYLIST' ? 'playlist' : 'album', currentAlbum.id, { track: currentTrack?.id });
    }
    const title = currentTrack?.title || currentVideo?.title || currentAlbum?.title || 'Check this out!';
    const artist = currentTrack?.artist || currentAlbum?.artist;

    if (navigator.share) {
      navigator.share({ title, text: shareText(title, artist), url: shareUrl }).catch(console.error);
    } else {
      navigator.clipboard.writeText(shareUrl);
      alert('Link copied to clipboard!');
    }
  };

  const nanoControls = useAnimation();

  useEffect(() => {
    setPulse(1);
  }, []); // Permanently disabled sound reactivity

  useEffect(() => {
    if (isNanoView) {
      nanoControls.start({ 
        opacity: 1, 
        scale: 1, 
        height: isMinimized ? 150 : 480,
        rotateY: isSlideshowActive ? 180 : 0
      });
    }
  }, [isNanoView, isMinimized, isSlideshowActive, nanoControls]);

  const snapReset = async () => {
    await nanoControls.start({ x: 0, y: 0, transition: { type: 'spring', damping: 20 } });
  };

  // ── New shell (beta): the Command Player owns every desktop surface. The new
  // Command Split pillar doesn't host a nano, so we float it here instead of the
  // sidebar — nano = a bottom-left card, full = the bottom bar. Phones keep classic.
  //
  // MUST exclude TV. App.tsx's own inline CommandPlayer mount already skips TV
  // (`!getPlatformInfo().isTV`) and falls through to plain <GlobalPlayer>, on the
  // assumption that GlobalPlayer's internal logic is TV-safe. It wasn't: this
  // branch re-derives the same "New shell" decision independently, with no TV
  // check of its own — so on a TV (shellNext defaults ON, and a TV is never
  // "phone mode") it rendered the desktop floating nano / bottom bar over the
  // TV's own TvTopTabs UI. That was the "floating desktop player is on my TV"
  // bug. isTVMode from context exists for exactly this but is dead (settable,
  // never re-read) — call getPlatformInfo().isTV directly, same as every other
  // TV gate in App.tsx, so this can't drift out of sync again.
  useEffect(() => {
    publishPhoneChrome();
    const el = transportBarRef.current;
    const ro = el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => publishPhoneChrome()) : null;
    if (el) ro?.observe(el);
    window.addEventListener('resize', publishPhoneChrome);
    // The minimize slide is a transform (no resize event) — re-measure once it settles.
    const t = window.setTimeout(publishPhoneChrome, 450);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', publishPhoneChrome);
      window.clearTimeout(t);
      document.documentElement.style.removeProperty('--pj-phone-bottom-chrome');
    };
  }, [publishPhoneChrome, isMinimized, isShrunk, isLandscape, view, transportForced, !!currentTrack, !!currentVideo, isPlaying]);

  if (shellNextGP.enabled && !isPhoneMode && !getPlatformInfo().isTV) {
    if (!currentTrack && !currentVideo && !isPlaying) return null;
    const cp = (variant: 'full' | 'nano') => (
      <CommandPlayer
        variant={variant}
        onOpenStage={() => onNavigate?.('PLAYER', currentAlbum ? ({ album: currentAlbum } as any) : undefined)}
        onOpenQueue={() => onNavigate?.('QUEUE')}
        onExpandFromNano={() => { setIsNanoDocked(false); setIsNanoView(false); }}
        onMinimize={() => setIsMinimized(true)}
      />
    );
    if (isNanoView) {
      return (
        <div className="fixed z-[1000]" style={{ left: '1rem', bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
          {cp('nano')}
        </div>
      );
    }
    return <div className="fixed left-0 right-0 bottom-0 z-[1000]">{cp('full')}</div>;
  }

  if (isNanoView && isNanoDocked && !isPhoneMode) return null;
  if (!currentTrack && !currentVideo && !isPlaying) return null;

  if (isNanoView && !isPhoneMode) {
    return (
      <>
      {/* Expand button removed — use the Controller button in the left sidebar */}
      <div
        aria-hidden={nanoHidden || undefined}
        className={`fixed fixed-bottom-safe fixed-left-safe z-[200] transition-opacity ${nanoHidden ? 'duration-300 opacity-0 pointer-events-none invisible' : `duration-1000 ${isUserActive ? 'opacity-100' : 'opacity-30'}`}`}
        style={{ perspective: '1200px' }}
      >
        <motion.div
          drag
          dragMomentum={true}
          onDragStart={() => document.body.style.userSelect = 'none'}
          onDragEnd={() => document.body.style.userSelect = ''}
          animate={nanoControls}
          initial={{ opacity: 0, scale: 0.9, x: 0, y: 0, height: 480 }}
          transition={{ rotateY: { duration: 0.8, ease: "circOut" }, height: { duration: 0.5, ease: "easeInOut" } }}
          style={{ transformStyle: 'preserve-3d' }}
          className="w-85 relative cursor-move select-none"
        >
          {/* FRONT: Player View */}
          <div 
            className="absolute inset-0 bg-black/40 backdrop-blur-3xl border border-white/10 rounded-[3rem] shadow-[0_32px_64px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden"
            style={{ backfaceVisibility: 'hidden' }}
          >
            {/* Utility Header */}
            {!isMinimized && (
              <div className="px-6 pt-8 flex flex-col gap-4 z-20 relative pointer-events-auto" onPointerDown={e => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                  {/* Buttons */}
                  <div className="flex flex-col items-center">
                    <div className="flex items-center gap-1">
                       <button onClick={() => onNavigate?.('DASHBOARD')} className="p-2 text-white/40 hover:text-white transition-all bg-white/5 rounded-xl" title="Home"><Home size={14} /></button>
                       <button onClick={() => onNavigate?.('USER_PROFILE')} className="p-2 text-white/40 hover:text-white transition-all bg-white/5 rounded-xl" title="Profile"><UserIcon size={14} /></button>
                        <button 
                          onClick={() => setIsEssentialMode(!isEssentialMode)} 
                          className={`p-2 transition-all rounded-xl ${isEssentialMode ? 'bg-small-orange text-white' : 'text-white/40 hover:text-white bg-white/5'}`} 
                          title="Essential mode"
                        >
                          <Layers size={14} />
                        </button>
                        <button 
                          onClick={() => setIsCastModalOpen(true)} 
                          className={`p-2 transition-all rounded-xl relative ${isCasting ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 shadow-[0_0_12px_rgba(0,245,212,0.3)]' : 'text-white/40 hover:text-white bg-white/5'}`} 
                          title={isCasting ? `Casting to ${activeDevice?.name || 'Device'}` : "Cast to a TV or speaker"}
                        >
                          <Cast size={14} />
                          {isCasting && (
                            <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                          )}
                        </button>
                        <button onClick={() => onNavigate?.('SETTINGS')} className="p-2 text-white/40 hover:text-white transition-all bg-white/5 rounded-xl" title="Settings"><Settings size={14} /></button>
                     </div>
                     <span className="text-[7px] font-black uppercase tracking-widest text-white/40 mt-1">Navigate</span>
                  </div>
                  
                  {/* Compact Theme Switcher */}
                  <div className="flex flex-col items-center">
                    <div className="flex items-center gap-0.5 p-1 bg-black/40 backdrop-blur-md rounded-xl border border-white/10">
                       <button onClick={() => setTheme?.('DARK')} className={`p-1.5 rounded-lg transition-all ${theme === 'DARK' ? 'bg-white text-black' : 'text-white/40 hover:text-white'}`} title="Dark"><Moon size={12} /></button>
                       <button onClick={() => setTheme?.('LIGHT')} className={`p-1.5 rounded-lg transition-all ${theme === 'LIGHT' ? 'bg-black text-white' : 'text-white/40 hover:text-white'}`} title="Light"><Sun size={12} /></button>
                       <button onClick={() => setTheme?.('PLAJAH')} className={`p-1.5 rounded-lg transition-all ${theme === 'PLAJAH' ? 'bg-small-orange text-white' : 'text-white/40 hover:text-white'}`} title="Plajah"><Sparkles size={12} /></button>
                       <button onClick={() => setTheme?.('NEBULA')} className={`p-1.5 rounded-lg transition-all ${theme === 'NEBULA' ? 'bg-indigo-500 text-white' : 'text-white/40 hover:text-white'}`} title="Nebula"><Globe size={12} /></button>
                    </div>
                    <span className="text-[7px] font-black uppercase tracking-widest text-white/40 mt-1">Themes</span>
                  </div>
                </div>
              </div>
            )}
            
            {/* Visualizer/Art Area */}
            {!isMinimized && (
              <>
                <div className="absolute top-0 left-0 w-24 h-24 z-10 bg-white/[0.02] border-t border-l border-white/10 rounded-tl-[3rem] hover:bg-small-orange/10 transition-colors" />
                <div className="absolute top-0 right-0 w-24 h-24 z-10 bg-white/[0.02] border-t border-r border-white/10 rounded-tr-[3rem] hover:bg-small-orange/10 transition-colors" />
                <div className="absolute bottom-0 left-0 w-24 h-24 z-10 bg-white/[0.02] border-b border-l border-white/10 rounded-bl-[3rem] hover:bg-small-orange/10 transition-colors" />
                <div className="absolute bottom-0 right-0 w-24 h-24 z-10 bg-white/[0.02] border-b border-r border-white/10 rounded-br-[3rem] hover:bg-small-orange/10 transition-colors" />

                {/* Dock back + Reset buttons */}
                <div className="absolute top-4 right-4 z-50 flex items-center gap-1.5" onPointerDown={e => e.stopPropagation()}>
                  <button
                    onClick={(e) => { e.stopPropagation(); setIsNanoDocked(true); }}
                    className="p-2.5 bg-black/40 hover:bg-black/60 text-white/40 hover:text-small-orange rounded-full transition-all border border-white/10 active:scale-90"
                    title="Dock to sidebar"
                  >
                    <Minimize2 size={12} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); snapReset(); }}
                    className="p-2.5 bg-black/40 hover:bg-black/60 text-white/40 hover:text-white rounded-full transition-all border border-white/10 active:scale-90"
                    title="Reset Position"
                  >
                    <RotateCcw size={12} />
                  </button>
                </div>

                {/* Visualizer Header */}
                <div className="flex-1 relative overflow-hidden">
                  {/* Hypnotic Flow — always present, dimmed when Paint Pool active */}
                  <div className="absolute inset-0 pointer-events-none"
                    style={{ opacity: visualizerType === 'PAINT' ? 0.12 : 0.4, transition: 'opacity 0.8s ease' }}>
                    <Visualizer
                      analyser={analyser}
                      themeColor={currentAlbum?.themeColor || '#FF8C00'}
                      trackTitle={currentTrack?.title || ''}
                      artist={currentAlbum?.artist || ''}
                      isPlaying={isPlaying}
                      isVideoMode={!!currentVideo}
                    />
                  </div>
                  {/* Paint Pool — shown when Paint mode active */}
                  {visualizerType === 'PAINT' && isFrequencyVisualizerEnabled && (
                    <div className="absolute inset-0 pointer-events-none" style={{ opacity: 0.85, transition: 'opacity 0.8s ease' }}>
                      <PaintPoolVisualizer analyser={analyser} isPlaying={isPlaying} />
                    </div>
                  )}

                  {/* Album Art Overlay (Spinning Vinyl) — drag to scratch */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <motion.div
                      animate={isPlaying ? { rotate: 360 } : { rotate: 0 }}
                      transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
                      className="w-40 h-40 rounded-full border-8 border-white/5 shadow-3xl relative overflow-hidden ring-1 ring-white/10 pointer-events-auto cursor-grab active:cursor-grabbing touch-none"
                      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); jogRef.current = { ang: jogAngle(e.currentTarget as HTMLElement, e.clientX, e.clientY), sx: e.clientX, sy: e.clientY, moved: false }; beginScratch(); }}
                      onPointerMove={(e) => {
                        if (!jogRef.current) return;
                        // Distinguish a tap from a scratch: only past a small threshold is it a drag.
                        if (Math.hypot(e.clientX - (jogRef.current.sx ?? e.clientX), e.clientY - (jogRef.current.sy ?? e.clientY)) > 6) jogRef.current.moved = true;
                        const a = jogAngle(e.currentTarget as HTMLElement, e.clientX, e.clientY);
                        let d = a - jogRef.current.ang;
                        if (d > 180) d -= 360; else if (d < -180) d += 360; // unwrap
                        jogRef.current.ang = a;
                        scratchBy((d / 360) * 1.8); // ~one turn = 1.8s (33rpm)
                      }}
                      onPointerUp={(e) => {
                        try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* */ }
                        const wasTap = !!jogRef.current && !jogRef.current.moved;
                        jogRef.current = null; endScratch();
                        // A tap on the vinyl (no scratch) opens the album view of what's playing.
                        if (wasTap) { if (currentAlbum) onNavigate?.('PLAYER', { album: currentAlbum }); else if (currentVideo) onNavigate?.('PLAYER', { video: currentVideo }); }
                      }}
                      onPointerCancel={() => { jogRef.current = null; endScratch(); }}
                    >
                      <img 
                        src={currentAlbum?.coverImage || undefined} 
                        className="w-full h-full object-cover" 
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-10 h-10 rounded-full bg-black shadow-inner border border-white/20" />
                      </div>
                    </motion.div>
                  </div>

                  {/* Video Floating Preview inside Nano */}
                  {currentVideo && view !== 'MOVIE_UX' && view !== 'PLAYER' && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="absolute bottom-4 right-4 w-32 aspect-video bg-black rounded-xl overflow-hidden shadow-2xl border border-white/10 z-10 cursor-pointer group"
                      onClick={(e) => { e.stopPropagation(); togglePlay(); }}
                    >
                      {currentVideo?.muxPlaybackId ? (
                        <MuxPlayer
                          ref={v => {
                            if (v) setVideoElement(v as any);
                          }}
                          playbackId={currentVideo.muxPlaybackId}
                          autoPlay="any"
                          muted // Nano preview usually muted
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <video 
                          ref={v => {
                            if (v) setVideoElement(v);
                          }}
                          src={currentVideo?.url || undefined}
                          className="w-full h-full object-cover"
                          playsInline
                          autoPlay
                          muted
                        />
                      )}
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        {isPlaying ? <Pause size={16} className="text-white" /> : <Play size={16} className="text-white fill-white" />}
                      </div>
                    </motion.div>
                  )}
                </div>
              </>
            )}

            {/* Controls */}
            <div className={`relative z-10 border-t border-white/5 bg-black/40 backdrop-blur-2xl ${isMinimized ? 'px-2 py-2 flex items-center gap-2' : 'px-8 py-6'}`} onPointerDown={e => e.stopPropagation()}>
              
              {isMinimized && (
                <button
                  onClick={() => currentAlbum ? onNavigate?.('PLAYER', { album: currentAlbum }) : currentVideo ? onNavigate?.('PLAYER', { video: currentVideo }) : undefined}
                  className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 border border-white/10 hover:border-white/30 hover:scale-105 transition-all cursor-pointer"
                  title="Back to album"
                >
                  <img
                    src={currentAlbum?.coverImage || undefined}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </button>
              )}

              {isMinimized && (currentTrack || currentVideo) && (
                <button
                  onClick={() => currentAlbum ? onNavigate?.('PLAYER', { album: currentAlbum }) : currentVideo ? onNavigate?.('PLAYER', { video: currentVideo }) : undefined}
                  className="flex flex-col min-w-0 flex-shrink text-left cursor-pointer hover:opacity-80 transition-opacity"
                  title="Back to album"
                >
                  <span className="text-[10px] font-black uppercase tracking-tight truncate text-white leading-tight max-w-[100px]">
                    {currentTrack?.title || currentVideo?.title || 'Playing'}
                  </span>
                  <span className="text-[8px] font-bold uppercase tracking-widest truncate text-small-orange/70 leading-tight">
                    {currentAlbum?.artist || ''}
                  </span>
                </button>
              )}

              <div className={`flex flex-col flex-1 ${isMinimized ? 'gap-1' : 'gap-5'}`}>

                {!isMinimized && (
                  <div className={`text-center ${isMinimized ? 'mb-1' : 'mb-6'}`}>
                    <button
                      onClick={() => currentAlbum ? onNavigate?.('PLAYER', { album: currentAlbum }) : currentVideo ? onNavigate?.('PLAYER', { video: currentVideo }) : undefined}
                      className="hover:opacity-80 transition-opacity cursor-pointer w-full"
                      title="Back to album"
                    >
                      <h3 className="text-sm font-display font-black uppercase tracking-[0.1em] truncate text-white px-2">{currentTrack?.title || 'No Track Playing'}</h3>
                    </button>
                    {!isMinimized && <p className="text-[10px] font-label font-black text-small-orange uppercase tracking-[0.2em] truncate opacity-60">{currentAlbum?.artist || 'Unknown Artist'}</p>}
                    {currentTrack?.isEclipsa && !isMinimized && (
                      <div className="flex items-center justify-center gap-1.5 mt-1">
                        <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-500/40 text-violet-300 text-[8px] font-black uppercase tracking-widest">
                          <Headphones size={9} /> Eclipsa Spatial Audio
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Progress Bar */}
                <div className="group/progress cursor-pointer" onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const percent = (e.clientX - rect.left) / rect.width;
                  seek(percent * duration);
                }}>
                  <div className="h-1 bg-white/10 rounded-full overflow-hidden relative">
                    <motion.div 
                      className="absolute inset-y-0 left-0 bg-small-orange shadow-[0_0_12px_rgba(255,140,0,0.4)]" 
                      initial={false}
                      animate={{ width: `${(currentTime / (duration || 1)) * 100}%` }}
                    />
                  </div>
                </div>

                {/* Buttons Row */}
                <div className="flex items-center justify-between">
                  <div className="flex flex-col items-center">
                    <div className="flex items-center gap-0">
                      <button
                        onClick={() => setIsShuffle(!isShuffle)}
                        className={`p-1 transition-all ${isShuffle ? 'text-green-400' : 'text-white/40 hover:text-white'}`}
                        title={isShuffle ? "Shuffle On" : "Shuffle Off"}
                      >
                        <Shuffle size={isMinimized ? 11 : 14} />
                      </button>
                      <button
                        onClick={() => {
                          if (repeatMode === 'OFF') setRepeatMode('ALL');
                          else if (repeatMode === 'ALL') setRepeatMode('ONE');
                          else setRepeatMode('OFF');
                        }}
                        className={`p-1 transition-all ${repeatMode !== 'OFF' ? 'text-small-orange' : 'text-white/40 hover:text-white'}`}
                        title={repeatMode === 'ONE' ? "Repeat One" : repeatMode === 'ALL' ? "Repeat All" : "Repeat Off"}
                      >
                        {repeatMode === 'ONE' ? <Repeat1 size={isMinimized ? 11 : 14} /> : <Repeat size={isMinimized ? 11 : 14} />}
                      </button>
                      <button onClick={prev} className={`p-1 text-white/40 hover:text-white transition-all`}><SkipBack size={isMinimized ? 12 : 16} /></button>
                      <button 
                        onClick={togglePlay}
                        className={`${isMinimized ? 'w-8 h-8' : 'w-12 h-12'} rounded-full bg-white text-black flex items-center justify-center shadow-2xl hover:scale-110 active:scale-95 transition-all`}
                      >
                        {isPlaying ? <Pause size={isMinimized ? 14 : 22} fill="black" /> : <Play size={isMinimized ? 14 : 22} fill="black" className="ml-0.5" />}
                      </button>
                      <button onClick={next} className={`p-1 text-white/40 hover:text-white transition-all`}><SkipForward size={isMinimized ? 12 : 16} /></button>
                    </div>
                    <span className="text-[7px] font-black uppercase tracking-widest text-white/40 mt-1">Playback</span>
                  </div>

                  <div className="flex flex-col items-center">
                    <div className="flex items-center gap-0">
                      <button
                        onClick={() => resetAudioFx?.()}
                        className={`p-1 rounded-lg transition-all ${isFxActive ? 'text-red-300 bg-red-500/15 animate-pulse' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                        title="Kill DJ audio FX — reset to natural dry sound"
                      >
                        <ZapOff size={isMinimized ? 11 : 14} />
                      </button>
                      <button
                        onClick={() => setIsFrequencyVisualizerEnabled(!isFrequencyVisualizerEnabled)}
                        className={`p-1 rounded-lg transition-all ${isFrequencyVisualizerEnabled ? 'text-small-orange bg-small-orange/10' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                        title="Frequency FX"
                      >
                        <Activity size={isMinimized ? 11 : 14} />
                      </button>
                      <button 
                        onClick={() => setIsMiniPlayerActive(!isMiniPlayerActive)} 
                        className={`p-1 rounded-lg transition-all ${isMiniPlayerActive ? 'text-small-orange bg-small-orange/10' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                        title="Toggle Mini Player"
                      >
                        <Tv size={isMinimized ? 11 : 14} />
                      </button>
                      <button
                        onClick={() => setIsThreeDEnabled(!isThreeDEnabled)}
                        className={`p-1 rounded-lg transition-all ${isThreeDEnabled ? 'text-small-orange bg-small-orange/10' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                        title="3D Depth Mapping"
                      >
                        <Box size={isMinimized ? 11 : 14} />
                      </button>
                      <button
                        onClick={() => setSpatialAudioEnabled(!isSpatialAudioEnabled)}
                        className={`p-1 rounded-lg transition-all ${isSpatialAudioEnabled ? 'text-violet-400 bg-violet-500/10' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                        title="Eclipsa Spatial Audio (HRTF)"
                      >
                        <Headphones size={isMinimized ? 11 : 14} />
                      </button>
                      <button 
                        onClick={() => setIsSlideshowActive(!isSlideshowActive)} 
                        className={`p-1 rounded-lg transition-all ${isSlideshowActive ? 'text-small-orange bg-small-orange/10' : 'text-white/40 hover:text-white hover:bg-white/5'}`}
                        title="Flip to Slideshow"
                      >
                        <Layers size={isMinimized ? 12 : 16} />
                      </button>
                      <button onClick={() => setIsMinimized(v => !v)} className={`p-1 rounded-lg transition-all ${isMinimized ? 'text-small-orange bg-small-orange/10' : 'text-white/40 hover:text-white hover:bg-white/5'}`} title="Minimize/Expand">
                        {isMinimized ? <Maximize2 size={isMinimized ? 12 : 16} /> : <Minimize2 size={isMinimized ? 12 : 16} />}
                      </button>
                      <button onClick={() => setIsNanoView?.(false)} className="p-1 text-white/40 hover:text-white hover:bg-white/5 rounded-lg transition-all" title="Expand View">
                        <Maximize2 size={isMinimized ? 12 : 16} />
                      </button>
                    </div>
                    <span className="text-[7px] font-black uppercase tracking-widest text-white/40 mt-1">View States</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* BACK: Slideshow View */}
          <div 
            className="absolute inset-0 bg-black/95 backdrop-blur-3xl border border-white/10 rounded-[3rem] shadow-[0_32px_64px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden"
            style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
          >
            <div className="flex-1 relative overflow-hidden">
              {resolveSlideshowImages(currentAlbum, currentTrack).length > 0 ? (
                <div className="w-full h-full relative">
                  {/* Track images take priority over the album set, matching every other
                      slideshow surface — this face used to read album.slideshow alone and
                      claimed "no assets" for albums whose slides live on their tracks. */}
                  <Slideshow images={resolveSlideshowImages(currentAlbum, currentTrack)} />
                </div>
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-white/20 gap-4">
                  <div className="w-16 h-16 rounded-3xl bg-white/5 flex items-center justify-center">
                    <Music size={24} />
                  </div>
                  <div className="space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-[0.3em] text-white/40">Pure Audio Experience</span>
                    <p className="text-[8px] font-medium leading-relaxed uppercase tracking-widest text-white/20">No slideshow assets available for this release</p>
                  </div>
                </div>
              )}
              
              {/* Overlay Gradient for Text Readability */}
              <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-black/40 pointer-events-none" />

              <button 
                onClick={() => setIsSlideshowActive(false)}
                className="absolute top-6 right-6 p-3 bg-white/10 hover:bg-white/20 rounded-full text-white/40 hover:text-white transition-all z-20 border border-white/10 backdrop-blur-lg"
              >
                <RotateCcw size={16} />
              </button>
            </div>

            <div className="p-8 pb-10 space-y-6" onPointerDown={e => e.stopPropagation()}>
               <div className="text-center space-y-1">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <span className="w-2 h-2 rounded-full bg-small-orange shadow-[0_0_8px_orange]" />
                  <span className="text-[9px] font-black text-small-orange uppercase tracking-[0.4em]">Cinematic</span>
                </div>
                <h3 className="text-xs font-black uppercase tracking-widest truncate text-white px-2">{currentTrack?.title}</h3>
              </div>
              
              <div className="flex items-center justify-center gap-8">
                <button onClick={prev} className="text-white/40 hover:text-white transition-all hover:scale-110"><SkipBack size={24} /></button>
                 <button
                    onClick={togglePlay}
                    className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center shadow-[0_0_30px_rgba(255,255,255,0.2)] hover:scale-110 active:scale-95 transition-all"
                  >
                    {isPlaying ? <Pause size={28} fill="black" /> : <Play size={28} fill="black" className="ml-1" />}
                  </button>
                <button onClick={next} className="text-white/40 hover:text-white transition-all hover:scale-110"><SkipForward size={24} /></button>
              </div>
              {/* Taste — teaches Chora what to recommend (works for Chora, Audius & library tracks). */}
              {currentTrack && audioSource !== 'VIDEO' && (
                <div className="flex items-center justify-center mt-3">
                  <TrackReactionButton track={currentTrack} album={currentAlbum} size={19} box={44} />
                </div>
              )}
            </div>
          </div>

          {/* BACK: Slideshow Player */}
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-3xl border border-white/10 rounded-[3rem] shadow-[0_32px_64px_rgba(0,0,0,0.8)] flex flex-col overflow-hidden"
            style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
          >
             <div className="absolute inset-0 opacity-80">
               <AnimatedSlideshow 
                 images={resolveSlideshowImages(currentAlbum, currentTrack)} 
                 isPlaying={isPlaying} 
                 themeColor={currentAlbum?.themeColor || '#FF8C00'} 
                 artistNotes={currentTrack?.artistNotes || []}
               />
             </div>
             
             {/* Back Reset Button */}
             <button 
               onClick={(e) => { e.stopPropagation(); snapReset(); }}
               className="absolute top-4 left-4 z-50 p-2.5 bg-black/40 hover:bg-black/60 text-white/40 hover:text-white rounded-full transition-all border border-white/10 active:scale-90"
               title="Reset Position"
             >
               <RotateCcw size={12} className="rotate-180" />
             </button>

             <div className="mt-auto p-6 bg-black/40 backdrop-blur-2xl border-t border-white/5 relative z-10 flex flex-col gap-4">
                <div className="text-center">
                  <h3 className="text-[10px] font-black uppercase tracking-[0.2em] truncate text-white">{currentTrack?.title}</h3>
                </div>
                <div className="flex items-center justify-center gap-4">
                    <button onClick={prev} className="p-2 text-white/40 hover:text-white transition-all"><SkipBack size={16} /></button>
                    <button 
                      onClick={togglePlay}
                      className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center shadow-2xl transition-all"
                    >
                      {isPlaying ? <Pause size={18} fill="black" /> : <Play size={18} fill="black" className="ml-0.5" />}
                    </button>
                    <button onClick={next} className="p-2 text-white/40 hover:text-white transition-all"><SkipForward size={16} /></button>
                </div>
                <button 
                  onClick={() => setIsSlideshowActive(false)}
                  className="w-full py-2 bg-white/10 hover:bg-white/20 rounded-xl text-[8px] font-black uppercase tracking-widest text-white/60 transition-all"
                >
                  Flip Back
                </button>
             </div>
          </div>
        </motion.div>
      </div>
      </>
    );
  }

  return (
    <div
      data-hide-on-keyboard
      className={`fixed left-0 right-0 z-[100] flex-col transition-opacity duration-1000 ${(hideTransportOnPhone && !transportForced) ? 'hidden' : 'flex'} ${(isUserActive || transportForced) ? 'opacity-100' : 'opacity-0'}`}
      style={{ bottom: topOffset ? 'auto' : bottomOffset, top: topOffset || 'auto' }}
    >

      {/* Mobile Slideshow Overlay */}
      <AnimatePresence>
        {isMobileSlideshowOpen && isPhoneMode && (
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ duration: 0.3 }}
            className="fixed inset-0 z-[998] bg-black flex flex-col"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            {/* Slideshow fills the main area */}
            <div className="flex-1 relative overflow-hidden">
              <AnimatedSlideshow
                images={resolveSlideshowImages(currentAlbum, currentTrack)}
                isPlaying={isPlaying}
                themeColor={currentAlbum?.themeColor || '#FF8C00'}
                artistNotes={currentTrack?.artistNotes || []}
              />
              {/* Track info gradient overlay */}
              <div className="absolute bottom-0 left-0 right-0 px-5 pt-16 pb-4 bg-gradient-to-t from-black/90 via-black/40 to-transparent pointer-events-none">
                <p className="text-[8px] font-black uppercase tracking-[0.4em] text-small-orange mb-1">{currentAlbum?.artist}</p>
                <h3 className="text-sm font-black uppercase tracking-widest truncate text-white">{currentTrack?.title}</h3>
              </div>
              {/* Close button */}
              <button
                onClick={() => setIsMobileSlideshowOpen(false)}
                className="absolute top-4 right-4 z-10 p-2.5 bg-black/50 border border-white/10 rounded-full text-white/60 hover:text-white backdrop-blur-md"
              >
                <X size={16} />
              </button>
            </div>

            {/* Track thumbnail strip */}
            {(currentAlbum?.tracks?.length ?? 0) > 1 && (
              <div className="flex gap-2.5 px-4 py-3 overflow-x-auto bg-black/60 border-t border-white/5" style={{ scrollbarWidth: 'none' }}>
                {currentAlbum!.tracks.map(track => (
                  <button
                    key={track.id}
                    onClick={() => playTrack(track, currentAlbum!, 'LIBRARY')}
                    className={`flex-shrink-0 w-14 h-14 rounded-xl overflow-hidden border-2 transition-all ${track.id === currentTrack?.id ? 'border-small-orange shadow-[0_0_10px_rgba(255,140,0,0.5)]' : 'border-transparent opacity-50'}`}
                  >
                    <img src={thumb(track.albumCover || currentAlbum?.coverImage, THUMB.card) || undefined} loading="lazy" decoding="async" onError={onThumbError(track.albumCover || currentAlbum?.coverImage)} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}

            {/* Playback controls bar */}
            <div className="flex items-center justify-between px-8 py-5 bg-black/80 border-t border-white/5">
              <button onClick={prev} className="p-2 text-white/40 active:text-white"><SkipBack size={20} /></button>
              <button
                onClick={togglePlay}
                className="w-14 h-14 rounded-full bg-white text-black flex items-center justify-center shadow-2xl active:scale-95 transition-transform"
              >
                {isPlaying ? <Pause size={24} fill="black" /> : <Play size={24} fill="black" className="ml-1" />}
              </button>
              <button onClick={next} className="p-2 text-white/40 active:text-white"><SkipForward size={20} /></button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>


      {/* Message/Notification Preview Bar - DISABLED as per request */}
      {/* <AnimatePresence>
        {showPreview && latestRooms.length > 0 && (
          <motion.div 
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            className="mx-auto mb-2 px-6 py-2 bg-black/60 backdrop-blur-2xl border border-white/5 rounded-full flex items-center gap-4 shadow-2xl pointer-events-auto"
          >
            <div className="flex items-center gap-2 text-small-orange">
              <MessageSquare size={14} />
              <span className="text-[9px] font-black uppercase tracking-widest">Recent Activity</span>
            </div>
            <div className="h-4 w-px bg-white/10" />
            <div className="flex items-center gap-6">
              <button 
                onClick={() => onNavigate?.('CHAT')}
                className="p-2 bg-small-orange text-white rounded-lg hover:scale-105 transition-all"
                title="Start New Chat"
              >
                <Plus size={14} />
              </button>
              {latestRooms.map(room => (
                <button 
                  key={room.id}
                  onClick={() => onNavigate?.('CHAT')}
                  className="flex items-center gap-2 group"
                >
                  <div className="w-5 h-5 rounded-lg overflow-hidden border border-white/10">
                    <img src={`https://picsum.photos/seed/${room.id}/100/100`} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex flex-col items-start">
                    <span className="text-[8px] font-black uppercase tracking-tight text-white group-hover:text-small-orange transition-colors truncate max-w-[80px]">
                      {room.name || 'Conversation'}
                    </span>
                    <span className="text-[7px] font-bold uppercase tracking-widest text-white/30 truncate max-w-[100px]">
                      {room.lastMessage || 'New message...'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
            <button onClick={() => setShowPreview(false)} className="p-1 text-white/20 hover:text-white transition-all">
              <X size={12} />
            </button>
          </motion.div>
        )}
      </AnimatePresence> */}

      {/* Persistent Plajah restore button — always visible, never slides with the bar */}
      {isMinimized && (
        <button
          data-hide-on-keyboard
          onClick={() => setIsMinimized(false)}
          className="fixed z-[1010] flex items-center gap-2 px-3 py-1.5 bg-black/70 backdrop-blur-xl border border-white/10 rounded-full shadow-[0_0_20px_rgba(107,0,153,0.4)] hover:scale-105 active:scale-95 transition-all"
          style={{
            // Centered, and lifted so it hovers clearly ABOVE the restore chevron (no mis-taps).
            bottom: isPhoneMode && !isLandscape
              ? 'calc(4rem + env(safe-area-inset-bottom) + 3.25rem)'
              : '3.25rem',
            left: '50%',
            transform: 'translateX(-50%)',
          }}
          title="Show Player"
        >
          <Logo size={18} />
          {(currentTrack || currentVideo) && (
            <span className="text-[8px] font-black uppercase tracking-widest text-white/60 max-w-[120px] truncate">
              {currentTrack?.title || currentVideo?.title}
            </span>
          )}
        </button>
      )}

      <motion.div
        ref={transportBarRef}
        onAnimationComplete={publishPhoneChrome}
        initial={{ y: 100 }}
        animate={{ y: isMinimized ? (isBigScreen ? 120 : (isPhoneMode ? (isLandscape ? 60 : 40) : 60)) : 0 }}
        className={`fixed left-0 right-0 z-[1000] w-full glass-nav shadow-[0_-8px_40px_rgba(0,0,0,0.6)] transition-all ${isPhoneMode ? (isShrunk ? 'px-4 pt-0.5' : (isLandscape ? 'px-4 py-0.5' : 'px-4 pt-2')) : (isShrunk ? 'px-6 py-1' : (isBigScreen ? 'px-12 py-3' : 'px-4 lg:px-6 py-2'))}`}
        style={{
          bottom: isPhoneMode && !isLandscape ? 'calc(4rem + env(safe-area-inset-bottom))' : '0px',
          paddingBottom: isPhoneMode && !isLandscape ? '0.75rem' : isPhoneMode && isLandscape ? '4px' : undefined,
          maxHeight: isLandscape ? '70px' : undefined,
        }}
      >
        {/* Radio Intervention Overlay */}
        <AnimatePresence>
          {isInterventionPlaying && (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="absolute -top-16 left-1/2 -translate-x-1/2 px-6 py-2 bg-[#00DAF3] text-black rounded-full shadow-[0_0_30px_rgba(0,218,243,0.5)] flex items-center gap-3 z-[1100]"
            >
              <div className="w-2 h-2 bg-black rounded-full animate-ping" />
              <span className="text-[10px] font-black uppercase tracking-widest">{interventionMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Brand-gradient stroke def for the spill-over chevron (stroke can't take a
            Tailwind gradient — it needs an SVG paint server). */}
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
          <defs>
            <linearGradient id="plajah-chevron-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6B0099" />
              <stop offset="55%" stopColor="#D40055" />
              <stop offset="100%" stopColor="#FF8C00" />
            </linearGradient>
          </defs>
        </svg>

        {/* Colored chevron — the single control. When retracted it brings the player
            back up; when up it's the sole trigger for the extra-controls drawer and
            spins to point up while the drawer is open. */}
        <button
          onClick={() => {
            if (isPhoneMode) {
              // Bring the controls up and open the full album view (tracklist of what's playing)
              setIsMinimized(false);
              if (currentAlbum) onNavigate?.('PLAYER', { album: currentAlbum });
              else if (currentVideo) onNavigate?.('PLAYER', { video: currentVideo });
              else setIsSpillOverOpen(o => !o);
            } else {
              setIsMinimized(v => !v);
            }
          }}
          className={`absolute p-2 bg-theme-card/90 backdrop-blur-3xl border border-white/5 rounded-t-xl transition-all shadow-2xl left-1/2 -translate-x-1/2 ${isPhoneMode ? 'text-small-orange hover:text-white' : (isMinimized ? 'text-small-orange' : 'text-white/40 hover:text-white')} ${isLandscape && !isMinimized ? 'hidden' : '-top-10'} ${isMinimized ? 'animate-pulse hover:animate-none' : ''}`}
          title={isPhoneMode ? 'Open now playing' : (isMinimized ? 'Bring player back up' : 'Minimize')}
        >
          {isPhoneMode
            ? <ChevronUp size={24} strokeWidth={3.25} style={{ stroke: 'url(#plajah-chevron-grad)' }} className="drop-shadow-[0_1px_3px_rgba(212,0,85,0.5)]" />
            : (isMinimized ? <ChevronUp size={20} /> : <ChevronDown size={20} />)}
        </button>

        {/* Mobile Swipe-Up Overflow — Full-height bottom sheet with drag-to-dismiss */}
        {isPhoneMode && (
          <AnimatePresence>
            {isSpillOverOpen && (
              <>
                {/* Backdrop */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[990]"
                  onClick={() => setIsSpillOverOpen(false)}
                />

                {/* Sheet */}
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', damping: 32, stiffness: 300 }}
                  drag="y"
                  dragConstraints={{ top: 0 }}
                  dragElastic={{ top: 0, bottom: 0.4 }}
                  onDragEnd={(_e, info) => { if (info.offset.y > 80) setIsSpillOverOpen(false); }}
                  className="fixed bottom-0 left-0 right-0 z-[995] rounded-t-[2rem] overflow-hidden"
                  style={{ background: 'rgba(10,10,18,0.97)', backdropFilter: 'blur(32px)', borderTop: '1px solid rgba(255,255,255,0.08)', maxHeight: '82dvh' }}
                >
                  {/* Drag handle */}
                  <div className="flex justify-center pt-3 pb-1">
                    <div className="w-10 h-1 rounded-full bg-white/20" />
                  </div>

                  <div className="overflow-y-auto overscroll-contain px-5 pb-10 pt-2 space-y-5" style={{ maxHeight: 'calc(82dvh - 24px)' }}>

                    {/* Up Next */}
                    {(currentAlbum?.tracks || []).length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[8px] font-black uppercase tracking-[0.3em] text-white/25">Up Next</p>
                        <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                          {currentAlbum?.tracks.map((track) => (
                            <button
                              key={track.id}
                              onClick={() => { playTrack(track, currentAlbum, 'LIBRARY'); setIsSpillOverOpen(false); }}
                              className={`flex flex-col gap-1.5 w-20 shrink-0 p-2 rounded-2xl transition-all ${track.id === currentTrack?.id ? 'bg-white/10 ring-1 ring-small-orange/40' : 'bg-white/5'}`}
                            >
                              <div className="w-16 h-16 rounded-lg overflow-hidden shadow-lg shrink-0">
                                <img src={thumb(track.albumCover || currentAlbum?.coverImage, THUMB.card) || undefined} loading="lazy" decoding="async" onError={onThumbError(track.albumCover || currentAlbum?.coverImage)} className="w-full h-full object-cover" />
                              </div>
                              <p className={`text-[7px] font-black uppercase truncate ${track.id === currentTrack?.id ? 'text-small-orange' : 'text-white/70'}`}>{track.title}</p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Volume */}
                    <div className="space-y-2">
                      <p className="text-[8px] font-black uppercase tracking-[0.3em] text-white/25">Volume</p>
                      <div className="flex items-center gap-3 px-1">
                        <Volume2 size={14} className="text-white/30 shrink-0" />
                        <input
                          type="range" min={0} max={1} step={0.01}
                          value={volume}
                          onChange={e => setVolume(Number(e.target.value))}
                          className="flex-1 accent-small-orange"
                        />
                        <span className="text-[8px] font-black text-white/25 w-6 text-right">{Math.round(volume * 100)}</span>
                      </div>
                    </div>

                    {/* Playback controls row */}
                    <div className="grid grid-cols-3 gap-2.5">
                      {/* Repeat */}
                      <button
                        onClick={() => {
                          if (repeatMode === 'OFF') setRepeatMode('ALL');
                          else if (repeatMode === 'ALL') setRepeatMode('ONE');
                          else setRepeatMode('OFF');
                        }}
                        className={`flex flex-col items-center gap-2 p-4 rounded-2xl transition-all ${repeatMode !== 'OFF' ? 'bg-small-orange/20 text-small-orange' : 'bg-white/5 text-white/40'}`}
                      >
                        {repeatMode === 'ONE' ? <Repeat1 size={18} /> : <Repeat size={18} />}
                        <span className="text-[7px] font-black uppercase tracking-widest">
                          {repeatMode === 'OFF' ? 'Repeat' : repeatMode === 'ALL' ? 'All' : 'One'}
                        </span>
                      </button>

                      {/* Shuffle / random */}
                      <button
                        onClick={() => setIsShuffle(!isShuffle)}
                        className={`flex flex-col items-center gap-2 p-4 rounded-2xl transition-all ${isShuffle ? 'bg-green-500/20 text-green-400' : 'bg-white/5 text-white/40'}`}
                      >
                        <Shuffle size={18} />
                        <span className="text-[7px] font-black uppercase tracking-widest">Shuffle</span>
                      </button>

                      {/* Visualizer type */}
                      <button
                        onClick={() => setVisualizerType(visualizerType === 'FLOW' ? 'PAINT' : 'FLOW')}
                        className="flex flex-col items-center gap-2 p-4 bg-white/5 rounded-2xl text-white/40"
                      >
                        <Activity size={18} />
                        <span className="text-[7px] font-black uppercase tracking-widest">{visualizerType}</span>
                      </button>

                      {/* Slideshow toggle */}
                      <button
                        onClick={() => setIsSlideshowActive(!isSlideshowActive)}
                        className={`flex flex-col items-center gap-2 p-4 rounded-2xl transition-all ${isSlideshowActive ? 'bg-small-orange/20 text-small-orange' : 'bg-white/5 text-white/40'}`}
                      >
                        <Layers size={18} />
                        <span className="text-[7px] font-black uppercase tracking-widest">Slideshow</span>
                      </button>

                      {/* Spatial audio */}
                      <button
                        onClick={() => setSpatialAudioEnabled(!isSpatialAudioEnabled)}
                        className={`flex flex-col items-center gap-2 p-4 rounded-2xl transition-all ${isSpatialAudioEnabled ? 'bg-small-orange/20 text-small-orange' : 'bg-white/5 text-white/40'}`}
                      >
                        <Headphones size={18} />
                        <span className="text-[7px] font-black uppercase tracking-widest">Spatial</span>
                      </button>

                      {/* Share */}
                      <button
                        onClick={() => { handleShare(); setIsSpillOverOpen(false); }}
                        className="flex flex-col items-center gap-2 p-4 bg-white/5 rounded-2xl text-white/40"
                      >
                        <Share2 size={18} />
                        <span className="text-[7px] font-black uppercase tracking-widest">Share</span>
                      </button>

                      {/* Cast (if available) */}
                      <button
                        onClick={() => { setIsCastModalOpen(true); setIsSpillOverOpen(false); }}
                        className={`flex flex-col items-center gap-2 p-4 rounded-2xl transition-all ${isCasting ? 'bg-small-orange/20 text-small-orange' : 'bg-white/5 text-white/40'}`}
                      >
                        <Cast size={18} />
                        <span className="text-[7px] font-black uppercase tracking-widest">{isCasting ? 'Casting' : 'Cast'}</span>
                      </button>

                      {/* Tooltips toggle — suppress native title tooltips app-wide (handy on touch/WebView) */}
                      <button
                        onClick={() => { const v = !tooltipsOff; setTooltipsOff(v); setTooltipsOffState(v); }}
                        className={`flex flex-col items-center gap-2 p-4 rounded-2xl transition-all ${tooltipsOff ? 'bg-small-orange/20 text-small-orange' : 'bg-white/5 text-white/40'}`}
                      >
                        <MessageSquare size={18} />
                        <span className="text-[7px] font-black uppercase tracking-widest">{tooltipsOff ? 'Tips Off' : 'Tips On'}</span>
                      </button>
                    </div>

                    {/* Themes */}
                    <div className="p-4 bg-white/[0.04] rounded-2xl space-y-3">
                      <p className="text-[8px] font-black uppercase tracking-[0.3em] text-white/25">Interface Themes</p>
                      <div className="flex items-center gap-2">
                        {([
                          { id: 'DARK',    icon: <Moon size={15} />,     bg: 'bg-zinc-800',                                           activeRing: 'ring-white/40' },
                          { id: 'LIGHT',   icon: <Sun size={15} />,      bg: 'bg-zinc-100',                                           activeRing: 'ring-black/40' },
                          { id: 'PASTEL',  icon: <Palette size={15} />,  bg: 'bg-[#ffb7b2]',                                          activeRing: 'ring-pink-400/60' },
                          { id: 'CITRUS',  icon: <Palette size={15} />,  bg: 'bg-[#FF3B00]',                                          activeRing: 'ring-orange-400/60' },
                          { id: 'PLAJAH',  icon: <Sparkles size={15} />, bg: 'bg-gradient-to-br from-[#6B0099] to-[#FF8C00]',        activeRing: 'ring-small-orange/60' },
                          { id: 'NEBULA',  icon: <Sparkles size={15} />, bg: 'bg-gradient-to-br from-[#0d0221] to-[#520060]',        activeRing: 'ring-purple-400/60' },
                          { id: 'ETHEREAL',icon: <Sparkles size={15} />, bg: 'bg-gradient-to-br from-[#1a0533] to-[#2d0b4e]',        activeRing: 'ring-violet-400/60' },
                        ] as const).map(t => (
                          <button
                            key={t.id}
                            onClick={() => setTheme?.(t.id as any)}
                            className={`flex-1 p-3 rounded-xl flex items-center justify-center transition-all ${t.bg} ${(theme as string) === t.id ? `ring-2 ${t.activeRing} scale-110` : 'opacity-50 hover:opacity-80'}`}
                          >
                            <span className={(theme as string) === t.id ? 'text-white' : 'text-white/60'}>{t.icon}</span>
                          </button>
                        ))}
                      </div>
                      {currentUser && onUpdateUserProfile && (
                        <button
                          onClick={() => onUpdateUserProfile({ customThemeEnabled: userProfile?.customThemeEnabled === false ? true : false })}
                          className={`w-full flex items-center justify-between px-4 py-3 rounded-xl transition-all ${userProfile?.customThemeEnabled !== false ? 'bg-small-orange/20 text-small-orange' : 'bg-white/[0.04] text-white/40'}`}
                        >
                          <span className="text-[8px] font-black uppercase tracking-widest">Custom Theme</span>
                          <Sparkles size={13} />
                        </button>
                      )}
                    </div>

                    {/* Sign out */}
                    {currentUser && (
                      <button onClick={() => { onLogout?.(); setIsSpillOverOpen(false); }} className="w-full flex items-center justify-center gap-3 p-4 bg-red-500/10 text-red-400 rounded-2xl">
                        <LogOut size={15} />
                        <span className="text-[9px] font-black uppercase tracking-widest">Sign Out</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        )}

        <div
          className={`w-full max-w-7xl mx-auto flex items-center justify-between gap-3 lg:gap-6 px-4 lg:px-6 ${isBigScreen ? 'scale-105' : ''}`}
          onTouchStart={(e) => {
            if (!isPhoneMode) return;
            const touch = e.touches[0];
            const startY = touch.clientY;
            const handleTouchEnd = (ee: TouchEvent) => {
              const endY = ee.changedTouches[0].clientY;
              if (startY - endY > 50) setIsSpillOverOpen(true);
              if (endY - startY > 50) setIsSpillOverOpen(false);
              document.removeEventListener('touchend', handleTouchEnd);
            };
            document.addEventListener('touchend', handleTouchEnd);
          }}
        >
          {/* Mobile Layout: Mini Control Player by Default */}
          {isPhoneMode ? (
            <div className={`w-full flex ${isLandscape ? 'flex-row items-center gap-4 px-4 h-full' : 'flex-col items-center'}`}>
              {/* Sleeker Info Bar at Top */}
              <div className={`${isLandscape ? 'w-auto flex-shrink-0' : 'w-full'} flex items-center justify-between px-2 relative ${isShrunk ? '' : (isLandscape ? 'gap-2' : 'gap-4 pb-2 mb-2')}`}>
                {!isShrunk && (
                  <button
                    className={`flex items-center gap-3 min-w-0 flex-1 ${isLandscape ? '' : 'mt-2'} text-left`}
                    onClick={() => currentAlbum ? onNavigate?.('PLAYER', { album: currentAlbum }) : currentVideo ? onNavigate?.('PLAYER', { video: currentVideo }) : undefined}
                    title="Now Playing — tap to open"
                  >
                    <div className={`${isLandscape ? 'w-8 h-8' : 'w-8 h-8'} rounded-lg overflow-hidden shrink-0 shadow-lg`}>
                      <img
                        src={(currentTrack ? (currentTrack.albumCover || currentAlbum?.coverImage) : (currentVideo?.thumbnailUrl || 'https://picsum.photos/seed/video/200/200')) || null}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                    <div className="min-w-0">
                      <h4 className={`${isLandscape ? 'text-[8px] max-w-[100px]' : 'text-[9px]'} font-black uppercase tracking-tight text-white truncate mb-0.5`}>
                        {currentTrack?.title || currentVideo?.title || 'No Media'}
                      </h4>
                      {!isLandscape && (
                        <p className="text-[7px] font-bold text-small-orange uppercase tracking-widest truncate opacity-60">
                          {currentTrack?.artist || currentAlbum?.artist || 'Unknown'}
                        </p>
                      )}
                    </div>
                  </button>
                )}
                {/* Like the song without opening anything — tap like, double-tap love, hold for more */}
                {!isShrunk && currentTrack && audioSource !== 'VIDEO' && (
                  <TrackReactionButton track={currentTrack} album={currentAlbum} size={15} box={36} className="shrink-0" />
                )}

                {!isShrunk && (
                  <div className="flex items-center gap-4">
                    {onOpenAria && (
                      <button onClick={onOpenAria} className="transition-transform hover:scale-110" title="Ask Aria">
                        <AriaMark size={17} petals={false} />
                      </button>
                    )}
                    <button onClick={handleShare} className="text-white/20 hover:text-white"><Share2 size={14} /></button>
                    {currentTrack && (
                      <button
                        onClick={() => setIsMobileSlideshowOpen(true)}
                        className={`${isMobileSlideshowOpen ? 'text-small-orange' : 'text-white/20 hover:text-white'} transition-colors`}
                        title="Slideshow"
                      >
                        <Tv size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Slender Progress Bar in the Middle */}
              <div 
                className={`h-0.5 lg:h-1 bg-white/5 rounded-full overflow-hidden relative cursor-pointer ${isShrunk ? 'mb-2' : (isLandscape ? 'flex-[2] mx-4' : 'mb-6 w-full')}`}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = (e.clientX - rect.left) / rect.width;
                  seek(pct * duration);
                }}
              >
                <motion.div 
                  className="absolute inset-y-0 left-0 bg-small-orange shadow-[0_0_8px_rgba(255,140,0,0.6)]"
                  style={{ width: `${progress}%` }}
                />
              </div>

              {/* Balanced Controls Hub at Bottom */}
              {/* Portrait is a 1fr | auto | 1fr grid, not flex-1 sides: on a Z Fold cover screen
                  (~344px) the right side's buttons outgrew their flex share and shoved the Play
                  pill off centre. Grid columns hold the pill dead-centre whatever the sides hold. */}
              <div className={`${isLandscape ? 'flex items-center justify-between flex-1 gap-2 px-0' : `grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center w-full ${isShrunk ? 'px-1 gap-2' : 'px-3 gap-2'}`}`}>
                {/* Left Side: shuffle + repeat toggles always visible in portrait. */}
                <div className={`flex items-center justify-start min-w-0 ${isLandscape ? 'hidden' : ''}`}>
                  <button
                    onClick={() => setIsShuffle(!isShuffle)}
                    className={`p-2 transition-all rounded-full android-press ${isShuffle ? 'text-green-400' : 'text-white/70'}`}
                    style={{ minWidth: 36, minHeight: 36 }}
                    title={isShuffle ? 'Shuffle On' : 'Shuffle Off'}
                  >
                    <Shuffle size={16} />
                  </button>
                  <button
                    onClick={() => {
                      if (repeatMode === 'OFF') setRepeatMode('ALL');
                      else if (repeatMode === 'ALL') setRepeatMode('ONE');
                      else setRepeatMode('OFF');
                    }}
                    className={`p-2 transition-all rounded-full android-press ${repeatMode !== 'OFF' ? 'text-small-orange' : 'text-white/70'}`}
                    style={{ minWidth: 36, minHeight: 36 }}
                    title="Repeat Mode"
                  >
                    {repeatMode === 'ONE' ? <Repeat1 size={16} /> : <Repeat size={16} />}
                  </button>
                </div>

                {/* Center Block: Prev / Play / Next pill */}
              <div className={`flex items-center justify-center gap-1 glass rounded-m3-full ${isLandscape ? 'px-1 py-0.5' : 'px-3 py-2'}`}>
                  <button onClick={prev} className={`p-2 text-white/85 active:text-white android-press transition-colors ${isLandscape ? 'hidden' : 'block'}`} style={{ minWidth: 36, minHeight: 36 }}><SkipBack size={18} /></button>

                  <button
                    onClick={isPlaying ? pause : resume}
                    className={`${isLandscape ? 'w-8 h-8' : 'w-11 h-11'} rounded-full bg-gradient-to-br from-[#6B0099] via-[#D40055] to-[#FF8C00] text-white flex items-center justify-center shadow-[0_0_30px_rgba(212,0,85,0.45)] active:scale-90 android-press transition-all z-20`}
                  >
                    {isPlaying ? <Pause size={isLandscape ? 12 : 20} fill="white" /> : <Play size={isLandscape ? 12 : 20} className={isLandscape ? 'ml-0.5' : 'ml-1'} fill="white" />}
                  </button>

                  <button onClick={next} className={`p-2 text-white/85 active:text-white android-press transition-colors ${isLandscape ? 'hidden' : 'block'}`} style={{ minWidth: 36, minHeight: 36 }}><SkipForward size={18} /></button>
              </div>

                {/* Right Side: aria + share + music video + queue buttons */}
                {/* Aria + Share also sit in the info row above, so narrow screens (fold cover,
                    compact phones) drop these copies to keep both sides the same width. */}
                <div className={`flex items-center justify-end gap-1 min-w-0 overflow-hidden ${isLandscape ? 'hidden' : ''}`}>
                  {onOpenAria && (
                    <button
                      onClick={onOpenAria}
                      className={`p-2 android-press transition-all rounded-full ${isShrunk ? '' : 'max-[430px]:hidden'}`}
                      style={{ minWidth: 36, minHeight: 36 }}
                      title="Ask Aria"
                    >
                      <AriaMark size={18} petals={false} />
                    </button>
                  )}
                  <button
                    onClick={() => setIsCastModalOpen(true)}
                    className={`p-2 android-press transition-all rounded-full ${isCasting ? 'text-[#00F0FF] bg-[#00F0FF]/15 shadow-[0_0_12px_rgba(0,240,255,0.4)]' : 'text-white/70 hover:text-white'}`}
                    style={{ minWidth: 36, minHeight: 36 }}
                    title={isCasting ? `Casting to ${activeDevice?.name || 'Device'}` : 'Cast to Device'}
                  >
                    <Cast size={16} />
                  </button>
                  <button
                    onClick={handleShare}
                    className={`p-2 android-press transition-all rounded-full text-white/30 hover:text-white ${isShrunk ? '' : 'max-[430px]:hidden'}`}
                    style={{ minWidth: 36, minHeight: 36 }}
                    title="Share"
                  >
                    <Share2 size={16} />
                  </button>
                  {currentTrack?.videoUrl && isPlatformVideoUrl(currentTrack.videoUrl) && (
                    <button
                      onClick={switchToMusicVideo}
                      disabled={!musicVideoReady}
                      className={`p-2 android-press transition-all rounded-full ${musicVideoReady ? 'text-small-orange hover:bg-small-orange/10' : 'text-white/15'}`}
                      style={{ minWidth: 36, minHeight: 36 }}
                      title={musicVideoReady ? 'Switch to Music Video' : 'Loading video…'}
                    >
                      <VideoIcon size={16} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : isShrunk ? (
            /* COMPACT MODE FOR DESKTOP - VERY NARROW ONE-LINER */
            <div className="w-full flex items-center justify-between gap-6 overflow-hidden">
               {/* Shrink/Expand Toggle Leftmost */}
               <button 
                  onClick={() => setIsShrunk(false)}
                  className="p-3 text-small-orange hover:text-white transition-all transform hover:scale-110 active:scale-95"
                  title="Expand Interface"
                >
                  <Maximize2 size={18} />
                </button>

              {/* Media Info (Brief) */}
              <div className="flex items-center gap-3 min-w-0 max-w-[200px]">
                <div className="w-8 h-8 rounded-lg overflow-hidden shrink-0 shadow-2xl border border-white/10">
                  <img 
                    src={(currentTrack ? (currentTrack.albumCover || currentAlbum?.coverImage) : (currentVideo?.thumbnailUrl || 'https://picsum.photos/seed/video/200/200')) || null} 
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="min-w-0">
                  <h4 className="text-[10px] font-black uppercase tracking-tight text-white truncate">
                    {currentTrack?.title || currentVideo?.title || 'No Media'}
                  </h4>
                  <p className="text-[8px] font-bold text-small-orange uppercase tracking-widest truncate opacity-60">
                    {currentTrack?.artist || currentAlbum?.artist || 'Unknown'}
                  </p>
                </div>
                {currentTrack && audioSource !== 'VIDEO' && (
                  <TrackReactionButton track={currentTrack} album={currentAlbum} size={15} box={34} className="shrink-0" />
                )}
              </div>

              {/* Basic Playback */}
              <div className="flex items-center gap-6 shrink-0">
                <button onClick={prev} className="text-white/40 hover:text-white transition-all"><SkipBack size={16} /></button>
                <button 
                  onClick={isPlaying ? pause : resume}
                  className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:scale-110 active:scale-90 transition-all shadow-[0_0_20px_rgba(255,255,255,0.2)]"
                >
                  {isPlaying ? <Pause size={14} fill="black" /> : <Play size={14} fill="black" className="ml-0.5" />}
                </button>
                <button onClick={next} className="text-white/40 hover:text-white transition-all"><SkipForward size={16} /></button>
              </div>

              {/* One-Line Progress Bar */}
              <div className="flex-1 flex items-center gap-4">
                <span className="font-black text-white/20 text-[9px] w-10 text-right">{formatTime(currentTime)}</span>
                <div 
                  className="flex-1 h-1 bg-white/5 rounded-full overflow-hidden cursor-pointer relative group/prog"
                  onMouseDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const handleMove = (me: MouseEvent) => {
                      const x = Math.max(0, Math.min(me.clientX - rect.left, rect.width));
                      seek((x / rect.width) * duration);
                    };
                    const handleUp = () => {
                      window.removeEventListener('mousemove', handleMove);
                      window.removeEventListener('mouseup', handleUp);
                    };
                    window.addEventListener('mousemove', handleMove);
                    window.addEventListener('mouseup', handleUp);
                    handleMove(e.nativeEvent);
                  }}
                >
                  <div className="absolute inset-y-0 left-0 bg-small-orange" style={{ width: `${progress}%` }} />
                </div>
                <span className="font-black text-white/20 text-[9px] w-10">{formatTime(duration)}</span>
              </div>

              {/* Extra Utils (Compact) */}
              <div className="flex items-center gap-4 shrink-0 pr-4">
                 {audioSource === 'VIDEO' && currentVideo && (
                    <button onClick={toggleFullScreen} className="text-white/20 hover:text-white transition-all"><Maximize2 size={16} /></button>
                 )}
                 <button onClick={onOpenChat} className="text-white/20 hover:text-white transition-all"><MessageSquare size={16} /></button>
                 {currentUser && onUpdateUserProfile && (
                    <button
                      onClick={() => onUpdateUserProfile({ customThemeEnabled: userProfile?.customThemeEnabled === false ? true : false })}
                      className={`transition-all ${userProfile?.customThemeEnabled !== false ? 'text-small-orange' : 'text-white/20 hover:text-white'}`}
                      title={userProfile?.customThemeEnabled !== false ? 'Custom Theme On' : 'Custom Theme Off'}
                    >
                      <Sparkles size={16} />
                    </button>
                 )}
                 <button onClick={() => isNanoView ? setIsNanoView(false) : setIsNanoView(true)} className="text-white/20 hover:text-white transition-all">
                    {isNanoView ? <Maximize2 size={16} /> : <Minimize2 size={16} />}
                 </button>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop Layout (Existing Full Mode) */}
              {/* Left: Navigation & Track Info */}
              <div className="flex items-center gap-2 lg:gap-4 shrink-0">
                <div className="hidden sm:flex items-center gap-1.5 lg:gap-2">
                  <button 
                    onClick={() => onNavigate?.('DASHBOARD')}
                    className="p-2.5 bg-white/5 hover:bg-white/10 rounded-2xl text-white/40 hover:text-white transition-all focus:ring-2 focus:ring-small-orange outline-none"
                    title="Home / Archive"
                  >
                    <Home size={18} />
                  </button>
                  <button 
                    onClick={() => onNavigate?.('USER_PROFILE')}
                    className="p-1 bg-white/5 hover:bg-white/10 rounded-2xl border border-white/10 transition-all overflow-hidden w-10 h-10 shrink-0 focus:ring-2 focus:ring-small-orange outline-none"
                    title="My Profile"
                  >
                    {currentUser?.photoURL ? (
                      <img src={currentUser.photoURL || null} className="w-full h-full object-cover rounded-xl" />
                    ) : (
                      <UserIcon size={18} className="text-white/40 m-auto" />
                    )}
                  </button>

                  <button 
                    onClick={() => setIsEssentialMode(!isEssentialMode)}
                    className={`px-4 py-2.5 rounded-2xl transition-all font-black uppercase tracking-widest text-[9px] flex items-center gap-2 ${isEssentialMode ? 'bg-small-orange text-white' : 'bg-white/5 text-white/40 hover:bg-white/10'}`}
                  >
                    {isEssentialMode ? <Layers size={14} /> : <Box size={14} />}
                    {isEssentialMode ? 'ESSENTIAL' : 'FULL UI'}
                  </button>

                  {!isEssentialMode && (
                    <>
                      <button 
                        onClick={onUpload}
                        className="p-2.5 bg-white/10 hover:bg-white text-black rounded-2xl transition-all shadow-xl group"
                        title="Upload Content"
                      >
                        <Plus size={18} className="text-white group-hover:text-black transition-colors" />
                      </button>
                      <button
                        onClick={() => onNavigate?.('SETTINGS')}
                        className="p-2.5 bg-white text-black hover:bg-small-orange hover:text-white rounded-2xl transition-all shadow-xl"
                        title="User Backend"
                      >
                        <Settings size={18} />
                      </button>
                    </>
                  )}

                  {!isEssentialMode && (
                    <>
                      {/* Admin & Sign Out moved to the "other side" (before Sponsored Content) */}
                      {/* Universal Fullscreen Toggle */}
                      <button 
                        onClick={toggleAppFullScreen}
                        className="p-2.5 bg-white/5 hover:bg-white/10 rounded-2xl text-white/40 hover:text-white transition-all"
                        title="Toggle Universal Fullscreen"
                      >
                        <Maximize2 size={18} />
                      </button>

                      {currentUser && (currentUser.email === 'kmoody2003@gmail.com') && (
                        <button 
                          onClick={() => {
                            const event = new CustomEvent('NAVIGATE', { detail: { target: 'ADMIN_DASHBOARD' } });
                            window.dispatchEvent(event);
                          }}
                          className="p-2.5 bg-red-600/10 hover:bg-red-600 text-red-500 hover:text-white rounded-2xl transition-all shadow-xl"
                          title="System Administration"
                        >
                          <Shield size={18} />
                        </button>
                      )}

                      {currentUser && (
                        <button 
                          onClick={onLogout}
                          className="p-2.5 bg-white/5 hover:bg-red-500/20 rounded-2xl text-white/20 hover:text-red-500 transition-all"
                          title="Sign Out"
                        >
                          <LogOut size={18} />
                        </button>
                      )}

                      <button 
                        onClick={() => onNavigate?.('LIBRARY')}
                        className="p-2.5 bg-white/5 hover:bg-white/10 rounded-2xl text-white/40 hover:text-white transition-all shadow-lg"
                        title="Library"
                      >
                        <Library size={18} />
                      </button>
                    </>
                  )}
                  
                  {/* Theme Control for Essential Mode */}
                  {isEssentialMode && (
                    <div className="flex items-center gap-1 p-1 bg-white/5 rounded-2xl border border-white/5 ml-2">
                        <button onClick={() => setTheme?.('DARK')} className={`p-2 rounded-xl transition-all ${theme === 'DARK' ? 'bg-white text-black' : 'text-white/40 hover:text-white'}`}><Moon size={14} /></button>
                        <button onClick={() => setTheme?.('LIGHT')} className={`p-2 rounded-xl transition-all ${theme === 'LIGHT' ? 'bg-white text-black' : 'text-white/40 hover:text-white'}`}><Sun size={14} /></button>
                        <button onClick={() => setTheme?.('NEBULA')} className={`p-2 rounded-xl transition-all ${theme === 'NEBULA' ? 'bg-indigo-500 text-white' : 'text-white/40 hover:text-white'}`}><Globe size={14} /></button>
                    </div>
                  )}

                  {!isEssentialMode && (
                    <div className="hidden xl:block w-40 h-14 bg-gradient-to-br from-[#6B0099]/20 to-[#FF8C00]/20 border border-white/5 rounded-xl overflow-hidden relative group shrink-0">
                      <div className="absolute inset-0 flex items-center justify-center p-2 text-center">
                        <p className="text-[6px] font-black uppercase tracking-widest text-white/40 group-hover:text-white transition-colors">Sponsored Content</p>
                      </div>
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <span className="text-[7px] font-black uppercase tracking-widest text-white">Visit Partner</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Center: Controls & Media Info */}
              <div className={`flex flex-col items-start gap-1 flex-1 max-w-2xl px-4`}>

                <div className="flex items-center gap-4 lg:gap-6">
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => setIsMiniPlayerActive(!isMiniPlayerActive)}
                      className={`p-1.5 transition-all transform hover:scale-125 ${isMiniPlayerActive ? 'text-small-orange' : 'text-white/20 hover:text-white'}`}
                      title="Toggle Mini Video"
                    >
                      <Tv size={16} />
                    </button>
                    <button 
                      onClick={() => {
                        if (repeatMode === 'OFF') setRepeatMode('ALL');
                        else if (repeatMode === 'ALL') setRepeatMode('ONE');
                        else setRepeatMode('OFF');
                      }}
                      className={`p-1.5 transition-all transform hover:scale-125 ${repeatMode !== 'OFF' ? 'text-small-orange' : 'text-white/20 hover:text-white'}`}
                      title={repeatMode === 'ONE' ? "Repeat One" : repeatMode === 'ALL' ? "Repeat All" : "Repeat Off"}
                    >
                      {repeatMode === 'ONE' ? <Repeat1 size={16} /> : <Repeat size={16} />}
                    </button>
                    <button 
                      onClick={() => onNavigate?.('QUEUE')}
                      className="p-1.5 text-white/20 hover:text-white transition-all transform hover:scale-125"
                      title="Play Queue"
                    >
                      <List size={16} />
                    </button>
                  </div>
                  
                  <div className={`flex items-center gap-4 lg:gap-6`}>
                    <button onClick={prev} className="text-white/40 hover:text-white transition-all focus:outline-none transform hover:scale-110 active:scale-95">
                      <SkipBack size={20} />
                    </button>
                    <button 
                      onClick={isPlaying ? pause : resume}
                      className={`rounded-full bg-white text-black flex items-center justify-center hover:scale-110 transition-all shadow-[0_0_50px_rgba(255,255,255,0.3)] focus:outline-none w-10 h-10`}
                    >
                      {isPlaying ? <Pause size={24} fill="black" /> : <Play size={24} fill="black" className="ml-0.5" />}
                    </button>
                    <button onClick={next} className="text-white/40 hover:text-white transition-all focus:outline-none transform hover:scale-110 active:scale-95">
                      <SkipForward size={20} />
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="relative group">
                      <button 
                         onMouseEnter={() => setShowVolume(true)}
                         className="p-2 text-white/40 hover:text-white transition-all bg-white/5 rounded-xl border border-white/5"
                      >
                        <Volume2 size={16} />
                      </button>
                      <AnimatePresence>
                        {showVolume && (
                          <motion.div 
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 10 }}
                            onMouseLeave={() => setShowVolume(false)}
                            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-4 p-4 bg-theme-card/90 backdrop-blur-2xl border border-white/10 rounded-[2rem] shadow-3xl flex flex-col items-center gap-2 min-w-[120px]"
                          >
                             <span className="text-[8px] font-black uppercase text-white/40 tracking-[0.2em]">Volume</span>
                             <input 
                              type="range" 
                              min="0" max="1" step="0.01" 
                              value={volume} 
                              onChange={(e) => setVolume(parseFloat(e.target.value))}
                              className="w-24 accent-small-orange"
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <button
                      onClick={() => setIsCastModalOpen(true)}
                      className={`p-2 rounded-xl transition-all border ${isCasting ? 'text-small-orange bg-small-orange/10 border-small-orange/30' : 'text-white/40 hover:text-white bg-white/5 border-white/5'}`}
                      title={isCasting ? `Casting to ${activeDevice?.name || 'a device'}` : 'Cast to TV or speakers'}
                    >
                      <Cast size={16} />
                    </button>
                  </div>
                </div>
                
                <div className="w-full flex items-center gap-3">
                  <span className="font-black text-white/30 text-right w-8 shrink-0 text-[9px]">{formatTime(currentTime)}</span>
                  {(currentTrack || currentVideo) && (
                    <button
                      onClick={() => onNavigate?.('PLAYER', { album: currentAlbum })}
                      className="shrink-0 min-w-0 max-w-[120px] lg:max-w-[180px] group text-left"
                    >
                      <p className={`font-black uppercase tracking-tight truncate text-white group-hover:text-small-orange transition-colors ${isBigScreen ? 'text-sm' : 'text-[9px]'}`}>
                        {currentTrack?.title || currentVideo?.title || 'Untitled'}
                      </p>
                      <p className={`font-bold text-small-orange uppercase tracking-widest truncate opacity-50 ${isBigScreen ? 'text-[10px]' : 'text-[7px]'}`}>
                        {currentTrack?.artist || currentAlbum?.artist || currentVideo?.artist || ''}
                      </p>
                    </button>
                  )}
                  <div
                    className="flex-1 bg-white/10 rounded-full overflow-hidden cursor-pointer relative h-1 hover:h-1.5 transition-all duration-300 group"
                    onMouseDown={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const handleMove = (me: MouseEvent) => {
                        const x = Math.max(0, Math.min(me.clientX - rect.left, rect.width));
                        seek((x / rect.width) * duration);
                      };
                      const handleUp = () => {
                        window.removeEventListener('mousemove', handleMove);
                        window.removeEventListener('mouseup', handleUp);
                      };
                      window.addEventListener('mousemove', handleMove);
                      window.addEventListener('mouseup', handleUp);
                      handleMove(e.nativeEvent);
                    }}
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-small-orange shadow-[0_0_12px_rgba(255,140,0,0.4)]"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <span className="font-black text-white/30 w-8 shrink-0 text-[9px]">{formatTime(duration || 0)}</span>
                </div>
              </div>

              {/* Right: Personal Hub & Utilities */}
              <div className="flex items-center gap-3 lg:gap-4 shrink-0 transition-all duration-700">
                {/* Theme Selector (Condensed) */}
                {setTheme && !isEssentialMode && (
                  <div className="relative">
                    <button 
                      onClick={() => setShowThemeGallery(!showThemeGallery)}
                      className={`p-3 rounded-2xl bg-white/5 border border-white/10 text-white/40 hover:text-white hover:bg-white/10 transition-all shadow-lg flex items-center justify-center ${showThemeGallery ? 'bg-small-orange/20 text-small-orange border-small-orange/30' : ''}`}
                      title="Theme Gallery"
                    >
                      <Palette size={20} />
                    </button>

                    <AnimatePresence>
                      {showThemeGallery && (
                        <motion.div 
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute bottom-full right-0 mb-4 w-72 bg-theme-card/90 backdrop-blur-3xl border border-white/10 rounded-[2.5rem] shadow-3xl overflow-hidden z-[120]"
                        >
                          <div className="p-6 border-b border-white/5">
                            <h3 className="text-xs font-black uppercase tracking-widest text-white/40">Theme Gallery</h3>
                          </div>
                          <div className="p-4 grid grid-cols-3 gap-3">
                            {[
                              { id: 'DARK', label: 'Dark', icon: Moon, color: 'bg-zinc-900' },
                              { id: 'LIGHT', label: 'Light', icon: Sun, color: 'bg-white' },
                              { id: 'NEBULA', label: 'Nebula', icon: Globe, color: 'bg-indigo-600' },
                              { id: 'PASTEL', label: 'Pastel', icon: Palette, color: 'bg-[#ffb7b2]' },
                              { id: 'CITRUS', label: 'Citrus', icon: Palette, color: 'bg-[#FF3B00]' },
                              { id: 'PLAJAH', label: 'Plajah', icon: Sparkles, color: 'bg-gradient-to-br from-[#6B0099] to-[#FF8C00]' },
                              { id: 'BIG_SCREEN', label: 'TV', icon: Tv, color: 'bg-blue-600' },
                              { id: 'PHONE', label: 'Phone', icon: Smartphone, color: 'bg-small-orange' },
                            ].map(t => (
                              <button 
                                key={t.id}
                                onClick={() => {
                                  setTheme(t.id as any);
                                  setShowThemeGallery(false);
                                }}
                                className={`flex flex-col items-center gap-2 p-3 rounded-2xl transition-all border ${theme === t.id ? 'bg-white/10 border-white/20' : 'bg-white/5 border-white/5 hover:bg-white/10'}`}
                              >
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-lg ${t.color} ${theme === t.id ? 'scale-110' : ''}`}>
                                  <t.icon size={18} className={t.id === 'DARK' || t.id === 'BIG_SCREEN' || t.id === 'PLAJAH' || t.id === 'PHONE' ? 'text-white' : 'text-black'} />
                                </div>
                                <span className={`text-[8px] font-black uppercase tracking-widest ${theme === t.id ? 'text-white' : 'text-white/40'}`}>{t.label}</span>
                              </button>
                            ))}
                          </div>
                          <div className="p-4 bg-white/5 text-center">
                            <p className="text-[7px] font-black uppercase tracking-widest text-white/20">Select an Interface Aesthetic</p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* Enhancement Toggles (Grouped) */}
                {!isEssentialMode && (
                  <div className="flex items-center gap-1.5 p-1.5 bg-black/40 rounded-2xl border border-white/5">
                    {/* FX / Visualizer picker */}
                    <div className="relative">
                      <button
                        onClick={() => setShowVisualizerDrawer(v => !v)}
                        className={`p-2 rounded-xl transition-all ${isFrequencyVisualizerEnabled ? 'text-small-orange bg-small-orange/20' : 'text-white/20 hover:text-white'}`}
                        title="FX Visualizer"
                      >
                        <Activity size={16} />
                      </button>

                      {/* Visualizer picker drawer */}
                      <AnimatePresence>
                        {showVisualizerDrawer && (
                          <motion.div
                            initial={{ opacity: 0, y: 8, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 8, scale: 0.95 }}
                            transition={{ duration: 0.15 }}
                            className="absolute bottom-full right-0 mb-3 w-56 bg-black/90 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden z-[200]"
                          >
                            <div className="px-4 pt-3 pb-2 border-b border-white/5">
                              <p className="text-[8px] font-black uppercase tracking-[0.25em] text-white/30">Visualizer FX</p>
                            </div>
                            <div className="p-2 flex flex-col gap-1">
                              {/* Hypnotic Flow */}
                              <button
                                onClick={() => {
                                  setVisualizerType('FLOW');
                                  setIsFrequencyVisualizerEnabled(true);
                                  setShowVisualizerDrawer(false);
                                }}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-left ${visualizerType === 'FLOW' ? 'bg-white/10 border border-white/15' : 'hover:bg-white/5 border border-transparent'}`}
                              >
                                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-small-orange/80 to-purple-600/80 flex items-center justify-center flex-shrink-0">
                                  <Activity size={14} className="text-white" />
                                </div>
                                <div>
                                  <p className="text-[10px] font-black uppercase tracking-widest text-white">Hypnotic Flow</p>
                                  <p className="text-[8px] text-white/30 mt-0.5">Ribbon wave visualizer</p>
                                </div>
                                {visualizerType === 'FLOW' && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-small-orange" />}
                              </button>

                              {/* Paint Pool */}
                              <button
                                onClick={() => {
                                  setVisualizerType('PAINT');
                                  setIsFrequencyVisualizerEnabled(true);
                                  setShowVisualizerDrawer(false);
                                }}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-left ${visualizerType === 'PAINT' ? 'bg-white/10 border border-white/15' : 'hover:bg-white/5 border border-transparent'}`}
                              >
                                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-red-600/80 via-amber-500/60 to-violet-700/80 flex items-center justify-center flex-shrink-0">
                                  <span className="text-sm">🎨</span>
                                </div>
                                <div>
                                  <p className="text-[10px] font-black uppercase tracking-widest text-white">Paint Pool</p>
                                  <p className="text-[8px] text-white/30 mt-0.5">GPU fluid · beat drops</p>
                                </div>
                                {visualizerType === 'PAINT' && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-violet-400" />}
                              </button>

                              {/* Off */}
                              <button
                                onClick={() => {
                                  setIsFrequencyVisualizerEnabled(false);
                                  setShowVisualizerDrawer(false);
                                }}
                                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-left ${!isFrequencyVisualizerEnabled ? 'bg-white/10 border border-white/15' : 'hover:bg-white/5 border border-transparent'}`}
                              >
                                <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center flex-shrink-0">
                                  <Activity size={14} className="text-white/20" />
                                </div>
                                <div>
                                  <p className="text-[10px] font-black uppercase tracking-widest text-white/50">Off</p>
                                  <p className="text-[8px] text-white/20 mt-0.5">No visualizer</p>
                                </div>
                                {!isFrequencyVisualizerEnabled && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-white/30" />}
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                    <button
                      onClick={() => setIsThreeDEnabled(!isThreeDEnabled)}
                      className={`p-2 rounded-xl transition-all ${isThreeDEnabled ? 'text-small-orange bg-small-orange/20' : 'text-white/20 hover:text-white'}`}
                      title="3D Mode"
                    >
                      <Box size={16} />
                    </button>
                    <button
                      onClick={() => setIsCastModalOpen(true)}
                      className={`p-2 rounded-xl transition-all relative ${isCasting ? 'text-cyan-400 bg-cyan-500/20 border border-cyan-500/30' : 'text-white/20 hover:text-white'}`}
                      title={isCasting ? `Casting to ${activeDevice?.name || 'Device'}` : "Cast to a TV or speaker"}
                    >
                      <Cast size={16} />
                      {isCasting && (
                        <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                      )}
                    </button>
                    <button
                      onClick={() => setIsMinimized(v => !v)}
                      className={`p-1.5 rounded-xl transition-all hover:scale-110 active:scale-95 ${isMinimized ? 'opacity-50' : 'opacity-100'}`}
                      title={isMinimized ? 'Show Player Controls' : 'Hide Player Controls'}
                    >
                      <Logo size={16} />
                    </button>
                    {((currentAlbum?.slideshow && currentAlbum.slideshow.length > 0) || (currentTrack?.images && currentTrack.images.length > 0)) && (
                      <button
                        onClick={() => setIsSlideshowActive(!isSlideshowActive)}
                        className={`p-2 rounded-xl transition-all ${isSlideshowActive ? 'text-small-orange bg-small-orange/20' : 'text-white/20 hover:text-white'}`}
                        title="Slideshow"
                      >
                        <Layers size={16} />
                      </button>
                    )}
                    {currentUser && onUpdateUserProfile && (
                      <button
                        onClick={() => onUpdateUserProfile({ customThemeEnabled: userProfile?.customThemeEnabled === false ? true : false })}
                        className={`p-2 rounded-xl transition-all ${userProfile?.customThemeEnabled !== false ? 'text-small-orange bg-small-orange/20' : 'text-white/20 hover:text-white'}`}
                        title={userProfile?.customThemeEnabled !== false ? 'Custom Theme On' : 'Custom Theme Off'}
                      >
                        <Sparkles size={16} />
                      </button>
                    )}
                  </div>
                )}

                {!isEssentialMode && <div className="h-8 w-px bg-white/5 mx-1" />}

                {!isEssentialMode && (
                  <>
                    <button 
                      onClick={onOpenChat}
                      className="p-3 bg-white/5 hover:bg-white/10 rounded-2xl text-white/40 hover:text-white transition-all shadow-lg"
                      title="Messages"
                    >
                      <MessageSquare size={18} />
                    </button>

                    <button 
                      onClick={() => onOpenAchievements?.()}
                      className="p-3 bg-white/5 hover:bg-white/10 rounded-2xl text-white/40 hover:text-white transition-all shadow-lg"
                      title="Trophy Cabinet"
                    >
                      <Trophy size={18} />
                    </button>
                  </>
                )}

                <div className="flex items-center gap-2 pl-2">
                  <button
                    onClick={() => { setIsNanoDocked(true); setIsNanoView(true); }}
                    className="p-2 text-white/20 hover:text-small-orange hover:bg-small-orange/5 rounded-xl transition-all"
                    title="Back to sidebar player"
                  >
                    <Minimize2 size={16} />
                  </button>
                  
                  {(currentTrack || currentVideo) && (
                    <div className="relative ml-2">
                      <motion.button 
                        onClick={() => setIsPlaylistExpanded(!isPlaylistExpanded)}
                        className={`relative rounded-2xl overflow-hidden shadow-3xl border border-white/20 flex-shrink-0 transition-all duration-500 hover:scale-105 active:scale-95 ${isBigScreen ? 'w-24 h-24' : 'w-14 h-14'}`}
                        title="Up Next"
                      >
                        <ThreeDImage 
                          src={(currentTrack ? (currentTrack.albumCover || currentAlbum?.coverImage) : (currentVideo?.thumbnailUrl || 'https://picsum.photos/seed/video/200/200')) || null} 
                          alt={currentTrack?.title || currentVideo?.title} 
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 hover:opacity-100 flex items-center justify-center transition-opacity">
                          <ChevronUp size={24} className={`text-white transition-transform ${isPlaylistExpanded ? 'rotate-180' : ''}`} />
                        </div>
                      </motion.button>

                    <AnimatePresence>
                      {isPlaylistExpanded && (
                        <motion.div 
                          initial={{ opacity: 0, y: 20, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 20, scale: 0.95 }}
                          className="absolute bottom-full right-0 mb-6 w-80 bg-theme-card/60 backdrop-blur-3xl border border-white/10 rounded-[2rem] shadow-3xl overflow-hidden z-[110]"
                        >
                          <div className="p-6 border-b border-white/5 flex items-center justify-between">
                            <h5 className="text-[10px] font-black uppercase tracking-widest text-white/40">Up Next</h5>
                            <button onClick={() => setIsPlaylistExpanded(false)} className="text-white/20 hover:text-white"><X size={14} /></button>
                          </div>
                          <div className="max-h-96 overflow-y-auto p-4 space-y-2 custom-scrollbar">
                            {(currentAlbum?.tracks || []).map((track, idx) => (
                              <button 
                                key={track.id}
                                onClick={() => {
                                  playTrack(track, currentAlbum, 'LIBRARY');
                                  setIsPlaylistExpanded(false);
                                }}
                                className={`w-full flex items-center gap-4 p-3 rounded-xl transition-all ${track.id === currentTrack.id ? 'bg-white/10' : 'hover:bg-white/5'}`}
                              >
                                <span className="text-[10px] font-black text-white/20 w-4">{idx + 1}</span>
                                <div className="flex-1 text-left min-w-0">
                                  <p className={`text-xs font-bold uppercase tracking-wide truncate ${track.id === currentTrack.id ? 'text-small-orange' : 'text-white'}`}>{track.title}</p>
                                  <p className="text-[9px] font-medium text-white/30 uppercase tracking-widest truncate">{track.artist || currentAlbum?.artist}</p>
                                </div>
                                {track.id === currentTrack.id && <div className="w-1.5 h-1.5 rounded-full bg-small-orange" />}
                              </button>
                            ))}
                            {(!currentAlbum?.tracks || currentAlbum.tracks.length === 0) && (
                              <div className="py-8 text-center opacity-20">
                                <Music size={24} className="mx-auto mb-2" />
                                <p className="text-[8px] font-black uppercase tracking-widest">No other tracks in queue</p>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
                </div>
              </div>
            </>
          )}
        </div>
      </motion.div>
    <AnimatePresence>
      {/* Full-screen takeover stays an explicit choice triggered by user action only. Auto-cycling stays embedded in the viewer. */}
      {isFullscreenSlideshowActive && currentAlbum?.slideshow && currentAlbum.slideshow.length > 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[120] bg-black/95 flex flex-col items-center justify-center p-12"
        >
          <button 
            onClick={() => setIsFullscreenSlideshowActive(false)}
            className="absolute top-12 right-12 p-4 bg-white/5 hover:bg-white/10 rounded-full text-white/40 hover:text-white transition-all z-[130]"
          >
            <X size={32} />
          </button>

          <div className="w-full max-w-5xl aspect-square lg:aspect-video relative rounded-[3rem] overflow-hidden shadow-2xl border border-white/10">
            <Slideshow images={currentAlbum.slideshow} />
            
            {/* Shrunken Album Art in Lower Right for full mode slideshow */}
            <motion.div 
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="absolute bottom-12 right-12 w-32 h-32 rounded-3xl overflow-hidden border-2 border-white/20 shadow-2xl z-[140] pointer-events-none"
            >
              <img 
                src={currentTrack?.albumCover || currentAlbum?.coverImage || null} 
                alt="Cover Art" 
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
            </motion.div>

            <div className="absolute bottom-12 left-12 flex flex-col items-center gap-4 bg-black/40 backdrop-blur-xl px-12 py-6 rounded-full border border-white/10">
              <h2 className="text-2xl font-black uppercase tracking-tightest">{currentTrack?.title || 'Unknown Track'}</h2>
              <div className="flex items-center gap-6">
                 <button onClick={prev} className="text-white/40 hover:text-white"><SkipBack size={24} /></button>
                 <button 
                  onClick={isPlaying ? pause : resume}
                  className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center shadow-xl hover:scale-110 transition-transform"
                 >
                  {isPlaying ? <Pause size={32} fill="black" /> : <Play size={32} fill="black" className="ml-2" />}
                 </button>
                 <button onClick={next} className="text-white/40 hover:text-white"><SkipForward size={24} /></button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>

    {/* ── Music Video Overlay ────────────────────────────────────────────── */}
    <AnimatePresence>
      {showMusicVideo && currentTrack?.videoUrl && (
        <motion.div
          initial={{ opacity: 0, y: '100%' }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: '100%' }}
          transition={{ type: 'spring', damping: 28, stiffness: 260 }}
          className="fixed inset-0 z-[120] bg-black flex flex-col"
        >
          {/* Header bar */}
          <div className="absolute top-0 inset-x-0 z-10 flex items-center justify-between px-5 pt-safe-top pt-4 pb-3 bg-gradient-to-b from-black/80 to-transparent">
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.4em] text-white/40">Music Video</p>
              <h3 className="text-sm font-black uppercase tracking-tight text-white">{currentTrack.title}</h3>
            </div>
            <button onClick={closeMusicVideo} className="p-2 rounded-full bg-black/40 text-white/60 hover:text-white">
              <X size={20} />
            </button>
          </div>

          {/* Video */}
          <video
            ref={el => {
              if (el && musicVideoRef.current && el !== musicVideoRef.current) {
                el.src = currentTrack.videoUrl!;
                el.currentTime = musicVideoRef.current.currentTime;
                el.play().catch(() => {});
              }
              if (el) musicVideoRef.current = el;
            }}
            className="w-full h-full object-contain"
            controls
            playsInline
            autoPlay
            onEnded={closeMusicVideo}
          />
        </motion.div>
      )}
    </AnimatePresence>

    <CastingHubModal
      isOpen={isCastModalOpen}
      onClose={() => setIsCastModalOpen(false)}
      media={{
        title: currentTrack?.title || currentVideo?.title || 'Nothing playing',
        artist: currentTrack?.artist || currentAlbum?.artist,
        albumTitle: currentAlbum?.title,
        imageUrl: (currentTrack ? (currentTrack.albumCover || currentAlbum?.coverImage) : currentVideo?.thumbnailUrl) || '',
        // Tracks and videos keep their stream in `url` (types.ts). The hub also falls back to the
        // element that is actually playing, so an HLS/Mux pick still casts the right stream.
        contentUrl: currentVideo
          ? ((currentVideo as any).videoUrl || currentVideo.url)
          : ((currentTrack as any)?.url || (currentTrack as any)?.videoUrl || (currentTrack as any)?.audioUrl),
        mediaType: currentVideo ? 'video' : 'audio',
      }}
    />
    </div>
  );
};

const Slideshow: React.FC<{ images: string[] }> = ({ images }) => {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!images.length) return;
    const interval = setInterval(() => {
      setIndex(prev => (prev + 1) % images.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [images.length]);

  useEffect(() => {
    if (images.length < 2) return;
    for (let k = 1; k <= 2; k++) {
      const nextUrl = images[(index + k) % images.length];
      if (nextUrl) {
        const im = new Image();
        im.decoding = 'async';
        im.src = heroImage(nextUrl);
      }
    }
  }, [index, images]);

  const rawSrc = images[index] || '';
  const optimizedSrc = heroImage(rawSrc) || rawSrc || undefined;

  return (
    <div className="w-full h-full relative">
      <AnimatePresence mode="wait">
          <motion.img 
            key={index}
            src={optimizedSrc}
            onError={onThumbError(rawSrc)}
            decoding="async"
            initial={{ opacity: 0, scale: 1.15, filter: 'blur(20px)' }}
            animate={{ opacity: 1, scale: 1.05, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.95, filter: 'blur(20px)' }}
            transition={{ duration: 3, ease: "circOut" }}
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent opacity-60" />
    </div>
  );
}

export default GlobalPlayer;
