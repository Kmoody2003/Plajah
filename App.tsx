import { acceptHandoff } from './services/crossover/handoff';
import { UserAvatar } from './components/avatar/UserAvatar';
import React, { useState, useEffect, useLayoutEffect, lazy, Suspense, useCallback, useRef, useMemo, useSyncExternalStore } from 'react';
import { isStageProductionLocked, shouldBlockStageExit, stageProductionLock } from './services/ambo/stageProductionLock';
import { subscribeStageSession, isStageOutputting, setStageBackgrounded, STAGE_ROOT_ATTR } from './services/ambo/stageSession';
import { Album, Track, AppView, ThemeType, Game, IPWorld, LiveFeed, PhotoGallery, Photo } from './types';
import { fetchGallery } from './services/galleryService';
import Logo from './components/Logo';
import { motion, AnimatePresence } from 'motion/react';
import { recoverFromStaleChunk } from './src/lib/staleChunk';
import { startClockAutoSync } from './services/platformClock';
import { resolvePostLoginDefaultView } from './services/postLoginRouting';
import { questForView } from './services/firstWeekQuests';
import { recordQuest } from './services/firstWeekApi';
import { readOnboardingPicks } from './services/onboardingPicks';

// Suppress Firestore SDK internal assertion errors that occur during onSnapshot teardown.
// This is a known Firestore SDK bug (ID: b815/ca9) where the watch stream delivers
// a batched update after a listener's target has been removed from internal state.
// The error fires asynchronously inside the SDK and cannot be caught by Error Boundaries.
if (typeof window !== 'undefined') {
  const _isFSAssertion = (msg?: string) =>
    typeof msg === 'string' && msg.includes('FIRESTORE') && msg.includes('INTERNAL ASSERTION FAILED');
  window.addEventListener('error', e => {
    if (_isFSAssertion(e?.message)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('unhandledrejection', e => {
    if (_isFSAssertion(e?.reason?.message)) { e.preventDefault(); }
  });
}

// Standard lazy loading with retry logic for network stability
const retryLazy = <T extends React.ComponentType<any>>(
  componentImport: () => Promise<{ default: T }>,
  retriesLeft = 3
): T => {
  return lazy(async () => {
    for (let i = 0; i < retriesLeft; i++) {
      try {
        const loaded = await componentImport();
        if (!loaded || typeof loaded.default === 'undefined') {
          throw new Error('Lazy module loaded without a default export');
        }
        return loaded;
      } catch (error: any) {
        console.warn(`Retry lazy load failed (${i + 1}/${retriesLeft}). Error:`, error);
        if (i === retriesLeft - 1) {
          // Chunk is gone (a newer deploy rehashed assets and a stale SW is serving the
          // old index.html). Bust the SW + caches and hard-reload — a plain reload would
          // just re-serve the same stale shell. Loop-guarded inside recoverFromStaleChunk.
          recoverFromStaleChunk();
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 800 * (i + 1)));
      }
    }
    throw new Error("Failed to load component");
  }) as any;
};
const AlbumCreator = retryLazy(() => import('./components/AlbumCreator'));
const EarthGlobe = retryLazy(() => import('./components/EarthGlobe')); // home hero globe
const PlayerView = retryLazy(() => import('./components/PlayerView'));
const MixPlayerView = retryLazy(() => import('./components/MixPlayerView')); // Chora Mixes player
const ShowModeView = retryLazy(() => import('./components/ShowModeView')); // Share in Show Mode (fullscreen stage landing)
const CellAtlasView = retryLazy(() => import('./components/anatomy/CellAtlasView')); // Cell + Brain Atlas (Human Body module)
const ArtistSupportSheet = retryLazy(() => import('./components/ArtistSupportSheet')); // gift / buy / Plajah+ sheet
const SupportReturnModal = retryLazy(() => import('./components/SupportReturnModal')); // thank-you after gift / purchase
const SponsorCopiesHost = retryLazy(() => import('./components/lorea/SponsorCopies')); // gift/sponsored book copies: claim links, sponsor dialog, My gifts
const SearchView = retryLazy(() => import('./components/SearchView'));
const FeedView = retryLazy(() => import('./components/FeedView'));
const LiveHubView = retryLazy(() => import('./components/LiveHubView'));
const MobileLiveHub = retryLazy(() => import('./components/MobileLiveHub'));
const MyOrdersView = retryLazy(() => import('./components/MyOrdersView'));
const MyGarageView = retryLazy(() => import('./components/MyGarageView'));
const CharacterProfileView = retryLazy(() => import('./components/CharacterProfileView'));
const CharacterChat = retryLazy(() => import('./components/CharacterChat'));
const UserProfileView = retryLazy(() => import('./components/UserProfileView'));
const RadioView = retryLazy(() => import('./components/RadioView'));
const TVView = retryLazy(() => import('./components/TVView'));
const GamesView = retryLazy(() => import('./components/GamesView'));
const PlajahFseView = retryLazy(() => import('./components/experience/PlajahFseView'));
const MusicView = retryLazy(() => import('./components/MusicView'));
const ArtGalleryView = retryLazy(() => import('./components/ArtGalleryView'));
const ChoraConservatory = retryLazy(() => import('./components/ChoraConservatory'));
const PrivateBoardsView = retryLazy(() => import('./components/PrivateBoardsView'));
const AdminAdDashboard = retryLazy(() => import('./components/AdminAdDashboard'));
const ChatSystem = retryLazy(() => import('./components/ChatSystem'));
const ClassroomsView = retryLazy(() => import('./components/ClassroomsView'));
const PPVEventsView = retryLazy(() => import('./components/PPVEventsView'));
const GamePlayerView = retryLazy(() => import('./components/GamePlayerView'));
const PostmanView = retryLazy(() => import('./components/PostmanView'));
const WorldsView = retryLazy(() => import('./components/WorldsView'));
const WorldManagerView = retryLazy(() => import('./components/WorldManagerView'));
const TeamDetailView = retryLazy(() => import('./components/TeamDetailView').then(m => ({ default: m.TeamDetailView })));
const PlayerDetailView = retryLazy(() => import('./components/PlayerDetailView').then(m => ({ default: m.PlayerDetailView })));
const AvatarStudio = retryLazy(() => import('./components/AvatarStudio'));
const BrowserPanel = retryLazy(() => import('./components/BrowserPanel'));
// Internal pitch documents — not in nav, accessed via ?view=pitch-music|pitch-film|pitch-writer
const MusicPitchDoc   = retryLazy(() => import('./components/SegmentLandingMusic'));
const FilmPitchDoc    = retryLazy(() => import('./components/SegmentLandingFilm'));
const WritersPitchDoc = retryLazy(() => import('./components/SegmentLandingWriters'));
// Book Authoring Studio
const BookAuthoringStudio = retryLazy(() => import('./components/BookAuthoringStudio'));
// Script Writing Studio — film, TV, stage
// Screenplays are written in Tela (script mode); Lorea's script routes hand off to it.
const ScreenplayToTela = retryLazy(() => import('./components/lorea/ScreenplayToTela'));
// Pitch Deck Studio + Viewer
const PitchDeckStudio  = retryLazy(() => import('./components/PitchDeckStudio'));
const PitchDeckViewer  = retryLazy(() => import('./components/PitchDeckViewer'));
// History Moments (Chora + Taleo)
const HistoryMomentsView = retryLazy(() => import('./components/HistoryMomentsView'));
// AudioBook Studio — Lorea (MAI Voice 2 + MAI Transcribe 1.5)
const AudioBookStudio = retryLazy(() => import('./components/AudioBookStudio'));
// Music Theory Studio (Chora)
const MusicTheoryStudio = retryLazy(() => import('./components/MusicTheoryStudio'));
// Film & TV School (Taleo)
const FilmSchoolView = retryLazy(() => import('./components/FilmSchoolView'));
// Math Classroom BETA (Classrooms)
const MathClassroom = retryLazy(() => import('./components/MathClassroom'));
const StudentAssignmentView = retryLazy(() => import('./components/StudentAssignmentView'));
const AssignedLessonView = retryLazy(() => import('./components/academia/AssignedLessonView'));
const AcademiaDemosView = retryLazy(() => import('./components/academia/AcademiaDemosView'));
const RichLessonStudioDemo = retryLazy(() => import('./components/academia/RichLessonStudioDemo'));
const SkyRoute = retryLazy(() => import('./components/academia/SkyRoute'));
// Science & Engineering hub
const PlajahLabsView = retryLazy(() => import('./components/PlajahLabsView'));
// Health & Fitness hub
const PlajahHealthFitnessView = retryLazy(() => import('./components/PlajahHealthFitnessView'));
// Plajah Home — smart home controller, repurposed device hub, intercom & digital frames
const PlajahHomeView = retryLazy(() => import('./components/PlajahHomeView'));
// Plajah Research Manifesto
const PlajahResearchPage = retryLazy(() => import('./components/PlajahResearchPage'));
// TV Studio — browser production switcher
const TVStudio = retryLazy(() => import('./components/TVStudio'));
// Live Real-Time Audio FX Audition Lab
const LiveAudioFxAuditionLab = retryLazy(() => import('./components/labs/LiveAudioFxAuditionLab'));
// Universal Video Player (Reello, Taleo, Local Files, Asset HQ)
const ReelloUniversalVideoPlayer = retryLazy(() => import('./components/reello/ReelloUniversalVideoPlayer'));
// Platform-wide Admin Visual WYSIWYG Site Editor & Live Telemetry HUD
const AdminVisualSiteEditor = retryLazy(() => import('./components/admin/AdminVisualSiteEditor'));
import { startPresenceHeartbeat } from './services/liveTelemetryService';

import ExperiencePicker from './components/ExperiencePicker';
// Lazy: desktop/mobile floating player (never mounted on TV) — carries mux-player/media-chrome.
const GlobalPlayer = retryLazy(() => import('./components/GlobalPlayer'));
// Themed Shows studio for every surface (plajah:openShowStudio — services/slideshow/showStudioBus).
const ShowStudioHost = retryLazy(() => import('./components/photo/ShowStudioHost'));
import InAppBrowserPrompt from './components/InAppBrowserPrompt';
import AutoPlayCountdown from './components/AutoPlayCountdown';
import TVNavigationLayer from './components/TVNavigationLayer';
import { getPlatformInfo } from './hooks/usePlatform';
import { useViewport } from './hooks/useViewport';
import { resolveTheme, subscribeThemePrefs, setOverallChoice, setAppPrefs } from './services/theme/themePrefs';
import { useKeyboardAwareViewport } from './hooks/useKeyboardAwareViewport';
import PlatformBumperPlayer from './components/tv/PlatformBumperPlayer';
import LiveFollowPills from './components/LiveFollowPills';
import { useLiveAlertsPref } from './hooks/useLiveAlertsPref';
import { useWatchingVideo } from './hooks/useWatchingVideo';
import { measurePerfTier, subscribePerfTier, shouldEnableEffect, getPerfTier } from './services/tvPerformance';
import ThemeSpecBackground from './components/ThemeSpecBackground';
import { resolveBgControls } from './services/backgroundControls';
import { useProfilePreview } from './services/appearancePreview';
import { useEffectiveThemeSpec, setUserThemeSpec, setUserBaseTheme } from './services/themeRuntime';
import { applyPalette } from './services/themePalette';
import { startContrastGuard, measureImageUrl, setBackgroundTone, clearBackgroundTone } from './services/themeContrast';
import TvUnavailableNotice from './components/TvUnavailableNotice';
import TvTopTabs from './components/TvTopTabs';
import TvSpine, { useTvSpineInset } from './components/tv/TvSpine';
import { useTvLineup } from './hooks/useTvLineup';
const TvSignInView = retryLazy(() => import('./components/TvSignInView'));
const ChoraTvView = retryLazy(() => import('./components/tv/ChoraTvView'));
const TvSearchView = retryLazy(() => import('./components/tv/TvSearchView'));
const MoviesTvView = retryLazy(() => import('./components/tv/MoviesTvView'));
const TvNowPlayingBar = retryLazy(() => import('./components/tv/TvNowPlayingBar'));
const TvFxSurface = retryLazy(() => import('./components/tv/TvFxSurface'));
const ReelloTvView = retryLazy(() => import('./components/tv/ReelloTvView'));
const TvSlideshowSurface = retryLazy(() => import('./components/tv/TvSlideshowSurface'));
const TvSpeakerPicker = retryLazy(() => import('./components/tv/TvSpeakerPicker'));
const TvAmbientScreen = retryLazy(() => import('./components/tv/ambient/TvAmbientScreen'));
// This TV as an output: Ambo / switcher / party / signage duties take over the screen when assigned.
const TvReceiverHost = retryLazy(() => import('./components/tv/TvReceiverHost'));
// Phone side of "pair a TV by code" (the TV's QR opens plajah.com/?tvPair=CODE).
const TvPairClaimView = retryLazy(() => import('./components/tv/TvPairClaimView'));
const EndlessHourCompanionView = retryLazy(() => import('./components/tv/EndlessHourCompanionView'));
// Matter casting content-app bridge (native APK only): reports playback state to the TV's Matter agent.
const MatterPlaybackReporter = retryLazy(() => import('./services/tv/matterCastingBridge').then(m => ({ default: m.MatterPlaybackReporter as React.ComponentType<any> })));
const TvLinkApproval = retryLazy(() => import('./components/TvLinkApproval'));
// /delete-account — the public account-deletion page (linked from Help Center, the privacy policy and Meta's data-deletion requirement).
const DeleteAccountPage = retryLazy(() => import('./components/DeleteAccountPage'));
// Design-system gallery at /ds — every control in every theme. Lazy, so it costs
// nothing to anyone who never opens it. See docs/PLAJAH_DESIGN_SYSTEM.md.
const DesignSystemGallery = retryLazy(() => import('./components/ui/DesignSystemGallery'));
// Ora — personal productivity & wellbeing (docs/PLAJAH_WELLBEING_SUITE_BLUEPRINT.md).
// Both lazy: a user who never turns Ora on never downloads it.
const OraRoom = retryLazy(() => import('./components/ora/OraRoom'));
const OraRail = retryLazy(() => import('./components/ora/OraRail'));
const ProductionRoomModalHost = retryLazy(() => import('./components/productionRooms/ProductionRoomModal'));
const TvSettingsView = retryLazy(() => import('./components/TvSettingsView'));
import { type TvDisabledFeature, TV_NAV_VIEWS, getTvHome, isViewAllowedOnTv, themesAllowed } from './services/tvCapabilities';
import { useTvShellFocus, setShellFocus } from './hooks/useTvShellFocus';
import { isSpeakerPickerSupported } from './services/speakerGroupsBridge';
import TooltipSuppressor from './components/TooltipSuppressor';
import ResumeUploadPrompt from './components/ResumeUploadPrompt';
import StandingBanner from './components/enforcement/StandingBanner';
import { TermsUpdateBar } from './components/legal/TermsUpdateBar';
// Off the boot path (TV first paint parses everything eager): desktop/rare-only surfaces load on demand.
const StoreDemoView = retryLazy(() => import('./components/StoreDemoView'));
import { DEMO_SANCTUARY_ID, DEMO_STORE_ID, DEMO_STORE_PRODUCTS } from './data/demoShowcase';
const PlajahAgent = retryLazy(() => import('./components/PlajahAgent'));
import AriaHalo from './components/aria/AriaHalo';
import AriaMark from './components/aria/AriaMark';
import { resolveAgentTier } from './services/agentService';

import NebulaBackground from './components/NebulaBackground';
// Lazy: NebulaVisualizer pulls three + @react-three/fiber + drei (~900 KB) into the boot chunk.
const NebulaVisualizer = retryLazy(() => import('./components/NebulaVisualizer'));
import BackgroundFrequencyGraph from './components/BackgroundFrequencyGraph';
const VideoTab = retryLazy(() => import('./components/VideoTab'));
const VideoPlayer = retryLazy(() => import('./components/VideoPlayer'));
const BookTab = retryLazy(() => import('./components/BookTab'));
const BookReader = retryLazy(() => import('./components/BookReader'));
const UserDashboard = retryLazy(() => import('./components/UserDashboard'));
const GlobalPhotosView = retryLazy(() => import('./components/GlobalPhotosView'));
const NativePhotoViewer = retryLazy(() => import('./components/photo/NativePhotoViewer'));
import { onMediaFileActivated, isWindowsApp, type WindowsPickedFile } from './services/windowsBridgeService';
import { onLaunchMedia, onLaunchExperience, onLaunchOrg, onLaunchLink } from './services/launchService';
import { orgIdFromPath } from './services/orgAppIcon';
import { askResearch } from './services/museion/open';
import { experienceView, LAUNCHED_VIA_SHARE, rememberResumeView, readResumeView, parseChannelShareParams } from './src/lib/launchTarget';
import { MediaPlajahPlayer } from './components/player/MediaPlajahPlayer';
const PlajahMediaStage = retryLazy(() => import('./components/media/PlajahMediaStage'));
import type { StageMediaItem } from './services/files/unifiedVfs';

// Pre-warm viewer chunks on Windows for near-instant boot and viewer opening
if (typeof window !== 'undefined' && isWindowsApp()) {
  import('./components/photo/NativePhotoViewer');
  import('./components/reello/ReelloUniversalVideoPlayer');
  import('./components/player/MediaPlajahPlayer');
}
const GalleryView = retryLazy(() => import('./components/gallery/GalleryView'));
const GalleryEditor = retryLazy(() => import('./components/gallery/GalleryEditor'));
// Tela — the unified document canvas (P0: canvas + Writer + Grid devices)
const TelaView = retryLazy(() => import('./components/tela/TelaView'));
import type { TelaClassworkContext } from './components/tela/classwork/classworkTypes';
// Machine Atlas — generic 3D mechanical models + simulations (pilot: brakes)
const MachineAtlasView = retryLazy(() => import('./components/atlas/MachineAtlasView'));
const CreatorHub = retryLazy(() => import('./components/CreatorHub'));
const CreatorCoursesHub = retryLazy(() => import('./components/academia/creator/CreatorCoursesHub'));
const DesktopLauncherOverlay = retryLazy(() => import('./components/DesktopLauncherOverlay'));
// Tela reference-embed demo (P2b — live/follow-latest/pinned, lock→propagate)
const TelaEmbedDemo = retryLazy(() => import('./components/tela/TelaEmbedDemo'));
const DossierHall = retryLazy(() => import('./components/dossier/DossierHall'));
import { requestDossier } from './data/dossier/registry';
const LoreaExhibitHall = retryLazy(() => import('./components/lorea/exhibits/LoreaExhibitHall'));
const TechnoExhibit = retryLazy(() => import('./components/exhibits/technoHistory/TechnoExhibit'));
const LoreaLexicon = retryLazy(() => import('./components/lorea/lexicon/LoreaLexicon'));
import { requestLoreaExhibit } from './services/loreaExhibits/loreaExhibitStore';
// Photo pool v2 (components/eventPool): geofenced check-in, public/private curation, photos + videos + live.
const EventPhotoPoolView = retryLazy(() => import('./components/eventPool/EventPoolView'));
import LandingPage from './components/LandingPage';
import { isEducationAccount } from './services/intimateGating';
import { canDM, isStudentAccount } from './services/educationChat';
import WelcomeAchievement from './components/WelcomeAchievement';
import PioneerGoldFrame from './components/PioneerGoldFrame';
const WelcomePackageModal = retryLazy(() => import('./components/WelcomePackageModal'));
const ReleaseCountdownPage = retryLazy(() => import('./components/ReleaseCountdownPage'));
const AdminDashboard = retryLazy(() => import('./components/AdminDashboard'));
const PartnerDashboard = retryLazy(() => import('./components/PartnerDashboard'));
const HelpCenter = retryLazy(() => import('./components/HelpCenter'));
const MyLibraryView = retryLazy(() => import('./components/MyLibraryView'));
const NewstandView = retryLazy(() => import('./components/newstand/NewstandView').then(m => ({ default: m.NewstandView })));
const PlajahSportsView = retryLazy(() => import('./components/PlajahSportsView').then(m => ({ default: m.PlajahSportsView })));
const ProjectFirstlightLandingView = retryLazy(() => import('./components/sports/ProjectFirstlightLandingView').then(m => ({ default: m.default || m.ProjectFirstlightLandingView })));
const AthleteShowcaseView = retryLazy(() => import('./components/AthleteShowcaseView'));
const MatchFanRoomsView = retryLazy(() => import('./components/MatchFanRoomsView'));
const RoomView = retryLazy(() => import('./components/RoomView'));
const ShuffleView = retryLazy(() => import('./components/shuffle/ShuffleView'));
const PodcastStudio = retryLazy(() => import('./components/PodcastStudio'));
const LiveTranslation = retryLazy(() => import('./components/LiveTranslation'));
const PodcastCallIn = retryLazy(() => import('./components/PodcastCallIn'));
const PodcastListen = retryLazy(() => import('./components/PodcastListen'));
const ClassPointsView = retryLazy(() => import('./components/ClassPointsView'));
const AcademiaTourView = retryLazy(() => import('./components/AcademiaTourView'));
const AcademiaHomeView = retryLazy(() => import('./components/AcademiaHomeView'));
const SupportCenterView = retryLazy(() => import('./components/academia/support/SupportCenterView'));
const YearCurriculumView = retryLazy(() => import('./components/academia/year/YearCurriculumView'));
const ScanAnythingView = retryLazy(() => import('./components/academia/scan/ScanAnythingView'));
const EducationCouncilView = retryLazy(() => import('./components/academia/year/EducationCouncilView'));
/** Screens where the learning-support layer shows its dock, ruler and break reminders (calm visuals apply everywhere). */
const SUPPORT_LAYER_VIEWS = new Set(['ACADEMIA_SCAN', 'STUDENT_ASSIGNMENT', 'ACADEMIA_HOME', 'ACADEMIA_LANDING', 'ACADEMIA_COURSES', 'ACADEMIA_DIRECTORY', 'ACADEMIA_SUPPORT', 'CLASSROOMS', 'CLASSROOM_DETAIL', 'LEARN', 'HOMESCHOOL', 'STUDENT_HOME', 'STUDENT_LESSON', 'STUDENT_ASSIGNMENT', 'CREATOR_COURSES', 'NOTES']);
const AcademiaDirectory = retryLazy(() => import('./components/AcademiaDirectory'));
const LearnMapView = retryLazy(() => import('./components/learn/LearnMapView'));
const InvestigationStudio = retryLazy(() => import('./components/inquiry/InvestigationStudio'));
const NotesStudio = retryLazy(() => import('./components/notes/NotesStudio'));
const HomeschoolHub = retryLazy(() => import('./components/academia/HomeschoolHub'));
const AcademiaLandingView = retryLazy(() => import('./components/AcademiaLandingView'));
const MoneySchoolView = retryLazy(() => import('./components/MoneySchoolView'));
const BusinessSchoolView = retryLazy(() => import('./components/BusinessSchoolView'));
const MathSchoolView = retryLazy(() => import('./components/MathSchoolView'));
const ScienceSchoolView = retryLazy(() => import('./components/ScienceSchoolView'));
const LanguageArtsSchoolView = retryLazy(() => import('./components/LanguageArtsSchoolView'));
const CivicsHallView = retryLazy(() => import('./components/CivicsHallView'));
const RealEstateSchoolView = retryLazy(() => import('./components/RealEstateSchoolView'));
const EconSchoolView = retryLazy(() => import('./components/EconSchoolView'));
const PhilosophySchoolView = retryLazy(() => import('./components/PhilosophySchoolView'));
const JournalismSchoolView = retryLazy(() => import('./components/JournalismSchoolView'));
const StemTrackView = retryLazy(() => import('./components/StemTrackView'));
const ArtCollegeView = retryLazy(() => import('./components/artCollege/ArtCollegeView'));
const MusicLawLibrary = retryLazy(() => import('./components/academia/MusicLawLibrary'));
const PublicationStudio = retryLazy(() => import('./components/publication/PublicationStudio'));
const IssueReader = retryLazy(() => import('./components/publication/IssueReader'));
const PaperTradingView = retryLazy(() => import('./components/PaperTradingView'));
const PaperTradingClassView = retryLazy(() => import('./components/PaperTradingClassView'));
const AcademiaHubView = retryLazy(() => import('./components/AcademiaHubView'));
const ClassroomClubView = retryLazy(() => import('./components/ClassroomClubView'));
const StudentIdCard = retryLazy(() => import('./components/StudentIdCard'));
const SchoolPackageView = retryLazy(() => import('./components/SchoolPackageView'));
const LanguageQuestView = retryLazy(() => import('./components/LanguageQuestView'));
const EducationSocialView = retryLazy(() => import('./components/EducationSocialView'));
const EducationRail = retryLazy(() => import('./components/EducationRail'));
const ReadingQuestView = retryLazy(() => import('./components/ReadingQuestView'));
const VocaView = retryLazy(() => import('./components/voca/VocaView'));
const HomeroomView = retryLazy(() => import('./components/homeroom/HomeroomView'));
const HandwritingWorkshopView = retryLazy(() => import('./components/HandwritingWorkshopView'));
const ScienceQuestView = retryLazy(() => import('./components/ScienceQuestView'));
const HistoryQuestView = retryLazy(() => import('./components/HistoryQuestView'));
const LearnerLedgerView = retryLazy(() => import('./components/LearnerLedgerView'));
const TeacherToolsView = retryLazy(() => import('./components/TeacherToolsView'));
const KidsLibraryView = retryLazy(() => import('./components/KidsLibraryView'));
import KidsSessionGuard from './components/KidsSessionGuard';
import KidsModeBar from './components/KidsModeBar';
import RoleLensBar from './components/academia/RoleLensBar';
import LearnBar, { LEARN_VIEW_TITLES } from './components/academia/LearnBar';
import SupportLayer from './components/academia/support/SupportLayer';
import { getRoleLens, onRoleLensChange, applyRoleLens, isPlatformAdmin, type LensRole } from './services/roleLens';
import { heldFilmsProfile, watchHeldFilmAccess } from './services/heldFilmAccess';
import { useHeldFilmsOpen } from './services/heldFilmGate';
import PersonaSwitcherModal from './components/PersonaSwitcherModal';
import {
  getActivePersonaKey,
  setActivePersonaKey,
  type PersonaKey,
  PERSONA_KEYS,
  DEFAULT_PERSONAS,
  LEGACY_PERSONA_VIEW_ALIASES,
} from './services/personaService';
import {
  type PortalEntry,
  peekPortalSignIn,
  consumePortalSignIn,
  isElevateHome,
  markElevateHome,
  persistElevateHome,
  resolveElevateHubOrgId,
  resolveWorkplaceOrgId,
} from './services/portalEntry';

// ── Mobile bottom nav tab sets ────────────────────────────────────────────────
// Regular accounts get the media-first bar; SCHOOL accounts (student/teacher/child/
// school-provisioned/verified-teacher/school-admin) get an education-tailored bar —
// Academia (their role landing) + Labs up front, Chat (education-scoped: canDM policy +
// no Nibbles), and the media apps (Chora/Reello/…) demoted into the "More" overflow.
// Social leads: it's the familiar starting point, and the full set of homes lives one tap
// away under Explore (the all-homes dashboard) instead of competing for the first tap.
const DEFAULT_BOTTOM_TABS = [
  { id: 'MUSIC',     icon: Music2,        label: 'Chora'  },
  { id: 'VIDEOS',    icon: VideoIcon,     label: 'Reello' },
  // Home is Plajah Social — the main street and the entry point, same as desktop (12-05).
  // Front Row moves to the far slot so it's still one tap away.
  { id: 'FEED',      icon: Home,          label: 'Home'   },
  { id: 'CHAT',      icon: MessageSquare, label: 'Chat'   },
  { id: 'DASHBOARD', icon: Sparkles,      label: 'Front Row' },
];
// The education bar is ROLE-AWARE. One bar for every school account meant a teacher and a
// twelve-year-old got the identical five tabs, so neither got the one thing they open the app
// for: a student's is work that is due, a teacher's is other people's work waiting on them.
//
// Slot 2 is always that deadline, and it's the only badged slot — it's where a thumb lands
// without looking. Chat holds slot 4 in every role. Everything displaced (Labs for a student,
// the school feed for a teacher) stays one tap away in the existing "More" overflow, which is
// what that chevron beside the tabs is for.
//
// Slot 5 is the Sky, in every role: the far corner from Today, hard against the More chevron.
// The two ends of the bar are the two ways to think about school — what is due right now at one
// end, and the whole map of where you are at the other. Putting the map anywhere in the middle
// made it read as just another section.
const EDU_TABS_STUDENT = [
  { id: 'ACADEMIA_HOME', icon: GraduationCap, label: 'Today'   },
  { id: 'CLASSROOMS',    icon: ClipboardList, label: 'My Work' }, // assignments, due dates, grades
  { id: 'PLAJAH_LABS',   icon: FlaskConical,  label: 'Explore' },
  { id: 'CHAT',          icon: MessageSquare, label: 'Chat'    },
  { id: 'ACADEMIA_SKY',  icon: Sparkles,      label: 'Sky'     },
];
const EDU_TABS_TEACHER = [
  { id: 'ACADEMIA_HOME', icon: GraduationCap, label: 'Today'   },
  { id: 'TEACHER_TOOLS', icon: ClipboardList, label: 'Review'  }, // grading + what needs them
  { id: 'CLASSROOMS',    icon: BookOpen,      label: 'Classes' },
  { id: 'CHAT',          icon: MessageSquare, label: 'Chat'    },
  { id: 'ACADEMIA_SKY',  icon: Sparkles,      label: 'Sky'     },
];
const EDU_TABS_PARENT = [
  { id: 'ACADEMIA_HOME', icon: GraduationCap, label: 'Today'    },
  { id: 'CLASS_POINTS',  icon: Users,         label: 'My Kids'  },
  { id: 'LEARNER_LEDGER',icon: ShieldCheck,   label: 'Progress' },
  { id: 'CHAT',          icon: MessageSquare, label: 'Chat'     },
  { id: 'ACADEMIA_SKY',  icon: Sparkles,      label: 'Sky'      },
];

function eduTabsFor(p: any) {
  const t = p?.accountType;
  if (t === 'TEACHER' || p?.isSchoolAdmin) return EDU_TABS_TEACHER;
  if (t === 'PARENT') return EDU_TABS_PARENT;
  return EDU_TABS_STUDENT; // STUDENT + CHILD + school-provisioned
}
/** School user = gets the education bottom bar. Deliberately NOT generic platform admins
 *  (isAdmin/role ADMIN) — only real school roles — so a platform owner keeps the full bar. */
function isSchoolNavUser(p: any): boolean {
  if (!p) return false;
  if (['STUDENT', 'TEACHER', 'CHILD'].includes(p.accountType)) return true;
  if (p.childState === 'SCHOOL_PROVISIONED' || p.provisionedByTeacherUid) return true;
  if (p.teacherVerification && p.teacherVerification !== 'UNVERIFIED') return true;
  if (p.isSchoolAdmin) return true;
  return false;
}

function getBottomTabsForPersona(personaKey: PersonaKey, userProfile: any) {
  if (personaKey === 'academic') {
    if (isSchoolNavUser(userProfile)) return eduTabsFor(userProfile);
    return DEFAULT_PERSONAS.academic.tabs;
  }
  return DEFAULT_PERSONAS[personaKey]?.tabs || DEFAULT_BOTTOM_TABS;
}
const ArticleEditor = retryLazy(() => import('./components/ArticleEditor'));
const ArticleView = retryLazy(() => import('./components/ArticleView'));
const JournalistHub = retryLazy(() => import('./components/journalist/JournalistHub'));
const PublicationPage = retryLazy(() => import('./components/journalist/PublicationPage'));
const BrandDashboard = retryLazy(() => import('./components/BrandDashboard'));
const OrgHub = retryLazy(() => import('./components/OrgHub'));
const OrgNewsRail = retryLazy(() => import('./components/elevate/OrgNewsRail'));
const PlajahElevate = retryLazy(() => import('./components/PlajahElevate'));
const InviteRedeemView = retryLazy(() => import('./components/elevate/InviteRedeemView'));
const ElevateGateway = retryLazy(() => import('./components/elevate/ElevateGateway'));
const StageAnnouncementUploader = retryLazy(() => import('./components/elevate/StageAnnouncementUploader'));
const EstimatePublicView = retryLazy(() => import('./components/billing/EstimatePublicView'));
const ChmsClaimCard = retryLazy(() => import('./components/elevate/chms/PeopleMyProfileCard').then(m => ({ default: m.ClaimRecordCard })));
const ChmsCheckinCard = retryLazy(() => import('./components/elevate/chms/PeopleMyProfileCard').then(m => ({ default: m.MyProfileCard })));
const PlatformChangelog = retryLazy(() => import('./components/PlatformChangelog'));
const WelcomePackage = retryLazy(() => import('./components/WelcomePackage'));
const Onboarding = retryLazy(() => import('./components/Onboarding'));
const PeopleDiscoveryPage = retryLazy(() => import('./components/discovery/PeopleDiscoveryPage'));
// Existing-user "Welcome Package is ready" nudge runs only until this date (~2 months from
// the 2026-09-07 launch). After it, returning users are no longer notified.
const WELCOME_PACKAGE_CAMPAIGN_END = Date.UTC(2026, 10, 7); // 2026-11-07 (month index 10 = Nov)
const UpdateNotification = retryLazy(() => import('./components/UpdateNotification'));
const BugReportButton = retryLazy(() => import('./components/BugReportButton'));
const VideoRouterConsole = retryLazy(() => import('./components/mediaEngine/VideoRouterConsole'));
const CreatorPaymentDashboard = retryLazy(() => import('./components/CreatorPaymentDashboard'));
const EventCreationWizard = retryLazy(() => import('./components/EventCreationWizard'));
const EventLandingPage = retryLazy(() => import('./components/EventLandingPage'));
const EventTicketingDashboard = retryLazy(() => import('./components/EventTicketingDashboard'));
const TicketView = retryLazy(() => import('./components/TicketView'));
const ReleaseAnalyticsView = retryLazy(() => import('./components/music/ReleaseAnalyticsView')); // one release's own analytics (listening-party polls, ratings, energy)
const KioskMode = retryLazy(() => import('./components/KioskMode'));
const TicketScanner = retryLazy(() => import('./components/TicketScanner'));
const VideoManager = retryLazy(() => import('./components/VideoManager'));
const ArtistMembersArea = retryLazy(() => import('./components/ArtistMembersArea'));
const MerchStorefront = retryLazy(() => import('./components/MerchStorefront'));
const SanctuaryView = retryLazy(() => import('./components/SanctuaryView'));
const SanctuaryHubView = retryLazy(() => import('./components/SanctuaryHubView'));
const StorePageView = retryLazy(() => import('./components/StorePageView'));
const StoreHubView = retryLazy(() => import('./components/StoreHubView'));
const GarageSaleView = retryLazy(() => import('./components/GarageSaleView'));
const BusinessPublicPage = retryLazy(() => import('./components/BusinessPublicPage'));
const BrandPublicPage = retryLazy(() => import('./components/BrandPublicPage'));
const MovieUXView = retryLazy(() => import('./components/MovieUXView'));
const MoviesTVView = retryLazy(() => import('./components/MoviesTVView'));
const ClubsView = retryLazy(() => import('./components/ClubsView'));
const CharityView = retryLazy(() => import('./components/CharityView'));
const ChallengeHub = retryLazy(() => import('./components/ChallengeHub'));
const BroadcastChannelView = retryLazy(() => import('./components/BroadcastChannelView'));
const CloseFriendsView = retryLazy(() => import('./components/CloseFriendsView'));
const PollResultsArchive = retryLazy(() => import('./components/PollResultsArchive'));
const SocialInsightsDashboard = retryLazy(() => import('./components/SocialInsightsDashboard'));
/**
 * Views that are switched off on a television, and which explanation each one gets.
 *
 * These are mouse-and-keyboard tools: timelines, mixers, file pickers, text editors. Opening
 * one on a TV produces a screen a remote cannot drive, so the router shows the reason instead
 * — see components/TvUnavailableNotice.tsx for why this is a notice and not a hidden button.
 */
const TV_BLOCKED_VIEWS: Partial<Record<string, { feature: TvDisabledFeature; title: string }>> = {
  FABULA:          { feature: 'creatorStudio', title: 'Fabula' },
  PLAJAH_STUDIO:   { feature: 'creatorStudio', title: 'Studio' },
  PLAJAH_PIXELS:   { feature: 'creatorStudio', title: 'Pixels' },
  TV_STUDIO:       { feature: 'creatorStudio', title: 'TV Studio' },
  MEDIA_ROUTER:    { feature: 'creatorStudio', title: 'Router & Switcher' },
  AVATAR_STUDIO:   { feature: 'camera',        title: 'Avatar Studio' },
  PODCAST_STUDIO:  { feature: 'creatorStudio', title: 'Podcast Studio' },
  EVENT_PRODUCTION_STUDIO: { feature: 'creatorStudio', title: 'Event Production' },
  TICKET_DESIGNER: { feature: 'creatorStudio', title: 'Ticket Designer' },
  CROSSOVER:       { feature: 'fileConversion', title: 'Crossover' },
  MEDIA_CONVERTER: { feature: 'fileConversion', title: 'Media Converter' },
  TRANSCRIPT_GRAPHICS: { feature: 'creatorStudio', title: 'Cue Graphics' },
  SPATIAL_MIXER:   { feature: 'creatorStudio', title: 'Spatial Mixer' },
  CHORA_MIXER:     { feature: 'creatorStudio', title: 'Chora Studio Mixer' },
  LD_MODE:         { feature: 'creatorStudio', title: 'LD' },
  PLAJAH_BUILD:    { feature: 'creatorStudio', title: 'Plajah Build' },
  PLAJAH_FORGE:    { feature: 'creatorStudio', title: 'Plajah Forge' },
  PLAJAH_DRIVE:    { feature: 'upload',         title: 'Drive' },
  TELEPROMPTER:    { feature: 'documentEditing', title: 'Teleprompter' },
  ARTICLE_EDITOR:  { feature: 'documentEditing', title: 'The editor' },
  CREATOR:         { feature: 'upload',         title: 'Uploading' },
  UPLOAD:          { feature: 'upload',         title: 'Uploading' },
};

const AppsView = retryLazy(() => import('./components/AppsView'));
const GamesTvView = retryLazy(() => import('./components/tv/GamesTvView'));
const CrossoverView = retryLazy(() => import('./components/CrossoverView'));
const PhoneHub = retryLazy(() => import('./components/phone/PhoneHub'));
const PlajahPixelsView = retryLazy(() => import('./components/PlajahPixelsView'));
const LightingDesigner = retryLazy(() => import('./components/LightingDesigner'));
const PlajahBuildHub = retryLazy(() => import('./components/build/PlajahBuildHub'));
const PlajahForgeView = retryLazy(() => import('./components/forge/PlajahForgeView'));
const PlajahDriveView = retryLazy(() => import('./components/drive/PlajahDriveView'));
const PlanView = retryLazy(() => import('./components/plan/PlanView'));
// Plan everywhere: the scout sets up the work calendar events/meetings imply; the companion rides on each app.
const PlanScoutHost = retryLazy(() => import('./components/plan/PlanScoutHost'));
const PlanCompanionHost = retryLazy(() => import('./components/plan/PlanCompanion').then(m => ({ default: m.PlanCompanionHost })));
const TeleprompterApp = retryLazy(() => import('./components/teleprompter/TeleprompterApp'));
const SpatialMixer = retryLazy(() => import('./components/spatialMixer/SpatialMixer'));
const ChoraStudioMixer = retryLazy(() => import('./components/chora/ChoraStudioMixer'));
const MediaConverter = retryLazy(() => import('./components/MediaConverter'));
const TranscriptGraphicsStudio = retryLazy(() => import('./components/transcriptGraphics/TranscriptGraphicsStudio'));
const MelosBeatsRoom = retryLazy(() => import('./components/melos/beats/BeatsRoom'));
const DJConsoleView = retryLazy(() => import('./components/DJModeView'));
const DjOutputWindow = retryLazy(() => import('./components/dj/DjOutputWindow'));
const SmartDirectorView = retryLazy(() => import('./components/SmartDirectorView'));
const ComicMangaMuseum = retryLazy(() => import('./components/ComicMangaMuseum'));
const AudiusArtistPage = retryLazy(() => import('./components/AudiusArtistPage'));
const BrandActivationPanel = retryLazy(() => import('./components/BrandActivationPanel'));
const LicenseRequestsInbox = retryLazy(() => import('./components/LicenseRequestsInbox'));
const LicenseForFilmModal = retryLazy(() => import('./components/LicenseForFilmModal'));
import { acceptNibbleInvite, pendingNibbleCode } from './services/nibbleInvites';
const BibleExperience = retryLazy(() => import('./components/BibleExperience'));
const SacredLibraryHub = retryLazy(() => import('./components/SacredLibraryHub'));
const AmboPresenter = retryLazy(() => import('./components/scripture/AmboPresenter'));
const AmboProPresenter = retryLazy(() => import('./components/scripture/AmboProPresenter'));
const FollowAlongView = retryLazy(() => import('./components/scripture/FollowAlongView'));
const MeetingJoinPage = retryLazy(() => import('./components/meetings/MeetingJoinPage'));
const AmboOutputWindow = retryLazy(() => import('./components/scripture/AmboOutputWindow'));
const AmboOperatorWindow = retryLazy(() => import('./components/scripture/AmboOperatorWindow'));
const TelehealthJoinPage = retryLazy(() => import('./components/clinic/TelehealthJoinPage'));
const ShowViewerPage = retryLazy(() => import('./components/photo/show/ShowViewerPage'));
import { parseShowLink } from './services/slideshow/showPosts';
const TelaSignPage = retryLazy(() => import('./components/tela/sign/TelaSignPage'));
const OnCallPage = retryLazy(() => import('./components/broadcast/OnCallPage'));
const TelaSharedViewer = retryLazy(() => import('./components/tela/share/TelaSharedViewer'));
const AmboPartyEventReceiver = retryLazy(() => import('./components/scripture/AmboPartyEventReceiver'));
import { registerEventDevice } from './services/ambo/amboPartyEventService';
import PartyToastHost from './components/party/PartyToastHost';

const AriaEventBridge: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  useEffect(() => {
    const handler = () => onOpen();
    window.addEventListener('OPEN_ARIA', handler as EventListener);
    return () => window.removeEventListener('OPEN_ARIA', handler as EventListener);
  }, [onOpen]);
  return null;
};
const PersistentChatDrawer = retryLazy(() => import('./components/PersistentChatDrawer'));
const CitrusWaterDrops = retryLazy(() => import('./components/CitrusWaterDrops'));
const DiscussionView = retryLazy(() => import('./components/DiscussionView'));
const DebateView     = retryLazy(() => import('./components/DebateView'));
// Event-driven overlay controllers — lazy so their modals (html2canvas, notation, debate) stay
// out of the boot chunk. They mount (and start listening) as soon as their chunk lands.
const ChallengeVsController = retryLazy(() => import('./components/ChallengeVsScreen').then(m => ({ default: m.ChallengeVsController })));
const TrackBreakdownController = retryLazy(() => import('./components/TrackBreakdownModal').then(m => ({ default: m.TrackBreakdownController })));
const LoreaScoresController = retryLazy(() => import('./components/LoreaScoresModal').then(m => ({ default: m.LoreaScoresController })));
import { initLoreaScoreListener } from './services/loreaScoreService';
import { fetchAudiusArtistById, fetchAudiusPlaylistTracks, audiusAlbumToNativeAlbum, type AudiusArtist } from './services/audiusService';
import { completeAudiusRedirect } from './services/audiusAuth';
const BusinessDashboard = retryLazy(() => import('./components/BusinessDashboard'));
const PlajahBusinessHub = retryLazy(() => import('./components/PlajahBusinessHub'));
const BusinessSimView = retryLazy(() => import('./components/bizsim/BusinessSimView'));
const PraxisView = retryLazy(() => import('./components/praxis/PraxisView'));
const TerraHub = retryLazy(() => import('./components/terra/TerraHub'));
const TerraExplorer = retryLazy(() => import('./components/terra/TerraExplorer'));
const PropertyPassport = retryLazy(() => import('./components/terra/PropertyPassport'));
const ParcelStudio = retryLazy(() => import('./components/terra/ParcelStudio'));
const SiteScout = retryLazy(() => import('./components/terra/SiteScout'));
const LawLibrary = retryLazy(() => import('./components/terra/LawLibrary'));
const ListingFilm = retryLazy(() => import('./components/terra/ListingFilm'));
const TerraFeed = retryLazy(() => import('./components/terra/TerraFeed'));
const TerraListings = retryLazy(() => import('./components/terra/ListingsManager'));
const TerraLawLibrary = retryLazy(() => import('./components/terra/TerraLawLibrary'));
const CivicDesk = retryLazy(() => import('./components/terra/civic/CivicDesk'));
const AdPackageManager = retryLazy(() => import('./components/AdPackageManager'));
const ArtistProjectManager = retryLazy(() => import('./components/ArtistProjectManager'));
const ChoraArtistManager = retryLazy(() => import('./components/ChoraArtistManager'));
const ChoraArtistPage = retryLazy(() => import('./components/ChoraArtistPage'));
const BackShowPage = retryLazy(() => import('./components/chora/BackThisShow').then(m => ({ default: m.BackShowPage })));
const PersonalArtistPage = retryLazy(() => import('./components/PersonalArtistPage'));
const MelosWorkspace = retryLazy(() => import('./components/melos/MelosWorkspace'));
const CareerImportStudio = retryLazy(() => import('./components/CareerImportStudio'));
const StudioView = retryLazy(() => import('./components/ManagerSuite/StudioView'));
const MarketingKit = retryLazy(() => import('./components/MarketingKit'));
const Fabula = retryLazy(() => import('./components/Fabula/Fabula'));
const ArtistBoards = retryLazy(() => import('./components/ArtistBoards'));
const EventProductionStudio = retryLazy(() => import('./components/EventProductionStudio'));
const FloorPlanBuilder = retryLazy(() => import('./components/floorPlan/FloorPlanBuilder'));
const VespersRecap = retryLazy(() => import('./components/scripture/VespersRecap'));
const EventWorkspaceView = retryLazy(() => import('./components/eventWorkspace/EventWorkspaceView'));
const TicketDesigner = retryLazy(() => import('./components/TicketDesigner'));
const LiveEventsGallery = retryLazy(() => import('./components/LiveEventsGallery'));
const EventsHome = retryLazy(() => import('./components/events/EventsHome'));
const EviteStudio = retryLazy(() => import('./components/evite/EviteStudio'));
const PlajahPlusBanner = retryLazy(() => import('./components/PlajahPlusBanner'));
const PlajahPlusLandingModal = retryLazy(() => import('./components/PlajahPlusLanding'));
const AlbumAdBillboard = retryLazy(() => import('./components/AlbumAdBillboard'));
const AdBillboardRenderer = retryLazy(() => import('./components/AdBillboardRenderer'));
const RelloView = retryLazy(() => import('./components/RelloView'));

import { useGlobalPlayer, useGlobalPlayerState, useGlobalPlayerProgress } from './contexts/GlobalPlayerContext';
import PromoBillboard from './components/ads/PromoBillboard';
import { reportAdEvent } from './services/adEvents';
import OnAirBillboard from './components/ads/OnAirBillboard';
import { panelPromos } from './services/promos/platformPromos';
import NetworkAdSlot from './components/ads/NetworkAdSlot';
import GameRailCard, { railGames, requestPlayGame } from './components/ads/GameRailCard';
import { useNetworkAds, setAdAudience } from './services/ads/useNetworkAds';
import { adAudienceFor, interleaveNetworkSlots, railUnitFor } from './services/ads/networkAds';

type AdSlot =
  | { kind: 'plus' }
  /** The third-party share: a Google Ad Manager ad, or a Plajah promo when Google has nothing. */
  | { kind: 'network'; n: number }
  | { kind: 'profile'; profile: import('./types').UserProfile }
  | { kind: 'album'; album: import('./types').Album; profile: import('./types').UserProfile }
  | { kind: 'custom_ad'; ad: import('./types').UserAd; profile: import('./types').UserProfile }
  | { kind: 'product'; product: import('./data/demoShowcase').DemoProduct }
  | { kind: 'store'; product: import('./types').StoreProduct }
  | { kind: 'promo'; promo: import('./services/promos/platformPromos').PlajahPromo }
  /** One Plajah game (early-development warning + Play now). */
  | { kind: 'game'; game: import('./data/plajahGamesCatalog').PlajahGameEntry }
  | { kind: 'onair'; focus: 'show' | string }
  | { kind: 'live'; profile: import('./types').UserProfile };

/** What to call a slot in the ad-event log (services/adEvents → admin Ad Platform). */
const adSlotIdentity = (s: AdSlot): { id: string; kind: import('./services/adEvents').AdSourceKind } => {
  switch (s.kind) {
    case 'custom_ad': return { id: s.ad.id, kind: 'userAd' };
    case 'album': return { id: s.album.id, kind: 'album' };
    case 'promo': return { id: s.promo.id, kind: 'promo' };
    case 'game': return { id: `game-${s.game.id}`, kind: 'promo' };
    case 'onair': return { id: `onair-${s.focus}`, kind: 'onair' };
    case 'store': return { id: (s.product as any).id || 'store', kind: 'store' };
    case 'product': return { id: (s.product as any).id || 'product', kind: 'product' };
    case 'live': return { id: `live-${s.profile.uid}`, kind: 'live' };
    case 'profile': return { id: `profile-${s.profile.uid}`, kind: 'profile' };
    // Google's own impressions are logged by NetworkAdSlot; a click here can only be on the Plajah fallback.
    case 'network': return { id: 'network-fallback', kind: 'promo' };
    default: return { id: 'plajah-plus', kind: 'plus' };
  }
};

/** Mounts once per slot shown (the slot's motion.div is keyed per rotation), so one mount = one impression. */
const AdBeacon: React.FC<{ slot: AdSlot }> = ({ slot }) => {
  useEffect(() => {
    if (slot.kind === 'network') return; // NetworkAdSlot reports a filled Google ad itself
    const { id, kind } = adSlotIdentity(slot);
    reportAdEvent(id, 'impression', kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
};

const AD_DURATION: Record<AdSlot['kind'], number> = {
  promo:     30000,
  game:      20000,
  onair:     20000,
  plus:      25000,
  profile:   15000,
  album:     45000,
  custom_ad: 30000,
  product:   20000,
  store:     20000,
  live:      30000,
  network:   30000,
};

// ~14-frame crossfade at 60 fps ≈ 233 ms
const AD_CROSSFADE_MS = 233;
/** Views where the side ad rail retracts on every platform: viewing surfaces (Live TV+, players)
 *  and creative tools. Browse pages — feeds, Chora, Reello, Taleo, Lorea — keep it. */
const AD_RAIL_QUIET_VIEWS = new Set<string>([
  // Watching
  'LIVE_HUB', 'LIVE_TV', 'PLAYER', 'MOVIE_UX', 'GAME_PLAYER', 'APP_PLAYER', 'MIX_PLAYER', 'SHOW_MODE', 'PPV_EVENTS', 'PODCAST_LISTEN', 'BOOK_READER', 'ISSUE_READER',
  // Making
  'CREATOR', 'AMBO', 'AMBO_PRO', 'PLAJAH_PIXELS', 'TELA', 'TELA_EMBED_DEMO', 'MELOS', 'MELOS_BEATS', 'SPATIAL_MIXER', 'CHORA_MIXER', 'DJ_CONSOLE',
  'EVENT_PRODUCTION_STUDIO', 'TICKET_DESIGNER', 'EVITE_STUDIO', 'PODCAST_STUDIO', 'CROSSOVER', 'MEDIA_ROUTER', 'MEDIA_CONVERTER', 'TRANSCRIPT_GRAPHICS', 'TERRA_STUDIO',
  'TELEPROMPTER', 'SMART_DIRECTOR', 'TV_STUDIO', 'PLAJAH_STUDIO', 'FABULA', 'SCRIPT_STUDIO', 'BOOK_STUDIO', 'AUDIO_BOOK_STUDIO', 'PUBLICATION_STUDIO',
  'PITCH_DECK_STUDIO', 'AVATAR_STUDIO', 'ARTICLE_EDITOR', 'GALLERY_EDIT', 'PLAJAH_BUILD', 'PLAJAH_FORGE', 'LIVE_FX_LAB', 'LD_MODE', 'VIDEO_MANAGER', 'WORLD_MANAGER',
]);

/** Views handleGlobalNavigate may open directly (no params/setup). Deliberately a list, not a
 *  catch-all: some callers pass targets that aren't views (e.g. 'QUEUE'), which must stay no-ops. */
const PLAIN_NAV_VIEWS: ReadonlySet<string> = new Set([
  'FEED', 'MUSIC', 'BOOKS', 'TELA', 'CLASSROOMS', 'PLAJAH_SPORTS', 'GAMES', 'MELOS', 'MOVIES_TV', 'VIDEOS',
  'CLUBS', 'LIVE_HUB',
]);

// Left nav pillar: hover-open, auto-close (see isSidebarPinned in App).
const SIDEBAR_PINNED_KEY = 'plajah_sidebar_pinned_v1';
/** Close after this long with no pointer activity inside the open pillar. */
const SIDEBAR_IDLE_CLOSE_MS = 8000;
/** Close this long after the pointer leaves the pillar. */
const SIDEBAR_LEAVE_CLOSE_MS = 1500;
/** With the pillar collapsed, the floating mini player hides this long after playback stops. */
const NANO_IDLE_HIDE_MS = 5000;

// Theme base backgrounds — matched to index.css per-theme gradients.
// Rendered as inline styles so they are immune to CSS cascade / Tailwind layer conflicts.
const THEME_BG: Record<string, string> = {
  PLAJAH: [
    'radial-gradient(ellipse 90% 70% at 15% 10%, rgba(107,0,153,0.85) 0%, transparent 55%)',
    'radial-gradient(ellipse 70% 60% at 85% 85%, rgba(212,0,85,0.70) 0%, transparent 55%)',
    'radial-gradient(ellipse 55% 45% at 55% 45%, rgba(255,140,0,0.22) 0%, transparent 60%)',
    '#0d0015',
  ].join(','),
  DARK: [
    'radial-gradient(ellipse 80% 60% at 20% 10%, rgba(255,140,0,0.12) 0%, transparent 65%)',
    'radial-gradient(ellipse 60% 50% at 80% 90%, rgba(107,0,153,0.12) 0%, transparent 65%)',
    '#020202',
  ].join(','),
  LIGHT: [
    'radial-gradient(ellipse 80% 60% at 25% 15%, rgba(147,197,253,0.42) 0%, transparent 65%)',
    'radial-gradient(ellipse 60% 50% at 75% 80%, rgba(253,186,234,0.40) 0%, transparent 65%)',
    'radial-gradient(ellipse 50% 40% at 55% 45%, rgba(221,214,254,0.30) 0%, transparent 60%)',
    '#dde3ea',
  ].join(','),
  PASTEL: '#fdf6e3',
  BIG_SCREEN: '#00050a',
  PHONE: '#000000',
  ETHEREAL: [
    'radial-gradient(ellipse 75% 65% at 30% 20%, rgba(208,188,255,0.55) 0%, transparent 55%)',
    'radial-gradient(ellipse 65% 55% at 70% 75%, rgba(0,218,243,0.35) 0%, transparent 55%)',
    'radial-gradient(ellipse 55% 45% at 50% 50%, rgba(255,182,141,0.20) 0%, transparent 60%)',
    '#0f0f10',
  ].join(','),
  NEBULA: [
    'radial-gradient(ellipse 85% 65% at 35% 25%, rgba(99,102,241,0.65) 0%, transparent 55%)',
    'radial-gradient(ellipse 65% 60% at 70% 75%, rgba(139,92,246,0.50) 0%, transparent 55%)',
    'radial-gradient(ellipse 55% 45% at 55% 50%, rgba(34,211,238,0.25) 0%, transparent 60%)',
    '#050510',
  ].join(','),
  CITRUS: [
    'radial-gradient(ellipse 75% 65% at 80% 15%, rgba(255,100,0,0.80) 0%, transparent 55%)',
    'radial-gradient(ellipse 65% 60% at 15% 80%, rgba(200,40,0,0.60) 0%, transparent 55%)',
    'radial-gradient(ellipse 55% 45% at 50% 50%, rgba(255,170,0,0.25) 0%, transparent 60%)',
    '#080200',
  ].join(','),
};
import { parseShowMode, type ShowMode } from './services/deepLinkService';
import { resolveSharedMusic, loadBuiltInPlaylist } from './services/chora/playlistShare';
import { loadOwnedMusic, MUSIC_LOCKED_EVENT } from './services/musicAccess';
import { PENDING_GIFT_KEY } from './services/stripeService';
import type { ReturnInfo } from './components/SupportReturnModal';
import { auth, fetchProjectFromCloud, fetchPlaylistsByIds, fetchAllPublicAlbums, deleteCloudAlbum, checkCloudConnection, loginWithGoogle, loginWithTwitter, logout, onAuthUpdate, seedMockUsers, seedPublicDomainBooks, createChatRoom, updateGamePlayCount, fetchUserProfile, listenToUserProfile, listenToMyPayItForwardWins, simulateDailySelection, createDemoArticle, updateOnboardingStatus, updateTooltipSettings, updateUserProfile, createIPWorld, updateIPWorld, seedDemoWorlds, fetchThemePresetById, fetchFeaturedProfiles, fetchLatestAlbumForUser, loadUserAd, fetchSystemSettingsConfig, allocateChannelNumber, fetchAllLiveFeeds } from './services/backendService';
import { initFeatureFlagListener } from './services/featureFlagService';
import { Anvil, HardDrive, Plus, Music2, Layers, Mic, Play, Pause, SkipBack, SkipForward, Maximize2, Trash2, User, Share2, Check, Box, Globe, ClipboardList, ShieldCheck, ShieldAlert, Shield, ShoppingBag, LogOut, LogIn, Search, Rss, Sun, Moon, Palette, Radio, Sparkles, Database, Tv, Gamepad2, MessageSquare, MessageCircle, GraduationCap, Ticket, Video as VideoIcon, BookOpen, ChevronLeft, ChevronRight, Camera, Settings, Heart, Pen, Newspaper, Megaphone, HelpCircle, ChevronDown, ChevronUp, Home, Film, Users, AppWindow, Mail, X as XIcon, Upload, Zap, Monitor, Briefcase, TrendingUp, FlaskConical, Clapperboard, AlignJustify, Pin, Activity, Repeat, Repeat1, Volume2, VolumeX, Headphones, RotateCcw, Bell, Compass, Landmark, Library, Cctv, Bug, AlertTriangle, MapPin, Cross, MonitorPlay, Factory, Phone as PhoneIcon } from 'lucide-react';
import ErrorBoundary from './components/ErrorBoundary';

class ErrorBlock extends React.Component<{ componentName: string, children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: any, info: any) {
    console.error(`Error in ${this.props.componentName}:`, error, info);
  }
  render() {
    if (this.state.hasError) return (
      <div className="text-red-500 p-8 z-50 relative bg-black/80">
        Error in {this.props.componentName}
        <button onClick={() => this.setState({ hasError: false })} className="ml-4 text-small-orange uppercase font-black text-xs tracking-widest">Try again</button>
      </div>
    );
    return this.props.children;
  }
}

import { User as FirebaseUser } from 'firebase/auth';
import PayItForwardModal from './components/PayItForwardModal';
import PayItForwardNotification from './components/PayItForwardNotification';
const LiveFeedPlayer = retryLazy(() => import('./components/LiveFeedPlayer')); // pulls MobileLiveStreamer + emotes/lenses
const OnboardingTour = retryLazy(() => import('./components/OnboardingTour'));
import Tooltip from './components/Tooltip';
import { UserProfile, PayItForwardWinner, Article, PitchDeck, ExperienceMode } from './types';
import { UploadProvider } from './contexts/UploadContext';
import { AchievementProvider } from './contexts/AchievementContext';
import { PointsProvider } from './contexts/PointsContext';
import { BadgeProvider } from './contexts/BadgeContext';
import { NotificationProvider, useNotifications } from './contexts/NotificationContext';
import { NetworkMonitorProvider } from './contexts/NetworkMonitorContext';
import { levelLabel as networkLevelLabel, type DegradationEvent as NetworkDegradationEvent } from './services/networkDiagnostics';
import { SpatialProvider } from './contexts/SpatialContext';
import { FediverseProvider } from './contexts/FediverseContext';
import NotificationCenter from './components/NotificationCenter';
import { isFeedLive } from './services/liveFeedLiveness';
import MediaRepairApprovals from './components/MediaRepairApprovals';
import AchievementListView from './components/AchievementListView';
import UploadManager from './components/UploadManager';
import ReelloUploadDock, { openReelloUploader } from './components/reello/upload/ReelloUploadDock';
import BackToSocial from './components/feed/BackToSocial';
import { OPEN_EXPERIENCE_EVENT } from './services/social/launch';
import GenCloudDock from './components/genCloud/GenCloudDock';
// Plajah Make (docs/plajah-make.md): one generation engine every room opens with openMake(). Lazy: off the main bundle.
const AppMakeDock = retryLazy(() => import('./components/make/appMake'));
import LessonLibraryOverlay from './components/library/LessonLibraryOverlay';
import { PublishQueueProvider } from './contexts/PublishQueueContext';
import PublishTray from './components/PublishTray';
import { CallProvider } from './contexts/CallContext';
import { ActiveIdentityProvider } from './contexts/ActiveIdentityContext';
import ProjectTray from './components/ProjectTray';

import SpatialToggle from './components/SpatialToggle';
import NativeShellSwitch from './components/NativeShellSwitch';
import { nativeShellAvailable } from './services/nativeShell';
import SpatialImage from './components/SpatialImage';
import { useSpatial } from './contexts/SpatialContext';
import ArchiveItemCard from './components/ArchiveItemCard';
// Lazy: archiveContentService + its interview/speech data tables (~240 KB) ride along.
const GlobalArchiveHero = retryLazy(() => import('./components/GlobalArchiveHero'));
const ArchiveRails = retryLazy(() => import('./components/GlobalArchiveHero').then(m => ({ default: m.ArchiveRails })));
import ArchiveTabRow, { type ArchiveTabId } from './components/ArchiveTabRow';
import LiveHubShowcase from './components/dashboard/LiveHubShowcase';

import SpatialUIRoot from './components/SpatialUIRoot';
import SidebarSearch from './components/SidebarSearch';
import OrgSidebarLayoutBanner from './components/OrgSidebarLayoutBanner';
import { useActiveOrgSidebar, useOrgSidebarChoice, resolveOrgHiddenSections, SIDEBAR_SECTION_IDS } from './services/orgSidebarLayout';
import { resolveNavScope, scopeAllowedNav, starterDay, orgAdsOnly, useScopeTick, requestOrgPage, setShellLeftRail, ORG_PINNED_NAV, type NavScope } from './services/experienceScope';
import { isElevateOrg as isElevateOrgType } from './services/elevateTemplates';
import { ElevateScopePillar, ScopeFooter } from './components/elevate/ElevateScopePillar';
import { useMyElevateOrgs, pickHomeOrg, takePendingOrg, rememberRosterOrgs } from './services/elevateHome';
import { ensureMyPlajahId } from './services/plajahIdClient';
const SmartGuide = retryLazy(() => import('./components/SmartGuide'));
import AccountSwitcher, { HotSwitchOverlay, LinkedAccount } from './components/AccountSwitcher';
import { loadRoster, upsertAccount } from './services/accountRoster';
import { buildShareUrl } from './services/deepLinkService';
import ServiceShareChip from './components/ServiceShareChip';
import StartRoomModal from './components/StartRoomModal';
import WalkieStandby from './components/WalkieStandby';
import { initPodcastLibrarySync } from './services/podcastLibraryService';
import { saveStudioEpisode } from './services/podcastStudio/studioService';
import { installGlobalErrorReporting } from './services/errorReporting';
import { installSessionTrace, traceView } from './services/sessionTrace';
import { installHealthMonitor } from './services/healthMonitor';
import { useHardwareBack } from './hooks/useHardwareBack';
import { useNavLayout } from './hooks/useNavLayout';
import { useShellNext } from './hooks/useShellNext';
import CommandSplitNav, { NAV_SECTIONS } from './components/CommandSplitNav';
import CommandSplitBar from './components/CommandSplitBar';
import CommandPlayer from './components/CommandPlayer';
import { ChoraNavBar, NavLayoutSwitcher, type NavPage } from './components/ChoraCompactNav';
const DesktopGlobalToolbar = retryLazy(() => import('./components/DesktopGlobalToolbar'));
import { onNativeMessage, requestWindowState, toggleNativeFullscreen } from './services/windowsBridgeService';
import { isTelecomAvailable, getTelecomStatus } from './services/phone/telecom';
import { CANVAS_BRAND } from './services/tela/telaBrand';

const App: React.FC = () => {
  // Dedicated physical output window for secondary displays, video walls, and switcher feeds.
  // When ?amboOut is present, bypass the main application shell entirely and render the output window borderless.
  const amboOutId = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('amboOut') : null;
  // Extra operator console for the same Ambo project (?amboOp=1&role=lyrics|scripture|media|all).
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('amboOp')) {
    return (
      <Suspense fallback={<div className="fixed inset-0 bg-black" />}>
        <AmboOperatorWindow />
      </Suspense>
    );
  }
  if (amboOutId) {
    return (
      <Suspense fallback={<div className="fixed inset-0 bg-black flex items-center justify-center text-white/40 font-mono text-sm">Initializing Output Window...</div>}>
        <AmboOutputWindow outputId={amboOutId} />
      </Suspense>
    );
  }

  // Demo telehealth: the "patient" opens ?telehealth=<session> — a standalone join page, no app shell.
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('telehealth')) {
    return (
      <Suspense fallback={<div className="fixed inset-0 bg-[#07030d] flex items-center justify-center text-white/40 font-mono text-sm">Loading visit…</div>}>
        <TelehealthJoinPage />
      </Suspense>
    );
  }

  // A shared Themed Show (?show=<owner>/<id>[&mode=live]) — the full-page show viewer, no app shell,
  // no sign-in (services/slideshow/showPosts.ts, cloudShows.showLink). Only the owner/id form: a release
  // shared "in Show Mode" also uses ?show=<mode> (no slash) and keeps going to the album route below.
  if (typeof window !== 'undefined' && parseShowLink(window.location.search)) {
    return (
      <Suspense fallback={<div className="fixed inset-0 bg-black flex items-center justify-center text-white/40 font-mono text-sm">Loading the show…</div>}>
        <ShowViewerPage />
      </Suspense>
    );
  }

  // Tela Sign: a signer opens ?view=sign&env=…&s=…&t=… — a standalone signing page, no app shell.
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search);
    if (q.get('view') === 'sign' && q.get('env')) {
      return (
        <Suspense fallback={<div className="fixed inset-0 bg-[#0d0c13] flex items-center justify-center text-white/40 font-mono text-sm">Opening the document…</div>}>
          <TelaSignPage />
        </Suspense>
      );
    }
    // Alerts for whoever runs a channel: ?view=oncall&c=… from a notification or an invitation.
    if (q.get('view') === 'oncall' && q.get('c')) return <Suspense fallback={<div className="fixed inset-0 bg-[#0d0c13]" />}><OnCallPage /></Suspense>;
    // A shared Tela document (?view=tela&doc=…&mode=view|edit): the streamlined viewer, or full Tela for editors.
    if (q.get('view') === 'tela' && q.get('doc')) {
      return (
        <Suspense fallback={<div className="fixed inset-0 bg-[#0d0c13] flex items-center justify-center text-white/40 font-mono text-sm">Opening the document…</div>}>
          <TelaSharedViewer />
        </Suspense>
      );
    }
  }

  // Check for ?view=pitch-music|pitch-film|pitch-writer|research and ?room=<id> on load
  const searchParamsOnLoad = new URLSearchParams(window.location.search);
  const channelShareOnLoad = typeof window !== 'undefined' ? parseChannelShareParams(window.location.search, window.location.pathname) : null;
  const pitchParam = searchParamsOnLoad.get('view');
  const roomParam = searchParamsOnLoad.get('room');
  const callinParam = searchParamsOnLoad.get('callin');
  const listenParam = searchParamsOnLoad.get('listen');
  const taleoCollectionParam = searchParamsOnLoad.get('collection') || (searchParamsOnLoad.get('type') === 'taleo' ? (searchParamsOnLoad.get('id') || 'halloween') : null);
  if (taleoCollectionParam) {
    try {
      if (taleoCollectionParam.toLowerCase().includes('halloween')) {
        sessionStorage.setItem('plajah:taleo:initialSubView', 'HALLOWEEN');
      }
      const shelfOnLoad = searchParamsOnLoad.get('shelf');
      if (shelfOnLoad) {
        sessionStorage.setItem('plajah:taleo:initialShelf', shelfOnLoad);
      }
    } catch {}
  }
  const pitchInitialView: AppView =
    channelShareOnLoad            ? 'LIVE_HUB'           :
    // Game invite links (/play/CODE, ?join=CODE) open Games, which seats the friend at the table.
    (/^\/play\/[A-Za-z0-9]{6}\/?$/.test(window.location.pathname) || /^[A-Za-z0-9]{6}$/.test(searchParamsOnLoad.get('join') || '')) ? 'GAMES' :
    callinParam                   ? 'PODCAST_CALLIN'     :
    listenParam                   ? 'PODCAST_LISTEN'     :
    roomParam                     ? 'ROOM'               :
    (taleoCollectionParam && !searchParamsOnLoad.get('film')) ? 'MOVIES_TV' :
    (searchParamsOnLoad.get('atlas') !== null || pitchParam === 'atlas' || pitchParam === 'machine-atlas') ? 'MACHINE_ATLAS' :
    pitchParam === 'pitch-music'  ? 'PITCH_MUSIC'        :
    pitchParam === 'pitch-film'   ? 'PITCH_FILM'         :
    pitchParam === 'pitch-writer' ? 'PITCH_WRITER'       :
    pitchParam === 'store'        ? 'STORE_HUB'          :   // ?view=store&store=plans (plan checkout returns here)
    // research manifesto — admin only (kmoody2003@gmail.com or role=admin)
    pitchParam === 'research'     ? 'RESEARCH_MANIFESTO' :
    pitchParam === 'firstlight'   ? 'PROJECT_FIRSTLIGHT' :
    pitchParam === 'apps'         ? 'APPS'               :
    pitchParam === 'crossover'    ? 'CROSSOVER'          :
    pitchParam === 'terra'        ? 'TERRA'              :
    // ?view=law&law=<id> is a shared section from the full-text statute reader (TerraLawLibrary).
    (pitchParam === 'law' || searchParamsOnLoad.get('law') !== null) ? 'TERRA_STATUTES' :
    pitchParam === 'business'     ? 'PLAJAH_BUSINESS'    :
    pitchParam === 'elevate' || pitchParam === 'plajah-elevate' || searchParamsOnLoad.get('elevate') !== null ? 'PLAJAH_ELEVATE' :
    pitchParam === 'home'         ? 'PLAJAH_HOME'        :
    pitchParam === 'ora'          ? 'ORA'                :
    pitchParam === 'assignment'   ? 'STUDENT_ASSIGNMENT' :
    pitchParam === 'lesson'       ? 'STUDENT_LESSON'     :
    pitchParam === 'voca'         ? 'VOCA'               :
    pitchParam === 'homeroom'     ? 'STUDENT_HOME'       :
    pitchParam === 'fse' || pitchParam === 'experience' || pitchParam === 'plajah-fse' ? 'PLAJAH_FSE' :
    pitchParam === 'live-fx-lab' || pitchParam === 'livefx' ? 'LIVE_FX_LAB' :
    // Per-experience launcher icons (Android activity-alias / Windows Start tiles): ?view=chora etc.
    experienceView(pitchParam) ??
    (isWindowsApp() ? 'DASHBOARD' : 'LANDING');

  // Is the app being opened on a shared deep link? If so, a signed-out visitor must
  // NOT be bounced to LANDING — the deep-link handler owns the initial view.
  const hasDeepLink = (() => {
    if (channelShareOnLoad) return true;
    const sp = new URLSearchParams(window.location.search);
    if (['id', 'type', 'reello', 'video', 'v', 'org', 'elevate', 'debate', 'club', 'livestream', 'stream', 'room', 'callin', 'listen', 'invite', 'pitch', 'view', 'law', 'g', 'atlas', 'party', 'collection', 'film', 'channel', 'ch', 'plajahId', 'join'].some(k => sp.get(k))) return true;
    if (/^#g\//.test(window.location.hash)) return true;
    // /link (TV sign-in approval) must not bounce a signed-out visitor to LANDING — they may
    // need to sign in on the phone first and then approve, and losing the ?c= code mid-flow
    // means walking back to the television for a new one.
    if (window.location.pathname.startsWith('/link')) return true;
    return /^\/(profile|release|event|clubs|athlete|book|artist|reello|video|party|share|channel|ch|play)(\/|$)/.test(window.location.pathname);
  })();

  // A browser reload resumes the screen the person was on (see launchTarget.readResumeView);
  // a shared link and the Windows shell keep their own entry points.
  const resumedView = (pitchInitialView === 'LANDING' && !hasDeepLink && !getPlatformInfo().isTV && readResumeView()) || pitchInitialView;
  const initialView = (LEGACY_PERSONA_VIEW_ALIASES[resumedView as string] || resumedView) as AppView;
  const [view, setViewInternal] = useState<AppView>(initialView);
  const viewRef = useRef<AppView>(view);
  viewRef.current = view;
  const stageProductionLocked = useSyncExternalStore(stageProductionLock.subscribe, isStageProductionLocked);

  // Guard accidental tab close / page reload while Stage Production Lock is active.
  useEffect(() => {
    if (!stageProductionLocked || (view !== 'AMBO' && view !== 'AMBO_PRO')) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [stageProductionLocked, view]);
  // The auth listener is registered once; it reads the live view through this.
  const viewNowRef = useRef<AppView>(initialView);
  viewNowRef.current = view;
  // Shared links must never flash the globe launch page while the shared item is fetched.
  const [shareResolving, setShareResolving] = useState<boolean>(hasDeepLink && !channelShareOnLoad);
  const [telaRequestedDocId, setTelaRequestedDocId] = useState<string | null>(null);
  // Social's Create › New document opens Tela on a blank page; cleared once Tela is left.
  const [telaStartNew, setTelaStartNew] = useState(false);
  /** Where Tela was opened from (a class, the Education hub, My Desk): drives Tela's "Back to …" button. */
  const [telaReturnTo, setTelaReturnTo] = useState<{ label: string; programId?: string; view?: AppView } | null>(null);
  const [telaClasswork, setTelaClasswork] = useState<TelaClassworkContext | null>(null);
  // Which role the Demos corridor opened the tour at, so it skips its own role picker.
  const [demoRole, setDemoRole] = useState<'teacher' | 'parent' | 'student' | undefined>(undefined);
  // Academia Hub → open a Labs module directly (routes into ClassroomsView with the module preselected).
  const [academiaModule, setAcademiaModule] = useState<string | null>(null);
  // Academia Hub → "browse all / see all" opens the functional catalog grid (never loops to the landing).
  const [academiaBrowseGrid, setAcademiaBrowseGrid] = useState(false);
  // Admin kill-switch for the standalone Crossover converter (systemConfig/settings).
  const [crossoverSystemEnabled, setCrossoverSystemEnabled] = useState(true);
  useEffect(() => { fetchSystemSettingsConfig().then(c => setCrossoverSystemEnabled(c?.crossoverEnabled !== false)).catch(() => {}); }, []);
  const crossoverInNav = crossoverSystemEnabled;
  // Load platform feature flags (config/featureFlags) + live-update — without this,
  // isFeatureEnabled() always returns the built-in defaults (e.g. CONTENT_LICENSING off).
  useEffect(() => { const unsub = initFeatureFlagListener(); return () => unsub(); }, []);

  // Desktop window & fullscreen mode management
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => {
    if (typeof document !== 'undefined') return !!document.fullscreenElement;
    return false;
  });

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  useEffect(() => {
    if (!isWindowsApp()) return;
    const unsub = onNativeMessage((msg) => {
      if (msg.type === 'WINDOW_STATE_CHANGED' && typeof (msg as any).isFullscreen === 'boolean') {
        setIsFullscreen((msg as any).isFullscreen);
      }
    });
    requestWindowState();
    return () => { unsub(); };
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (isWindowsApp()) {
      toggleNativeFullscreen();
    } else if (typeof document !== 'undefined') {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleToggleFullscreen]);

  // Time authority. Measures this device's clock skew against the server and re-checks periodically
  // and on resume, so FAST playout, the EPG and every other scheduled feature agree on "now" even on
  // hardware with a badly drifted clock (common on cheap TVs). Never throws; worst case it no-ops and
  // the device clock is used as-is.
  useEffect(() => { try { return startClockAutoSync(); } catch { return undefined; } }, []);
  const [fanRoomMatchId, setFanRoomMatchId] = useState<string | undefined>(undefined);
  const [fanRoomMatch, setFanRoomMatch] = useState<any | null>(null);
  const [currentRoomId, setCurrentRoomId] = useState<string | undefined>(roomParam || undefined);
  const [callinShowId] = useState<string | undefined>(callinParam || undefined);
  const [listenShowId] = useState<string | undefined>(listenParam || undefined);
  const [showStartRoom, setShowStartRoom] = useState(false);
  const [showShuffle, setShowShuffle] = useState(false);
  // TV-app opening ident — a random Plajah bumper plays once per launch on TV APKs, replacing the
  // static splash. Only armed on TVs; resolves to done if the library has none.
  const [tvIntroDone, setTvIntroDone] = useState(() => !getPlatformInfo().isTV);
  // (The Taleo pre-roll ident moved into MovieUXView's Watch Now handler — it belongs in front
  // of the feature, not in front of the poster. This state tracked which title had cleared it
  // and was never reset on leaving MOVIE_UX, so A → B → A replayed the ident on every hop.)
  // In-session Kids Mode: when a parent switches into a child, the app behaves AS that
  // child (safe content + screen-time) without a separate login.
  const [activeChildProfile, setActiveChildProfile] = useState<UserProfile | null>(null);
  // Passage a scripture chip asked the reader to open at, as a refId ("45.8.28").
  const [bibleRefId, setBibleRefId] = useState<string | null>(null);
  // Kairos session a congregant is following (?follow=<id>, or the Elevate card).
  const [followSessionId, setFollowSessionId] = useState<string | null>(null);
  const [meetingJoinId, setMeetingJoinId] = useState<string | null>(null);
  // Vespers briefing being read (?recap=<id>, a push tap, or Ambo's "Service filed").
  const [vespersRecapId, setVespersRecapId] = useState<string | null>(null);
  // Plajah Gallery — the shareable photo experience currently open, plus its resolved photos
  // (photos are optional; GalleryView will resolve them from photoIds when absent).
  const [activeGallery, setActiveGallery] = useState<PhotoGallery | null>(null);
  const [activeGalleryPhotos, setActiveGalleryPhotos] = useState<Photo[] | undefined>(undefined);
  // Plajah Gallery editor (Phase 2) — the gallery being created/edited. `undefined` id ⇒ new.
  const [editingGalleryId, setEditingGalleryId] = useState<string | undefined>(undefined);

  // How many in-app history entries we've pushed since load (init does a replaceState,
  // not a push). Lets goBack() return to the ACTUAL previous screen via the browser
  // history, and fall back to the Dashboard only when there's no in-app screen behind us.
  const navDepthRef = useRef(0);
  const historyStackRef = useRef<AppView[]>([initialView]);

  // Back must never strand a signed-in person on the sign-in page. The first history entry
  // this app writes is LANDING (the replaceState at boot), so walking Back far enough always
  // pops back to it — even for someone who signed in ten screens ago. When that pop happens
  // we send them to their real home instead. Filled in below, once handleEnterApp's home
  // resolver exists; read by the popstate listener, which is registered before it.
  const landingEscapeRef = useRef<(() => void) | null>(null);

  const setView = useCallback((newView: AppView | ((prev: AppView) => AppView), path?: string) => {
    setViewInternal((prev) => {
      let nextView = typeof newView === 'function' ? newView(prev) : newView;
      // Older persona tabs / saved resume views named views that never rendered (a blank page).
      nextView = (LEGACY_PERSONA_VIEW_ALIASES[nextView as string] || nextView) as AppView;
      // Stage Production Lock choke point: prevents accidental click-away from Stage to any other
      // part of Plajah while output is active or manually locked.
      if (shouldBlockStageExit(String(prev), String(nextView), isStageProductionLocked())) {
        stageProductionLock.notifyBlockedNavigation(String(nextView));
        return prev;
      }
      // One choke point for the whole TV surface. A stray deep link, a recommendation card, a
      // notification tap — anything aimed at a destination a television doesn't serve lands on
      // the TV home instead of mounting a view the remote cannot drive. Doing it HERE rather
      // than at each call site is what makes the guarantee hold: there is no other way in.
      // TV_BLOCKED_VIEWS still handles the studios, which show an explanation rather than
      // silently redirecting, because the viewer asked for those by name.
      if (!isViewAllowedOnTv(nextView) && !TV_BLOCKED_VIEWS[nextView]) nextView = getTvHome() as AppView;
      if (prev !== nextView || path) {
        window.history.pushState({ view: nextView }, '', path || window.location.pathname);
        navDepthRef.current += 1;
        historyStackRef.current.push(nextView);
        rememberResumeView(nextView, !!auth.currentUser && !auth.currentUser.isAnonymous);
      }
      return nextView;
    });
  }, []);

  // Open a Plajah Gallery (the shareable photo experience) from anywhere. The Photos
  // surfaces (PhotoManager / GlobalPhotosView) build an ephemeral gallery with
  // galleryFromAlbum and dispatch this so the experience is testable before a full
  // creation editor exists. detail: { gallery: PhotoGallery, photos?: Photo[] }.
  const openGallery = useCallback((gallery: PhotoGallery, photos?: Photo[]) => {
    setActiveGallery(gallery);
    setActiveGalleryPhotos(photos);
    setView('GALLERY');
  }, [setView]);

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent)?.detail || {};
      if (d.gallery) openGallery(d.gallery as PhotoGallery, d.photos as Photo[] | undefined);
    };
    window.addEventListener('plajah:openGallery', h as EventListener);
    return () => window.removeEventListener('plajah:openGallery', h as EventListener);
  }, [openGallery]);

  // Open the Gallery editor (create when no id, edit when a galleryId is supplied). The
  // Photos surface (PhotoManager) dispatches this; mirrors the openGallery pattern above.
  const openGalleryEditor = useCallback((gid?: string) => {
    setEditingGalleryId(gid);
    setView('GALLERY_EDIT');
  }, [setView]);

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent)?.detail || {};
      openGalleryEditor(d.galleryId as string | undefined);
    };
    window.addEventListener('plajah:openGalleryEditor', h as EventListener);
    return () => window.removeEventListener('plajah:openGalleryEditor', h as EventListener);
  }, [openGalleryEditor]);

  // Open a Taleo curated collection (e.g. Plajah Horror Classics) from anywhere in the app (such as a shared PostCard in the Plajah feed).
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent)?.detail || {};
      const colId = String(d.id || 'halloween').toLowerCase();
      try {
        if (colId.includes('halloween')) {
          sessionStorage.setItem('plajah:taleo:initialSubView', 'HALLOWEEN');
        }
        if (d.shelf) {
          sessionStorage.setItem('plajah:taleo:initialShelf', String(d.shelf));
        }
      } catch {}
      setIsPublicView(true);
      setView('MOVIES_TV');
    };
    window.addEventListener('OPEN_TALEO_COLLECTION', h as EventListener);
    return () => window.removeEventListener('OPEN_TALEO_COLLECTION', h as EventListener);
  }, [setView]);

  // Deep link: ?g=<id> or #g/<id> → fetch the gallery and open it on load.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const hashMatch = window.location.hash.match(/^#g\/([^/?&]+)/);
    const gid = sp.get('g') || (hashMatch ? hashMatch[1] : null);
    if (!gid) return;
    let alive = true;
    fetchGallery(gid).then(g => { if (alive && g) openGallery(g); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open Tela (the unified document canvas) from anywhere; mirrors the
  // openGallery CustomEvent pattern above.
  useEffect(() => {
    const h = (event: Event) => {
      const detail = (event as CustomEvent)?.detail || {};
      setTelaRequestedDocId(detail.docId || null);
      setTelaStartNew(!!detail.newDoc && !detail.docId);
      const cw = detail.classwork as TelaClassworkContext | undefined;
      setTelaClasswork(cw || null);
      setTelaReturnTo(
        detail.returnTo
          ? { label: String(detail.returnTo.label || 'Back'), programId: detail.returnTo.programId, ...(typeof detail.returnTo.view === 'string' ? { view: detail.returnTo.view as AppView } : {}) }
          : cw
            ? { label: cw.programName || 'Christian Education', programId: cw.programId }
            : null
      );
      setView('TELA');
    };
    window.addEventListener('plajah:openTela', h as EventListener);
    return () => window.removeEventListener('plajah:openTela', h as EventListener);
  }, [setView]);

  // "Open in Plajah Files" (e.g. a Stage slide's right-click): the caller leaves the folder in
  // sessionStorage 'plajah:pending-files-target'; Files opens there.
  useEffect(() => {
    const h = () => setView('PLAJAH_DRIVE');
    // A Drive share email links to ?drive=shared: open Files on "Shared with me".
    if (new URLSearchParams(window.location.search).get('drive') === 'shared') h();
    window.addEventListener('plajah:openFiles', h);
    return () => window.removeEventListener('plajah:openFiles', h);
  }, [setView]);

  // "Open Plan" from any tool (components/plan/planClient.ts openPlan()).
  useEffect(() => {
    const h = (e: Event) => {
      // { taskId } / { projectId } — PlanView opens straight to it (components/plan/PlanView.tsx)
      const d = (e as CustomEvent).detail;
      if (d && (d.taskId || d.projectId)) { try { sessionStorage.setItem('plajah:planFocus', JSON.stringify({ taskId: d.taskId ?? null, projectId: d.projectId ?? null })); } catch { /* private mode */ } }
      setView('PLAN');
    };
    window.addEventListener('plajah:openPlan', h);
    return () => window.removeEventListener('plajah:openPlan', h);
  }, [setView]);

  // Periodicals: the Publication Studio (student or pro tier) and the Lorea issue reader.
  const [publicationTier, setPublicationTier] = useState<'student' | 'pro'>('pro');
  const [publicationStart, setPublicationStart] = useState<{ kind?: string; name?: string; publicationId?: string; issueId?: string } | undefined>();
  const [publicationDesign, setPublicationDesign] = useState(false);
  const [podcastTitle, setPodcastTitle] = useState('');
  const [openIssueId, setOpenIssueId] = useState<string | null>(null);
  useEffect(() => {
    const openStudio = (e: Event) => { setPublicationTier((e as CustomEvent)?.detail?.tier === 'student' ? 'student' : 'pro'); setPublicationStart((e as CustomEvent)?.detail?.start); setView('PUBLICATION_STUDIO'); };
    const openIssue = (e: Event) => { const id = (e as CustomEvent)?.detail?.issueId; if (id) { setOpenIssueId(id); setView('ISSUE_READER'); } };
    // An outlet's website (components/journalist/PublicationPage.tsx), optionally with its designer open.
    const openOutlet = (e: Event) => { const d = (e as CustomEvent)?.detail; if (d?.publicationId) { setPublicationPageId(d.publicationId); setPublicationDesign(!!d.design); setView('PUBLICATION_PAGE'); } };
    // Content HQ "Start an article with it": opens the editor on an unsaved draft (cover photo already in place).
    const openArticleEditor = (e: Event) => { const a = (e as CustomEvent)?.detail?.article; setEditingArticle(a || null); setView('ARTICLE_EDITOR'); };
    window.addEventListener('plajah:openPublicationStudio', openStudio);
    window.addEventListener('plajah:openIssue', openIssue);
    window.addEventListener('plajah:openOutlet', openOutlet);
    window.addEventListener('plajah:openArticleEditor', openArticleEditor);
    return () => { window.removeEventListener('plajah:openPublicationStudio', openStudio); window.removeEventListener('plajah:openIssue', openIssue); window.removeEventListener('plajah:openOutlet', openOutlet); window.removeEventListener('plajah:openArticleEditor', openArticleEditor); };
  }, [setView]);

  // Floor Plan Builder from anywhere (event production, Elevate facilities, planner pack, Aria):
  // window.dispatchEvent(new CustomEvent('plajah:openFloorPlan', { detail: { brief?, templateKey?, start? } }))
  const [floorPlanCtx, setFloorPlanCtx] = useState<{ brief?: any; templateKey?: string; start?: string; back?: AppView } | null>(null);
  useEffect(() => {
    const h = (event: Event) => {
      const d = (event as CustomEvent)?.detail || {};
      setFloorPlanCtx({ brief: d.brief, templateKey: d.templateKey, start: d.start, back: d.back });
      setView('FLOOR_PLAN_BUILDER');
    };
    window.addEventListener('plajah:openFloorPlan', h as EventListener);
    return () => window.removeEventListener('plajah:openFloorPlan', h as EventListener);
  }, [setView]);

  // Event Workspace from anywhere: window.dispatchEvent(new CustomEvent('plajah:openEventWorkspace', { detail: { id?, seed?, back? } }))
  const [workspaceCtx, setWorkspaceCtx] = useState<{ id?: string; seed?: any; back?: AppView } | null>(null);
  useEffect(() => {
    const h = (event: Event) => {
      const d = (event as CustomEvent)?.detail || {};
      setWorkspaceCtx({ id: d.id, seed: d.seed, back: d.back });
      setView('EVENT_WORKSPACE');
    };
    window.addEventListener('plajah:openEventWorkspace', h as EventListener);
    return () => window.removeEventListener('plajah:openEventWorkspace', h as EventListener);
  }, [setView]);

  // Create an event from anywhere: profile, org, business, school, teacher (components/events/CreateEventButton.tsx)
  useEffect(() => {
    const h = (event: Event) => {
      const d = (event as CustomEvent)?.detail || {};
      setEviteCtx({ editId: d.editId, plateId: d.plateId, host: d.host });
      setView('EVITE_STUDIO');
    };
    window.addEventListener('plajah:createEvent', h as EventListener);
    return () => window.removeEventListener('plajah:createEvent', h as EventListener);
  }, [setView]);

  // Open Project Firstlight (admin-only 3D passing lab)
  useEffect(() => {
    const h = () => setView('PROJECT_FIRSTLIGHT');
    window.addEventListener('plajah:openFirstlight', h as EventListener);
    return () => window.removeEventListener('plajah:openFirstlight', h as EventListener);
  }, [setView]);

  // ── Windows Native Media File Launch Activation ─────────────────────────────
  const [activatedNativeFile, setActivatedNativeFile] = useState<WindowsPickedFile | null>(null);
  const [activatedNativeFolderFiles, setActivatedNativeFolderFiles] = useState<WindowsPickedFile[]>([]);
  const [photosInitialFile, setPhotosInitialFile] = useState<WindowsPickedFile | null>(null);
  const [photosFolderFiles, setPhotosFolderFiles] = useState<WindowsPickedFile[]>([]);
  // ── Dedicated Media Plajah Local Player Mode ────────────────────────────────
  const [isMediaPlajahMode, setIsMediaPlajahMode] = useState<boolean>(false);
  const [activeLocalMediaFile, setActiveLocalMediaFile] = useState<WindowsPickedFile | null>(null);
  const [localMediaFolderFiles, setLocalMediaFolderFiles] = useState<WindowsPickedFile[]>([]);
  // ── Unified Local Media & Quick-View Stage (Photos + Video + Audio + Docs) ─
  const [activatedStageItem, setActivatedStageItem] = useState<StageMediaItem | null>(null);
  const [activatedStagePlaylist, setActivatedStagePlaylist] = useState<StageMediaItem[]>([]);

  // "Learn more on Plajah" from the Tela template gallery → the Art Museum, with the
  // style remembered so the museum can focus its search on it.
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      try { sessionStorage.setItem('plajah_design_history_focus', JSON.stringify({ tag: d.tag, styleId: d.styleId, at: Date.now() })); } catch { /* private mode */ }
      setView('ART_GALLERY');
    };
    window.addEventListener('plajah:openDesignHistory', h as EventListener);
    return () => window.removeEventListener('plajah:openDesignHistory', h as EventListener);
  }, [setView]);

  // Open a Dossier (museum/biography experience) from anywhere.
  useEffect(() => {
    const h = (e: Event) => { requestDossier((e as CustomEvent)?.detail?.id); setView('DOSSIER'); };
    window.addEventListener('plajah:openDossier', h as EventListener);
    return () => window.removeEventListener('plajah:openDossier', h as EventListener);
  }, [setView]);

  // Open a Lorea craft exhibit (or the hall's lobby) from anywhere: nuggets, feed cards, posts.
  const [loreaExhibitNonce, setLoreaExhibitNonce] = useState(0);
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent)?.detail || {}; requestLoreaExhibit(d.id, d.roomId); setLoreaExhibitNonce(n => n + 1); setView('LOREA_EXHIBITS'); };
    window.addEventListener('plajah:openLoreaExhibit', h as EventListener);
    return () => window.removeEventListener('plajah:openLoreaExhibit', h as EventListener);
  }, [setView]);

  // Open Lorea Lexicon from anywhere: services/lexicon/client.ts openLexicon(word?, {lang?, tab?}).
  const [lexiconReq, setLexiconReq] = useState<{ word?: string; lang?: string; tab?: any; n: number }>({ n: 0 });
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent)?.detail || {}; setLexiconReq(r => ({ word: d.word, lang: d.lang, tab: d.tab, n: r.n + 1 })); setView('LOREA_LEXICON'); };
    window.addEventListener('plajah:openLexicon', h as EventListener);
    return () => window.removeEventListener('plajah:openLexicon', h as EventListener);
  }, [setView]);

  // Open Machine Soul (Detroit techno exhibition) from anywhere; detail.room e.g. 'tx-atkins'.
  const [technoRoom, setTechnoRoom] = useState<string | undefined>(undefined);
  useEffect(() => {
    const h = (e: Event) => { setTechnoRoom((e as CustomEvent)?.detail?.room); setView('TECHNO_EXHIBIT'); };
    window.addEventListener('plajah:openTechnoExhibit', h as EventListener);
    return () => window.removeEventListener('plajah:openTechnoExhibit', h as EventListener);
  }, [setView]);

  // Open Plajah Phone (Android default dialer/SMS) from anywhere, e.g. Chat's Texts tab.
  useEffect(() => {
    const h = () => setView('PHONE_HUB');
    window.addEventListener('plajah:openPhone', h as EventListener);
    return () => window.removeEventListener('plajah:openPhone', h as EventListener);
  }, [setView]);

  // Phone tile in the More drawer: only in the Android app, on a device that can place calls (has a SIM/radio).
  const [phoneTileOn, setPhoneTileOn] = useState(false);
  useEffect(() => {
    if (!isTelecomAvailable()) return;
    let alive = true;
    getTelecomStatus().then(s => { if (alive) setPhoneTileOn(!!s.hasTelephony); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Open the Tela reference-embed demo (P2b) from anywhere.
  useEffect(() => {
    const h = () => setView('TELA_EMBED_DEMO');
    window.addEventListener('plajah:openTelaEmbedDemo', h as EventListener);
    return () => window.removeEventListener('plajah:openTelaEmbedDemo', h as EventListener);
  }, [setView]);

  // Open a specific match's fan room from anywhere (live match cards dispatch this).
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent)?.detail || {}; setFanRoomMatchId(d.matchId); setFanRoomMatch(d.match || null); setView('MATCH_FAN_ROOMS'); };
    window.addEventListener('plajah:open-fanroom', h);
    return () => window.removeEventListener('plajah:open-fanroom', h);
  }, [setView]);

  // Enter Kids Mode for a child — the app then behaves as that child + lands on a safe home.
  useEffect(() => {
    const h = (e: Event) => { const child = (e as CustomEvent)?.detail?.child; if (child) { setActiveChildProfile(child); setView('STUDENT_HOME'); } };
    window.addEventListener('plajah:enter-kids', h);
    return () => window.removeEventListener('plajah:enter-kids', h);
  }, [setView]);

  // Live Rooms — open a room from anywhere (feed cards / shared links), or open the start composer.
  useEffect(() => {
    const open = (e: Event) => { const id = (e as CustomEvent)?.detail?.roomId; if (id) { setCurrentRoomId(id); setView('ROOM'); } };
    const start = () => setShowStartRoom(true);
    const shuffle = () => setShowShuffle(true);   // Shuffle: Omegle-style random 1:1 video (18+)
    window.addEventListener('plajah:open-room', open);
    window.addEventListener('plajah:start-room', start);
    window.addEventListener('plajah:open-shuffle', shuffle);
    return () => { window.removeEventListener('plajah:open-room', open); window.removeEventListener('plajah:start-room', start); window.removeEventListener('plajah:open-shuffle', shuffle); };
  }, [setView]);

  // Open the Chora podcast directory (from the profile "Following" library).
  useEffect(() => {
    const openPods = () => { setMusicInitialTab('PODCASTS'); setView('MUSIC'); };
    window.addEventListener('plajah:open-chora-podcasts', openPods);
    return () => window.removeEventListener('plajah:open-chora-podcasts', openPods);
  }, [setView]);

  // Open the Plajah+ billboard (from any upsell — e.g. Broadcast Out's gate).
  useEffect(() => {
    const openPlus = () => setShowPlajahPlusBillboard(true);
    window.addEventListener('plajah:open-plajah-plus', openPlus);
    return () => window.removeEventListener('plajah:open-plajah-plus', openPlus);
  }, []);

  // "Support with Plajah+" on a creator page or shop: the store's Plans tab with that creator picked
  // (services/payments/plusSupport.ts). The URL becomes the shareable store link too.
  useEffect(() => {
    const openSupport = (e: Event) => {
      const uid = String((e as CustomEvent).detail?.uid || '');
      if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) return;
      window.history.pushState(null, '', `/?view=store&store=plans&support=${encodeURIComponent(uid)}`);
      setView('STORE_HUB');
    };
    window.addEventListener('plajah:support-creator', openSupport);
    return () => window.removeEventListener('plajah:support-creator', openSupport);
  }, [setView]);

  // Open the Podcast Studio (from content-upload "Produce").
  useEffect(() => {
    const open = (e: Event) => { setPodcastTitle(String((e as CustomEvent)?.detail?.title ?? '').slice(0, 120)); setView('PODCAST_STUDIO'); };
    window.addEventListener('plajah:open-podcast-studio', open);
    return () => window.removeEventListener('plajah:open-podcast-studio', open);
  }, [setView]);

  // Open Live Translation (on-device dubbing).
  useEffect(() => {
    const open = () => setView('LIVE_TRANSLATION');
    window.addEventListener('plajah:open-live-translation', open);
    return () => window.removeEventListener('plajah:open-live-translation', open);
  }, [setView]);

  // Open Live Audio FX Audition Studio
  useEffect(() => {
    const open = () => setView('LIVE_FX_LAB');
    window.addEventListener('OPEN_LIVE_FX_LAB', open);
    window.addEventListener('plajah:open-live-fx-lab', open);
    return () => {
      window.removeEventListener('OPEN_LIVE_FX_LAB', open);
      window.removeEventListener('plajah:open-live-fx-lab', open);
    };
  }, [setView]);

  // A meeting past its room cap (components/meetings/MeetingRefusal) becomes a broadcast: open Go Live.
  useEffect(() => {
    const h = () => {
      if (!auth.currentUser || auth.currentUser.isAnonymous) { loginWithGoogle(); return; }
      (window as any).__reelloGoLivePending = true; setView('VIDEOS'); window.dispatchEvent(new CustomEvent('plajah:reelloGoLive'));
    };
    window.addEventListener('plajah:start-broadcast', h);
    return () => window.removeEventListener('plajah:start-broadcast', h);
  }, [setView]);

  // Jump to Live Feed from alerts, drawer, or notifications
  useEffect(() => {
    const handleWatchLive = (e: Event) => {
      const feed = (e as CustomEvent)?.detail;
      if (feed) {
        setActiveLiveFeed(feed as any);
      }
    };
    window.addEventListener('plajah:watch-live', handleWatchLive);
    return () => window.removeEventListener('plajah:watch-live', handleWatchLive);
  }, []);

  // Platform-wide error capture (uncaught errors + unhandled rejections → errorReports).
  useEffect(() => { installGlobalErrorReporting(); installSessionTrace(); installHealthMonitor(); }, []);
  // Android hardware back → go back a screen in-app instead of exiting the APK.
  useHardwareBack();
  useEffect(() => { traceView(view); }, [view]);

  useEffect(() => {
    // Replace current state so we can navigate back to initial view
    // Preserve query string and hash so deep-links (?type=album&id=xxx) survive replaceState
    window.history.replaceState({ view: initialView }, '', window.location.pathname + window.location.search + window.location.hash);

    const handlePopState = (event: PopStateEvent) => {
      // A store product page (components/store/ProductPage useProductRoute) owns its own ?product= entries.
      if ((event.state && event.state.productSheet) || (window as any).__plajahProductSheet) return;
      // Ignore in-page anchor clicks (#browse, #shelf, etc.) which fire popstate with event.state === null
      if (!event.state && window.location.hash && !/^#g\//.test(window.location.hash)) {
        return;
      }
      navDepthRef.current = Math.max(0, navDepthRef.current - 1);
      if (historyStackRef.current.length > 1) {
        historyStackRef.current.pop();
      }
      const targetView = (event.state && event.state.view) || historyStackRef.current[historyStackRef.current.length - 1];
      if (targetView) {
        if (shouldBlockStageExit(String(viewRef.current), String(targetView), isStageProductionLocked())) {
          window.history.pushState({ view: viewRef.current }, '', window.location.pathname + window.location.search + window.location.hash);
          historyStackRef.current.push(viewRef.current);
          navDepthRef.current += 1;
          stageProductionLock.notifyBlockedNavigation('Browser Back');
          return;
        }
        // LANDING is the bottom of the stack, not a screen a signed-in person can be "at".
        // Anonymous sessions (a podcast guest listener) are excluded on purpose: for them the
        // sign-in page is still a destination they may well want Back to reach.
        if (targetView === 'LANDING' && auth.currentUser && !auth.currentUser.isAnonymous && landingEscapeRef.current) {
          landingEscapeRef.current();
          return;
        }
        setViewInternal(targetView);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

const [archiveTab, setArchiveTab] = useState<'MUSIC' | 'VIDEO' | 'MOVIES_TV' | 'BOOK' | 'GAMES' | 'MY_ARCHIVE'>('MUSIC');
  // Live-now feeds for the archive hero (ticker, Live-channel panes) + the Live
  // tab badge. Subscribed only while the Global Archive is on screen
  // (live_feeds is world-readable).
  const [dashLiveFeeds, setDashLiveFeeds] = useState<any[]>([]);
  const liveCount = dashLiveFeeds.length;
  useEffect(() => {
    if (view !== 'DASHBOARD') return;
    const unsub = fetchAllLiveFeeds(feeds =>
      setDashLiveFeeds(feeds.filter(f => isFeedLive(f))));
    return () => unsub();
  }, [view]);
  // Floating tab dock — appears once the real archive tab row scrolls above the
  // viewport. Capture-phase window listener so it works no matter which inner
  // container actually scrolls (the app scrolls an inner div, not the window).
  const [showTabDock, setShowTabDock] = useState(false);
  const archiveTabsSentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (view !== 'DASHBOARD') { setShowTabDock(false); return; }
    let pending = 0;
    const check = () => {
      pending = 0;
      const el = archiveTabsSentinelRef.current;
      if (el) setShowTabDock(el.getBoundingClientRect().top < 0);
    };
    const onScroll = () => { if (!pending) pending = window.setTimeout(check, 80); };
    window.addEventListener('scroll', onScroll, true);
    check();
    return () => { window.removeEventListener('scroll', onScroll, true); if (pending) window.clearTimeout(pending); };
  }, [view]);
  // One click handler for both the inline tab row and the floating dock —
  // same semantics as the original inline row (navigate-vs-filter).
  const handleArchiveTabSelect = (tab: ArchiveTabId) => {
    if (tab === 'WORLDS') setView('WORLDS');
    else if (tab === 'CLUBS') setView('CLUBS');
    else if (tab === 'SOCIAL') setView('FEED');
    else if (tab === 'SPORTS') setView('PLAJAH_SPORTS');
    else if (tab === 'LIVE_HUB') setView('LIVE_HUB');
    else if (tab === 'GAMES') setView('GAMES');
    else if (tab === 'VIDEO') setView('VIDEOS');
    else if (tab === 'MOVIES_TV') setView('MOVIES_TV');
    else if (tab === 'BOOK') setView('BOOKS');
    else if (tab === 'MODULES') setView('CLASSROOMS');
    else if (tab === 'MY_ARCHIVE' && !user) loginWithGoogle();
    else setArchiveTab(tab as any);
  };
  const [musicInitialTab, setMusicInitialTab] = useState<'NEW' | 'FOR_YOU' | 'ARTISTS' | 'ALBUMS' | 'GENRES' | 'VAULT' | 'PODCASTS' | 'AUDIO_BOOKS' | 'MY_LIBRARY' | 'PLAYLISTS'>('NEW');
  // Declared before first use (lensProfile's dependency array reads it during render).
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  // Films held back until their rights are settled: only admins and accounts from before (data/heldFilms.ts).
  const heldFilmsShown = useHeldFilmsOpen();
  useEffect(() => watchHeldFilmAccess(), []);
  useEffect(() => heldFilmsProfile(userProfile), [userProfile]);
  // The profile the app behaves as — the active child overrides the logged-in parent.
  // Admin-only "experience as teacher / student / parent" lens: same account + real data, different role.
  const [roleLens, setRoleLensState] = useState<LensRole | null>(() => getRoleLens());
  useEffect(() => onRoleLensChange(setRoleLensState), []);
  const lensProfile = useMemo(() => applyRoleLens(userProfile, user, roleLens), [userProfile, user, roleLens]);
  const effectiveProfile = activeChildProfile || lensProfile;

  // Universal back: return to the previous screen via real browser history (so back
  // never jumps to a hardcoded destination). Falls back to a sensible view only when
  // there's nothing in-app behind us (e.g. a direct deep-link landing).
  const goBack = useCallback((fallback?: AppView) => {
    const defaultFallback: AppView = (isEducationAccount(effectiveProfile) || (effectiveProfile as any)?.accountType === 'PARENT')
      ? 'ACADEMIA_HOME'
      : 'DASHBOARD';

    if (navDepthRef.current > 0) {
      // Let the browser's popstate handler pop historyStackRef and update view once,
      // preventing a double-pop of historyStackRef.current.
      window.history.back();
    } else if (historyStackRef.current.length > 1) {
      historyStackRef.current.pop();
      const prevView = historyStackRef.current[historyStackRef.current.length - 1];
      setViewInternal(prevView);
    } else {
      setView(fallback || defaultFallback);
    }
  }, [setView, effectiveProfile]);
  const profileUnsubRef = useRef<(() => void) | null>(null);
  const [sortConfig, setSortConfig] = useState<{ key: 'createdAt' | 'title' | 'genre' | 'artist'; direction: 'asc' | 'desc' }>({ key: 'createdAt', direction: 'desc' });
  const [albums, setAlbums] = useState<Album[]>([]);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [pitchDeckInitialDeck, setPitchDeckInitialDeck] = useState<PitchDeck | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<any | null>(null);
  const [partyIdForPlayer, setPartyIdForPlayer] = useState<string | null>(null);
  const [videoQueue, setVideoQueue] = useState<any[]>([]);  // playlist autoplay queue
  const [countdownAlbumId, setCountdownAlbumId] = useState<string | null>(null);
  const [countdownInitialAlbum, setCountdownInitialAlbum] = useState<Album | null>(null);
  const [selectedMovieItem, setSelectedMovieItem] = useState<any | null>(null);
  const [partyIdForMovie, setPartyIdForMovie] = useState<string | null>(null);
  const [selectedBook, setSelectedBook] = useState<Album | null>(null);
  const [partyIdForReader, setPartyIdForReader] = useState<string | null>(null);
  const [partyIdForAlbum, setPartyIdForAlbum] = useState<string | null>(null);
  // Join a synchronized watch/read/listen party. ENTITLEMENT: the party doc only holds a content
  // reference — each guest resolves the playable item through THEIR OWN access (fetchProjectFromCloud /
  // fetchVideoById / fetchArchiveVideoById / fetchAlbumById honour the normal read rules). Nothing
  // playable is ever built from the party doc.
  // Used by the ?party= deep link and by in-app opens (openPartyInApp → OPEN_PARTY_EVENT).
  const openPartyByIdRef = useRef<(partyId: string) => Promise<void>>(async () => {});
  openPartyByIdRef.current = async (partyId: string) => {
    const [ps, m, toast, arch] = await Promise.all([
      import('./services/partyService'),
      import('./services/backendService'),
      import('./components/party/partyToast'),
      import('./services/archiveContentService').catch(() => null),
    ]);
    // Every joiner needs an identity (guest if signed out): viewer + presence docs are auth-gated,
    // so without one a link-joiner never appears in the party's listener/viewer count.
    await m.ensureGuestAuth().catch(() => null);
    const p = await ps.fetchParty(partyId).catch(() => null);
    if (!p) { toast.partyToast('That party link is no longer valid', 'warn'); return; }
    if (p.isActive === false) { toast.partyToast(`${p.hostName || 'The host'} already ended this party`, 'info'); return; }
    const noAccess = () => toast.partyToast(`“${p.content?.title || 'This title'}” isn't available on your account — it may need a purchase or subscription.`, 'warn');
    if (p.kind === 'WATCH') {
      const contentId = p.content?.id;
      if (!contentId) { noAccess(); return; }
      let movieOrAlbum: any = null;
      if (arch && contentId === arch.PUMPKIN_PATCH_HERO_ALBUM?.id) {
        const cloudProj = await m.fetchProjectFromCloud(contentId).catch(() => null);
        movieOrAlbum = cloudProj ? { ...arch.PUMPKIN_PATCH_HERO_ALBUM, ...cloudProj } : arch.PUMPKIN_PATCH_HERO_ALBUM;
      }
      if (!movieOrAlbum) {
        movieOrAlbum = await m.fetchProjectFromCloud(contentId).catch(() => null);
      }
      const vid: any = await m.fetchVideoById(contentId).catch(() => null);
      if (!movieOrAlbum && !vid && arch) {
        const rawArch = await arch.fetchArchiveVideoById(contentId).catch(() => null);
        if (rawArch) movieOrAlbum = arch.archiveVideoToAlbum(rawArch);
      }
      const resolvedItem = movieOrAlbum || vid;
      if (!resolvedItem) { noAccess(); return; }
      setIsPublicView(true);
      const isMovieParty =
        p.content?.type === 'MOVIE' ||
        !!movieOrAlbum ||
        (vid && (vid.category === 'MOVIE' || ['Movie', 'TV Series', 'Feature Film'].includes(vid.genre)));
      if (isMovieParty) {
        setPartyIdForMovie(partyId);
        setSelectedMovieItem(resolvedItem);
        setView('MOVIE_UX');
        document.title = `Watch Party · ${resolvedItem.title || p.content?.title || 'Cinema'} | Cinema`;
      } else {
        setPartyIdForPlayer(partyId);
        setSelectedVideo(vid || resolvedItem);
        setView('PLAYER');
        document.title = `Watch Party · ${(vid || resolvedItem).title || p.content?.title || 'Video'} | Plajah`;
      }
    } else if (p.kind === 'READ') {
      const book = await m.fetchAlbumById(p.content.id).catch(() => null);
      if (!book) { noAccess(); return; }
      setIsPublicView(true);
      setPartyIdForReader(partyId);
      setSelectedBook(book);
      setView('BOOK_READER');
      document.title = `Read-Along · ${book.title} | Plajah`;
    } else if (p.kind === 'LISTEN') {
      // A room can be on a release or a curated playlist (Plajah, Audius or built-in).
      const alb = await resolveSharedMusic(p.content.id, {
        fetchAlbum: m.fetchAlbumById,
        fetchPlaylist: async (id) => (await m.fetchPlaylistsByIds([id]))[0],
        resolveAudius: async (id) => (await import('./services/audiusService')).resolveAudiusShareId(id),
        builtIn: loadBuiltInPlaylist,
      });
      if (!alb) { noAccess(); return; }
      setIsPublicView(true);
      setPartyIdForAlbum(partyId);
      setSelectedAlbum(alb);
      setView('PLAYER');
      document.title = `Listening Party · ${alb.title} | Plajah`;
    }
  };
  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent).detail?.partyId;
      if (typeof id === 'string' && id) openPartyByIdRef.current(id).catch(() => {});
    };
    window.addEventListener('plajah:open-party', onOpen);
    return () => window.removeEventListener('plajah:open-party', onOpen);
  }, []);
  const [selectedScriptId, setSelectedScriptId] = useState<string | undefined>(undefined);
  // Open a Lorea screenplay from anywhere (Plan, Worlds…): { scriptId } — it opens in Tela's script mode.
  useEffect(() => {
    const h = (e: Event) => { const id = (e as CustomEvent<{ scriptId?: string }>).detail?.scriptId; setSelectedScriptId(id || undefined); setView('SCRIPT_STUDIO'); };
    window.addEventListener('plajah:openScript', h);
    return () => window.removeEventListener('plajah:openScript', h);
  }, [setView]);

  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [selectedPoolId, setSelectedPoolId] = useState<string | null>(null);
  const [selectedRadioArtistId, setSelectedRadioArtistId] = useState<string | undefined>(undefined);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [editingArticle, setEditingArticle] = useState<Article | null>(null);
  const [publicationPageId, setPublicationPageId] = useState<string>('');
  const [showCreator, setShowCreator] = useState(false);
  // True while a capture screen has handed keyboard focus up to the TV tab bar.
  // Owned by hooks/useTvShellFocus so every capture screen can hand the remote up without
  // each one having to be wired for it individually.
  const tvTabsFocused = useTvShellFocus();
  // TV overlays opened from the shell. The speaker picker only exists where the native Cast
  // route plugin does (the Android APK); elsewhere the "Play on" entry is simply not offered.
  const [tvSpeakersOpen, setTvSpeakersOpen] = useState(false);
  const tvSpeakersSupported = useMemo(() => getPlatformInfo().isTV && isSpeakerPickerSupported(), []);
  const openTvSpeakers = useCallback(() => { setShellFocus(false); setTvSpeakersOpen(true); }, []);
  // The ambient home dashboard — opened from the shell's Home button or by clicking the pillar.
  const [tvAmbientOpen, setTvAmbientOpen] = useState(false);
  const openTvAmbient = useCallback(() => { setShellFocus(false); setTvAmbientOpen(true); }, []);
  const closeTvAmbient = useCallback(() => setTvAmbientOpen(false), []);
  useEffect(() => {
    if (!getPlatformInfo().isTV) return;
    const onOpen = () => openTvAmbient();
    // "Play on" from the player bar — only where the native speaker picker exists.
    const onSpeakers = () => { if (tvSpeakersSupported) openTvSpeakers(); };
    window.addEventListener('plajah:open-ambient', onOpen);
    window.addEventListener('plajah:open-speakers', onSpeakers);
    return () => {
      window.removeEventListener('plajah:open-ambient', onOpen);
      window.removeEventListener('plajah:open-speakers', onSpeakers);
    };
  }, [openTvAmbient, openTvSpeakers, tvSpeakersSupported]);
  // Matter casting: commands from a Matter casting client (via the TV OS's Matter agent, where one
  // exists) arrive through the native PlajahMatter plugin. Inert on TVs without an agent.
  useEffect(() => {
    if (!getPlatformInfo().isTV || !getPlatformInfo().isNative) return;
    let stop: (() => void) | undefined; let dead = false;
    import('./services/tv/matterCastingBridge').then(m => { if (!dead) stop = m.startMatterCasting(); }).catch(() => {});
    const onSearch = () => setView('TV_SEARCH' as AppView);
    window.addEventListener('plajah:tv-search', onSearch);
    return () => { dead = true; stop?.(); window.removeEventListener('plajah:tv-search', onSearch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The TV's own smart-home hub (Matter controller + Hue + cameras) runs in an embedded Node runtime
  // in the APK. Started after first paint so it never competes with boot; the ambient dash reaches it
  // at http://127.0.0.1:8786. Foreground mode keeps it alive for always-on/signage TVs.
  useEffect(() => {
    if (!getPlatformInfo().isTV || !getPlatformInfo().isNative) return;
    const t = window.setTimeout(() => {
      import('./services/home/plajahHubNative')
        .then(m => (m.embeddedHubAvailable() ? m.ensureEmbeddedHub({ foreground: true, timeoutMs: 45000 }) : null))
        .catch(() => {});
    }, 6000);
    return () => window.clearTimeout(t);
  }, []);
  // ?tvPair=CODE — a phone scanned a TV's pairing QR. Checked inline (not via the receiver service)
  // so the service stays out of the boot chunk.
  const [tvPairCode, setTvPairCode] = useState<string | null>(() => {
    try { const c = new URLSearchParams(window.location.search).get('tvPair'); return c && /^[A-Za-z0-9]{6}$/.test(c) ? c.toUpperCase() : null; } catch { return null; }
  });
  const closeTvPair = useCallback(() => {
    setTvPairCode(null);
    try { const u = new URL(window.location.href); u.searchParams.delete('tvPair'); window.history.replaceState(window.history.state, '', u.toString()); } catch { /* ignore */ }
  }, []);
  // ?ehTune=CODE — a phone scanned the Endless Hour's "tune it to you" code (8.1 companion).
  const [ehTuneCode, setEhTuneCode] = useState<string | null>(() => {
    try { const c = new URLSearchParams(window.location.search).get('ehTune'); return c && /^[A-Za-z0-9]{8}$/.test(c) ? c.toUpperCase() : null; } catch { return null; }
  });
  const closeEhTune = useCallback(() => {
    setEhTuneCode(null);
    try { const u = new URL(window.location.href); u.searchParams.delete('ehTune'); window.history.replaceState(window.history.state, '', u.toString()); } catch { /* ignore */ }
  }, []);
  const [showBrandActivation, setShowBrandActivation] = useState(false);
  const [licenseForFilm, setLicenseForFilm] = useState<{ track: any; album: any } | null>(null);
  const [audiusArtist, setAudiusArtist] = useState<AudiusArtist | null>(null);
  const [isMuseOpen, setIsMuseOpen] = useState(false);
  // Stage in show (any output carrying signal) — stays alive in the background across navigation.
  const stageOutputting = useSyncExternalStore(subscribeStageSession, isStageOutputting, () => false);
  useEffect(() => { setStageBackgrounded(view !== 'AMBO' && view !== 'AMBO_PRO'); }, [view]);
  const [isHaloOpen, setIsHaloOpen] = useState(false);
  const [creatorInitialType, setCreatorInitialType] = useState<string | undefined>(undefined);
  const [isCreatorMinimized, setIsCreatorMinimized] = useState(false);
  const [isProjectTrayOpen, setIsProjectTrayOpen] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState<Album | null>(null);
  const [liveAlertsOn] = useLiveAlertsPref();
  const [dashboardInitialTab, setDashboardInitialTab] = useState<string | undefined>(undefined);
  // The phone's fixed bottom tab bar paints above every full-screen surface (z-150), so anything
  // pinned to the bottom of the screen — Live TV+'s channel guide — ended up underneath it. Publish
  // the bar's real height as --pj-mobile-nav-h so such surfaces can stop above it instead of
  // guessing (safe-area inset, persona tab count and font scaling all change it).
  const [mobileNavEl, setMobileNavEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    if (!mobileNavEl) { root.style.removeProperty('--pj-mobile-nav-h'); return; }
    const publish = () => root.style.setProperty('--pj-mobile-nav-h', `${Math.round(mobileNavEl.getBoundingClientRect().height)}px`);
    publish();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(publish) : null;
    ro?.observe(mobileNavEl);
    window.addEventListener('resize', publish);
    return () => { ro?.disconnect(); window.removeEventListener('resize', publish); root.style.removeProperty('--pj-mobile-nav-h'); };
  }, [mobileNavEl]);
  const [isLoading, setIsLoading] = useState(() => !channelShareOnLoad);
  const [wcMobileBannerDismissed, setWcMobileBannerDismissed] = useState(() => !!localStorage.getItem('wc26_mobile_banner_dismissed'));
  const [isPublicView, setIsPublicView] = useState(false);
  const [showModeOpts, setShowModeOpts] = useState<{ mode: ShowMode; trackId?: string | null }>({ mode: 'DEFAULT' });
  // Priced-release preview ended → offer the buy flow; Stripe return → thank-you / download.
  const [lockedInfo, setLockedInfo] = useState<{ album: Album; track?: Track } | null>(null);
  const [returnInfo, setReturnInfo] = useState<ReturnInfo | null>(null);
  // Purchased-music ownership cache (drives the 30s preview gate in the player).
  useEffect(() => { loadOwnedMusic(user?.uid).catch(() => {}); }, [user?.uid]);
  useEffect(() => {
    const onLocked = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (d.album) setLockedInfo({ album: d.album, track: d.track });
    };
    window.addEventListener(MUSIC_LOCKED_EVENT, onLocked);
    return () => window.removeEventListener(MUSIC_LOCKED_EVENT, onLocked);
  }, []);
  // Returning from Stripe: ?gift=success (thank the artist) or ?content_purchased=album:<id> | track:<albumId>__<trackId>
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const strip = (...keys: string[]) => { keys.forEach(k => sp.delete(k)); const q = sp.toString(); window.history.replaceState({}, '', window.location.pathname + (q ? `?${q}` : '')); };
    if (sp.get('gift') === 'success') {
      let g: any = {};
      try { g = JSON.parse(sessionStorage.getItem(PENDING_GIFT_KEY) || '{}'); sessionStorage.removeItem(PENDING_GIFT_KEY); } catch { /* none */ }
      setReturnInfo({ mode: 'gift', artist: g.artist || '', title: g.title || '', amount: Number(g.amount) || 0 });
      strip('gift', 'session_id');
    } else if (sp.get('gift') === 'cancelled') {
      strip('gift');
    }
    const cp = sp.get('content_purchased');
    if (cp && /^(album|track):/.test(cp)) {
      const [kind, rest] = [cp.split(':')[0] as 'album' | 'track', cp.slice(cp.indexOf(':') + 1)];
      const [albumId, trackId] = rest.split('__');
      strip('content_purchased', 'session_id');
      fetchProjectFromCloud(albumId).then(album => { if (album) setReturnInfo({ mode: 'purchase', album, kind, trackId }); }).catch(() => {});
    } else if (cp && cp.startsWith('book:')) {
      const bookId = cp.slice('book:'.length);
      strip('content_purchased', 'session_id');
      fetchProjectFromCloud(bookId).then(album => { if (album) setReturnInfo({ mode: 'book', album }); }).catch(() => {});
    }
    // A cancelled checkout only needs the query string cleaned up.
    if (sp.get('content_cancelled')) strip('content_cancelled');
  }, []);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cloudStatus, setCloudStatus] = useState<'CONNECTED' | 'OFFLINE' | 'CHECKING'>('CHECKING');

  // A production invite is a direct enrollment route: after sign-in, open Film Staffing
  // where the token is validated and accepted. This must live after the user state declaration;
  // evaluating [user] before its const initializer crashes the entire application at startup.
  useEffect(() => {
    if (!user || !new URLSearchParams(window.location.search).get('productionInvite')) return;
    localStorage.setItem('plajah_pm_discipline_v1', 'film');
    setView('ARTIST_MANAGER');
  }, [user]);

  // Sync the followed-podcast library to Firestore so it's available on every device.
  useEffect(() => {
    if (user?.uid) return initPodcastLibrarySync(user.uid);
  }, [user?.uid]);

  // Register this browser/device into the user's active party/event mesh for Ambo Central Command
  useEffect(() => {
    if (user?.uid) {
      const cleanup = registerEventDevice();
      return () => cleanup();
    }
  }, [user?.uid]);

  // Real-time platform presence & view telemetry heartbeat
  useEffect(() => {
    startPresenceHeartbeat(view, user, userProfile);
  }, [view, user, userProfile]);
  // Resolved synchronously (localStorage + the device's light/dark), so the very first frame is
  // already in the right theme. Starting at 'PLAJAH' and correcting in an effect painted the dark
  // look first and then swapped everything over — the "pop-in" on every load.
  const [theme, setTheme] = useState<ThemeType>(() => {
    try {
      const ua = navigator.userAgent;
      const mobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)
        || (ua.includes('Mac') && navigator.maxTouchPoints > 1) || window.innerWidth < 768;
      return resolveTheme({ view: initialView, isMobile: mobile, isTV: getPlatformInfo().isTV }) as ThemeType;
    } catch { return 'PLAJAH'; }
  });
  // Remember the user's desktop theme so we can restore it when the window is resized
  // back up from a mobile/PHONE width (checkDevice forces PHONE going down).
  const lastDesktopThemeRef = useRef<ThemeType>('PLAJAH');
  useEffect(() => { if (theme !== 'PHONE' && theme !== 'BIG_SCREEN') lastDesktopThemeRef.current = theme; }, [theme]);
  // The user's explicit color-theme choice, persisted locally. Mobile layout is driven by
  // `isMobile` (not the theme), so we keep the chosen COLOR on mobile instead of resetting it
  // to PHONE/black on every navigation (the bug where the theme "never stayed").
  const chosenThemeRef = useRef<ThemeType | null>((() => {
    try { return (typeof localStorage !== 'undefined' ? localStorage.getItem('plajah:theme') : null) as ThemeType | null; } catch { return null; }
  })());
  
  // Theme Asset Cycle
  const [activeThemeId, setActiveThemeId] = useState<string | null>(null);
  const [activeTheme, setActiveTheme] = useState<any>(null);
  const [themeAssetIndex, setThemeAssetIndex] = useState(0);
  const [themeAssetLoopCount, setThemeAssetLoopCount] = useState(0);

  // Desktop Project Launcher overlay (Ctrl+O, Cmd+O, window event, or Windows desktop app launch)
  const autoLauncherShownRef = useRef(false);
  const [showDesktopLauncher, setShowDesktopLauncher] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      if (channelShareOnLoad) return false;
      const sp = new URLSearchParams(window.location.search);
      const isDeepLink = !!(
        sp.get('id') || sp.get('type') || sp.get('reello') || sp.get('video') || sp.get('v') ||
        sp.get('party') || sp.get('club') || sp.get('course') || sp.get('debate') || sp.get('org') || sp.get('follow') ||
        sp.get('livestream') || sp.get('recap') || sp.get('play') || sp.get('channel') || sp.get('ch') || sp.get('plajahId') ||
        window.location.pathname.startsWith('/share') ||
        window.location.pathname.startsWith('/org/') ||
        window.location.pathname.startsWith('/channel') ||
        window.location.pathname.startsWith('/ch/') ||
        window.location.pathname.startsWith('/reello') ||
        window.location.pathname.startsWith('/video') ||
        window.location.pathname.startsWith('/link') ||
        window.location.pathname.startsWith('/back/')
      );
      if (isDeepLink) return false;
      const isWin = isWindowsApp();
      if (isWin) autoLauncherShownRef.current = true;
      return isWin;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const handleLauncherKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        const target = e.target as HTMLElement;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
          return;
        }
        e.preventDefault();
        setShowDesktopLauncher(prev => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'h') {
        const target = e.target as HTMLElement;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
          return;
        }
        e.preventDefault();
        setShowDesktopLauncher(false);
        setView('PLAJAH_HOME');
      }
    };
    const handleOpenEvent = () => setShowDesktopLauncher(true);
    const handleHomeNavigate = () => {
      setShowDesktopLauncher(false);
      setView('PLAJAH_HOME');
    };
    window.addEventListener('keydown', handleLauncherKey);
    window.addEventListener('plajah:open-desktop-launcher', handleOpenEvent);
    window.addEventListener('plajah:open-home', handleHomeNavigate);

    // If launching inside Windows desktop shell and not already popped, open launcher automatically
    let t1: any;
    let t2: any;
    if (!autoLauncherShownRef.current && typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const isDeepLink = !!(
        parseChannelShareParams(window.location.search, window.location.pathname) ||
        sp.get('id') || sp.get('type') || sp.get('reello') || sp.get('video') || sp.get('v') ||
        sp.get('party') || sp.get('club') || sp.get('course') || sp.get('debate') || sp.get('org') || sp.get('follow') ||
        sp.get('livestream') || sp.get('recap') || sp.get('play') || sp.get('channel') || sp.get('ch') || sp.get('plajahId') ||
        window.location.pathname.startsWith('/share') ||
        window.location.pathname.startsWith('/org/') ||
        window.location.pathname.startsWith('/channel') ||
        window.location.pathname.startsWith('/ch/') ||
        window.location.pathname.startsWith('/reello') ||
        window.location.pathname.startsWith('/video') ||
        window.location.pathname.startsWith('/link') ||
        window.location.pathname.startsWith('/back/')
      );
      if (!isDeepLink) {
        const checkWin = () => {
          if (!autoLauncherShownRef.current && isWindowsApp()) {
            autoLauncherShownRef.current = true;
            setShowDesktopLauncher(true);
          }
        };
        checkWin();
        t1 = setTimeout(checkWin, 250);
        t2 = setTimeout(checkWin, 800);
      }
    }

    return () => {
      window.removeEventListener('keydown', handleLauncherKey);
      window.removeEventListener('plajah:open-desktop-launcher', handleOpenEvent);
      window.removeEventListener('plajah:open-home', handleHomeNavigate);
      if (t1) clearTimeout(t1);
      if (t2) clearTimeout(t2);
    };
  }, []);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);
  const [viewedUserId, setViewedUserId] = useState<string | null>(null);
  const [choraArtistId, setChoraArtistId] = useState<string | null>(null);
  const [personalArtistName, setPersonalArtistName] = useState<string | null>(null);
  const [initialProfileTab, setInitialProfileTab] = useState<string | undefined>(undefined);
  const [selectedBusinessPage, setSelectedBusinessPage] = useState<any>(null);
  const [terraPassportTarget, setTerraPassportTarget] = useState<{ parcelId?: string; listingKey?: string } | null>(null);
  const [terraStudioParcel, setTerraStudioParcel] = useState<string | undefined>(undefined);
  const [terraLawTarget, setTerraLawTarget] = useState<{ query?: string; zoningDistrict?: string; parcelId?: string } | null>(null);
  const [selectedBrandPage, setSelectedBrandPage] = useState<any>(null);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedWorld, setSelectedWorld] = useState<IPWorld | null>(null);
  const [worldFocus, setWorldFocus] = useState<{ worldId: string; characterId?: string } | null>(null);
  // The left nav pillar rests COLLAPSED (icons only) so a newcomer isn't met by every page at
  // once. Hovering opens it over the content; it closes itself after a short spell of no pointer
  // activity. Clicking the logo pins it open (or unpins it) — that choice is remembered.
  const [isSidebarPinned, setIsSidebarPinned] = useState<boolean>(() => {
    try { return localStorage.getItem(SIDEBAR_PINNED_KEY) === '1'; } catch { return false; }
  });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => !isSidebarPinned);
  const sidebarIdleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearSidebarIdle = () => { if (sidebarIdleTimer.current) { clearTimeout(sidebarIdleTimer.current); sidebarIdleTimer.current = null; } };
  const scheduleSidebarClose = (ms: number) => {
    clearSidebarIdle();
    sidebarIdleTimer.current = setTimeout(() => setIsSidebarCollapsed(true), ms);
  };
  const onSidebarHoverIn = () => {
    if (isSidebarPinned) return;
    setIsSidebarCollapsed(false);
    scheduleSidebarClose(SIDEBAR_IDLE_CLOSE_MS);
  };
  const onSidebarActivity = () => {
    if (isSidebarPinned || isSidebarCollapsed) return;
    scheduleSidebarClose(SIDEBAR_IDLE_CLOSE_MS);
  };
  const onSidebarHoverOut = () => {
    if (isSidebarPinned) return;
    scheduleSidebarClose(SIDEBAR_LEAVE_CLOSE_MS);
  };
  const toggleSidebarPinned = () => {
    clearSidebarIdle();
    const next = !isSidebarPinned;
    setIsSidebarPinned(next);
    setIsSidebarCollapsed(!next);
    try { localStorage.setItem(SIDEBAR_PINNED_KEY, next ? '1' : '0'); } catch { /* non-fatal */ }
  };
  useEffect(() => () => clearSidebarIdle(), []);
  const [isDockedFlipped, setIsDockedFlipped] = useState(false);
  const [sidebarMode, setSidebarMode] = useState<'og' | 'grouped' | 'pinned'>(() =>
    (localStorage.getItem('plajah_sidebar_mode_v1') as 'og' | 'grouped' | 'pinned') || 'og'
  );
  const [expandedGroups, setExpandedGroups] = useState<string[]>(['discover', 'entertain', 'creator']);
  const [pinnedNavItems, setPinnedNavItems] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('plajah_pinned_nav_v1') || '["USER_PROFILE","DASHBOARD","MUSIC","VIDEOS","PLAJAH_SPORTS","FEED","LIVE_HUB","POSTMAN"]'); }
    catch { return ['USER_PROFILE', 'DASHBOARD', 'MUSIC', 'VIDEOS', 'PLAJAH_SPORTS', 'FEED', 'LIVE_HUB', 'POSTMAN']; }
  });
  const [showMoreDrawer, setShowMoreDrawer] = useState(false);
  // Org default sidebar: on an org page with a published layout, the rail follows the org's on/off sections
  // unless this person picked their own (per org, services/orgSidebarLayout).
  const activeOrgSidebar = useActiveOrgSidebar();
  const [orgSidebarChoice, setOrgSidebarChoice] = useOrgSidebarChoice(user?.uid, activeOrgSidebar?.orgId);
  const orgLayoutOnPage = view === 'ORG_HUB' && !!activeOrgSidebar?.layout?.enabled;
  const orgHiddenNav = orgLayoutOnPage ? resolveOrgHiddenSections(activeOrgSidebar?.layout, orgSidebarChoice) : null;
  // Experience scope (services/experienceScope): Elevate-door people see their org + a short Discover list,
  // new "Start simple" accounts see six core spaces for their first week, everyone else the full rail.
  const scopeTick = useScopeTick();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const navScope: NavScope = useMemo(() => resolveNavScope(userProfile as any), [userProfile, scopeTick]);
  const scopeAllowed = useMemo(() => scopeAllowedNav(navScope), [navScope]);
  const scopeOk = (id: string) => !scopeAllowed || scopeAllowed.has(id);
  // Your Elevate orgs (services/elevateHome): Elevate opens on the one you used last; the pillar and the
  // org page carry a switcher when there's more than one (across every account saved on this device).
  const { orgs: myElevateOrgs, loaded: myElevateOrgsLoaded } = useMyElevateOrgs(user?.uid);
  const homeOrg = useMemo(() => pickHomeOrg(user?.uid, myElevateOrgs), [user?.uid, myElevateOrgs]);
  const elevateBrowseRef = useRef(false);
  // The org whose pillar / news rail shows: the org page on screen (active members get their departments
  // pinned), else an Elevate-scoped person's home org.
  const onOrgPage = view === 'ORG_HUB' && !!activeOrgSidebar?.org;
  // On an Elevate org page the pillar is that org's (members get their departments; visitors the org's pages).
  // On the Elevate directory, or anywhere for Elevate-scoped people, it's your own org.
  const pillarOrg = onOrgPage && activeOrgSidebar?.org && isElevateOrgType(activeOrgSidebar.org.orgType)
    ? { org: activeOrgSidebar.org, membership: activeOrgSidebar.membership || null }
    : (navScope === 'elevate' || view === 'PLAJAH_ELEVATE') && homeOrg ? homeOrg : null;
  const railOrg = onOrgPage && activeOrgSidebar?.org && isElevateOrgType(activeOrgSidebar.org.orgType)
    ? activeOrgSidebar.org
    : navScope === 'elevate' && (view === 'PLAJAH_ELEVATE' || view === 'ORG_HUB') ? homeOrg?.org || null : null;
  const authCreatedMs = (() => { const t = Date.parse((user as any)?.metadata?.creationTime || ''); return Number.isFinite(t) ? t : undefined; })();
  const railAdsOk = !!railOrg && !orgAdsOnly(userProfile as any, authCreatedMs);
  // The ad rail steps aside whenever the person is watching or making something. Live TV+ already
  // carries its own commercial breaks, players have pre-rolls, and creative tools need the room —
  // a rotating billboard beside any of them is just noise. It comes back on browse/social pages.
  const watchingVideo = useWatchingVideo();
  // The rail is `hidden lg:block`: below 1024 px CSS hid it but React still mounted it, so phones
  // kept its two autoplay billboard videos decoding off-screen. Only mount it where it shows.
  const adRailFits = useViewport().width >= 1024;
  const adRailRetracted = AD_RAIL_QUIET_VIEWS.has(view as string) || watchingVideo || !adRailFits;
  // Live TV+ is a lean-back surface: the side navigation pillar folds to its icon strip on the way
  // in and goes back to however the person had it on the way out. If they expand it while
  // watching, that choice stands and is left alone when they leave.
  const liveAutoCollapsedRef = useRef(false);
  useEffect(() => {
    if (view === 'LIVE_HUB') {
      if (!isSidebarCollapsed) { liveAutoCollapsedRef.current = true; setIsSidebarCollapsed(true); }
    } else if (liveAutoCollapsedRef.current) {
      liveAutoCollapsedRef.current = false;
      setIsSidebarCollapsed(false);
    }
    // isSidebarCollapsed deliberately omitted: only the view change decides this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const prevCollapsedRef = useRef(isSidebarCollapsed);
  useEffect(() => {
    // Expanded by hand while on Live (a true → false flip) → no longer ours to restore.
    if (prevCollapsedRef.current && !isSidebarCollapsed && view === 'LIVE_HUB') liveAutoCollapsedRef.current = false;
    prevCollapsedRef.current = isSidebarCollapsed;
  }, [isSidebarCollapsed]); // eslint-disable-line react-hooks/exhaustive-deps
  const openOrgFromPillar = (orgId: string) => { setOrgHubInitial({ orgId }); setView('ORG_HUB'); };
  // Signed in and a member: Elevate means your org. "Browse all organizations" (or Back out of an org
  // page that was opened from Elevate) shows the directory once.
  useEffect(() => {
    if (view !== 'PLAJAH_ELEVATE' || !user || !myElevateOrgsLoaded || !homeOrg) return;
    if (elevateBrowseRef.current) { elevateBrowseRef.current = false; return; }
    setOrgHubInitial({ orgId: homeOrg.org.id, fromElevate: true });
    setView('ORG_HUB');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, user?.uid, myElevateOrgsLoaded, homeOrg?.org.id]);
  useEffect(() => {
    const browse = () => { elevateBrowseRef.current = true; setView('PLAJAH_ELEVATE'); };
    window.addEventListener('plajah:elevate-browse', browse);
    return () => window.removeEventListener('plajah:elevate-browse', browse);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Plajah ID: every signed-in account gets its permanent identity (minted once, server-side; docs/plajah-id.md).
  useEffect(() => {
    if (!user || user.isAnonymous) return;
    const t = window.setTimeout(() => { void ensureMyPlajahId(); }, 2500); // after first paint; not on the critical path
    return () => window.clearTimeout(t);
  }, [user?.uid]);
  // Switched accounts from the org switcher: open the org that account was switched in for.
  useEffect(() => {
    if (!user) return;
    const orgId = takePendingOrg(user.uid);
    if (orgId) { setOrgHubInitial({ orgId, fromElevate: true }); setView('ORG_HUB'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);
  // This account's orgs ride on its roster entry so the other saved accounts can switch to them.
  useEffect(() => {
    if (user && myElevateOrgsLoaded) { rememberRosterOrgs(user.uid, myElevateOrgs); setLinkedAccounts(loadRoster()); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, myElevateOrgsLoaded, myElevateOrgs]);
  const showAllOfPlajah = () => { if (user) updateUserProfile(user.uid, { navScope: 'full', navScopeSince: Date.now() } as any).catch(() => {}); };
  const [activePersonaKey, setActivePersonaKeyLocal] = useState<PersonaKey>(() => getActivePersonaKey());
  const [isPersonaModalOpen, setIsPersonaModalOpen] = useState(false);

  useEffect(() => {
    const handlePersonaChange = (e: any) => {
      if (e?.detail?.personaKey) {
        setActivePersonaKeyLocal(e.detail.personaKey);
      }
    };
    window.addEventListener('PLAJAH_PERSONA_CHANGED', handlePersonaChange);
    return () => window.removeEventListener('PLAJAH_PERSONA_CHANGED', handlePersonaChange);
  }, []);

  const handleSwitchPersona = (key: PersonaKey) => {
    setActivePersonaKey(key);
    setActivePersonaKeyLocal(key);
    const cfg = DEFAULT_PERSONAS[key];
    if (cfg?.defaultView) {
      setView(cfg.defaultView as any);
    }
  };

  // Hold gesture for Home and Profile tabs (400ms hold to open persona switcher)
  const personaHoldTimerRef = useRef<any>(null);
  const personaHoldStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const personaIgnoreClickRef = useRef<boolean>(false);

  const startPersonaHoldTimer = (e: React.TouchEvent | React.MouseEvent) => {
    const clientX = 'touches' in e ? e.touches[0].clientX : (e as React.MouseEvent).clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : (e as React.MouseEvent).clientY;
    personaHoldStartPos.current = { x: clientX, y: clientY };
    personaIgnoreClickRef.current = false;
    if (personaHoldTimerRef.current) clearTimeout(personaHoldTimerRef.current);
    personaHoldTimerRef.current = setTimeout(() => {
      personaIgnoreClickRef.current = true;
      if ('vibrate' in navigator) {
        try { navigator.vibrate(30); } catch {}
      }
      setIsPersonaModalOpen(true);
    }, 400);
  };

  const cancelPersonaHoldTimer = (e?: React.TouchEvent) => {
    if (e && 'touches' in e && e.touches.length > 0) {
      const diffX = Math.abs(e.touches[0].clientX - personaHoldStartPos.current.x);
      const diffY = Math.abs(e.touches[0].clientY - personaHoldStartPos.current.y);
      if (diffX > 10 || diffY > 10) {
        if (personaHoldTimerRef.current) {
          clearTimeout(personaHoldTimerRef.current);
          personaHoldTimerRef.current = null;
        }
      }
      return;
    }
    if (personaHoldTimerRef.current) {
      clearTimeout(personaHoldTimerRef.current);
      personaHoldTimerRef.current = null;
    }
  };

  // Horizontal swipe on bottom bar to flip personas
  const navSwipeStartX = useRef<number>(0);
  const navSwipeStartY = useRef<number>(0);

  const onNavTouchStart = (e: React.TouchEvent) => {
    navSwipeStartX.current = e.touches[0].clientX;
    navSwipeStartY.current = e.touches[0].clientY;
  };

  const onNavTouchEnd = (e: React.TouchEvent) => {
    const deltaX = e.changedTouches[0].clientX - navSwipeStartX.current;
    const deltaY = e.changedTouches[0].clientY - navSwipeStartY.current;
    if (Math.abs(deltaX) > 45 && Math.abs(deltaY) < 40) {
      const currentIdx = PERSONA_KEYS.indexOf(activePersonaKey);
      if (deltaX < 0) {
        const nextIdx = (currentIdx + 1) % PERSONA_KEYS.length;
        handleSwitchPersona(PERSONA_KEYS[nextIdx]);
      } else {
        const prevIdx = (currentIdx - 1 + PERSONA_KEYS.length) % PERSONA_KEYS.length;
        handleSwitchPersona(PERSONA_KEYS[prevIdx]);
      }
    }
  };
  const [notifDrawerTrigger, setNotifDrawerTrigger] = useState<{ tab: string; ts: number } | null>(null);
  // Plajah Comms drawer (Inbox / Live / Alerts). It owns its open state; the New shell bells
  // toggle it through the 'plajah:comms' window event and show the unread count it reports.
  const [commsUnread, setCommsUnread] = useState(0);
  const toggleComms = useCallback(() => {
    window.dispatchEvent(new CustomEvent('plajah:comms', { detail: { action: 'toggle' } }));
  }, []);
  const [selectedChatRoomId, setSelectedChatRoomId] = useState<string | undefined>(undefined);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [backShowId, setBackShowId] = useState<string | null>(null);
  // Plajah Evites studio: which invite to edit, which design to start from, and who is hosting (you / org / business / school / teacher)
  const [eviteCtx, setEviteCtx] = useState<{ editId?: string; plateId?: string; host?: any } | null>(null);
  const [pixelsPayload, setPixelsPayload] = useState<{ album?: any; track?: any; fluxScene?: string } | null>(null);
  const [melosBeatsPayload, setMelosBeatsPayload] = useState<{ grooveId?: string; productionId?: string; sampleUrl?: string; sampleName?: string } | null>(null);
  const [smartDirectorPayload, setSmartDirectorPayload] = useState<{ productionId?: string; event?: any } | null>(null);
  const [labsDiscipline, setLabsDiscipline] = useState<string | null>(null);
  // Shared-track landing: shows the 5s auto-play countdown, then plays that track.
  const [autoPlayShare, setAutoPlayShare] = useState<{ album: any; track: any } | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [releaseAnalyticsId, setReleaseAnalyticsId] = useState<string | null>(null);
  const [kioskEventId, setKioskEventId] = useState<string | null>(null);
  /** Melos: open straight into a specific production (see the MELOS navigate target). */
  const [melosProductionId, setMelosProductionId] = useState<string | null>(null);
  const [scannerEventId, setScannerEventId] = useState<string | null>(null);
  const [isPIFModalOpen, setIsPIFModalOpen] = useState(false);
  const [mediaRepairOpen, setMediaRepairOpen] = useState(false);
  const [pifWins, setPifWins] = useState<PayItForwardWinner[]>([]);
  const [activeLiveFeed, setActiveLiveFeed] = useState<LiveFeed | null>(null);
  const [showMyOrders, setShowMyOrders] = useState(false);
  const [showMyGarage, setShowMyGarage] = useState(false);
  const [characterProfile, setCharacterProfile] = useState<any | null>(null);
  const [characterChat, setCharacterChat] = useState<any | null>(null);
  const [isMobile, setIsMobile] = useState(() => {
    const ua = navigator.userAgent;
    return (
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
      (ua.includes('Mac') && navigator.maxTouchPoints > 1) || // iPad OS 13+ reports Mac UA
      window.innerWidth < 768
    );
  });

  // ── Theme resolver ── one place decides the colour theme: TV → big screen; otherwise the
  // overall choice (default Auto = follow the device's light/dark) with any per-app look
  // (Chora, Reello, Cinema, Stage, Fabula, Tela, Lorea) applied. See services/theme/themePrefs.ts.
  const [themePrefsTick, setThemePrefsTick] = useState(0);
  useEffect(() => subscribeThemePrefs(() => setThemePrefsTick(t => t + 1)), []);
  useEffect(() => {
    const next = resolveTheme({ view, isMobile, isTV: getPlatformInfo().isTV }) as ThemeType;
    setTheme(prev => (prev === next ? prev : next));
  }, [view, isMobile, themePrefsTick]);
  const [isBottomSectionExpanded, setIsBottomSectionExpanded] = useState(false);
  const [drawerSearchFocused, setDrawerSearchFocused] = useState(false);
  const [houseAdSlots, setAdSlots] = useState<AdSlot[]>([]);
  // Network ads: who this viewer is for ad purposes (children, under-18s and education accounts get
  // none), published for every surface, then the third-party share spread through the rail.
  const netAds = useNetworkAds();
  const restrictSignedOut = !!netAds?.config.restrictSignedOut;
  useEffect(() => {
    const p: any = effectiveProfile;
    setAdAudience(adAudienceFor({
      signedIn: !!user,
      isChild: !!activeChildProfile || !!p?.isChild,
      accountType: p?.accountType,
      birthYear: p?.birthYear,
      isEducation: isEducationAccount(effectiveProfile),
    }, { restrictSignedOut }));
  }, [user, effectiveProfile, activeChildProfile, restrictSignedOut]);
  const railUnit = netAds?.allowed ? railUnitFor(netAds.config) : null;
  const adSlots = useMemo<AdSlot[]>(
    () => (railUnit && netAds ? interleaveNetworkSlots<AdSlot>(houseAdSlots, netAds.thirdPartyPct, n => ({ kind: 'network', n })) : houseAdSlots),
    [houseAdSlots, railUnit, netAds?.thirdPartyPct], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // The side pillar's Plajah FM cards open the radio straight on Plajah FM (not the Live Radio browser).
  const [radioOpenFm, setRadioOpenFm] = useState(false);
  useEffect(() => { if (view !== 'RADIO') setRadioOpenFm(false); }, [view]);
  const [adSlotIdx, setAdSlotIdx] = useState(0);
  // Second, independent ad cell (always a different ad from the first) + the context cell: the person in view
  // (profile owner, or whoever's post is on screen in the feed). See the ad column in the render below.
  const [adSlotIdx2, setAdSlotIdx2] = useState(3);
  // Elevate pillar: the org's own billboard and regular ads alternate on the ad clock — never both at once.
  const railOrgTurn = !railAdsOk || adSlotIdx % 2 === 0;
  const [ctxSlot, setCtxSlot] = useState<AdSlot | null>(null);
  const [feedFocusUid, setFeedFocusUid] = useState<string | null>(null);
  const [showPlajahPlusBillboard, setShowPlajahPlusBillboard] = useState(false);
  const [isLandscape, setIsLandscape] = useState(false);
  // Adaptive nav layout — slim rail on compact desktop (12–20"), horizontal bar on
  // touch tablets, split pillars as an opt-in. See hooks/useNavLayout.
  const navLayout = useNavLayout();
  const shellNext = useShellNext();
  // Tell org pages whether a left sidebar (classic or Command Split) is on screen; without one they draw
  // the Elevate pillar themselves (top-bar layouts).
  // A shared music link (album / track / mix) keeps the side pillar, folded to the icon rail, so visitors
  // can move on through Plajah naturally. Other public views (show mode, articles…) stay chrome-free.
  const sharedMusicRail = isPublicView && (view === 'PLAYER' || view === 'MIX_PLAYER');
  const shellHasLeftRail = (!isPublicView || sharedMusicRail) && !getPlatformInfo().isTV && !isMobile && theme !== 'PHONE' && !navLayout.isBar;
  useEffect(() => { if (sharedMusicRail) setIsSidebarCollapsed(true); }, [sharedMusicRail]);
  // Leaving the shared music page from the rail (or anywhere) ends public mode and drops the share URL.
  const wasSharedMusicRef = useRef(false);
  useEffect(() => {
    if (wasSharedMusicRef.current && isPublicView && !sharedMusicRail) {
      setIsPublicView(false);
      try { window.history.replaceState(window.history.state, '', '/'); } catch { /* ignore */ }
    }
    wasSharedMusicRef.current = sharedMusicRail;
  }, [sharedMusicRail, isPublicView]);
  useEffect(() => { setShellLeftRail(shellHasLeftRail); }, [shellHasLeftRail]);
  // Phone album player (PlayerView's mobile layout) — pinned to the screen with its own single
  // scroll surface; the shell must not scroll around it. Mixes use their own view and keep the old flow.
  // Phones: keep the field you're typing in visible above the keyboard; hide bottom chrome meanwhile.
  // Phones, plus touch tablets (the composer's Focus Sheet docks on top of their keyboard too).
  const isTouchTablet = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && typeof window !== 'undefined' && window.innerWidth < 1024;
  useKeyboardAwareViewport(isMobile || theme === 'PHONE' || isTouchTablet);
  const isPhoneAlbumStage = (isMobile || theme === 'PHONE') && (view === 'PLAYER' || view === 'PREVIEW')
    && !!selectedAlbum && selectedAlbum.subType !== 'MIX' && !getPlatformInfo().isTV;
  const tvLineup = useTvLineup();
  // Lineup rail's live inset (it slides away while you browse) — see useTvSpineInset.
  const tvSpineInset = useTvSpineInset(getPlatformInfo().isTV && tvLineup.enabled);
  // Transient red warning toast (e.g. nano view isn't available in bar mode).
  const [navWarning, setNavWarning] = useState<string | null>(null);
  const navWarnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barSettledRef = useRef(false);
  const showNavWarning = useCallback((msg: string) => {
    setNavWarning(msg);
    if (navWarnTimer.current) clearTimeout(navWarnTimer.current);
    navWarnTimer.current = setTimeout(() => setNavWarning(null), 3200);
  }, []);
  // Network degradation toast — surfaced by the NetworkMonitor when the user's
  // connection drops to a warning/critical level.
  const [netAlert, setNetAlert] = useState<{ msg: string; severity: 'info' | 'warning' | 'critical' } | null>(null);
  const netAlertTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleNetworkDegradation = useCallback((e: NetworkDegradationEvent) => {
    if (e.severity === 'none') return;
    const label = e.level === 'offline' ? "You're offline" : `Network ${networkLevelLabel(e.level).toLowerCase()}`;
    setNetAlert({ msg: `${label} — ${e.reason}`, severity: e.severity as any });
    if (netAlertTimer.current) clearTimeout(netAlertTimer.current);
    netAlertTimer.current = setTimeout(() => setNetAlert(null), e.severity === 'critical' ? 6000 : 4500);
  }, []);
  // Curated primary destinations for the compact top bar (Concept C). The full sidebar
  // config still lives in the vertical rail; the bar shows the headline pages + "More".
  const barPages: NavPage[] = [
    { id: 'FEED', label: 'Social', icon: Rss },
    { id: 'DASHBOARD', label: 'Explore', icon: Compass },
    { id: 'MUSIC', label: 'Chora', icon: Music2 },
    { id: 'VIDEOS', label: 'Reello', icon: VideoIcon },
    { id: 'MOVIES_TV', label: 'Cinema', icon: Film },
    { id: 'PLAJAH_SPORTS', label: 'Sports', icon: Zap },
    { id: 'BOOKS', label: 'Lorea', icon: BookOpen },
    { id: 'CHAT', label: 'Chat', icon: MessageSquare },
    { id: 'GAMES', label: 'Games', icon: Gamepad2 },
    { id: 'APPS', label: 'Apps', icon: AppWindow },
  ];
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [selectedTeamLeague, setSelectedTeamLeague] = useState<string | null>(null);
  const [selectedTeamName, setSelectedTeamName] = useState<string | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<any>(null);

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
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showExperiencePicker, setShowExperiencePicker] = useState(false);
  // Smart Guide
  const [smartGuideEnabled, setSmartGuideEnabled] = useState(false);
  const [hasSeenSmartGuide, setHasSeenSmartGuide] = useState(false);
  // Signed-in visit to plajah.com: the landing shows a 5-second door chooser before going home.
  const [portalChooser, setPortalChooser] = useState(false);
  const enterPortalRef = useRef<(entry: PortalEntry, profile?: any) => void>(() => {});
  const [orgHubInitial, setOrgHubInitial] = useState<{ orgId?: string; give?: boolean; contentHq?: boolean; create?: boolean; fromElevate?: boolean } | null>(null);
  const [chmsLink, setChmsLink] = useState<{ claim?: string; checkinOrg?: string; eventKey?: string; eventLabel?: string } | null>(() => {
    if (typeof window === 'undefined') return null;
    const q = new URLSearchParams(window.location.search);
    const claim = q.get('elevateClaim'); const checkinOrg = q.get('elevateCheckin');
    return claim || checkinOrg ? { claim: claim || undefined, checkinOrg: checkinOrg || undefined, eventKey: q.get('event') || undefined, eventLabel: q.get('label') || undefined } : null;
  });
  // Public estimate link: /estimate/<token> — no sign-in required (the token is the credential).
  const [estimateToken, setEstimateToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const m = window.location.pathname.match(/^\/estimate\/([a-f0-9]{48})\/?$/i);
    return m ? m[1] : null;
  });
  const [elevateInviteToken, setElevateInviteToken] = useState<string | null>(() => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('elevateInvite') : null));
  // Org join link / QR (?elevateJoin=<org>[&claim=1&member=GC-48213]) → the Elevate gateway: claim a pre-provisioned account or join.
  const [elevateGateway, setElevateGateway] = useState<{ orgKey?: string; mode?: 'home' | 'claim' | 'join' | 'create'; memberNumber?: string } | null>(() => {
    if (typeof window === 'undefined') return null;
    const q = new URLSearchParams(window.location.search);
    const key = q.get('elevateJoin');
    return key ? { orgKey: key, mode: q.get('claim') ? 'claim' : 'join', memberNumber: q.get('member') || undefined } : null;
  });
  useEffect(() => {
    const hClose = () => setElevateGateway(null);
    const hOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ orgKey?: string; mode?: 'home' | 'claim' | 'join' | 'create'; memberNumber?: string }>).detail;
      if (detail) setElevateGateway(detail);
    };
    window.addEventListener('plajah:elevate-gateway-handled', hClose);
    window.addEventListener('plajah:open-elevate-gateway', hOpen);
    return () => {
      window.removeEventListener('plajah:elevate-gateway-handled', hClose);
      window.removeEventListener('plajah:open-elevate-gateway', hOpen);
    };
  }, []);
  // Stage Announcements upload (?stageUpload=<orgId> from the operator's QR, or plajah:open-stage-upload {orgId}).
  const [stageUpload, setStageUpload] = useState<{ orgId?: string } | null>(() => {
    if (typeof window === 'undefined') return null;
    const id = new URLSearchParams(window.location.search).get('stageUpload');
    return id ? { orgId: id } : null;
  });
  useEffect(() => {
    const hOpen = (e: Event) => setStageUpload({ orgId: (e as CustomEvent<{ orgId?: string }>).detail?.orgId });
    window.addEventListener('plajah:open-stage-upload', hOpen);
    return () => window.removeEventListener('plajah:open-stage-upload', hOpen);
  }, []);
  const closeStageUpload = () => { setStageUpload(null); try { const u = new URL(window.location.href); u.searchParams.delete('stageUpload'); window.history.replaceState({}, '', u.toString()); } catch {} };
  const closeElevateGateway = () => { setElevateGateway(null); try { const u = new URL(window.location.href); ['elevateJoin', 'claim', 'member'].forEach(k => u.searchParams.delete(k)); window.history.replaceState({}, '', u.toString()); } catch {} };
  const [relloInitialVideoId, setRelloInitialVideoId] = useState<string | undefined>(undefined);
  const [videoPlaylistInitialId, setVideoPlaylistInitialId] = useState<string | undefined>(undefined);
  const [clubInitialId, setClubInitialId] = useState<string | undefined>(undefined);
  const [creatorCourseId, setCreatorCourseId] = useState<string | undefined>(undefined);
  // A shared live channel deep-link opens the Live guide focused on that channel.
  const [liveChannelFocus, setLiveChannelFocus] = useState<{ ownerId?: string; plajahId?: string; number?: string; sourceId?: string } | null>(() => channelShareOnLoad);
  // Deep-link focus when a user taps a Local Market billboard ad or promo into Health & Fitness → Market.
  const [marketFocusProducerId, setMarketFocusProducerId] = useState<string | null>(null);
  // Account Switcher
  const [showAccountSwitcher, setShowAccountSwitcher] = useState(false);
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccount[]>([]);
  const [hotSwitchSlot, setHotSwitchSlot] = useState<number | null>(null);
  const hotSwitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insertPressedRef = useRef(false);
  const [showWelcomeAchievement, setShowWelcomeAchievement] = useState(false);
  const [showWelcomePackage, setShowWelcomePackage] = useState(false);
  // Door sign-in, first visit: a one-time note that the Welcome Package waits in the Postman.
  const [doorWelcomeNote, setDoorWelcomeNote] = useState(false);
  // First-login sequence: the Welcome Package letter → the 2-page Onboarding → the app.
  // (Named distinctly from the legacy `showOnboarding` OnboardingTour state, now retired.)
  const [showFirstRunOnboarding, setShowFirstRunOnboarding] = useState(false);
  const [showNewMembersPage, setShowNewMembersPage] = useState(false); // Welcome Package -> 'Say hi to people who just joined'
  const [welcomeFirstRun, setWelcomeFirstRun] = useState(false);
  const [selectedDebateId, setSelectedDebateId] = useState<string | null>(null);
  const [discussionFocus, setDiscussionFocus] = useState<{ board: string; channel?: string } | null>(null);
  const [showAchievements, setShowAchievements] = useState(false);
  const [is3DDepthEnabled, setIs3DDepthEnabled] = useState(false);
  // Universal Video Player Overlay (Reello, Taleo, Local Files, Asset HQ)
  const [reelloUploadSeed, setReelloUploadSeed] = useState<File | null>(null);
  const [activeUniversalVideo, setActiveUniversalVideo] = useState<{
    file?: any;
    folderFiles?: any[];
    video?: any;
    album?: any;
    context?: 'REELLO' | 'TALEO' | 'LOCAL' | 'ASSET_HQ';
    title?: string;
  } | null>(null);

  const isFirstWeek = userProfile?.onboardingStartTimestamp 
    ? (Date.now() - userProfile.onboardingStartTimestamp) < (7 * 24 * 60 * 60 * 1000)
    : true;

  const tooltipsActive = userProfile?.tooltipsEnabled ?? isFirstWeek;

  const { isShrunk, setIsShrunk, setView: setGlobalView, analyser, isPlaying, isNanoView, setIsNanoView, isNanoDocked, setIsNanoDocked, currentTrack, currentAlbum, playTrack, pause, resume, next, prev, isMinimized, setIsMinimized, transportForced, setTransportForced, repeatMode, setRepeatMode, volume, setVolume, isFrequencyVisualizerEnabled, setIsFrequencyVisualizerEnabled, isSlideshowActive, setIsSlideshowActive, isMiniPlayerActive, setIsMiniPlayerActive, isThreeDEnabled, setIsThreeDEnabled, isSpatialAudioEnabled, setSpatialAudioEnabled, audioSource, isPhoneMode } = useGlobalPlayerState();
  const { currentTime, duration, seek } = useGlobalPlayerProgress();
  // Persistent now-playing pill: tap → tracklist, swipe-up → extra-settings drawer.
  const nowPlayingTouchY = useRef<number | null>(null);
  const nowPlayingSwiped = useRef(false);
  // Double-tap the Chora nav icon to reveal the transport controls in place.
  const lastChoraTapRef = useRef(0);
  const choraTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A shared album opens in public PLAYER view where the sidebar (and its player "Controller")
  // is hidden. The player defaults to docked-nano, which renders nothing — so a visitor could
  // play a track but had no transport controls. Force the standard bottom mini-player bar.
  useEffect(() => {
    if (isPublicView && view === 'PLAYER') { setIsNanoView(false); setIsNanoDocked(false); }
  }, [isPublicView, view, setIsNanoView, setIsNanoDocked]);

  // Mini player vs the nav pillar. While the pillar rests collapsed (unpinned), there's no room
  // to dock the nano card in it, so the nano FLOATS — but only while media is playing. When
  // nothing has played for a few seconds it gets out of the way, and a play button in the rail
  // brings it back. Pinning the pillar open re-docks the nano card in it.
  const railNanoMode = !isPhoneMode && !isSidebarPinned && !isPublicView && !navLayout.isBar && !shellNext.enabled && !getPlatformInfo().isTV;
  const railNanoModeRef = useRef<boolean | null>(null);
  useEffect(() => {
    const prev = railNanoModeRef.current;
    railNanoModeRef.current = railNanoMode;
    if (prev === railNanoMode) return;
    if (railNanoMode) {
      setIsNanoDocked(false);
      setIsNanoView(true);
    } else if (prev === true && isSidebarPinned) {
      // The user just pinned the pillar open: put the nano card back in it.
      setIsNanoDocked(true);
      setIsNanoView(true);
    }
  }, [railNanoMode, isSidebarPinned, setIsNanoDocked, setIsNanoView]);

  // "Awake" = the floating nano is showing. Playback wakes it; it hides NANO_IDLE_HIDE_MS after
  // playback stops. summonNano (the rail's play button) wakes it until the next play→stop cycle.
  const [nanoAwake, setNanoAwake] = useState(false);
  useEffect(() => {
    if (isPlaying) { setNanoAwake(true); return; }
    const t = setTimeout(() => setNanoAwake(false), NANO_IDLE_HIDE_MS);
    return () => clearTimeout(t);
  }, [isPlaying]);
  const floatingNanoHidden = railNanoMode && !nanoAwake;

  // First-week checklist marks: playing something, tuning a channel, visiting a picked home. Saved on
  // the device and the account (services/firstWeekApi); only the first time hits the network.
  useEffect(() => { if (isPlaying) recordQuest('listen'); }, [isPlaying]);
  useEffect(() => {
    const q = questForView(view, readOnboardingPicks()?.homes ?? []);
    if (q) recordQuest(q);
  }, [view]);

  // Horizontal-bar (Concept C) nav: the floating nano player fights the top bar and hides the
  // transport — keep the full global bottom bar instead. If the user tries to turn nano ON here,
  // revert it and pop a red warning (rather than the controls silently vanishing). Switching INTO
  // bar mode with nano already on just turns it off quietly (barSettledRef guards the warning).
  useEffect(() => {
    if (!navLayout.isBar) { barSettledRef.current = false; return; }
    if (isNanoView || isNanoDocked) {
      setIsNanoView(false);
      setIsNanoDocked(false);
      if (barSettledRef.current) showNavWarning('Nano view unavailable in this view');
    }
    barSettledRef.current = true;
  }, [navLayout.isBar, isNanoView, isNanoDocked, setIsNanoView, setIsNanoDocked, showNavWarning]);

  useEffect(() => {
    setGlobalView(view);
  }, [view, setGlobalView]);

  // Docked nano: it loads collapsed and only WAKES when there's something to control —
  // playback starting, or the user loading a different asset. There is deliberately no idle
  // timer: the old 20s auto-shrink made the UI feel like it was fighting you and stole space
  // mid-task. Collapsing is now an explicit action (the red minimize dash) only.
  const nanoSeenTrackRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!isNanoDocked) return;
    const id = currentTrack?.id ?? null;
    const firstRun = nanoSeenTrackRef.current === undefined;
    // A track restored from a previous session shouldn't pop the player open on arrival —
    // only a genuine change after mount counts as "the user picked something".
    const pickedSomethingNew = !firstRun && id !== null && id !== nanoSeenTrackRef.current;
    nanoSeenTrackRef.current = id;
    if (isPlaying || pickedSomethingNew) setIsMinimized(false);
  }, [isNanoDocked, isPlaying, currentTrack?.id, setIsMinimized]);

  // Persist transcribed scores exported from the Breakdown into Lorea.
  useEffect(() => initLoreaScoreListener(), []);

  // Publish any of this user's scheduled posts that came due while the app was closed (once per sign-in).
  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    import('./services/scheduledPostService').then(m => m.publishDueScheduledPosts(uid)).catch(() => {});
    // Finish an interrupted public<->private post migration, and sync public achievements (opt-out aware).
    import('./services/privatePostsService').then(m => m.resumePendingMigration()).catch(() => {});
    import('./services/publicAchievementsService').then(m => m.maybeSyncPublicAchievements(uid)).catch(() => {});
    // Keep list / custom audiences current (new followers on "Followers except…" posts and live stories).
    import('./services/audienceService').then(m => m.syncAudiencesOnSignIn()).catch(() => {});
  }, [user?.uid]);

  useEffect(() => {
    if (user) {
      const unsubscribe = listenToMyPayItForwardWins(setPifWins);
      
      // Simulate daily selection for admin to keep the feature active in demo
      if (user.email === 'kmoody2003@gmail.com') {
        simulateDailySelection();
      }
      
      return () => unsubscribe();
    } else {
      setPifWins([]);
    }
  }, [user]);

  useEffect(() => {
    const handleStartChat = async (e: any) => {
      const targetUserId = e.detail.userId;
      if (!user || targetUserId === user.uid) return;
      
      try {
        const roomId = await createChatRoom([user.uid, targetUserId], 'PRIVATE');
        setView('CHAT');
        setSelectedChatRoomId(roomId);
      } catch (error) {
        console.error("Failed to start chat:", error);
      }
    };

    window.addEventListener('START_CHAT', handleStartChat);
    
    const handleOpenPIF = () => setIsPIFModalOpen(true);
    window.addEventListener('OPEN_PIF_MODAL', handleOpenPIF);

    const handleNavigate = (e: any) => {
      handleGlobalNavigate(e.detail.target, e.detail.params);
    };
    window.addEventListener('NAVIGATE', handleNavigate);

    const handleOpenDebate = (e: any) => {
      setSelectedDebateId(e.detail.debateId);
      setView('DEBATE_DETAIL');
    };
    window.addEventListener('OPEN_DEBATE', handleOpenDebate);

    const handlePlayLive = (e: any) => {
      setActiveLiveFeed(e.detail.feed);
    };
    window.addEventListener('PLAY_LIVE_FEED', handlePlayLive);

    // Order tracking: open on demand, and auto-open after a store/kiosk checkout returns (?order=success).
    const handleOpenOrders = () => setShowMyOrders(true);
    window.addEventListener('OPEN_MY_ORDERS', handleOpenOrders);
    const handleOpenGarage = () => setShowMyGarage(true);
    window.addEventListener('OPEN_MY_GARAGE', handleOpenGarage);
    const handleOpenCharacter = (e: any) => { if (e.detail?.character) setCharacterProfile(e.detail.character); };
    window.addEventListener('OPEN_CHARACTER_PROFILE', handleOpenCharacter);
    const handleCharacterChat = (e: any) => { if (e.detail?.character) setCharacterChat(e.detail.character); };
    window.addEventListener('OPEN_CHARACTER_CHAT', handleCharacterChat);
    // Open a seller's store (e.g. "Buy" on the in-store Now Playing card / music pulse).
    const handleOpenStore = (e: any) => { const sid = e.detail?.sellerId; if (sid) { setViewedUserId(sid); setView('STORE'); } };
    window.addEventListener('OPEN_STORE', handleOpenStore);
    try {
      if (new URLSearchParams(window.location.search).get('order') === 'success') {
        setShowMyOrders(true);
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch { /* */ }

    // "Log in with Audius" returning via a FULL-PAGE redirect (popup blocked / WebView).
    // The popup path never gets here — index.html hands the code straight to the opener.
    // No-op unless this load carries an Audius OAuth code we started.
    void completeAudiusRedirect();

    // Open the Plajah Pixels visualizer. detail: { album?, track? }. Empty detail
    // (from the Apps page) opens the standalone studio. The wrapper handles any
    // seamless playback start via the global player.
    const handleOpenPixels = (e: any) => {
      // Pixels is a real-time GPU compositor. On a TV it is both undrivable with a remote and
      // far beyond the SoC's budget, so the event is answered with the explanation rather than
      // by opening a view that would crawl. Routing through the view keeps one code path:
      // TV_BLOCKED_VIEWS turns PLAJAH_PIXELS into the notice.
      setPixelsPayload(e?.detail || {});
      setView('PLAJAH_PIXELS');
    };
    window.addEventListener('OPEN_PLAJAH_PIXELS', handleOpenPixels);

    const handleOpenLiveFxLab = () => setView('LIVE_FX_LAB');
    window.addEventListener('OPEN_LIVE_FX_LAB', handleOpenLiveFxLab);
    window.addEventListener('plajah:open-live-fx-lab', handleOpenLiveFxLab);

    const handleOpenFabulaMedia = (e: any) => {
      acceptHandoff('fabula', e?.detail);
      setView('FABULA');
    };
    window.addEventListener('OPEN_FABULA_MEDIA', handleOpenFabulaMedia);

    const handleOpenPixelsMedia = (e: any) => {
      const d = e?.detail;
      const f = d?.file ?? d;
      const mediaUrl = d?.url ?? f?.url ?? (f instanceof Blob ? URL.createObjectURL(f) : undefined);
      setPixelsPayload({ mediaUrl, fileName: d?.name ?? f?.name } as any);
      setView('PLAJAH_PIXELS');
    };
    window.addEventListener('OPEN_PIXELS_MEDIA', handleOpenPixelsMedia);

    const handleOpenCrossoverMedia = (e: any) => {
      acceptHandoff('crossover', e?.detail);
      setView('CROSSOVER');
    };
    window.addEventListener('OPEN_CROSSOVER_MEDIA', handleOpenCrossoverMedia);

    const handleOpenTelaMedia = (e: any) => {
      setView('TELA');
    };
    window.addEventListener('OPEN_TELA_MEDIA', handleOpenTelaMedia);

    const handleOpenMachineAtlas = () => { setView('MACHINE_ATLAS'); };
    window.addEventListener('OPEN_MACHINE_ATLAS', handleOpenMachineAtlas);

    const handleOpenUniversalVideo = (e: any) => {
      if (e.detail) {
        setActiveUniversalVideo({
          file: e.detail.file,
          folderFiles: e.detail.folderFiles,
          video: e.detail.video,
          album: e.detail.album,
          context: e.detail.context,
          title: e.detail.title,
        });
      }
    };
    window.addEventListener('OPEN_UNIVERSAL_VIDEO_PLAYER', handleOpenUniversalVideo);

    // A scripture chip anywhere on the platform opens the reader at its passage.
    const handleOpenBible = (e: Event) => {
      const id = (e as CustomEvent)?.detail?.refId;
      setBibleRefId(typeof id === 'string' ? id : null);
      setView('BIBLE');
    };
    window.addEventListener('OPEN_BIBLE', handleOpenBible);

    // Browse entry: open the Sacred Library HUB (the faith picker), not straight to a wing.
    // (OPEN_BIBLE stays the scripture deep-link into Lectio/Christianity.)
    const handleOpenSacredLibrary = () => setView('SACRED_LIBRARY');
    window.addEventListener('OPEN_SACRED_LIBRARY', handleOpenSacredLibrary);

    const handleOpenAmbo = () => setView('AMBO' as AppView);
    window.addEventListener('OPEN_AMBO', handleOpenAmbo);

    const handleOpenFollowAlong = (e: Event) => {
      const id = (e as CustomEvent)?.detail?.sessionId;
      setFollowSessionId(typeof id === 'string' ? id : null);
      setView('FOLLOW_ALONG' as AppView);
    };
    window.addEventListener('OPEN_FOLLOW_ALONG', handleOpenFollowAlong);

    const handleOpenVespers = (e: Event) => {
      const id = (e as CustomEvent)?.detail?.recapId;
      if (typeof id !== 'string') return;
      setVespersRecapId(id);
      setView('VESPERS' as AppView);
    };
    window.addEventListener('OPEN_VESPERS', handleOpenVespers);

    const handleOpenTeleprompter = () => setView('TELEPROMPTER');
    window.addEventListener('OPEN_TELEPROMPTER', handleOpenTeleprompter);

    const handleOpenSpatialMixer = () => setView('SPATIAL_MIXER' as AppView);
    window.addEventListener('OPEN_SPATIAL_MIXER', handleOpenSpatialMixer);

    const handleOpenChoraMixer = () => setView('CHORA_MIXER' as AppView);
    window.addEventListener('OPEN_CHORA_MIXER', handleOpenChoraMixer);

    const handleOpenMediaConverter = () => setView('MEDIA_CONVERTER' as AppView);
    window.addEventListener('OPEN_MEDIA_CONVERTER', handleOpenMediaConverter);

    const handleOpenTranscriptGraphics = () => setView('TRANSCRIPT_GRAPHICS' as AppView);
    window.addEventListener('OPEN_TRANSCRIPT_GRAPHICS', handleOpenTranscriptGraphics);

    // DJ Console — the standalone DJ app (still launchable from any Album view).
    const handleOpenDJConsole = () => setView('DJ_CONSOLE' as AppView);
    window.addEventListener('OPEN_DJ_CONSOLE', handleOpenDJConsole);

    // Melos Beats — the Chora DAW room (pads + step sequencer + timeline, .dawproject in/out).
    // detail: { grooveId?, productionId?, sampleUrl?, sampleName? } — productionId is the
    // future Melos-shell hook; sampleUrl lets Chora send a sound straight to a pad.
    const handleOpenMelosBeats = (e: Event) => {
      setMelosBeatsPayload((e as CustomEvent)?.detail || null);
      setView('MELOS_BEATS' as AppView);
    };
    window.addEventListener('OPEN_MELOS_BEATS', handleOpenMelosBeats);

    // The Post Man — dispatched from the Mail tab inside ChatSystem, which is a
    // narrow sidebar and only shows a summary of the mailbox.
    // detail (optional) is a PostmanIntent; PostmanApp reads it from services/postman/postmanIntent.
    const handleOpenPostman = () => setView('POSTMAN');
    window.addEventListener('OPEN_POSTMAN', handleOpenPostman);
    // Open someone's profile from anywhere (the Post Man calendar's "from <creator>").
    const handleVisitUserEvent = (e: Event) => { const uid = (e as CustomEvent)?.detail?.uid; if (uid) void handleVisitUser(uid); };
    window.addEventListener('plajah:visit-user', handleVisitUserEvent);

    // Smart Director — multi-camera auto-production. detail: { productionId?, event? }.
    const handleOpenSmartDirector = (e: Event) => { setSmartDirectorPayload((e as CustomEvent)?.detail || {}); setView('SMART_DIRECTOR' as AppView); };
    window.addEventListener('OPEN_SMART_DIRECTOR', handleOpenSmartDirector);

    // Learn chips — deep-link any content into its Labs discipline. detail: { disciplineId }.
    const handleOpenLabsDiscipline = (e: Event) => {
      const id = (e as CustomEvent)?.detail?.disciplineId;
      if (id) { setLabsDiscipline(id); setView('PLAJAH_LABS' as AppView); }
    };
    window.addEventListener('OPEN_LABS_DISCIPLINE', handleOpenLabsDiscipline);

    // Plajah Build launch contract (services/stem/launch.ts): the request is already parked in
    // sessionStorage['plajah:pendingBuild']; the Build hub reads it. App only switches the view.
    const handleOpenBuild = () => setView('PLAJAH_BUILD' as AppView);
    window.addEventListener('plajah:openBuild', handleOpenBuild);

    // Language Arts: open a classic in the Lorea reader, or a Chora Vault shelf. See services/loreaOpen.ts.
    const handleOpenLoreaBook = (e: Event) => {
      const album = (e as CustomEvent)?.detail?.album;
      if (album) { setSelectedBook(album); setView('BOOK_READER' as AppView); }
    };
    const handleOpenChoraVault = () => { setMusicInitialTab('VAULT'); setView('MUSIC' as AppView); };
    const handleOpenNotes = () => { setView('NOTES' as AppView); };
    window.addEventListener('OPEN_NOTES', handleOpenNotes);
    window.addEventListener('OPEN_LOREA_BOOK', handleOpenLoreaBook);
    window.addEventListener('OPEN_CHORA_VAULT', handleOpenChoraVault);

    const handleOpenBrandActivation = () => { if (!user) { loginWithGoogle(); return; } setShowBrandActivation(true); };
    window.addEventListener('OPEN_BRAND_ACTIVATION', handleOpenBrandActivation);

    // Audius artist navigation (related-artists, artist links) → the artist landing page.
    // Social posts only know the author's Audius id, so a detail without follower/track counts is resolved first.
    const handleAudiusArtist = async (e: Event) => {
      const a = (e as CustomEvent).detail;
      if (!a?.id) return;
      const full = typeof a.followerCount === 'number' ? a : await fetchAudiusArtistById(String(a.id)).catch(() => null);
      if (!full) return;
      setAudiusArtist(full); setSelectedAlbum(null); setView('AUDIUS_ARTIST' as AppView);
    };
    window.addEventListener('audius-artist', handleAudiusArtist);

    // Open a specific live stream from anywhere (e.g. a "Live now" post in the social feed).
    // Mirrors the ?livestream=<id> deep-link's open logic.
    const handleOpenLivestream = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (!d.streamId) return;
      setActiveLiveFeed({ id: d.streamId, streamId: d.streamId, url: `livestream:${d.streamId}`, status: 'LIVE', isPublic: true, ownerId: d.ownerId || '', ownerName: d.ownerName || '', title: d.title || 'Live Stream', timestamp: Date.now() } as any);
    };
    window.addEventListener('OPEN_LIVESTREAM', handleOpenLivestream);

    // Open the Album Creator seeded with a prebuilt release (e.g. a Spatial Mixer → Chora publish).
    const handleOpenAlbumCreator = (e: Event) => {
      const seed = (e as CustomEvent).detail?.album;
      if (seed) setEditingAlbum(seed);
      setShowCreator(true);
    };
    window.addEventListener('OPEN_ALBUM_CREATOR', handleOpenAlbumCreator);

    // Open Fabula (e.g. after a Pixels → Fabula export; Fabula reads the idb handoff on boot).
    const handleOpenFabula = () => setView('FABULA' as AppView);
    window.addEventListener('OPEN_FABULA', handleOpenFabula);

    // License a Chora song for a film: pick a Fabula project, license + drop it into
    // that film's Media Pool. detail: { track, album }.
    const handleLicenseForFilm = (e: Event) => {
      if (!user) { loginWithGoogle(); return; }
      const d = (e as CustomEvent).detail;
      if (d?.track && d?.album) setLicenseForFilm({ track: d.track, album: d.album });
    };
    window.addEventListener('OPEN_LICENSE_FOR_FILM', handleLicenseForFilm);

    const handleOpenAudiobookPavilion = (e: any) => {
      const bookData = e.detail?.book;
      if (bookData) {
        setSelectedBook(null);
        setMusicInitialTab('AUDIO_BOOKS');
        setView('MUSIC');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('OPEN_AUDIOBOOK_TRACK', {
            detail: { book: bookData, chapterIndex: e.detail?.chapterIndex || 0 }
          }));
        }, 100);
      }
    };
    window.addEventListener('OPEN_AUDIOBOOK_PAVILION', handleOpenAudiobookPavilion);

    const handleOpenLoreaReader = (e: any) => {
      const bookData = e.detail?.book;
      const targetChapterIndex = typeof e.detail?.chapterIndex === 'number'
        ? e.detail.chapterIndex
        : (typeof bookData?.initialChapterIndex === 'number' ? bookData.initialChapterIndex : 0);

      if (bookData) {
        let albumData: Album;
        if (bookData.bookChapters && bookData.bookChapters.length > 0) {
          albumData = {
            ...bookData,
            type: 'BOOK',
            subType: bookData.subType || 'BOOK',
            initialChapterIndex: targetChapterIndex,
            skipOpeningScene: true,
          };
        } else if (bookData.tracks) {
          albumData = {
            ...bookData,
            type: 'BOOK',
            subType: 'BOOK',
            initialChapterIndex: targetChapterIndex,
            skipOpeningScene: true,
            bookChapters: bookData.tracks.map((t: any, i: number) => ({
              id: t.id || `ch-${i}`,
              chapterNumber: i + 1,
              title: t.title,
              content: t.content || t.text || '',
              audioUrl: t.url,
            })),
          };
        } else {
          albumData = {
            id: bookData.id,
            title: bookData.title,
            artist: bookData.artist,
            coverImage: bookData.thumbnailUrl || bookData.coverImage,
            type: 'BOOK',
            subType: 'BOOK',
            genre: bookData.genre || 'Classic Literature',
            description: bookData.description,
            createdAt: Date.now(),
            formats: bookData.formats,
            initialChapterIndex: targetChapterIndex,
            skipOpeningScene: true,
            bookChapters: bookData.chapters?.map((c: any, i: number) => ({
              id: c.id || `ch-${i}`,
              chapterNumber: c.chapterNumber || i + 1,
              title: c.title,
              content: c.content || c.text || '',
              audioUrl: c.url,
            })) || [],
          };
        }

        const bookId = albumData.id || bookData.id;
        if (bookId) {
          try {
            localStorage.setItem(`lorea_pos_${bookId}`, JSON.stringify({ chapter: targetChapterIndex, page: 0 }));
          } catch {}
        }

        setSelectedBook(albumData);
        setView('BOOK_READER');
      }
    };
    window.addEventListener('OPEN_LOREA_READER', handleOpenLoreaReader);

    return () => {
      window.removeEventListener('START_CHAT', handleStartChat);
      window.removeEventListener('OPEN_PIF_MODAL', handleOpenPIF);
      window.removeEventListener('OPEN_DEBATE', handleOpenDebate);
      window.removeEventListener('NAVIGATE', handleNavigate);
      window.removeEventListener('PLAY_LIVE_FEED', handlePlayLive);
      window.removeEventListener('OPEN_MY_ORDERS', handleOpenOrders);
      window.removeEventListener('OPEN_MY_GARAGE', handleOpenGarage);
      window.removeEventListener('OPEN_CHARACTER_PROFILE', handleOpenCharacter);
      window.removeEventListener('OPEN_CHARACTER_CHAT', handleCharacterChat);
      window.removeEventListener('OPEN_STORE', handleOpenStore);
      window.removeEventListener('OPEN_PLAJAH_PIXELS', handleOpenPixels);
      window.removeEventListener('OPEN_LIVE_FX_LAB', handleOpenLiveFxLab);
      window.removeEventListener('plajah:open-live-fx-lab', handleOpenLiveFxLab);
      window.removeEventListener('OPEN_BIBLE', handleOpenBible);
      window.removeEventListener('OPEN_SACRED_LIBRARY', handleOpenSacredLibrary);
      window.removeEventListener('OPEN_TELEPROMPTER', handleOpenTeleprompter);
      window.removeEventListener('OPEN_SPATIAL_MIXER', handleOpenSpatialMixer);
      window.removeEventListener('OPEN_CHORA_MIXER', handleOpenChoraMixer);
      window.removeEventListener('OPEN_MEDIA_CONVERTER', handleOpenMediaConverter);
      window.removeEventListener('OPEN_TRANSCRIPT_GRAPHICS', handleOpenTranscriptGraphics);
      window.removeEventListener('OPEN_DJ_CONSOLE', handleOpenDJConsole);
      window.removeEventListener('OPEN_MELOS_BEATS', handleOpenMelosBeats);
      window.removeEventListener('OPEN_POSTMAN', handleOpenPostman);
      window.removeEventListener('plajah:visit-user', handleVisitUserEvent);
      window.removeEventListener('OPEN_SMART_DIRECTOR', handleOpenSmartDirector);
      window.removeEventListener('OPEN_LABS_DISCIPLINE', handleOpenLabsDiscipline);
      window.removeEventListener('plajah:openBuild', handleOpenBuild);
      window.removeEventListener('OPEN_NOTES', handleOpenNotes);
      window.removeEventListener('OPEN_LOREA_BOOK', handleOpenLoreaBook);
      window.removeEventListener('OPEN_CHORA_VAULT', handleOpenChoraVault);
      window.removeEventListener('OPEN_BRAND_ACTIVATION', handleOpenBrandActivation);
      window.removeEventListener('audius-artist', handleAudiusArtist);
      window.removeEventListener('OPEN_LIVESTREAM', handleOpenLivestream);
      window.removeEventListener('OPEN_ALBUM_CREATOR', handleOpenAlbumCreator);
      window.removeEventListener('OPEN_FABULA', handleOpenFabula);
      window.removeEventListener('OPEN_LICENSE_FOR_FILM', handleLicenseForFilm);
      window.removeEventListener('OPEN_AUDIOBOOK_PAVILION', handleOpenAudiobookPavilion);
      window.removeEventListener('OPEN_LOREA_READER', handleOpenLoreaReader);
    };
  }, [user]);

  // Nibble invite links (?nibble=<code>): once signed in, link the invitee to the
  // inviter as partner. If not signed in yet, stash the code for after login.
  const nibbleHandledRef = useRef(false);
  useEffect(() => {
    const code = pendingNibbleCode() || (typeof localStorage !== 'undefined' ? localStorage.getItem('pending_nibble') : null);
    if (!code || nibbleHandledRef.current) return;
    if (!user) { try { localStorage.setItem('pending_nibble', code); } catch { /* private mode */ } return; }
    nibbleHandledRef.current = true;
    (async () => {
      try {
        const prof = userProfile || await fetchUserProfile(user.uid);
        if (!prof) { nibbleHandledRef.current = false; return; }
        const res = await acceptNibbleInvite(code, prof);
        try { localStorage.removeItem('pending_nibble'); } catch { /* ignore */ }
        try { const u = new URL(window.location.href); u.searchParams.delete('nibble'); window.history.replaceState({}, '', u.toString()); } catch { /* ignore */ }
        if (res.ok) { alert(`You're linked with ${res.inviterName} on Plajah 💞 Open your profile to confirm and start Nibbles together.`); setView('CREATOR'); }
        else if (res.reason) { alert(res.reason); }
      } catch { nibbleHandledRef.current = false; }
    })();
  }, [user, userProfile]);

  useEffect(() => {
    const checkDevice = () => {
      const ua = navigator.userAgent;
      const mobile = (
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
        (ua.includes('Mac') && navigator.maxTouchPoints > 1) || // iPad OS 13+
        window.innerWidth < 768
      );
      // TV is decided by usePlatform (native leanback flag → OEM tokens → input shape),
      // NOT by a UA keyword list here. The old local copy tested "mobile" first, that test
      // matches /Android/i, and so every Android TV took the phone branch and never reached
      // the TV check — which is exactly why the APK booted into the mobile UI on a TV.
      const isTV = getPlatformInfo().isTV;
      setIsMobile(mobile && !isTV);

      // The colour theme (TV, phone, desktop, per-app) is decided by the theme resolver effect
      // below from isMobile + view + saved preferences — not here.
    };
    checkDevice();
    window.addEventListener('resize', checkDevice);
    return () => window.removeEventListener('resize', checkDevice);
  }, [view]);

  // The "More" sheet retracts after a stretch of inactivity. Only interaction WITH the sheet or the
  // tab bar keeps it open - window-level scroll / mouse-move noise (video, URL bar, emulated
  // hover) used to reset the timer forever, so on phones it never closed. Typing in its search
  // box pauses the timer; leaving the field restarts it. A tap outside dismisses it at once.
  useEffect(() => {
    if (!isBottomSectionExpanded) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      if (timeout) clearTimeout(timeout);
      if (drawerSearchFocused) return;
      timeout = setTimeout(() => setIsBottomSectionExpanded(false), 8000);
    };
    const inside = (e: Event) => {
      const t = e.target as Element | null;
      return !!t && typeof t.closest === 'function' && !!t.closest('[data-more-sheet], [data-mobile-tabbar]');
    };
    const onActivity = (e: Event) => { if (inside(e)) arm(); };
    const onOutside = (e: Event) => { if (!inside(e)) setIsBottomSectionExpanded(false); };
    arm();
    document.addEventListener('pointerdown', onActivity, true);
    document.addEventListener('scroll', onActivity, true);
    document.addEventListener('keydown', arm, true);
    document.addEventListener('pointerdown', onOutside, true);
    return () => {
      if (timeout) clearTimeout(timeout);
      document.removeEventListener('pointerdown', onActivity, true);
      document.removeEventListener('scroll', onActivity, true);
      document.removeEventListener('keydown', arm, true);
      document.removeEventListener('pointerdown', onOutside, true);
    };
  }, [isBottomSectionExpanded, drawerSearchFocused]);

  const handleExperiencePicked = async (mode: ExperienceMode) => {
    setShowExperiencePicker(false);
    if (user) {
      updateUserProfile(user.uid, {
        experienceMode: mode,
        hasCompletedOnboarding: true,
      } as any).catch(() => {});
    }
    const expRouteMap: Record<ExperienceMode, AppView> = {
      RAW_DOG:          'DASHBOARD',
      MUSIC_CREATOR:    'MUSIC',
      WRITER:           'BOOKS',
      SPORTS_FAN:       'PLAJAH_SPORTS',
      STORY_TELLER:     'MOVIES_TV',
      CONTENT_CREATOR:  'VIDEOS',
      SCIENCE_ENGINEER: 'PLAJAH_LABS',
    };
    setView(expRouteMap[mode]);
    // Show feature highlights tour immediately after experience picker
    // The feature tour is off by default on TV: it is built for taps, it traps a remote in a
    // flow that is hard to dismiss with a D-pad, and it is the first thing a viewer sees on a
    // 10-foot screen. Reachable from settings if someone wants it.
    if (!getPlatformInfo().isTV) setTimeout(() => setShowOnboarding(true), 400);
  };

  // Where "in" is on this device — the single answer shared by the Enter button and by the
  // Back-out-of-LANDING escape, so the two can never disagree about where home is.
  const resolveHomeDestination = (opts?: { personal?: boolean; profile?: any }): { view: AppView; theme: ThemeType } => {
    const isTV = getPlatformInfo().isTV;
    // A television opens on its home destination — Taleo by default, so the app behaves like
    // a streaming service rather than dropping the viewer into a creation hub.
    if (isTV) return { view: getTvHome() as AppView, theme: 'BIG_SCREEN' };
    const p = opts?.profile || effectiveProfile || userProfile;
    // Came in through the Elevate door once → the Elevate landing is home, whichever login they
    // use now (services/portalEntry). Picking "Personal" on the door chooser skips it.
    if (!opts?.personal && (isElevateHome() || (p as any)?.elevateHome) && !(p as any)?.isChild && (p as any)?.accountType !== 'CHILD') {
      return { view: 'PLAJAH_ELEVATE', theme };
    }
    if (isEducationAccount(p) || (p as any)?.accountType === 'PARENT') {
      const studentLike = (p as any)?.accountType === 'STUDENT' || (p as any)?.accountType === 'CHILD' || (p as any)?.isChild
        || (p as any)?.childState === 'SCHOOL_PROVISIONED' || !!(p as any)?.provisionedByTeacherUid;
      return { view: studentLike ? 'STUDENT_HOME' : 'ACADEMIA_HOME', theme };
    }
    // Plajah Social is the main street (12-05): phones and desktops open on the feed; Front Row,
    // Chora and every other app are launch points off it.
    return { view: 'FEED', theme };
  };

  const handleEnterApp = () => {
    setPortalChooser(false);
    const { view: home, theme: homeTheme } = resolveHomeDestination();
    setView(home);
    if (homeTheme !== theme) setTheme(homeTheme);
    if (getPlatformInfo().isTV) {
      // Refresh the Android TV home-screen "continue watching" row from cross-device history.
      // No-op on non-Android-TV; deferred so it never competes with first paint.
      import('./services/watchHistoryService')
        .then(m => setTimeout(() => m.reconcileWatchNext().catch(() => {}), 3000))
        .catch(() => {});
    }
  };

  // A landing-page door (Personal / Academia / Elevate / Business & Work / Productions): its
  // sign-in, a signed-in tap on it, or the 5-second door chooser all land here.
  const enterPortal = async (entry: PortalEntry, profileArg?: any) => {
    consumePortalSignIn();
    setPortalChooser(false);
    const u = auth.currentUser;
    if (!u || u.isAnonymous) { handleEnterApp(); return; }
    const p = profileArg || effectiveProfile || userProfile;
    const go = (v: AppView, persona: PersonaKey) => {
      setActivePersonaKey(persona);
      setActivePersonaKeyLocal(persona);
      setIsMediaPlajahMode(false);
      setView(v);
    };
    switch (entry.portal) {
      case 'personal': {
        const { view: home, theme: homeTheme } = resolveHomeDestination({ personal: true, profile: p });
        go(home, 'personal');
        if (homeTheme !== theme) setTheme(homeTheme);
        return;
      }
      case 'academia': {
        if (!(isEducationAccount(p) || (p as any)?.accountType === 'PARENT')) { go('ACADEMIA_LANDING', 'academic'); return; }
        const studentLike = (p as any)?.accountType === 'STUDENT' || (p as any)?.accountType === 'CHILD' || (p as any)?.isChild
          || (p as any)?.childState === 'SCHOOL_PROVISIONED' || !!(p as any)?.provisionedByTeacherUid;
        go(studentLike ? 'STUDENT_HOME' : 'ACADEMIA_HOME', 'academic');
        return;
      }
      case 'research':
        askResearch(entry.intent === 'join' ? { join: true } : {});
        go('PLAJAH_LABS', 'academic');
        return;
      case 'elevate': {
        persistElevateHome(u.uid, p).catch(() => {});
        if (entry.intent && entry.intent !== 'hub') {
          go('PLAJAH_ELEVATE', 'elevate');
          setElevateGateway({ mode: entry.intent as 'claim' | 'join' | 'create', orgKey: entry.orgKey, memberNumber: entry.memberNumber });
          return;
        }
        const orgId = await resolveElevateHubOrgId(u.uid).catch(() => null);
        if (orgId) { setOrgHubInitial({ orgId, fromElevate: true }); go('ORG_HUB', 'elevate'); }
        else go('PLAJAH_ELEVATE', 'elevate');
        return;
      }
      case 'business': {
        // Employees open their workplace's org hub; owners (and anyone setting up) the Business dashboard.
        const orgId = entry.intent === 'owner' ? null : await resolveWorkplaceOrgId(u.uid).catch(() => null);
        if (orgId) { setOrgHubInitial({ orgId }); go('ORG_HUB', 'business'); }
        else go('BUSINESS_DASHBOARD', 'business');
        return;
      }
      case 'productions':
        go(entry.intent === 'film' ? 'FABULA' : 'CREATOR_HUB', 'creative');
        return;
    }
  };
  enterPortalRef.current = enterPortal;

  // The Back-out-of-LANDING escape (declared above the popstate listener, which is registered
  // on mount and so can't close over anything defined down here).
  //
  // setViewInternal + replaceState, deliberately NOT setView: pushing a fresh entry would leave
  // LANDING sitting underneath us, so the next Back press would pop straight back into this
  // handler and bounce forever instead of leaving the app. Rewriting the bottom entry means one
  // more Back exits, which is what a person pressing Back actually wants.
  landingEscapeRef.current = () => {
    const { view: home, theme: homeTheme } = resolveHomeDestination();
    setViewInternal(home);
    if (homeTheme !== theme) setTheme(homeTheme);
    window.history.replaceState({ view: home }, '', window.location.pathname + window.location.search + window.location.hash);
  };

  const handleSelectItem = (item: any) => {
    setIsMediaPlajahMode(false);
    const subType = item.subType || '';
    const genre = item.genre || '';
    const TALEO_GENRES = ['Movie', 'Movies', 'Short Film', 'Short', 'Teaser', 'Trailer', 'Feature Film'];
    const isMovie = item.category === 'MOVIE' || subType === 'MOVIE' || subType === 'Movie' || subType === 'Short Film' || TALEO_GENRES.includes(genre);
    const isTV = subType === 'TV_SERIES' || subType === 'TV Series' || genre === 'TV Series';
    const isLive = item.ownerName && item.url && item.status !== undefined;

    if (isLive) {
      setActiveLiveFeed(item);
      return;
    }

    if (item.type === 'BOOK') {
      setSelectedBook(item);
      setSelectedAlbum(null);
      setSelectedVideo(null);
      setSelectedGame(null);
      setView('BOOK_READER');
    } else if (isMovie || isTV) {
      setSelectedMovieItem(item);
      setView('MOVIE_UX');
    } else if (item.subType === 'MIX') {
      // Chora Mixes — long-form DJ set gets its own dedicated player (waveform + Pixels auto-show).
      setSelectedAlbum(item);
      setSelectedVideo(null);
      setSelectedGame(null);
      setView('MIX_PLAYER');
    } else if (item.tracks) {
      // Show release countdown page for scheduled albums that haven't dropped yet,
      // unless the current user is the owner (they can always preview their own work).
      const isUnreleased = item.isScheduled && item.releaseDate && item.releaseDate > Date.now();
      const isOwner = user && item.ownerId && user.uid === item.ownerId;
      if (isUnreleased && !isOwner) {
        setCountdownInitialAlbum(item as Album);
        setCountdownAlbumId(item.id);
        return;
      }
      setSelectedAlbum(item);
      setSelectedVideo(null);
      setSelectedGame(null);
      setView('PLAYER');
    } else {
      setSelectedVideo(item);
      setSelectedAlbum(null);
      setSelectedGame(null);
      setView('PLAYER');
    }
  };

  // ── Native Windows Media Routing (Chora Album View for Audio, Photos Experience for Visual Media, Universal Video Player for Video) ──
  useEffect(() => {
    const route = ({ activeFile, folderFiles, mediaKind }: { activeFile: WindowsPickedFile; folderFiles: WindowsPickedFile[]; mediaKind?: string }) => {
      const toStage = (f: WindowsPickedFile): StageMediaItem => ({
        name: f.name,
        fullPath: f.fullPath,
        folderPath: f.folderPath,
        url: f.url,
        size: f.size,
        lastModified: f.lastModified,
        mediaKind: (f.mediaKind || mediaKind || f.kind) as any,
        isLocal: true,
        locationKind: 'local',
      });
      const list = (folderFiles && folderFiles.length > 0 ? folderFiles : [activeFile]).map(toStage);
      setIsMediaPlajahMode(false);
      setActiveUniversalVideo(null);
      setActivatedNativeFile(null);
      setPhotosInitialFile(null);
      setActivatedStagePlaylist(list);
      setActivatedStageItem(toStage(activeFile));
    };
    // Windows: a file opened into this live window. Android: "Open with" while Plajah is running
    // (cold "Open with" boots the LocalMediaLaunch shell instead — see index.tsx).
    const offWin = onMediaFileActivated(route);
    const offAndroid = onLaunchMedia(route);
    return () => { offWin(); offAndroid(); };
  }, [handleSelectItem, playTrack, setView]);

  // A church / org home-screen icon (Android pinned shortcut, Windows shortcut) tapped while Plajah is running.
  // A shared plajah.com link tapped while the Android app is running: reload at that path so the
  // boot deep-link handler opens it (a playlist's track list, a song, a profile) instead of leaving
  // the user wherever they were.
  useEffect(() => onLaunchLink(path => {
    try { window.location.assign(window.location.origin + path); } catch {}
  }), []);

  useEffect(() => onLaunchOrg(orgId => {
    setIsMediaPlajahMode(false);
    setActivatedNativeFile(null);
    setOrgHubInitial({ orgId, give: false });
    setView('ORG_HUB');
  }), [setView]);

  // An experience launcher icon (Chora, Reello, …) tapped while Plajah is already running.
  useEffect(() => onLaunchExperience(slug => {
    const target = experienceView(slug);
    if (!target) return;
    if (slug === 'museion') askResearch();
    setIsMediaPlajahMode(false);
    setActivatedNativeFile(null);
    setView(target);
  }), [setView]);

  useEffect(() => { if (view !== 'TELA') setTelaStartNew(false); }, [view]);

  // Social's launch router (services/social/launch.ts) opens an app by the same slugs as the launcher icons.
  useEffect(() => {
    const open = (e: Event) => {
      const slug = (e as CustomEvent<{ slug?: string }>).detail?.slug, target = experienceView(slug);
      if (!target) return;
      if (slug === 'museion') askResearch();
      setIsMediaPlajahMode(false);
      setView(target);
    };
    window.addEventListener(OPEN_EXPERIENCE_EVENT, open);
    return () => window.removeEventListener(OPEN_EXPERIENCE_EVENT, open);
  }, [setView]);

  // Reello department channel pages (components/reello/ReelloDeptChannelPage) open videos and streams
  // from anywhere: 'plajah:open-video' { videoId } and 'plajah:open-live-feed' { feed }.
  const selectItemRef = useRef(handleSelectItem);
  selectItemRef.current = handleSelectItem;
  useEffect(() => {
    const onVideo = async (e: Event) => {
      const id = (e as CustomEvent<{ videoId?: string }>).detail?.videoId;
      if (!id) return;
      const m = await import('./services/backendService');
      const v = await m.fetchVideoById(id).catch(() => null);
      if (v) selectItemRef.current(v);
    };
    const onLive = (e: Event) => { const f = (e as CustomEvent<{ feed?: LiveFeed }>).detail?.feed; if (f) setActiveLiveFeed(f); };
    // A Cinema title shared into chat (components/chat/ChatEmbedCard): resolve it the way /share?type=movie does.
    const onMovie = async (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      const m = await import('./services/backendService');
      let it: any = await m.fetchProjectFromCloud(id).catch(() => null);
      if (!it) it = await m.fetchVideoById(id).catch(() => null);
      if (!it) {
        try {
          const arch = await import('./services/archiveContentService');
          const raw = await arch.fetchArchiveVideoById(id);
          if (raw) it = arch.archiveVideoToAlbum(raw);
        } catch { /* not an archive title */ }
      }
      if (it) { setSelectedMovieItem(it); setView('MOVIE_UX'); }
    };
    window.addEventListener('plajah:open-video', onVideo);
    window.addEventListener('plajah:open-live-feed', onLive);
    window.addEventListener('plajah:open-movie', onMovie);
    // A Lorea book opened from Social (services/social/launch.ts): straight into the reader, else the shelf.
    const onBook = async (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      const m = await import('./services/backendService');
      const b = await m.fetchProjectFromCloud(id).catch(() => null);
      if (b) { setSelectedAlbum(null); setSelectedVideo(null); setSelectedBook(b as Album); setView('BOOK_READER'); }
      else setView('BOOKS');
    };
    window.addEventListener('plajah:open-book', onBook);
    return () => {
      window.removeEventListener('plajah:open-book', onBook);
      window.removeEventListener('plajah:open-video', onVideo);
      window.removeEventListener('plajah:open-live-feed', onLive);
      window.removeEventListener('plajah:open-movie', onMovie);
    };
  }, []);

  // A local video the user wants to share: sharing means uploading it to Reello, so open the upload flow
  // with the file filled in (VideoManager shows the rights declaration before anything uploads).
  const handleUploadLocalToReello = async (f: WindowsPickedFile) => {
    if (!user) { loginWithGoogle(); return; }
    try {
      const blob = await (await fetch(f.url)).blob();
      const file = new File([blob], f.name, { type: blob.type || 'video/mp4', lastModified: f.lastModified || Date.now() });
      setActiveUniversalVideo(null);
      setIsMediaPlajahMode(false);
      // The Upload Studio asks for the rights declaration itself before anything uploads.
      openReelloUploader({ files: [file] });
    } catch (e) {
      console.error('[Reello upload] could not read the local file', e);
      alert('Could not read that file. Try uploading it from Reello directly.');
    }
  };

  const handleGlobalNavigate = async (target: string, params?: any) => {
    if (target !== 'PLAYER') {
      setIsMediaPlajahMode(false);
    }
    if (target === 'PLAN') {
      window.dispatchEvent(new CustomEvent('plajah:openPlan', { detail: { taskId: params?.taskId, projectId: params?.projectId } }));
      return;
    }
    if (target === 'LIBRARY') {
      if (!user) {
        setView('DASHBOARD');
        alert('Please sign in to access your library');
        return;
      }
      setViewedUserId(user.uid);
      setInitialProfileTab('LIBRARY');
      setView('USER_PROFILE');
      window.history.replaceState({ view: 'USER_PROFILE' }, '', `/profile/${user.uid}`);
    } else if (target === 'DASHBOARD') {
      handleBackToDashboard();
    } else if (target === 'LANDING') {
      setView('LANDING');
    } else if (target === 'WELCOME_PACKAGE') {
      setView('WELCOME_PACKAGE');
    } else if (target === 'USER_PROFILE') {
      if (user) {
        handleVisitUser(user.uid);
      } else {
        const signedInUser = await loginWithGoogle();
        if (signedInUser) {
          handleVisitUser(signedInUser.uid);
        }
      }
    } else if (target === 'SEARCH') {
      setSearchQuery(params?.query || '');
      setView('SEARCH');
    } else if (target === 'RADIO') {
      setSelectedRadioArtistId(params?.artistId);
      setView('RADIO');
    } else if (target === 'CHAT') {
      setView('CHAT');
    } else if (target === 'SETTINGS') {
      if (!user) { loginWithGoogle(); return; }
      if (params?.tab) setDashboardInitialTab(params.tab);
      setView('CREATOR');
    } else if (target === 'CREATOR') {
      if (!user) {
        loginWithGoogle();
        return;
      }
      if (params?.editingAlbum) {
        setEditingAlbum(params.editingAlbum);
      }
      if (params?.creatorInitialType) {
        setCreatorInitialType(params.creatorInitialType);
      }
      setShowCreator(true);
    } else if (target === 'CONTENT_MANAGER') {
      // Open the account dashboard directly on the content Asset Manager tab.
      if (!user) { loginWithGoogle(); return; }
      setDashboardInitialTab('ASSETS');
      setView('CREATOR');
    } else if (target === 'BRAND_ACTIVATION') {
      if (!user) { loginWithGoogle(); return; }
      setShowBrandActivation(true);
    } else if (target === 'COMIC_MUSEUM') {
      setView('COMIC_MUSEUM');
    } else if (target === 'LICENSE_REQUESTS') {
      if (!user) { loginWithGoogle(); return; }
      setView('LICENSE_REQUESTS');
    } else if (target === 'BOOK_STUDIO' || target === 'COMIC_STUDIO') {
      setView('BOOK_STUDIO');
    } else if (target === 'SANCTUARY_HUB') {
      setView('SANCTUARY_HUB');
    } else if (target === 'SANCTUARY') {
      setViewedUserId(params?.artistId || user?.uid);
      setView('SANCTUARY');
    } else if (target === 'STORE_HUB') {
      setView('STORE_HUB');
    } else if (target === 'STORE') {
      setView('STORE');
    } else if (target === 'GARAGE_SALE') {
      setView('GARAGE_SALE');
    } else if (target === 'PLAJAH_BUSINESS') {
      setView('PLAJAH_BUSINESS');
    } else if (target === 'BUSINESS_DASHBOARD') {
      setView('BUSINESS_DASHBOARD');
    } else if (target === 'TERRA') {
      setView('TERRA');
    } else if (target === 'TERRA_MAP') {
      setView('TERRA_MAP');
    } else if (target === 'TERRA_STUDIO') {
      setTerraStudioParcel(params?.terraTarget?.parcelId);
      setView('TERRA_STUDIO');
    } else if (target === 'TERRA_SCOUT') {
      setView('TERRA_SCOUT');
    } else if (target === 'TERRA_LAW') {
      setTerraLawTarget(params?.terraLaw || null);
      setView('TERRA_LAW');
    } else if (target === 'TERRA_FILM') {
      setView('TERRA_FILM');
    } else if (target === 'TERRA_FEED') {
      setView('TERRA_FEED');
    } else if (target === 'TERRA_LISTINGS') {
      setView('TERRA_LISTINGS');
    } else if (target === 'TERRA_STATUTES') {
      setView('TERRA_STATUTES');
    } else if (target === 'TERRA_DESK') {
      setView('TERRA_DESK');
    } else if (target === 'TERRA_PASSPORT') {
      setTerraPassportTarget(params?.terraTarget || null);
      setView('TERRA_PASSPORT');
    } else if (target === 'BUSINESS_PUBLIC') {
      if (params?.businessPage) setSelectedBusinessPage(params.businessPage);
      setView('BUSINESS_PUBLIC');
    } else if (target === 'BRAND_PUBLIC') {
      if (params?.brandPage) setSelectedBrandPage(params.brandPage);
      setView('BRAND_PUBLIC');
    } else if (target === 'ADMIN_DASHBOARD') {
      setView('ADMIN_DASHBOARD');
    } else if (target === 'ADMIN_AD_DASHBOARD') {
      setView('ADMIN_AD_DASHBOARD');
    } else if (target === 'PARTNER_DASHBOARD') {
      setView('PARTNER_DASHBOARD');
    } else if (target === 'MOVIES_TV') {
      setView('MOVIES_TV');
    } else if (target === 'CLASS_POINTS') {
      setView('CLASS_POINTS');
    } else if (target === 'ACADEMIA_TOUR') {
      setView('ACADEMIA_TOUR');
    } else if (target === 'ACADEMIA_SKY') {
      setView('ACADEMIA_SKY');
    } else if (target === 'ACADEMIA_DEMOS') {
      setView('ACADEMIA_DEMOS');
    } else if (target === 'ACADEMIA_HOME') {
      setView('ACADEMIA_HOME');
    } else if (target === 'ACADEMIA_LANDING') {
      setView('ACADEMIA_LANDING');
    } else if (target === 'ACADEMIA_COURSES') {
      setView('ACADEMIA_COURSES');
    } else if (target === 'CREATOR_COURSES') {
      setView('CREATOR_COURSES');
    } else if (target === 'JOURNALIST_DESK') {
      setView('JOURNALIST_DESK');
    } else if (target === 'MACHINE_ATLAS') {
      setView('MACHINE_ATLAS');
    } else if (target === 'SCHOOL_PACKAGE') {
      setView('SCHOOL_PACKAGE');
    } else if (target === 'PRAXIS') {
      setView('PRAXIS');
    } else if (target === 'BIZ_SIM') {
      setView('BIZ_SIM');
    } else if (target === 'LEARN') {
      setView('LEARN');
    } else if (target === 'INQUIRY') {
      setView('INQUIRY');
    } else if (target === 'NOTES') {
      setView('NOTES');
    } else if (target === 'HOMESCHOOL') {
      setView('HOMESCHOOL');
    } else if (target === 'MONEY_SCHOOL') {
      setView('MONEY_SCHOOL');
    } else if (target === 'CIVICS_HALL') {
      setView('CIVICS_HALL');
    } else if (target === 'REAL_ESTATE_SCHOOL') {
      setView('REAL_ESTATE_SCHOOL');
    } else if (target === 'ECON_SCHOOL') {
      setView('ECON_SCHOOL');
    } else if (target === 'PHILOSOPHY_SCHOOL') {
      setView('PHILOSOPHY_SCHOOL');
    } else if (target === 'JOURNALISM_SCHOOL') {
      setView('JOURNALISM_SCHOOL');
    } else if (target === 'STEM_TRACK') {
      setView('STEM_TRACK');
    } else if (target === 'ART_COLLEGE') {
      setView('ART_COLLEGE');
    } else if (target === 'MUSIC_LAW') {
      setView('MUSIC_LAW');
    } else if (target === 'PAPER_TRADING') {
      setView('PAPER_TRADING');
    } else if (target === 'PAPER_TRADING_CLASS') {
      setView('PAPER_TRADING_CLASS');
    } else if (target === 'LANGUAGE_QUEST') {
      setView('LANGUAGE_QUEST');
    } else if (target === 'EDU_SOCIAL') {
      setView('EDU_SOCIAL');
    } else if (target === 'READING_QUEST') {
      setView('READING_QUEST');
    } else if (target === 'VOCA') {
      setView('VOCA');
    } else if (target === 'STUDENT_HOME') {
      setView('STUDENT_HOME');
    } else if (target === 'HISTORY_QUEST') {
      setView('HISTORY_QUEST');
    } else if (target === 'SCIENCE_QUEST') {
      setView('SCIENCE_QUEST');
    } else if (target === 'LEARNER_LEDGER') {
      setView('LEARNER_LEDGER');
    } else if (target === 'TEACHER_TOOLS') {
      setView('TEACHER_TOOLS');
    } else if (target === 'KIDS_LIBRARY') {
      setView('KIDS_LIBRARY');
    } else if (target === 'HELP_CENTER') {
      setView('HELP_CENTER');
    } else if (target === 'BRAND_DASHBOARD') {
      setView('BRAND_DASHBOARD');
    } else if (target === 'ELEVATE_HUB') {
      // "My Hub": the member's own Elevate org (member home / staff ops).
      if (!user) { loginWithGoogle(); return; }
      enterPortal({ portal: 'elevate', intent: 'hub' });
    } else if (target === 'PORTAL') {
      if (params?.portal) enterPortal(params as PortalEntry);
    } else if (target === 'ORG_HUB') {
      if (params?.orgId || params?.create) setOrgHubInitial({ orgId: params.orgId, create: !!params.create, fromElevate: !!params.fromElevate });
      setView('ORG_HUB');
    } else if (target === 'CREATOR_PAYMENTS') {
      if (!user) { loginWithGoogle(); return; }
      setView('CREATOR_PAYMENTS');
    } else if (target === 'CAREER_IMPORT') {
      if (!user) { loginWithGoogle(); return; }
      setView('CAREER_IMPORT');
    } else if (target === 'MELOS') {
      if (!user && !params?.productionId) { loginWithGoogle(); return; }
      if (params?.productionId) setMelosProductionId(params.productionId);
      setView('MELOS');
    } else if (target === 'CHORA_ARTIST') {
      if (params?.artistId) setChoraArtistId(params.artistId);
      setView('CHORA_ARTIST');
    } else if (target === 'ARTIST_MANAGER' || target === 'AD_PACKAGES' || target === 'ARTIST_BOARDS' || target === 'EVENT_PRODUCTION_STUDIO' || target === 'TICKET_DESIGNER') {
      if (!user) { loginWithGoogle(); return; }
      setView(target as any);
    } else if (target === 'EVENTS') {
      setView('EVENTS');
    } else if (target === 'EVENT_DETAIL') {
      if (params?.eventId) setSelectedEventId(params.eventId);
      setView('EVENT_DETAIL');
    } else if (target === 'EVENT_CREATE') {
      if (!user) { loginWithGoogle(); return; }
      setView('EVENT_CREATE');
    } else if (target === 'EVENT_DASHBOARD') {
      if (!user) { loginWithGoogle(); return; }
      setView('EVENT_DASHBOARD');
    } else if (target === 'ANALYTICS' && params?.albumId) {
      // A release's own analytics (the Analytics button on a release / its promo modal). The server only serves it to the owner.
      if (!user) { loginWithGoogle(); return; }
      setReleaseAnalyticsId(String(params.albumId));
      setView('RELEASE_ANALYTICS');
    } else if (target === 'MY_TICKETS') {
      if (!user) { loginWithGoogle(); return; }
      setView('MY_TICKETS');
    } else if (target === 'EVENT_KIOSK') {
      if (!user) { loginWithGoogle(); return; }
      if (params?.eventId) setKioskEventId(params.eventId);
      setView('EVENT_KIOSK');
    } else if (target === 'VIDEO_MANAGER') {
      setView('VIDEO_MANAGER');
    } else if (target === 'PLAYER') {
      if (activeLocalMediaFile && (currentTrack?.id?.startsWith('local_') || params?.album?.id?.startsWith('local_album_'))) {
        setIsMediaPlajahMode(true);
        return;
      }
      setIsMediaPlajahMode(false);
      const openAlbumAndPlaySong = (alb: Album) => {
        setSelectedAlbum(alb);
        setSelectedVideo(null);
        setView('PLAYER');
        // Tapping "now playing" passes the album that is already playing with no track: just
        // open its track list. Replaying from track 1 here restarted the album/playlist.
        if (!params?.track && !params?.trackId && currentAlbum?.id && alb.id === currentAlbum.id && currentTrack) {
          return;
        }
        const requestedTrack =
          params?.track ||
          (params?.trackId ? (alb.tracks || []).find(t => t.id === params.trackId) : undefined) ||
          (alb.tracks || [])[0];
        if (requestedTrack) {
          playTrack(requestedTrack, alb, 'LIBRARY');
        }
      };
      if (params?.album) {
        openAlbumAndPlaySong(params.album);
      } else if (params?.albumId) {
        const localMatch = albums.find(a => a.id === params.albumId);
        if (localMatch && (localMatch.tracks || []).length > 0) {
          openAlbumAndPlaySong(localMatch);
        } else {
          fetchProjectFromCloud(params.albumId)
            .then(remote => {
              if (remote) openAlbumAndPlaySong(remote);
              else if (localMatch) openAlbumAndPlaySong(localMatch);
            })
            .catch(() => {
              if (localMatch) openAlbumAndPlaySong(localMatch);
            });
        }
      } else if (params?.video) {
        setSelectedVideo(params.video);
        setSelectedAlbum(null);
        setView('PLAYER');
      } else {
        setView('PLAYER');
      }
    } else if (target === 'RELLO' || target === 'VIDEOS') {
      // Reello playback. With a videoId, land ON that short in the reel feed (same path as a
      // shared /share?type=video link); without one, open the Reello feed. Fabula uses this to
      // deep-link straight to a just-published video instead of dropping the user on a generic feed.
      if (params?.videoId) { setRelloInitialVideoId(params.videoId); setView('RELLO'); }
      else setView('VIDEOS');
    } else if (target === 'CLUBS') {
      // params.clubId opens that club (official creator clubs link here from Worlds/Sanctuaries/fan rooms).
      if (params?.clubId) setClubInitialId(params.clubId);
      setView('CLUBS');
    } else if (target === 'WORLDS' && params?.worldId) {
      setViewedUserId(params.artistId || user?.uid || '');
      setWorldFocus({ worldId: params.worldId });
      setView('WORLDS');
    } else if (target === 'LIVE_HUB') {
      // A favorite (or any deep link) can name the exact channel to tune.
      if (params?.focus) setLiveChannelFocus(params.focus);
      setView('LIVE_HUB');
    } else if (target === 'MASTER_CONTROL') {
      // Channel quick-settings → the account's Settings › Master Control (Broadcast) tab.
      if (!user) { loginWithGoogle(); return; }
      setDashboardInitialTab('BROADCAST');
      setView('CREATOR');
    } else if (target === 'GAME_PLAYER') {
      // Launch a game directly (e.g. from Social's Watch & Play tab); counts the play like Games does.
      if (params?.game) handleSelectGame(params.game);
      else setView('GAMES');
    } else if (target === 'MOVIE_UX') {
      // Open a Cinema title page directly (e.g. from Social's Watch tab). Same item shape Cinema
      // itself passes: a public `videos` doc, album, or archive item.
      if (params?.movie) { setSelectedMovieItem(params.movie); setView('MOVIE_UX'); }
      else setView('MOVIES_TV');
    } else if (PLAIN_NAV_VIEWS.has(target)) {
      // Homes that need no setup. Without this, NAVIGATE to e.g. MUSIC or FEED fell through every
      // branch and silently did nothing (onboarding's "take me to my feed", feed spotlight cards).
      setView(target as AppView);
    }
  };

  const loadAlbums = async () => {
    const cloudAlbums = await fetchAllPublicAlbums();
    setAlbums(cloudAlbums);
  };

  useEffect(() => {
    const unsubscribe = onAuthUpdate(async (u) => {
      setUser(u);

      // Tear down any previous profile listener on auth change
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
        profileUnsubRef.current = null;
      }

      if (u) {
        // A door sign-in (Elevate / Academia / Business / Productions) routes to that door's hub
        // once the profile is in, below. A plain signed-in visit holds on the landing for the
        // 5-second door chooser (web/phone only — TV and the Windows shell go straight in).
        const onLanding = viewNowRef.current === 'LANDING' && !u.isAnonymous;
        const pendingPortal = onLanding ? peekPortalSignIn() : null;
        const holdForChooser = onLanding && !pendingPortal && !getPlatformInfo().isTV && !isWindowsApp();
        if (holdForChooser) setPortalChooser(true);
        // Immediately route away from LANDING — device-aware. Phones and the web open on
        // Plajah Social (a familiar feed that points into the rest of Plajah) rather than
        // the all-homes dashboard; the New UX shell keeps its profile landing on desktop.
        setViewInternal(prev => {
          if (prev === 'LANDING' && (pendingPortal || holdForChooser)) return prev;
          if (prev === 'LANDING') {
            const ua = navigator.userAgent;
            const isMobileDevice =
              /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
              (ua.includes('Mac') && navigator.maxTouchPoints > 1) ||
              window.innerWidth < 768;
            const nextView = resolvePostLoginDefaultView({
              isTV: getPlatformInfo().isTV,
              isMobileDevice,
              shellNextEnabled: shellNext.enabled,
            });

            if (getPlatformInfo().isTV) return getTvHome();
            return nextView;
          }
          return prev;
        });

        // One-time fetch for initialization actions
        const p = await fetchUserProfile(u.uid);
        setUserProfile(p);
        if ((p as any)?.elevateHome) markElevateHome();
        if (pendingPortal) enterPortalRef.current(pendingPortal, p);

        // Reserve this account a persistent guide CHANNEL NUMBER at login (idempotent). Having a
        // number does NOT list them — their channel only appears when they have live feeds or an
        // active FAST channel; otherwise it stays unlisted.
        allocateChannelNumber(u.uid).catch(() => {});

        // Apply experience-mode routing now that profile is available
        if (p?.experienceMode && p.experienceMode !== 'RAW_DOG') {
          const expRouteMap: Record<ExperienceMode, AppView> = {
            RAW_DOG:          'DASHBOARD',
            MUSIC_CREATOR:    'MUSIC',
            WRITER:           'BOOKS',
            SPORTS_FAN:       'PLAJAH_SPORTS',
            STORY_TELLER:     'MOVIES_TV',
            CONTENT_CREATOR:  'VIDEOS',
            SCIENCE_ENGINEER: 'PLAJAH_LABS',
          };
          setViewInternal(prev => prev === 'DASHBOARD' ? (expRouteMap[p.experienceMode!] ?? 'DASHBOARD') : prev);
        }

        // Role-based landing: teacher / parent / student / child accounts land on the Plajah
        // Academia PORTAL (their dashboard), never on the Global Archive. Parents are included
        // here for landing even though they're excluded from isEducationAccount (they're adults,
        // so Nibbles-eligible). Only override the default landing views (DASHBOARD, or the mobile
        // MUSIC default) so an in-progress deep link is left alone.
        if (isEducationAccount(p) || (p as any)?.accountType === 'PARENT') {
          // Students and children land on Homeroom (their school-first home); teachers + parents on the portal.
          const studentLike = (p as any)?.accountType === 'STUDENT' || (p as any)?.accountType === 'CHILD' || (p as any)?.isChild
            || (p as any)?.childState === 'SCHOOL_PROVISIONED' || !!(p as any)?.provisionedByTeacherUid;
          const landing: AppView = studentLike ? 'STUDENT_HOME' : 'ACADEMIA_HOME';
          setViewInternal(prev => {
            if (prev === 'DASHBOARD' || prev === 'MUSIC' || prev === 'FEED') {
              if (historyStackRef.current.length <= 1) {
                historyStackRef.current = [landing];
                window.history.replaceState({ view: landing }, '', window.location.pathname + window.location.search + window.location.hash);
              }
              return landing;
            }
            return prev;
          });
        }

        // Restore saved theme preferences on this device (read-only: a saved choice is never rewritten).
        // themeMode 'auto' = follow the device; otherwise the saved manual theme; nothing saved = Auto.
        if (p?.uiSettings?.themeMode === 'auto') {
          setOverallChoice('AUTO');
        } else if (p?.uiSettings?.lastTheme && p.uiSettings.lastTheme !== 'BIG_SCREEN') {
          chosenThemeRef.current = p.uiSettings.lastTheme as ThemeType;
          setOverallChoice(p.uiSettings.lastTheme as ThemeType);
        }
        if (p?.uiSettings?.appThemes) setAppPrefs(p.uiSettings.appThemes);

        seedDemoWorlds();

        // One-time-per-browser guard. The Firestore flags below don't persist
        // reliably (a failed/raced write re-showed onboarding AND re-awarded the
        // welcome points on every refresh). This makes each fire at most once per
        // account on this device, regardless of whether the profile write lands.
        // (A backend/admin reset can clear these keys to re-trigger onboarding.)
        const firstTime = (name: string) => {
          try {
            const k = `plj_once_${name}_${u.uid}`;
            if (localStorage.getItem(k)) return false;
            localStorage.setItem(k, '1');
            return true;
          } catch { return true; }
        };

        // Arrived on a shared link: the first-run letter/tour waits for a normal launch.
        if (p && !p.hasCompletedOnboarding && !LAUNCHED_VIA_SHARE && firstTime('onboard')) {
          // Onboarding is now the Welcome Package view (opened just below). The old
          // 7-persona Experience Picker + 8-slide tour are retired — Boarding Plajah's
          // gates are the direction pick and its itinerary is the tour. Just mark it done.
          updateUserProfile(u.uid, { hasCompletedOnboarding: true } as any).catch(() => {});
        }

        // Came in through an organization door (school, faith/nonprofit, work, studio): they go
        // straight to that org's home. No Plajah intro, no points pop-up, Smart Guide off. Their
        // Welcome Package waits in the Postman for whenever they want the tour.
        const doorEntry = !!pendingPortal && pendingPortal.portal !== 'personal';

        if (p && !p.welcomeAchievementShown && firstTime('welcome_achievement')) {
          if (!doorEntry) setShowWelcomeAchievement(true);
          // totalPoints is server-only: the server pays the 100 once (claim doc) and sets welcomeAchievementShown.
          import('./services/pointsAwardClient').then(({ claimPointsAward }) => claimPointsAward('welcome')).catch(() => {});
        }

        if (doorEntry && p && !p.hasSeenWelcomePackage && !p.welcomePackageInPostman && firstTime('welcome_package')) {
          updateUserProfile(u.uid, {
            // An Elevate door scopes the rail to their org (services/experienceScope) until they tap "Show all".
            ...(pendingPortal?.portal === 'elevate' && !p.navScope ? { navScope: 'elevate', navScopeSince: Date.now() } : {}),
            hasCompletedOnboarding: true, welcomePackageNotified: true, welcomePackageInPostman: true, isPioneer: true,
            hasSeenSmartGuide: true,
            ...(p.smartGuideEnabled === undefined ? { smartGuideEnabled: false } : {}),
          } as any).catch(() => {});
          import('./services/backendService').then(({ createNotification }) => {
            createNotification({
              userId: u.uid, senderId: 'plajah_system', senderName: 'Plajah',
              senderPhoto: '/icons/icon-192.png', type: 'SYSTEM',
              title: 'Your Welcome Package is in the Postman',
              message: 'Whenever you want the tour of Plajah, open the Postman. Your welcome package is waiting there.',
              link: 'POSTMAN',
            } as any).catch(() => {});
          });
          setTimeout(() => setDoorWelcomeNote(true), 1500);
        } else if (p && !p.hasCompletedOnboarding && !LAUNCHED_VIA_SHARE && firstTime('welcome_package')) {
          // Brand-new account → open the Boarding Plajah welcome package live (letter →
          // Continue → onboarding), drop the "Love, Plajah" letter into the system inbox once,
          // and mark it notified so the existing-user campaign below never also nudges them.
          setTimeout(() => setView('WELCOME_PACKAGE'), 1200);
          setWelcomeFirstRun(true); // the letter's "Continue" then leads into the 2-page onboarding
          // New accounts start simple (first week) unless onboarding's "Full Pro experience" says otherwise.
          updateUserProfile(u.uid, { hasSeenWelcomePackage: true, welcomePackageNotified: true, isPioneer: true, ...(p.navScope ? {} : { navScope: 'starter', navScopeSince: Date.now() }) } as any).catch(() => {});
          import('./services/backendService').then(({ sendSystemWelcomeDM }) => {
            sendSystemWelcomeDM(u.uid, u.displayName || 'Creator').catch(() => {});
          });
        } else if (p && p.hasCompletedOnboarding && !p.welcomePackageNotified && Date.now() < WELCOME_PACKAGE_CAMPAIGN_END && firstTime('welcome_pkg_notify')) {
          // Existing user, launch window: send ONE "Welcome Package is ready" SYSTEM
          // notification pointing at the view. Clicking it (opens the view) or dismissing it
          // ends it — we never re-send (welcomePackageNotified guard). No auto-open for them.
          import('./services/backendService').then(({ createNotification }) => {
            createNotification({
              userId: u.uid, senderId: 'plajah_system', senderName: 'Plajah',
              senderPhoto: '/icons/icon-192.png', type: 'SYSTEM',
              title: 'Your Welcome Package is ready',
              message: 'A letter from us — and the fastest tour of everything Plajah can do. Tap to open it.',
              link: 'WELCOME_PACKAGE',
            } as any).catch(() => {});
          });
          updateUserProfile(u.uid, { welcomePackageNotified: true } as any).catch(() => {});
        }

        // Smart Guide — auto-enable for new users
        // Auto-run only for a brand-new account (first 24h). After that the guide never pops up on its
        // own, neither the first-run overlay nor the idle tooltips; the compass toggle stays opt-in.
        const acctCreated = Date.parse(u.metadata?.creationTime || '') || 0;
        const withinFirstDay = acctCreated > 0 && Date.now() - acctCreated < 24 * 60 * 60 * 1000;
        // Explainers never take over the screen: the first-run overlay and the idle hint bubbles only
        // run if the person switched Smart Guide on themselves. A new account gets ONE notification
        // offering the tour instead.
        setHasSeenSmartGuide(true);
        // Smart Guide is always OFF when the site opens (a saved "on" no longer re-arms it on every
        // visit, and no tour offer is sent). The compass toggle still works for the current session.
        setSmartGuideEnabled(false);
        void withinFirstDay;
        // Load linked accounts for hot-switch. The DEVICE roster (localStorage) is
        // the source of truth so saved slots survive account switches; seed it from
        // the profile's list on first run, then upsert the now-active account.
        if (!loadRoster().length && p?.linkedAccounts?.length) {
          p.linkedAccounts.forEach(a => upsertAccount(a as any));
        }
        const roster = upsertAccount({
          uid: u.uid, email: u.email, displayName: u.displayName,
          photoURL: u.photoURL, provider: u.providerData[0]?.providerId || 'google.com',
        });
        setLinkedAccounts(roster);
        updateUserProfile(u.uid, { linkedAccounts: roster } as any).catch(() => {});

        if (u.email === 'kmoody2003@gmail.com') {
          const cloudAlbums = await fetchAllPublicAlbums();
          if (!cloudAlbums.some(a => a.type === 'BOOK')) {
            await seedPublicDomainBooks();
            const updatedAlbums = await fetchAllPublicAlbums();
            setAlbums(updatedAlbums);
          }
        }

        // Register for push notifications + store the FCM token. Native (APK / Fire TV)
        // uses the Capacitor plugin for real system-tray delivery even when the app is
        // killed; web / PWA uses the Firebase JS SDK + service worker. Both surface an
        // in-app toast on foreground arrival, and taps route through the same handler.
        import('./hooks/usePlatform').then(({ getPlatformInfo }) => {
          if (getPlatformInfo().isNative) {
            import('./services/nativePushService').then(({ initNativePush }) => {
              initNativePush({
                onForeground: (title, body) => {
                  window.dispatchEvent(new CustomEvent('PUSH_TOAST', { detail: { title, body } }));
                },
                onNavigate: (data) => { if (String(data.link || '').startsWith('/?view=oncall')) window.location.href = data.link; else handleNotificationNavigate(data); },
              });
            });
          } else {
            import('./services/pushNotificationService').then(({ requestPushPermission, onForegroundMessage }) => {
              requestPushPermission().catch(() => {});
              onForegroundMessage((payload) => {
                const title = payload.notification?.title || 'New notification';
                const body = payload.notification?.body || '';
                window.dispatchEvent(new CustomEvent('PUSH_TOAST', { detail: { title, body } }));
              });
            });
          }
        });

        // Real-time listener keeps userProfile fresh after any profile edits
        // (background changes, theme activation, etc.) without requiring re-login
        profileUnsubRef.current = listenToUserProfile(u.uid, (liveProfile) => {
          setUserProfile(liveProfile);
        });
      } else {
        setUserProfile(null);
        // Don't clobber a shared deep-link view (profile/video/album/live channel/etc.) for
        // signed-out visitors — that's how public share links reach the content.
        if (!hasDeepLink && viewNowRef.current !== 'LIVE_HUB') setViewInternal(isWindowsApp() ? 'DASHBOARD' : 'LANDING');
      }
    });
    return () => {
      unsubscribe();
      if (profileUnsubRef.current) profileUnsubRef.current();
    };
  }, []);

  useEffect(() => {
    const init = async () => {
      // Connectivity check — reported, NOT awaited. It is a Firestore server round trip, and
      // awaiting it held every launch behind the "Synchronizing" gate (indefinitely-feeling when
      // offline, i.e. exactly when someone is using Plajah as a local media player).
      checkCloudConnection().then(isConnected => setCloudStatus(isConnected ? 'CONNECTED' : 'OFFLINE'));

      const params = new URLSearchParams(window.location.search);
      const projectId = params.get('id');
      const shareType = params.get('type');
      const reelloParam = params.get('reello') || (shareType === 'reello' ? projectId : null);
      const videoParam = params.get('video') || params.get('v') || (shareType === 'video' ? projectId : null);

      // Check pathname for /reello/:id or /video/:id
      const pathnameSegments = window.location.pathname.split('/').filter(Boolean);
      const pathReelloId = pathnameSegments[0] === 'reello' && pathnameSegments[1] ? pathnameSegments[1] : null;
      const pathVideoId = pathnameSegments[0] === 'video' && pathnameSegments[1] ? pathnameSegments[1] : null;

      const effectiveReelloId = pathReelloId || reelloParam;
      if (effectiveReelloId) {
        setRelloInitialVideoId(effectiveReelloId);
        setIsPublicView(true);
        setView('RELLO');
        setIsLoading(false);
        return;
      }

      const effectiveVideoId = pathVideoId || videoParam;
      if (effectiveVideoId) {
        import('./services/backendService').then(async (m) => {
          try {
            const video = await m.fetchVideoById(effectiveVideoId);
            setIsPublicView(true);
            if (video) {
              document.title = `${video.title} | Plajah`;
              const CINEMA_GENRES = ['Movie', 'TV Series', 'Feature Film'];
              const isRello = video.isRello === true || (video.isRello == null && !video.isLiveRecording && !(video.genre && CINEMA_GENRES.includes(video.genre)));
              if (isRello) {
                setRelloInitialVideoId(video.id);
                setView('RELLO');
              } else {
                setSelectedVideo(video);
                setView('PLAYER');
              }
            } else {
              setRelloInitialVideoId(effectiveVideoId);
              setView('RELLO');
            }
          } catch {
            setRelloInitialVideoId(effectiveVideoId);
            setView('RELLO');
          } finally {
            setIsLoading(false);
          }
        });
        return;
      }

      // Deep-link: ?elevate=1 — open the Plajah Elevate directory (faith/culture/nonprofits)
      if (params.get('elevate')) {
        setView('PLAJAH_ELEVATE');
        setIsLoading(false);
        return;
      }

      // Deep-link: ?org={id} (&give=1) — open an organization / church page (or its giving flow)
      // …or /org/{id}, the org's own home-screen address (services/orgAppIcon.ts).
      const orgIdParam = params.get('org') || orgIdFromPath(window.location.pathname);
      if (orgIdParam) {
        setOrgHubInitial({ orgId: orgIdParam, give: params.get('give') === '1' });
        setView('ORG_HUB');
        setIsLoading(false);
        return;
      }

      // Deep-link: ?discuss={board slug}&ch={channel number} — a feedback thread (the QR code on the alpha TV channels).
      const discussParam = params.get('discuss');
      if (discussParam) {
        setDiscussionFocus({ board: discussParam, channel: params.get('ch') || undefined });
        setIsPublicView(true);
        setView('DISCUSSION');
        setIsLoading(false);
        return;
      }

      // Deep-link: ?debate={id} — open the debate directly.
      const debateIdParam = params.get('debate');
      if (debateIdParam) {
        setSelectedDebateId(debateIdParam);
        setView('DEBATE_DETAIL');
        setIsLoading(false);
        return;
      }

      // Deep-link: ?course={id} — a creator course's public page (shared by the course owner).
      const courseIdParam = params.get('course');
      if (courseIdParam) {
        setCreatorCourseId(courseIdParam);
        setView('CREATOR_COURSES');
        setIsLoading(false);
        return;
      }

      // Deep-link: ?create=evite — "Make your own" from a guest's invitation page opens the evite studio.
      // Back from a print checkout (/?evite=<id>&print=thanks): land on that invitation's manage view.
      const eviteParam = params.get('evite');
      if (eviteParam && /^[a-z0-9]{6,14}$/.test(eviteParam)) {
        setEviteCtx({ editId: eviteParam });
        setView('EVITE_STUDIO');
        setIsLoading(false);
        return;
      }
      if (params.get('create') === 'evite') {
        setEviteCtx({});
        setView('EVITE_STUDIO');
        setIsLoading(false);
        return;
      }
      // Creator-theme share link / return from theme Checkout: Events home opens on its Themes tab.
      if (params.has('evite_theme')) {
        setView('EVENTS');
        setIsLoading(false);
        return;
      }

      // Deep-link: ?club={id} — open the specific club.
      const clubIdParam = params.get('club');
      if (clubIdParam) {
        setClubInitialId(clubIdParam);
        setView('CLUBS');
        setIsLoading(false);
        return;
      }

      // Deep-link: ?livestream={id} — opens the WebRTC viewer directly
      const lsId = params.get('livestream');
      if (lsId) {
        setActiveLiveFeed({ id: lsId, streamId: lsId, url: `livestream:${lsId}`, status: 'LIVE', isPublic: true, ownerId: '', ownerName: '', title: 'Live Stream', timestamp: Date.now() } as any);
        document.title = 'Live Stream | Plajah';
        setIsLoading(false);
        return;
      }

      // Deep-link: ?recap={id} — a member opening their Vespers briefing, which
      // is where the push notification and the church's link both land.
      // Deep-link: ?meet={meetingId} — a scheduled meeting's link. No auth gate: guests (no account)
      // knock from a waiting room; members of the chat go straight in.
      const meetParam = params.get('meet');
      if (meetParam && /^[A-Za-z0-9]{20,40}$/.test(meetParam)) {
        setMeetingJoinId(meetParam);
        setView('MEETING_JOIN' as AppView);
        document.title = 'Meeting | Plajah';
        setIsLoading(false);
        return;
      }

      const recapParam = params.get('recap');
      if (recapParam) {
        setVespersRecapId(recapParam);
        setView('VESPERS' as AppView);
        document.title = 'Service recap | Plajah';
        setIsLoading(false);
        return;
      }

      // Deep-link: ?follow={sessionId} — the code on the pre-service countdown
      // slide. Deliberately no auth gate: a congregation must be able to follow
      // along without an account.
      const followParam = params.get('follow');
      if (followParam) {
        setFollowSessionId(followParam);
        setView('FOLLOW_ALONG' as AppView);
        document.title = 'Follow along | Plajah';
        setIsLoading(false);
        return;
      }

      // Deep-link: ?party={id} or /party/{id} — join a synchronized watch/read/listen party and follow the host.
      const pathPartyId = pathnameSegments[0] === 'party' && pathnameSegments[1] ? decodeURIComponent(pathnameSegments[1]) : null;
      const partyParam = pathPartyId || params.get('party');
      if (partyParam) {
        openPartyByIdRef.current(partyParam).catch(() => {}).finally(() => {
          setIsLoading(false);
          setShareResolving(false);
        });
        return;
      }

      // Deep-link: ?channel={number}, ?ch={number}, ?plajahId={id}, or ?type=channel — direct persistent channel tune-in
      const channelFocus = parseChannelShareParams(window.location.search, window.location.pathname);
      if (channelFocus) {
        setLiveChannelFocus(channelFocus);
        setView('LIVE_HUB');
        document.title = channelFocus.number ? `Channel ${channelFocus.number} | Plajah Live` : 'Plajah Live';
        setIsLoading(false);
        setShareResolving(false);
        return;
      }

      // Deep-link: ?type=taleo&id=halloween or ?view=taleo&collection=halloween
      const collectionParam = params.get('collection') || (shareType === 'taleo' ? (projectId || params.get('id')) : null);
      if (collectionParam || shareType === 'taleo') {
        const colSlug = String(collectionParam || 'halloween').toLowerCase();
        const shelfParam = params.get('shelf') || '';
        const filmParam = params.get('film') || '';
        try {
          if (colSlug.includes('halloween')) {
            sessionStorage.setItem('plajah:taleo:initialSubView', 'HALLOWEEN');
          }
          if (shelfParam) {
            sessionStorage.setItem('plajah:taleo:initialShelf', shelfParam);
          }
        } catch {}
        if (filmParam) {
          import('./services/archiveContentService').then(async (arch) => {
            try {
              const item = await arch.fetchArchiveVideoById(filmParam);
              if (item) {
                setSelectedMovieItem(arch.archiveVideoToAlbum(item));
                setIsPublicView(true);
                setView('MOVIE_UX');
                document.title = `${item.title} | Cinema Halloween | Plajah`;
                return;
              }
            } catch {}
            setView('MOVIES_TV');
          });
        } else {
          setIsPublicView(true);
          setView('MOVIES_TV');
          document.title = colSlug.includes('halloween')
            ? 'Plajah Horror Classics — 31 Nights of Cinema Terror | Plajah'
            : 'Cinema | Plajah';
        }
        setIsLoading(false);
        return;
      }

      if (projectId) {
        // Audius songs/albums/mixes (`audius:…` ids) live on the Audius network, not in Firestore —
        // rebuild them from Audius, or the lookup misses and the visitor lands on the sign-in page.
        // Curated / user playlists live in `playlists`, not `albums`; the same resolver serves party
        // joiners, so a shared playlist link and its listening room open the same thing.
        const loadSharedMusic = (id: string): Promise<any> => resolveSharedMusic(id, {
          fetchAlbum: fetchProjectFromCloud,
          fetchPlaylist: async (pid) => (await fetchPlaylistsByIds([pid]))[0],
          resolveAudius: async (aid) => (await import('./services/audiusService')).resolveAudiusShareId(aid),
          builtIn: loadBuiltInPlaylist,
        }, shareType === 'playlist');
        if (shareType === 'movie') {
          // A shared Taleo film/TV title — always lands on the Taleo movie page
          // (MOVIE_UX). Reconstruct it from wherever it lives: creator film (album),
          // a movie-category video, or an archive title.
          import('./services/backendService').then(async (m) => {
            try {
              let it: any = await fetchProjectFromCloud(projectId).catch(() => null);
              if (!it) it = await m.fetchVideoById(projectId).catch(() => null);
              if (!it) {
                try {
                  const arch = await import('./services/archiveContentService');
                  const rawArch = await arch.fetchArchiveVideoById(projectId);
                  if (rawArch) it = arch.archiveVideoToAlbum(rawArch);
                } catch {}
              }
              if (it) {
                setSelectedMovieItem(it);
                setIsPublicView(true);
                setView('MOVIE_UX');
                document.title = `${it.title} | Plajah`;
              }
            } catch {}
          });
          setIsLoading(false);
          return;
        } else if (shareType === 'videoPlaylist') {
          // A shared video playlist — open Reello (VIDEOS) and jump straight to it.
          setVideoPlaylistInitialId(projectId);
          setIsPublicView(true);
          setView('VIDEOS');
          document.title = 'Playlist | Plajah';
          setIsLoading(false);
          return;
        } else if (shareType === 'channel') {
          // A shared live channel — open the Live guide (TV+) tuned to it. `id` is `plajah:<id>`
          // for a first-party channel or `owner:<uid>` for an account's channel; `n` is the guide
          // number, kept as a fallback way to find the row.
          const raw = String(projectId || '');
          const number = params.get('n') || undefined;
          const sourceId = params.get('source') || (raw.startsWith('source:') ? raw.slice(7) : undefined);
          setLiveChannelFocus(
            raw.startsWith('owner:') ? { ownerId: raw.slice('owner:'.length), number, sourceId }
            : raw.startsWith('plajah:') ? { plajahId: raw.slice('plajah:'.length), number, sourceId }
            : { plajahId: sourceId ? undefined : raw || undefined, number, sourceId },
          );
          setView('LIVE_HUB');
          document.title = 'Plajah Live';
          setIsLoading(false);
          return;
        } else if (shareType === 'feed') {
          setView('FEED');
          setIsLoading(false);
          return;
        } else if (shareType === 'book') {
          const remoteAlbum = await fetchProjectFromCloud(projectId);
          if (remoteAlbum) {
            setSelectedBook(remoteAlbum); setView('BOOK_READER'); setIsPublicView(true);
            document.title = `${remoteAlbum.title} | Plajah`;
          }
          setIsLoading(false);
          return;
        } else if (shareType === 'article') {
          import('./services/backendService').then(async (m) => {
            try { const a = await m.fetchArticleById(projectId); if (a) { setSelectedArticle(a); setView('ARTICLE_VIEW'); setIsPublicView(true); document.title = `${a.title} | Plajah`; } } catch {}
          });
          setIsLoading(false);
          return;
        } else if (shareType === 'publication') {
          setPublicationPageId(projectId); setView('PUBLICATION_PAGE'); setIsPublicView(true);
          setIsLoading(false);
          return;
        } else if (shareType === 'game') {
          import('./services/backendService').then(async (m) => {
            try { const games = await m.fetchGames(); const g = games.find((x: any) => x.id === projectId); if (g) { setSelectedGame(g); setView('GAME_PLAYER'); setIsPublicView(true); document.title = `${g.title} | Plajah`; } } catch {}
          });
          setIsLoading(false);
          return;
        } else if (shareType === 'archive') {
          // A shared archive film (Taleo) — reconstruct the item from its archive.org id and convert to playable Album.
          import('./services/archiveContentService').then(async (m) => {
            try {
              const item = await m.fetchArchiveVideoById(projectId);
              if (item) {
                setSelectedMovieItem(m.archiveVideoToAlbum(item));
                setView('MOVIE_UX');
                setIsPublicView(true);
                document.title = `${item.title} | Plajah`;
              }
            } catch {}
          });
          setIsLoading(false);
          return;
        } else if (shareType === 'comment') {
          const parentId = params.get('parent');
          if (parentId) {
            import('./services/backendService').then(async (m) => {
               try {
                 const remoteAlbum = await m.fetchProjectFromCloud(parentId);
                 if (remoteAlbum) {
                   setSelectedAlbum(remoteAlbum);
                   setView('PLAYER');
                   setIsPublicView(true);
                   document.title = `${remoteAlbum.title} | Plajah`;
                 }
               } catch(e) {}
            });
          }
          setIsLoading(false);
          return;
        } else if (shareType === 'mix') {
          const remoteAlbum = await loadSharedMusic(projectId);
          if (remoteAlbum) {
            document.title = `${remoteAlbum.title} | Plajah`;
            setSelectedAlbum(remoteAlbum);
            setSelectedVideo(null);
            setSelectedGame(null);
            setView('MIX_PLAYER');
            setIsPublicView(true);
          }
          setIsLoading(false);
          return;
        } else {
          // Defaults to album
          const remoteAlbum = await loadSharedMusic(projectId);
          if (remoteAlbum) {
            document.title = `${remoteAlbum.title} | Plajah`;
            if (remoteAlbum.subType === 'MIX') {
              setSelectedAlbum(remoteAlbum);
              setSelectedVideo(null);
              setSelectedGame(null);
              setView('MIX_PLAYER');
              setIsPublicView(true);
            } else if (params.get('show') && !(remoteAlbum.isScheduled && remoteAlbum.releaseDate && remoteAlbum.releaseDate > Date.now())) {
              // "Share in Show Mode": open the release on the fullscreen stage first.
              setSelectedAlbum(remoteAlbum);
              setShowModeOpts({ mode: parseShowMode(params.get('show')), trackId: params.get('track') });
              setView('SHOW_MODE');
              setIsPublicView(true);
            } else {
              const isUnreleased = remoteAlbum.isScheduled && remoteAlbum.releaseDate && remoteAlbum.releaseDate > Date.now();
              if (isUnreleased) {
                setCountdownInitialAlbum(remoteAlbum);
                setCountdownAlbumId(remoteAlbum.id);
              } else {
                setSelectedAlbum(remoteAlbum);
                setView('PLAYER');
                setIsPublicView(true);
                // Shared a specific track → show the 5s auto-play countdown for it.
                const sharedTrackId = params.get('track');
                const sharedTrack = sharedTrackId ? (remoteAlbum.tracks || []).find((t: any) => t.id === sharedTrackId) : null;
                if (sharedTrack) setAutoPlayShare({ album: remoteAlbum, track: sharedTrack });
              }
            }
            setIsLoading(false);
            return;
          }
        }
      }

      // Handle profile routing
      const pathParts = window.location.pathname.split('/');
      if (pathParts[1] === 'profile' && pathParts[2]) {
        setViewedUserId(pathParts[2]);
        setView('USER_PROFILE');
        setIsLoading(false);
        return;
      }

      // Handle release landing page deep-links: /release/:albumId
      if (pathParts[1] === 'release' && pathParts[2]) {
        const releaseAlbumId = pathParts[2];
        setCountdownAlbumId(releaseAlbumId);
        setIsLoading(false);
        return;
      }

      // Event deep-links: /event/:eventId
      if (pathParts[1] === 'event' && pathParts[2]) {
        setSelectedEventId(pathParts[2]);
        setView('EVENT_DETAIL');
        setIsLoading(false);
        return;
      }

      // Back This Show: /back/:campaignId is public and needs no sign-in.
      if (pathParts[1] === 'back' && pathParts[2]) {
        setBackShowId(pathParts[2]);
        setIsPublicView(true);
        setView('BACK_SHOW');
        setIsLoading(false);
        return;
      }

      // Artist deep-links: /artist/:artistId
      if (pathParts[1] === 'artist' && pathParts[2]) {
        setChoraArtistId(pathParts[2]);
        setView('CHORA_ARTIST');
        setIsLoading(false);
        return;
      }

      await loadAlbums();
      setIsLoading(false);
    };

    init();
  }, []);

  // Measure what this device can actually render, then re-render once the verdict lands so a
  // capable machine UPGRADES out of its conservative provisional tier. Self-defers to idle
  // after first paint, so it never competes with startup.
  const [, setPerfTick] = useState(0);
  useEffect(() => {
    measurePerfTier();
    return subscribePerfTier(() => setPerfTick(t => t + 1));
  }, []);

  // Is the CURRENT view one we refuse to open on a TV? Computed once per render and used both
  // to suppress the real component and to render the explanation in its place, so the two can
  // never disagree (a mounted studio behind a notice, or a notice over a working screen).
  const tvBlocked = getPlatformInfo().isTV ? TV_BLOCKED_VIEWS[view] : undefined;

  // CSS-level blur kill switch. index.css has ~30 backdrop-filter declarations, many !important,
  // that no component-level gate can reach — and backdrop-filter is the single worst offender on
  // a TV compositor. One class on <html> lets one stylesheet rule switch them all off.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('perf-no-blur', !shouldEnableEffect('blur'));
    root.classList.toggle('perf-low', getPerfTier() === 'low');
  });

  const effectiveSpec = useEffectiveThemeSpec();
  // Layout effects (before paint), not effects: the theme class and palette must be on the page
  // in the same frame the app first draws, or every surface flashes from one look to the other.
  useLayoutEffect(() => {
    const themeClasses: Record<ThemeType, string> = {
      'DARK': '',
      'LIGHT': 'theme-light',
      'PASTEL': 'theme-pastel',
      'PLAJAH': 'theme-plajah',
      'BIG_SCREEN': 'theme-big-screen',
      'PHONE': 'theme-phone',
      'ETHEREAL': 'theme-ethereal',
      'NEBULA': 'theme-nebula',
      'CITRUS': 'theme-citrus'
    };
    // Preserve has-custom-background — className= replaces everything,
    // so we re-add it after the theme class is applied.
    const hadCustomBg = document.body.classList.contains('has-custom-background');
    const hadThemeBg = document.body.classList.contains('has-theme-bg');
    const hadThemeMedia = document.body.classList.contains('theme-bg-media');
    // Hard TV-first: on a television the big-screen theme is the ONLY theme. Anything that
    // tries to set a phone/desktop theme (a resize handler, a restored preference, a stray
    // setTheme) is overridden here rather than at each call site, so a remote can never end
    // up driving a touch layout.
    const platform = getPlatformInfo();
    // Themes are desktop personalisation. A TV gets one high-contrast look built for distance
    // viewing — and pinning it means the alternate themes' gradients and background media are
    // never requested at all, which on a 2GB TV matters more than the styling does.
    // The person's own Light/Dark/Pastel/… is never overridden — not by a spec, not by an org.
    const lookTheme: ThemeType = theme;
    document.body.className = platform.isTV || !themesAllowed() ? 'theme-big-screen' : themeClasses[lookTheme];
    if (hadCustomBg) document.body.classList.add('has-custom-background');
    if (hadThemeBg) document.body.classList.add('has-theme-bg');
    if (hadThemeMedia) document.body.classList.add('theme-bg-media');
  }, [theme]);

  // Personal theme spec → runtime (an org's spec overrides it while its page is open), then the
  // four accent levels are written as CSS variables with auto-readable ink variants.
  useEffect(() => { setUserThemeSpec(userProfile?.themeSpec ?? null); }, [userProfile?.themeSpec]);
  useEffect(() => { setUserBaseTheme(theme); }, [theme]);
  useLayoutEffect(() => {
    if (getPlatformInfo().isTV || !themesAllowed()) { applyPalette(null, 'BIG_SCREEN'); return; }
    applyPalette(effectiveSpec?.palette, theme);
  }, [effectiveSpec?.palette, theme]);

  useEffect(() => {
    if (theme !== 'BIG_SCREEN') return;
    // On a TV this handler is HARMFUL, not just redundant. TVNavigationLayer (spatial) and
    // useTvGrid (declarative) already own the remote there; this legacy DOM-order walker is a
    // THIRD navigator that (a) fights them — it is bubble-phase and, in any gap where a capture
    // handler doesn't stopImmediatePropagation, it linear-jumps focus, which reads as "two things
    // move / focus lands somewhere random" — and (b) runs a full-document querySelectorAll on
    // EVERY arrow press, a real cost on a TV SoC with a content-heavy DOM. Keep it only for the
    // desktop BIG_SCREEN *theme*, where it is the sole keyboard-nav (no D-pad layer is active).
    if (getPlatformInfo().isTV) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const focusableSelector = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
      const elements = Array.from(document.querySelectorAll(focusableSelector)) as HTMLElement[];
      const active = document.activeElement as HTMLElement;
      const currentIndex = elements.indexOf(active);

      if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) {
        let nextIndex = currentIndex;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          nextIndex = (currentIndex + 1) % elements.length;
        } else {
          nextIndex = (currentIndex - 1 + elements.length) % elements.length;
        }
        elements[nextIndex]?.focus();
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [theme]);

  // Insert + 1-4 hot switch handler
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Insert') { insertPressedRef.current = true; return; }
      if (insertPressedRef.current && ['1','2','3','4'].includes(e.key)) {
        e.preventDefault();
        const slot = parseInt(e.key) as 1|2|3|4;
        const target = linkedAccounts.find(a => a.slot === slot);
        if (!target || target.uid === user.uid) return;
        setHotSwitchSlot(slot);
        if (hotSwitchTimerRef.current) clearTimeout(hotSwitchTimerRef.current);
        hotSwitchTimerRef.current = setTimeout(() => setHotSwitchSlot(null), 2000);
        // Trigger account switch via Google, pre-selecting this slot's account.
        loginWithGoogle(target.email).then(() => {
          setHotSwitchSlot(null);
        }).catch(() => setHotSwitchSlot(null));
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Insert') insertPressedRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [user, linkedAccounts]);

  // ⌘K / Ctrl+K — bloom Aria's Halo command palette from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setIsHaloOpen(o => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const getThemeStyles = () => {
    switch (theme) {
      case 'LIGHT':
        return {
          bg: 'bg-[#dde3ea]',
          text: 'text-slate-900',
          subtext: 'text-slate-600',
          nav: 'bg-white/55 backdrop-blur-xl border-white/60',
          tabActive: 'text-small-orange border-small-orange shadow-[0_4px_12px_rgba(255,140,0,0.2)]',
          tabInactive: 'text-black/30 hover:text-black',
        };
      case 'PASTEL':
        return {
          bg: 'bg-[#F9F5F1]',
          text: 'text-rose-900',
          subtext: 'text-rose-700/60',
          nav: 'bg-[#eee8d5]/80 border-black/5',
          tabActive: 'text-small-orange border-small-orange shadow-[0_4px_12px_rgba(255,140,0,0.2)]',
          tabInactive: 'text-[#073642]/30 hover:text-[#073642]',
        };
      case 'ETHEREAL':
        return {
          bg: 'bg-[#06060f]',
          text: 'text-cyan-50',
          subtext: 'text-cyan-200/60',
          nav: 'bg-[#131314]/80 border-purple-500/20',
          tabActive: 'text-small-orange border-small-orange shadow-[0_0_20px_rgba(255,140,0,0.3)]',
          tabInactive: 'text-white/20 hover:text-white',
        };
      case 'NEBULA':
        return {
          bg: 'bg-[#050510]',
          text: 'text-indigo-50',
          subtext: 'text-indigo-200/60',
          nav: 'bg-black/20 border-white/10 backdrop-blur-md',
          tabActive: 'text-cyan-400 border-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.3)]',
          tabInactive: 'text-white/20 hover:text-white',
        };
      case 'CITRUS':
        return {
          bg: 'bg-[#0A0A0A]',
          text: 'text-white',
          subtext: 'text-white/60',
          nav: 'bg-black/80 border-[#FF3B00]/20 backdrop-blur-md',
          tabActive: 'text-[#FF3B00] border-[#FF3B00] shadow-[0_0_15px_rgba(255,59,0,0.3)]',
          tabInactive: 'text-white/40 hover:text-white',
        };
      default: // PLAJAH and fallback
        return {
          bg: 'bg-transparent',
          text: 'text-white',
          subtext: 'text-white/40',
          nav: 'bg-black/40 border-white/5',
          tabActive: 'text-small-orange border-small-orange shadow-[0_0_20px_rgba(255,140,0,0.3)]',
          tabInactive: 'text-white/40 hover:text-white',
        };
    }
  };

  const s = getThemeStyles();

  const handleCreateAlbum = async (newAlbum: Album) => {
    // Publishing runs in the BACKGROUND now (the creator closes on submit and the
    // upload finishes in the tray). So this fires when a background job completes —
    // surface the result QUIETLY and never hijack navigation (the user may be
    // elsewhere). Ignore non-album results (e.g. a Reello Video, which already
    // lives in its own collection) so we don't push a malformed album into PREVIEW.
    const item = newAlbum as any;
    if (!item || !item.id || !item.type || !Array.isArray(item.tracks)) {
      if (editingAlbum) setEditingAlbum(null);
      return;
    }
    setAlbums(prev => prev.some(a => a.id === item.id) ? prev.map(a => a.id === item.id ? newAlbum : a) : [newAlbum, ...prev]);
    // If the user is currently viewing this album (PlayerView renders selectedAlbum),
    // refresh it too — otherwise edits (e.g. renamed tracks) don't appear until refetch.
    setSelectedAlbum(prev => (prev && prev.id === item.id ? newAlbum : prev));
    if (editingAlbum) setEditingAlbum(null);
  };

  const handleDeleteAlbum = async (id: string) => {
    await deleteCloudAlbum(id);
    setAlbums(albums.filter(a => a.id !== id));
    setShowDeleteConfirm(null);
  };

  const handleShareAlbum = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    // Direct link to the album itself — not `${pathname}?id=` (which was often the
    // homepage). buildShareUrl produces a URL the boot handler opens straight onto it.
    navigator.clipboard.writeText(buildShareUrl('album', id));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleBackToDashboard = () => {
    setSelectedAlbum(null);
    setSelectedGame(null);
    setSelectedVideo(null);
    setSelectedBook(null);
    setSelectedPoolId(null);
    setSelectedClassId(null);
    setViewedUserId(null);

    const path = isPublicView ? window.location.pathname : '/';
    if (isPublicView) {
      setIsPublicView(false);
    }
    
    setView('DASHBOARD', path);
    loadAlbums();
  };

  // Back from a Chora album → the main Chora page (also the fallback when the album
  // was opened directly from a shared link, where there's no in-app history to pop).
  const handleBackToChora = () => {
    setSelectedAlbum(null);
    setSelectedGame(null);
    setSelectedVideo(null);
    setSelectedBook(null);
    setPartyIdForAlbum(null);
    if (isPublicView) setIsPublicView(false);
    setView('MUSIC', isPublicView ? '/' : undefined);
    loadAlbums();
  };

  // Back from a Taleo film/series detail view (MOVIE_UX) → return to Taleo (MOVIES_TV)
  const handleBackToTaleo = () => {
    setSelectedMovieItem(null);
    if (isPublicView) setIsPublicView(false);
    setView('MOVIES_TV', isPublicView ? '/' : undefined);
  };

  const [visitedProfile, setVisitedProfile] = useState<UserProfile | null>(null);

  const handleVisitUser = async (uid: string, initialTab?: string) => {
    // Audius artists live off-platform — route to the Audius artist landing page.
    if (uid && uid.startsWith('audius:')) {
      const id = uid.replace(/^audius:/, '');
      if (id) {
        const art = await fetchAudiusArtistById(id).catch(() => null);
        if (art) { setAudiusArtist(art); setSelectedAlbum(null); setView('AUDIUS_ARTIST' as AppView); return; }
      }
    }
    setViewedUserId(uid);
    setInitialProfileTab(initialTab);
    setSelectedAlbum(null);
    setSelectedGame(null);
    setSelectedVideo(null);
    setSelectedBook(null);
    setSelectedPoolId(null);
    setSelectedClassId(null);
    
    setView('USER_PROFILE', `/profile/${uid}`);
    
    try {
      const p = await fetchUserProfile(uid);
      setVisitedProfile(p);
    } catch (err) {
      console.error(err);
    }
  };

  // Shell nav destinations are bare view ids, but "My Profile" also has to say whose profile.
  const handleShellNavigate = (id: string) => {
    if (id !== 'USER_PROFILE') { setView(id as AppView); return; }
    if (user) handleVisitUser(user.uid); else loginWithGoogle();
  };

  // Smart artist router — handles audius:, personal:, and Plajah UIDs
  const handleVisitArtist = async (uid: string) => {
    if (!uid) return;
    // Audius artists → AudiusArtistPage
    if (uid.startsWith('audius:')) {
      const id = uid.replace(/^audius:/, '');
      if (id) {
        const art = await fetchAudiusArtistById(id).catch(() => null);
        if (art) { setAudiusArtist(art); setSelectedAlbum(null); setView('AUDIUS_ARTIST' as AppView); return; }
      }
      return;
    }
    // Personal/locker artists → PersonalArtistPage with enriched data
    if (uid.startsWith('personal:')) {
      const name = uid.replace(/^personal:/, '').trim();
      if (name) {
        setPersonalArtistName(name);
        setView('PERSONAL_ARTIST');
      }
      return;
    }
    // Plajah users → ChoraArtistPage
    setChoraArtistId(uid);
    setView('CHORA_ARTIST');
  };

  const handleWelcomePackageDismiss = async () => {
    setShowWelcomePackage(false);
    if (!user) return;
    import('./services/backendService').then(({ updateUserProfile, sendSystemWelcomeDM }) => {
      updateUserProfile(user.uid, { hasSeenWelcomePackage: true, isPioneer: true } as any).catch(() => {});
      sendSystemWelcomeDM(user.uid, user.displayName || 'Creator').catch(() => {});
    });
  };

  const handleNotificationNavigate = async (notif: any) => {
    const link = notif.link as string | undefined;
    const targetId = notif.targetId as string | undefined;
    if (!link) return;

    // On-device notices (services/localNotifications): apply a waiting update / start the tour.
    if (link === 'pj:reload') {
      const { applyPendingUpdate, removeLocalNotification } = await import('./services/localNotifications');
      if (!applyPendingUpdate()) { removeLocalNotification('sw-update'); window.location.reload(); }
      return;
    }
    if (link === 'pj:smart-guide') {
      setSmartGuideEnabled(true);
      if (userProfile?.uid) updateUserProfile(userProfile.uid, { smartGuideEnabled: true } as any).catch(() => {});
      return;
    }

    // Plajah games (routes/gamerSocial.ts): `game-challenge:<id>` / `game-match:<id>` open the game overlay in place.
    if (link.startsWith('game-challenge:') || link.startsWith('game-match:')) {
      const { openGameLink } = await import('./services/gamerNet/socialClient');
      openGameLink(link);
      return;
    }

    // Support (routes/support.ts): `support-ticket:<id>` opens the person's ticket in the Aria Support chat;
    // `support-queue` opens Admin → Support for the owner.
    if (link.startsWith('support-ticket:')) {
      window.dispatchEvent(new CustomEvent('OPEN_BUG_REPORT', { detail: { ticketId: link.slice('support-ticket:'.length) } }));
      return;
    }
    if (link === 'support-queue') {
      try { sessionStorage.setItem('pj_admin_tab', 'SUPPORT'); } catch { /* private mode */ }
      setView('ADMIN_DASHBOARD');
      window.dispatchEvent(new CustomEvent('PJ_ADMIN_TAB', { detail: 'SUPPORT' }));
      return;
    }

    // Party invites (routes/gamerTogether.ts): `game-party:<id>` opens the party dock with Accept / Not now.
    if (link.startsWith('game-party:')) {
      const { openPartyLink } = await import('./services/gamerNet/togetherClient');
      openPartyLink(link);
      return;
    }

    // A gifted book (routes/sponsorCopies.ts): `claim-copy:<code>` opens the claim screen.
    if (link.startsWith('claim-copy:')) {
      const { openClaim } = await import('./services/sponsorCopies/client');
      openClaim({ code: link.slice('claim-copy:'.length) });
      return;
    }

    // Production Room deep link (`prodroom:<roomId>:<tab>:<itemId>`, see productionRoomsPolicy).
    if (link.startsWith('prodroom:')) {
      try {
        const [{ parseProductionRoomLink }, { openProductionRoomGlobal }] = await Promise.all([
          import('./services/productionRoomsPolicy'),
          import('./services/productionRoomClient'),
        ]);
        const parsed = parseProductionRoomLink(link);
        if (parsed) openProductionRoomGlobal(parsed);
      } catch { /* ignore */ }
      return;
    }

    // Content HQ review-request deep link (`content-hq:<assetId>`, see hqCollaboration.requestHqReview).
    // Resolve the asset's scope, open the right Content HQ surface, then focus its review panel.
    if (link.startsWith('content-hq:')) {
      const assetId = link.slice('content-hq:'.length);
      if (!assetId) return;
      try {
        const [{ fetchHqAsset }, { openHqAsset }] = await Promise.all([
          import('./services/hqCollaboration'),
          import('./components/ContentHQ'),
        ]);
        const asset = await fetchHqAsset(assetId).catch(() => null);
        const { fetchUserOrganizations } = await import('./services/organizationService');
        const inOrg = asset?.scopeKind === 'org' && !!user && (await fetchUserOrganizations(user.uid).catch(() => [])).some(o => o.id === asset.scopeId);
        if (inOrg && asset) {
          setOrgHubInitial({ orgId: asset.scopeId, contentHq: true });
          setView('ORG_HUB');
        } else {
          setDashboardInitialTab('ASSETS');
          setView('CREATOR');
        }
        // Give the target surface a beat to mount its HqFilesTab before focusing the asset.
        setTimeout(() => openHqAsset(assetId), 700);
      } catch { /* asset unreachable — leave the user where they are */ }
      return;
    }

    // Helper: after navigating, fire OPEN_COMMENTS so the player/article scrolls to comments
    const openComments = (id: string) => {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('OPEN_COMMENTS', { detail: { targetId: id } }));
      }, 400);
    };

    switch (link) {
      case 'CHAT': setView('CHAT'); break;
      // sendMessage notifications carry the room id — open that conversation, not the sender's profile.
      case 'MESSAGES':
        setView('CHAT');
        if (targetId) setSelectedChatRoomId(targetId);
        break;
      // The Post Man — a letter or calendar notification. targetId is the correspondence (chat room) id.
      case 'POSTMAN': {
        const { openPostman } = await import('./services/postman/postmanIntent');
        openPostman(targetId ? { room: 'LETTERS', roomId: targetId } : {});
        break;
      }
      case 'DEBATE_DETAIL':
        if (targetId) {
          // For DEBATE_CHALLENGE notifications, show the VS screen first
          if (notif.type === 'DEBATE_CHALLENGE') {
            window.dispatchEvent(new CustomEvent('CHALLENGE_VS', {
              detail: {
                debateId:       targetId,
                challengerId:   notif.senderId   ?? '',
                challengerName: notif.senderName ?? 'Challenger',
                challengerPhoto: notif.senderPhoto ?? '',
              },
            }));
            // Also navigate so DebateView is ready after VS screen closes
            setSelectedDebateId(targetId);
            setView('DEBATE_DETAIL');
          } else {
            setSelectedDebateId(targetId);
            setView('DEBATE_DETAIL');
          }
        }
        break;
      case 'FEED': setView('FEED'); break;
      case 'MEDIA_REPAIR': setMediaRepairOpen(true); break;
      case 'LIVE_HUB': setView('LIVE_HUB'); break;
      case 'WELCOME_PACKAGE': setView('WELCOME_PACKAGE'); break;
      case 'LIVETALK': setView('LIVE_HUB'); break;

      case 'READ':
        if (targetId) {
          setView('ARTICLES');
          openComments(targetId);
        }
        break;

      case 'ALBUM':
        if (targetId) {
          try {
            // Audius albums (`audius:album:<id>`) live on the network, not Firestore —
            // rehydrate them through the Audius resolver so deep-links/reloads work.
            if (targetId.startsWith('audius:')) {
              const { resolveAudiusShareId } = await import('./services/audiusService');
              const aud = await resolveAudiusShareId(targetId);
              if (aud) { handleSelectItem(aud); } else { setView('MUSIC'); }
              break;
            }
            const { fetchAlbumById } = await import('./services/backendService');
            const album = await fetchAlbumById(targetId);
            if (album) {
              handleSelectItem(album);
              openComments(targetId);
            } else {
              setView('MUSIC');
            }
          } catch { setView('MUSIC'); }
        }
        break;

      case 'VIDEO':
        if (targetId) {
          try {
            const { fetchVideoById } = await import('./services/backendService') as any;
            const video = fetchVideoById ? await fetchVideoById(targetId) : null;
            if (video) {
              handleSelectItem(video);
              openComments(targetId);
            } else {
              setView('VIDEOS');
            }
          } catch { setView('VIDEOS'); }
        }
        break;

      case 'DISCUSSION': setView('DISCUSSION'); break;

      case 'PROFILE':
        if (targetId) handleVisitUser(targetId);
        else if (notif.senderId) handleVisitUser(notif.senderId);
        break;

      case 'PROFILE_SETTINGS':
        // Relationship request/confirm → open my account settings (relationship section).
        setDashboardInitialTab('PROFILE');
        setView('CREATOR');
        break;

      default:
        if (notif.senderId) handleVisitUser(notif.senderId);
        break;
    }
  };

  const handleMessage = async (uid: string) => {
    if (!user) {
      await loginWithGoogle();
      return;
    }
    // Education-chat safety: if either side is a student/child, enforce the DM policy
    // (students can only message their teachers and guardians — never peers or strangers).
    const target = await fetchUserProfile(uid).catch(() => null);
    if (isStudentAccount(userProfile) || isStudentAccount(target)) {
      const decision = canDM(userProfile, target);
      if (!decision.allowed) { alert(decision.reason || 'This message isn\'t allowed.'); return; }
    }
    await createChatRoom([user.uid, uid], 'PRIVATE');
    setView('CHAT');
  };

  const sortedItems = [...albums]
    .filter(album => (album.type || 'MUSIC') === archiveTab)
    .sort((a, b) => {
      const aValue = a[sortConfig.key] || '';
      const bValue = b[sortConfig.key] || '';
      if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });

  const handlePurchase = (item: any, isAlbum: boolean) => {
    if (!user) {
      alert("Please sign in to make a purchase.");
      loginWithGoogle();
      return;
    }
    // Replaced alert with console log and ideally we'd show a modal
    console.log(`Purchase requested for ${isAlbum ? 'Album' : 'Item'}: ${item.title}. Price: $${item.price || '9.99'}`);
    // You could set a 'showPurchaseModal' state here
  };

  const handleSelectGame = async (game: Game) => {
    setSelectedAlbum(null);
    setSelectedVideo(null);
    setSelectedBook(null);
    setSelectedGame(game);
    setView('GAME_PLAYER');
    await updateGamePlayCount(game.id);
  };

  // The saved profile with any unsaved Settings → Appearance edits laid over it, so the look is live.
  const appearancePreview = useProfilePreview();
  // On someone's profile page their background/theme is shown to visitors, but only while that page is
  // open: nothing is written to the visitor's own settings, so it can never stick globally.
  const lookProfile = useMemo(() => {
    if (view === 'USER_PROFILE' && visitedProfile) return visitedProfile;
    return appearancePreview && userProfile ? { ...userProfile, ...appearancePreview } : userProfile;
  }, [view, visitedProfile, userProfile, appearancePreview]);

  useEffect(() => {
    const activeProfile = lookProfile;
    const bgAllowed = activeProfile?.customBgEnabled !== false;
    const themeAllowed = activeProfile?.customThemeEnabled !== false;
    // Only mark the body as having a custom background when something will actually render.
    // bgAllowed: user's frosted/video bg is enabled AND a URL exists
    // themeAllowed: user has an active theme preset with assets
    const hasBg =
      (bgAllowed && !!(activeProfile?.frostedBackground || activeProfile?.videoBackgroundUrl)) ||
      (themeAllowed && !!(activeTheme?.assets?.length));
    if (hasBg) {
      document.body.classList.add('has-custom-background');
    } else {
      document.body.classList.remove('has-custom-background');
    }
  }, [lookProfile, activeTheme]);

  // Veil strength + interface-panel opacity for the custom background (see theme-system.css).
  useEffect(() => {
    const p = lookProfile;
    const c = resolveBgControls(p);
    const b = document.body;
    b.style.setProperty('--pj-veil', String(c.veilPct / 100));
    b.style.setProperty('--pj-ui-alpha', String(c.uiPct / 100));
  }, [lookProfile]);

  // Creative studios get frosted-glass panels over an ambient palette wash (theme-system.css).
  useEffect(() => {
    const creative = /^(MUSIC|MELOS|MELOS_BEATS|AMBO|AMBO_PRO|TELA.*|PLAJAH_PIXELS|PODCAST_STUDIO|SPATIAL_MIXER|EVENT_PRODUCTION_STUDIO|TERRA_STUDIO|CROSSOVER|SMART_DIRECTOR|AVATAR_STUDIO|FABULA|CHORA.*|ARTIST_MANAGER|CREATOR_HUB|MEDIA_CONVERTER|TRANSCRIPT_GRAPHICS)$/.test(String(view));
    if (creative) document.body.setAttribute('data-pj-creative', ''); else document.body.removeAttribute('data-pj-creative');
    return () => document.body.removeAttribute('data-pj-creative');
  }, [view]);

  // Measure the real brightness of the custom background so the scrim (and the contrast guard)
  // are sized to the image, not guessed.
  useEffect(() => {
    if (document.body.classList.contains('has-theme-bg')) return; // a Theme Studio background owns the tone
    const activeProfile = lookProfile;
    const bgAllowed = activeProfile?.customBgEnabled !== false;
    const themeAllowed = activeProfile?.customThemeEnabled !== false;
    let url: string | null = null;
    if (themeAllowed && activeTheme?.assets?.length) {
      const a = activeTheme.assets[themeAssetIndex % activeTheme.assets.length];
      if (a.type !== 'VIDEO') url = a.url;
    } else if (bgAllowed && activeProfile?.frostedBackground && !activeProfile?.videoBackgroundUrl) {
      url = activeProfile.frostedBackground;
    }
    if (!url) {
      // Video / no image: assume the safest (bright) scrim when a background is present.
      if (document.body.classList.contains('has-custom-background')) setBackgroundTone(null); else clearBackgroundTone();
      return;
    }
    let live = true;
    measureImageUrl(url).then(l => { if (live) setBackgroundTone(l); });
    return () => { live = false; };
  }, [lookProfile, activeTheme, themeAssetIndex]);

  // Last line of defence for text: re-checks real rendered contrast and fixes what CSS missed.
  useEffect(() => {
    if (getPlatformInfo().isTV) return;
    // A slow device may skip this on dark themes, never on Light/Pastel: without it those stay half dark.
    const needed = theme === 'LIGHT' || theme === 'PASTEL';
    return startContrastGuard(() => (needed || getPerfTier() !== 'low') && theme !== 'BIG_SCREEN' && theme !== 'PHONE');
  }, [theme]);

  useEffect(() => {
    const activeProfile = lookProfile;
    const curId = activeProfile?.activeThemePresetId || null;
    if (curId !== activeThemeId) {
      setActiveThemeId(curId);
      setThemeAssetIndex(0);
      setThemeAssetLoopCount(0);
      if (curId) {
        fetchThemePresetById(curId).then(theme => setActiveTheme(theme)).catch(console.error);
      } else {
        setActiveTheme(null);
      }
    }
  }, [lookProfile, activeThemeId]);

  useEffect(() => {
    if (!activeTheme || !activeTheme.assets || activeTheme.assets.length <= 1) return;
    const asset = activeTheme.assets[themeAssetIndex % activeTheme.assets.length];
    if (asset && asset.type === 'PHOTO') {
      const timeout = setTimeout(() => {
        setThemeAssetIndex((prev) => (prev + 1) % activeTheme.assets.length);
      }, 15000); // 15 seconds for photos
      return () => clearTimeout(timeout);
    }
  }, [activeTheme, themeAssetIndex]);

  useEffect(() => {
    if (viewedUserId && view === 'USER_PROFILE' && (!visitedProfile || visitedProfile.uid !== viewedUserId)) {
      fetchUserProfile(viewedUserId).then(setVisitedProfile).catch(console.error);
    }
  }, [viewedUserId, view, visitedProfile]);

  // USER_PROFILE renders nothing without a uid. Reload resume, Back, the player and studio "back"
  // buttons all arrive here with just the view, which means the signed-in person's own profile.
  useEffect(() => {
    if (view === 'USER_PROFILE' && !viewedUserId && user) {
      setViewedUserId(user.uid);
      window.history.replaceState({ view: 'USER_PROFILE' }, '', `/profile/${user.uid}`);
    }
  }, [view, viewedUserId, user]);

  // Build the ad slot pool once on mount — profiles + latest album + custom user ads
  useEffect(() => {
    fetchFeaturedProfiles().then(async profiles => {
      const seed = Math.floor(Date.now() / 86400000);
      const shuffled = [...profiles].sort((a, b) => {
        const ha = (a.uid.charCodeAt(0) + seed) % 97;
        const hb = (b.uid.charCodeAt(0) + seed) % 97;
        return ha - hb;
      });
      // Fetch latest album AND custom ad for the first 10 profiles in parallel
      const top = shuffled.slice(0, 10);
      const [albumEntries, adEntries] = await Promise.all([
        Promise.all(top.map(p => fetchLatestAlbumForUser(p.uid).then(a => [p.uid, a] as const))),
        Promise.all(top.map(p => loadUserAd(p.uid).then(a => [p.uid, a] as const))),
      ]);
      const albumMap = new Map(albumEntries.filter(([, a]) => !!a) as [string, import('./types').Album][]);
      const adMap   = new Map(adEntries.filter(([, a]) => !!a)   as [string, import('./types').UserAd][]);

      const slots: AdSlot[] = [{ kind: 'plus' }];
      // Real featured shop products (orgs, departments, creators). The demo product only fills in when no shop has featured one yet.
      const featured = await import('./services/commerceBus').then(m => m.fetchFeaturedStoreProducts(6)).catch(() => []);
      if (featured.length) featured.forEach(product => slots.push({ kind: 'store', product }));
      else if (DEMO_STORE_PRODUCTS[0]) slots.push({ kind: 'product', product: DEMO_STORE_PRODUCTS[0] });
      for (const profile of shuffled) {
        const customAd = adMap.get(profile.uid);
        if (customAd) {
          // Custom ad takes precedence — profile slot is skipped, custom_ad is 30 s
          slots.push({ kind: 'custom_ad', ad: customAd, profile });
        } else {
          slots.push({ kind: 'profile', profile });
          const album = albumMap.get(profile.uid);
          if (album) slots.push({ kind: 'album', album, profile });
        }
      }
      // Plajah FM's staff: the show on air now near the top, and one virtual artist (a different one
      // each day) further down the rotation.
      slots.splice(1, 0, { kind: 'onair', focus: 'show' });
      const artistIds = ['vyra', 'orsolya', 'remi'];
      slots.splice(Math.min(slots.length, 5), 0, { kind: 'onair', focus: artistIds[seed % artistIds.length] });
      // Plajah's own promo spots lead the rotation and come round again every few slots.
      const promos = panelPromos();
      let rotation: AdSlot[] = slots;
      if (promos.length) {
        const withPromos: AdSlot[] = [];
        let p = 0;
        slots.forEach((s, i) => {
          if (i % 3 === 1) withPromos.push({ kind: 'promo', promo: promos[p++ % promos.length] });
          withPromos.push(s);
        });
        if (!withPromos.some(s => s.kind === 'promo')) withPromos.push({ kind: 'promo', promo: promos[0] });
        rotation = withPromos;
      }
      // Plajah Games: one game every few slots, each its own card (early-dev warning + Play now).
      // At most one game per 4 slots, so games stay a share of the rail rather than taking it over;
      // the list starts at a different game each day, so every game gets airtime over the week.
      const games = railGames(seed);
      if (games.length) {
        const GAME_EVERY = 4;
        const withGames: AdSlot[] = [];
        let g = 0;
        rotation.forEach((s, i) => {
          withGames.push(s);
          if (i % GAME_EVERY === GAME_EVERY - 1 && g < games.length) withGames.push({ kind: 'game', game: games[g++] });
        });
        if (g === 0) withGames.push({ kind: 'game', game: games[0] });
        rotation = withGames;
      }
      setAdSlots(rotation);
    }).catch(() => {});
  }, []);

  // Variable-duration timer: profile = 15s, album = 45s, plus = 25s; a promo spot runs its full
  // length. The rotation holds while the tab is hidden, so nobody comes back to a skipped queue.
  const [docHidden, setDocHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => {
    if (adSlots.length === 0 || docHidden) return;
    const current = adSlots[adSlotIdx % adSlots.length];
    const duration = current.kind === 'promo' && current.promo.durationSec
      ? current.promo.durationSec * 1000
      : AD_DURATION[current.kind];
    const t = setTimeout(() => setAdSlotIdx(i => i + 1), duration);
    return () => clearTimeout(t);
  }, [adSlotIdx, adSlots, docHidden]);

  // Second cell rotates on its own clock.
  useEffect(() => {
    if (adSlots.length === 0) return;
    const current = adSlots[adSlotIdx2 % adSlots.length];
    const t = setTimeout(() => setAdSlotIdx2(i => i + 1), AD_DURATION[current.kind] + 4000);
    return () => clearTimeout(t);
  }, [adSlotIdx2, adSlots]);

  // The feed tells us whose post is on screen (PostCard's impression observer dispatches this).
  useEffect(() => {
    const onFocus = (e: Event) => {
      const uid = (e as CustomEvent).detail?.uid;
      if (typeof uid === 'string' && uid) setFeedFocusUid(uid);
    };
    window.addEventListener('plajah:feed-focus', onFocus);
    return () => window.removeEventListener('plajah:feed-focus', onFocus);
  }, []);

  // Context cell: on a profile page it is that person; in the feed it is the author in view. Their live broadcast
  // first, else an ad for their content (own ad, newest release), else their profile card. No context = a normal ad.
  const ctxUid = view === 'USER_PROFILE' ? viewedUserId : view === 'FEED' ? feedFocusUid : null;
  useEffect(() => {
    if (!ctxUid) { setCtxSlot(null); return; }
    let alive = true;
    const t = setTimeout(() => {
      Promise.all([
        fetchUserProfile(ctxUid).catch(() => null),
        loadUserAd(ctxUid).catch(() => null),
        fetchLatestAlbumForUser(ctxUid).catch(() => null),
      ]).then(([profile, ad, album]) => {
        if (!alive) return;
        if (!profile) { setCtxSlot(null); return; }
        if (profile.liveStreamConfig?.isActive) setCtxSlot({ kind: 'live', profile });
        else if (ad) setCtxSlot({ kind: 'custom_ad', ad, profile });
        else if (album) setCtxSlot({ kind: 'album', album, profile });
        else setCtxSlot({ kind: 'profile', profile });
      });
    }, 350); // settle while the feed scrolls
    return () => { alive = false; clearTimeout(t); };
  }, [ctxUid]);

  // A shared link keeps the loader up (never the globe launch page) until the shared item has
  // taken over the screen: ends once something other than LANDING shows, or after 8s.
  useEffect(() => {
    if (!shareResolving) return;
    if (view !== 'LANDING' || countdownAlbumId || activeLiveFeed) { setShareResolving(false); return; }
    const t = setTimeout(() => setShareResolving(false), 8000);
    return () => clearTimeout(t);
  }, [shareResolving, view, countdownAlbumId, activeLiveFeed]);

  const holdForShare = shareResolving && view === 'LANDING' && !countdownAlbumId && !activeLiveFeed;
  if ((isLoading && view !== 'LANDING') || holdForShare) {
    // Same look as the pre-mount splash in index.html (chevron + sliding bar) so the handoff is seamless.
    return (
      <div id="pj-load" role="status" aria-label="Loading Plajah">
        <svg viewBox="0 0 100 100" width="88" height="88" aria-hidden="true">
          <defs>
            <linearGradient id="pjLoadGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#6B0099" />
              <stop offset="50%" stopColor="#D40055" />
              <stop offset="100%" stopColor="#FF8C00" />
            </linearGradient>
          </defs>
          <path d="M30 20 L70 50 L30 80" fill="none" stroke="url(#pjLoadGrad)" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div id="pj-load-bar"><i /></div>
      </div>
    );
  }

  const handleSetTheme = (newTheme: ThemeType) => {
    chosenThemeRef.current = newTheme;
    setOverallChoice(newTheme); // the resolver effect applies it (respecting any per-app look)
    if (userProfile?.uid) {
      updateUserProfile(userProfile.uid, {
        uiSettings: {
          ...userProfile.uiSettings,
          lastTheme: newTheme,
          themeMode: 'manual',
        }
      });
    }
  };

  return (
    <ErrorBoundary>
      <FediverseProvider>
      <BadgeProvider>
        <PointsProvider>
          <AchievementProvider>
            <UploadProvider>
              <PublishQueueProvider>
              <NotificationProvider>
                <NetworkMonitorProvider onDegradation={handleNetworkDegradation}>
                <ActiveIdentityProvider>
                <CallProvider>
                <SpatialProvider initialValue={userProfile?.uiSettings?.isSpatialModeEnabled}>
        <TVNavigationLayer />
        <PartyToastHost />
        {/* An account waiting to be deleted: set and cleared by the server (services/accountDeletion/job.ts). */}
        {!!(userProfile as any)?.deletionPending && !/^\/delete-account/.test(window.location.pathname) && (
          <a href="/delete-account" className="fixed inset-x-4 bottom-24 z-[9999] mx-auto max-w-md px-4 py-3 rounded-xl bg-red-700 text-white text-sm font-semibold text-center shadow-xl">
            Your account is waiting to be deleted. Tap here to keep it.
          </a>
        )}
        {/* Mounted early and outside the view switch so its key listener registers once, before any
            screen's, and so an assigned duty survives navigation. Renders nothing in standby. */}
        {getPlatformInfo().isTV && <Suspense fallback={null}><TvReceiverHost /></Suspense>}
        {tvPairCode && !getPlatformInfo().isTV && <Suspense fallback={null}><TvPairClaimView code={tvPairCode} onClose={closeTvPair} /></Suspense>}
        {ehTuneCode && <Suspense fallback={null}><EndlessHourCompanionView code={ehTuneCode} onClose={closeEhTune} /></Suspense>}
        <TooltipSuppressor />
        <ResumeUploadPrompt />
        {/* Fair Process: calm account-standing banner + Appeal Center (renders nothing in good standing). */}
        <StandingBanner />
        <TermsUpdateBar />
        {/* Plajah TV-app opening ident — a random bumper from the platform library, once per launch. */}
        {!tvIntroDone && <PlatformBumperPlayer kind="TV_OPEN_BUMPER" onDone={() => setTvIntroDone(true)} />}
        <Suspense fallback={
          <div className="fixed inset-0 flex items-center justify-center bg-black z-[200]">
            <div className="flex flex-col items-center gap-4">
              <Logo className="w-24 h-24" />
              <div className="w-48 h-1 bg-white/10 rounded-full overflow-hidden">
                <motion.div 
                  initial={{ x: '-100%' }}
                  animate={{ x: '100%' }}
                  transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }}
                  className="w-full h-full bg-small-orange"
                />
              </div>
            </div>
          </div>
        }>
          {/* /link is the phone half of TV sign-in, reached by scanning the QR on the television.
              It is tested FIRST, before any view routing, because a fresh page load computes
              view = 'LANDING' — which used to render the marketing page instead, leaving the
              approval screen unreachable and the TV waiting forever. It renders signed-in or
              not; TvLinkApproval itself asks the viewer to sign in when there is no session. */}
          {/* /ds is the design-system gallery. Tested before view routing for the same
              reason /link is: a fresh load computes view = 'LANDING', which would render
              the marketing page instead. It renders standalone — no shell, no auth — because
              its job is to isolate the control layer from everything around it. */}
          {typeof window !== 'undefined' && window.location.pathname.startsWith('/ds') ? (
            <Suspense fallback={null}><DesignSystemGallery /></Suspense>
          ) : typeof window !== 'undefined' && /^\/delete-account\/?$/.test(window.location.pathname) ? (
            /* Tested before view routing like /ds and /link: a fresh load computes view = 'LANDING'. */
            <Suspense fallback={null}><DeleteAccountPage onBack={() => { window.location.href = '/'; }} /></Suspense>
          ) : typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('amboOut') ? (
            /* An Ambo output window is ONLY the output — no chrome, no nav, no
               player. Short-circuits above everything else so a projector can
               never show the app by mistake. */
            <Suspense fallback={null}><AmboOutputWindow /></Suspense>
          ) : typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('partyDisplay') || new URLSearchParams(window.location.search).get('partyEvent')) ? (
            /* Party / Event Mode Display Receiver: turns any connected browser into a visual & audio output destination */
            <Suspense fallback={null}><AmboPartyEventReceiver /></Suspense>
          ) : typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('djOut') ? (
            /* The DJ Console pop-out: Program Out mirror (?djOut=1) or the Pixels
               controls (?djOut=controls). Output only — same reasoning as amboOut. */
            <Suspense fallback={null}><DjOutputWindow /></Suspense>
          ) : typeof window !== 'undefined' && window.location.pathname.startsWith('/link') ? (
            <Suspense fallback={null}><TvLinkApproval /></Suspense>
          ) : (view === 'LIVE_FX_LAB' || (typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('view') === 'live-fx-lab' || new URLSearchParams(window.location.search).get('lab') === 'livefx'))) ? (
            <Suspense fallback={<div className="min-h-screen bg-[#05060a] flex items-center justify-center text-white/40 text-xs font-mono uppercase tracking-widest">Loading Live FX Studio…</div>}>
              <LiveAudioFxAuditionLab onBack={() => {
                if (typeof window !== 'undefined') {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('view');
                  url.searchParams.delete('lab');
                  window.history.replaceState({}, '', url.toString());
                }
                setView('MUSIC');
              }} />
            </Suspense>
          ) :/* A television never sees the marketing landing page. It gets the sign-in screen a TV
              actually needs — logo, saved profiles, QR — because the alternative is asking
              someone to type a password with a D-pad. */
          view === 'LANDING' && getPlatformInfo().isTV && !user ? (
          <Suspense fallback={null}>
            <TvSignInView
              savedProfiles={(userProfile as any)?.linkedAccounts || []}
              onSignedIn={() => setView(getTvHome() as AppView)}
            />
          </Suspense>
        ) : view === 'LANDING' && isWindowsApp() ? (
          <Suspense fallback={<div className="fixed inset-0 bg-[#07010f] grid place-items-center text-orange-400 font-mono z-50"><div className="flex flex-col items-center gap-3"><div className="w-8 h-8 border-2 border-orange-500/30 border-t-orange-500 rounded-full animate-spin" /><span>Launching Front Row Experience...</span></div></div>}>
            <PlajahFseView
              userProfile={userProfile}
              onExit={() => setView('DASHBOARD')}
              onNavigateToService={(service) => {
                const s = service.toLowerCase();
                if (s.includes('music') || s.includes('chora')) setView('MUSIC');
                else if (s.includes('cinema') || s.includes('taleo') || s.includes('theatre') || s.includes('film') || s.includes('movie')) setView('MOVIES_TV');
                else if (s.includes('sports') || s.includes('arena')) setView('PLAJAH_SPORTS');
                else if (s.includes('arcade') || s.includes('game')) setView('GAMES');
                else setView('DASHBOARD');
              }}
            />
          </Suspense>
        ) : view === 'LANDING' ? (
          <LandingPage 
            onEnter={handleEnterApp} 
            onVisitUser={handleVisitUser}
            onEnterPortal={(entry) => enterPortal(entry)}
            chooser={portalChooser}
            onDismissChooser={() => setPortalChooser(false)}
            homeLabel={isElevateHome() || (userProfile as any)?.elevateHome ? 'Elevate' : 'your home'}
          />
        ) : (
          <div className={`h-real-screen w-full flex flex-col relative z-0 overflow-hidden bg-transparent no-select ${(lookProfile?.frostedBackground || lookProfile?.videoBackgroundUrl) ? 'is-custom-bg' : ''}`}>
            {/* Universal Background Layer — inline styles bypass CSS/Tailwind layer conflicts */}
            <div
              id="universal-background"
              style={{ position: 'fixed', inset: 0, zIndex: -1, overflow: 'hidden', pointerEvents: 'none' }}
            >
              {/* Base theme gradient — always present so the background is never blank */}
              <div
                className="absolute inset-0 transition-all duration-700"
                style={{ background: THEME_BG[theme] ?? THEME_BG.PLAJAH }}
              />
              <ThemeSpecBackground />
              <AnimatePresence mode="wait">
                {(() => {
                  // A looping video under blur-[40px] plus a full-viewport backdrop-blur is the
                  // single most expensive thing on the page, and TV compositors handle it worst.
                  // The base gradient above stays unconditional, so dropping this is never blank.
                  if (!shouldEnableEffect('customBackground')) return null;
                  const activeProfile = lookProfile;
                  if (!activeProfile) return null;

                  const {
                    videoBackgroundUrl,
                    frostedBackground,
                    videoBackgroundBlur = true,
                    videoBackgroundFrosted = true,
                    customBgEnabled,
                    customThemeEnabled
                  } = activeProfile;

                  const bgAllowed = customBgEnabled !== false;
                  const themeAllowed = customThemeEnabled !== false;

                  const ctl = resolveBgControls(activeProfile);
                  let finalVideoUrl = bgAllowed ? videoBackgroundUrl : null;
                  let finalPhotoUrl = bgAllowed ? frostedBackground : null;
                  // Still / video toggle: when both are uploaded the person chooses which one plays.
                  if (ctl.source === 'image' && finalPhotoUrl) finalVideoUrl = null;
                  else if (ctl.source === 'video' && finalVideoUrl) finalPhotoUrl = null;

                  // Evaluate active theme assets
                  if (themeAllowed && activeTheme && activeTheme.assets && activeTheme.assets.length > 0) {
                      const asset = activeTheme.assets[themeAssetIndex % activeTheme.assets.length];
                      if (asset.type === 'VIDEO') {
                          finalVideoUrl = asset.url;
                          finalPhotoUrl = null;
                      } else {
                          finalPhotoUrl = asset.url;
                          finalVideoUrl = null;
                      }
                  }

                  if (!finalVideoUrl && !finalPhotoUrl) return null;

                  return (
                    <motion.div
                      key={finalVideoUrl || finalPhotoUrl}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 1.5 }}
                      className="absolute inset-0 w-screen h-screen"
                    >
                      {finalVideoUrl ? (
                        <video
                          src={finalVideoUrl}
                          autoPlay
                          muted
                          playsInline
                          onEnded={(e) => {
                             if (activeTheme && activeTheme.assets && activeTheme.assets.length > 1) {
                                 const nextCount = themeAssetLoopCount + 1;
                                 if (nextCount > 2) { // 3 loops (0, 1, 2)
                                     setThemeAssetLoopCount(0);
                                     setThemeAssetIndex((prev) => (prev + 1) % activeTheme.assets.length);
                                 } else {
                                     setThemeAssetLoopCount(nextCount);
                                     e.currentTarget.play(); // Play again
                                 }
                             } else {
                                 e.currentTarget.play(); // No other assets, just loop
                             }
                          }}
                          className="w-full h-full object-cover transition-all duration-700"
                          style={{ filter: ctl.blurPx ? `blur(${ctl.blurPx}px)` : undefined, transform: ctl.blurPx ? `scale(${1 + ctl.blurPx / 300})` : undefined }}
                        />
                      ) : finalPhotoUrl ? (
                        <div
                          className="w-full h-full bg-cover bg-center transition-all duration-700"
                          style={{ backgroundImage: `url(${finalPhotoUrl})`, filter: ctl.blurPx ? `blur(${ctl.blurPx}px)` : undefined, transform: ctl.blurPx ? `scale(${1 + ctl.blurPx / 300})` : undefined }}
                        />
                      ) : null}
                      
                      {/* The THEME's own gradient laid over the media with its own opacity + blend mode —
                          0 shows the picture/video untouched, more lets the theme's colour wash through. */}
                      {ctl.themeOpacity > 0 && (
                        <div className="absolute inset-0" style={{ background: THEME_BG[theme] ?? THEME_BG.PLAJAH, opacity: ctl.themeOpacity / 100, mixBlendMode: ctl.blend as React.CSSProperties['mixBlendMode'] }} />
                      )}
                      {ctl.frostPct > 0 && shouldEnableEffect('blur') && (
                        <div className="absolute inset-0" style={{ backdropFilter: `blur(${Math.round(ctl.frostPct * 0.6)}px)`, WebkitBackdropFilter: `blur(${Math.round(ctl.frostPct * 0.6)}px)`, background: `rgba(0,0,0,${(ctl.frostPct / 300).toFixed(3)})` }} />
                      )}
                    </motion.div>
                  );
                })()}
              </AnimatePresence>
              {/* Theme-matched scrim: keeps text readable over any custom photo/video. */}
              <div className="pj-bg-scrim" />
            </div>

            {shouldEnableEffect('visualizer') && <BackgroundFrequencyGraph />}

            {theme === 'CITRUS' && shouldEnableEffect('parallax') && <CitrusWaterDrops />}
            {theme === 'NEBULA' && (
              <>
                {shouldEnableEffect('parallax') && <NebulaBackground />}
                {view !== 'VIDEOS' && view !== 'MOVIES_TV' && view !== 'MOVIE_UX' && view !== 'PLAYER' && view !== 'AVATAR_STUDIO' && (
                  shouldEnableEffect('visualizer') && <Suspense fallback={null}><NebulaVisualizer analyser={analyser} isPlaying={isPlaying} /></Suspense>
                )}
              </>
            )}

            {/* ── Persistent Universal Global Toolbar (Desktop) ── */}
            {(!getPlatformInfo().isTV && !isMobile && theme !== 'PHONE' && view !== 'MOVIE_UX' && view !== 'GAME_PLAYER' && view !== 'PLAJAH_FSE') && (
              <Suspense fallback={null}>
              <DesktopGlobalToolbar
                view={view}
                onNavigate={(v) => setView(v as any)}
                user={user}
                userProfile={userProfile}
                activePersonaKey={activePersonaKey}
                onOpenPersonaModal={() => setIsPersonaModalOpen(true)}
                onOpenSearch={() => {
                  // The command pillar claims this with preventDefault; the search page covers shells without one.
                  if (window.dispatchEvent(new CustomEvent('plajah:open-command', { cancelable: true }))) setView('SEARCH');
                }}
                isFullscreen={isFullscreen}
                onToggleFullscreen={handleToggleFullscreen}
                isWindowsNative={isWindowsApp()}
                onOpenNotification={handleNotificationNavigate}
                onOpenNetworkHealth={() => { setDashboardInitialTab('NETWORK_DIAGNOSTICS' as any); setView('CREATOR'); }}
              />
              </Suspense>
            )}

            {/* ── Main Application Workspace (billboard + navigation rail + platform application viewport) ── */}
            <div className="pj-app-workspace flex-1 flex flex-col lg:flex-row w-full overflow-hidden min-h-0 relative">

            {/* Ad Billboard — full-height canvas. Sits on the LEFT normally; Split (B) AND the
                horizontal Bar (C) move it to the FAR RIGHT (order + left border); Bar makes it
                narrower and drops it below the fixed top nav bar. */}
          {/* Creative tools suppress the far-left vertical ad billboard on Windows and Android
              apps, while social feeds, Chora, Reello, Taleo, and Lorea always retain it. */}
          {/* Viewing surfaces and creative tools retract it on every platform (AD_RAIL_QUIET_VIEWS),
              and so does any unmuted video someone is watching; social feeds, Chora, Reello, Taleo
              and Lorea keep it. */}
          {(!isPublicView && !getPlatformInfo().isTV && view !== 'EVENT_PHOTO_POOL' && view !== 'ORA' && !adRailRetracted) && (
            <aside data-pj-ad-rail className={`pj-ad-rail-in hidden lg:block z-50 shrink-0 overflow-hidden border-white/[0.06] relative ${
              navLayout.isBar
                ? `lg:order-last border-l lg:w-56 sticky ${shellNext.enabled ? 'lg:top-[calc(100px+var(--pj-toolbar-h,0px))] h-[calc(100vh-100px-var(--pj-toolbar-h,0px))]' : 'lg:top-14 h-[calc(100vh-3.5rem)]'}`
                : navLayout.isSplit
                  ? 'lg:order-last border-l lg:w-80 sticky top-0 h-screen'
                  : 'lg:w-80 border-r sticky top-0 h-screen'
            }`}>
              {railOrg && railOrgTurn && (
                /* Elevate pages: the org's own billboard. Once the account is a month old, regular ads TAKE TURNS
                   with it (one thing in the pillar at a time, Kenne 12-08) instead of stacking under it. */
                <div className="absolute inset-0 z-10" style={{ background: '#0E0C13' }}>
                  <Suspense fallback={null}><OrgNewsRail
                    org={railOrg}
                    adsBelow={false}
                    canManage={!!user && (railOrg.creatorId === user.uid || railOrg.accountUid === user.uid)}
                    onOpen={(item) => {
                      if (item.kind === 'video') { handleSelectItem(item.raw as any); return; }
                      if (item.kind === 'release') { handleSelectItem(item.raw.raw as any); return; }
                      requestOrgPage({ orgId: railOrg.id, tab: item.kind === 'product' ? 'SHOP' : 'HOME' });
                      openOrgFromPillar(railOrg.id);
                    }}
                  /></Suspense>
                </div>
              )}
              {(!railOrg || (railAdsOk && !railOrgTurn)) && (
              <div className={railOrg ? 'absolute inset-0' : 'contents'}>
              {isEducationAccount(effectiveProfile) ? (
                /* Education accounts never see ads here — a rotating learning rail instead:
                   the Chora/Taleo "history of the day", real Met/Art-Institute open-access art,
                   and nano-lesson factoids across disciplines. */
                <Suspense fallback={null}>
                  <EducationRail uid={userProfile?.uid} onNavigate={(v) => setView(v as AppView)} />
                </Suspense>
              ) : (
              <>
              {(() => {
                // One full-height ad in the column (Kenne, 12-05). It follows the person in view when there is one;
                // Elevate pages keep their single ad under the org news.
                return [{ idx: adSlotIdx, forced: (railOrg ? undefined : (ctxSlot || undefined)) as AdSlot | undefined }];
              })().map((cell, cellN, cells) => (
              <div
                key={cellN}
                // pj-dark-stage: every rail ad is full-bleed artwork, so its text stays light in Light/Pastel too.
                className={`pj-dark-stage absolute inset-x-0 overflow-hidden ${
                  cells.length === 1 ? 'inset-y-0' : cellN === 0 ? 'top-0 h-1/2 border-b border-white/[0.06]' : 'bottom-0 h-1/2'
                }`}
              >
              <AnimatePresence mode="sync">
              {((adSlotIdx: number, forced?: AdSlot) => {
                const slots = adSlots.length > 0 ? adSlots : [{ kind: 'plus' as const }];
                const currentSlot = forced || slots[adSlotIdx % slots.length];
                const dotTotal = Math.min(slots.length, 7);
                const dotActive = adSlotIdx % dotTotal;
                const poolSize = dotTotal; // keep for dot rendering compat
                const slot = dotActive;    // keep for dot rendering compat
                const fadeS = AD_CROSSFADE_MS / 1000;

                /* ── Compute slot content, then crossfade-wrap ── */
                let slotContent: React.ReactNode;

                if (currentSlot.kind === 'promo') {
                  slotContent = (
                    <PromoBillboard
                      key={`promo-${adSlotIdx}`}
                      promo={currentSlot.promo}
                      dotCount={dotTotal}
                      dotIdx={dotActive}
                      onTune={ch => { setLiveChannelFocus({ plajahId: ch.plajahId, ownerId: ch.ownerId }); setView('LIVE_HUB' as AppView); }}
                      onOpen={v => setView(v as AppView)}
                    />
                  );
                } else if (currentSlot.kind === 'game') {
                  slotContent = (
                    <GameRailCard
                      key={`game-${currentSlot.game.id}-${adSlotIdx}`}
                      game={currentSlot.game}
                      dotCount={dotTotal}
                      dotIdx={dotActive}
                      onPlay={g => { requestPlayGame(g.id); setView('GAMES'); }}
                    />
                  );
                } else if (currentSlot.kind === 'onair') {
                  slotContent = (
                    <OnAirBillboard
                      key={`onair-${currentSlot.focus}-${adSlotIdx}`}
                      focus={currentSlot.focus}
                      onListen={() => { setSelectedRadioArtistId(undefined); setRadioOpenFm(true); setView('RADIO' as AppView); }}
                      dotCount={dotTotal}
                      dotIdx={dotActive}
                    />
                  );
                } else if (currentSlot.kind === 'live') {
                  const lp = currentSlot.profile;
                  slotContent = (
                    <button
                      key={`live-${lp.uid}`}
                      onClick={() => { setLiveChannelFocus({ plajahId: (lp as any).plajahId, ownerId: lp.uid }); setView('LIVE_HUB' as AppView); }}
                      className="group relative block w-full h-full text-left overflow-hidden cursor-pointer"
                      style={{ background: 'radial-gradient(120% 80% at 50% 20%, #3a0a2a 0%, #0b0610 70%)' }}
                    >
                      {(lp.customPhotoURL || lp.photoURL) && (
                        <img src={(lp.customPhotoURL || lp.photoURL) as string} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60 group-hover:scale-105 transition-transform duration-[1200ms]" />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
                      <div className="absolute top-3 left-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-600 text-white text-[9px] font-black uppercase tracking-[0.25em]">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> On air
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 p-4">
                        <p className="text-[8px] font-black uppercase tracking-[0.3em] text-small-orange mb-1">Live broadcast</p>
                        <p className="text-white font-black text-lg leading-tight line-clamp-2 mb-2.5">{lp.displayName}</p>
                        <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-small-orange text-black text-[10px] font-black uppercase tracking-widest group-hover:scale-105 transition-transform">Watch live</span>
                      </div>
                    </button>
                  );
                } else if (currentSlot.kind === 'custom_ad') {
                  slotContent = (
                    <Suspense fallback={null}>
                      <AdBillboardRenderer
                        ad={currentSlot.ad}
                        profile={currentSlot.profile}
                        onVisitProfile={handleVisitUser}
                        onOpenAsset={ad => {
                          if (ad.promotedAssetId && ad.promotedType === 'MUSIC') {
                            const fullAlbum = albums.find(a => a.id === ad.promotedAssetId) || { id: ad.promotedAssetId, title: ad.promotedAssetTitle, coverImage: ad.promotedAssetImageUrl } as any;
                            setSelectedAlbum(fullAlbum);
                            setView('PLAYER');
                          } else if (ad.promotedType === 'HARVEST_MARKET') {
                            setMarketFocusProducerId(ad.promotedAssetId || ad.ownerId);
                            setView('HEALTH_FITNESS');
                          }
                        }}
                        dotCount={dotTotal}
                        dotIdx={dotActive}
                      />
                    </Suspense>
                  );
                } else if (currentSlot.kind === 'album') {
                  slotContent = (
                    <Suspense fallback={null}>
                      <AlbumAdBillboard
                        album={currentSlot.album}
                        profile={currentSlot.profile}
                        onOpenAlbum={album => { setSelectedAlbum(album); setView('PLAYER'); }}
                        dotCount={dotTotal}
                        dotIdx={dotActive}
                      />
                    </Suspense>
                  );
                } else if (currentSlot.kind === 'product') {
                  const pr = currentSlot.product;
                  slotContent = (
                    <button
                      key="demo-product-ad"
                      onClick={() => { setViewedUserId(DEMO_STORE_ID); setView('STORE'); }}
                      className="group relative block w-full h-full text-left overflow-hidden cursor-pointer"
                    >
                      <img src={pr.images[0]} className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-[1200ms]" alt="" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
                      <div className="absolute top-3 left-3">
                        <span className="px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-[8px] font-black uppercase tracking-widest text-small-orange border border-small-orange/30">Demo · Sponsored</span>
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 p-4">
                        <p className="text-[8px] font-black uppercase tracking-[0.3em] text-small-orange mb-1">In the store</p>
                        <p className="text-white font-black text-lg leading-tight line-clamp-2 mb-1.5">{pr.title}</p>
                        <div className="flex items-center gap-2 mb-2.5">
                          <span className="text-white font-black text-base tabular-nums">${pr.price.toFixed(2)}</span>
                          {pr.compareAt && <span className="text-white/40 line-through text-xs tabular-nums">${pr.compareAt.toFixed(2)}</span>}
                          <span className="text-[9px] text-white/50">★ {pr.rating.toFixed(1)} ({pr.reviewCount})</span>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-small-orange text-black text-[10px] font-black uppercase tracking-widest group-hover:scale-105 transition-transform">Shop now →</span>
                      </div>
                    </button>
                  );
                } else if (currentSlot.kind === 'store') {
                  const pr = currentSlot.product;
                  const pts = Math.floor(pr.price);
                  slotContent = (
                    <button
                      key={`store-ad-${pr.id}`}
                      onClick={() => { setViewedUserId(pr.sellerId); setView('STORE'); }}
                      className="group relative block w-full h-full text-left overflow-hidden cursor-pointer"
                      style={{ background: 'radial-gradient(120% 80% at 50% 30%, #2a2420 0%, #0b0b0d 70%)' }}
                    >
                      <img src={pr.images[0]} className="absolute inset-x-0 top-0 w-full h-[72%] object-contain p-6 group-hover:scale-105 transition-transform duration-[1200ms]" alt="" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent" />
                      <div className="absolute top-3 left-3">
                        <span className="px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-[8px] font-black uppercase tracking-widest text-small-orange border border-small-orange/30">Sponsored · {pr.sellerName}</span>
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 p-4">
                        <p className="text-[8px] font-black uppercase tracking-[0.3em] text-small-orange mb-1">In the store</p>
                        <p className="text-white font-black text-lg leading-tight line-clamp-2 mb-1.5">{pr.title}</p>
                        <div className="flex items-center gap-2 mb-2.5">
                          <span className="text-white font-black text-base tabular-nums">${pr.price.toFixed(2)}</span>
                          {pr.compareAtPrice && pr.compareAtPrice > pr.price && <span className="text-white/40 line-through text-xs tabular-nums">${pr.compareAtPrice.toFixed(2)}</span>}
                          {pts > 0 && <span className="text-[9px] font-bold text-amber-300">+{pts} pts</span>}
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-small-orange text-black text-[10px] font-black uppercase tracking-widest group-hover:scale-105 transition-transform">Shop now →</span>
                      </div>
                    </button>
                  );
                } else if (currentSlot.kind === 'network') {
                  /* ── Third-party share: Google Ad Manager, or a Plajah promo when it has no ad ── */
                  const promos = panelPromos();
                  const fallbackPromo = promos.length ? promos[currentSlot.n % promos.length] : null;
                  slotContent = railUnit ? (
                    <NetworkAdSlot
                      key={`network-${currentSlot.n}-${adSlotIdx}`}
                      unitPath={railUnit}
                      fallback={fallbackPromo ? (
                        <PromoBillboard
                          promo={fallbackPromo}
                          dotCount={dotTotal}
                          dotIdx={dotActive}
                          onTune={ch => { setLiveChannelFocus({ plajahId: ch.plajahId, ownerId: ch.ownerId }); setView('LIVE_HUB' as AppView); }}
                        />
                      ) : null}
                    />
                  ) : null;
                } else if (currentSlot.kind !== 'profile') {
                  /* ── Plajah+ subscription tiers billboard ── */
                  slotContent = (
                    <button
                      key="plajah-plus-ad"
                      onClick={() => setShowPlajahPlusBillboard(true)}
                      className="group relative block w-full h-full text-left cursor-pointer"
                    >
                      {/* Background: loop a video from the ad pool if available, else dark gradient */}
                      {(() => {
                        const videoSlot = adSlots.find(s => s.kind === 'custom_ad' && (s as any).ad?.backgroundType === 'video' && (s as any).ad?.backgroundUrl)
                          || adSlots.find(s => s.kind === 'album' && (s as any).album?.tracks?.find((t: any) => t.videoUrl));
                        const videoUrl = videoSlot?.kind === 'custom_ad' ? (videoSlot as any).ad.backgroundUrl
                          : videoSlot?.kind === 'album' ? (videoSlot as any).album.tracks.find((t: any) => t.videoUrl)?.videoUrl
                          : null;
                        return videoUrl ? (
                          <video src={videoUrl} autoPlay muted loop playsInline
                            className="absolute inset-0 w-full h-full object-cover"
                            style={{ filter: 'brightness(0.15) saturate(0.7)' }} />
                        ) : null;
                      })()}
                      <div className="absolute inset-0 bg-[#080008]" style={{ opacity: adSlots.some(s => s.kind === 'custom_ad') ? 0.6 : 1 }} />
                      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_15%,rgba(255,140,0,0.18)_0%,transparent_55%)]" />
                      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_80%_55%,rgba(107,0,153,0.22)_0%,transparent_55%)]" />
                      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_40%_90%,rgba(212,0,85,0.22)_0%,transparent_50%)]" />


                      {/* Plajah+ — badge, wordmark, plan rows and CTA in one column sized for the short rail
                          cell (~320px). The old absolute badge + centred stack overflowed: the wordmark was
                          clipped off the top and the badge sat on the first plan card.
                          Prices from services/payments/planCatalog.ts (2026-11-30). */}
                      <div className="absolute inset-0 flex flex-col items-center px-4 pt-3.5 pb-10 gap-2">
                        <span className="shrink-0 flex items-center gap-1.5 px-3 py-1 bg-black/60 backdrop-blur-md border border-white/10 rounded-full text-[7px] font-black uppercase tracking-[0.35em] text-white/50">
                          <Sparkles size={7} className="text-[#FF8C00]" /> Plajah+
                        </span>
                        <div className="shrink-0 text-center">
                          <p className="text-[24px] font-black tracking-tight text-white leading-none">
                            Plajah<span style={{ background: 'linear-gradient(90deg,#D40055,#FF8C00)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>+</span>
                          </p>
                          <p className="text-[9px] text-white/45 font-semibold mt-1 italic">every plan pays the creator you pick</p>
                        </div>
                        <div className="w-full flex-1 min-h-0 flex flex-col justify-center gap-1.5">
                          {([
                            { name: 'Spark', price: '$5.99', creator: '$2.99', platform: '$3.00', color: '#FF8C00', border: 'border-[#FF8C00]/25 bg-[#FF8C00]/8' },
                            { name: 'Glow', price: '$9.99', creator: '$5.99', platform: '$4.00', color: '#9B59B6', border: 'border-[#6B0099]/45 bg-[#6B0099]/12' },
                            { name: 'Nova', price: '$15.99', creator: '$9.99', platform: '$6.00', color: '#D40055', border: 'border-[#D40055]/35 bg-[#D40055]/8' },
                          ]).map(t => (
                            <div key={t.name} className={`w-full rounded-xl border px-3 py-2 flex items-center gap-2 ${t.border}`}>
                              <span className="w-10 shrink-0 text-[8px] font-black uppercase tracking-[0.2em]" style={{ color: t.color }}>{t.name}</span>
                              <span className="flex-1 min-w-0 text-[15px] font-black text-white leading-none">{t.price}<span className="text-[9px] font-medium text-white/40">/mo</span></span>
                              <span className="shrink-0 text-right leading-none">
                                <span className="block text-[10px] font-black text-green-400">{t.creator} <span className="text-[6.5px] uppercase tracking-widest text-white/40">creator</span></span>
                                <span className="block text-[8px] font-bold text-white/40 mt-0.5">{t.platform} <span className="text-[6.5px] uppercase tracking-widest">Plajah</span></span>
                              </span>
                            </div>
                          ))}
                        </div>
                        <div className="shrink-0 px-7 py-2 rounded-full text-[9px] font-black uppercase tracking-widest text-white transition-all"
                          style={{ background: 'linear-gradient(90deg,#D40055,#6B0099,#FF8C00)', boxShadow: '0 0 20px rgba(212,0,85,0.35)' }}>
                          Subscribe →
                        </div>
                      </div>

                      {/* Dot indicators */}
                      <div className="absolute bottom-6 left-0 right-0 flex justify-center gap-1.5">
                        {Array.from({ length: Math.min(poolSize, 7) }).map((_, i) => (
                          <span key={i} className="rounded-full transition-all duration-300"
                            style={{ width: i === slot % Math.min(poolSize, 7) ? '16px' : '5px', height: '5px', background: i === slot % Math.min(poolSize, 7) ? '#ff8c00' : 'rgba(255,255,255,0.2)' }} />
                        ))}
                      </div>
                    </button>
                  );

                /* ── User profile billboard ── */
                } else {
                const profile = currentSlot.profile;
                slotContent = (
                  <div key={`profile-ad-${profile.uid}`} className="relative w-full h-full group">

                    {/* Cover art fills entire billboard, auto-cropped center */}
                    {profile.coverArt ? (
                      <img
                        src={profile.coverArt}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-[8s] group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className="absolute inset-0"
                        style={{ background: `linear-gradient(180deg, ${profile.brandColor || '#1a0035'} 0%, #0a0a0a 100%)` }}
                      />
                    )}

                    {/* Cinematic gradient scrims: heavy at bottom for legibility, light at top */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/50" />
                    <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-transparent" />

                    {/* Label, avatar and name stack in one column so they never sit on top of each
                        other — the rail cells are short (~320px) and the old absolute layers collided. */}
                    <div className="absolute inset-0 flex flex-col items-center px-5 pt-3.5 pb-10 text-center">
                      <span className="shrink-0 flex items-center gap-1.5 px-3 py-1 bg-black/50 backdrop-blur-md border border-white/10 rounded-full text-[7px] font-black uppercase tracking-[0.35em] text-white/45">
                        <Sparkles size={7} /> Featured Creator
                      </span>
                      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5 overflow-hidden">
                        <button
                          onClick={() => handleVisitUser(profile.uid)}
                          className="relative shrink-0 w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden ring-[3px] ring-white/30 hover:ring-small-orange transition-all duration-300 shadow-[0_0_40px_rgba(0,0,0,0.8)] hover:scale-105 active:scale-95"
                          title={`Visit ${profile.displayName}'s profile`}
                        >
                          <img src={profile.photoURL} alt={profile.displayName} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 rounded-full border border-white/20" />
                        </button>
                        <p className="mt-1 max-w-full truncate text-lg font-black uppercase tracking-tight text-white leading-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                          {profile.displayName}
                        </p>
                        {profile.bio && (
                          <p className="text-[10px] text-white/55 font-medium leading-snug line-clamp-2 max-w-[220px]">
                            {profile.bio}
                          </p>
                        )}
                        {profile.followerCount > 0 && (
                          <p className="text-[9px] text-small-orange font-black uppercase tracking-[0.3em]">
                            {profile.followerCount >= 1000
                              ? `${(profile.followerCount / 1000).toFixed(1)}k`
                              : profile.followerCount} followers
                          </p>
                        )}
                      </div>
                      <button
                        onClick={() => handleVisitUser(profile.uid)}
                        className="shrink-0 mt-2 px-6 py-2 bg-white/10 backdrop-blur-sm border border-white/20 hover:bg-white hover:text-black text-white rounded-full text-[9px] font-black uppercase tracking-widest transition-all duration-300"
                      >
                        View Profile
                      </button>
                    </div>

                    {/* Pill dots — just above the bottom text */}
                    <div className="absolute bottom-6 left-0 right-0 flex justify-center gap-1.5">
                      {Array.from({ length: Math.min(poolSize, 7) }).map((_, i) => (
                        <span key={i} className="rounded-full transition-all duration-300"
                          style={{ width: i === slot % Math.min(poolSize, 7) ? '16px' : '5px', height: '5px', background: i === slot % Math.min(poolSize, 7) ? '#ff8c00' : 'rgba(255,255,255,0.2)' }} />
                      ))}
                    </div>
                  </div>
                ); // end profile slotContent
                } // end else

                return (
                  <motion.div
                    key={forced ? `ctx-${(forced as any).profile?.uid || 'x'}-${forced.kind}` : adSlotIdx}
                    className="absolute inset-0"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: fadeS, ease: 'linear' }}
                    onClickCapture={() => { const ident = adSlotIdentity(currentSlot as AdSlot); reportAdEvent(ident.id, 'click', ident.kind); }}
                  >
                    {slotContent}
                    <AdBeacon slot={currentSlot as AdSlot} />
                  </motion.div>
                );
              })(cell.idx, cell.forced)}
              </AnimatePresence>
              </div>
              ))}
              </>
              )}
              </div>
              )}
            </aside>
          )}

          {/* Share icon on every main landing page — shares that entry point (preview card names the service). Not on the Live Hub: its viewer has its own channel share. */}
          {!isPublicView && !getPlatformInfo().isTV && view !== 'LIVE_HUB' && <ServiceShareChip view={view} compact={navLayout.isPhone || isMobile || theme === 'PHONE'} />}

          {/* Concept C — horizontal top bar for touch tablets / portrait (fixed chrome) */}
          {(!isPublicView && !getPlatformInfo().isTV && !navLayout.isPhone && navLayout.isBar) && (
            shellNext.enabled ? (
              <CommandSplitBar
                view={view}
                onNavigate={handleShellNavigate}
                hasUser={!!user}
                displayName={user?.displayName || userProfile?.displayName || undefined}
                avatarUrl={user?.photoURL || userProfile?.photoURL || undefined}
                accountSlot={linkedAccounts.find(a => a.uid === user?.uid)?.slot ?? null}
                onCreate={() => setShowCreator(true)}
                notificationCount={commsUnread}
                onOpenNotifications={toggleComms}
                onOpenAccountSwitcher={() => setShowAccountSwitcher(true)}
                onExitNew={() => shellNext.setEnabled(false)}
                onVisitUser={handleVisitUser}
                onSelectItem={handleSelectItem}
                onSelectArticle={(article) => { setSelectedArticle(article); setView('ARTICLE_VIEW'); }}
                onSelectGame={handleSelectGame}
                onSelectLiveFeed={setActiveLiveFeed}
              />
            ) : (
            <ChoraNavBar
              pages={barPages}
              activeView={view}
              onNavigate={handleShellNavigate}
              onMore={() => setView('DASHBOARD')}
              onCreate={() => setShowCreator(true)}
              switcher={<NavLayoutSwitcher pref={navLayout.pref} onSetPref={navLayout.setPref} compact />}
            />
            )
          )}

          {/* Transient red warning toast (e.g. nano view blocked in bar mode) */}
          {navWarning && (
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[300] flex items-center gap-2 px-4 py-2.5 rounded-full bg-red-600/90 backdrop-blur-xl border border-red-400/40 shadow-2xl animate-in fade-in slide-in-from-top-2"
                 role="alert" style={{ top: 'calc(3.5rem + env(safe-area-inset-top) + 0.5rem)' }}>
              <AlertTriangle size={13} className="text-white shrink-0" />
              <span className="text-[11px] font-black uppercase tracking-widest text-white">{navWarning}</span>
            </div>
          )}

          {/* Network state is shown as a glow on the desktop top bar (see TopBarTicker). Layouts
              without that bar get a thin glow line along the top edge instead of a popup. */}
          {netAlert && (getPlatformInfo().isTV || isMobile || theme === 'PHONE') && (
            <div
              className="fixed top-0 inset-x-0 h-[3px] z-[300] pointer-events-none animate-in fade-in"
              style={{ background: netAlert.severity === 'critical' ? '#ef4444' : netAlert.severity === 'warning' ? '#fbbf24' : '#38bdf8',
                       boxShadow: `0 0 14px 2px ${netAlert.severity === 'critical' ? '#ef4444' : netAlert.severity === 'warning' ? '#fbbf24' : '#38bdf8'}` }}
              role="status"
              aria-label={netAlert.msg}
            />
          )}

          {/* Early Access notice lives on the landing / sign-in pages and in Settings → Early access &
              previews — no longer pinned over the live UI (it sat on top of logos and mastheads). */}

          {(shellHasLeftRail) && (
            shellNext.enabled ? (
              <CommandSplitNav
                view={view}
                onNavigate={handleShellNavigate}
                hasUser={!!user}
                displayName={user?.displayName || userProfile?.displayName || undefined}
                subtitle={user?.email || undefined}
                avatarUrl={user?.photoURL || userProfile?.photoURL || undefined}
                accountSlot={linkedAccounts.find(a => a.uid === user?.uid)?.slot ?? null}
                linkedAccounts={linkedAccounts}
                playerController={currentTrack && isNanoView ? (
                  <CommandPlayer
                    variant="nano"
                    onOpenStage={() => currentAlbum ? handleGlobalNavigate('PLAYER', { album: currentAlbum }) : setView('MUSIC')}
                    onOpenQueue={() => setView('MUSIC')}
                    onExpandFromNano={() => { setIsNanoView(false); setIsNanoDocked(false); setIsMinimized(false); }}
                  />
                ) : undefined}
                onOpenAria={() => setIsMuseOpen(o => !o)}
                onGoLive={() => { if (!user) { loginWithGoogle(); return; } (window as any).__reelloGoLivePending = true; setView('VIDEOS'); window.dispatchEvent(new CustomEvent('plajah:reelloGoLive')); }}
                notificationCount={commsUnread}
                onOpenNotifications={toggleComms}
                onOpenAccountSwitcher={() => setShowAccountSwitcher(true)}
                onSignOut={() => { try { logout(); } catch { /* ignore */ } }}
                onExitNew={() => shellNext.setEnabled(false)}
                onVisitUser={handleVisitUser}
                onSelectItem={handleSelectItem}
                onSelectArticle={(article) => { setSelectedArticle(article); setView('ARTICLE_VIEW'); }}
                onSelectGame={handleSelectGame}
                onSelectLiveFeed={setActiveLiveFeed}
                slim={navLayout.isSlim || navLayout.isSplit}
                foldOnArrival={sharedMusicRail}
                allowedIds={scopeAllowed}
                orgKey={pillarOrg?.org.id}
                orgName={pillarOrg?.org.name}
                orgPinnedIds={ORG_PINNED_NAV as string[]}
                homeOrg={homeOrg?.org ? { id: homeOrg.org.id, name: homeOrg.org.name, logoUrl: (homeOrg.org as any).logoUrl } : null}
                onOpenHomeOrg={openOrgFromPillar}
                topSlot={pillarOrg ? (
                  <ElevateScopePillar
                    org={pillarOrg.org}
                    membership={pillarOrg.membership}
                    uid={user?.uid}
                    onOpenOrg={openOrgFromPillar}
                    onOrgPage={view === 'ORG_HUB' && activeOrgSidebar?.orgId === pillarOrg.org.id}
                    discoverLabel={false}
                  />
                ) : undefined}
                footerSlot={navScope !== 'full' ? (
                  <ScopeFooter scope={navScope} orgName={pillarOrg?.org.name} starter={starterDay(userProfile as any)} onShowAll={showAllOfPlajah} />
                ) : undefined}
              />
            ) : (
            /* The wrapper holds the layout width: the icon rail (w-24) unless pinned open. The
               pillar itself is absolutely positioned, so hover-opening it floats over the content
               instead of shoving the page sideways. */
            <div
              className={`hidden lg:block sticky top-0 h-screen z-50 shrink-0 transition-[width] duration-300 ${isSidebarPinned && theme !== 'BIG_SCREEN' ? ((navLayout.isSlim || navLayout.isSplit) ? 'w-52' : 'w-80') : 'w-24'}`}
              onMouseEnter={theme === 'BIG_SCREEN' ? undefined : onSidebarHoverIn}
              onMouseMove={theme === 'BIG_SCREEN' ? undefined : onSidebarActivity}
              onPointerDown={theme === 'BIG_SCREEN' ? undefined : onSidebarActivity}
              onWheel={theme === 'BIG_SCREEN' ? undefined : onSidebarActivity}
              onMouseLeave={theme === 'BIG_SCREEN' ? undefined : onSidebarHoverOut}
            >
            <aside className={`${isSidebarCollapsed ? 'w-24' : (theme === 'BIG_SCREEN' ? 'w-24 hover:w-80' : (navLayout.isSlim || navLayout.isSplit) ? 'w-52' : 'w-80')} ${!isSidebarCollapsed && !isSidebarPinned ? 'shadow-[12px_0_40px_rgba(0,0,0,0.55)]' : ''} border-r border-white/[0.07] hidden lg:flex flex-col ${(navLayout.isSlim || navLayout.isSplit) && !isSidebarCollapsed ? 'p-3 lg:p-4' : 'p-4 lg:p-6'} absolute top-0 left-0 h-screen glass-high transition-[width,box-shadow] duration-300 group/sidebar z-50 overflow-x-hidden`}>
              <div className={`flex items-center gap-4 mb-10 px-1 h-14 ${isSidebarCollapsed ? 'justify-center' : (theme === 'BIG_SCREEN' ? 'justify-center group-hover/sidebar:justify-start' : '')}`}>
                <button 
                  onClick={toggleSidebarPinned}
                  className={`w-12 h-12 rounded-xl bg-transparent flex items-center justify-center shadow-2xl hover:bg-white/5 transition-all shrink-0 border cursor-pointer hover:scale-105 ${isSidebarPinned ? 'border-small-orange/60' : 'border-white/20'}`}
                  title={isSidebarPinned ? 'Unpin sidebar (opens on hover)' : 'Pin sidebar open'}
                  aria-pressed={isSidebarPinned}
                >
                  <Logo size={28} />
                </button>
                <div className={`${isSidebarCollapsed ? 'hidden' : (theme === 'BIG_SCREEN' ? 'hidden group-hover/sidebar:block' : 'block')} transition-all duration-300`}>
                  <span className="font-display font-black text-2xl tracking-tighter block leading-none text-white">Plajah</span>
                  <span className="text-small-orange font-black uppercase tracking-[0.3em] text-[8px]">Playgrounds</span>
                </div>
              </div>

              {/* ── Universal Sidebar Search ── */}
              <SidebarSearch
                isSidebarCollapsed={isSidebarCollapsed}
                theme={theme}
                onVisitUser={handleVisitUser}
                onSelectItem={handleSelectItem}
                onSelectArticle={(article) => { setSelectedArticle(article); setView('ARTICLE_VIEW'); }}
                onSelectGame={handleSelectGame}
                onSelectView={(v) => setView(v as any)}
                 onSelectLiveFeed={setActiveLiveFeed}
                 onOpenFullSearch={(query) => { setSearchQuery(query); setView('SEARCH'); }}
              />

              {/* ── Sidebar Mode Toggle ── */}
              <div className={`flex items-center justify-center gap-1.5 py-2 mb-1 ${isSidebarCollapsed ? 'hidden' : (theme === 'BIG_SCREEN' ? 'hidden group-hover/sidebar:flex' : 'flex')}`}>
                {([
                  { mode: 'og' as const, icon: AlignJustify, label: 'Default List' },
                  { mode: 'grouped' as const, icon: Layers, label: 'Grouped Sections' },
                  { mode: 'pinned' as const, icon: Pin, label: 'Pinned Favorites' },
                ] as const).map(({ mode, icon: Icon, label }) => (
                  <button
                    key={mode}
                    onClick={() => { setSidebarMode(mode); localStorage.setItem('plajah_sidebar_mode_v1', mode); setShowMoreDrawer(false); }}
                    title={label}
                    className={`flex items-center justify-center w-8 h-8 rounded-xl transition-all duration-200 ${
                      sidebarMode === mode
                        ? 'bg-white text-black shadow-lg'
                        : 'text-white/30 hover:text-white/70 hover:bg-white/10'
                    }`}
                  >
                    <Icon size={13} />
                  </button>
                ))}
              </div>

              {/* ── Nav Layout control (Concept A↔C responsive + Split opt-in) ── */}
              <div className={`flex items-center justify-center gap-1 pb-2 mb-1 ${isSidebarCollapsed ? 'hidden' : (theme === 'BIG_SCREEN' ? 'hidden group-hover/sidebar:flex' : 'flex')}`}>
                <NavLayoutSwitcher pref={navLayout.pref} onSetPref={navLayout.setPref} compact />
              </div>

              {/* ── Try the new Command Split navigation (beta, per-device) ── */}
              <button
                onClick={() => shellNext.setEnabled(true)}
                title="Preview the new navigation — switch back anytime"
                className={`flex items-center justify-center gap-1.5 mb-3 px-3 py-2 rounded-full text-[9px] font-black uppercase tracking-widest text-white shadow-lg transition-transform hover:scale-[1.02] ${isSidebarCollapsed ? 'mx-auto w-12 h-12 !px-0' : (theme === 'BIG_SCREEN' ? 'hidden group-hover/sidebar:flex' : 'flex')}`}
                style={{ background: 'linear-gradient(120deg, #6B0099, #00DAF3)' }}
              >
                <Sparkles size={12} />
                <span className={isSidebarCollapsed ? 'hidden' : 'inline'}>Try New Nav</span>
              </button>

              {orgLayoutOnPage && activeOrgSidebar?.layout && (
                <OrgSidebarLayoutBanner
                  orgName={activeOrgSidebar.orgName}
                  layout={activeOrgSidebar.layout}
                  choice={orgSidebarChoice}
                  onChoice={setOrgSidebarChoice}
                  collapsed={isSidebarCollapsed}
                />
              )}

              {pillarOrg && (
                <ElevateScopePillar
                  org={pillarOrg.org}
                  membership={pillarOrg.membership}
                  uid={user?.uid}
                  collapsed={isSidebarCollapsed}
                  onOpenOrg={openOrgFromPillar}
                  onOrgPage={view === 'ORG_HUB' && activeOrgSidebar?.orgId === pillarOrg.org.id}
                />
              )}

              {sidebarMode === 'og' &&<nav className="flex-1 flex flex-col gap-2 overflow-y-auto pr-1 custom-scrollbar overflow-x-hidden w-full">
                {(() => {
                  const baseConfig = [
                    { id: 'USER_PROFILE', order: 0, isVisible: true },
                    { id: 'DASHBOARD', order: 1, isVisible: true },
                    { id: 'WORLDS', order: 1.5, isVisible: true },
                    { id: 'MUSIC', order: 2, isVisible: true },
                    { id: 'VIDEOS', order: 3, isVisible: true },
                    { id: 'MOVIES_TV', order: 4.5, isVisible: true },
                    { id: 'PLAJAH_SPORTS', order: 4, isVisible: true },
                    { id: 'HEALTH_FITNESS', order: 4.3, isVisible: true },
                    { id: 'ARTICLES', order: 5, isVisible: true },
                    { id: 'BOOKS', order: 6, isVisible: true },
                    { id: 'SACRED_LIBRARY', order: 6.1, isVisible: true },
                    { id: 'PLAJAH_LABS', order: 6.5, isVisible: true },
                    { id: 'PLAJAH_HOME', order: 6.6, isVisible: true },
                    { id: 'RADIO', order: 7, isVisible: true },
                    { id: 'APPS', order: 8.5, isVisible: true },
                    { id: 'CROSSOVER', order: 8.6, isVisible: crossoverInNav },
                    { id: 'GAMES', order: 4.5, isVisible: true },
                    { id: 'CLUBS', order: 0.5, isVisible: true },
                    { id: 'CHARITY', order: 11, isVisible: true },
                    { id: 'PLAJAH_ELEVATE', order: 10.8, isVisible: true },
                    { id: 'SANCTUARY_HUB', order: 10, isVisible: true },
                    { id: 'STORE_HUB', order: 10.5, isVisible: true },
                    { id: 'CLASSROOMS', order: 12, isVisible: true },
                    { id: 'GLOBAL_PHOTOS', order: 14, isVisible: true },
                    { id: 'PAY_IT_FORWARD', order: 16, isVisible: true },
                    { id: 'CHAT', order: 17, isVisible: true },
                    { id: 'DISCUSSION', order: 17.5, isVisible: true },
                    { id: 'FEED', order: 0.1, isVisible: true },
                    { id: 'LIVE_HUB', order: 19, isVisible: true },
                    { id: 'FABULA', order: 19.05, isVisible: true },
                    { id: 'PLAJAH_BUILD', order: 19.07, isVisible: true },
                    { id: 'PLAJAH_FORGE', order: 19.08, isVisible: true },
                    { id: 'TV_STUDIO', order: 19.1, isVisible: true },
                    { id: 'AMBO', order: 19.12, isVisible: false },
                    { id: 'AMBO_PRO', order: 19.13, isVisible: true },
                    { id: 'MEDIA_ROUTER', order: 19.15, isVisible: true },
                    { id: 'POSTMAN', order: 19.5, isVisible: true },
                    { id: 'SEARCH', order: 20, isVisible: true },
                    { id: 'HELP_CENTER', order: 21, isVisible: true },
                    { id: 'BROWSER', order: 22, isVisible: true },
                    ...(user ? [
                      { id: 'PLAJAH_STUDIO', order: 9.4, isVisible: true },
                      { id: 'BUSINESS_DASHBOARD', order: 9.5, isVisible: true },
                      { id: 'TERRA', order: 9.55, isVisible: true },
                      { id: 'AD_PACKAGES', order: 9.6, isVisible: true },
                      { id: 'ARTIST_MANAGER', order: 9.7, isVisible: true },
                    ] : [])
                  ];

                  let displayConfig = [...baseConfig];
                  if (userProfile?.sidebarConfig && userProfile.sidebarConfig.length > 0) {
                    displayConfig = [...userProfile.sidebarConfig];
                    baseConfig.forEach(baseItem => {
                      if (!displayConfig.find(item => item.id === baseItem.id)) {
                        displayConfig.push(baseItem);
                      }
                    });
                  }

                  // An org layout decides on/off for the sections it covers (order stays the person's own).
                  return displayConfig
                    .filter(item => scopeOk(item.id))
                    .filter(item => orgHiddenNav && SIDEBAR_SECTION_IDS.has(item.id) ? !orgHiddenNav.has(item.id) : item.isVisible)
                    .sort((a, b) => a.order - b.order)
                    .map(config => {
                      const items = {
                        USER_PROFILE: { label: 'My Profile', icon: User },
                        DASHBOARD: { label: 'Front Row', icon: Settings },
                        MUSIC: { label: 'Chora', icon: Music2 },
                        WORLDS: { label: 'Worlds', icon: Globe },
                        VIDEOS: { label: 'Reello', icon: VideoIcon },
                        MOVIES_TV: { label: 'Cinema', icon: Film },
                        PLAJAH_SPORTS: { label: 'Plajah Sports', icon: Zap },
                        HEALTH_FITNESS: { label: 'Health & Fitness', icon: Activity },
                        ARTICLES: { label: 'The Newstand', icon: Newspaper },
                        BOOKS: { label: 'Lorea', icon: BookOpen },
                        SACRED_LIBRARY: { label: 'Sacred Library', icon: Library },
                        BIBLE: { label: 'Verse', icon: Cross },
                        PLAJAH_LABS: { label: 'Museion', icon: FlaskConical },
                        PLAJAH_HOME: { label: 'Plajah Home', icon: Home },
                        RADIO: { label: 'Radio', icon: Radio },
                        APPS: { label: 'Apps', icon: AppWindow },
                        CROSSOVER: { label: 'Crossover', icon: Repeat },
                        GAMES: { label: 'Games', icon: Gamepad2 },
                        CLUBS: { label: 'Clubs', icon: Users },
                        CHARITY: { label: 'Charity', icon: Heart },
                        PLAJAH_ELEVATE: { label: 'Plajah Elevate', icon: Landmark },
                        SANCTUARY_HUB: { label: 'Backstage', icon: Shield },
                        STORE_HUB: { label: 'Plajah Store', icon: ShoppingBag },
                        CLASSROOMS: { label: 'Plajah Academia', icon: GraduationCap },
                        PPV_EVENTS: { label: 'Live Events', icon: Ticket },
                        GLOBAL_PHOTOS: { label: 'Photos', icon: Camera },
                        PAY_IT_FORWARD: { label: 'Pay It Forward', icon: Heart },
                        CHAT: { label: 'Chat', icon: MessageSquare },
                        DISCUSSION: { label: 'Discussion', icon: MessageCircle },
                        POSTMAN: { label: 'The Postman', icon: Mail },
                        FEED: { label: 'Plajah Social', icon: Rss },
                        LIVE_HUB: { label: 'Plajah TV', icon: Sparkles },
                        FABULA: { label: 'Fabula', icon: Film }, PLAJAH_BUILD: { label: 'Plajah Build', icon: Factory }, PLAJAH_FORGE: { label: 'Plajah Forge', icon: Anvil }, PLAJAH_DRIVE: { label: 'Files & Drive', icon: HardDrive },
                        TV_STUDIO: { label: 'TV Studio', icon: Clapperboard }, AMBO: { label: 'Plajah Stage', icon: MonitorPlay },
                        AMBO_PRO: { label: 'Stage', icon: MonitorPlay },
                        MEDIA_ROUTER: { label: 'Router & Switcher', icon: Cctv },
                        SEARCH: { label: 'Find People', icon: Search },
                        HELP_CENTER: { label: 'Help Center', icon: HelpCircle },
                        ADMIN_AD_DASHBOARD: { label: 'Ad Platform', icon: Megaphone },
                        PARTNER_DASHBOARD: { label: 'Partner Portal', icon: Database },
                        BROWSER: { label: 'Partner Sites', icon: Monitor },
                        BUSINESS_DASHBOARD: { label: 'Plajah Business', icon: Briefcase },
                        TERRA: { label: 'Terra', icon: MapPin },
                        AD_PACKAGES: { label: 'Promote', icon: TrendingUp },
                        ARTIST_MANAGER: { label: 'Chora Artist Manager', icon: Music2 },
                        PLAJAH_STUDIO: { label: 'Marketing', icon: Megaphone },
                      };
                      const item = items[config.id as keyof typeof items];
                      if (!item) return null;

                      const tooltipContent = {
                        USER_PROFILE: "View and edit your public artistic profile and account settings.",
                        DASHBOARD: "Explore the global archive of music, videos, and books.",
                        MUSIC: "Listen to the latest tracks and albums from our community.",
                        WORLDS: "Explore and interlink your created IP.",
                        VIDEOS: "Watch music videos, vlogs, and original video content.",
                        MOVIES_TV: "Stream full-length movies and television series in high definition.",
                        ARTICLES: "Read newsletters and articles from your favorite writers.",
                        BOOKS: "Browse and read digital books, comics, and graphic novels.",
                        PLAJAH_LABS: "Science, engineering, and academia hub — research tools, STEM classrooms, and peer discussion.",
                        PLAJAH_HOME: 'Smart home, device automation, repurposed devices & ambient displays.',
                        RADIO: "Tune into live artist stations and curated broadcasts.",
                        APPS: "Install and run community web applications and tools.",
                        CROSSOVER: "Convert video, audio, and images into almost any format - hardware-accelerated, no paid encoders.",
                        GAMES: "Play interactive web games directly in your browser.",
                        CLUBS: "Join free community groups based on shared interests.",
                        CHARITY: "Support non-profits and explore fundraising campaigns.",
                        PLAJAH_ELEVATE: "The directory for churches, religious organizations, cultural institutions, and nonprofits.",
                        SANCTUARY_HUB: "Support your favorite creators with exclusive memberships, private content, and more.",
                        STORE_HUB: "Shop merch, collectibles, and digital goods from artists across the platform.",
                        CLASSROOMS: "Plajah Academia — world history, architecture, interactive modules, and expert-led classes.",
                        PPV_EVENTS: "Join live pay-per-view events and exclusive broadcasts.",
                        GLOBAL_PHOTOS: "Explore photos, art gallery views, event albums, imports, portfolios, and spatial media.",
                        PAY_IT_FORWARD: "Support the community through our unique giving platform.",
                        CHAT: "Connect with artists and fans in private or group chats.",
                        DISCUSSION: "Join community discussion boards and open forums.",
                        POSTMAN: "Read and write your mail without leaving Plajah.",
                        FEED: "See the latest updates and posts from everyone you follow.",
                        LIVE_HUB: "Discover what's happening live on the platform right now.",
                        PLAJAH_FORGE: "Plajah Forge — the generative studio: make images, video, voice and upscales on your PC or Plajah Cloud.",
                        TV_STUDIO: "Browser-based TV production switcher — cameras, graphics, audio mixing, lighting, NDI, EDL export.",
                        SEARCH: "Find specific artists, albums, or content.",
                        HELP_CENTER: "Access documentation, tutorials, and platform guides.",
                        ADMIN_AD_DASHBOARD: "Manage platform advertisements and promotions.",
                        PARTNER_DASHBOARD: "Configure cloud storage and partner integrations.",
                        BROWSER: "Access partner websites (Impact, Mainstreem) inside Plajah without iframe restrictions.",
                        BUSINESS_DASHBOARD: "Browse all businesses and brands on Plajah, or manage your own business dashboard.",
                        AD_PACKAGES: "Boost your content visibility with ad packages and off-platform promotions.",
                        ARTIST_MANAGER: "Manage band payroll, contracts, invoices, tasks, vendors, venues, events, visual boards, and all your ads from one place."
                      }[config.id] || "Navigate to this section.";

                      return (
                        <Tooltip key={config.id} content={tooltipContent} enabled={tooltipsActive}>
                          <button 
                            onClick={() => {
                              if (config.id === 'PAY_IT_FORWARD') {
                                setIsPIFModalOpen(true);
                                return;
                              }
                              if (config.id === 'LIVE_TV') {
                                // Legacy id — the standalone "Live TV" view is gone; the Live Hub is
                                // the one live surface now. Any residual reference lands there.
                                setView('LIVE_HUB');
                                return;
                              }
                              if (config.id === 'MOVIES_TV') {
                                setView('MOVIES_TV');
                                return;
                              }
                              if (config.id === 'WORLDS') {
                                setView('WORLDS');
                                return;
                              }
                              if (config.id === 'USER_PROFILE') {
                                if (user) {
                                  handleVisitUser(user.uid);
                                } else {
                                  loginWithGoogle();
                                }
                              } else if (config.id === 'MUSIC') {
                                setView('MUSIC');
                              } else if (config.id === 'PLAJAH_SPORTS') {
                                setView('PLAJAH_SPORTS');
                              } else if (config.id === 'ADMIN_AD_DASHBOARD') {
                                setView('ADMIN_AD_DASHBOARD');
                              } else if (config.id === 'PARTNER_DASHBOARD') {
                                setView('PARTNER_DASHBOARD');
                              } else if (config.id === 'BUSINESS_DASHBOARD') {
                                setView('PLAJAH_BUSINESS');
                              } else if (config.id === 'AD_PACKAGES') {
                                setView('AD_PACKAGES');
                              } else if (config.id === 'ARTIST_MANAGER') {
                                setView('ARTIST_MANAGER');
                              } else {
                                setView(config.id as any);
                              }
                            }} 
                            className={`flex items-center relative transition-all duration-300 overflow-hidden rounded-[1.2rem] mx-auto group
                              ${isSidebarCollapsed 
                                  ? 'w-12 h-12 justify-center group-hover/sidebar:w-12 group-hover/sidebar:px-0' 
                                  : (theme === 'BIG_SCREEN' ? 'w-12 h-12 justify-center group-hover/sidebar:w-full group-hover/sidebar:px-6' : 'w-full h-12 px-6')}
                              ${(view === config.id && (config.id !== 'USER_PROFILE' || viewedUserId === user?.uid)) 
                                ? 'bg-white text-black shadow-xl' 
                                : 'text-primary/40 hover:text-primary hover:bg-white/5 bg-transparent'
                              }`}
                          >
                            {(() => {
                              const Icon = item.icon;
                              return <Icon size={20} className={`shrink-0 absolute left-1/2 -translate-x-1/2 transition-all duration-300 
                                ${isSidebarCollapsed ? 'left-1/2 -translate-x-1/2' : (theme === 'BIG_SCREEN' ? 'group-hover/sidebar:left-6 group-hover/sidebar:translate-x-0' : 'left-6 translate-x-0')} 
                                ${(view === config.id && (config.id !== 'USER_PROFILE' || viewedUserId === user?.uid)) ? 'text-black' : 'group-hover:scale-110'}`} />
                            })()}
                            <span className={`text-[12.5px] uppercase tracking-widest text-center flex-1 transition-all duration-300 whitespace-nowrap opacity-0
                              ${isSidebarCollapsed ? 'hidden' : (theme === 'BIG_SCREEN' ? 'group-hover/sidebar:opacity-100' : 'opacity-100')}
                              ${(view === config.id && (config.id !== 'USER_PROFILE' || viewedUserId === user?.uid)) ? 'font-black' : 'font-black group-hover:font-black'}`}>
                              {item.label}
                            </span>
                          </button>
                        </Tooltip>
                      );
                    });
                })()}
              </nav>}

              {/* ── Grouped Accordion Nav ── */}
              {sidebarMode === 'grouped' && (
                <nav className="flex-1 flex flex-col overflow-y-auto pr-1 custom-scrollbar overflow-x-hidden w-full">
                  {(() => {
                    const allNavItems: { [k: string]: { label: string; icon: any } } = {
                      USER_PROFILE: { label: 'My Profile', icon: User }, DASHBOARD: { label: 'Front Row', icon: Settings },
                      MUSIC: { label: 'Chora', icon: Music2 }, WORLDS: { label: 'Worlds', icon: Globe },
                      VIDEOS: { label: 'Reello', icon: VideoIcon }, MOVIES_TV: { label: 'Cinema', icon: Film },
                      PLAJAH_SPORTS: { label: 'Plajah Sports', icon: Zap }, HEALTH_FITNESS: { label: 'Health & Fitness', icon: Activity },
                      ARTICLES: { label: 'The Newstand', icon: Newspaper },
                      BOOKS: { label: 'Lorea', icon: BookOpen }, SACRED_LIBRARY: { label: 'Sacred Library', icon: Library }, BIBLE: { label: 'Verse', icon: Cross },
                      PLAJAH_LABS: { label: 'Museion', icon: FlaskConical },
                      PLAJAH_HOME: { label: 'Plajah Home', icon: Home },
                      RADIO: { label: 'Radio', icon: Radio }, APPS: { label: 'Apps', icon: AppWindow }, CROSSOVER: { label: 'Crossover', icon: Repeat },
                      GAMES: { label: 'Games', icon: Gamepad2 }, CLUBS: { label: 'Clubs', icon: Users },
                      CHARITY: { label: 'Charity', icon: Heart }, PLAJAH_ELEVATE: { label: 'Plajah Elevate', icon: Landmark }, SANCTUARY_HUB: { label: 'Backstage', icon: Shield },
                      STORE_HUB: { label: 'Plajah Store', icon: ShoppingBag }, CLASSROOMS: { label: 'Plajah Academia', icon: GraduationCap },
                      GLOBAL_PHOTOS: { label: 'Photos', icon: Camera },
                      PAY_IT_FORWARD: { label: 'Pay It Forward', icon: Heart }, CHAT: { label: 'Chat', icon: MessageSquare },
                      DISCUSSION: { label: 'Discussion', icon: MessageCircle }, POSTMAN: { label: 'The Postman', icon: Mail },
                      FEED: { label: 'Plajah Social', icon: Rss }, LIVE_HUB: { label: 'Plajah TV', icon: Sparkles },
                      FABULA: { label: 'Fabula', icon: Film }, PLAJAH_BUILD: { label: 'Plajah Build', icon: Factory }, PLAJAH_FORGE: { label: 'Plajah Forge', icon: Anvil }, PLAJAH_DRIVE: { label: 'Files & Drive', icon: HardDrive }, TV_STUDIO: { label: 'TV Studio', icon: Clapperboard }, AMBO: { label: 'Plajah Stage', icon: MonitorPlay }, AMBO_PRO: { label: 'Stage', icon: MonitorPlay }, MEDIA_ROUTER: { label: 'Router & Switcher', icon: Cctv }, SEARCH: { label: 'Find People', icon: Search },
                      HELP_CENTER: { label: 'Help Center', icon: HelpCircle }, BROWSER: { label: 'Partner Sites', icon: Monitor },
                      BUSINESS_DASHBOARD: { label: 'Plajah Business', icon: Briefcase }, TERRA: { label: 'Terra', icon: MapPin }, AD_PACKAGES: { label: 'Promote', icon: TrendingUp },
                      ARTIST_MANAGER: { label: 'Chora Artist Manager', icon: Music2 },
                      PLAJAH_STUDIO: { label: 'Marketing', icon: Megaphone },
                      CREATOR: { label: 'Plajah Create', icon: Clapperboard },
                    };
                    // A television gets five destinations, in TV order. Everything else is
                    // uncontrollable with a remote, meaningless at ten feet, or too costly to
                    // keep resident — and on a 2GB TV, "never mounted" is the cheapest
                    // optimisation available.
                    const navItems: { [k: string]: { label: string; icon: any } } = getPlatformInfo().isTV
                      ? Object.fromEntries(TV_NAV_VIEWS.filter(v => allNavItems[v]).map(v => [v, allNavItems[v]]))
                      : allNavItems;
                    const handleNavClick = (id: string) => {
                      if (id === 'PAY_IT_FORWARD') { setIsPIFModalOpen(true); return; }
                      if (id === 'USER_PROFILE') { if (user) { handleVisitUser(user.uid); } else { loginWithGoogle(); } return; }
                      if (id === 'BUSINESS_DASHBOARD') { setView('PLAJAH_BUSINESS'); return; }
                      if (id === 'AD_PACKAGES') { setView('AD_PACKAGES'); return; }
                      if (id === 'ARTIST_MANAGER') { setView('ARTIST_MANAGER'); return; }
                      setView(id as any);
                    };
                    const isActive = (id: string) => {
                      if (id === 'USER_PROFILE') return view === id && viewedUserId === user?.uid;
                      if (id === 'CREATOR') return view === 'CREATOR';
                      return view === id;
                    };
                    const groups = [
                      { id: 'discover', label: 'Discover', ids: ['USER_PROFILE', 'DASHBOARD', 'FEED', 'WORLDS', 'SEARCH'] },
                      { id: 'entertain', label: 'Entertainment', ids: ['MUSIC', 'VIDEOS', 'MOVIES_TV', 'RADIO', 'GAMES', 'APPS', ...(crossoverInNav ? ['CROSSOVER'] : []), 'GLOBAL_PHOTOS'] },
                      { id: 'sports', label: 'Sports & News', ids: ['PLAJAH_SPORTS', 'HEALTH_FITNESS', 'ARTICLES'] },
                      { id: 'education', label: 'Education', ids: ['BOOKS', 'CLASSROOMS', 'PLAJAH_LABS'] },
                      { id: 'community', label: 'Community', ids: ['CLUBS', 'CHAT', 'DISCUSSION', 'PLAJAH_ELEVATE', 'SACRED_LIBRARY', 'CHARITY', 'PAY_IT_FORWARD', 'SANCTUARY_HUB', 'STORE_HUB'] },
                      { id: 'creator', label: 'Creator Tools', ids: ['CREATOR', ...(user ? ['ARTIST_MANAGER', 'PLAJAH_STUDIO', 'BUSINESS_DASHBOARD', 'TERRA', 'AD_PACKAGES'] : []), 'LIVE_HUB', 'PLAJAH_FORGE', 'FABULA', 'PLAJAH_BUILD', 'TV_STUDIO', 'AMBO_PRO', 'MEDIA_ROUTER', 'POSTMAN'] },
                      { id: 'platform', label: 'Platform', ids: ['PLAJAH_HOME', 'HELP_CENTER', 'BROWSER'] },
                    ];
                    return groups
                      .map(group => orgHiddenNav ? { ...group, ids: group.ids.filter(id => !orgHiddenNav.has(id)) } : group)
                      .map(group => scopeAllowed ? { ...group, ids: group.ids.filter(scopeOk) } : group)
                      .filter(group => group.ids.length > 0)
                      .map(group => {
                      const expanded = expandedGroups.includes(group.id);
                      const hasActive = group.ids.some(id => isActive(id));
                      return (
                        <div key={group.id} className="mb-0.5">
                          <button
                            onClick={() => setExpandedGroups(prev => expanded ? prev.filter(g => g !== group.id) : [...prev, group.id])}
                            className={`w-full flex items-center justify-between px-4 py-1.5 rounded-xl text-[8px] uppercase tracking-[0.2em] font-black transition-all ${isSidebarCollapsed ? 'hidden' : ''} ${hasActive ? 'text-small-orange' : 'text-white/25 hover:text-white/50'}`}
                          >
                            <span>{group.label}</span>
                            <ChevronDown size={10} className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} />
                          </button>
                          {(expanded || isSidebarCollapsed) && (
                            <div className={`flex flex-col gap-0.5 ${!isSidebarCollapsed ? 'pl-1' : ''}`}>
                              {group.ids.map(id => {
                                const item = navItems[id];
                                if (!item) return null;
                                const active = isActive(id);
                                const Icon = item.icon;
                                return (
                                  <button key={id} onClick={() => handleNavClick(id)}
                                    className={`flex items-center transition-all duration-200 overflow-hidden rounded-[1.2rem] mx-auto
                                      ${isSidebarCollapsed ? 'w-12 h-10 justify-center' : 'w-full h-10 px-5'}
                                      ${active ? 'bg-white text-black shadow-xl' : 'text-primary/40 hover:text-primary hover:bg-white/5'}`}
                                  >
                                    <Icon size={18} className={`shrink-0 ${!isSidebarCollapsed ? 'mr-3' : ''} ${active ? 'text-black' : ''}`} />
                                    {!isSidebarCollapsed && <span className="text-[11px] uppercase tracking-widest font-black whitespace-nowrap">{item.label}</span>}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()}
                </nav>
              )}

              {/* ── Pinned Favorites Nav ── */}
              {sidebarMode === 'pinned' && (
                <nav className="flex-1 flex flex-col overflow-y-auto pr-1 custom-scrollbar overflow-x-hidden w-full">
                  {(() => {
                    const navItems: { [k: string]: { label: string; icon: any } } = {
                      USER_PROFILE: { label: 'My Profile', icon: User }, DASHBOARD: { label: 'Front Row', icon: Settings },
                      MUSIC: { label: 'Chora', icon: Music2 }, WORLDS: { label: 'Worlds', icon: Globe },
                      VIDEOS: { label: 'Reello', icon: VideoIcon }, MOVIES_TV: { label: 'Cinema', icon: Film },
                      PLAJAH_SPORTS: { label: 'Plajah Sports', icon: Zap }, HEALTH_FITNESS: { label: 'Health & Fitness', icon: Activity },
                      ARTICLES: { label: 'The Newstand', icon: Newspaper },
                      BOOKS: { label: 'Lorea', icon: BookOpen }, SACRED_LIBRARY: { label: 'Sacred Library', icon: Library }, BIBLE: { label: 'Verse', icon: Cross },
                      PLAJAH_LABS: { label: 'Museion', icon: FlaskConical },
                      PLAJAH_HOME: { label: 'Plajah Home', icon: Home },
                      RADIO: { label: 'Radio', icon: Radio }, APPS: { label: 'Apps', icon: AppWindow }, CROSSOVER: { label: 'Crossover', icon: Repeat },
                      GAMES: { label: 'Games', icon: Gamepad2 }, CLUBS: { label: 'Clubs', icon: Users },
                      CHARITY: { label: 'Charity', icon: Heart }, PLAJAH_ELEVATE: { label: 'Plajah Elevate', icon: Landmark }, SANCTUARY_HUB: { label: 'Backstage', icon: Shield },
                      STORE_HUB: { label: 'Plajah Store', icon: ShoppingBag }, CLASSROOMS: { label: 'Plajah Academia', icon: GraduationCap },
                      GLOBAL_PHOTOS: { label: 'Photos', icon: Camera },
                      PAY_IT_FORWARD: { label: 'Pay It Forward', icon: Heart }, CHAT: { label: 'Chat', icon: MessageSquare },
                      DISCUSSION: { label: 'Discussion', icon: MessageCircle }, POSTMAN: { label: 'The Postman', icon: Mail },
                      FEED: { label: 'Plajah Social', icon: Rss }, LIVE_HUB: { label: 'Plajah TV', icon: Sparkles },
                      FABULA: { label: 'Fabula', icon: Film }, PLAJAH_BUILD: { label: 'Plajah Build', icon: Factory }, PLAJAH_FORGE: { label: 'Plajah Forge', icon: Anvil }, PLAJAH_DRIVE: { label: 'Files & Drive', icon: HardDrive }, TV_STUDIO: { label: 'TV Studio', icon: Clapperboard }, AMBO: { label: 'Plajah Stage', icon: MonitorPlay }, AMBO_PRO: { label: 'Stage', icon: MonitorPlay }, MEDIA_ROUTER: { label: 'Router & Switcher', icon: Cctv }, SEARCH: { label: 'Find People', icon: Search },
                      HELP_CENTER: { label: 'Help Center', icon: HelpCircle }, BROWSER: { label: 'Partner Sites', icon: Monitor },
                      BUSINESS_DASHBOARD: { label: 'Plajah Business', icon: Briefcase }, TERRA: { label: 'Terra', icon: MapPin }, AD_PACKAGES: { label: 'Promote', icon: TrendingUp },
                      ARTIST_MANAGER: { label: 'Chora Artist Manager', icon: Music2 },
                      PLAJAH_STUDIO: { label: 'Marketing', icon: Megaphone },
                      CREATOR: { label: 'Plajah Create', icon: Clapperboard },
                    };
                    const allNavIds = ['USER_PROFILE', 'DASHBOARD', 'FEED', 'WORLDS', 'SEARCH', 'MUSIC', 'VIDEOS', 'MOVIES_TV', 'RADIO', 'GAMES', 'APPS', 'GLOBAL_PHOTOS', 'PLAJAH_SPORTS', 'HEALTH_FITNESS', 'ARTICLES', 'BOOKS', 'CLASSROOMS', 'PLAJAH_LABS', 'PLAJAH_HOME', 'CLUBS', 'CHAT', 'DISCUSSION', 'PLAJAH_ELEVATE', 'CHARITY', 'PAY_IT_FORWARD', 'SANCTUARY_HUB', 'STORE_HUB', 'LIVE_HUB', 'PLAJAH_FORGE', 'FABULA', 'PLAJAH_BUILD', 'TV_STUDIO', 'MEDIA_ROUTER', 'POSTMAN', 'HELP_CENTER', 'BROWSER', 'CREATOR', ...(user ? ['ARTIST_MANAGER', 'PLAJAH_STUDIO', 'BUSINESS_DASHBOARD', 'TERRA', 'AD_PACKAGES'] : [])];
                    const handleNavClick = (id: string) => {
                      if (id === 'PAY_IT_FORWARD') { setIsPIFModalOpen(true); return; }
                      if (id === 'USER_PROFILE') { if (user) { handleVisitUser(user.uid); } else { loginWithGoogle(); } return; }
                      if (id === 'BUSINESS_DASHBOARD') { setView('PLAJAH_BUSINESS'); return; }
                      if (id === 'AD_PACKAGES') { setView('AD_PACKAGES'); return; }
                      if (id === 'ARTIST_MANAGER') { setView('ARTIST_MANAGER'); return; }
                      setView(id as any);
                    };
                    const isActive = (id: string) => view === id && (id !== 'USER_PROFILE' || viewedUserId === user?.uid);
                    const togglePin = (id: string) => {
                      setPinnedNavItems(prev => {
                        const next = prev.includes(id) ? prev.filter(p => p !== id) : prev.length < 8 ? [...prev, id] : prev;
                        localStorage.setItem('plajah_pinned_nav_v1', JSON.stringify(next));
                        return next;
                      });
                    };
                    // A scoped rail pins exactly the scope's spaces; otherwise the person's own pins.
                    const effectivePinned = scopeAllowed
                      ? allNavIds.filter(id => scopeAllowed.has(id) && !orgHiddenNav?.has(id))
                      : pinnedNavItems.filter(id => allNavIds.includes(id) && !orgHiddenNav?.has(id));
                    if (showMoreDrawer && !isSidebarCollapsed) {
                      return (
                        <div className="flex flex-col h-full">
                          <div className="flex items-center justify-between px-2 py-2 mb-2">
                            <span className="text-[8px] font-black uppercase tracking-[0.25em] text-white/50">All Sections ({pinnedNavItems.length}/8)</span>
                            <button onClick={() => setShowMoreDrawer(false)} className="text-white/30 hover:text-white transition-colors p-1"><XIcon size={13} /></button>
                          </div>
                          <div className="flex flex-col gap-0.5 overflow-y-auto custom-scrollbar flex-1">
                            {allNavIds.filter(scopeOk).map(id => {
                              const item = navItems[id];
                              if (!item) return null;
                              const pinned = pinnedNavItems.includes(id);
                              const active = isActive(id);
                              const Icon = item.icon;
                              return (
                                <div key={id} className="flex items-center gap-1 group/pinitem">
                                  <button onClick={() => { handleNavClick(id); setShowMoreDrawer(false); }}
                                    className={`flex-1 flex items-center gap-2.5 px-3 py-2 rounded-xl transition-all duration-200
                                      ${active ? 'bg-white text-black' : 'text-white/50 hover:text-white hover:bg-white/5'}`}
                                  >
                                    <Icon size={15} />
                                    <span className="text-[10px] font-black uppercase tracking-widest whitespace-nowrap">{item.label}</span>
                                  </button>
                                  <button onClick={() => togglePin(id)}
                                    title={pinned ? 'Unpin' : pinnedNavItems.length < 8 ? 'Pin' : 'Max 8 pinned'}
                                    className={`shrink-0 p-1.5 rounded-lg transition-all ${pinned ? 'text-small-orange' : 'text-white/20 hover:text-white/50 opacity-0 group-hover/pinitem:opacity-100'}`}
                                  >
                                    <Pin size={11} className={pinned ? 'fill-current' : ''} />
                                  </button>
                                </div>
                              );
                            })}
                            {/* Report a bug — an action, not a view. Lives here now instead of a floating button. */}
                            <button
                              onClick={() => { window.dispatchEvent(new CustomEvent('OPEN_BUG_REPORT')); setShowMoreDrawer(false); }}
                              className="flex items-center gap-2.5 px-3 py-2 mt-1 pt-3 border-t border-white/5 rounded-xl text-white/50 hover:text-white hover:bg-white/5 transition-all duration-200"
                            >
                              <Bug size={15} className="text-[#EF4444]" />
                              <span className="text-[10px] font-black uppercase tracking-widest whitespace-nowrap">Help &amp; report a problem</span>
                            </button>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div className="flex flex-col gap-1 h-full">
                        <div className="flex flex-col gap-1 flex-1">
                          {effectivePinned.map(id => {
                            const item = navItems[id];
                            if (!item) return null;
                            const active = isActive(id);
                            const Icon = item.icon;
                            return (
                              <button key={id} onClick={() => handleNavClick(id)}
                                className={`flex items-center transition-all duration-200 overflow-hidden rounded-[1.2rem] mx-auto
                                  ${isSidebarCollapsed ? 'w-12 h-12 justify-center' : 'w-full h-12 px-6'}
                                  ${active ? 'bg-white text-black shadow-xl' : 'text-primary/40 hover:text-primary hover:bg-white/5'}`}
                              >
                                <Icon size={20} className={`shrink-0 ${active ? 'text-black' : ''}`} />
                                {!isSidebarCollapsed && <span className="ml-3 text-[12.5px] uppercase tracking-widest font-black whitespace-nowrap">{item.label}</span>}
                              </button>
                            );
                          })}
                        </div>
                        {!isSidebarCollapsed && (
                          <button onClick={() => setShowMoreDrawer(true)}
                            className="mt-2 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] text-white/35 hover:text-white/70 text-[8px] uppercase tracking-[0.2em] font-black transition-all w-full"
                          >
                            <ChevronDown size={11} /> More
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </nav>
              )}

              <div className={`mt-4 space-y-4 ${isSidebarCollapsed ? 'px-2' : 'px-6 group-hover/sidebar:px-6'}`}>
                <SpatialToggle collapsed={isSidebarCollapsed || theme === 'BIG_SCREEN'} />
                <div className={`flex items-center justify-center gap-1.5 ${isSidebarCollapsed ? 'flex-col' : ''}`}>
                  {/* Stage live in the background — first in the row; one tap returns to it. */}
                  {stageOutputting && view !== 'AMBO' && view !== 'AMBO_PRO' && (
                    <button
                      type="button"
                      onClick={() => setView('AMBO_PRO' as AppView)}
                      title="Stage is live — return to Stage"
                      aria-label="Return to Stage (live)"
                      className="relative shrink-0 p-2.5 rounded-2xl transition-all border hover:scale-105"
                      style={{ background: 'rgba(255,140,0,0.18)', border: '1px solid rgba(255,140,0,0.5)' }}
                    >
                      <MonitorPlay size={16} className="text-small-orange" />
                      <span className="absolute top-1 right-1 flex h-2.5 w-2.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                        <span className="relative inline-flex h-2.5 w-2.5 rounded-full ring-2 ring-[#0a0a0a] bg-red-500" />
                      </span>
                    </button>
                  )}
                  {/* Chat — jump to messages; incoming calls ring as a card near here */}
                  {user && (
                    <button
                      onClick={() => setView('CHAT')}
                      title="Chat"
                      className="relative shrink-0 p-2.5 rounded-2xl transition-all border"
                      style={view === 'CHAT'
                        ? { background: 'rgba(255,140,0,0.18)', border: '1px solid rgba(255,140,0,0.35)' }
                        : { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)' }}
                    >
                      <MessageSquare size={16} className={view === 'CHAT' ? 'text-small-orange' : 'text-white/40'} />
                    </button>
                  )}
                  <div className="shrink-0">
                    <NotificationCenter onNavigate={handleNotificationNavigate} onOpenAlerts={() => setNotifDrawerTrigger({ tab: 'ALERTS', ts: Date.now() })} />
                  </div>
                  {/* Sign Out — quick access next to notification bell */}
                  {user && (
                    <button
                      onClick={() => logout()}
                      title="Sign out"
                      className="shrink-0 p-2.5 rounded-2xl transition-all border"
                      style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)' }}
                    >
                      <LogOut size={16} className="text-white/30 hover:text-red-400 transition-colors" />
                    </button>
                  )}
                  {/* Smart Guide toggle */}
                  {user && (
                    <button
                      onClick={() => {
                        const next = !smartGuideEnabled;
                        setSmartGuideEnabled(next);
                        updateUserProfile(user.uid, { smartGuideEnabled: next } as any).catch(() => {});
                      }}
                      title={smartGuideEnabled ? 'Smart Guide on — click to turn off' : 'Smart Guide off — click to enable feature hints'}
                      className="shrink-0 p-2.5 rounded-2xl transition-all border"
                      style={smartGuideEnabled
                        ? { background: 'rgba(255,140,0,0.18)', border: '1px solid rgba(255,140,0,0.35)' }
                        : { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)' }}
                    >
                      <Compass size={16} className={smartGuideEnabled ? 'text-small-orange' : 'text-white/30'} />
                    </button>
                  )}
                  {/* Settings → User Account */}
                  <button
                    onClick={() => { if (user) setView('CREATOR'); else loginWithGoogle(); }}
                    title="Settings"
                    className="shrink-0 p-2.5 rounded-2xl transition-all border"
                    style={(view === 'USER_PROFILE' && (!viewedUserId || viewedUserId === user?.uid))
                      ? { background: 'rgba(255,140,0,0.18)', border: '1px solid rgba(255,140,0,0.35)' }
                      : { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)' }}
                  >
                    <Settings size={16} className={(view === 'USER_PROFILE' && (!viewedUserId || viewedUserId === user?.uid)) ? 'text-small-orange' : 'text-white/40'} />
                  </button>
                  {/* Project Tray toggle */}
                  <button
                    onClick={() => setIsProjectTrayOpen(v => !v)}
                    title="My Projects"
                    className="relative shrink-0 p-2.5 rounded-2xl transition-all border"
                    style={isProjectTrayOpen || isCreatorMinimized
                      ? { background: 'linear-gradient(135deg,rgba(107,0,153,0.35),rgba(255,140,0,0.25))', border: '1px solid rgba(255,140,0,0.3)' }
                      : { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.06)' }}
                  >
                    <Layers size={16} className={isProjectTrayOpen || isCreatorMinimized ? 'text-orange-300' : 'text-white/40'} />
                    {isCreatorMinimized && (
                      <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-orange-400 ring-2 ring-[#0a0a0a]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Mini player is hidden (pillar collapsed, nothing playing) — this brings it back.
                  With nothing loaded it opens Chora instead, since there's nothing to control. */}
              {floatingNanoHidden && (
                <div className={`pt-3 pb-2 border-t border-white/[0.06] ${isSidebarCollapsed ? 'flex justify-center' : 'px-2'}`}>
                  <button
                    onClick={() => {
                      if (currentTrack) { setIsMinimized(false); setNanoAwake(true); }
                      else setView('MUSIC');
                    }}
                    title={currentTrack ? `Show player — ${currentTrack.title || 'now loaded'}` : 'Play something on Chora'}
                    aria-label={currentTrack ? 'Show mini player' : 'Open Chora'}
                    className={`group/np relative flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] transition-all ${isSidebarCollapsed ? 'w-12 h-12 justify-center' : 'w-full h-12 px-3'}`}
                  >
                    <span className="relative w-8 h-8 rounded-xl overflow-hidden shrink-0 grid place-items-center bg-gradient-to-br from-[#6B0099] via-[#D40055] to-[#FF8C00]">
                      {currentAlbum?.coverImage && <img src={currentAlbum.coverImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" />}
                      <Play size={14} className="relative text-white fill-white ml-0.5" />
                    </span>
                    {!isSidebarCollapsed && (
                      <span className="min-w-0 text-left">
                        <span className="block text-[10px] font-black uppercase tracking-widest text-white/70 truncate">{currentTrack ? 'Show player' : 'Play music'}</span>
                        {currentTrack?.title && <span className="block text-[10px] text-white/40 truncate">{currentTrack.title}</span>}
                      </span>
                    )}
                  </button>
                </div>
              )}

              {/* ── Docked Nano Player ── always above the profile card (only while docked) */}
              {!isSidebarCollapsed && !railNanoMode && (
                <div className="px-2 pt-3 pb-2 border-t border-white/[0.06]">
                  {(currentTrack || isNanoView) ? (() => {
                    const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
                    const coverSrc = currentAlbum?.coverImage;
                    const fmtTime = (s: number) => {
                      if (!isFinite(s) || s < 0) return '0:00';
                      const m = Math.floor(s / 60), ss = Math.floor(s % 60);
                      return `${m}:${ss.toString().padStart(2, '0')}`;
                    };
                    return (
                      <div data-guide="Nano Controller" style={{ perspective: '1400px', borderRadius: '1.5rem', boxShadow: '0 16px 48px rgba(0,0,0,0.85), 0 4px 20px rgba(0,0,0,0.6)' }}>
                        <motion.div
                          animate={{ rotateY: isDockedFlipped ? 180 : 0 }}
                          transition={{ duration: 0.55, ease: [0.4, 0, 0.2, 1] }}
                          style={{ transformStyle: 'preserve-3d', position: 'relative' }}
                        >
                          {/* ══ FRONT FACE ══ */}
                          <div
                            style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
                            className="overflow-hidden bg-black/70 backdrop-blur-2xl relative rounded-3xl"
                          >
                            {coverSrc && (
                              <img src={coverSrc} alt="" className="absolute inset-0 w-full h-full object-cover scale-110 pointer-events-none" style={{ filter: 'blur(32px) brightness(0.22) saturate(1.6)', zIndex: 0 }} />
                            )}
                            <div className="relative z-10">

                              {/* ── EXPANDED ── */}
                              <AnimatePresence>
                              {!isMinimized && (
                                <motion.div
                                  key="expanded"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1, transition: { duration: 0.3 } }}
                                  exit={{ opacity: 0, transition: { duration: 2, ease: 'easeInOut' } }}
                                >
                                  {/* ── Navigate row ── */}
                                  <div className="flex items-center justify-between px-4 pt-3 pb-2 border-b border-white/[0.06]">
                                    <div className="flex items-center gap-0.5">
                                      <button onClick={() => setView('DASHBOARD')} className={`p-2 rounded-xl transition-all ${view === 'DASHBOARD' ? 'bg-small-orange/15 text-small-orange' : 'text-white/35 hover:text-white hover:bg-white/5'}`} title="Home"><Home size={13} /></button>
                                      <button onClick={() => { setViewedUserId(user?.uid ?? null); setView('USER_PROFILE'); }} className={`p-2 rounded-xl transition-all ${view === 'USER_PROFILE' ? 'bg-small-orange/15 text-small-orange' : 'text-white/35 hover:text-white hover:bg-white/5'}`} title="My Profile"><User size={13} /></button>
                                      <button onClick={() => setView('SEARCH')} className={`p-2 rounded-xl transition-all ${view === 'SEARCH' ? 'bg-small-orange/15 text-small-orange' : 'text-white/35 hover:text-white hover:bg-white/5'}`} title="Search"><Search size={13} /></button>
                                      <button onClick={() => { if (user) setView('CREATOR'); }} className="p-2 rounded-xl text-white/35 hover:text-white hover:bg-white/5 transition-all" title="Settings"><Settings size={13} /></button>
                                    </div>
                                    <span className="text-[7px] font-black uppercase tracking-widest text-white/20">Navigate</span>
                                  </div>

                                  {/* ── Theme row ── */}
                                  <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06]">
                                    <div className="flex items-center gap-0.5 p-1 bg-black/30 rounded-xl">
                                      <button onClick={() => handleSetTheme('DARK')} className={`p-1.5 rounded-lg transition-all ${theme === 'DARK' ? 'bg-white/20 text-white' : 'text-white/30 hover:text-white'}`} title="Dark"><Moon size={11} /></button>
                                      <button onClick={() => handleSetTheme('LIGHT')} className={`p-1.5 rounded-lg transition-all ${theme === 'LIGHT' ? 'bg-white text-black' : 'text-white/30 hover:text-white'}`} title="Light"><Sun size={11} /></button>
                                      <button onClick={() => handleSetTheme('PLAJAH')} className={`p-1.5 rounded-lg transition-all ${theme === 'PLAJAH' ? 'bg-small-orange text-white' : 'text-white/30 hover:text-white'}`} title="Plajah"><Sparkles size={11} /></button>
                                      <button onClick={() => handleSetTheme('NEBULA')} className={`p-1.5 rounded-lg transition-all ${theme === 'NEBULA' ? 'bg-indigo-500 text-white' : 'text-white/30 hover:text-white'}`} title="Nebula"><Globe size={11} /></button>
                                    </div>
                                    <span className="text-[7px] font-black uppercase tracking-widest text-white/20">Themes</span>
                                  </div>

                                  {/* Cover art + spinning vinyl */}
                                  <div className="relative w-full overflow-hidden" style={{ height: '200px' }}>
                                    {coverSrc
                                      ? <img src={coverSrc} alt={currentAlbum?.title} className="w-full h-full object-cover" />
                                      : <div className="w-full h-full bg-white/5 flex items-center justify-center"><Music2 size={40} className="text-white/15" /></div>
                                    }
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
                                    {/* Spinning vinyl */}
                                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                      <motion.div
                                        animate={isPlaying ? { rotate: 360 } : { rotate: 0 }}
                                        transition={{ duration: 12, repeat: Infinity, ease: 'linear' }}
                                        className="w-28 h-28 rounded-full border-[6px] border-white/5 shadow-2xl relative overflow-hidden ring-1 ring-white/10"
                                        style={{ opacity: 0.72 }}
                                      >
                                        {coverSrc && <img src={coverSrc} alt="" className="w-full h-full object-cover" />}
                                        <div className="absolute inset-0 flex items-center justify-center">
                                          <div className="w-7 h-7 rounded-full bg-black/90 border border-white/20" />
                                        </div>
                                      </motion.div>
                                    </div>
                                    {/* Top overlay: flip + pop-out */}
                                    <div className="absolute top-2 left-3 right-3 flex justify-between pointer-events-auto">
                                      <button
                                        onClick={() => setIsDockedFlipped(true)}
                                        className="p-1.5 rounded-xl bg-black/50 backdrop-blur-sm border border-white/10 text-white/40 hover:text-small-orange hover:border-small-orange/30 transition-all"
                                        title="Flip to back"
                                      ><Layers size={11} /></button>
                                      <button
                                        onClick={() => { setIsNanoDocked(false); setIsNanoView(false); }}
                                        className="p-1.5 rounded-xl bg-black/50 backdrop-blur-sm border border-white/10 text-white/40 hover:text-white hover:border-white/30 transition-all"
                                        title="Full Player"
                                      ><Maximize2 size={11} /></button>
                                    </div>
                                    {/* Track info */}
                                    <div className="absolute bottom-2 left-3 right-3">
                                      <p className="text-[11px] font-black uppercase tracking-tight text-white leading-tight truncate">{currentTrack?.title || 'Nothing playing'}</p>
                                      <p className="text-[8px] font-bold text-small-orange/80 uppercase tracking-widest truncate">{currentAlbum?.artist || ''}</p>
                                    </div>
                                  </div>

                                  {/* Seek bar */}
                                  <div className="px-4 pt-3 pb-1">
                                    <div className="h-1 bg-white/10 rounded-full relative cursor-pointer group" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * duration); }}>
                                      <div className="h-full bg-small-orange rounded-full group-hover:bg-orange-400 transition-colors" style={{ width: `${pct}%` }} />
                                      <div className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-white shadow-md opacity-0 group-hover:opacity-100 transition-all pointer-events-none" style={{ left: `calc(${pct}% - 5px)` }} />
                                    </div>
                                    <div className="flex justify-between mt-1">
                                      <span className="text-[7px] font-bold text-white/30 tabular-nums">{fmtTime(currentTime)}</span>
                                      <span className="text-[7px] font-bold text-white/30 tabular-nums">{fmtTime(duration)}</span>
                                    </div>
                                  </div>

                                  {/* Playback row */}
                                  <div className="flex items-center justify-center gap-3 px-4 pb-2">
                                    <button onClick={prev} className="p-2 text-white/40 hover:text-white transition-all rounded-lg hover:bg-white/5"><SkipBack size={15} /></button>
                                    <button onClick={() => isPlaying ? pause() : resume()} className="w-11 h-11 rounded-full bg-small-orange flex items-center justify-center hover:scale-105 active:scale-95 transition-all shadow-[0_0_20px_rgba(255,140,0,0.45)]">
                                      {isPlaying ? <Pause size={16} className="text-black" /> : <Play size={16} className="text-black fill-black" />}
                                    </button>
                                    <button onClick={next} className="p-2 text-white/40 hover:text-white transition-all rounded-lg hover:bg-white/5"><SkipForward size={15} /></button>
                                  </div>

                                  {/* Repeat + volume row */}
                                  <div className="flex items-center gap-2 px-4 pb-2">
                                    <button onClick={() => setRepeatMode(repeatMode === 'OFF' ? 'ALL' : repeatMode === 'ALL' ? 'ONE' : 'OFF')} className="shrink-0 p-1.5 rounded-lg transition-all hover:bg-white/5" title={`Repeat: ${repeatMode}`}>
                                      {repeatMode === 'ONE' ? <Repeat1 size={13} className="text-small-orange" /> : <Repeat size={13} className={repeatMode === 'ALL' ? 'text-small-orange' : 'text-white/25'} />}
                                    </button>
                                    <button onClick={() => setVolume(volume > 0 ? 0 : 0.8)} className="shrink-0 p-1.5 rounded-lg transition-all hover:bg-white/5">
                                      {volume === 0 ? <VolumeX size={13} className="text-white/25" /> : <Volume2 size={13} className="text-white/40" />}
                                    </button>
                                    <input type="range" min={0} max={1} step={0.01} value={volume} onChange={e => setVolume(parseFloat(e.target.value))} className="flex-1 h-1 rounded-full appearance-none cursor-pointer" style={{ accentColor: '#FF8C00' }} />
                                  </div>

                                  {/* FX row + compact toggle */}
                                  <div className="flex items-center justify-between px-3 pb-3 border-t border-white/[0.05] pt-2">
                                    <div className="flex items-center gap-0.5">
                                      <button onClick={() => setIsFrequencyVisualizerEnabled(!isFrequencyVisualizerEnabled)} className={`p-1.5 rounded-lg transition-all ${isFrequencyVisualizerEnabled ? 'text-small-orange bg-small-orange/10' : 'text-white/20 hover:text-white hover:bg-white/5'}`} title="Frequency Visualizer"><Activity size={12} /></button>
                                      <button onClick={() => setIsMiniPlayerActive(!isMiniPlayerActive)} className={`p-1.5 rounded-lg transition-all ${isMiniPlayerActive ? 'text-small-orange bg-small-orange/10' : 'text-white/20 hover:text-white hover:bg-white/5'}`} title="Mini Player"><Tv size={12} /></button>
                                      <button onClick={() => setIsThreeDEnabled(!isThreeDEnabled)} className={`p-1.5 rounded-lg transition-all ${isThreeDEnabled ? 'text-small-orange bg-small-orange/10' : 'text-white/20 hover:text-white hover:bg-white/5'}`} title="3D Depth"><Box size={12} /></button>
                                      <button onClick={() => setSpatialAudioEnabled(!isSpatialAudioEnabled)} className={`p-1.5 rounded-lg transition-all ${isSpatialAudioEnabled ? 'text-violet-400 bg-violet-500/10' : 'text-white/20 hover:text-white hover:bg-white/5'}`} title="Spatial Audio"><Headphones size={12} /></button>
                                    </div>
                                    {/* Minimize — deliberately the loudest control in the row.
                                        Bold red dash + a subtle pulse so the way out is always
                                        obvious now that the player never collapses itself. */}
                                    <button
                                      onClick={() => setIsMinimized(true)}
                                      className="group/min p-1.5 rounded-lg transition-all hover:bg-red-500/15 active:scale-90"
                                      title="Minimize player"
                                      aria-label="Minimize player"
                                    >
                                      <span className="block w-4 h-[3px] rounded-full bg-red-500 group-hover/min:bg-red-400 shadow-[0_0_8px_rgba(239,68,68,0.65)] animate-pulse" />
                                    </button>
                                  </div>
                                </motion.div>
                              )}
                              </AnimatePresence>

                              {/* ── COMPACT bar ── */}
                              <AnimatePresence>
                              {isMinimized && (
                                <motion.div
                                  key="compact"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1, transition: { duration: 0.4 } }}
                                  exit={{ opacity: 0, transition: { duration: 0.2 } }}
                                >
                                  <div className="flex items-center gap-2.5 px-3 pt-2.5 pb-1">
                                    {coverSrc
                                      ? <img src={coverSrc} alt="" className="w-9 h-9 rounded-xl object-cover shrink-0 border border-white/10" />
                                      : <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center shrink-0"><Music2 size={14} className="text-white/20" /></div>
                                    }
                                    <div className="min-w-0 flex-1">
                                      <p className="text-[9px] font-black uppercase tracking-tight text-white truncate leading-tight">{currentTrack?.title || 'Nothing playing'}</p>
                                      <p className="text-[7px] font-bold text-small-orange/70 uppercase tracking-widest truncate">{currentAlbum?.artist || ''}</p>
                                    </div>
                                    <button onClick={() => { setIsNanoDocked(false); setIsNanoView(false); }} className="p-1 rounded-lg text-white/25 hover:text-white transition-all" title="Full Player"><Maximize2 size={10} /></button>
                                  </div>
                                  <div className="h-[2px] bg-white/10 cursor-pointer" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * duration); }}>
                                    <div className="h-full bg-small-orange" style={{ width: `${pct}%` }} />
                                  </div>
                                  <div className="flex items-center justify-between px-3 py-2">
                                    <button onClick={prev} className="p-1 text-white/35 hover:text-white transition-all"><SkipBack size={12} /></button>
                                    <button onClick={() => isPlaying ? pause() : resume()} className="w-7 h-7 rounded-full bg-small-orange flex items-center justify-center hover:scale-105 active:scale-95 transition-all">
                                      {isPlaying ? <Pause size={11} className="text-black" /> : <Play size={11} className="text-black fill-black" />}
                                    </button>
                                    <button onClick={next} className="p-1 text-white/35 hover:text-white transition-all"><SkipForward size={12} /></button>
                                    <button onClick={() => setIsMinimized(false)} className="p-1 text-white/20 hover:text-white/60 transition-all" title="Expand"><ChevronUp size={11} /></button>
                                  </div>
                                </motion.div>
                              )}
                              </AnimatePresence>
                            </div>
                          </div>

                          {/* ══ BACK FACE ══ */}
                          <div
                            style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', transform: 'rotateY(180deg)', position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                            className="overflow-hidden rounded-3xl flex flex-col"
                          >
                            {/* Full-bleed cover art */}
                            {coverSrc
                              ? <img src={coverSrc} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: 'brightness(0.32) saturate(1.7)' }} />
                              : <div className="absolute inset-0 bg-gradient-to-br from-purple-900/60 to-black" />
                            }
                            <div className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-black/20" />

                            {/* Flip-back button */}
                            <div className="relative z-10 flex justify-end p-4">
                              <button
                                onClick={() => setIsDockedFlipped(false)}
                                className="p-1.5 rounded-xl bg-black/60 backdrop-blur-sm border border-white/15 text-white/40 hover:text-white transition-all"
                                title="Flip back"
                              ><RotateCcw size={11} /></button>
                            </div>

                            {/* Content — fills remaining height */}
                            <div className="relative z-10 flex flex-col flex-1 justify-end px-5 pb-5 gap-4">
                              {/* Track info */}
                              <div>
                                <p className="text-[8px] font-black text-small-orange uppercase tracking-widest mb-0.5">{currentAlbum?.artist || ''}</p>
                                <p className="text-sm font-black uppercase tracking-tight text-white leading-tight truncate">{currentTrack?.title || 'Nothing playing'}</p>
                                {currentAlbum?.title && <p className="text-[8px] text-white/35 uppercase tracking-widest mt-0.5 truncate">{currentAlbum.title}</p>}
                              </div>
                              {/* Seek */}
                              <div>
                                <div className="h-0.5 bg-white/20 rounded-full cursor-pointer" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * duration); }}>
                                  <div className="h-full bg-small-orange rounded-full" style={{ width: `${pct}%` }} />
                                </div>
                                <div className="flex justify-between mt-1">
                                  <span className="text-[7px] font-bold text-white/30 tabular-nums">{fmtTime(currentTime)}</span>
                                  <span className="text-[7px] font-bold text-white/30 tabular-nums">{fmtTime(duration)}</span>
                                </div>
                              </div>
                              {/* Controls */}
                              <div className="flex items-center justify-center gap-5">
                                <button onClick={prev} className="p-2 text-white/50 hover:text-white transition-all"><SkipBack size={18} /></button>
                                <button
                                  onClick={() => isPlaying ? pause() : resume()}
                                  className="w-12 h-12 rounded-full bg-small-orange flex items-center justify-center hover:scale-105 active:scale-95 transition-all shadow-[0_0_24px_rgba(255,140,0,0.5)]"
                                >
                                  {isPlaying ? <Pause size={18} className="text-black" /> : <Play size={18} className="text-black fill-black" />}
                                </button>
                                <button onClick={next} className="p-2 text-white/50 hover:text-white transition-all"><SkipForward size={18} /></button>
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      </div>
                    );
                  })() : (
                    /* Empty state */
                    <div className="rounded-[2rem] border border-white/[0.06] bg-white/[0.02] flex items-center justify-center py-5 gap-2.5">
                      <Music2 size={14} className="text-white/15" />
                      <span className="text-[8px] font-black uppercase tracking-widest text-white/15">Player</span>
                    </div>
                  )}
                </div>
              )}

              {navScope !== 'full' && (
                <ScopeFooter
                  scope={navScope}
                  orgName={pillarOrg?.org.name}
                  starter={starterDay(userProfile as any)}
                  collapsed={isSidebarCollapsed}
                  onShowAll={showAllOfPlajah}
                />
              )}

              <div className="pt-4 border-t border-theme space-y-4 px-4">
                <div data-guide="Profile Card" className={`p-4 bg-white/[0.04] border border-theme rounded-[2rem] shadow-inner ${isSidebarCollapsed ? 'p-2 rounded-2xl flex flex-col items-center gap-4' : ''}`}>
                  <div className={`flex items-center gap-3 ${isSidebarCollapsed ? 'justify-center' : (theme === 'BIG_SCREEN' ? 'justify-center group-hover/sidebar:justify-start' : '')}`}>
                     <button
                       onClick={() => user && setShowAccountSwitcher(v => !v)}
                       title="Switch accounts"
                       className="shrink-0 relative group/avatar transition-all"
                     >
                     <PioneerGoldFrame active={!!userProfile?.hasSeenWelcomePackage} size="sm">
                       <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center overflow-hidden">
                         {user?.photoURL ? <UserAvatar uid={user.uid} src={user.photoURL} alt={user.displayName || ''} className="w-full h-full object-cover" /> : <User size={20} className="text-white/40" />}
                       </div>
                     </PioneerGoldFrame>
                     {/* Slot badge */}
                     {linkedAccounts.length > 1 && (() => {
                       const slot = linkedAccounts.find(a => a.uid === user?.uid)?.slot;
                       return slot ? (
                         <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full text-[7px] font-black text-white flex items-center justify-center" style={{ background: ['','#6B0099','#FF8C00','#0070FF','#00C878'][slot], border: '1px solid rgba(0,0,0,0.5)' }}>{slot}</span>
                       ) : null;
                     })()}
                     </button>
                     <div className={`overflow-hidden ${isSidebarCollapsed ? 'hidden' : (theme === 'BIG_SCREEN' ? 'hidden group-hover/sidebar:block' : 'block')}`}>
                        <p className="text-[10px] font-black uppercase tracking-widest text-primary truncate">{user?.displayName || 'Guest Artist'}</p>
                        <p className="text-[8px] font-bold text-small-orange truncate opacity-60">{user ? user.email : 'Public Instance'}</p>
                     </div>
                  </div>

                  {/* ── Creator Tools Persistent Shortcut (not in the scoped Elevate / starter rails) ── */}
                  {user && navScope === 'full' && (
                    <button
                      onClick={() => setView('PLAJAH_STUDIO')}
                      className={`mt-3 flex items-center gap-3 text-[9px] font-black uppercase tracking-widest rounded-xl px-3 py-2.5 transition-all w-full ${
                        view === 'PLAJAH_STUDIO'
                          ? 'bg-[#FF8C00] text-black'
                          : 'bg-[#FF8C00]/10 border border-[#FF8C00]/20 text-[#FF8C00] hover:bg-[#FF8C00]/20'
                      } ${isSidebarCollapsed ? 'justify-center' : (theme === 'BIG_SCREEN' ? 'justify-center group-hover/sidebar:justify-start' : '')}`}
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${view === 'PLAJAH_STUDIO' ? 'bg-black/20' : 'bg-[#FF8C00]/15'}`}>
                        <Clapperboard size={14} className={view === 'PLAJAH_STUDIO' ? 'text-black' : 'text-[#FF8C00]'} />
                      </div>
                      <span className={isSidebarCollapsed ? 'hidden' : (theme === 'BIG_SCREEN' ? 'hidden group-hover/sidebar:inline' : '')}>Creator Tools</span>
                    </button>
                  )}
                </div>

                {/* Lighthouse brand attribution */}
                <p
                  className={`brand-shimmer text-center text-[9px] font-bold uppercase tracking-[0.14em] leading-tight select-none ${isSidebarCollapsed ? 'hidden' : (theme === 'BIG_SCREEN' ? 'hidden group-hover/sidebar:block' : 'block')}`}
                  title="Plajah is a Lighthouse Enterprises LLC brand"
                >
                  A Lighthouse Enterprises LLC Brand
                </p>
              </div>
            </aside>
            </div>
            )
          )}

          {/* Mobile Bottom Tab Bar — hidden while Stage Production Lock is active so operators cannot tap away */}
          {(isMobile || theme === 'PHONE') && !(stageProductionLocked && (view === 'AMBO' || view === 'AMBO_PRO')) && (
            <>
              {/* Fixed bottom tab bar — 5 primary destinations + narrow More trigger */}
              <nav
                ref={setMobileNavEl}
                data-mobile-tabbar
                data-hide-on-keyboard
                onTouchStart={onNavTouchStart}
                onTouchEnd={onNavTouchEnd}
                className={`fixed bottom-0 left-0 right-0 z-[150] glass-nav gpu transition-all duration-300 ${DEFAULT_PERSONAS[activePersonaKey]?.haloClass || ''}`}
              >
                {/* Brand-gradient paint server for the active tab's icon stroke (an SVG icon can't
                    take a CSS gradient — it needs a referenced <linearGradient>). Left→right
                    purple→magenta→orange, matching the label gradient below and the TV top tabs. */}
                <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
                  <defs>
                    <linearGradient id="plajah-nav-grad" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#6B0099" />
                      <stop offset="55%" stopColor="#D40055" />
                      <stop offset="100%" stopColor="#FF8C00" />
                    </linearGradient>
                  </defs>
                </svg>
                {/* Capped + centred so the tabs don't spread edge to edge on a foldable's
                    unfolded inner screen or a small tablet (the phone shell runs there too). */}
                <div className="flex items-center px-1 pt-1 pb-android-nav gap-0 max-w-[720px] mx-auto">
                  {getBottomTabsForPersona(activePersonaKey, effectiveProfile).map((tab, idx, arr) => {
                    const Icon = tab.icon;
                    const isActive = view === tab.id || (tab.id === 'ELEVATE_HUB' && view === 'ORG_HUB');
                    const isHoldable = tab.id === 'DASHBOARD' || tab.id === 'USER_PROFILE' || idx === 0 || idx === arr.length - 1;
                    return (
                      <button
                        key={tab.id}
                        onTouchStart={(e) => {
                          if (isHoldable) startPersonaHoldTimer(e);
                        }}
                        onTouchMove={(e) => {
                          if (isHoldable) cancelPersonaHoldTimer(e);
                        }}
                        onTouchEnd={() => {
                          if (isHoldable) cancelPersonaHoldTimer();
                        }}
                        onMouseDown={(e) => {
                          if (isHoldable) startPersonaHoldTimer(e);
                        }}
                        onMouseUp={() => {
                          if (isHoldable) cancelPersonaHoldTimer();
                        }}
                        onMouseLeave={() => {
                          if (isHoldable) cancelPersonaHoldTimer();
                        }}
                        onClick={() => {
                          if (personaIgnoreClickRef.current) {
                            personaIgnoreClickRef.current = false;
                            return;
                          }
                          // Chora (Music) tab: double-tap reveals the transport controls in
                          // place; a single tap navigates to Chora (delayed to detect the double).
                          if (tab.id === 'MUSIC') {
                            const now = Date.now();
                            if (now - lastChoraTapRef.current < 280) {
                              if (choraTapTimer.current) { clearTimeout(choraTapTimer.current); choraTapTimer.current = null; }
                              lastChoraTapRef.current = 0;
                              setTransportForced(true);
                              setIsBottomSectionExpanded(false);
                              return;
                            }
                            lastChoraTapRef.current = now;
                            choraTapTimer.current = setTimeout(() => {
                              setView('MUSIC'); setIsBottomSectionExpanded(false); choraTapTimer.current = null;
                            }, 280);
                            return;
                          }
                          if (tab.id === 'ELEVATE_HUB') { handleGlobalNavigate('ELEVATE_HUB'); setIsBottomSectionExpanded(false); return; }
                          setView(tab.id as any); setIsBottomSectionExpanded(false);
                        }}
                        className="flex flex-col items-center gap-0.5 flex-1 py-1.5 android-press"
                        style={{ minHeight: 48 }}
                        title={isHoldable ? `${tab.label} (Hold to switch persona)` : tab.label}
                      >
                        <div className={`w-9 h-7 rounded-2xl flex items-center justify-center transition-colors ${isActive ? 'bg-gradient-to-br from-[#6B0099]/25 via-[#D40055]/20 to-[#FF8C00]/25' : ''}`}>
                          {/* Selected tab wears the full brand gradient — icon stroke + label — so you
                              always know which experience you're in (matches the TV top tabs). */}
                          <Icon size={17} className={isActive ? '' : 'text-white/50'} style={isActive ? { stroke: 'url(#plajah-nav-grad)' } : undefined} />
                        </div>
                        <span className={`text-[8px] font-black uppercase tracking-wider ${isActive ? 'bg-gradient-to-r from-[#6B0099] via-[#D40055] to-[#FF8C00] bg-clip-text text-transparent' : 'text-white/40'}`}>{tab.label}</span>
                      </button>
                    );
                  })}

                  {/* Player restore — only when nano player is active */}
                  {isNanoView && (
                    <button
                      onClick={() => { setIsNanoView(false); setIsShrunk(false); }}
                      title="Restore player"
                      className="flex flex-col items-center justify-center py-1.5 android-press shrink-0"
                      style={{ minHeight: 48, width: 36 }}
                    >
                      <div className="w-8 h-7 rounded-xl flex items-center justify-center bg-violet-500/20 border border-violet-500/30">
                        <Zap size={13} className="text-violet-400" />
                      </div>
                    </button>
                  )}

                  {/* Overflow More button — distinct Plajah logo gradient & clear touch target */}
                  <button
                    onClick={() => setIsBottomSectionExpanded(v => !v)}
                    className="flex flex-col items-center justify-center py-1.5 android-press shrink-0 px-1"
                    style={{ minHeight: 48, width: 42 }}
                    title={isBottomSectionExpanded ? 'Close menu' : 'More apps & sections'}
                  >
                    <div className={`w-8 h-7 rounded-xl flex items-center justify-center transition-all border ${
                      isBottomSectionExpanded 
                        ? 'bg-gradient-to-r from-[#6B0099]/35 via-[#D40055]/30 to-[#FF8C00]/35 border-white/30 shadow-[0_0_12px_rgba(212,0,85,0.4)]' 
                        : 'bg-white/5 hover:bg-white/10 border-white/10'
                    }`}>
                      <ChevronUp
                        size={16}
                        style={{ stroke: 'url(#plajah-nav-grad)' }}
                        className={`transition-transform duration-200 ${isBottomSectionExpanded ? 'rotate-180' : ''}`}
                      />
                    </div>
                    <span className="text-[7.5px] font-black uppercase tracking-wider text-white/50 mt-0.5">More</span>
                  </button>
                </div>
              </nav>

              {/* Persistent "back to Now Playing" chevron — floats centered above the Home tab
                  on mobile whenever something is queued and you're away from the music views,
                  so the tracklist of what's playing is always one tap away. */}
              {(isMobile || theme === 'PHONE') && currentTrack && !isBottomSectionExpanded && !transportForced && !['MUSIC', 'PLAYER', 'RADIO'].includes(view) && (
                <button
                  onTouchStart={(e) => { nowPlayingTouchY.current = e.touches[0].clientY; nowPlayingSwiped.current = false; }}
                  onTouchMove={(e) => { if (nowPlayingTouchY.current != null && nowPlayingTouchY.current - e.touches[0].clientY > 24) nowPlayingSwiped.current = true; }}
                  onTouchEnd={() => { if (nowPlayingSwiped.current) window.dispatchEvent(new CustomEvent('PLAJAH_OPEN_PLAYER_DRAWER')); nowPlayingTouchY.current = null; }}
                  onClick={() => {
                    if (nowPlayingSwiped.current) { nowPlayingSwiped.current = false; return; } // was a swipe-up, not a tap
                    setIsMinimized(false);
                    if (currentAlbum) handleGlobalNavigate('PLAYER', { album: currentAlbum });
                    else setView('MUSIC');
                  }}
                  title={`Now playing: ${currentTrack.title} — tap for tracklist, swipe up for controls`}
                  className="fixed left-1/2 -translate-x-1/2 z-[151] flex items-center gap-1.5 max-w-[72vw] pl-2 pr-3 py-1.5 rounded-full border border-white/15 shadow-[0_6px_24px_rgba(107,0,153,0.45)] android-press"
                  style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom) + 6px)', background: 'linear-gradient(135deg, #6B0099 0%, #D40055 55%, #FF8C00 100%)' }}
                >
                  <ChevronUp size={16} className={`text-white shrink-0 ${isPlaying ? 'animate-pulse' : ''}`} />
                  <span className="text-[10px] font-black uppercase tracking-widest text-white truncate drop-shadow">{currentTrack.title || currentAlbum?.title || 'Now Playing'}</span>
                </button>
              )}

              {/* Full app drawer — slides up from bottom tab bar */}
              <AnimatePresence>
                {isBottomSectionExpanded && (
                  <motion.div
                    data-more-sheet
                    initial={{ y: '100%', opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: '100%', opacity: 0 }}
                    transition={{ type: 'spring', damping: 28, stiffness: 320 }}
                    className={`fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-0 right-0 sm:mx-auto sm:max-w-3xl z-[145] glass-sheet rounded-t-m3-2xl max-h-[65vh] gpu${drawerSearchFocused ? '' : ' overflow-y-auto'}`}
                  >
                    <div className="sticky top-0 glass-nav rounded-t-m3-2xl border-b border-white/5">
                      <div className="flex items-center justify-between px-5 pt-3 pb-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-white/40">All Sections</span>
                        <button onClick={() => setIsBottomSectionExpanded(false)} className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center">
                          <ChevronDown size={16} className="text-white/60" />
                        </button>
                      </div>
                      {/* Search bar — full live search, same as desktop sidebar */}
                      <div className="px-2 pb-2">
                        <SidebarSearch
                          isSidebarCollapsed={false}
                          theme={theme}
                          onVisitUser={(uid) => { handleVisitUser(uid); setIsBottomSectionExpanded(false); }}
                          onSelectItem={(item) => { handleSelectItem(item); setIsBottomSectionExpanded(false); }}
                          onSelectArticle={(article) => { setSelectedArticle(article); setView('ARTICLE_VIEW'); setIsBottomSectionExpanded(false); }}
                          onSelectGame={(game) => { handleSelectGame(game); setIsBottomSectionExpanded(false); }}
                          onSelectView={(v) => { setView(v as any); setIsBottomSectionExpanded(false); }}
                           onSelectLiveFeed={(feed) => { setActiveLiveFeed(feed); setIsBottomSectionExpanded(false); }}
                           onOpenFullSearch={(query) => { setSearchQuery(query); setView('SEARCH'); setIsBottomSectionExpanded(false); }}
                          onFocusChange={setDrawerSearchFocused}
                        />
                      </div>
                    </div>
                    {(() => {
                      // The whole platform, grouped exactly like the desktop navigation (NAV_SECTIONS),
                      // plus the personal shortcuts that used to be missing here: Elevate, Settings,
                      // Notifications. De-duplicated so a destination appears once.
                      type Tile = { id: string; icon: any; label: string; action?: () => void };
                      const quick: Tile[] = [
                        { id: 'USER_PROFILE', icon: User, label: 'Profile' },
                        { id: 'ELEVATE_HUB', icon: Landmark, label: 'Elevate', action: () => { handleGlobalNavigate('ELEVATE_HUB'); } },
                        { id: 'CREATOR', icon: Settings, label: 'Settings' },
                        { id: 'NOTIFICATIONS', icon: Bell, label: 'Alerts', action: () => setNotifDrawerTrigger({ tab: 'ALERTS', ts: Date.now() }) },
                        { id: 'PLAJAH_DRIVE', icon: HardDrive, label: 'Files' },
                        ...(phoneTileOn ? [{ id: 'PHONE_HUB', icon: PhoneIcon, label: 'Phone' }] : []),
                        { id: 'PLAN', icon: ClipboardList, label: 'Plan' },
                        { id: 'HELP_CENTER', icon: HelpCircle, label: 'Help' },
                      ];
                      const seen = new Set<string>(quick.map(t => t.id));
                      const groups: { key: string; items: Tile[] }[] = [{ key: 'You', items: quick }];
                      for (const sec of NAV_SECTIONS) {
                        const items = sec.items.filter(it => { if (seen.has(it.id)) return false; seen.add(it.id); return true; });
                        if (items.length) groups.push({ key: sec.key, items });
                      }
                      return groups.map(g => (
                        <div key={g.key} className="px-4 pt-3">
                          <div className="text-[9px] font-black uppercase tracking-[0.2em] text-white/35 px-1 pb-2">{g.key}</div>
                          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                            {g.items.map(section => {
                              const Icon = section.icon;
                              const isActive = view === section.id || (section.id === 'ELEVATE_HUB' && (view === 'ORG_HUB' || view === 'PLAJAH_ELEVATE'));
                              return (
                                <button
                                  key={section.id}
                                  onClick={() => {
                                    if (section.action) section.action();
                                    else if (section.id === 'USER_PROFILE') {
                                      if (user) handleVisitUser(user.uid);
                                      else loginWithGoogle();
                                    } else {
                                      setView(section.id as any);
                                    }
                                    setIsBottomSectionExpanded(false);
                                  }}
                                  className={`flex flex-col items-center gap-2 p-3 rounded-m3-lg transition-all android-press ${isActive ? 'bg-small-orange/15 border border-small-orange/30' : 'glass-low m3-state-hover'}`}
                                >
                                  <Icon size={22} className={isActive ? 'text-small-orange' : 'text-white/60'} />
                                  <span className={`text-[8px] font-black uppercase tracking-wider text-center leading-tight ${isActive ? 'text-small-orange' : 'text-white/50'}`}>{section.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ));
                    })()}
                    {/* Android app only: hand off to the native shell (Beta). Kept here and in
                        Settings rather than as a banner over the app. */}
                    {nativeShellAvailable() && (
                      <div className="px-4 pt-4">
                        <NativeShellSwitch variant="row" className="rounded-m3-lg glass-low" />
                      </div>
                    )}
                    <div className="h-3" />
                    {/* Auth row at bottom of drawer */}
                    {!user && (
                      <div className="flex gap-3 px-4 pb-4">
                        <button onClick={() => { loginWithGoogle(); setIsBottomSectionExpanded(false); }} className="flex-1 flex items-center justify-center gap-2 py-3 bg-white/10 rounded-2xl text-[10px] font-black uppercase tracking-widest text-white/60">
                          <LogIn size={14} /> Sign In
                        </button>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}

          {/* Persona switcher — phones open it by long-press/swipe on the tab bar, desktop from the
              persona chip in the title bar, so it mounts for every layout. */}
          <PersonaSwitcherModal
            isOpen={isPersonaModalOpen}
            onClose={() => setIsPersonaModalOpen(false)}
            activePersonaKey={activePersonaKey}
            onSelectPersona={handleSwitchPersona}
            userProfile={userProfile}
          />

          {/* Workstation view detection (Tela, Ambo Pro, Pixels) — keeps full screen chrome pinned without parent scrolling away */}
          {/* The phone album player owns its own single scroll surface (and pins its tab dock above
              the transport), so the shell must not scroll around it — otherwise the page had TWO
              vertical scrollers and dragging on the dock moved the whole player instead of the list. */}
          <SpatialUIRoot className={(view === 'TELA' || view === 'TELA_EMBED_DEMO' || view === 'AMBO_PRO' || view === 'PLAJAH_PIXELS' || isPhoneAlbumStage)
            ? 'flex-1 flex flex-col w-full h-full min-h-0 overflow-hidden'
            : `flex-1 flex flex-col w-full overflow-y-auto overflow-x-hidden custom-scrollbar ${navLayout.isBar && !navLayout.isPhone ? (shellNext.enabled ? 'pt-[100px]' : 'pt-16') : ''} ${(isMobile || theme === 'PHONE') ? (isShrunk ? (isLandscape ? 'pt-2 pb-20 transition-all duration-500' : 'pt-2 pb-40 transition-all duration-500') : (isLandscape ? 'pt-2 pb-24 transition-all duration-500' : 'pt-2 pb-64 transition-all duration-500')) : 'pb-40 lg:pb-0'}`}>
            {/* World Cup temporary banner — mobile only, expires 2026-07-29 (epoch 1753747200000) */}
            {view !== 'TELA' && view !== 'TELA_EMBED_DEMO' && (isMobile || theme === 'PHONE') && !wcMobileBannerDismissed && view !== 'PLAJAH_SPORTS' && Date.now() < 1753747200000 && (
              <div className="mx-3 mt-2 mb-1 flex items-center gap-3 px-4 py-3 rounded-2xl relative overflow-hidden"
                style={{ background: 'linear-gradient(90deg, #004d00 0%, #006400 40%, #FF8C00 100%)', border: '1px solid rgba(255,255,255,0.15)' }}
              >
                <span className="text-2xl select-none shrink-0">⚽</span>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-black uppercase tracking-widest text-white leading-none">Step into the World Cup</p>
                  <p className="text-[8px] text-white/60 mt-0.5">FIFA WC 2026 — Live in Plajah Sports</p>
                </div>
                <button
                  onClick={() => setView('PLAJAH_SPORTS' as any)}
                  className="shrink-0 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase tracking-widest bg-white text-black"
                >
                  Go
                </button>
                <button
                  onClick={() => { localStorage.setItem('wc26_mobile_banner_dismissed', '1'); setWcMobileBannerDismissed(true); }}
                  className="shrink-0 w-6 h-6 rounded-full bg-black/30 flex items-center justify-center text-white/50 text-xs"
                >
                  ×
                </button>
              </div>
            )}
            {view === 'POSTMAN' && <PostmanView />}

            {view === 'ARTICLES' && (
              <NewstandView
                onVisitUser={handleVisitUser}
                onSelectArticle={(article) => {
                  setSelectedArticle(article);
                  setView('ARTICLE_VIEW');
                }}
                onNewArticle={() => setView('ARTICLE_EDITOR')}
                currentUser={userProfile}
                onNavigate={(v) => setView(v as any)}
              />
            )}

            {view === 'PLAJAH_SPORTS' && (
              <PlajahSportsView onVisitUser={handleVisitUser} currentUser={userProfile} onOpenAthletes={() => setView('ATHLETE_SHOWCASE')} onOpenFanRooms={() => { setFanRoomMatchId(undefined); setFanRoomMatch(null); setView('MATCH_FAN_ROOMS'); }} />
            )}

            {view === 'PROJECT_FIRSTLIGHT' && (
              <Suspense fallback={
                <div className="min-h-screen bg-[#0A0A0F] flex flex-col items-center justify-center gap-4 text-white">
                  <div className="w-10 h-10 border-2 border-[#FF8C00]/20 border-t-[#FF8C00] rounded-full animate-spin" />
                  <p className="text-xs uppercase tracking-widest text-white/50">Loading Project Firstlight...</p>
                </div>
              }>
                {(!import.meta.env.DEV && userProfile?.role !== 'admin' && userProfile?.role !== 'staff' && user?.email !== 'kmoody2003@gmail.com') ? (
                  <div className="min-h-screen bg-[#0A0A0F] text-white flex flex-col items-center justify-center p-6 text-center">
                    <h2 className="text-2xl font-black uppercase mb-2">Admin Access Required</h2>
                    <p className="text-sm text-white/60 max-w-md mb-6">
                      Project Firstlight is currently in development and accessible only to administrators.
                    </p>
                    <button
                      onClick={() => setView('APPS')}
                      className="px-6 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold text-xs uppercase tracking-wider transition-colors"
                    >
                      Back to Apps
                    </button>
                  </div>
                ) : (
                  <ProjectFirstlightLandingView
                    onBack={() => setView('APPS')}
                    currentUser={userProfile}
                    onNavigate={(v) => setView(v as any)}
                  />
                )}
              </Suspense>
            )}

            {view === 'ATHLETE_SHOWCASE' && (
              <AthleteShowcaseView onBack={() => goBack('PLAJAH_SPORTS')} />
            )}

            {view === 'MATCH_FAN_ROOMS' && (
              <MatchFanRoomsView currentUser={user} initialMatchId={fanRoomMatchId} initialMatch={fanRoomMatch} onBack={() => goBack('PLAJAH_SPORTS')} />
            )}

            {view === 'CLASS_POINTS' && (
              <ClassPointsView onBack={() => goBack('CLASSROOMS')} onOpenReadingQuest={() => setView('READING_QUEST')} />
            )}

            {view === 'ACADEMIA_TOUR' && (
              <Suspense fallback={null}>
                {/* Exiting a tour returns to Demos, not the dashboard — someone who just tried the
                    teacher walkthrough is far more likely to want the student one than to be done. */}
                <AcademiaTourView
                  onExit={() => goBack('ACADEMIA_DEMOS')}
                  onNavigate={(v) => setView(v as AppView)}
                  initialRole={demoRole}
                />
              </Suspense>
            )}
            {view === 'ACADEMIA_SKY' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <SkyRoute user={user} profile={userProfile} onBack={() => goBack('ACADEMIA_HOME')} onNavigate={(v) => setView(v as any)} />
              </Suspense>
            )}

            {view === 'ACADEMIA_DEMOS' && (
              <Suspense fallback={null}>
                <AcademiaDemosView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onOpenTour={(role) => { setDemoRole(role); setView('ACADEMIA_TOUR'); }}
                  onNavigate={(v) => setView(v as AppView)}
                />
              </Suspense>
            )}

            {view === 'RICH_LESSON_STUDIO_DEMO' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/30 text-sm">Preparing Aria Lesson Studio…</div>}>
                <RichLessonStudioDemo onBack={() => goBack('ACADEMIA_DEMOS')} />
              </Suspense>
            )}

            {view === 'ACADEMIA_HOME' && (
              <Suspense fallback={null}>
                <AcademiaHomeView user={user} profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} />
              </Suspense>
            )}

            <SupportLayer uid={user?.uid} learning={!!LEARN_VIEW_TITLES[view as string] || SUPPORT_LAYER_VIEWS.has(view as string)} onOpenCenter={() => setView('ACADEMIA_SUPPORT')} />

            {LEARN_VIEW_TITLES[view as string] && (
              <LearnBar view={view as string} onBack={() => goBack('LEARN')} onNavigate={(v) => setView(v as AppView)}
                homeView={(isEducationAccount(effectiveProfile) || (effectiveProfile as any)?.accountType === 'PARENT') ? 'ACADEMIA_HOME' : 'ACADEMIA_LANDING'} />
            )}

            {view === 'ACADEMIA_SUPPORT' && (
              <Suspense fallback={null}>
                <SupportCenterView user={user} profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} />
              </Suspense>
            )}

            {view === 'ACADEMIA_SCAN' && (
              <Suspense fallback={null}>
                <ScanAnythingView user={user} profile={effectiveProfile || userProfile} onBack={() => goBack('ACADEMIA_HOME')} />
              </Suspense>
            )}

            {view === 'ACADEMIA_YEAR' && (
              <Suspense fallback={null}>
                <YearCurriculumView user={user} onBack={() => goBack('ACADEMIA_HOME')} onNavigate={(v) => setView(v as AppView)} />
              </Suspense>
            )}

            {view === 'EDUCATION_COUNCIL' && (
              <Suspense fallback={null}>
                <EducationCouncilView onBack={() => goBack('ACADEMIA_HOME')} />
              </Suspense>
            )}

            {view === 'NOTES' && (
              <Suspense fallback={null}>
                <NotesStudio user={user} profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} onBack={() => goBack('ACADEMIA_HOME')} />
              </Suspense>
            )}

            {view === 'INQUIRY' && (
              <Suspense fallback={null}>
                <InvestigationStudio user={user} profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} onBack={() => goBack('LEARN')} />
              </Suspense>
            )}

            {view === 'HOMESCHOOL' && (
              <Suspense fallback={null}>
                <HomeschoolHub user={user} profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} />
              </Suspense>
            )}

            {view === 'LEARN' && (
              <Suspense fallback={null}>
                <LearnMapView user={user} profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} onBack={() => goBack('ACADEMIA_LANDING')} />
              </Suspense>
            )}

            {view === 'ACADEMIA_DIRECTORY' && (
              <Suspense fallback={null}>
                <AcademiaLandingView profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} onEnterCourses={() => setView('ACADEMIA_COURSES')} onOpenTour={(role) => { setDemoRole(role); setView('ACADEMIA_TOUR'); }} />
              </Suspense>
            )}

            {view === 'SCHOOL_PACKAGE' && (
              <Suspense fallback={null}>
                <SchoolPackageView onNavigate={(v) => setView(v as AppView)} onBack={() => goBack('ACADEMIA_HOME')} />
              </Suspense>
            )}

            {view === 'LANGUAGE_QUEST' && (
              <Suspense fallback={null}>
                <LanguageQuestView user={user} profile={userProfile} onBack={() => goBack('LANGUAGE_ARTS_SCHOOL')} />
              </Suspense>
            )}

            {view === 'EDU_SOCIAL' && (
              <Suspense fallback={null}>
                <EducationSocialView currentUser={user} profile={effectiveProfile || userProfile} eduRole={roleLens ? ({ teacher: 'TEACHER', student: 'STUDENT', parent: 'PARENT' } as const)[roleLens] : undefined} onVisitUser={handleVisitUser} />
              </Suspense>
            )}

            {view === 'ROOM' && currentRoomId && (
              <RoomView roomId={currentRoomId} user={user} onBack={() => goBack(user ? 'FEED' : 'DASHBOARD')} />
            )}

            {view === 'PODCAST_STUDIO' && (
              <PodcastStudio
                selfUid={user?.uid}
                onFinish={async (blob, durationMs) => {
                  if (!user?.uid) return;
                  try { await saveStudioEpisode({ uid: user.uid, blob, title: podcastTitle || 'New Episode', durationMs }); } catch (e) { console.error('[studio] save failed', e); }
                  setMusicInitialTab('PODCASTS'); setView('MUSIC');
                }}
                onClose={() => goBack(user ? 'FEED' : 'DASHBOARD')}
              />
            )}

            {view === 'LIVE_TRANSLATION' && (
              <LiveTranslation onBack={() => goBack(user ? 'FEED' : 'DASHBOARD')} />
            )}

            {view === 'PODCAST_CALLIN' && callinShowId && (
              <PodcastCallIn showId={callinShowId} onClose={() => goBack(user ? 'FEED' : 'DASHBOARD')} />
            )}

            {view === 'PODCAST_LISTEN' && listenShowId && (
              <PodcastListen showId={listenShowId} onClose={() => goBack(user ? 'FEED' : 'DASHBOARD')} />
            )}

            {view === 'READING_QUEST' && (
              <ReadingQuestView onBack={() => goBack('LANGUAGE_ARTS_SCHOOL')} user={user} />
            )}

            {view === 'STUDENT_HOME' && (
              <HomeroomView user={user} profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} />
            )}

            {view === 'VOCA' && (
              <VocaView onBack={() => goBack('ACADEMIA_HOME')} user={user} profile={effectiveProfile || userProfile} />
            )}

            {view === 'HANDWRITING_WORKSHOP' && (
              <HandwritingWorkshopView onBack={() => goBack('LANGUAGE_ARTS_SCHOOL')} user={user} profile={userProfile} />
            )}

            {view === 'SCIENCE_QUEST' && (
              <ScienceQuestView onBack={() => goBack('SCIENCE_SCHOOL')} user={user} />
            )}

            {view === 'HISTORY_QUEST' && (
              <HistoryQuestView onBack={() => goBack('CIVICS_HALL')} user={user} />
            )}

            {view === 'LEARNER_LEDGER' && (
              <LearnerLedgerView onBack={() => goBack('ACADEMIA_HOME')} user={user} />
            )}

            {view === 'TEACHER_TOOLS' && (
              <TeacherToolsView onBack={() => goBack('ACADEMIA_HOME')} user={user} />
            )}

            {view === 'KIDS_LIBRARY' && (
              <KidsLibraryView onBack={() => goBack('LANGUAGE_ARTS_SCHOOL')} />
            )}

            {view === 'PLAJAH_LABS' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-[#00B4D8]/30 border-t-[#00B4D8] rounded-full animate-spin" /></div>}>
                <PlajahLabsView
                  currentUser={userProfile}
                  onNavigate={setView}
                  onVisitUser={handleVisitUser}
                  initialDiscipline={labsDiscipline}
                  onDisciplineConsumed={() => setLabsDiscipline(null)}
                />
              </Suspense>
            )}

            {view === 'HEALTH_FITNESS' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-[#E63946]/30 border-t-[#E63946] rounded-full animate-spin" /></div>}>
                <PlajahHealthFitnessView
                  currentUser={userProfile}
                  initialProducerId={marketFocusProducerId}
                  onOpenVigor={() => { setLiveChannelFocus({ plajahId: 'vigor', number: '8.8' }); setView('LIVE_HUB'); }}
                  onOpenStore={(sellerUid) => { setViewedUserId(sellerUid); setView('STORE'); }}
                  onOpenAdCreator={() => { setView('AD_PACKAGES'); }}
                />
              </Suspense>
            )}

            {view === 'PLAJAH_HOME' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-[#D0BCFF]/30 border-t-[#D0BCFF] rounded-full animate-spin" /></div>}>
                <PlajahHomeView currentUser={userProfile} onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}

            {view === 'ARTICLE_EDITOR' && userProfile && (
              <ArticleEditor 
                article={editingArticle || undefined}
                user={userProfile}
                onSave={(id) => {
                  setEditingArticle(null);
                  setView('ARTICLES');
                }}
                onCancel={() => { setEditingArticle(null); setView('ARTICLES'); }}
              />
            )}

            {view === 'PUBLICATION_PAGE' && publicationPageId && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-[#D0BCFF]/30 border-t-[#D0BCFF] rounded-full animate-spin" /></div>}>
                <PublicationPage
                  key={publicationPageId}
                  publicationId={publicationPageId}
                  design={publicationDesign}
                  currentUser={userProfile}
                  onBack={() => setView('ARTICLES')}
                  onSelectArticle={(a) => { setSelectedArticle(a); setView('ARTICLE_VIEW'); }}
                />
              </Suspense>
            )}

            {view === 'JOURNALIST_DESK' && userProfile && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-[#D0BCFF]/30 border-t-[#D0BCFF] rounded-full animate-spin" /></div>}>
                <JournalistHub
                  user={userProfile}
                  onBack={() => setView('CREATOR_HUB')}
                  onNewArticle={() => { setEditingArticle(null); setView('ARTICLE_EDITOR'); }}
                  onOpenArticle={async (articleId) => {
                    const m = await import('./services/backendService');
                    const a = await m.fetchArticleById(articleId);
                    if (a) { setEditingArticle(a); setView('ARTICLE_EDITOR'); }
                  }}
                  onViewArticle={async (articleId) => {
                    const m = await import('./services/backendService');
                    const a = await m.fetchArticleById(articleId);
                    if (a) { setSelectedArticle(a); setView('ARTICLE_VIEW'); }
                  }}
                />
              </Suspense>
            )}

            {view === 'ARTICLE_VIEW' && selectedArticle && (
              <ArticleView 
                article={selectedArticle}
                currentUser={userProfile}
                onBack={() => setView('ARTICLES')}
                onVisitUser={handleVisitUser}
              />
            )}

            {view === 'BRAND_DASHBOARD' && user && (
              <BrandDashboard
                user={user}
                onBack={() => setView('CREATOR')}
              />
            )}

            {estimateToken && (
              <Suspense fallback={null}>
                <EstimatePublicView token={estimateToken} onClose={() => { setEstimateToken(null); try { window.history.replaceState({}, '', '/'); } catch {} }} />
              </Suspense>
            )}
            {chmsLink && (
              <div className="fixed inset-0 z-[300] bg-black/80 backdrop-blur flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget) setChmsLink(null); }}>
                <div className="w-full max-w-md bg-[#0c0c0f] border border-white/10 rounded-3xl p-6 relative">
                  <button onClick={() => { setChmsLink(null); try { const u = new URL(window.location.href); ['elevateClaim', 'elevateCheckin', 'event', 'label'].forEach(k => u.searchParams.delete(k)); window.history.replaceState({}, '', u.toString()); } catch {} }} className="absolute top-3 right-4 text-white/40 hover:text-white text-xs font-black uppercase tracking-widest">Close</button>
                  {!user ? (
                    <div className="text-center py-6">
                      <p className="text-white font-bold mb-4">Sign in to Plajah to continue.</p>
                      <button onClick={() => loginWithGoogle()} className="px-6 py-3 bg-small-orange text-black rounded-full text-[10px] font-black uppercase tracking-widest">Sign in</button>
                    </div>
                  ) : (
                    <Suspense fallback={null}>
                      {chmsLink.claim && <ChmsClaimCard token={chmsLink.claim} onDone={(orgId) => { setChmsLink(null); setOrgHubInitial({ orgId }); setView('ORG_HUB'); }} />}
                      {chmsLink.checkinOrg && <ChmsCheckinCard orgId={chmsLink.checkinOrg} uid={user.uid} eventKey={chmsLink.eventKey} eventLabel={chmsLink.eventLabel} />}
                    </Suspense>
                  )}
                </div>
              </div>
            )}
            {elevateInviteToken && (
              <Suspense fallback={null}>
                <InviteRedeemView
                  token={elevateInviteToken}
                  signedIn={!!user}
                  onSignIn={() => loginWithGoogle()}
                  onClose={() => { setElevateInviteToken(null); try { const u = new URL(window.location.href); u.searchParams.delete('elevateInvite'); window.history.replaceState({}, '', u.toString()); } catch {} }}
                  onOpenOrg={(orgId) => { setElevateInviteToken(null); setOrgHubInitial({ orgId }); setView('ORG_HUB'); }}
                />
              </Suspense>
            )}
            {elevateGateway && (
              <Suspense fallback={null}>
                <ElevateGateway
                  orgKey={elevateGateway.orgKey}
                  initialMode={elevateGateway.mode}
                  initialMemberNumber={elevateGateway.memberNumber}
                  signedIn={!!user}
                  onClose={closeElevateGateway}
                  onOpenOrg={(orgId) => { closeElevateGateway(); setOrgHubInitial({ orgId, fromElevate: true }); setView('ORG_HUB'); }}
                  onCreate={() => { closeElevateGateway(); setOrgHubInitial({ create: true, fromElevate: true }); setView('ORG_HUB'); }}
                />
              </Suspense>
            )}
            {stageUpload && user && (
              <Suspense fallback={null}>
                <StageAnnouncementUploader orgId={stageUpload.orgId} onClose={closeStageUpload} />
              </Suspense>
            )}
            {view === 'ORG_HUB' && (user || orgHubInitial?.orgId) && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <OrgHub user={user} onBack={() => { const fromElevate = !!orgHubInitial?.fromElevate; setOrgHubInitial(null); if (fromElevate) elevateBrowseRef.current = true; setView(fromElevate ? 'PLAJAH_ELEVATE' : 'CREATOR'); }} initialCreate={orgHubInitial?.create} initialOrgId={orgHubInitial?.orgId} initialGive={orgHubInitial?.give} initialContentHq={orgHubInitial?.contentHq} onVisitUser={(uid) => { setViewedUserId(uid); setView('USER_PROFILE'); }} onOpenVideo={handleSelectItem} onOpenAlbum={handleSelectItem} onOpenLive={setActiveLiveFeed} onOpenChannel={(ownerId, sourceId) => { setLiveChannelFocus({ ownerId, sourceId }); setView('LIVE_HUB' as AppView); }} />
              </Suspense>
            )}

            {view === 'PLAJAH_ELEVATE' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PlajahElevate
                  isSignedIn={!!user}
                  isAdmin={userProfile?.role === 'admin' || user?.email === 'kmoody2003@gmail.com'}
                  onOpenOrg={(orgId) => {
                    if (user || orgId === 'demo-grace-chapel') {
                      setOrgHubInitial({ orgId, fromElevate: true });
                      setView('ORG_HUB');
                    } else {
                      loginWithGoogle();
                    }
                  }}
                  onCreate={() => { if (user) { setOrgHubInitial({ create: true, fromElevate: true }); setView('ORG_HUB'); } else { loginWithGoogle(); } }}
                  onNavigate={(target, params) => handleGlobalNavigate(target as any, params)}
                />
              </Suspense>
            )}

            {view === 'MEDIA_ROUTER' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <VideoRouterConsole onBack={() => setView('TV_STUDIO')} />
              </Suspense>
            )}

            {view === 'PLATFORM_CHANGELOG' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PlatformChangelog
                  onBack={() => setView('HELP_CENTER')}
                  showTechnical={userProfile?.role === 'admin' || user?.email === 'kmoody2003@gmail.com'}
                />
              </Suspense>
            )}

            {view === 'WELCOME_PACKAGE' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <WelcomePackage
                  displayName={user?.displayName || userProfile?.displayName || undefined}
                  onBack={() => handleBackToDashboard()}
                  onNavigate={(v) => handleGlobalNavigate(v)}
                  onContinue={welcomeFirstRun ? () => { setWelcomeFirstRun(false); setShowFirstRunOnboarding(true); } : undefined}
                  onSayHiToNewMembers={user ? () => setShowNewMembersPage(true) : undefined}
                />
              </Suspense>
            )}

            {view === 'TERRA' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <TerraHub onNavigate={handleGlobalNavigate} isAdmin={userProfile?.role === 'admin' || user?.email === 'kmoody2003@gmail.com'} />
              </Suspense>
            )}

            {/* Two law views: TERRA_STATUTES is the full-text Michigan reader (ingested MCL + Constitution,
                shareable section links); TERRA_LAW is the plain-words lookup (live MCL search, eCFR,
                Detroit code) that parcels open with their zoning district. */}
            {view === 'TERRA_STATUTES' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <TerraLawLibrary onBack={() => goBack('TERRA')} />
              </Suspense>
            )}

            {view === 'TERRA_DESK' && (userProfile?.role === 'admin' || user?.email === 'kmoody2003@gmail.com') && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <CivicDesk
                  onBack={() => goBack('TERRA')}
                  onOpenMap={() => setView('TERRA_MAP')}
                  onOpenLaw={(id) => {
                    try { const u = new URL(window.location.href); u.searchParams.set('view', 'law'); u.searchParams.set('law', id); window.history.replaceState(window.history.state, '', u.toString()); } catch { /* URL sync is optional */ }
                    setView('TERRA_STATUTES');
                  }}
                />
              </Suspense>
            )}

            {view === 'TERRA_MAP' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <TerraExplorer
                  onBack={() => goBack('TERRA')}
                  onOpenPassport={(parcelId) => { setTerraPassportTarget({ parcelId }); setView('TERRA_PASSPORT'); }}
                  onOpenStudio={(parcelId) => { setTerraStudioParcel(parcelId); setView('TERRA_STUDIO'); }}
                  onOpenLaws={(t) => { setTerraLawTarget(t); setView('TERRA_LAW'); }}
                />
              </Suspense>
            )}

            {view === 'TERRA_PASSPORT' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PropertyPassport
                  parcelId={terraPassportTarget?.parcelId}
                  listingKey={terraPassportTarget?.listingKey}
                  currentUser={userProfile}
                  onBack={() => goBack('TERRA')}
                />
              </Suspense>
            )}

            {view === 'TERRA_STUDIO' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <ParcelStudio parcelId={terraStudioParcel} currentUser={userProfile} onBack={() => goBack('TERRA')} />
              </Suspense>
            )}

            {view === 'TERRA_SCOUT' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <SiteScout currentUser={userProfile} onBack={() => goBack('TERRA')} />
              </Suspense>
            )}

            {view === 'TERRA_LAW' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <LawLibrary
                  initialQuery={terraLawTarget?.query}
                  zoningDistrict={terraLawTarget?.zoningDistrict}
                  onBack={() => goBack('TERRA')}
                  onOpenStudio={() => { setTerraStudioParcel(terraLawTarget?.parcelId); setView('TERRA_STUDIO'); }}
                />
              </Suspense>
            )}

            {view === 'TERRA_FILM' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <ListingFilm currentUser={userProfile} onBack={() => goBack('TERRA')} onOpenFabula={() => setView('FABULA')} />
              </Suspense>
            )}

            {view === 'TERRA_FEED' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <TerraFeed
                  onBack={() => goBack('TERRA')}
                  onOpenListing={(listingKey) => { setTerraPassportTarget({ listingKey }); setView('TERRA_PASSPORT'); }}
                />
              </Suspense>
            )}

            {view === 'TERRA_LISTINGS' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <div className="h-full flex flex-col bg-transparent text-white">
                  <div className="sticky top-0 z-20 bg-[#0a0a0a]/90 backdrop-blur-2xl border-b border-white/[0.06] px-6 py-4 shrink-0">
                    <div className="max-w-4xl mx-auto flex items-center gap-3">
                      <button onClick={() => setView('TERRA')} className="p-2 rounded-xl bg-white/5 border border-white/10 text-white/50 hover:text-white/90 transition-colors shrink-0" title="Back to Terra">
                        <ChevronLeft size={14} />
                      </button>
                      <div className="w-9 h-9 rounded-xl flex items-center justify-center border" style={{ background: '#5B8DEF20', borderColor: '#5B8DEF40' }}>
                        <Home size={16} style={{ color: '#5B8DEF' }} />
                      </div>
                      <div>
                        <h1 className="text-sm font-black uppercase tracking-widest text-white">Listings</h1>
                        <p className="text-[10px] font-bold" style={{ color: '#5B8DEF' }}>Create · publish · manage — on the open record</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto custom-scrollbar">
                    <div className="max-w-4xl mx-auto px-6 py-6">
                      <TerraListings currentUser={userProfile} onNavigate={handleGlobalNavigate} />
                    </div>
                  </div>
                </div>
              </Suspense>
            )}

            {view === 'PLAJAH_BUSINESS' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PlajahBusinessHub
                  onNavigate={handleGlobalNavigate}
                  currentUser={userProfile}
                  isLoggedIn={!!user}
                />
              </Suspense>
            )}

            {view === 'BIZ_SIM' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <BusinessSimView user={user} profile={userProfile} onBack={() => goBack('BUSINESS_SCHOOL')} onNavigate={handleGlobalNavigate} />
              </Suspense>
            )}

            {view === 'PRAXIS' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PraxisView user={user} profile={userProfile} onBack={() => goBack('BUSINESS_SCHOOL')} onNavigate={handleGlobalNavigate} />
              </Suspense>
            )}

            {view === 'BUSINESS_DASHBOARD' && user && userProfile && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <BusinessDashboard currentUser={userProfile} onNavigate={handleGlobalNavigate} />
              </Suspense>
            )}

            {view === 'AD_PACKAGES' && user && userProfile && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <AdPackageManager currentUser={userProfile} />
              </Suspense>
            )}

            {view === 'VIDEO_MANAGER' && user && (
              <VideoManager 
                user={user}
                onBack={() => goBack('CREATOR')}
                seedFile={reelloUploadSeed}
                onSeedConsumed={() => setReelloUploadSeed(null)}
              />
            )}

            {view === 'SANCTUARY_HUB' && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <SanctuaryHubView
                  onBack={() => goBack('DASHBOARD')}
                  onVisitProfile={(uid) => { setViewedUserId(uid); setView('SANCTUARY'); }}
                  onOpenDemo={() => { setViewedUserId(DEMO_SANCTUARY_ID); setView('SANCTUARY'); }}
                  currentUserId={user?.uid}
                  currentUserProfile={userProfile ?? undefined}
                />
              </Suspense>
            )}

            {/* All sanctuary views — including the demo — render the redesigned SanctuaryView
                (Home | Vault | Manage). The old SanctuaryDemoView (unchanged in the redesign wave)
                is retired so the new Membership Home is what everyone actually sees. */}
            {view === 'SANCTUARY' && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <SanctuaryView
                  creatorId={viewedUserId || user?.uid || ''}
                  currentUserProfile={userProfile ?? undefined}
                  isOwnProfile={!viewedUserId || viewedUserId === user?.uid}
                  onBack={() => setView('SANCTUARY_HUB')}
                  onCreatePitchDeck={(deck) => { setPitchDeckInitialDeck(deck); setView('PITCH_DECK_STUDIO'); }}
                />
              </Suspense>
            )}

            {view === 'STORE_HUB' && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <StoreHubView
                  onBack={() => setView('DASHBOARD')}
                  onVisitStore={(uid) => { setViewedUserId(uid); setView('STORE'); }}
                  currentUserId={user?.uid}
                />
              </Suspense>
            )}

            {view === 'STORE' && viewedUserId === DEMO_STORE_ID && (
              <Suspense fallback={null}>
              <StoreDemoView
                onBack={() => setView('STORE_HUB')}
                onCreate={() => { if (user) { setViewedUserId(user.uid); setView('STORE'); } else loginWithGoogle(); }}
              />
              </Suspense>
            )}
            {view === 'STORE' && viewedUserId !== DEMO_STORE_ID && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <StorePageView
                  onBack={() => setView('STORE_HUB')}
                  onGarageSale={() => setView('GARAGE_SALE')}
                  sellerId={viewedUserId ?? undefined}
                />
              </Suspense>
            )}

            {view === 'GARAGE_SALE' && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <GarageSaleView
                  onBack={() => setView('STORE')}
                  currentUserId={user?.uid}
                  currentUserName={user?.displayName ?? undefined}
                  currentUserPhoto={user?.photoURL ?? undefined}
                />
              </Suspense>
            )}

            {view === 'BUSINESS_PUBLIC' && selectedBusinessPage && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <BusinessPublicPage
                  business={selectedBusinessPage}
                  onBack={() => setView('DASHBOARD')}
                  currentUserId={user?.uid}
                  currentUserName={user?.displayName ?? undefined}
                  onCreatePitchDeck={(deck) => { setPitchDeckInitialDeck(deck); setView('PITCH_DECK_STUDIO'); }}
                />
              </Suspense>
            )}

            {view === 'BRAND_PUBLIC' && selectedBrandPage && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <BrandPublicPage
                  brand={selectedBrandPage}
                  onBack={() => setView('DASHBOARD')}
                />
              </Suspense>
            )}

            {view === 'DASHBOARD' && (
              <div className="relative flex flex-col lg:flex-row w-full h-full">
                {/* Ambient brand glow behind the panorama wall (replaces the Earth globe hero). */}
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[70vh] overflow-hidden" style={{ zIndex: 0 }} aria-hidden="true">
                  <div className="absolute inset-0" style={{ background: 'radial-gradient(60% 40% at 18% 0%, rgba(107,0,153,0.28), transparent 70%), radial-gradient(50% 35% at 85% 8%, rgba(212,0,85,0.16), transparent 70%)' }} />
                  <div className="absolute inset-0" style={{ background: 'linear-gradient(to bottom, transparent 40%, var(--bg-color, #020202) 96%)' }} />
                </div>
                <div className="relative z-10 flex-1 p-6 lg:p-12 max-w-[1440px] mx-auto w-full">
                  {/* ── Panorama wall + issue line + live ticker (the "Front Row" hero) ── */}
                  <Suspense fallback={null}>
                  <GlobalArchiveHero
                    albums={albums}
                    liveFeeds={dashLiveFeeds}
                    liveCount={liveCount}
                    onSelectItem={handleSelectItem}
                    onOpenCreator={() => { setEditingAlbum(null); setShowCreator(true); }}
                    onNavigate={(v) => setView(v as any)}
                    isPublicView={isPublicView}
                  />
                  {/* ── Premiere rails — Plajah Horror Classics Carousel + per-service new releases + Lorea classics ── */}
                  <ArchiveRails
                    albums={albums}
                    onSelectItem={handleSelectItem}
                    onOpenBooks={() => setView('BOOKS' as any)}
                    onOpenHalloween={() => setView('MOVIES_TV' as any)}
                  />
                  </Suspense>
                  {/* Floating tab dock — wayfinding once the real tab row scrolls above the viewport */}
                  {showTabDock && (
                    <div className="fixed top-3 inset-x-0 z-[90] flex justify-center px-3 pointer-events-none animate-in fade-in slide-in-from-top-2 duration-300">
                      <div className="pointer-events-auto max-w-full">
                        <ArchiveTabRow compact active={archiveTab} onSelect={handleArchiveTabSelect} liveCount={liveCount} />
                      </div>
                    </div>
                  )}
                  <header className="mb-12 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-8">
                    <div className="min-w-0 flex-1">
                      <div className="grid gap-6 xl:grid-cols-[minmax(0,672px)_minmax(360px,1fr)] xl:items-start">
                        <div>
                      {/* Intro copy — centered in its own frosted panel for symmetry (was loose,
                          left-ragged text that read as sloppy). */}
                      <div className="mx-auto lg:mx-0 max-w-2xl mb-6 rounded-3xl bg-white/[0.04] border border-white/10 backdrop-blur-md px-6 py-5 sm:px-8 sm:py-6 text-center space-y-3 shadow-[0_10px_40px_-20px_rgba(0,0,0,0.6)]">
                        <p className="text-white/75 text-[13px] sm:text-[15px] leading-relaxed text-balance">Plajah is <span className="text-small-orange font-semibold">one connected world for everyone who creates</span> — stream music, film and books and meet the people who made them, then keep building: learn in <span className="text-white font-semibold">Academia</span>, gather in <span className="text-white font-semibold">Elevate</span>, sell in <span className="text-white font-semibold">Business</span>, and preserve culture in our <span className="text-white font-semibold">Museums</span>.</p>
                        <p className="text-white/55 text-[13px] sm:text-[15px] leading-relaxed text-balance">It all lives in one place, built on a single promise to every creator — <span className="text-small-orange font-semibold">Provide, Protect &amp; Prosper</span>. There is nothing else like it on the web.</p>
                        <p className="text-white/35 text-[10px] sm:text-[11px] font-black tracking-[0.25em] uppercase pt-1">Provide · Protect · Prosper</p>
                      </div>
                      {/* The pulsing "Creators Upload Here" CTA now lives in the hero masthead. */}
                      <Suspense fallback={null}>
                        <PlajahPlusBanner className="mb-8 max-w-2xl" />
                      </Suspense>

                      {/* ── World Cup 2026 Archive Banner (temporary — expires July 29 2026) ── */}
                      {!wcMobileBannerDismissed && Date.now() < 1753747200000 && (
                        <div
                          className="relative flex items-center gap-5 px-6 py-5 rounded-[1.5rem] mb-8 max-w-2xl overflow-hidden cursor-pointer group hover:scale-[1.01] transition-transform"
                          style={{ background: 'linear-gradient(100deg, #003d00 0%, #005a00 35%, #b35c00 75%, #ff8c00 100%)', border: '1px solid rgba(255,255,255,0.12)' }}
                          onClick={() => setView('PLAJAH_SPORTS' as any)}
                        >
                          {/* Subtle flag-stripe overlay */}
                          <div className="absolute inset-0 opacity-10" style={{ backgroundImage: 'repeating-linear-gradient(90deg, transparent, transparent 40px, rgba(255,255,255,0.3) 40px, rgba(255,255,255,0.3) 41px)' }} />
                          <span className="text-4xl select-none shrink-0 drop-shadow-lg">⚽</span>
                          <div className="flex-1 min-w-0 relative z-10">
                            <p className="text-[9px] font-black uppercase tracking-[0.4em] text-white/60 mb-0.5">FIFA World Cup 2026</p>
                            <h3 className="text-xl font-black uppercase tracking-tight text-white leading-none">Step into the World Cup</h3>
                            <p className="text-xs text-white/50 mt-1">Live scores · Fan clubs · National anthems · 48 nations</p>
                          </div>
                          <div className="relative z-10 flex items-center gap-3 shrink-0">
                            <button
                              onClick={e => { e.stopPropagation(); setView('PLAJAH_SPORTS' as any); }}
                              className="px-5 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest bg-white text-black hover:bg-small-orange hover:text-white transition-colors shadow-lg"
                            >
                              Explore →
                            </button>
                            <button
                              onClick={e => { e.stopPropagation(); localStorage.setItem('wc26_mobile_banner_dismissed', '1'); setWcMobileBannerDismissed(true); }}
                              className="w-8 h-8 rounded-full bg-black/30 flex items-center justify-center text-white/40 hover:text-white transition-colors text-sm"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      )}
                        </div>
                        <LiveHubShowcase
                          feeds={dashLiveFeeds as LiveFeed[]}
                          onOpenHub={() => setView('LIVE_HUB')}
                          onWatch={(feed) => window.dispatchEvent(new CustomEvent('OPEN_LIVE_FEED', { detail: { feed } }))}
                        />
                      </div>

                      {/* Sentinel for the floating dock, then the upgraded tab row
                          (honest doors ↗ · service colors · live count). Same 12 tabs,
                          same navigate-vs-filter semantics as before. */}
                      <div ref={archiveTabsSentinelRef} aria-hidden="true" />
                      <div className="mt-8">
                        <ArchiveTabRow active={archiveTab} onSelect={handleArchiveTabSelect} liveCount={liveCount} />
                      </div>
                      {archiveTab === 'MUSIC' && (
                        <div className="flex items-center gap-6 mt-4 overflow-x-auto no-scrollbar pb-2 border-b border-white/10">
                          {(['NEW', 'FOR_YOU', 'ARTISTS', 'ALBUMS', 'GENRES', 'VAULT', 'PODCASTS', 'AUDIO_BOOKS', 'MY_LIBRARY', 'PLAYLISTS'] as const).map(tab => (
                            <button
                              key={tab}
                              onClick={() => { setMusicInitialTab(tab); setView('MUSIC'); }}
                              className="text-xs font-black uppercase tracking-[0.3em] whitespace-nowrap transition-all pb-2 border-b-2 text-white/30 border-transparent hover:text-white/60 hover:border-white/30"
                            >
                              {tab === 'VAULT' ? 'The Vault' : tab.replace('_', ' ')}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-4 items-center">
                      <div className="flex items-center gap-3 bg-white/5 px-6 py-3 rounded-full border border-white/10">
                        <Palette size={14} className="text-small-orange" />
                        <select
                          value={sortConfig.key}
                          onChange={(e) => setSortConfig({ ...sortConfig, key: e.target.value as any })}
                          className="bg-transparent text-[10px] font-black uppercase tracking-widest text-white outline-none cursor-pointer"
                        >
                          <option value="createdAt" className="bg-[#0a0a0a]">Date Created</option>
                          <option value="title" className="bg-[#0a0a0a]">Alphabetical</option>
                          <option value="genre" className="bg-[#0a0a0a]">Genre</option>
                          <option value="artist" className="bg-[#0a0a0a]">Artist</option>
                        </select>
                      </div>
                      {!isPublicView && (
                        <div className="lg:hidden flex gap-4">
                          <button onClick={() => setView('FEED')} className="p-5 bg-white/5 rounded-2xl text-primary"><Rss size={20} /></button>
                          <button onClick={() => setView('SEARCH')} className="p-5 bg-white/5 rounded-2xl text-primary"><Search size={20} /></button>
                          <button onClick={() => { setEditingAlbum(null); setShowCreator(true); }} className="flex-1 flex items-center justify-center gap-3 py-5 bg-white text-black rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl">
                            <Plus size={18} /> New
                          </button>
                        </div>
                      )}
                    </div>
                  </header>

                  <div className={`grid gap-12 ${theme === 'BIG_SCREEN' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'}`}>
                    {archiveTab === 'MY_ARCHIVE' ? (
                      <div className="col-span-full">
                        {userProfile ? (
                          <MyLibraryView profile={userProfile} onUpdate={setUserProfile} onSelectAlbum={handleSelectItem} />
                        ) : (
                          <div className="py-40 text-center flex flex-col items-center gap-6 opacity-40">
                            <Layers size={48} className="mb-4" />
                            <p className="text-xs font-black uppercase tracking-widest">Sign in to access your personal archive</p>
                            <button onClick={() => loginWithGoogle()} className="px-8 py-3 bg-white text-black rounded-full text-[10px] font-black uppercase tracking-widest">Sign In</button>
                          </div>
                        )}
                      </div>
                    ) : (
                      sortedItems.map((album) => (
                        <ArchiveItemCard 
                          key={album.id}
                          album={album}
                          theme={theme}
                          user={user}
                          copiedId={copiedId}
                          handleSelectItem={handleSelectItem}
                          handleShareAlbum={handleShareAlbum}
                          handleDeleteAlbum={(id) => setShowDeleteConfirm(id)}
                          handlePurchase={handlePurchase}
                        />
                      ))
                    )}
                    {archiveTab !== 'MY_ARCHIVE' && sortedItems.length === 0 && (
                      <div className="col-span-full py-40 text-center flex flex-col items-center gap-6">
                         <div className="w-20 h-20 bg-white/5 rounded-[1.5rem] flex items-center justify-center border border-white/5">
                            <Play fill="white" size={32} className="ml-1 text-white/10" />
                         </div>
                         <p className="text-small-orange uppercase font-black tracking-[0.4em]">No {archiveTab.toLowerCase()} deployments found.</p>
                         <button onClick={() => { setEditingAlbum(null); setShowCreator(true); }} className="px-8 py-3 bg-white/5 border border-white/10 rounded-full text-[10px] font-black uppercase tracking-widest hover:bg-white/10 transition-all">Start Your First Deployment</button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            {view === 'VIDEOS' && !getPlatformInfo().isTV && <VideoTab profile={userProfile} isOwner={false} onSelectVideo={handleSelectItem} currentUser={userProfile} onVisitUser={handleVisitUser} initialPlaylistId={videoPlaylistInitialId} onPlaylistOpened={() => setVideoPlaylistInitialId(undefined)} onSetQueue={setVideoQueue} />}
            {view === 'ADMIN_AD_DASHBOARD' && (userProfile?.role === 'admin' || userProfile?.role === 'staff') && (
              <AdminAdDashboard onBack={() => setView('DASHBOARD')} />
            )}
            {view === 'PARTNER_DASHBOARD' && (userProfile?.accountType === 'PARTNER' || userProfile?.role === 'admin' || userProfile?.role === 'staff') && userProfile && (
              <PartnerDashboard profile={userProfile} onBack={() => setView('DASHBOARD')} />
            )}

            {view === 'CREATOR_PAYMENTS' && userProfile && (
              <CreatorPaymentDashboard currentUser={userProfile} />
            )}

            {view === 'CAREER_IMPORT' && user && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <CareerImportStudio onBack={() => setView('ARTIST_MANAGER')} />
              </Suspense>
            )}
            {view === 'MELOS' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <MelosWorkspace
                  currentUser={userProfile}
                  initialProductionId={melosProductionId || undefined}
                  onBack={() => { setMelosProductionId(null); setView('MUSIC'); }}
                />
              </Suspense>
            )}

            {view === 'ARTIST_MANAGER' && user && userProfile && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <ChoraArtistManager
                  currentUser={userProfile}
                  onOpenChoraStudio={() => setView('MELOS')}
                  onOpenFabulaFilm={() => setView('FABULA')}
                  onOpenWritersDesk={() => setView('BOOKS')}
                />
              </Suspense>
            )}


            {/* On a TV the top-level surfaces ARE the navigation — see TvTopTabs for why a
                sidebar is the wrong shape for a remote.
                ORDER MATTERS: every TV screen must render AFTER this block. The screens are
                h-full, so anything rendered above the bar takes the whole viewport and pushes the
                bar off the top — which is exactly what happened to Reello.

                LINEUP vs CLASSIC: TvSpine (component name; the shipped feature is "Lineup" —
                see that component's own doc comment) is a drop-in replacement for TvTopTabs —
                identical props, identical shell-focus contract (useTvShellFocus) — so this is
                the only place the two shells differ. Gated behind useTvLineup, default OFF: see
                that hook for why a nav change on someone's only physical TV, unverified on real
                hardware, ships opt-in rather than on. */}
            {getPlatformInfo().isTV && (
              tvLineup.enabled ? (
                <TvSpine
                  activeView={view}
                  onSelect={(v) => setView(v as AppView)}
                  focused={tvTabsFocused}
                  onExitDown={() => setShellFocus(false)}
                  onOpenSpeakers={tvSpeakersSupported ? openTvSpeakers : undefined}
                  onOpenAmbient={openTvAmbient}
                  onOpenSearch={() => { setShellFocus(false); setView('TV_SEARCH' as AppView); }}
                  onOpenNowPlaying={() => {
                    setShellFocus(false);
                    if (audioSource === 'RADIO') { setView('RADIO' as AppView); return; }
                    if (currentAlbum) { handleSelectItem(currentAlbum); return; }
                    setView('PLAYER' as AppView);
                  }}
                  // A typed channel number that isn't one of the static rows (1/2/3/90) —
                  // hand it to Live Hub's existing deep-link so the REAL channel list (live
                  // data LiveTvPlus already owns) resolves it, rather than Spine guessing.
                  onTuneChannel={(num) => { setLiveChannelFocus({ number: num }); setView('LIVE_HUB' as AppView); }}
                />
              ) : (
                <TvTopTabs
                  activeView={view}
                  onSelect={(v) => setView(v as AppView)}
                  focused={tvTabsFocused}
                  onExitDown={() => setShellFocus(false)}
                  onOpenSpeakers={tvSpeakersSupported ? openTvSpeakers : undefined}
                  onOpenAmbient={openTvAmbient}
                  onOpenSearch={() => { setShellFocus(false); setView('TV_SEARCH' as AppView); }}
                  onOpenNowPlaying={() => {
                    setShellFocus(false);
                    // Go back to the SOURCE that is playing, not a generic player: an album
                    // returns to its album screen, radio to Radio. Landing somewhere that isn't
                    // what you're hearing is disorienting on a TV, where there is no address bar
                    // to tell you where you are.
                    if (audioSource === 'RADIO') { setView('RADIO' as AppView); return; }
                    if (currentAlbum) { handleSelectItem(currentAlbum); return; }
                    setView('PLAYER' as AppView);
                  }}
                />
              )
            )}

            {/* Reello on a television is its own screen, modelled on the YouTube TV app —
                landscape rows, a fixed destination rail, and selection going straight to
                fullscreen playback. VideoTab is a pointer-and-scroll surface and does not
                survive a D-pad.
                The paddingLeft wrapper is the ONLY change Spine makes to this screen: it flows
                normally below the (now fixed, not sticky) rail, same as it always flowed below
                the sticky top bar — it just needs to know not to run underneath the rail's width.
                Nothing about ReelloTvView's own D-pad logic changes. */}
            {view === 'VIDEOS' && getPlatformInfo().isTV && (
              <div style={tvSpineInset ? { paddingLeft: tvSpineInset, transition: 'padding-left 220ms ease' } : undefined}>
                <Suspense fallback={null}>
                  <ReelloTvView
                    userProfile={userProfile}
                    onSelectVideo={handleSelectItem}
                    onVisitChannel={(p) => handleVisitUser(p.uid)}
                  />
                </Suspense>
              </div>
            )}

            {/* Global TV search — reachable from the top bar's Search chip. handleSelectItem is the
                universal router (album→player, film→MOVIE_UX, video→player), so all three catalogues
                open exactly where their own home screens would send them. */}
            {view === 'TV_SEARCH' && getPlatformInfo().isTV && (
              <div style={tvSpineInset ? { paddingLeft: tvSpineInset, transition: 'padding-left 220ms ease' } : undefined}>
                <Suspense fallback={null}>
                  <TvSearchView
                    onBack={() => setView('MOVIES_TV' as AppView)}
                    onSelectAlbum={handleSelectItem}
                    onSelectMovie={handleSelectItem}
                    onSelectVideo={handleSelectItem}
                  />
                </Suspense>
              </div>
            )}

            {/* Profile on a TV is the short settings list, not the full desktop surface. */}
            {getPlatformInfo().isTV && view === 'USER_PROFILE' && (
              <Suspense fallback={null}>
                <TvSettingsView
                  railInset={tvSpineInset}
                  tvLineupEnabled={tvLineup.enabled}
                  onSetTvLineupEnabled={tvLineup.setEnabled}
                  userProfile={userProfile}
                  subscriptionLabel={(userProfile as any)?.subscriptionTier || 'Free'}
                  onSignOut={() => { try { logout(); } catch { /* ignore */ } }}
                  onSwitchAccount={() => { try { logout(); } catch { /* ignore */ } }}
                  onOpenPurchases={() => setView('CREATOR_PAYMENTS' as AppView)}
                />
              </Suspense>
            )}

            {/* Lean-back slideshow. The context already starts one after twenty seconds of
                uninterrupted TV playback; until now nothing on television drew it. Mounted
                outside the view switch because it belongs to playback, not to whichever screen
                the viewer happens to have left open. */}
            {getPlatformInfo().isTV && (
              <Suspense fallback={null}><TvSlideshowSurface /></Suspense>
            )}

            {/* Fullscreen FX Stage — the audio-reactive visualizer surface opened from the Chora album screen.
                A fullscreen takeover with synced lyrics + transport; mounts and renders whenever isTvFxActive. */}
            <Suspense fallback={null}><TvFxSurface /></Suspense>

            {/* The persistent TV transport — always at the bottom once something is playing, so the
                viewer never loses pause/play wherever they browse. Suppressed on the Chora album
                screen (it draws its own bottom transport) and during the slideshow (its own controls),
                so there is never a second transport on screen — the bar handles that itself, but we
                also tell it when the album view owns the screen. */}
            {getPlatformInfo().isTV && (
              <Suspense fallback={null}>
                <TvNowPlayingBar albumViewActive={view === 'PLAYER' || view === 'PREVIEW'} />
              </Suspense>
            )}

            {/* "Play on" — speakers and Google Home speaker groups via native Cast routes. Stays
                mounted while closed: it also feeds the player into the cast sync, which must keep
                running after the sheet closes. */}
            {tvSpeakersSupported && (
              <Suspense fallback={null}>
                <TvSpeakerPicker open={tvSpeakersOpen} onClose={() => setTvSpeakersOpen(false)} />
              </Suspense>
            )}

            {getPlatformInfo().isTV && getPlatformInfo().isNative && (
              <Suspense fallback={null}><MatterPlaybackReporter /></Suspense>
            )}

            {getPlatformInfo().isTV && tvAmbientOpen && (
              <Suspense fallback={null}><TvAmbientScreen onClose={closeTvAmbient} /></Suspense>
            )}

            {/* A view we deliberately don't run on TV — say so, and say where it does live. */}
            {tvBlocked && (
              <TvUnavailableNotice
                feature={tvBlocked.feature}
                title={tvBlocked.title}
                onBack={() => setView('DASHBOARD')}
              />
            )}

            {view === 'PLAJAH_STUDIO' && user && userProfile && !tvBlocked && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <MarketingKit scope={{ kind: 'CREATOR', id: user.uid, name: userProfile.displayName }} currentUser={userProfile} />
              </Suspense>
            )}

            {view === 'FABULA' && user && !tvBlocked && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                {/* Fabula opens on the editor; Film Production is a tab inside it. */}
                <Fabula
                  currentUser={userProfile}
                  onOpenChoraManager={() => setView('ARTIST_MANAGER')}
                  onOpenWritersDesk={() => setView('BOOKS')}
                />
              </Suspense>
            )}

            {view === 'ARTIST_BOARDS' && user && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <ArtistBoards onBack={() => setView('ARTIST_MANAGER')} />
              </Suspense>
            )}

            {view === 'EVENT_PRODUCTION_STUDIO' && user && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <EventProductionStudio
                  onBack={() => setView('ARTIST_MANAGER')}
                  onOpenTicketDesigner={() => setView('TICKET_DESIGNER')}
                  onOpenBoards={() => setView('ARTIST_BOARDS')}
                />
              </Suspense>
            )}

            {view === 'TICKET_DESIGNER' && user && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <TicketDesigner onBack={() => setView('EVENT_DASHBOARD')} />
              </Suspense>
            )}

            {view === 'EVENTS' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <EventsHome
                  currentUser={userProfile ? { uid: userProfile.uid, displayName: userProfile.displayName } : null}
                  onCreate={opts => { setEviteCtx({ plateId: opts?.plateId, host: opts?.host }); setView('EVITE_STUDIO'); }}
                  onManage={id => { setEviteCtx({ editId: id }); setView('EVITE_STUDIO'); }}
                  onOpenEvent={id => { setSelectedEventId(id); setView('EVENT_DETAIL'); }}
                  onCreateTicketed={() => (userProfile ? setView('EVENT_CREATE') : loginWithGoogle())}
                  onOpenTicketing={() => (userProfile ? setView('EVENT_DASHBOARD') : loginWithGoogle())}
                  onOpenProduction={() => (user ? setView('EVENT_PRODUCTION_STUDIO') : loginWithGoogle())}
                  onSignIn={() => loginWithGoogle()}
                />
              </Suspense>
            )}

            {view === 'EVITE_STUDIO' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <EviteStudio
                  key={`${eviteCtx?.editId || 'new'}-${eviteCtx?.plateId || ''}`}
                  currentUser={userProfile ? { uid: userProfile.uid, displayName: userProfile.displayName, photoURL: (userProfile as any).photoURL } : null}
                  editId={eviteCtx?.editId}
                  initialPlate={eviteCtx?.plateId}
                  host={eviteCtx?.host}
                  onBack={() => setView('EVENTS')}
                  onSignIn={() => loginWithGoogle()}
                  onOpenProduction={() => setView('EVENT_PRODUCTION_STUDIO')}
                  onOpenTicketing={id => { if (id) { setSelectedEventId(id); setView('EVENT_DETAIL'); } else setView('EVENT_DASHBOARD'); }}
                />
              </Suspense>
            )}

            {view === 'BACK_SHOW' && backShowId && (
              <BackShowPage id={backShowId} signedIn={!!userProfile} onSignIn={loginWithGoogle} />
            )}
            {view === 'EVENT_DETAIL' && selectedEventId && (
              <EventLandingPage
                eventId={selectedEventId}
                currentUser={userProfile}
                onBack={() => setView('EVENTS')}
                onSignIn={() => loginWithGoogle()}
                onOpenPhotoPool={poolId => {
                  setSelectedPoolId(poolId);
                  setView('EVENT_PHOTO_POOL');
                }}
              />
            )}

            {view === 'EVENT_CREATE' && userProfile && (
              <EventCreationWizard currentUser={userProfile} onSaved={id => { setSelectedEventId(id); setView('EVENT_DETAIL'); }} onBack={() => setView('EVENT_DASHBOARD')} />
            )}

            {view === 'EVENT_DASHBOARD' && userProfile && (
              <EventTicketingDashboard
                currentUser={userProfile}
                onCreateEvent={() => setView('EVENT_CREATE')}
                onEditEvent={id => { setSelectedEventId(id); setView('EVENT_CREATE'); }}
                onViewEvent={id => { setSelectedEventId(id); setView('EVENT_DETAIL'); }}
                onLaunchKiosk={id => { setKioskEventId(id); setView('EVENT_KIOSK'); }}
                onLaunchScanner={id => { setScannerEventId(id); setView('EVENT_DASHBOARD'); }}
                onOpenPhotoPool={poolId => {
                  setSelectedPoolId(poolId);
                  setView('EVENT_PHOTO_POOL');
                }}
              />
            )}

            {view === 'RELEASE_ANALYTICS' && releaseAnalyticsId && (
              <Suspense fallback={<div className="fixed inset-0 bg-[#06040A]" />}>
                <ReleaseAnalyticsView albumId={releaseAnalyticsId} onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}

            {view === 'MY_TICKETS' && selectedTicketId && userProfile && (
              <TicketView
                ticketId={selectedTicketId}
                currentUser={userProfile}
                onBack={() => setView('DASHBOARD')}
                onOpenPhotoPool={poolId => {
                  setSelectedPoolId(poolId);
                  setView('EVENT_PHOTO_POOL');
                }}
              />
            )}

            {view === 'EVENT_KIOSK' && kioskEventId && userProfile && (
              <KioskMode eventId={kioskEventId} eventTitle="Live Event" creatorUid={userProfile.uid} currentUser={userProfile} onExit={() => { setKioskEventId(null); setView('EVENT_DASHBOARD'); }} />
            )}

            {scannerEventId && (
              <TicketScanner eventId={scannerEventId} onBack={() => setScannerEventId(null)} />
            )}
            {view === 'HELP_CENTER' && (
              <HelpCenter onBack={() => setView('DASHBOARD')} onOpenChangelog={() => setView('PLATFORM_CHANGELOG')} />
            )}
            {view === 'ADMIN_DASHBOARD' && (userProfile?.role === 'admin' || userProfile?.role === 'staff') && (
              <AdminDashboard 
                onBack={() => setView('DASHBOARD')} 
                onReadBook={(book) => {
                  setSelectedBook(book);
                  setView('BOOK_READER');
                }}
                currentUser={userProfile}
              />
            )}
            {/* Chora on a television is a separate screen, not the web view with things hidden.
                It declares its own D-pad model (see hooks/useTvGrid) instead of relying on
                geometric inference, which is what made the adapted version unpredictable.
                Album playback still uses the existing TV album/player layout. */}
            {view === 'MUSIC' && getPlatformInfo().isTV && (
              <div style={tvSpineInset ? { paddingLeft: tvSpineInset, transition: 'padding-left 220ms ease' } : undefined}>
                <Suspense fallback={<div className="h-full grid place-items-center text-white/30 text-xs font-black uppercase tracking-[0.3em]">Loading Chora…</div>}>
                  <ChoraTvView
                    userProfile={userProfile}
                    onSelectAlbum={handleSelectItem}
                    onOpenSection={() => { /* sections render in-place; nothing to route yet */ }}
                    onOpenPlus={() => setView('SANCTUARY_HUB' as AppView)}
                  />
                </Suspense>
              </div>
            )}

            {view === 'MUSIC' && !getPlatformInfo().isTV && (
              <MusicView
                onBack={() => setView('DASHBOARD')}
                onSelectAlbum={handleSelectItem}
                onVisitUser={(uid) => handleVisitArtist(uid)}
                userProfile={userProfile}
                initialTab={musicInitialTab}
                onUploadMusic={() => setShowCreator(true)}
                onNavigate={(v) => setView(v as any)}
              />
            )}
            {view === 'BOOKS' && (
              <div className="bg-transparent min-h-screen">
                <BookTab
                  onSelectBook={(b) => {
                    setSelectedAlbum(null);
                    setSelectedVideo(null);
                    setSelectedGame(null);
                    setSelectedBook(b);
                    setView('BOOK_READER');
                  }}
                  onVisitUser={(uid, tab) => handleVisitUser(uid, tab as any)}
                  onCreateBook={() => setView('BOOK_STUDIO')}
                  onCreateScript={() => { setSelectedScriptId(undefined); setView('SCRIPT_STUDIO'); }}
                />
              </div>
            )}
            {view === 'BOOK_STUDIO' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading studio…</div>}>
                <BookAuthoringStudio onBack={() => setView('BOOKS')} />
              </Suspense>
            )}
            {view === 'COMIC_MUSEUM' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading museum…</div>}>
                <ComicMangaMuseum
                  onBack={() => setView('BOOKS')}
                  onSelectBook={(b) => { setSelectedBook(b); setView('BOOK_READER'); }}
                />
              </Suspense>
            )}
            {view === 'LICENSE_REQUESTS' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading requests…</div>}>
                <LicenseRequestsInbox onBack={() => setView('CREATOR')} onOpenFilm={() => setView('FABULA' as AppView)} />
              </Suspense>
            )}
            {view === 'AUDIUS_ARTIST' && audiusArtist && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading artist…</div>}>
                <AudiusArtistPage
                  artist={audiusArtist}
                  onBack={() => setView('MUSIC')}
                  onSelectAlbum={async (album) => {
                    const tracks = await fetchAudiusPlaylistTracks(album.id).catch(() => []);
                    setSelectedVideo(null); setSelectedBook(null);
                    setSelectedAlbum(audiusAlbumToNativeAlbum(album, tracks, audiusArtist));
                    setView('PLAYER');
                  }}
                />
              </Suspense>
            )}

            {/* ── Chora Artist Page — music-centric artist profile ── */}
            {view === 'CHORA_ARTIST' && choraArtistId && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading artist…</div>}>
                <ChoraArtistPage
                  artistId={choraArtistId}
                  onBack={() => setView('MUSIC')}
                  onSelectAlbum={handleSelectItem}
                  onVisitProfile={handleVisitUser}
                  onPlayTrack={(track, album) => handleSelectItem(album)}
                />
              </Suspense>
            )}

            {/* ── Personal Artist Page — enriched external artist profile ── */}
            {view === 'PERSONAL_ARTIST' && personalArtistName && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading artist…</div>}>
                <PersonalArtistPage
                  artistName={personalArtistName}
                  lockerTracks={albums.flatMap(a => (a.tracks || []).filter(t => t.artist?.toLowerCase() === personalArtistName?.toLowerCase()))}
                  onBack={() => setView('MUSIC')}
                  onPlayTrack={(track) => {
                    const parentAlbum = albums.find(a => (a.tracks || []).some(t => t.id === track.id));
                    if (parentAlbum) {
                      setSelectedAlbum(parentAlbum);
                      setView('PLAYER');
                    }
                  }}
                />
              </Suspense>
            )}
            {view === 'SCRIPT_STUDIO' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Opening your screenplay…</div>}>
                <ScreenplayToTela
                  scriptId={selectedScriptId}
                  onBack={() => { setSelectedScriptId(undefined); setView('BOOKS'); }}
                  onOpened={id => setSelectedScriptId(id)}
                />
              </Suspense>
            )}

            {/* ── AudioBook Studio (MAI Voice 2 + MAI Transcribe 1.5) ── */}
            {view === 'AUDIO_BOOK_STUDIO' && selectedBook && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading Audio Studio…</div>}>
                <AudioBookStudio book={selectedBook} onBack={() => setView('BOOKS')} user={user} />
              </Suspense>
            )}

            {/* ── History Moments ── */}
            {view === 'CHORA_HISTORY' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <HistoryMomentsView category="MUSIC" onBack={() => setView('MUSIC')} user={user} />
              </Suspense>
            )}
            {view === 'TALEO_HISTORY' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <HistoryMomentsView category="FILM_TV" onBack={() => setView('MOVIES_TV')} user={user} />
              </Suspense>
            )}

            {/* ── Music Theory Studio ── */}
            {view === 'MUSIC_THEORY' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <MusicTheoryStudio onBack={() => setView('MUSIC')} user={user} />
              </Suspense>
            )}

            {/* ── Chora Conservatory — music museum + history ── */}
            {view === 'CHORA_CONSERVATORY' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <ChoraConservatory onBack={() => setView('MUSIC')} onNavigate={v => setView(v as any)} />
              </Suspense>
            )}

            {/* ── Film & TV School ── */}
            {view === 'FILM_SCHOOL' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <FilmSchoolView onBack={() => setView('MOVIES_TV')} user={user} />
              </Suspense>
            )}

            {/* ── Math Classroom (BETA) ── */}
            {view === 'MATH_CLASSROOM' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <MathClassroom onBack={() => goBack('MATH_SCHOOL')} user={user} />
              </Suspense>
            )}
            {view === 'STUDENT_ASSIGNMENT' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <StudentAssignmentView onBack={() => setView('ACADEMIA_HOME')} user={user} worksheetId={new URLSearchParams(window.location.search).get('id') || undefined} />
              </Suspense>
            )}
            {view === 'STUDENT_LESSON' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <AssignedLessonView
                  onBack={() => setView('ACADEMIA_HOME')}
                  user={user}
                  assignmentId={new URLSearchParams(window.location.search).get('id') || undefined}
                  onOpenBook={async (bookId) => {
                    // Open the hosted textbook in place — a reload here would drop the
                    // student's checked steps and half-written reflection.
                    const book = await fetchProjectFromCloud(bookId);
                    if (book) { setSelectedBook(book); setView('BOOK_READER'); }
                  }}
                />
              </Suspense>
            )}
            {view === 'BOOK_READER' && selectedBook && (
              // Relative, full-height wrapper so the CONTAINED reader (absolute inset-0)
              // fills the content column between the pillars and the right edge.
              <div className="relative flex-1 min-h-0 w-full">
              <ErrorBoundary onReset={() => { setSelectedBook(null); setView('BOOKS'); }}>
                <Suspense fallback={
                  <div className="flex-1 min-h-[60vh] flex flex-col items-center justify-center gap-4">
                    <div className="w-10 h-10 border-2 border-[--small-orange]/20 border-t-[--small-orange] rounded-full animate-spin" />
                    <p className="text-white/30 text-[10px] font-black uppercase tracking-widest">Opening your book…</p>
                  </div>
                }>
                  <BookReader
                    book={selectedBook}
                    onBack={() => { setSelectedBook(null); setPartyIdForReader(null); setView('BOOKS'); }}
                    currentUser={user}
                    onVisitUser={handleVisitUser}
                    onOpenAudioStudio={() => setView('AUDIO_BOOK_STUDIO')}
                    partyId={partyIdForReader || undefined}
                  />
                </Suspense>
              </ErrorBoundary>
              </div>
            )}
            {view === 'CREATOR' && user && <UserDashboard user={user} initialTab={dashboardInitialTab} currentTheme={theme} onSetTheme={handleSetTheme} onOpenOrg={(orgId) => { setOrgHubInitial({ orgId }); setView('ORG_HUB'); }} onBack={() => setView('DASHBOARD')} onOpenTVStudio={() => setView('TV_STUDIO')} onOpenScriptStudio={(fmt) => { setSelectedScriptId(undefined); setView('SCRIPT_STUDIO'); }} />}
            {view === 'CREATOR_COURSES' && (
              <CreatorCoursesHub
                key={creatorCourseId || 'hub'}
                profile={userProfile}
                user={user}
                initialCourseId={creatorCourseId}
                onNavigate={(v) => { if (v === 'LANDING' && !user) { loginWithGoogle(); return; } setView(v as AppView); }}
                onVisitUser={(uid) => handleVisitUser(uid)}
                onBack={() => { setCreatorCourseId(undefined); goBack('ACADEMIA_LANDING'); }}
              />
            )}
            {view === 'CREATOR_HUB' && (
              <CreatorHub
                user={user}
                userProfile={userProfile}
                onNavigate={(v) => setView(v as AppView)}
                onCreate={() => { if (user) setShowCreator(true); else loginWithGoogle(); }}
                onGoLive={() => { if (!user) { loginWithGoogle(); return; } (window as any).__reelloGoLivePending = true; setView('VIDEOS'); window.dispatchEvent(new CustomEvent('plajah:reelloGoLive')); }}
                onNewPost={() => { if (!user) { loginWithGoogle(); return; } (window as any).__composePostPending = true; setView('FEED'); window.dispatchEvent(new CustomEvent('plajah:composePost')); }}
              />
            )}
            {(view === 'SEARCH' || view === 'PEOPLE') && <SearchView onBack={() => setView('DASHBOARD')} onVisitUser={handleVisitUser} currentUser={user} initialQuery={searchQuery} initialFilter={view === 'PEOPLE' ? 'PEOPLE' : undefined} />}
            {view === 'FEED' && (
              <FeedView
                onBack={() => setView('DASHBOARD')}
                currentUser={user}
                onVisitUser={handleVisitUser}
                onMessage={handleMessage}
                onSelectGame={handleSelectGame}
                viewerProfile={effectiveProfile}
              />
            )}
            {view === 'LIVE_HUB' && ((isMobile || theme === 'PHONE') ? (
              // Phones get the chat-first / vertical-FAST hub; rotate to landscape → full-screen video.
              <MobileLiveHub
                onBack={() => setView('DASHBOARD')}
                uid={user?.uid}
                initialChannelFocus={liveChannelFocus}
                onChannelFocusConsumed={() => setLiveChannelFocus(null)}
              />
            ) : (
              <LiveHubView
                onBack={() => setView('DASHBOARD')}
                currentUser={user}
                onJoinPool={(poolId) => {
                  setSelectedPoolId(poolId);
                  setView('EVENT_PHOTO_POOL');
                }}
                onOpenTVStudio={() => setView('TV_STUDIO')}
                initialChannelFocus={liveChannelFocus}
                onChannelFocusConsumed={() => setLiveChannelFocus(null)}
              />
            ))}
            {view === 'RADIO' && <RadioView onBack={() => setView('DASHBOARD')} artistId={selectedRadioArtistId} openPlajahFm={radioOpenFm} />}
            {/* Taleo on a TV gets the purpose-built declarative-grid screen (like Chora/Reello);
                pointer/desktop keeps the geometric MoviesTVView. Selection is identical. */}
            {view === 'MOVIES_TV' && getPlatformInfo().isTV && (
              <div style={tvSpineInset ? { paddingLeft: tvSpineInset, transition: 'padding-left 220ms ease' } : undefined}>
                <Suspense fallback={null}>
                  <MoviesTvView key={heldFilmsShown ? 'all' : 'open'} onBack={() => setView('DASHBOARD')} onSelectMovie={(m) => { setSelectedMovieItem(m); setView('MOVIE_UX'); }} />
                </Suspense>
              </div>
            )}
            {view === 'MOVIES_TV' && !getPlatformInfo().isTV && <MoviesTVView key={heldFilmsShown ? 'all' : 'open'} onBack={() => setView('DASHBOARD')} onSelectMovie={(m) => { setSelectedMovieItem(m); setView('MOVIE_UX'); }} onNavigate={(v) => setView(v as any)} />}
            {view === 'GAMES' && getPlatformInfo().isTV && <Suspense fallback={<div className="fixed inset-0 bg-[#07010f] grid place-items-center text-orange-400 font-mono z-50">Loading games…</div>}><GamesTvView userProfile={userProfile} /></Suspense>}
            {view === 'GAMES' && !getPlatformInfo().isTV && <GamesView onBack={() => setView('DASHBOARD')} onSelectGame={handleSelectGame} onLaunchFse={() => setView('PLAJAH_FSE')} user={user} profile={effectiveProfile || userProfile} />}
            {view === 'PLAJAH_FSE' && (
              <Suspense fallback={<div className="fixed inset-0 bg-[#07010f] grid place-items-center text-orange-400 font-mono z-50"><div className="flex flex-col items-center gap-3"><div className="w-8 h-8 border-2 border-orange-500/30 border-t-orange-500 rounded-full animate-spin" /><span>Launching The Plajah FSE...</span></div></div>}>
                <PlajahFseView
                  userProfile={userProfile}
                  onExit={() => setView('GAMES')}
                  onNavigateToService={(service) => {
                    const s = service.toLowerCase();
                    if (s.includes('music') || s.includes('chora')) setView('MUSIC');
                    else if (s.includes('cinema') || s.includes('taleo') || s.includes('theatre') || s.includes('film') || s.includes('movie')) setView('MOVIES_TV');
                    else if (s.includes('sports') || s.includes('arena')) setView('PLAJAH_SPORTS');
                    else if (s.includes('arcade') || s.includes('game')) setView('GAMES');
                    else setView('DASHBOARD');
                  }}
                />
              </Suspense>
            )}
            {view === 'APPS' && <AppsView onBack={() => setView('DASHBOARD')} currentUser={userProfile} onNavigate={(v) => setView(v as any)} />}
            {view === 'CROSSOVER' && !tvBlocked && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <CrossoverView onBack={() => setView('DASHBOARD')} userProfile={userProfile} onNavigate={(v) => setView(v as any)} enabled={crossoverSystemEnabled} />
              </Suspense>
            )}
            {view === 'PLAJAH_PIXELS' && !tvBlocked && <PlajahPixelsView payload={pixelsPayload} onClose={() => { setPixelsPayload(null); setView(pixelsPayload?.album || pixelsPayload?.track ? 'PLAYER' : 'APPS'); }} />}

            {view === 'LD_MODE' && !tvBlocked && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <LightingDesigner onClose={() => setView('DASHBOARD')} />
              </Suspense>
            )}

            {view === 'PLAJAH_BUILD' && !tvBlocked && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PlajahBuildHub onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}

            {view === 'PLAJAH_FORGE' && !tvBlocked && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PlajahForgeView onBack={() => goBack('DASHBOARD')} />
              </Suspense>
            )}

            {view === 'PHONE_HUB' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PhoneHub onBack={() => setView('CHAT')} onOpenChat={(roomId) => { setSelectedChatRoomId(roomId); setView('CHAT'); }} />
              </Suspense>
            )}
            {view === 'PLAN' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PlanView onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'PLAJAH_DRIVE' && !tvBlocked && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <PlajahDriveView onBack={() => setView('DASHBOARD')} onSendToChora={() => setView('MUSIC')} onOpenCinemaPlayer={(item, siblings) => setActiveUniversalVideo({ file: { name: item.name, fullPath: item.fullPath || '', folderPath: item.folderPath, size: item.size || 0, lastModified: item.lastModified, url: item.url, mediaKind: 'VIDEO' }, folderFiles: siblings.map(s => ({ name: s.name, fullPath: s.fullPath || '', folderPath: s.folderPath, size: s.size || 0, lastModified: s.lastModified, url: s.url })), context: 'LOCAL', title: item.name })} />
              </Suspense>
            )}

            {view === 'TELEPROMPTER' && !tvBlocked && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <TeleprompterApp onClose={() => setView('APPS')} />
              </Suspense>
            )}
            {view === 'ORA' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <OraRoom onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'SPATIAL_MIXER' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <SpatialMixer onClose={() => setView('APPS')} />
              </Suspense>
            )}
            {view === 'CHORA_MIXER' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <ChoraStudioMixer onClose={() => setView('MELOS')} />
              </Suspense>
            )}
            {view === 'MEDIA_CONVERTER' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <MediaConverter onClose={() => setView('APPS')} />
              </Suspense>
            )}
            {view === 'TRANSCRIPT_GRAPHICS' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <TranscriptGraphicsStudio onClose={() => setView('APPS')} />
              </Suspense>
            )}
            {view === 'DJ_CONSOLE' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                {/* Standalone DJ app — no album; the user fills the crate from Chora / Locker / import.
                    The Album-view launch (PlayerView isDJMode overlay) is untouched. */}
                <DJConsoleView onClose={() => setView('APPS')} />
              </Suspense>
            )}
            {view === 'MELOS_BEATS' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <MelosBeatsRoom onClose={() => setView('APPS')} payload={melosBeatsPayload} />
              </Suspense>
            )}
            {view === 'LIVE_FX_LAB' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <LiveAudioFxAuditionLab onBack={() => setView('MUSIC')} />
              </Suspense>
            )}
            {view === 'SMART_DIRECTOR' && (
              <Suspense fallback={<div className="fixed inset-0 grid place-items-center bg-zinc-950"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <SmartDirectorView productionId={smartDirectorPayload?.productionId} event={smartDirectorPayload?.event} currentUser={userProfile} onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'BIBLE' && <BibleExperience onBack={() => setView('BOOKS')} initialRefId={bibleRefId} />}
            {view === 'SACRED_LIBRARY' && <SacredLibraryHub onBack={() => setView('DASHBOARD')} />}
            {/* Old "Ambo Presenter" retired — the AMBO view now redirects to the new presenter. */}
            {/* While Stage is outputting (desktop/web), it stays mounted — hidden — when the user goes
                elsewhere in Plajah, so every screen keeps its signal. The Stage button in the left pillar brings
                it straight back. Once nothing is outputting and Stage isn't on screen, it unmounts. */}
            {(view === 'AMBO' || view === 'AMBO_PRO' || (stageOutputting && !isMobile && !getPlatformInfo().isTV)) && (
              <div
                {...{ [STAGE_ROOT_ATTR]: '' }}
                className={(view === 'AMBO' || view === 'AMBO_PRO') ? 'contents' : undefined}
                aria-hidden={(view === 'AMBO' || view === 'AMBO_PRO') ? undefined : true}
                style={(view === 'AMBO' || view === 'AMBO_PRO') ? undefined : { position: 'fixed', left: -100000, top: 0, width: '100vw', height: '100vh', visibility: 'hidden', pointerEvents: 'none', overflow: 'hidden' }}
              >
                <Suspense fallback={null}>
                  <AmboProPresenter onBack={() => setView('APPS')} />
                </Suspense>
              </div>
            )}
            {view === 'FOLLOW_ALONG' && <FollowAlongView sessionId={followSessionId} onBack={() => setView('APPS')} />}
            {view === 'MEETING_JOIN' && meetingJoinId && (
              <MeetingJoinPage meetingId={meetingJoinId} onExit={() => {
                setMeetingJoinId(null);
                try { window.history.replaceState({}, '', '/'); } catch { /* sandboxed */ }
                setView((user ? 'FEED' : 'DASHBOARD') as AppView);
              }} />
            )}
            {view === 'VESPERS' && vespersRecapId && <Suspense fallback={null}><VespersRecap recapId={vespersRecapId} onBack={() => setView('APPS')} /></Suspense>}
            {(view === 'CLASSROOMS' || view === 'ACADEMIA_LANDING') && (
              <Suspense fallback={null}>
                <AcademiaLandingView profile={effectiveProfile || userProfile} onNavigate={(v) => setView(v as AppView)} onEnterCourses={() => setView('ACADEMIA_COURSES')} onOpenTour={(role) => { setDemoRole(role); setView('ACADEMIA_TOUR'); }} />
              </Suspense>
            )}
            {view === 'ECON_SCHOOL' && (
              <Suspense fallback={null}>
                <EconSchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'PAPER_TRADING' && (
              <PaperTradingView onBack={() => goBack('MONEY_SCHOOL')} user={user} />
            )}
            {view === 'PAPER_TRADING_CLASS' && (
              <PaperTradingClassView onBack={() => goBack('PAPER_TRADING')} user={user} />
            )}
            {view === 'PHILOSOPHY_SCHOOL' && (
              <Suspense fallback={null}>
                <PhilosophySchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'PUBLICATION_STUDIO' && (
              <Suspense fallback={null}>
                <div className="ps-shell">
                  <header><button type="button" className="pj-btn pj-btn--ghost pj-btn--md" onClick={() => goBack(publicationTier === 'student' ? 'JOURNALISM_SCHOOL' : 'ARTICLES')}>Back</button><h1>Publication Studio</h1></header>
                  <PublicationStudio key={publicationTier} tier={publicationTier} start={publicationStart} user={user} isTeacher={(userProfile as any)?.accountType === 'TEACHER' || !!(userProfile as any)?.isTeacher || roleLens === 'teacher'} />
                </div>
              </Suspense>
            )}
            {view === 'EVENT_WORKSPACE' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <div className="h-full min-h-[calc(100vh-64px)]">
                  <EventWorkspaceView key={workspaceCtx?.id || 'list'} openId={workspaceCtx?.id} seed={workspaceCtx?.seed} onBack={() => goBack(workspaceCtx?.back || 'EVENTS')} />
                </div>
              </Suspense>
            )}
            {view === 'FLOOR_PLAN_BUILDER' && (
              <Suspense fallback={<div className="flex items-center justify-center h-full"><div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" /></div>}>
                <div className="h-full min-h-[calc(100vh-64px)]">
                  <FloorPlanBuilder
                    onBack={() => goBack(floorPlanCtx?.back || 'EVENT_PRODUCTION_STUDIO')}
                    initialBrief={floorPlanCtx?.brief}
                    templateKey={floorPlanCtx?.templateKey}
                    startLeft={floorPlanCtx?.start === 'CAPTURE' ? 'CAPTURE' : 'EVENT'}
                  />
                </div>
              </Suspense>
            )}
            {view === 'ISSUE_READER' && openIssueId && (
              <Suspense fallback={null}>
                <IssueReader issueId={openIssueId} onBack={() => goBack('BOOKS')} />
              </Suspense>
            )}
            {view === 'ART_COLLEGE' && (
              <Suspense fallback={null}>
                <ArtCollegeView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'MUSIC_LAW' && (
              <Suspense fallback={null}>
                <MusicLawLibrary onBack={() => goBack('LEARN')} onNavigate={(v) => setView(v as AppView)} />
              </Suspense>
            )}
            {view === 'STEM_TRACK' && (
              <Suspense fallback={null}>
                <StemTrackView onBack={() => goBack('ACADEMIA_LANDING')} onNavigate={(v) => setView(v as AppView)} user={user} profile={userProfile} />
              </Suspense>
            )}
            {view === 'JOURNALISM_SCHOOL' && (
              <Suspense fallback={null}>
                <JournalismSchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'REAL_ESTATE_SCHOOL' && (
              <Suspense fallback={null}>
                <RealEstateSchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'CIVICS_HALL' && (
              <Suspense fallback={null}>
                <CivicsHallView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'MONEY_SCHOOL' && (
              <Suspense fallback={null}>
                <MoneySchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'BUSINESS_SCHOOL' && (
              <Suspense fallback={null}>
                <BusinessSchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'MATH_SCHOOL' && (
              <Suspense fallback={null}>
                <MathSchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'SCIENCE_SCHOOL' && (
              <Suspense fallback={null}>
                <ScienceSchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  onOpenModule={(m) => { setAcademiaModule(m); setView('ACADEMIA_COURSES'); }}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'LANGUAGE_ARTS_SCHOOL' && (
              <Suspense fallback={null}>
                <LanguageArtsSchoolView
                  onBack={() => goBack('ACADEMIA_LANDING')}
                  onNavigate={(v) => setView(v as AppView)}
                  user={user}
                  profile={userProfile}
                />
              </Suspense>
            )}
            {view === 'CLASSROOM_CLUB' && (
              <ClassroomClubView
                profile={userProfile}
                user={user}
                onNavigate={(v) => setView(v as any)}
                onBack={() => goBack('ACADEMIA_LANDING')}
              />
            )}
            {view === 'STUDENT_ID_CARD' && (
              <StudentIdCard
                profile={userProfile}
                onNavigate={(v) => setView(v as any)}
                onBack={() => goBack('LEARNER_LEDGER')}
              />
            )}
            {view === 'ACADEMIA_COURSES' && (
              academiaModule ? (
                <ClassroomsView
                  key={academiaModule}
                  initialModule={academiaModule}
                  onBack={() => { setAcademiaModule(null); setAcademiaBrowseGrid(false); }}
                  user={user}
                  onNavigate={(v) => setView(v as any)}
                />
              ) : (
                <AcademiaHubView
                  profile={effectiveProfile || userProfile}
                  user={user}
                  onNavigate={(v) => setView(v as any)}
                  onBrowseAll={() => setView('LEARN')}
                  onOpenModule={(m) => setAcademiaModule(m)}
                  onBack={() => goBack('ACADEMIA_LANDING')}
                />
              )
            )}
            {(view === 'GLOBAL_PHOTOS' || view === 'PHOTOS') && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Developing Archive…</div>}>
                <GlobalPhotosView
                  onVisitUser={handleVisitUser}
                  initialMode={photosInitialFile ? 'WINDOWS_PHOTOS' : 'WATERFALL'}
                  initialActiveFile={photosInitialFile || undefined}
                  initialFolderFiles={photosFolderFiles.length ? photosFolderFiles : undefined}
                  onOpenArtMuseum={() => setView('ART_GALLERY')}
                />
              </Suspense>
            )}
            {view === 'GALLERY' && activeGallery && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading gallery…</div>}>
                <GalleryView
                  gallery={activeGallery}
                  photos={activeGalleryPhotos}
                  onBack={() => goBack('GLOBAL_PHOTOS')}
                  onVisitUser={handleVisitUser}
                  currentUser={user}
                  avatarVrmUrl={userProfile?.avatar?.type === 'VRM' ? userProfile.avatar.modelUrl : undefined}
                />
              </Suspense>
            )}
            {view === 'GALLERY_EDIT' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading editor…</div>}>
                <GalleryEditor
                  galleryId={editingGalleryId}
                  curatorNameDefault={userProfile?.displayName}
                  onCancel={() => goBack('GLOBAL_PHOTOS')}
                  onDone={(gallery) => openGallery(gallery)}
                />
              </Suspense>
            )}
            {view === 'ART_GALLERY' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading…</div>}>
                <ArtGalleryView onBack={() => goBack('GLOBAL_PHOTOS')} currentUser={user} />
              </Suspense>
            )}
            {view === 'TELA' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Opening {CANVAS_BRAND}…</div>}>
                <TelaView
                  initialDocId={telaRequestedDocId}
                  startNew={telaStartNew}
                  onBack={() => goBack('CREATOR_HUB')}
                  classwork={telaClasswork}
                  returnTo={telaReturnTo ? {
                    label: telaReturnTo.label,
                    onReturn: () => {
                      try { if (telaReturnTo.programId) sessionStorage.setItem('plajah:eduReturnClass', telaReturnTo.programId); } catch { /* storage blocked */ }
                      const back = telaReturnTo.view ?? 'CREATOR_HUB';
                      setTelaReturnTo(null);
                      setTelaClasswork(null);
                      goBack(back);
                    },
                  } : null}
                />
              </Suspense>
            )}
            {view === 'MACHINE_ATLAS' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Opening Machine Atlas…</div>}>
                <MachineAtlasView onBack={() => goBack('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'LOREA_EXHIBITS' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Unrolling the paper…</div>}>
                <LoreaExhibitHall key={loreaExhibitNonce} onBack={() => goBack('BOOKS')} />
              </Suspense>
            )}
            {view === 'LOREA_LEXICON' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/30 text-sm">Opening the Lexicon…</div>}>
                <div className="flex-1 min-h-0 overflow-y-auto">
                  <LoreaLexicon key={lexiconReq.n} initialWord={lexiconReq.word} initialLang={lexiconReq.lang} initialTab={lexiconReq.tab}
                    kidsMode={!!activeChildProfile || !!(userProfile as any)?.isChild || (userProfile as any)?.accountType === 'CHILD'}
                    onBack={() => goBack('BOOKS')} />
                </div>
              </Suspense>
            )}
            {view === 'TECHNO_EXHIBIT' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/55 text-sm">Unlocking the vault…</div>}>
                <div className="flex-1 min-h-0"><TechnoExhibit key={technoRoom || 'lobby'} initialRoom={technoRoom} onBack={() => goBack('MUSIC')} /></div>
              </Suspense>
            )}
            {view === 'DOSSIER' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Opening exhibit…</div>}>
                <DossierHall onBack={() => goBack('CLASSROOMS')} />
              </Suspense>
            )}
            {view === 'TELA_EMBED_DEMO' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Opening embed demo…</div>}>
                <TelaEmbedDemo onBack={() => setView('TELA')} />
              </Suspense>
            )}
            {view === 'EVENT_PHOTO_POOL' && selectedPoolId && (
              <EventPhotoPoolView 
                poolId={selectedPoolId} 
                onBack={() => selectedEventId ? setView('EVENT_DETAIL') : setView('EVENT_DASHBOARD')} 
              />
            )}
            {view === 'CHAT' && (
              <div className="bg-transparent h-screen">
                <ChatSystem 
                  onBack={() => setView('DASHBOARD')} 
                  initialRoomId={selectedChatRoomId}
                />
              </div>
            )}
            {view === 'PRIVATE_BOARDS' && userProfile && (
              <PrivateBoardsView currentUser={userProfile} />
            )}
            {view === 'USER_PROFILE' && viewedUserId && (
              <ErrorBlock key={viewedUserId} componentName="UserProfileView">
                <UserProfileView
                  uid={viewedUserId}
                  currentTheme={theme}
                  onSetTheme={handleSetTheme}
                  onBack={() => { handleBackToDashboard(); setInitialProfileTab(undefined); }}
                  onSelectAlbum={handleSelectItem}
                  onSelectGame={handleSelectGame}
                  onVisitUser={handleVisitUser}
                  onOpenOrg={(orgId) => { setOrgHubInitial({ orgId }); setView('ORG_HUB'); }}
                  onMessage={handleMessage}
                  onSelectArticle={(article) => { setSelectedArticle(article); setView('ARTICLE_VIEW'); }}
                  initialTab={initialProfileTab as any}
                  onNavigate={setView}
                  onNotificationNavigate={handleNotificationNavigate}
                  onOpenCreator={(type) => {
                    setCreatorInitialType(type);
                    setEditingAlbum(null);
                    setShowCreator(true);
                  }}
                />
              </ErrorBlock>
            )}
            {view === 'GAME_PLAYER' && selectedGame && (
              <GamePlayerView 
                game={selectedGame} 
                onBack={() => {
                  if (viewedUserId) setView('USER_PROFILE');
                  else setView('GAMES');
                }} 
              />
            )}
            {(view === 'PLAYER' || view === 'PREVIEW') && selectedAlbum && (
              selectedAlbum.subType === 'MIX' ? (
                <MixPlayerView
                  album={selectedAlbum}
                  onBack={handleBackToChora}
                  user={user}
                  onOpenMix={handleSelectItem}
                />
              ) : (
                <PlayerView
                  album={selectedAlbum}
                  onBack={handleBackToChora}
                  onEdit={(alb) => {
                    setEditingAlbum(alb);
                    setShowCreator(true);
                  }}
                  onUpdate={(updatedAlbum) => {
                    setSelectedAlbum(updatedAlbum);
                    setAlbums(prev => prev.map(a => a.id === updatedAlbum.id ? updatedAlbum : a));
                  }}
                  onPurchase={handlePurchase}
                  onVisitUser={(uid) => handleVisitArtist(uid)}
                  onOpenItem={handleSelectItem}
                  onNavigateToWorld={(worldId, characterId) => { setViewedUserId(selectedAlbum.ownerId || user?.uid || ''); setWorldFocus({ worldId, characterId }); setView('WORLDS'); }}
                  isPublic={isPublicView}
                  isPreview={view === 'PREVIEW'}
                  user={user}
                  partyId={partyIdForAlbum || undefined}
                />
              )
            )}
            {view === 'CELL_ATLAS' && (
              <React.Suspense fallback={null}><CellAtlasView onBack={() => setView('LEARN')} /></React.Suspense>
            )}
            {view === 'SHOW_MODE' && selectedAlbum && (
              <ShowModeView
                album={selectedAlbum}
                mode={showModeOpts.mode}
                trackId={showModeOpts.trackId}
                user={user}
                onExit={() => setView('PLAYER')}
                onSignUp={() => loginWithGoogle()}
              />
            )}
            {lockedInfo && (
              <React.Suspense fallback={null}>
                <ArtistSupportSheet album={lockedInfo.album} track={lockedInfo.track} user={user} initialTab="buy" previewEnded
                  onClose={() => setLockedInfo(null)} onSignUp={() => loginWithGoogle()} />
              </React.Suspense>
            )}
            {returnInfo && (
              <React.Suspense fallback={null}>
                <SupportReturnModal info={returnInfo} uid={user?.uid} onClose={() => setReturnInfo(null)} />
              </React.Suspense>
            )}
            {/* Always mounted: handles ?claim= / ?gift= / ?copies_purchased= and the gift events. */}
            <React.Suspense fallback={null}><SponsorCopiesHost /></React.Suspense>
            {view === 'MIX_PLAYER' && selectedAlbum && (
              <MixPlayerView
                album={selectedAlbum}
                onBack={handleBackToChora}
                user={user}
                onOpenMix={handleSelectItem}
              />
            )}
            {/* The Taleo ident now plays from MovieUXView's Watch Now handler, not from here.
                Gating it on `view === 'MOVIE_UX'` meant it fired the moment someone opened a
                title page — before they had seen the page or asked for anything — and it held
                MovieUXView unmounted behind it. An ident belongs in front of the feature, not
                in front of the poster. It also ran ahead of the paid-film licence check, so a
                title the viewer could not actually watch still got one. */}
            {view === 'MOVIE_UX' && selectedMovieItem && (
              <ErrorBlock componentName="MovieUXView">
                <MovieUXView
                  item={selectedMovieItem}
                  onBack={() => { setPartyIdForMovie(null); handleBackToTaleo(); }}
                  onVisitUser={handleVisitUser}
                  onNavigateToWorld={(worldId, characterId) => { setViewedUserId((selectedMovieItem as any).ownerId || user?.uid || ''); setWorldFocus({ worldId, characterId }); setView('WORLDS'); }}
                  onOpenItem={(it) => { setPartyIdForMovie(null); setSelectedMovieItem(it); try { window.scrollTo({ top: 0 }); } catch {} }}
                  onEditFilm={(it) => { setEditingAlbum(it as Album); setCreatorInitialType(undefined); setShowCreator(true); }}
                  currentUser={user}
                  partyId={partyIdForMovie || undefined}
                  onLeaveParty={() => setPartyIdForMovie(null)}
                />
              </ErrorBlock>
            )}
            {view === 'CLUBS' && <ClubsView onBack={() => setView('DASHBOARD')} currentUser={user} initialClubId={clubInitialId} onCreatePitchDeck={(deck) => { setPitchDeckInitialDeck(deck); setView('PITCH_DECK_STUDIO'); }} />}
            {view === 'RELLO' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <RelloView onBack={handleBackToDashboard} currentUser={user} initialVideoId={relloInitialVideoId} />
              </Suspense>
            )}
            {view === 'CHARITY' && <CharityView onBack={() => setView('DASHBOARD')} />}
            {view === 'CHALLENGES' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <ChallengeHub onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'BROADCAST_CHANNELS' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <BroadcastChannelView onBack={() => setView('DASHBOARD')} profileUid={user?.uid} />
              </Suspense>
            )}
            {view === 'CLOSE_FRIENDS' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <CloseFriendsView onBack={() => setView('DASHBOARD')} onVisitUser={handleVisitUser} />
              </Suspense>
            )}
            {view === 'POLL_ARCHIVE' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <PollResultsArchive onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'SOCIAL_INSIGHTS' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <SocialInsightsDashboard onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'DISCUSSION' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <DiscussionView onBack={() => setView('DASHBOARD')} currentUser={user} focus={discussionFocus} />
              </Suspense>
            )}
            {view === 'DEBATE_DETAIL' && selectedDebateId && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center"><div className="w-8 h-8 rounded-full border-2 border-white/20 border-t-orange-400 animate-spin" /></div>}>
                <DebateView debateId={selectedDebateId} onBack={() => setView('DASHBOARD')} />
              </Suspense>
            )}
            {view === 'WORLDS' && <WorldsView onNavigate={setView} onEdit={(world) => { setSelectedWorld(world); setView('WORLD_MANAGER'); }} userProfile={userProfile} artistUid={viewedUserId || user?.uid || ''} focus={worldFocus} onFocusConsumed={() => setWorldFocus(null)} />}
            {view === 'WORLD_MANAGER' && (
              <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center"><div className="w-10 h-10 border-2 border-[--small-orange]/30 border-t-[--small-orange] rounded-full animate-spin" /></div>}>
                <ErrorBoundary>
                  <WorldManagerView
                    initialWorld={selectedWorld || undefined}
                    onSave={async (w) => {
                      if (w.id) {
                        await updateIPWorld(w.id, w);
                      } else {
                        await createIPWorld({ ...w, creatorId: user?.uid });
                      }
                      setSelectedWorld(null);
                      setView('WORLDS');
                    }}
                    onPreview={(w) => {
                      setSelectedWorld(w);
                      setView('WORLDS');
                    }}
                  />
                </ErrorBoundary>
              </Suspense>
            )}
            {view === 'AVATAR_STUDIO' && userProfile && (
              <AvatarStudio
                userProfile={userProfile}
                onBack={() => setView('USER_PROFILE')}
                onSave={async (config) => {
                  await updateUserProfile(userProfile.uid, { avatar: config } as any);
                  setUserProfile(prev => prev ? { ...prev, avatar: config } : prev);
                  setView('USER_PROFILE');
                }}
              />
            )}
            {view === 'BROWSER' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-xs uppercase tracking-widest">Loading Browser...</div>}>
                <BrowserPanel initialUrl="https://impact.com" />
              </Suspense>
            )}
            {view === 'TEAM_DETAIL' && selectedTeamName && (
              <TeamDetailView 
                teamName={selectedTeamName}
                onBack={() => setView('ARTICLES')}
                onNavigate={setView}
                onSelectPlayer={(p) => { setSelectedPlayer(p); setView('PLAYER_DETAIL'); }}
              />
            )}
            {view === 'PLAYER_DETAIL' && selectedPlayer && (
              <PlayerDetailView 
                player={selectedPlayer}
                league={selectedTeamLeague || ''}
                teamName={selectedTeamName || ''}
                onBack={() => setView('TEAM_DETAIL')}
              />
            )}
            {view === 'PLAYER' && selectedVideo && !getPlatformInfo().isTV && (
              <div className="fixed inset-0 z-[99999] bg-black">
                <ReelloUniversalVideoPlayer
                  key={selectedVideo.id}
                  video={selectedVideo}
                  context={(selectedVideo as any).category === 'MOVIE' ? 'TALEO' : 'REELLO'}
                  currentUser={user}
                  queue={videoQueue}
                  partyId={partyIdForPlayer || undefined}
                  onClose={() => {
                    setSelectedVideo(null);
                    setVideoQueue([]);
                    setPartyIdForPlayer(null);
                    setView('VIDEOS');
                  }}
                />
              </div>
            )}
            {view === 'PLAYER' && selectedVideo && getPlatformInfo().isTV && (
              <VideoPlayer
                video={selectedVideo}
                onBack={() => {
                  setSelectedVideo(null);
                  setVideoQueue([]);
                  setPartyIdForPlayer(null);
                  setView('VIDEOS');
                }}
                currentUser={user}
                queue={videoQueue}
                onPlayQueued={(v) => setSelectedVideo(v)}
                partyId={partyIdForPlayer || undefined}
              />
            )}
            {/* ── Internal pitch documents ── not linked in nav ────────────── */}
            {view === 'PITCH_MUSIC'   && <Suspense fallback={null}><MusicPitchDoc /></Suspense>}
            {view === 'PITCH_FILM'    && <Suspense fallback={null}><FilmPitchDoc /></Suspense>}
            {view === 'PITCH_WRITER'  && <Suspense fallback={null}><WritersPitchDoc /></Suspense>}
            {view === 'RESEARCH_MANIFESTO' && (userProfile?.role === 'admin' || user?.email === 'kmoody2003@gmail.com') && (
              <Suspense fallback={<div className="flex items-center justify-center min-h-screen"><div className="w-8 h-8 border-2 border-[#3DFFC0]/30 border-t-[#3DFFC0] rounded-full animate-spin" /></div>}>
                <PlajahResearchPage onBack={() => setView('PLAJAH_LABS')} />
              </Suspense>
            )}
            {view === 'RESEARCH_MANIFESTO' && userProfile?.role !== 'admin' && user?.email !== 'kmoody2003@gmail.com' && (
              <div className="flex flex-col items-center justify-center min-h-screen gap-4 text-white/30">
                <span className="text-4xl">🔒</span>
                <p className="text-[10px] font-black uppercase tracking-widest">Admin access required</p>
              </div>
            )}
            {/* ── TV Studio ── */}
            {view === 'TV_STUDIO' && !tvBlocked && (
              <Suspense fallback={<div className="fixed inset-0 bg-[#0b0b0b] flex items-center justify-center"><div className="w-8 h-8 border-2 border-[#6B0099]/30 border-t-[#6B0099] rounded-full animate-spin" /></div>}>
                <TVStudio
                  currentUser={user}
                  onBack={() => setView('LIVE_HUB')}
                />
              </Suspense>
            )}
            {/* ── Pitch Deck Studio ── */}
            {view === 'PITCH_DECK_STUDIO' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading studio…</div>}>
                <PitchDeckStudio
                  onBack={() => { setPitchDeckInitialDeck(null); setView('DASHBOARD'); }}
                  initialDeck={pitchDeckInitialDeck ?? undefined}
                />
              </Suspense>
            )}
            {/* ── Live Real-Time Audio FX Audition Lab ── */}
            {view === 'LIVE_FX_LAB' && (
              <Suspense fallback={<div className="flex-1 flex items-center justify-center text-white/20 text-sm">Loading Live FX Studio…</div>}>
                <LiveAudioFxAuditionLab onBack={() => setView('MUSIC')} />
              </Suspense>
            )}
          </SpatialUIRoot>
          </div>
          {showCreator && (
            <AlbumCreator
              onCreated={(alb, opts) => {
                handleCreateAlbum(alb);
                // A release pressed in the Mastering Desk reports back, so the desk can follow it
                // (Music Intelligence, Audius, re-publish) without the artist hunting for it.
                if (alb && (alb as any).melosSource) {
                  window.dispatchEvent(new CustomEvent('CHORA_ALBUM_PUBLISHED', { detail: { album: alb, keepOpen: !!opts?.keepOpen } }));
                }
                // If we were editing the film that's open in the detail page, refresh it.
                if (editingAlbum && alb && (alb as any).id === editingAlbum.id) {
                  setSelectedMovieItem((prev: any) => (prev && prev.id === (alb as any).id ? { ...prev, ...alb } : prev));
                }
                // Autosave / Save Now (keepOpen) must NOT close the editor — closing mid-edit drops
                // unsaved local state (e.g. a just-picked cover). Only a real publish closes it.
                if (opts?.keepOpen) return;
                setShowCreator(false);
                setIsCreatorMinimized(false);
                setCreatorInitialType(undefined);
                setEditingAlbum(null);
              }}
              onCancel={() => {
                setShowCreator(false);
                setEditingAlbum(null);
                setIsCreatorMinimized(false);
                setCreatorInitialType(undefined);
              }}
              onMinimize={() => { setIsCreatorMinimized(true); setIsProjectTrayOpen(true); }}
              isMinimized={isCreatorMinimized}
              initialAlbum={editingAlbum || undefined}
              initialType={creatorInitialType as any}
            />
          )}
          
          {showBrandActivation && (
            <Suspense fallback={null}>
              <BrandActivationPanel
                onClose={() => setShowBrandActivation(false)}
                onDone={() => { setDashboardInitialTab('STORE_MANAGEMENT'); }}
              />
            </Suspense>
          )}

          {showWelcomeAchievement && (
            <WelcomeAchievement onDone={() => setShowWelcomeAchievement(false)} />
          )}

          {doorWelcomeNote && (
            <div className="fixed bottom-[max(16px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[400] w-[min(92vw,440px)] rounded-2xl border border-white/15 bg-[#0d0612]/95 backdrop-blur-xl shadow-[0_20px_60px_rgba(0,0,0,0.6)] p-4 flex items-start gap-3" role="status">
              <span className="shrink-0 w-10 h-10 rounded-xl bg-[#8B5CF6]/25 text-[#C4B5FD] grid place-items-center text-lg" aria-hidden>✉</span>
              <div className="min-w-0 flex-1 text-left">
                <p className="text-sm font-black text-white">Welcome! You’re in.</p>
                <p className="text-[12px] text-white/70 leading-snug mt-0.5">Want the tour of Plajah? Your welcome package is waiting in the Postman whenever you’re ready.</p>
                <div className="flex gap-3 mt-2.5">
                  <button onClick={() => { setDoorWelcomeNote(false); setView('POSTMAN'); }} className="px-3 py-1.5 rounded-full bg-white text-black text-[11px] font-black">Open the Postman</button>
                  <button onClick={() => setDoorWelcomeNote(false)} className="px-3 py-1.5 rounded-full bg-white/10 text-white text-[11px] font-bold">Later</button>
                </div>
              </div>
            </div>
          )}
          {showWelcomePackage && (
            <WelcomePackageModal
              displayName={user?.displayName || userProfile?.displayName}
              onDismiss={handleWelcomePackageDismiss}
            />
          )}

          {/* First-login onboarding — runs AFTER the Welcome Package letter (its "Continue"
              opens this). "What are you into?" → "Find your people" → the Homes & Studios
              map, then lands the user on Plajah Social (or the dashboard via "show me everything"). */}
          {showFirstRunOnboarding && (
            <Suspense fallback={null}>
              <Onboarding viewer={userProfile} onDone={(home, scope) => {
                setShowFirstRunOnboarding(false);
                if (user) updateUserProfile(user.uid, { navScope: scope, navScopeSince: Date.now() } as any).catch(() => {});
                handleGlobalNavigate(home);
              }} />
            </Suspense>
          )}

          {/* People discovery opened from the Welcome Package (tab 'New this week'). */}
          {showNewMembersPage && user && (
            <Suspense fallback={null}>
              <div className="fixed inset-0 z-[600] overflow-y-auto bg-[#0a0a0a]">
                <PeopleDiscoveryPage
                  viewer={userProfile}
                  initialTab="new"
                  onBack={() => setShowNewMembersPage(false)}
                  onOpenProfile={(uid) => { setShowNewMembersPage(false); handleVisitUser(uid); }}
                  onOpenChat={(_roomId, otherUid) => { setShowNewMembersPage(false); window.dispatchEvent(new CustomEvent('START_CHAT', { detail: { userId: otherUid } })); }}
                />
              </div>
            </Suspense>
          )}

          <KidsSessionGuard profile={effectiveProfile} activeView={view} onNavigateHome={() => setView('STUDENT_HOME')} />
          {activeChildProfile && <KidsModeBar child={activeChildProfile} onExit={() => setActiveChildProfile(null)} />}
          {!activeChildProfile && isPlatformAdmin(user, userProfile) && (roleLens || ['ACADEMIA_HOME', 'STUDENT_HOME', 'ACADEMIA_DIRECTORY', 'CLASSROOMS', 'TEACHER_TOOLS'].includes(view as string)) && (
            <RoleLensBar lens={roleLens} onChange={(r) => { setRoleLensState(r); if (r) setView('ACADEMIA_HOME'); }} />
          )}
          <Suspense fallback={null}><ShowStudioHost profile={userProfile} /></Suspense>
          {shellNext.enabled && !isMobile && !getPlatformInfo().isTV && currentTrack && !isNanoView ? (
            <div className="fixed inset-x-0 bottom-0 z-[240]">
              <CommandPlayer
                variant="full"
                onOpenStage={() => currentAlbum ? handleGlobalNavigate('PLAYER', { album: currentAlbum }) : setView('MUSIC')}
                onOpenQueue={() => setView('MUSIC')}
                onMinimize={() => { setIsNanoView(true); setIsNanoDocked(true); setIsMinimized(true); }}
              />
            </div>
          ) : shellNext.enabled && !isMobile && !getPlatformInfo().isTV && currentTrack && isNanoView ? null : getPlatformInfo().isTV ? null : (
          // TV gets no floating player from this block at all — every branch above already
          // excludes it, but the fallback below is <GlobalPlayer>, which had ZERO TV-awareness
          // of its own (its internal `isNanoView` nano and its own copy of the New-shell
          // Command Player branch both render unconditionally once mounted). That put the
          // desktop floating nano / bottom bar in view over the TV's TvTopTabs UI whenever
          // something was playing. TV's own screens (LiveTvPlus, the TV Music view) own
          // playback chrome on TV; this component should never reach a television at all.
          <Suspense fallback={null}>
          <GlobalPlayer
            onNavigate={handleGlobalNavigate}
            nanoHidden={floatingNanoHidden}
            bottomOffset={(isMobile || theme === 'PHONE') ? "0px" : "0px"} 
            topOffset={undefined}
            isMobile={isMobile}
            theme={theme}
            setTheme={handleSetTheme}
            currentUser={user}
            onLogout={logout}
            view={view}
            onOpenAchievements={() => setShowAchievements(true)}
            onUpload={() => {
              let defaultType: 'MUSIC' | 'VIDEO' | 'BOOK' | 'PHOTO' = 'MUSIC';
            if (view === 'VIDEOS') defaultType = 'VIDEO';
            else if (view === 'BOOKS') defaultType = 'BOOK';
            else if (view === 'GLOBAL_PHOTOS') defaultType = 'PHOTO';
            setEditingAlbum({ type: defaultType } as any);
            setShowCreator(true);
          }}
          onOpenChat={() => setView('CHAT')}
          onOpenAria={() => setIsMuseOpen(o => !o)}
          userProfile={userProfile}
          onUpdateUserProfile={async (updates) => {
            if (!user) return;
            await updateUserProfile(user.uid, updates);
            setUserProfile(prev => prev ? { ...prev, ...updates } : prev);
          }}
        />
          </Suspense>
          )}

        {/* Stage running in the background — its return button lives in the left pillar's bottom icon
            row. Layouts without that pillar (new Command Split nav, top-bar nav, public views) get
            this floating fallback above Aria instead. */}
        {!isMobile && !getPlatformInfo().isTV && stageOutputting && view !== 'AMBO' && view !== 'AMBO_PRO'
          && (shellNext.enabled || navLayout.isBar || isPublicView || theme === 'PHONE') && (
          <button
            type="button"
            aria-label="Return to Stage (live)"
            title="Stage is live — return to Stage"
            onClick={() => setView('AMBO_PRO' as AppView)}
            className="fixed right-5 bottom-[242px] z-[260] flex items-center justify-center rounded-full border border-[#FF8C00]/60 bg-[#1a0f05]/90 text-[#FF8C00] shadow-[0_20px_60px_rgba(255,140,0,0.35)] backdrop-blur-xl transition-all hover:scale-105 hover:border-[#FF8C00] active:scale-95"
            style={{ width: 58, height: 58 }}
          >
            <MonitorPlay size={24} />
            <span className="absolute top-1.5 right-1.5 flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full border border-black/60 bg-red-500" />
            </span>
          </button>
        )}
        {!isMobile && !getPlatformInfo().isTV && !(shellHasLeftRail && shellNext.enabled) && !(stageProductionLocked && (view === 'AMBO' || view === 'AMBO_PRO')) && (
          <button
            type="button"
            aria-label="Open Aria"
            title="Ask Aria"
            onClick={() => setIsMuseOpen(true)}
            className="fixed right-5 bottom-[172px] z-[260] flex items-center justify-center rounded-full border border-violet-400/40 bg-[#120b1f]/90 shadow-[0_20px_60px_rgba(99,102,241,0.45)] backdrop-blur-xl transition-all hover:scale-105 hover:border-violet-300 active:scale-95"
            style={{ width: 58, height: 58 }}
          >
            <AriaMark size={26} petals={false} lively />
          </button>
        )}

        {/* ── Plajah Aria — private creative agent ── */}
        <AriaHalo
          isOpen={isHaloOpen}
          onClose={() => setIsHaloOpen(false)}
          currentView={view}
          onSubmit={(prompt) => {
            setIsMuseOpen(true);
            window.dispatchEvent(new CustomEvent('OPEN_ARIA', { detail: { prompt } }));
          }}
        />
        <AriaEventBridge onOpen={() => setIsMuseOpen(true)} />
        <Suspense fallback={null}>
        <PlajahAgent
          isOpen={isMuseOpen}
          onClose={() => setIsMuseOpen(false)}
          isMobile={isMobile || theme === 'PHONE'}
          tier={resolveAgentTier(
            userProfile?.tier,
            userProfile?.accountType,
          )}
          context={{
            currentView: view,
            userInterests: userProfile?.publicInterests ?? [],
          }}
          onApplyBuild={(build) => {
            console.log('[Aria] Build applied:', build);
          }}
        />
        </Suspense>
        {showDeleteConfirm && (
          <div className="fixed inset-0 bg-black/90 backdrop-blur-xl z-[300] flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-[#0a0a0a] border border-white/10 p-10 rounded-[2.5rem] text-center shadow-3xl">
              <div className="w-20 h-20 bg-red-500/10 border border-red-500/30 rounded-full flex items-center justify-center mx-auto mb-8">
                <Trash2 size={32} className="text-red-500" />
              </div>
              <h2 className="text-3xl font-display font-black tracking-tight mb-4 uppercase">Delete Project?</h2>
              <p className="text-xs font-bold text-white/30 mb-10 tracking-widest uppercase leading-loose">This action is permanent and will remove the album from the global cloud archive.</p>
              <div className="flex flex-col gap-4">
                <button onClick={() => handleDeleteAlbum(showDeleteConfirm)} className="w-full py-5 bg-red-500 text-white font-black uppercase tracking-widest text-[10px] rounded-full hover:bg-red-600 transition-all">Confirm Deletion</button>
                <button onClick={() => setShowDeleteConfirm(null)} className="w-full py-5 bg-white/5 text-white/40 font-black uppercase tracking-widest text-[10px] rounded-full hover:bg-white/10 transition-all">Cancel</button>
              </div>
            </div>
          </div>
        )}
      </div>
      )}
      {isPIFModalOpen && (
        <PayItForwardModal
          isOpen={isPIFModalOpen}
          onClose={() => setIsPIFModalOpen(false)}
          userProfile={userProfile}
        />
      )}

      {/* What's-new notification — shows once per new build, splits major/minor */}
      <Suspense fallback={null}>
        <UpdateNotification onOpenChangelog={() => setView('PLATFORM_CHANGELOG')} />
      </Suspense>

      {/* Someone you follow is live → stackable pop-up pill with a Watch jump (below the notification). */}
      {user && !getPlatformInfo().isTV && liveAlertsOn && (
        <LiveFollowPills uid={user.uid} isMobile={isMobile || theme === 'PHONE'} onWatch={(feed) => setActiveLiveFeed(feed as any)} />
      )}

      {/* My Garage (Vehicle Passport v1) — opened on demand (OPEN_MY_GARAGE) from the account menu. */}
      {showMyGarage && user && (
        <Suspense fallback={null}>
          <div className="fixed inset-0 z-[1250] bg-[#0a0a0a] overflow-y-auto pt-6">
            <MyGarageView onBack={() => setShowMyGarage(false)} />
          </div>
        </Suspense>
      )}

      {/* Customer order tracking — opened on demand (OPEN_MY_ORDERS) or auto after a checkout returns. */}
      {showMyOrders && (
        <Suspense fallback={null}>
          <div className="fixed inset-0 z-[1250] bg-[#0a0a0a] overflow-y-auto pt-6">
            <MyOrdersView onBack={() => setShowMyOrders(false)} />
          </div>
        </Suspense>
      )}

      {/* Character profile — the violet living-character page, opened via OPEN_CHARACTER_PROFILE. */}
      {characterProfile && (
        <Suspense fallback={null}>
          <div className="fixed inset-0 z-[1250] overflow-y-auto">
            <CharacterProfileView
              character={characterProfile}
              worldName={characterProfile.worldName}
              onBack={() => setCharacterProfile(null)}
              onVisitWorld={(wid) => { setCharacterProfile(null); window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'WORLDS', worldId: wid } })); }}
            />
          </div>
        </Suspense>
      )}

      {/* Character chat — talk to a living character persona (OPEN_CHARACTER_CHAT). */}
      {characterChat && (
        <Suspense fallback={null}>
          <CharacterChat character={characterChat} onClose={() => setCharacterChat(null)} />
        </Suspense>
      )}

      {/* Platform-wide bug reporting — attaches the last 5 min of session activity.
          Gated to authenticated users (incl. guests) since errorReports create is auth-only. */}
      {view !== 'LANDING' && !!user && (
        <Suspense fallback={null}>
          <BugReportButton currentView={view} />
        </Suspense>
      )}

      {/* Ora's Companion Rail — the ambient orb. It renders nothing at all until the
          user has switched Ora on, and mutes itself on the surfaces where a wellbeing
          nudge would be an intrusion. Tap = check in, hold = open the room. */}
      {view !== 'LANDING' && view !== 'ORA' && !!user && (
        <Suspense fallback={null}>
          <OraRail currentView={view} onOpenRoom={() => setView('ORA')} />
        </Suspense>
      )}

      {/* Shared-track landing: 5s auto-play countdown, then plays the shared track. */}
      {autoPlayShare && (
        <AutoPlayCountdown
          trackTitle={autoPlayShare.track.title || 'This track'}
          artist={autoPlayShare.track.artist || autoPlayShare.album.artist || 'Unknown artist'}
          onComplete={() => { playTrack(autoPlayShare.track, autoPlayShare.album, 'LIBRARY'); setAutoPlayShare(null); }}
          onDismiss={() => setAutoPlayShare(null)}
        />
      )}

      {pifWins.map(win => (
        <PayItForwardNotification 
          key={win.id} 
          winnerRecord={win} 
          onClose={() => setPifWins(prev => prev.filter(w => w.id !== win.id))} 
        />
      ))}
      <UploadManager
        isMinimizedCreator={isCreatorMinimized}
        onRestoreCreator={() => setIsCreatorMinimized(false)}
      />
      <ReelloUploadDock />
      <BackToSocial onSocial={view === 'FEED'} onBack={() => setView('FEED')} />
      <GenCloudDock />
      <Suspense fallback={null}><AppMakeDock /></Suspense>
      <LessonLibraryOverlay />
      <PublishTray />
      <ProjectTray
        isOpen={isProjectTrayOpen}
        onClose={() => setIsProjectTrayOpen(false)}
        isCreatorMinimized={isCreatorMinimized}
        creatorProjectTitle={editingAlbum?.title || undefined}
        onRestoreCreator={() => { setIsCreatorMinimized(false); setIsProjectTrayOpen(false); }}
        recentAlbums={albums.filter(a => a.ownerId === user?.uid).slice(0, 6)}
      />
      {/* LiveFeedPlayer renders null without a feed — mount (and fetch its chunk) only when one is set. */}
      {activeLiveFeed && (
        <Suspense fallback={null}>
          <LiveFeedPlayer
            feed={activeLiveFeed}
            onClose={() => setActiveLiveFeed(null)}
          />
        </Suspense>
      )}

      {/* Release Countdown Page — shown when a scheduled album is opened before its release date */}
      {countdownAlbumId && (
        <Suspense fallback={null}>
          <ReleaseCountdownPage
            albumId={countdownAlbumId}
            initialAlbum={countdownInitialAlbum ?? undefined}
            onClose={() => { setCountdownAlbumId(null); setCountdownInitialAlbum(null); }}
            onUnlock={(album) => {
              setCountdownAlbumId(null);
              setCountdownInitialAlbum(null);
              setSelectedAlbum(album);
              setSelectedVideo(null);
              setSelectedGame(null);
              setView('PLAYER');
            }}
          />
        </Suspense>
      )}

      {/* Plajah+ Billboard modal */}
      <AnimatePresence>
        {showPlajahPlusBillboard && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] overflow-y-auto bg-black/80 backdrop-blur-md"
            onClick={e => { if (e.target === e.currentTarget) setShowPlajahPlusBillboard(false); }}
          >
            <button
              onClick={() => setShowPlajahPlusBillboard(false)}
              className="fixed top-4 right-4 z-[61] p-3 bg-white/10 border border-white/20 rounded-full text-white hover:bg-white/20 transition-all"
            >
              <XIcon size={18} />
            </button>
            <Suspense fallback={null}>
              <PlajahPlusLandingModal onClose={() => setShowPlajahPlusBillboard(false)} />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Achievement Sidebar */}
      <AnimatePresence>
        {showAchievements && (
          <motion.div 
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            className="fixed top-0 right-0 bottom-0 w-full lg:w-[450px] z-[600] shadow-3xl"
          >
            <AchievementListView onClose={() => setShowAchievements(false)} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Experience Picker — shown once for new users before onboarding tour */}
      <AnimatePresence>
        {showExperiencePicker && user && (
          <ExperiencePicker onPick={handleExperiencePicked} />
        )}
      </AnimatePresence>

      {/* Challenge VS screen — fires on CHALLENGE_VS custom event */}
      {user && <Suspense fallback={null}><ChallengeVsController /></Suspense>}

      {/* The Breakdown — fires on OPEN_BREAKDOWN custom event */}
      <Suspense fallback={null}><TrackBreakdownController onOpenTheoryStudio={() => setView('MUSIC_THEORY')} /></Suspense>

      {/* License a Chora song for a Fabula film — fires on OPEN_LICENSE_FOR_FILM */}
      {licenseForFilm && (
        <Suspense fallback={null}>
          <LicenseForFilmModal
            track={licenseForFilm.track}
            album={licenseForFilm.album}
            onOpenFabula={() => { setLicenseForFilm(null); setView('FABULA' as AppView); }}
            onClose={() => setLicenseForFilm(null)}
          />
        </Suspense>
      )}

      {/* Lorea Scores — saves transcribed notation; opens on OPEN_LOREA_SCORES */}
      <Suspense fallback={null}><LoreaScoresController /></Suspense>

      {/* Onboarding Tour */}
      {showOnboarding && user && (
        <Suspense fallback={null}>
        <OnboardingTour
          onComplete={async () => {
            setShowOnboarding(false);
            await updateOnboardingStatus(user.uid, true);
            const p = await fetchUserProfile(user.uid);
            setUserProfile(p);
          }}
          onSkip={async () => {
            setShowOnboarding(false);
            await updateOnboardingStatus(user.uid, true);
            const p = await fetchUserProfile(user.uid);
            setUserProfile(p);
          }}
        />
        </Suspense>
      )}
      {/* Not on a television: the drawer's pull-tab floats over every screen at the right edge,
          no D-pad can reach it, and chat without a keyboard is not something anyone wants from a
          sofa. Gated here rather than inside the component, which would mean returning before its
          hooks. */}
      {user && !getPlatformInfo().isTV && (
        <PersistentChatDrawer
          currentView={view}
          onNotificationNavigate={handleNotificationNavigate}
          externalTrigger={notifDrawerTrigger}
          onUnreadChange={setCommsUnread}
          onOpenChatRoom={(roomId) => { setView('CHAT'); if (roomId) setSelectedChatRoomId(roomId); }}
        />
      )}
      {user && <MediaRepairApprovals open={mediaRepairOpen} onClose={() => setMediaRepairOpen(false)} />}

      {/* Nudge users stuck in an in-app WebView (Google app, etc.) into Chrome. Self-gates:
          renders nothing unless it detects a genuine embedded browser on Android. */}
      <InAppBrowserPrompt />

      {/* Start a Room composer (global overlay; opened via plajah:start-room) */}
      {showStartRoom && <StartRoomModal user={user} onClose={() => setShowStartRoom(false)} />}
      {showShuffle && <Suspense fallback={<div className="fixed inset-0 z-[9998] bg-black" />}><ShuffleView onClose={() => setShowShuffle(false)} /></Suspense>}

      {/* Smart Guide */}
      {user && !LAUNCHED_VIA_SHARE && (
        <Suspense fallback={null}>
        <SmartGuide
          view={view}
          enabled={smartGuideEnabled}
          onToggle={() => {
            const next = !smartGuideEnabled;
            setSmartGuideEnabled(next);
            updateUserProfile(user.uid, { smartGuideEnabled: next } as any).catch(() => {});
          }}
          isFirstTime={!hasSeenSmartGuide}
          onDismissFirst={() => {
            setHasSeenSmartGuide(true);
            updateUserProfile(user.uid, { hasSeenSmartGuide: true, smartGuideEnabled: true } as any).catch(() => {});
          }}
        />
        </Suspense>
      )}

      {/* Account Switcher */}
      <AccountSwitcher
        isOpen={showAccountSwitcher}
        onClose={() => setShowAccountSwitcher(false)}
        currentUser={user}
        linkedAccounts={linkedAccounts}
        onSwitchAccount={async (slot) => {
          const target = linkedAccounts.find(a => a.slot === slot);
          if (!target || target.uid === user?.uid) return;
          setShowAccountSwitcher(false);
          // Pre-select the target account so the switch lands on the right silo.
          await loginWithGoogle(target.email);
        }}
        onAddAccount={async () => {
          // Force the account chooser so a genuinely different account is added.
          const result = await loginWithGoogle();
          if (result) {
            const roster = upsertAccount({
              uid: result.uid, email: result.email, displayName: result.displayName,
              photoURL: result.photoURL, provider: result.providerData[0]?.providerId || 'google.com',
            });
            setLinkedAccounts(roster);
            updateUserProfile(result.uid, { linkedAccounts: roster } as any).catch(() => {});
          }
        }}
        onSignOut={async () => {
          setShowAccountSwitcher(false);
          await logout();
        }}
        hotSwitchSlot={hotSwitchSlot}
      />

      {/* Hot Switch Overlay */}
      <HotSwitchOverlay
        slot={hotSwitchSlot ?? 1}
        account={linkedAccounts.find(a => a.slot === hotSwitchSlot) as any}
        active={hotSwitchSlot !== null}
      />

      {/* Walkie-Talkie always-on standby HUD (renders only when Live Standby is enabled) */}
      <WalkieStandby selfUid={user?.uid} selfName={user?.displayName ?? undefined} />

      {/* Windows Native Photo Viewer / Universal Media Player */}
      {activatedNativeFile && (
        <NativePhotoViewer
          initialFile={activatedNativeFile}
          files={activatedNativeFolderFiles.length ? activatedNativeFolderFiles : [activatedNativeFile]}
          onClose={() => setActivatedNativeFile(null)}
          onBackToCatalog={() => {
            setActivatedNativeFile(null);
            setView('GLOBAL_PHOTOS');
          }}
          onSendToFabula={(f) => {
            setActivatedNativeFile(null);
            acceptHandoff('fabula', f);
            setView('FABULA');
          }}
          onSendToPixels={(f) => {
            setActivatedNativeFile(null);
            setPixelsPayload({ mediaUrl: f.url, fileName: f.name } as any);
            setView('PLAJAH_PIXELS');
          }}
          onSendToCrossover={(f) => {
            setActivatedNativeFile(null);
            acceptHandoff('crossover', f);
            setView('CROSSOVER');
          }}
          onSendToTela={(f) => {
            setActivatedNativeFile(null);
            setView('TELA');
          }}
        />
      )}

      {/* Desktop Project Launcher Overlay (Split Stage Cockpit) */}
      {showDesktopLauncher && (
        <DesktopLauncherOverlay
          isOpen={showDesktopLauncher}
          onClose={() => setShowDesktopLauncher(false)}
          user={user}
          userProfile={effectiveProfile}
          onNavigate={(targetView: string, detail?: any) => {
            setShowDesktopLauncher(false);
            if (detail?.docId) {
              try {
                window.dispatchEvent(new CustomEvent('plajah:openTela', { detail }));
              } catch {
                setView('TELA' as any);
              }
              return;
            }
            setView(targetView as any);
          }}
        />
      )}

      {/* Reello Universal Video Player Overlay (Reello, Taleo, Local Files, Asset HQ) */}
      {activeUniversalVideo && (
        <div className="fixed inset-0 z-[99999] bg-black">
          <ReelloUniversalVideoPlayer
            file={activeUniversalVideo.file}
            folderFiles={activeUniversalVideo.folderFiles}
            video={activeUniversalVideo.video}
            album={activeUniversalVideo.album}
            context={activeUniversalVideo.context}
            title={activeUniversalVideo.title}
            currentUser={user}
            onClose={() => setActiveUniversalVideo(null)}
            onUploadToReello={handleUploadLocalToReello}
          />
        </div>
      )}

      {activatedStageItem && (
        <Suspense fallback={null}>
          <PlajahMediaStage
            activeItem={activatedStageItem}
            playlist={activatedStagePlaylist}
            mode="lightbox"
            onSelectItem={next => setActivatedStageItem(next)}
            onClose={() => setActivatedStageItem(null)}
            onRevealInExplorer={item => {
              if (item.folderPath || item.fullPath) {
                try {
                  sessionStorage.setItem('plajah:pending-files-target', JSON.stringify({ folderPath: item.folderPath || '', fullPath: item.fullPath || '' }));
                } catch {}
              }
              setActivatedStageItem(null);
              setView('PLAJAH_DRIVE');
            }}
            onOpenCinemaPlayer={(item, siblings) => {
              setActivatedStageItem(null);
              setActiveUniversalVideo({
                file: { name: item.name, fullPath: item.fullPath || '', folderPath: item.folderPath, size: item.size || 0, lastModified: item.lastModified, url: item.url, mediaKind: 'VIDEO' },
                folderFiles: siblings.map(s => ({ name: s.name, fullPath: s.fullPath || '', folderPath: s.folderPath, size: s.size || 0, lastModified: s.lastModified, url: s.url })),
                context: 'LOCAL',
                title: item.name,
              } as any);
            }}
            onSendToChora={() => {
              setActivatedStageItem(null);
              setView('MUSIC');
            }}
          />
        </Suspense>
      )}

      {/* Media Plajah Player: Dedicated standalone-grade local player mode */}
      {isMediaPlajahMode && activeLocalMediaFile && (
        <MediaPlajahPlayer
          file={activeLocalMediaFile}
          folderFiles={localMediaFolderFiles}
          onExitToFrontRow={(trackPayload, albumPayload, seekTime) => {
            setIsMediaPlajahMode(false);
            setView('DASHBOARD');
            if (trackPayload && albumPayload) {
              playTrack(trackPayload, albumPayload, 'LIBRARY');
              if (seekTime && seekTime > 0) {
                setTimeout(() => seek(seekTime), 120);
              }
            }
          }}
          onUploadToReello={() => {
            setIsMediaPlajahMode(false);
            setView('VIDEOS');
          }}
          onAddToFabula={() => {
            setIsMediaPlajahMode(false);
            setView('FABULA');
          }}
          onSendToPixels={() => {
            setIsMediaPlajahMode(false);
            setView('PLAJAH_PIXELS');
          }}
          onSendToMelos={() => {
            setIsMediaPlajahMode(false);
            setView('MELOS');
          }}
        />
      )}

      {/* Plajah Plan everywhere — hidden while Stage Production Lock is active to prevent accidental navigation */}
      {user && !user.isAnonymous && !(stageProductionLocked && (view === 'AMBO' || view === 'AMBO_PRO')) && (
        <Suspense fallback={null}>
          <PlanScoutHost />
          <PlanCompanionHost view={view} />
          <ProductionRoomModalHost currentUserProfile={userProfile || undefined} />
        </Suspense>
      )}

      {/* Global Admin Visual WYSIWYG Site Editor, Pre-Wired Creative Tools, Councils & Live Telemetry HUD */}
      <AdminVisualSiteEditor
        currentView={view}
        onNavigate={(nextView) => setView(nextView)}
        isAdmin={
          userProfile?.role === 'admin' ||
          userProfile?.role === 'staff' ||
          user?.email === 'kmoody2003@gmail.com'
        }
        userEmail={user?.email}
      />

      </Suspense>
            </SpatialProvider>
                </CallProvider>
                </ActiveIdentityProvider>
                </NetworkMonitorProvider>
          </NotificationProvider>
              </PublishQueueProvider>
        </UploadProvider>
      </AchievementProvider>
        </PointsProvider>
      </BadgeProvider>
      </FediverseProvider>
    </ErrorBoundary>
  );
};

export default App;
