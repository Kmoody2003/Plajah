import type { AlbumMeta as ChoraAlbumMeta, TrackMeta as ChoraTrackMeta, AnimatedCover, TelaCoverLink, VisualsState as AlbumVisuals, ShowSetup } from './services/melos/beats/releaseDesk';
import type { ChatAttachment } from './services/chat/chatCore';
import type { MeetingRecapRef } from './services/meetings/meetingRecordingCore';
import type { MeetingInviteRef } from './services/meetings/meetingSchedule';


export interface Story {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerPhoto?: string;
  mediaUrl: string;
  mediaType: 'PHOTO' | 'VIDEO';
  caption?: string;
  photoDisplayDuration?: number; // seconds (default 5)
  timestamp: number;
  expiresAt: number; // timestamp + 24h
  /** Who it's shared with (services/audienceCore preset). Missing on stories made before audiences. */
  audience?: 'PUBLIC' | 'FOLLOWERS' | 'CLOSE_FRIENDS' | 'FAMILY' | 'COLLEAGUES' | 'ONLY_ME' | 'CUSTOM';
  audienceSpec?: import('./services/audienceCore').AudienceSpec;
  /** Viewers a non-public story is shared with — rules read this; never shown in the UI. */
  audienceUids?: string[];
  /** Lists the audience depends on (owner re-syncs when they change). */
  audienceLists?: string[];
  /** Legacy (pre-audience) view list. Views now live in stories/{id}/views, owner-only. */
  viewerIds?: string[];
  isPublic?: boolean;
  link?: string;
  backgroundColor?: string;
}

export interface InteractiveZone {
  id: string;
  type: 'PHOTO' | 'TEXT' | 'VINYL' | 'GAME_SCREEN';
  x: number; // percentage 0-100
  y: number; // percentage 0-100
  width: number; // percentage 0-100
  height: number; // percentage 0-100
  rotation?: number; // degrees
}

export interface PostThemeBackground {
  id: string;
  theme: 'SCRAPBOOK' | 'PHOTO_ALBUM' | 'MUSIC_PLAYER' | 'NEWSPAPER' | 'ARCADE';
  imageUrl: string;
  zones: InteractiveZone[];
  name: string;
  createdAt: number;
}

export interface MovieSpecialFeature {
  id: string;
  title: string;
  url: string;
  type?: 'BEHIND_THE_SCENES' | 'DELETED_SCENE' | 'INTERVIEW' | 'TRAILER' | 'OTHER';
}

export interface CastMember {
  id: string;
  actorName: string;
  characterName?: string;
  characterId?: string;
  role?: string;
}

export interface ProductionCredit {
  id: string;
  name: string;
  role: string;
  department: string;
}

export interface MovieMetadata {
  trailerUrl?: string;
  tagline?: string;
  cast?: string[];
  crew?: string[];
  castMembers?: CastMember[];
  productionCredits?: ProductionCredit[];
  releaseYear?: number;
  specialFeatures?: MovieSpecialFeature[];
}

/** Film/TV distribution + release choices, collected in the project uploader (folded in
 *  from the old "Distribute New Film" wizard) and refined later in the Film Distribution
 *  Hub. Stored on the Album as `filmDistribution`; legacy flags (isPaywalled/isAdSupported/
 *  price/isScheduled/releaseDate/earlyAccessEnabled/isPrivate) are also set from it. */
export interface FilmDistribution {
  /** FREE_FAST = ad-supported FAST channel; RENTAL/PURCHASE/HYBRID/PPV = paid. */
  model: 'FREE_FAST' | 'RENTAL' | 'PURCHASE' | 'HYBRID' | 'PPV';
  rentalPrice?: number;
  purchasePrice?: number;
  rentalWindowHrs?: 24 | 48 | 72;
  release: 'NOW' | 'SCHEDULED' | 'EARLY_ACCESS' | 'PRIVATE';
  releaseAt?: number;            // ms — for SCHEDULED
  fastChannel?: boolean;         // also run on the free 24/7 FAST channel
  watchParty?: boolean;          // host a premiere watch party
  contentRating?: string;        // G / PG / PG-13 / R / NC-17 / TV-MA …
  /**
   * How a BUYER receives the film once they own it (PURCHASE/HYBRID/PPV). Rentals
   * always stream in-app regardless of this. Default 'DOWNLOAD_OPEN' — the pro-consumer,
   * pro-indie stance: a real, downloadable, DRM-free file that plays in any player, with
   * ownership made portable + permanent by the OCME license credential (see
   * services/filmLicense.ts). Creators who need tighter control pick 'PLAJAH_ONLY'
   * (soft-encrypted, plays only in the Plajah player). Deliberately NOT a paid upsell:
   * one price includes the file — never charge extra to remove a restriction.
   */
  delivery?: 'DOWNLOAD_OPEN' | 'PLAJAH_ONLY';
  /**
   * Forensically watermark each downloaded copy with a per-buyer id (invisible or a
   * visible tag). Deters casual re-sharing without restricting legitimate use — the
   * traceability substitute for hard DRM. Default true; only meaningful when
   * delivery === 'DOWNLOAD_OPEN'.
   */
  watermark?: boolean;
  /** Limited-time buy price (Film Distribution Hub). Applied at checkout while the window is open. */
  promo?: { price: number; startsAt?: number | null; endsAt?: number | null } | null;
  /** ISO country codes the film is offered in; empty/undefined = worldwide. */
  territories?: string[];
  /** Fan-club members only. */
  membershipGated?: boolean;
}

/** An alternate cut/version of a film (extended, director's, unrated, …). The main film
 *  is tracks[0]; these are additional selectable versions the viewer can switch between. */
export interface FilmVersion {
  id: string;
  label: string;                 // "Director's Cut"
  type: 'THEATRICAL' | 'EXTENDED' | 'DIRECTORS' | 'UNRATED' | 'ALTERNATE' | 'OTHER';
  url: string;
  runtimeMin?: number;
  note?: string;
}

export interface TVSeason {
  id: string;
  number: number;
  episodes: Video[];
}

export interface Track {
  kind?: 'MUSIC' | 'HISTORIC' | 'SPEECH' | 'AUDIOBOOK' | 'PODCAST' | 'FIELD_RECORDING' | 'INTERVIEW';
  id: string;
  title: string;
  artist: string;
  artistId?: string; // Added artistId for radio/tips
  file?: File;
  url: string;
  duration?: number;
  videoUrl?: string;
  /** Mux streaming ids for video tracks (e.g. a MOVIE album's film). When set, the player
   *  streams from Mux and `url` may be empty. `muxUploadId` is the in-flight direct-upload id
   *  used to poll for the playback id after transcode. */
  muxUploadId?: string;
  muxPlaybackId?: string;
  muxAssetId?: string;
  /** Whether this item is audio or video (video files can land in a track list). */
  mediaKind?: 'AUDIO' | 'VIDEO';
  /** Sounds — the Reello video this track was extracted from ("use this sound" links Chora ↔ Reello). */
  soundOfVideoId?: string;
  images?: string[]; 
  lyrics?: string; 
  timeCodedLyrics?: { time: number; text: string }[];
  price?: number; // Price for individual purchase, 0 or undefined means free
  isPaywalled?: boolean; // If true, requires purchase to play/view
  license?: string; // Content license id (licensingService); defaults to All Rights Reserved
  syncLicenseFee?: number; // USD flat fee to license this track for sync (film/video) use; undefined/0 = not offered
  syncLicenseTerms?: string; // human-readable sync-license terms shown to the licensee
  genre?: string;
  isRadioEligible?: boolean; // Artist can opt-in
  isSlideshowEligible?: boolean; // Artist can opt-in
  likes?: number; // For radio ranking
  isExclusive?: boolean; // Members only content
  albumId?: string; // For personal collection grouping
  albumTitle?: string;
  folderPath?: string; // Locker: original folder path of the uploaded file (preserves structure)
  trackNo?: number; // Track number within its album (for correct album ordering)
  albumCover?: string;
  videoId?: string; // Linked music video ID
  playCount?: number;
  shareCount?: number;
  isGlobalArchive?: boolean; // Original work by artist
  isPersonalMedia?: boolean; // Uploaded by user for personal use
  isAdSupported?: boolean; // If true, plays ads at adMarkers
  rightsOwnerId?: string; // ID of the rights holder
  tags?: string[];
  adMarkers?: AdMarker[]; // Time codes for ad insertion
  podcastMetadata?: PodcastMetadata;
  artistNotes?: string[];
  hnsSlot1?: { url: string; title: string; uploadedAt: number };
  hnsSlot2?: { url: string; title: string; uploadedAt: number };
  isEclipsa?: boolean;
  eclipsaProjectJson?: string;  // IAMF authoring descriptor (from the Spatial Mixer) preserved with the release
  isAtmos?: boolean;    // Dolby Atmos / EC-3 JOC source — enables passthrough badge
  characterIds?: string[];                      // Characters featured in this song
  /** Credits, ISRC/ISWC, explicit flag, moods… set in the Mastering Desk (releaseDesk.ts TrackMeta). */
  trackMeta?: ChoraTrackMeta;
  /** The song's authored Pixels show (users/{uid}/plajahProjects/{id}). */
  pixelsProjectId?: string;
  trackCharacterImages?: Record<string, string>; // Per-song image override (characterId → imageUrl)
  originalUrl?: string; // Preserved original URL when track has been auto-converted for browser compatibility
  browserCompatUrl?: string; // Browser-optimized WAV URL (16-bit PCM, plays natively without decode fallback)
  browserCompatStatus?: 'pending' | 'converting' | 'done' | 'failed'; // Conversion state
  /** Precomputed DJ/waveform analysis (peaks + beat grid), computed once at upload and
   *  stored so the player, waveform, and DJ decks populate instantly with no on-play delay. */
  audioAnalysis?: AudioAnalysis;
}

/**
 * Precomputed audio analysis stored on a track. Small enough to live inline on the track
 * doc (peaks are downsampled). Feeds the scrolling waveform, beat grid, and DJ decks so
 * there is zero analysis/decoding delay when a track starts playing.
 */
export interface AudioAnalysis {
  version: number;       // bump to invalidate/recompute when the algorithm changes
  bpm: number;
  confidence: number;    // 0–1 beat-grid fit
  firstBeatSec: number;  // grid phase anchor
  duration: number;      // seconds
  /** Downsampled 0–1 peak amplitudes across the whole track (for waveform rendering). */
  peaks: number[];
  /** Beat timestamps in seconds. Capped to keep the doc small; DJ can re-derive from bpm+phase. */
  beats?: number[];
  /** Detected meter — beats per measure (4, 3, …). Persisted so the bar grid loads with the song. */
  beatsPerMeasure?: number;
  /** Time (seconds) of the first detected downbeat (beat 1 of a bar) — bar-line anchor. */
  downbeatSec?: number;
  /** Index into `beats` of the first downbeat. */
  downbeatIndex?: number;
  /** 0–1 confidence in the meter/downbeat estimate. */
  meterConfidence?: number;
  /** Decode sample rate — lets consumers rebuild a full BeatAnalysis without re-decoding. */
  sampleRate?: number;
  /** The song's shape (intro / verse / build / drop / breakdown / outro, energy curve, drops), from Music
   *  Intelligence at upload. Visualizers anticipate drops with it; see services/fabula/songMap.ts. */
  songMap?: import('./services/fabula/songMap').SongMap;
}

export type PhotoPrivacy = 'PRIVATE' | 'FRIENDS' | 'ALBUM_MEMBERS' | 'PUBLIC';

export interface PhotoExifMeta {
  camera?: string;
  lens?: string;
  focalLength?: string;
  aperture?: string;
  shutter?: string;
  iso?: string;
  dimensions?: string;
  dateTaken?: string;
}

export interface Photo {
  id: string;
  /** The OPTIMISED image — render this everywhere. Legacy rows still point at the original. */
  url: string;
  /** Grid-sized variant, present when the source was large enough to warrant one. */
  thumbUrl?: string;
  /** The untouched upload. Only editors and downloads should request it. */
  originalUrl?: string;
  /** Source pixel size — lets galleries reserve layout space and avoid reflow on load. */
  width?: number;
  height?: number;
  title?: string;
  description?: string;
  /** Upload time (ms). For timeline ordering/grouping, prefer `takenAt ?? timestamp`. */
  timestamp: number;
  /** Capture time extracted from EXIF DateTimeOriginal (or file.lastModified fallback), in ms. */
  takenAt?: number;
  ownerId: string;
  /** Legacy public flag — kept synchronized with `privacy === 'PUBLIC'` for Firestore queries. */
  isPublic?: boolean;
  /** Granular P1 privacy level; defaults to PUBLIC when `isPublic` is true, else PRIVATE. */
  privacy?: PhotoPrivacy;
  isGalleryEligible?: boolean;
  mediaType?: 'PHOTO' | 'VIDEO';
  /** Video duration in seconds (for timeline duration badges like 0:24). */
  durationSec?: number;
  /** File byte size for info panel and storage readout. */
  fileSize?: number;
  albumId?: string;
  likesCount?: number;
  favorites?: string[]; // UIDs
  tags?: string[];
  /** Human-readable place name or opt-in capture location label. */
  placeLabel?: string;
  /** Opt-in EXIF GPS coordinates; never shown to others when shared. */
  gps?: { lat: number; lng: number } | null;
  /** Cached camera/exposure EXIF metadata captured on upload. */
  exif?: PhotoExifMeta;
  /** Soft-delete timestamp (ms). Items stay in Recently Deleted for 30 days before permanent removal. */
  deletedAt?: number | null;
  /** Non-destructive PhotoDevelop recipe persisted on the photo document. */
  editRecipe?: import('./services/photoEditingService').PhotoEditRecipe | null;
  worldId?: string;     // Set when uploaded from the Worlds editor
  addedToLibrary?: boolean; // Whether it also appears in the user's personal library
  /** Optional ≤30s voice note from the photographer. Plays as proximity/spatial audio
   *  in the Walk-in gallery and via the ▶ button in a piece's full view. The 30s cap is
   *  enforced at creation time; consumers just play whatever URL is present. */
  audioNoteUrl?: string;
}

export interface PhotoAlbum {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  photoIds: string[];
  isPublic: boolean;
  privacy?: 'PRIVATE' | 'FRIENDS' | 'SHARED' | 'PUBLIC';
  coverPhotoId?: string;
  timestamp: number;
  order?: string[]; // For slideshow arrangement
}

/**
 * A shareable, self-contained photo EXPERIENCE (like sharing a Chora album).
 * Base fields mirror PhotoAlbum so an album can be promoted to a gallery for free
 * (see galleryService.galleryFromAlbum). All the presentation fields are optional so
 * older/album-derived records keep working.
 */
export interface PhotoGallery {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  photoIds: string[];
  /** Legacy public flag — kept working alongside the richer `visibility`. */
  isPublic: boolean;
  timestamp: number;
  /** Slideshow / hang order for the photos. */
  order?: string[];

  // ── presentation ─────────────────────────────────────────────
  /** Default view the gallery opens in. */
  viewType?: 'MODERN' | 'WALK' | 'PORTFOLIO';
  /** Cover art for the album-like share header. */
  coverImage?: string;
  /** Display name of the curator (denormalised for share cards). */
  curatorName?: string;
  /** Short one-line kicker under the title. */
  tagline?: string;
  /** Richer visibility model; `isPublic` stays in sync for legacy reads. */
  visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';

  // ── optional soundtrack (Chora) ──────────────────────────────
  soundtrackAlbumId?: string;
  soundtrackTrackId?: string;

  // ── 3D pieces for the Walk-in museum ─────────────────────────
  models3d?: { url: string; title?: string }[];

  /** Per-photo ≤30s voice notes, keyed by photoId → storage URL. Stored on the GALLERY
   *  (not the global Photo) so curators can annotate a gallery without mutating the shared
   *  photo record. GalleryView merges these onto each photo as `audioNoteUrl` at view time,
   *  feeding the Walk-in museum's proximity/spatial audio. */
  audioNotes?: Record<string, string>;

  /** Denormalised like count. */
  likesCount?: number;
}

/** A comment left on a gallery (photo_galleries/{id}/comments). */
export interface GalleryComment {
  id: string;
  galleryId: string;
  authorId: string;
  authorName?: string;
  authorPhoto?: string;
  text: string;
  timestamp: number;
}

export interface EventPhotoPool {
  id: string;
  eventId: string;
  ownerId: string;
  title: string;
  description?: string;
  mediaIds: string[];
  qrCodeUrl?: string;
  inviteLink?: string;
  timestamp: number;
}

export interface TVChannel {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  isAutoGenerated: boolean;
  curatedVideoIds: string[];
  liveStreamUrl?: string;
}

export interface WebApp {
  id: string;
  ownerId: string;
  developerName: string;
  title: string;
  description: string;
  url: string; // The link to the web app
  thumbnailUrl: string;
  screenshots: string[];
  videoTrailerUrl?: string;
  category: string;
  version: string;
  size: string; // e.g. "12.5 MB"
  rating: number; // 0-5
  reviewCount: number;
  installCount: number;
  timestamp: number;
  tags?: string[];
  isGlobalArchive?: boolean;
  state?: 'PUBLISHED' | 'IDLE' | 'INSTALLING' | 'RUNNING';
}

export interface AppReview {
  id: string;
  appId: string;
  userId: string;
  userName: string;
  userPhoto: string;
  rating: number; // 1-5
  comment: string;
  timestamp: number;
}

export interface Game {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  url: string; // Web-based game link
  thumbnailUrl: string;
  playCount: number;
  timestamp: number;
  tags?: string[];
}

export interface RadioAd {
  id: string;
  url: string;
  title: string;
  duration: number;
}

export interface BookPage {
  id: string;
  url: string; // Image URL for comic pages
  pageNumber: number;
}

export interface BookNote {
  id: string;
  bookId: string;
  userId: string;
  pageNumber?: number; // if undefined, it's a general note
  chapterId?: string;
  type: 'TEXT' | 'AUDIO' | 'LINK';
  content: string; // text, audio url, or link url
  timestamp: number;
}

export interface BookChapter {
  id: string;
  title: string;
  content?: string; // Text content
  url?: string; // PDF or EPUB URL
  audioUrl?: string; // For audiobook/narration
  pages?: BookPage[]; // For comics/graphic novels
  price?: number; // 0 or undefined means free
  isPaywalled?: boolean;
  description?: string;
  tags?: string[];
  format?: 'EPUB' | 'PDF' | 'TXT' | 'COMIC' | 'DOCX' | 'RTF' | 'FB2' | 'HTML' | 'MOBI' | 'DJVU' | 'FILE';
  fallbackUrl?: string; // tried if url fails to load (e.g. Gutenberg when Storage miss)
}

// ── Book Authoring Studio types ────────────────────────────────────────────────

export type StudioPageType = 'TEXT' | 'COMIC' | 'MANGA' | 'FULL_BLEED' | 'MEDIA' | 'COVER' | 'CHAPTER_BREAK';

export interface SpeechBubble {
  id: string;
  type: 'speech' | 'thought' | 'shout' | 'whisper' | 'narration' | 'sfx';
  text: string;
  /** Canonical text from the original script / Story Intelligence (preserved when editing creates an Alt Layer) */
  originalScriptText?: string;
  /** Edited text on the creator's Alt Layer */
  altText?: string;
  /** When true, originalScriptText turns off and altText is displayed; set false to return to the script version */
  useAltTextLayer?: boolean;
  x: number; y: number;   // percent of panel
  width: number;           // percent of panel
  scale?: number;          // optional bubble scale factor (default 1)
  tailDir?: 'bl' | 'br' | 'tl' | 'tr';
  fontSize?: number;
  character?: string;      // speaker tag (from script auto-flow / character tags)
  speakerName?: string;
}

export interface StudioPanel {
  id: string;
  x: number; y: number;       // percent of page canvas (0–100)
  width: number; height: number;
  imageUrl?: string;
  bgColor?: string;
  bubbles: SpeechBubble[];
  caption?: string;
  /** Canonical caption from the original script */
  originalScriptCaption?: string;
  /** Edited caption on the creator's Alt Layer */
  altCaption?: string;
  /** When true, originalScriptCaption turns off and altCaption is displayed */
  useAltCaptionLayer?: boolean;
  captionPos?: 'top' | 'bottom';
  /** Free-arranged caption X/Y/Width percentages inside the panel */
  captionX?: number;
  captionY?: number;
  captionWidth?: number;
  borderStyle?: 'solid' | 'thick' | 'double' | 'none' | 'gold' | 'neon';
  shape?: 'rect' | 'diag-left' | 'diag-right' | 'rounded' | 'circle-inset';
  sfxText?: string;
  originalScriptSfx?: string;
  altSfx?: string;
  useAltSfxLayer?: boolean;
  sfxX?: number;
  sfxY?: number;
  sfxStyle?: 'bold' | 'impact' | 'manga';
  /** Panel-wide text layer mode: 'alt' shows edited Alt Layer text, 'script' returns all bubbles/captions to original script version */
  textLayerMode?: 'alt' | 'script';
  aiPrompt?: string;
  // ── Interactive Frame Timecode Scrubber (±60s around panel frame) ──
  /** Current frame timecode in seconds in the source video */
  timecodeSeconds?: number;
  /** Original anchor timecode in seconds (allows scrubbing ±60s in both directions) */
  anchorTimecodeSeconds?: number;
  /** Formatted timecode string (e.g. "04:12.5") */
  timecode?: string;
  /** Master video URL — loaded ONCE by the shared video engine */
  sourceVideoUrl?: string;
  /** Mux playback ID for instant frame extraction & HLS playback */
  muxPlaybackId?: string;
  // ── Interactive Pan & Zoom Image Framing Inside Panel ──
  /** Horizontal pan offset percentage (-100 to 100, default 0) */
  imageOffsetX?: number;
  /** Vertical pan offset percentage (-100 to 100, default 0) */
  imageOffsetY?: number;
  /** Zoom scale factor inside panel (0.5 to 3.5, default 1.0) */
  imageScale?: number;
  // ── Live Cinemagraph / Video Loop (In/Out points on the single shared video, max 15s) ──
  /** Whether this panel loops a live video segment between loopInSeconds and loopOutSeconds */
  isVideoLoop?: boolean;
  /** Loop In point in seconds (read by the shared video player) */
  loopInSeconds?: number;
  /** Loop Out point in seconds (max loopInSeconds + 15s) */
  loopOutSeconds?: number;
  /** Cinemagraph playback mode */
  cinemagraphMode?: 'loop' | 'ping-pong' | 'subtle';
  // ── Council V4 Living Graphic Novel Architecture ──
  globalPanelNumber?: number;
  geometry?: string;
  framingCode?: string;
  samLayerEnabled?: boolean;
  editorialRationale?: string;
  captionHeader?: string;
}

export interface InteractiveEmbed {
  id: string;
  type: 'VIDEO' | 'AUDIO' | 'IMAGE' | 'HOTSPOT' | 'QUIZ';
  url?: string;
  label?: string;
  x?: number; y?: number;  // position on page (percent)
  trackId?: string;
  videoId?: string;
  quizData?: { question: string; options: string[]; answer: number };
}

export interface StudioPage {
  id: string;
  type: StudioPageType;
  order: number;
  // TEXT pages
  richText?: string;
  chapterTitle?: string;
  // COMIC / MANGA pages
  panels?: StudioPanel[];
  readingDir?: 'ltr' | 'rtl';
  colorMode?: 'color' | 'bw' | 'sepia';
  panelGutter?: number;
  // Council V4 Page Architecture Metadata
  actNumber?: number;
  slugline?: string;
  layoutGrammar?: string;
  activeLensName?: string;
  activeLensDesc?: string;
  timeRangeLabel?: string;
  summary?: string;
  // FULL_BLEED / COVER / MEDIA
  imageUrl?: string;
  mediaUrl?: string;
  mediaType?: 'IMAGE' | 'VIDEO' | 'AUDIO';
  overlay?: string;
  // Interactive embeds (any page type)
  embeds?: InteractiveEmbed[];
  // Metadata
  notes?: string;
  bgColor?: string;
}

export interface StudioBook {
  id: string;
  title: string;
  author: string;
  synopsis: string;
  genre: string;
  format: 'NOVEL' | 'GRAPHIC_NOVEL' | 'MANGA' | 'WEBTOON' | 'COMIC' | 'NON_FICTION' | 'ILLUSTRATED';
  coverImageUrl?: string;
  pages: StudioPage[];
  readingDir: 'ltr' | 'rtl';
  colorMode: 'color' | 'bw';
  defaultPageColor: string;
  createdAt: number;
  updatedAt: number;
  publishedAlbumId?: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  description: string;
  coverImage: string;
  chapters: BookChapter[];
  genre: string;
  price?: number; // Price for full book, 0 or undefined means free
  isPaywalled?: boolean;
  createdAt: number;
  tags?: string[];
  isGraphicNovel?: boolean;
}

/** Project Promo kit — creator-supplied promo assets for every promotion surface
 *  on the platform. All fields optional; consumers fall back down the chain
 *  (teaser → trailer → audio sample over key art → cover art) when a slot is empty.
 *  Uploaded via the "Project Promo" section of the content uploader; stored on the
 *  album doc so it survives full-overwrite republishes. */
export interface PromoKit {
  /** 1080×1920 (9:16) video ≤30s — landing panorama columns, story tease. */
  teaserLoopUrl?: string;
  /** 1920×1080 (16:9) video ≤90s — marquee hero, Taleo page, TV apps. */
  trailerUrl?: string;
  /** 48kHz stereo AAC/MP3, ~30s loop — Chora hover samples, rails. */
  audioSampleUrl?: string;
  /** 1500×1500 (1:1) still — archive tiles, rails, search. */
  keyArtUrl?: string;
  /** 1000×1500 (2:3) still — Taleo / Lorea poster surfaces. */
  posterUrl?: string;
  /** 2560×720 (32:9) still — rail headers, profile/org headers. */
  wideBannerUrl?: string;
  /** 1200×630 (1.91:1) still — link/OG share cards. */
  shareCardUrl?: string;
  /** 1920×1080 (16:9) still, 5% title-safe margin — TV billboards / FAST. */
  tvBillboardUrl?: string;
  updatedAt?: number;
}

export interface Album {
  /** Canonical visibility (services/visibility.ts). UNLISTED = anyone with the link, never listed. */
  visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
  unlisted?: boolean;
  formats?: Record<string, string>;
  id: string;
  ownerId?: string; // UID of the user who created it
  isDraft?: boolean;
  title: string;
  artist: string;
  /** Optional link to the Worlds Character this release is credited to (the "persona").
   *  Artist identity is independent of the owner's account display name — a user can
   *  release under any of their characters. `artist` stays the display string so every
   *  existing read keeps working; this just records which persona it belongs to. */
  artistCharacterId?: string;
  /** World the artistCharacterId lives in (characters are stored under worlds/{id}/characters). */
  artistWorldId?: string;
  artistBio?: string;
  artistImage?: string;
  artistFile?: File; // For direct upload
  /** The OPTIMISED cover — render this everywhere. Legacy rows still point at the original PNG. */
  coverImage: string;
  /** Grid-sized cover variant, for dense listings. */
  coverThumb?: string;
  /** The untouched artwork upload. Editors and downloads only. */
  coverOriginal?: string;
  coverFile?: File; // For direct upload
  headerImage?: string;
  /** Creator-supplied promo assets for platform promotion surfaces (see PromoKit). */
  promoKit?: PromoKit;
  description: string;
  linerNotes?: string;
  trackListLabel?: string;
  tracks: Track[];
  slideshow?: string[]; 
  slideshowFiles?: File[]; // For direct upload
  createdAt: number;
  themeColor: string;
  isPublic?: boolean;
  isPrivate?: boolean; // If true, only accessible in chats/groups or to owner
  isIntimateOnly?: boolean; // If true, only sendable inside intimate (couples) chats
  publishVideosToGallery?: boolean; // If true, album videos are mirrored to videos collection
  releaseDate?: number; // Timestamp for scheduled release
  isScheduled?: boolean; // Toggle for scheduling
  galleryUrl?: string; // Link to "Gallery Experience"
  genre?: string;
  price?: number; // Price for full album
  isPaywalled?: boolean;
  /** Artist's deliberate choice: non-buyers get a 30s preview only. Default off — priced music still streams in full and buying means owning/downloading it. */
  previewOnly?: boolean;
  /** Content license id (see services/licensingService ContentLicenseId).
   *  Defaults to All Rights Reserved when unset. Gated behind CONTENT_LICENSING. */
  license?: string;
  type?: 'MUSIC' | 'VIDEO' | 'BOOK' | 'PHOTO' | 'GAME';
  subType?: 'MOVIE' | 'TV_SERIES' | 'GRAPHIC_NOVEL' | 'PODCAST' | 'NOVEL' | 'PLAYLIST' | 'MIX' | 'AUDIOBOOK';
  /** Chora Mixes — a long-form DJ set built on the album framework (type:'MUSIC', subType:'MIX').
   *  The mix master is tracks[0]; the tracklist/cue points are optional segment markers. */
  mixMeta?: MixMeta;
  donationGoal?: number;
  donationCurrent?: number;
  socialLinks?: {
    twitter?: string;
    instagram?: string;
    spotify?: string;
    youtube?: string;
    website?: string;
  };
  musicVideos?: Video[];
  videoPlaylists?: VideoPlaylist[];
  seasons?: TVSeason[]; // For TV Series
  bookChapters?: BookChapter[];
  movieMetadata?: MovieMetadata; // Added for Movie Album type
  filmDistribution?: FilmDistribution; // Film/TV monetization + release (uploader → Taleo)
  /** Independent-author ebook submission (components/bookSubmit). delivery mirrors FilmDistribution.delivery: DRM-free by default, never a paid upsell. */
  /** Paid book whose readable content lives in the server-only vault (routes/bookVault.ts). */
  sealed?: boolean;
  /** Immutable versions of a sealed book's classic content (server-written). */
  bookVersions?: Array<{ versionId: string; createdAt: number; edition?: number; kind?: 'INITIAL' | 'CORRECTION' | 'MINOR' | 'NEW_EDITION'; notes?: string }>;
  /** Edition registry shared by the vault and Tela editions (services/bookEditions/policy.ts EditionRegistry). */
  bookEditions?: { current: number; list: Array<{ number: number; label?: string; publishedAt: number; upgrade: 'FREE' | 'PAID'; upgradePrice?: number }>; freeEditions: number[] };
  bookDistribution?: { delivery?: 'DOWNLOAD_OPEN' | 'PLAJAH_ONLY'; watermark?: boolean; submissionId?: string; language?: string; isbn13?: string; arkId?: string; wordCount?: number; aiDisclosure?: string; license?: string };
  /** Book upgraded to the full Tela stack (services/bookTela). Readers render the published Tela version; exports stay open-format (EPUB/PDF). */
  bookTela?: { enabled: boolean; docId: string; versionId?: string; upgradedAt: number; layoutPreference?: 'AUTO' | 'REFLOW' | 'FIXED'; enhancementCount?: number; /** Author's page-turn animation (services/lorea/pageTransitions AuthorPageTurn). Untrusted on read: run sanitizeAuthorPageTurn. Not exported: page turns only exist in the Lorea reader. */ pageTurn?: { style?: string; perChapter?: Record<string, string>; perPage?: Record<string, string> }; /** Write-once version stamps (edition/kind/notes stamped by the server). Which one a reader sees: services/bookEditions/policy.ts. */ versions?: Array<{ versionId: string; createdAt: number; edition?: number; kind?: 'INITIAL' | 'CORRECTION' | 'MINOR' | 'NEW_EDITION'; notes?: string }>; /** 'living' = the Tela edition carries a LivingBook (behaviours, music, narration); the album's bookChapters stay the flat pages (export version + fallback). docs/LIVING_PUBLISHING.md */ edition?: 'standard' | 'living'; hasLiving?: boolean; /** Copy of the newest version manifest (bundleUrl, byteLength, sha256...). Albums are publicly readable, so readers can load a living edition even when the telaVersions rules are not deployed. */ manifest?: Record<string, unknown>; /** Where the newest bundle lives when it is too big for a Firestore doc (gzip JSON in Cloud Storage). Informational: the reader follows telaVersions/{versionId}.bundleUrl. */ bundleUrl?: string };
  alternateVersions?: FilmVersion[]; // Extended / director's / unrated cuts (film)
  bookPreviewConfig?: {
    type: 'CHAPTERS' | 'PAGES';
    allowedChapterIds?: string[];
    allowedPageRange?: [number, number];
  };
  liveFeedUrl?: string; // Album-specific live feed
  isGlobalArchive?: boolean; // Original work by artist
  playCount?: number;
  shareCount?: number;
  isAdSupported?: boolean; 
  customVideoUrl?: string;
  rightsOwnerId?: string;
  tags?: string[];
  featuredMedia?: {
    url: string;
    type: 'IMAGE' | 'VIDEO';
  };
  relatedProjectIds?: string[]; // IDs of other albums/projects connected to the same IP
  /** Release metadata from the Mastering Desk: UPC, credits, explicit, moods, ℗/© lines. */
  releaseMeta?: ChoraAlbumMeta;
  /** A square GIF / ≤10 s loop that plays as the cover on the album page. */
  animatedCover?: AnimatedCover;
  /** A Tela document as the cover — interactive when `interactive` is set. */
  telaCover?: TelaCoverLink;
  /** Which face the album page shows: the still, the animated cover, or the Tela doc. */
  coverFace?: 'still' | 'animated' | 'tela';
  /** The artist's own visualizers + uploaded shaders for this album. */
  albumVisuals?: AlbumVisuals;
  /** How the album opens in Show Mode. */
  showSetup?: ShowSetup;
  /** The Melos production + mastering project this release was pressed from. */
  melosSource?: { prodId?: string; projectId: string };
  worldId?: string;
  timelineId?: string;
  characterIds?: string[];
  isSlideshowEnabled?: boolean; // Toggle for slideshow experience in player
  hideNSeekConfig?: HideNSeekConfig;
  /** Creator-approved silent visual billboard & custom background theme rotation (every 10–15 mins, no audio). */
  canvasSponsor?: AlbumCanvasSponsor;
  /** Optional Sponsor-to-Unlock vault that pays the creator 90% retail when fans unlock paywalled works via sponsor interaction. */
  sponsorUnlockVault?: SponsorUnlockVault;
  gameUrl?: string;
  gameFeatures?: Record<string, boolean>;
  gameScreenshots?: string[];
  gameVideoUrl?: string;
  allowPageSharing?: boolean;
  scriptData?: ScriptData;
  // Audius decentralized publishing
  publishToAudius?: boolean;        // artist toggled "publish to Audius"
  audiusPublishStatus?: 'pending' | 'publishing' | 'published' | 'failed';
  audiusPermalinks?: string[];      // one URL per track published to Audius
  audiusTrackIds?: Record<string, string>; // Plajah track id → Audius track id (retries skip these)
  audiusAlbumId?: string;           // the Audius album collection, once created
  audiusUrl?: string;               // where the release lives on Audius
  audiusError?: string | null;      // why the last publish didn't finish
  audiusPublishedAt?: number;
  // Early Access & Review Codes
  earlyAccessEnabled?: boolean;
  earlyAccessList?: EarlyAccessEntry[];
  reviewCodes?: ReviewCode[];
}

// ─── EARLY ACCESS ────────────────────────────────────────────────────────────

export interface EarlyAccessEntry {
  email?: string;                   // invited by email
  uid?: string;                     // invited by Plajah UID
  displayName?: string;
  addedAt: number;
  label?: string;                   // e.g. "Press", "Reviewer"
  codeUsed?: string;                // review code that was redeemed to grant access
}

export interface ReviewCode {
  id: string;
  albumId: string;
  code: string;                     // 8-char uppercase alphanumeric
  label: string;                    // e.g. "Press Copy #1", "Spotify Editorial"
  createdAt: number;
  expiresAt?: number;
  maxUses: number;                  // 1 = single use, 0 = unlimited
  useCount: number;
  isRevoked: boolean;
}

export interface EarlyAccessRequest {
  id: string;
  albumId: string;
  albumTitle: string;
  albumCover?: string;
  requesterId: string;
  requesterName: string;
  requesterPhoto?: string;
  creatorId: string;
  status: 'PENDING' | 'GRANTED' | 'DENIED';
  generatedCode?: string;           // set when creator grants access
  message?: string;                 // optional note from requester
  requestedAt: number;
  respondedAt?: number;
}

// ─── HIDE N SEEK ─────────────────────────────────────────────────────────────

export interface HideNSeekAlternate {
  id: string;              // "{parentTrackId}_slot{1|2}"
  albumId: string;
  parentTrackId: string;
  slot: 1 | 2;
  title: string;
  artist: string;
  url: string;
  duration?: number;
  uploadedAt: number;
}

export interface HideNSeekTrackConfig {
  trackId: string;
  enabled: boolean;
  slot1Id?: string;        // HideNSeekAlternate.id in slot 1
  slot2Id?: string;        // HideNSeekAlternate.id in slot 2
}

export interface HideNSeekWindow {
  id: string;
  startTime: string;       // "HH:MM" 24-h local time
  daysOfWeek: number[];    // 0 = Sun … 6 = Sat
}

export interface HideNSeekConfig {
  isEnabled: boolean;
  globalEnabled: boolean;  // true → every track with alts participates automatically
  windows: HideNSeekWindow[];   // max 3; each window lasts exactly 3 h, min 1 h apart
  trackConfigs: HideNSeekTrackConfig[];
  timezone?: string;       // IANA timezone string of the artist
  /** Allows listeners outside the 3-hour window to interact with a sponsor spot to unlock a 30-min personal hunt pass (90% to artist Stripe). */
  adKeyUnlockEnabled?: boolean;
  /** Optional sponsor bounty pool that pays both the artist and fans who discover hidden slots. */
  sponsorBounty?: HideNSeekSponsorBounty;
}

export interface AlbumCanvasSponsor {
  enabled: boolean;
  sponsorUid?: string;
  sponsorName: string;
  sponsorTagline?: string;
  artworkUrl: string;
  backgroundThemeUrl?: string;
  themeColor?: string;
  ctaLabel?: string;
  ctaUrl: string;
  intervalMinutes: 10 | 15;
  displayDurationSec?: number;
  hnsClueText?: string;
  rateUsd?: number;
  approvedAt?: number;
}

export interface HideNSeekSponsorBounty {
  enabled: boolean;
  sponsorUid?: string;
  sponsorName: string;
  sponsorUrl?: string;
  totalPoolCents: number;
  remainingPoolCents: number;
  fanBountyCentsPerDiscovery: number;
  completionJackpotCents?: number;
  goldenTicketTitle?: string;
  goldenTicketCode?: string;
  geoTriggerBusinessId?: string;
}

export interface SponsorUnlockVault {
  enabled: boolean;
  sponsorUid?: string;
  sponsorName: string;
  sponsorHeadline?: string;
  sponsorCtaUrl?: string;
  sponsorImageUrl?: string;
  unlockPriceCents: number;
  remainingUnlocks: number;
  totalUnlocksFunded: number;
}

export interface CuratorCoOpSlot {
  id: string;
  curatorUid: string;
  curatorName: string;
  creatorUid: string;
  creatorName: string;
  targetKind: 'ALBUM' | 'PRODUCT' | 'COURSE' | 'FILM' | 'BOOK';
  targetId: string;
  targetTitle: string;
  targetImageUrl: string;
  priceCents: number;
  curatorCommissionPct: number;
  createdAt: number;
}

export interface AdSyncBounty {
  id: string;
  sponsorUid: string;
  sponsorName: string;
  title: string;
  brief: string;
  upfrontBountyCents: number;
  adSpendRoyaltyPct: number;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
  createdAt: number;
}

export interface PatronageWallet {
  uid: string;
  pendingStripeBalanceCents: number;
  lifetimeDirectStripeCents: number;
  lifetimeEarnedCents: number;
  updatedAt: number;
}

export interface HideNSeekUserProgress {
  userId: string;
  albumId: string;
  discoveredAlternateIds: string[];
  updatedAt: number;
}

export interface HideNSeekStats {
  albumId: string;
  discoveryCount: Record<string, number>;   // alternateId → unique discovery count
  uniqueDiscovererIds: string[];
}

// ─────────────────────────────────────────────────────────────────────────────

export interface Universe {
  id: string;
  name: string;
  type: 'ON_PLATFORM' | 'ALLY';
  url?: string; // For ALLY
  coverImage?: string;
  description: string;
  createdAt: number;
}

export interface Episode {
  id: string;
  title: string;
  description: string;
  videoUrl?: string; // or content ID
  thumbnail?: string;
  duration: number; // in seconds
}

export interface Season {
  id: string;
  number: number;
  episodes: Episode[];
}

export interface TVSeries {
  id: string;
  title: string;
  description: string;
  coverImage?: string;
  genre: string;
  universeId: string; // Ref to Universe
  seasons: Season[];
}

export interface WorldBackgroundConfig {
  type: 'IMAGE' | 'VIDEO' | 'SLIDESHOW';
  images?: string[];           // For IMAGE or SLIDESHOW
  videoUrl?: string;           // For VIDEO
  slideshowInterval?: number;  // ms between slides (default 5000)
  opacity?: number;            // 0-1 overlay opacity
  blur?: boolean;
}

// Which Plajah tool a world entry originated from. Worlds is the shared hub:
// Lorea (books + scripts), FABULA, and the Worlds editor all read/write entries
// tagged with their source so data flows freely between them.
// 'GAME' = a first-party game or Game Studio (services/gameWorldBridge.ts).
export type WorldSourceApp = 'WORLD' | 'LOREA_BOOK' | 'LOREA_SCRIPT' | 'FABULA' | 'STORY_INTEL' | 'GAME';

export interface IPWorld {
  id: string;
  creatorId: string;
  name: string;
  description: string;
  coverImage: string;
  worldType: 'FICTION' | 'NON_FICTION';
  status?: 'DRAFT' | 'PUBLISHED';
  publishedAt?: number;
  parentWorldId?: string | null;
  timelineConfig: {
    startYear: number;
    endYear: number;
    unitName: string;
  };
  themeConfig: {
    primaryColor: string;
    secondaryColor: string;
    backgroundId: string;
    customBackgroundImage?: string;
    useFrostedGlassDefault?: boolean;
  };
  backgroundConfig?: WorldBackgroundConfig;  // Rich background imagery
  backgroundMusicAlbumId?: string;           // Album ID for ambient music
  backgroundMusicRadioArtistId?: string;     // Artist ID for radio stream
  assetIds: string[];
  characterIds: string[];
  loreIds: string[];
  timelineIds: string[];
  storyListIds: string[];
  moduleIds: string[];
  associatedClubIds: string[];
  graphConnections: GraphNodeConnection[];
  createdAt: number;
}

export interface GraphNodeConnection {
  sourceId: string;
  sourceType: 'WORLD' | 'CHARACTER' | 'LORE' | 'TIMELINE' | 'ALBUM' | 'VIDEO' | 'BOOK';
  targetId: string;
  targetType: 'WORLD' | 'CHARACTER' | 'LORE' | 'TIMELINE' | 'ALBUM' | 'VIDEO' | 'BOOK';
  relationshipType: string; // e.g. "LOVER", "BIRTHPLACE", "INSPIRED_BY"
}

export interface StoryList {
  id: string;
  worldId: string;
  name: string;
  description: string;
  assetIds: string[]; // Linked assets (movies, books, etc.)
  tags: string[]; // For intelligent association
}

export interface CharacterRelationship {
  characterId: string;
  characterName: string;
  type: 'FAMILY' | 'FRIEND' | 'RIVAL' | 'ALLY' | 'ENEMY' | 'ROMANTIC' | 'COWORKER' | 'ACQUAINTANCE' | 'MENTOR' | 'STUDENT';
  note?: string;
}

export interface CharacterJournalEntry {
  id: string;
  date: string;
  content: string;
  mood?: string;
}

// ── Character accounts: a character can become a first-class profile — a living digital avatar &
// chatbot, creator-driven, powered by Plajah's AI or the creator's own (BYO-AI). See
// docs/PLAJAH_CHARACTER_AVATARS_BLUEPRINT.md. Everything here is OFF until the creator turns it on.
export type CharacterAIProvider =
  | { kind: 'PLAJAH_MAI'; model?: string }                        // built-in brain, no setup
  | { kind: 'OPENAI'; model: string; keyRef?: string }            // creator's OpenAI key (server-vaulted ref)
  | { kind: 'ANTHROPIC'; model: string; keyRef?: string }         // creator's Claude key
  | { kind: 'WEBHOOK'; endpoint: string; authRef?: string };      // creator-hosted endpoint

export interface CharacterAccountConfig {
  enabled?: boolean;          // creator switched the public profile ON
  driverUid?: string;         // who may drive it (defaults to the world/character creator)
  handle?: string;            // @handle / vanity slug
  themeHue?: number;          // violet by default (~275°); creator may nudge within the purple band
  // Living-avatar / chatbot (later phases) — all creator-gated:
  aiEnabled?: boolean;        // chat is live
  persona?: string;           // extra personality appended to the derived, guardrailed system prompt
  greeting?: string;          // first line when a chat opens
  voiceId?: string;           // TTS voice for the living avatar
  provider?: CharacterAIProvider; // which brain powers it
  autoPost?: boolean;         // may post to its own feed (Phase 4)
  enabledAt?: number;
}

export interface Character {
  id: string;
  worldId: string;
  name: string;
  bio: string;
  imageUrl: string;
  role: string;
  stats?: Record<string, string | number>;
  tags: string[];
  appearanceAt: { projectId: string; timestamp: number }[];
  isPublished?: boolean;
  // World Hub: which tool created/synced this entry and an idempotency ref, so
  // Lorea (book/script), FABULA, and Worlds can share entries without
  // duplicating. Re-syncing matches on (sourceApp, sourceRefId).
  sourceApp?: WorldSourceApp;
  sourceProjectId?: string;
  sourceRefId?: string;
  // Non-destructive dedup: an entry is never deleted — when a duplicate is
  // merged/superseded it is flagged discarded and moved to the Discarded folder.
  discarded?: boolean;
  discardedAt?: number;
  discardedReason?: string;       // e.g. "merged_into:<id>"
  themeAlbumId?: string;
  themeTrackId?: string;
  actorName?: string;
  // Enhanced fields
  gallery?: string[];          // Additional portrait/scene images
  clips?: string[];            // Short video clips
  physicalStats?: {
    height?: string;
    weight?: string;
    age?: string;
    birthdate?: string;
    species?: string;
    alignment?: string;
  };
  lore?: string;               // Long-form lore / origin story
  relationships?: CharacterRelationship[];
  journalEntries?: CharacterJournalEntry[];
  playlistAlbumIds?: string[]; // Album IDs linked for character playlist
  playlistTrackIds?: string[]; // Specific track IDs
  modelUrl?: string;           // GLTF/GLB 3D model URL
  accentColor?: string;        // Character accent color
  ownerUid?: string;           // the creator who owns/drives this character (world creator by default)
  account?: CharacterAccountConfig; // present once the character has a profile account (creator-gated)
}

export interface LoreEntry {
  id: string;
  worldId: string;
  title: string;
  content: string;
  tags: string[];
  type: 'LOCATION' | 'ENVIRONMENT' | 'ITEM' | 'PLOT_POINT' | 'BACKSTORY' | 'EVENT' | 'FACTION' | 'CREATURE';
  conflictsDetected: string[];
  isPublished?: boolean;
  // World Hub: shared-source tagging + idempotency ref (see Character).
  sourceApp?: WorldSourceApp;
  sourceProjectId?: string;
  sourceRefId?: string;
  // Non-destructive dedup — never deleted; discarded entries move to the folder.
  discarded?: boolean;
  discardedAt?: number;
  discardedReason?: string;
  // Enhanced fields
  gallery?: string[];          // Images for this lore entry
  clips?: string[];            // Video clips
  modelUrl?: string;           // 3D model URL for props/locations
  coordinates?: { x: number; y: number; description?: string }; // Map coordinates
  linkedCharacterIds?: string[];
  linkedEventIds?: string[];
  ambientMusicAlbumId?: string; // Background music for this location
}

export interface Timeline {
  id: string;
  worldId: string;
  name: string;
  description?: string;
  color?: string;
  createdAt: number;
}

export interface TimelineEvent {
  id: string;
  worldId: string;
  timelineId: string;
  title: string;
  description: string;
  year: number;
  isPublished?: boolean;
  linkedCharacterIds?: string[];
  linkedLoreIds?: string[];
  linkedAssetIds?: string[];
  // Enhanced fields
  gallery?: string[];
  clips?: string[];
  locationRef?: string;        // LoreEntry ID of the location
  significance?: 'MINOR' | 'MAJOR' | 'PIVOTAL';
  tags?: string[];
  // World Hub tagging (see Character).
  sourceApp?: WorldSourceApp;
  sourceProjectId?: string;
  sourceRefId?: string;
  discarded?: boolean;
  discardedAt?: number;
  discardedReason?: string;
}


// Character appearance markers on a video timeline (creator-tagged)
export interface CharacterTimestamp {
  characterId: string;
  characterName: string;
  imageUrl?: string;
  timestamps: number[]; // seconds into the video
}

// "What If" interactive branching system
export interface WhatIfChoice {
  id: string;
  label: string;
  description?: string;
  jumpsToTimestamp?: number;     // seek to this second in the same video
  jumpsToVideoId?: string;       // alternate scene / ending video
  jumpsToVideoTimestamp?: number;
}

export interface WhatIfBranchPoint {
  id: string;
  videoId: string;
  timestamp: number;   // seconds — pauses playback here and shows the question
  question: string;
  choices: WhatIfChoice[];
  createdBy: string;
}

export interface Video {
  /** Canonical visibility (services/visibility.ts). UNLISTED = anyone with the link, never listed. */
  visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
  unlisted?: boolean;
  id: string;
  ownerId: string;
  title: string;
  url: string;
  embedUrl?: string; // Added for YouTube/Vimeo support
  file?: File;
  thumbnailUrl?: string;
  thumbnailFile?: File;
  coverImageUrl?: string;
  coverImageFile?: File;
  description?: string;
  /** Whole seconds, kept for back-compat and cheap reads. `timebase` is the authority — see below. */
  duration?: number;
  /**
   * REQUIRED STANDARD for anything scheduled or cut against time (FAST channels, the EPG, Fabula).
   * Exact float duration + real fps + frame count + SMPTE. Written at upload from the source file and
   * re-stamped authoritatively once Mux reports the asset. Consumers MUST branch on
   * isCompleteTimebase() and re-probe when it is absent — never substitute a default block.
   */
  timebase?: import('./services/mediaTimebase').MediaTimebase;
  playsCount?: number;
  price?: number;
  isPaywalled?: boolean;
  license?: string; // Content license id (licensingService); defaults to All Rights Reserved
  genre?: string;
  artist?: string; 
  isPrivate?: boolean;
  worldId?: string;
  characterIds?: string[];        // Characters from this world that appear in this video
  timelinePointYear?: number;     // In-universe year/timestamp this video is set in
  /** "Release later": hidden from everyone but the owner while `isScheduled && releaseDate > now` (services/releases/visibility.ts). */
  releaseDate?: number;
  isScheduled?: boolean;
  /** Creator's wording for the release-day feed post (components/release/ReleaseAnnouncementField.tsx). */
  releaseAnnouncement?: { enabled?: boolean; message?: string };
  likesCount?: number;
  commentsCount?: number;
  timestamp: number;
  tags?: string[];
  isAdSupported?: boolean;
  isAdFreeLocked?: boolean; // If true, and purchased, no ads
  allowInFastChannel?: boolean;
  adMarkers?: AdMarker[]; // Time codes for ad insertion
  muxPlaybackId?: string; // Mux streaming support
  muxAssetId?: string;
  muxUploadId?: string; // in-flight Mux direct-upload id, polled for the playback id after transcode
  /** A film in the owner's private locker (personal_videos): never shared, posted, or put in a Watch Party. */
  isPersonalMedia?: boolean;
  /** Locker film in the private library: its id only; plays through a signed link (hooks/useLockerPlayback). */
  privateVideoId?: string;
  podcastMetadata?: PodcastMetadata;
  /** Saved recording of a finished live stream — shown in Reello's "Past Live Streams". */
  isLiveRecording?: boolean;
  category?: 'MUSIC_VIDEO' | 'MOVIE' | 'TV_EPISODE' | 'TRAILER' | 'SHORT_FILM' | 'DOCUMENTARY';
  subType?: 'MOVIE' | 'TV_SERIES'; // Added subType to Video
  episodeNumber?: number; // Added for TV Series episodes
  seasonNumber?: number; // Added for TV Series episodes
  movieMetadata?: MovieMetadata;
  tvMetadata?: {
    seasonNumber?: number;
    episodeNumber?: number;
    seriesTitle?: string;
  };
  characterTimestamps?: CharacterTimestamp[];   // creator-tagged character appearances on timeline
  whatIfBranchPoints?: WhatIfBranchPoint[];     // interactive branch points
  isRello?: boolean;
  contentRating?: string;                       // G / PG / PG-13 / R / TV-MA … (maturity)
  /** Streaming subtitle/caption tracks (WebVTT). */
  subtitles?: { label: string; srclang: string; url: string; default?: boolean }[];
  /** Pre-rendered 9:16 master, preferred in the vertical/shorts feed when present. */
  verticalVideoUrl?: string;
  /** Reprise — this video remixes a licensed clip of another Reello video (source credit chip). */
  remixOfVideoId?: string;
  remixStartSec?: number;
  remixEndSec?: number;
  /** Sounds — the Chora track used as this short's sound ("use this sound"). */
  soundTrackId?: string;
  /** Picture shape, recorded at upload and again when Mux reports the asset (services/reello/shortForm). */
  aspectRatio?: 'VERTICAL' | 'SQUARE' | 'HORIZONTAL';
  /** The creator's own call: 'short' puts it in Shorts, 'long' keeps a vertical video out. Unset = decided by shape and length. */
  format?: 'short' | 'long';
  /** This Short was cut from that video (Story Intelligence). */
  shortOf?: string;
  /** Creator Passport provenance — so reused/remixed work always resolves to origin. */
  provenance?: { passportId?: string; originVideoId?: string; originOwnerId?: string; stampedAt?: number };
  /** Skip-intro / skip-recap timeline markers (seconds). */
  skipIntro?: { start: number; end: number };
  skipRecap?: { start: number; end: number };
  /** Live Premiere support — like YouTube Live Premiere (with synchronized playback, countdown & pre-roll). */
  isPremiere?: boolean;
  premiereStartTime?: number;
  premiereConfig?: PremiereConfig;
}

export type PremiereStatus = 'SCHEDULED' | 'COUNTDOWN' | 'PRE_ROLL' | 'LIVE' | 'ENDED';
export type PremiereCountdownTheme = 'cinematic' | 'cyber' | 'classic' | 'space' | 'gold' | 'minimal';

export interface PremiereConfig {
  isPremiere: boolean;
  premiereStartTime: number; // Unix timestamp in ms
  countdownDurationSec?: number; // e.g. 10, 30, 60, 120 (default 120s)
  countdownTheme?: PremiereCountdownTheme;
  preRollUrl?: string; // Optional pre-roll teaser / trailer clip played during countdown or right before main video
  preRollDurationSec?: number;
  preRollTitle?: string;
  chatEnabled?: boolean; // Live chat during countdown and premiere
  allowSeekAhead?: boolean; // Prevent forward seeking ahead of current live offset (default false)
  remindUserIds?: string[]; // UIDs of viewers who set a reminder
  status?: PremiereStatus;
  initialViewerCount?: number;
}

export interface VideoLike {
  id: string;
  videoId: string;
  userId: string;
  timestamp: number;
}

export interface VideoComment {
  id: string;
  videoId: string;
  userId: string;
  userName: string;
  userPhoto: string;
  text: string;
  timestamp: number;
  parentId?: string; // For replies
  /** Creator reply-with-video — this comment is answered by a short, threading the two. */
  replyVideoId?: string;
  gifUrl?: string;
  /** Composer media (photo / video / voice note). */
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  mediaTimestamp?: number;
}

export interface VideoPlaylist {
  id: string;
  ownerId: string;
  ownerName?: string;
  ownerPhoto?: string;
  title: string;
  description?: string;
  videoIds: string[];
  videos?: Video[];
  thumbnailUrl?: string;
  isPrivate?: boolean;
  isDraft?: boolean;
  isPublic: boolean;
  /** YouTube-style "Unlisted": readable by link but hidden from public browse. */
  unlisted?: boolean;
  /** Canonical visibility (services/visibility.ts); the legacy flags are written alongside it. */
  visibility?: 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
  /** Auto-managed system playlists (Watch Later). Not user-deletable. */
  system?: 'WATCH_LATER';
  updatedAt?: number;
  timestamp: number;
}

export interface Comment {
  id: string;
  author: string;
  text: string;
  timestamp: number;
  trackId?: string;
  videoId?: string;
  uid?: string | null;
  parentId?: string;
  mediaTimestamp?: number;
  gifUrl?: string;
  /** Composer media (photo / video / voice note). */
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
}

export interface Review {
  id: string;
  productId: string;
  userId: string;
  userName: string;
  userPhoto: string;
  rating: number; // 1-5
  comment: string;
  timestamp: number;
}

export interface MerchItem {
  id: string;
  ownerId: string; // Artist or Brand ID
  title: string;
  description: string;
  price: number;
  salePrice?: number;
  imageUrl: string;
  videoUrl?: string; // Video for product page
  category: 'APPAREL' | 'MUSIC' | 'ACCESSORY' | 'DIGITAL' | 'COLLECTIBLES' | 'MEDIA';
  stock: number;
  timestamp: number;
  rating?: number;
  reviewCount?: number;
  isDigitalAsset?: boolean;
  linkedAssetId?: string; // ID of Track or Video if it's a media asset
  worldId?: string; // ID of the specific World this item belongs to
  // ── Rich product-page fields (managed in Store Manager) ──
  images?: string[];                                // gallery beyond imageUrl
  features?: string[];                              // bullet highlights
  specs?: { label: string; value: string }[];       // details / dimensions / material
  colorOptions?: { name: string; hex: string }[];   // swatch selector
  sizeOptions?: string[];                            // size selector
  isClothing?: boolean;                             // enables AI try-on
  // Printful fulfillment fields
  printfulSyncProductId?: number;
  printfulVariantId?: number;
  fulfillmentSource?: 'printful' | 'gelato' | 'manual' | 'external'; // 'external' = linked web store
  externalStoreUrl?: string; // e.g. Shopify/WooCommerce product URL
}

export interface UserRevenue {
  donations: number;
  merch: number;
  adRevenue: number;
  subscriptions: number;
  // Film distribution revenue
  filmRentals?: number;
  filmPurchases?: number;
  filmPPVTickets?: number;
  filmFastAdIncome?: number;
  filmReviewCodeLicenses?: number;
  cryptoWallet?: {
    bitcoin?: string;
    ethereum?: string;
    solana?: string;
  };
}

export interface FilmVideoAnalytics {
  videoId: string;
  title: string;
  completionRate: number;       // 0–1
  avgWatchDuration: number;     // seconds
  dropOffSegments: { pct: number; dropOffRate: number }[]; // pct 0-100 in 10% steps
  rentalCount: number;
  purchaseCount: number;
  ppvCount: number;
  uniqueViewers: number;
  sourceAttribution: { source: string; conversions: number }[];
}

export interface StoreSettings {
  isEnabled: boolean;
  useExternalStore: boolean;
  externalStoreUrl?: string;
  showDemoContent?: boolean;
}

export interface Donation {
  id: string;
  fromId: string;
  fromName: string;
  toId: string;
  albumId?: string;
  amount: number;
  message?: string;
  timestamp: number;
  // Church giving
  churchId?: string;
  fund?: string;
  recurring?: boolean;
}

export interface PrivateBoard {
  id: string;
  ownerId: string;
  name: string;
  createdAt: number;
  items: BoardItem[];
}

export interface BoardItem {
  id: string;
  type: string; // 'ALBUM', 'TRACK', 'POST', 'ARTICLE', 'BOOK', 'MOVIE', 'CUSTOM'
  contentId: string;
  x: number;
  y: number;
  width?: number;
  payload: any; // e.g. { title, imageUrl, snippet }
}

export interface SidebarItemConfig {
  id: string;
  order: number;
  isVisible: boolean;
}

/**
 * The kind of account. This is the SINGLE source of truth for account identity —
 * the legacy `isArtist`/`isBrandAdmin`/… booleans on UserProfile are derived from
 * it (see services/accountCapabilities.ts). Persist changes via
 * backendService.updateAccountType() so the enum and the derived flags never drift.
 */
export type AccountType =
  | 'FAN' | 'ARTIST' | 'BRAND' | 'WRITER' | 'STUDENT' | 'TEACHER'
  | 'PARTNER' | 'ORGANIZATION' | 'ATHLETE' | 'PARENT' | 'CHILD' | 'CLERGY'
  // A managed, business-owned employee profile (no personal login of its own).
  | 'EMPLOYEE' | 'INSTRUCTOR';

// Relationship status shown on a profile. Only the "partnered" statuses (everything
// except SINGLE) can gate Nibbles, and only with a linked partner.
export type RelationshipStatus =
  | 'SINGLE' | 'DATING' | 'ENGAGED' | 'MARRIED' | 'PARTNERED' | 'COMPLICATED';

// Per-user notification preferences. `push` is the master switch; the rest gate push
// by category (in-app notifications are always created — these govern push delivery).
// Absent/undefined means enabled (opt-out model), so existing users default to "all on".
export interface NotificationPrefs {
  push?: boolean;      // master: turn off all push
  messages?: boolean;  // DMs / chat
  social?: boolean;    // likes, comments, follows, mentions
  content?: boolean;   // new posts/videos/releases from followed creators
  system?: boolean;    // account + system updates
}

// ── Business → customer messaging (non-SMS first: in-app push + the notification inbox). A customer
// opts in per business, split into TRANSACTIONAL (order/account) and PROMO (deals) so consent is
// granular — the same split the later SMS phase's TCPA consent needs. Stored at
// businesses/{businessUid}/subscribers/{customerUid}.
export interface BusinessSubscription {
  customerUid: string;
  businessUid: string;
  transactional?: boolean;   // order-ready, account updates (informational)
  promo?: boolean;           // deals & marketing
  push?: boolean;            // deliver via push/in-app (Phase 1)
  email?: boolean;           // deliver via email (Phase 1)
  optInAt?: number;
}

export interface BusinessBroadcast {
  id: string;
  businessUid: string;
  category: 'TRANSACTIONAL' | 'PROMO';
  title: string;
  body: string;
  link?: string;             // in-app deep-link target
  sentAt: number;
  recipientCount: number;
}

/** What a creator can put in the profile marquee's Featured Project slot. The kinds map to the
 *  content the profile already loads — albums (music / podcast / book), Reello videos and
 *  articles — so featuring something never needs an extra fetch. */
export type FeaturedProjectKind = 'ALBUM' | 'VIDEO' | 'ARTICLE';
export interface FeaturedProjectRef {
  kind: FeaturedProjectKind;
  id: string;
  /** When the creator pinned it — shown as "Artist pick" provenance, and lets us tell a
   *  deliberate pick from the most-recent-release fallback. */
  setAt: number;
}

/**
 * A creator's own internet-radio station brought on-platform by pasting its public stream URL.
 *
 * Lives in the `linked_stations` Firestore collection (public read, owner write) so it can appear
 * in the Radio directory (LiveRadioBrowser "Creator Stations" shelf) and on the owner's profile
 * alongside their other broadcasting. Playback goes through the shared RADIO transport, so a linked
 * station behaves like every other station on the platform. Verified best-effort at link time —
 * see services/linkedStations.ts. Writes must strip `undefined` (Firestore rejects it).
 */
export interface LinkedRadioStation {
  id: string;
  ownerUid: string;
  ownerName: string;
  ownerAvatar?: string;
  name: string;
  /** The public stream URL the owner already broadcasts on (played straight through the transport). */
  streamUrl: string;
  homepage?: string;
  favicon?: string;
  tags: string[];
  country?: string;
  countryCode?: string;
  language?: string;
  genre?: string;
  /** Best-effort at link time (guessed from the URL) or user-declared. */
  codec?: string;
  bitrate?: number;
  /** The stream is an HLS (.m3u8) playlist rather than an ICY/progressive stream. */
  isHls: boolean;
  /** URL is https — an http-only stream is blocked as mixed content on the https app. */
  isSecure: boolean;
  /** The last verification actually reached playable audio. */
  lastCheckOk: boolean;
  verifiedAt: number;
  createdAt: number;
  updatedAt: number;
}

export type BroadcastDestinationKind = 'restream' | 'youtube' | 'twitch' | 'facebook' | 'kick' | 'custom';

/**
 * A place an account can simulcast a broadcast out to — Restream, or a platform's RTMP directly.
 *
 * SECRET-BEARING: `streamKey` is a credential, so these live in `broadcast_destinations/{uid}`
 * (owner-only READ, unlike the public `linked_stations`). Configured in any host; the actual RTMP
 * push runs where the host can do it — the desktop/Capacitor app today (see
 * services/mediaEngine/capabilities.ts), a server relay later. Supports both models the owner chose:
 * Restream as one destination AND direct per-platform RTMP side by side.
 */
export interface BroadcastDestination {
  id: string;
  kind: BroadcastDestinationKind;
  label: string;
  rtmpUrl: string;
  streamKey: string;
  enabled: boolean;
  createdAt: number;
}

/** A TV+ channel a viewer starred. `key` is stable across sessions (see services/fast/channelBranding.favoriteKey);
    the rest is a snapshot so the profile row can render without loading the guide. */
export interface FavoriteChannel {
  key: string;
  name: string;
  number?: string;
  logoUrl?: string;
  ownerId?: string;
  plajahId?: string;
  sourceId?: string;
  addedAt: number;
}

export interface RadioPreset {
  id: string;              // station id (e.g. 'plajah-fm', 'artist-<uid>', or Radio Browser uuid)
  name: string;            // station name
  detail?: string;         // description / tags / country
  image?: string;          // artwork / favicon
  origin: 'On Plajah' | 'Worldwide';
  streamUrl?: string;      // live stream URL if external
  country?: string;
  tags?: string[];
  artistId?: string;       // if an on-plajah artist station
  addedAt: number;
}

export interface UserProfile {
  uid: string;
  /** Chora recent-listens history synced across devices (see services/listenHistoryService). */
  choraRecents?: any[];
  /** Private account: following requires approval (follow_requests). See services/socialSafetyService. */
  isPrivate?: boolean;
  /** Signed in through the Elevate door: the Elevate landing is their default view (services/portalEntry). */
  elevateHome?: boolean;
  displayName: string;
  photoURL: string;
  email: string;
  /** Org roles this person chose to show on their personal profile (no limit on how many orgs). */
  orgAffiliations?: OrgAffiliation[];
  /** For ORGANIZATION / BRAND accounts: the Organization this account IS. */
  linkedOrgId?: string;
  radioPresets?: RadioPreset[];
  favoriteChannels?: FavoriteChannel[];
  bio?: string;
  /** Public destinations shown in the profile's “Find me online” row. OAuth tokens
   *  never belong here; these are public profile, artist, channel, and storefront URLs. */
  socialLinks?: {
    website?: string;
    instagram?: string;
    facebook?: string;
    tiktok?: string;
    youtube?: string;
    linkedin?: string;
    twitch?: string;
    discord?: string;
    spotify?: string;
    appleMusic?: string;
    amazonMusic?: string;
    soundcloud?: string;
    bandcamp?: string;
  };
  followerCount: number;
  followingCount: number;
  /** @deprecated LEGACY + never written. The source of truth is the `follows` collection:
   *  use `useFollowing(uid)` (hooks/useFollowing.ts) or `fetchFollowingIds(uid)`. */
  following?: string[];
  // ─── People discovery (services/discoveryService, components/discovery/DiscoverySettings) ───
  /** Opt OUT of being suggested to other people. Default false (suggestable). */
  hideFromSuggestions?: boolean;
  /** Opt IN (default false) to region matching. Used only when BOTH people opted in. */
  discoverByRegion?: boolean;
  /** Coarse, user-typed region such as 'Detroit, MI'. Never derived from weather/GPS. */
  discoveryRegion?: string;
  /** Normalised discoveryRegion (lowercase, no punctuation) — query key for 'Near me'. */
  discoveryRegionKey?: string;
  /** Recipient opt-OUT of "Say hi" greetings (default: allowed). */
  sayHiOptOut?: boolean;
  /** Volunteer "welcome committee" member: greets brand-new accounts. */
  isWelcomeAmbassador?: boolean;
  friendsCount?: number;
  joinedAt?: number;
  // Weather location shown on the profile card — captured from the owner's device on their own
  // profile and reused so VISITORS see the owner's local weather (not their own). City is stored but
  // only displayed to others when showWeatherCity is opted in (private by default).
  weatherLat?: number;
  weatherLon?: number;
  weatherCity?: string;
  showWeatherCity?: boolean;
  // Creator-set rates for businesses to book cross-promo / commercials on the creator's radio &
  // FAST channels (the creator names the price). Businesses browse the artist directory and request.
  promoRates?: {
    acceptsPromo?: boolean;   // creator is open to business promo bookings
    radioAd?: number;         // $ for a commercial spot on their Artist Radio
    fastAd?: number;          // $ for a spot/placement on their FAST channel
    crossPromo?: number;      // $ for a cross-promotion (shoutout/post/feature)
    albumCanvasAd?: number;   // $ for silent visual billboard + background theme rotation on an album (every 10–15 mins)
    hnsSponsor?: number;      // $ for sponsoring a 3-hour Chora Hide & Seek treasure hunt window
    sponsorUnlock?: number;   // $ to fund a Sponsor-to-Unlock patronage vault on paywalled works
    worldGalleryPatron?: number; // $ to underwrite a 3D Walk-in Gallery wing or IPWorld billboard
    notes?: string;
  };
  isArtist?: boolean; // True if they have uploaded content
  merch?: MerchItem[];
  acceptsTips?: boolean;
  tipGoal?: number;
  tipCurrent?: number;
  payItForwardOptIn?: boolean;
  payItForwardWinsMonth?: number;
  payItForwardWinsYear?: number;
  lastPayItForwardWinTimestamp?: number;
  photos?: Photo[];
  photoAlbums?: PhotoAlbum[];
  tvChannel?: TVChannel;
  games?: Game[];
  apps?: WebApp[];
  library?: string[]; // Track IDs of other people's music
  /** Saved tracks that don't live in a public Chora album (Audius), keyed by track id — services/postMusicActions. */
  libraryExternal?: Record<string, import('./services/postMusicActions').LibraryTrackSnapshot>;
  /** Chora tracks the user favorited (the heart on a music post / player). */
  favoriteTrackIds?: string[];
  personalTracks?: Track[]; // Uploaded personal music
  personalPlaylists?: Playlist[]; // User created playlists
  activeEngagementScore?: number; // For radio ranking
  membershipConfig?: ArtistMembershipConfig;
  activeMemberships?: string[]; // Artist IDs where user is a member
  /** Canonical background slideshow. (A dead duplicate previously also lived under
   *  uiSettings — removed; nothing read it.) */
  backgroundSlideshow?: {
    enabled: boolean;
    items: { id: string; url: string; type: 'PHOTO' | 'VIDEO' }[];
  };
  fcmToken?: string;               // legacy single web token
  fcmTokens?: string[];            // every registered device (web + native installs)
  notificationPrefs?: NotificationPrefs;
  brandColor?: string;
  uiSettings?: {
    chatIconPosition?: { x: number; y: number };
    isChatIconPinned?: boolean;
    lastTheme?: ThemeType;
    /** 'auto' = follow the device's light/dark setting (lastTheme then holds the last manual pick). */
    themeMode?: 'auto' | 'manual';
    /** Per-app look overrides (services/theme/themePrefs.ts). Only explicit choices are stored. */
    appThemes?: Partial<Record<'chora' | 'reello' | 'cinema' | 'stage' | 'fabula' | 'tela' | 'lorea', 'follow' | 'auto' | 'light' | 'dark'>>;
    isSpatialModeEnabled?: boolean;
    audiusEnabled?: boolean;
    syncedFolders?: { id: string; name: string }[];
  };
  /** A connected Audius account ("Log in with Audius"). PUBLIC identity only — the OAuth
   *  access/refresh tokens stay device-local in localStorage and are never written here.
   *  `null` once disconnected. See services/audiusAuth.ts. */
  audiusAccount?: {
    userId: string;
    handle: string;
    name: string;
    profilePicture?: string;
    verified: boolean;
    connectedAt: number;
  } | null;
  pinnedItems?: { id: string; refId: string; type: 'POST' | 'VIDEO' | 'AUDIO' }[];
  /** The ONE project the creator puts forward in the profile marquee (the header card).
   *  Unset/null = the marquee falls back to the account's most recent release, so the slot
   *  is never empty. Cleared with `null`, NEVER `undefined` — an undefined field value
   *  throws on a Firestore write. */
  featuredProject?: FeaturedProjectRef | null;
  fastChannelEnabled?: boolean;
  liveStreamConfig?: {
    streamUrl: string;
    fastChannelUrl?: string;
    /** Legacy either/or selector. Superseded by per-feed `liveFeeds[].isActive` + `fastActive`.
     *  Still written on save (derived) so older surfaces that read it keep working. */
    activeStreamType?: 'LIVE' | 'FAST';
    /** Live feed URLs the account can run — each with its OWN active/inactive toggle. Live feeds
     *  and the FAST channel are additive: any number of feeds AND the FAST channel can be active
     *  at the same time (no longer either/or). */
    liveFeeds?: { id: string; name?: string; url: string; source?: string; isActive: boolean }[];
    /** Whether the FAST channel URL is broadcasting — independent of the live feeds. */
    fastActive?: boolean;
    title: string;
    /** Aggregate "is this account on air at all" — derived on save = fastActive || any liveFeed active. */
    isActive: boolean;
    source: string; // e.g., 'YouTube', 'Twitch', 'Custom', 'MUX'
    muxStreamId?: string;
    muxPlaybackId?: string;
    streamKey?: string;
    rtmpUrl?: string;
  };
  interestsNotebook?: string;
  publicInterests?: string[];
  privateInterests?: string[];
  interestAlgorithmProfile?: string;
  coverArt?: string;
  customPhotoURL?: string;
  mailingListCount?: number;
  sidebarConfig?: SidebarItemConfig[];
  hiddenSections?: string[];
  savedThemePresets?: string[];
  activeThemePresetId?: string;
  /** Custom-background controls (services/backgroundControls.ts). */
  bgSource?: 'auto' | 'image' | 'video';
  bgThemeOpacity?: number;
  bgBlend?: string;
  bgBlurPx?: number;
  bgFrostPct?: number;
  bgVeilPct?: number;
  bgUiAlphaPct?: number;
  /** Personal custom theme (palette + background + pack). Cloud-saved with the profile. */
  themeSpec?: ThemeSpec;
  videos?: Video[];
  videoPlaylists?: VideoPlaylist[];
  articles?: Article[];
  favoriteSportsTeams?: string[];
  favoriteScienceFields?: string[];
  favoriteCoins?: string[];
  favoriteStocks?: string[];
  radioSettings?: {
    enabled: boolean;
    stationName?: string;
    stingers: string[]; // URLs
    ads: string[];      // URLs
    stingerFrequency: number;
    adFrequency?: number; // Added for ad playback logic
    /** When true the station plays ONLY this artist's own music (no collaborator/pool mixing) — the
     *  opt-in "auto-filter to my own catalogue" for a personal station driven by the Plajah FM engine. */
    ownMusicOnly?: boolean;
    otherCreators?: string[]; // UIDs of other creators to play on this station
    exclusiveContentIds?: string[]; // IDs of Tracks/Videos for members
    scheduledEvents?: {
      id: string;
      title: string;
      startTime: number;
      type: 'LIVE_TALK' | 'LIVE_STREAM';
    }[];
  };
  accountType?: AccountType;
  /** Athlete-account fields (accountType === 'ATHLETE'). The sports/chain layer reads these. */
  athleteSport?: 'FOOTBALL' | 'BASKETBALL' | 'SOCCER' | 'BASEBALL' | 'VOLLEYBALL' | 'HOCKEY' | 'TRACK' | 'OTHER';
  athletePosition?: string;
  athleteJersey?: number;
  athleteSchool?: string;
  athleteState?: string;
  athleteClassYear?: number;

  // ─── Employee (accountType 'EMPLOYEE') — a business-managed work identity ────
  /** True for a managed, business-owned employee profile (no personal login of its own). */
  isEmployee?: boolean;
  /** The org (business) that owns/employs this managed profile. */
  employerOrgId?: string;
  /** uid of the owner/admin who created this managed employee profile. */
  managedByUid?: string;
  /** When a real user claims/links this managed profile, their uid — links it into their switcher. */
  claimedByUid?: string;
  /** Elevate: this managed profile is a PRE-PROVISIONED member/staff account (users/prov_…) that a real
   *  person claims with their member ID or email. Shares the isEmployee/employerOrgId plumbing so rules,
   *  rosters and chat treat it as a managed identity until it is claimed. */
  isProvisioned?: boolean;
  /** Member ID this provisioned profile answers to (mirrors the chmsPeople record). */
  provisionedMemberNumber?: string;
  /** Org role key the seat was provisioned with (services/elevateRoles). */
  provisionedRoleKey?: string;

  // ─── Family / child-safety (accountType 'PARENT' | 'CHILD') ─────────────────
  /** True when this account may appear in list queries. Never set on a child (firestore.rules). */
   listable?: boolean;
  /** True for a managed child account. Safe defaults are applied regardless of who edits. */
  isChild?: boolean;
  /** uid of the managing parent/guardian (set on a CHILD account). */
  guardianUid?: string;
  /** uids of the children a PARENT account manages. */
  childUids?: string[];
  birthYear?: number;
  /** Per-account safety + screen-time settings. A child's are owned by the guardian. */
  parentalControls?: ParentalControls;
  // ─── Learner identity & lifecycle (Education Ledger — see docs/education) ───────
  /** Login handle for a CHILD account (the only account type with no email). */
  username?: string;
  /** Lifecycle of a child account: school-provisioned (walled) → parent-owned → self-owned. */
  childState?: 'SCHOOL_PROVISIONED' | 'PARENT_OWNED' | 'SELF_OWNED' | 'ARCHIVED';
  /** Teacher who provisioned a yet-unclaimed child account (classroom-scoped access only). */
  provisionedByTeacherUid?: string;
  /** Additional guardians granted scoped access beyond the primary (custody / pods). */
  coGuardianUids?: string[];
  /** Teacher verification tier — gates the right to provision child accounts. */
  teacherVerification?: 'UNVERIFIED' | 'DOMAIN' | 'DISTRICT_SSO' | 'ADMIN_APPROVED';
  /** School or organisation the teacher says they teach with (self-declared). */
  teacherOrg?: string;
  /** Teaching designation. TEACHER = academic/K-12 (standards, ledger, student provisioning,
   *  verification). INSTRUCTOR = creator-economy courses (MasterClass/Skillshare-style, monetized,
   *  learners self-enroll). A user may hold both. Drives the Teaching-tab default + provisioning UI. */
  teachingKind?: ('TEACHER' | 'INSTRUCTOR')[];
  /** In-app Motion switch (creator courses art + card animation). auto = follow the device. */
  motionPref?: 'auto' | 'on' | 'off';
  revenue?: UserRevenue;
  storeSettings?: StoreSettings;
  isWriter?: boolean;
  isBrandAdmin?: boolean;
  isFan?: boolean;
  isStudent?: boolean;
  isTeacher?: boolean;
  managedBrandIds?: string[];
  managedByBrandIds?: string[];
  role?: 'admin' | 'staff' | 'user';
  createdAt?: number;
  isPioneer?: boolean;
  pioneerRewardClaimed?: boolean;
  hasSeenWelcomePackage?: boolean;
  /** Existing-user launch campaign: set once we've sent the "Welcome Package is ready"
   *  notification (or when a brand-new user gets it live), so it is never re-sent. */
  welcomePackageNotified?: boolean;
  tier?: 'FREE' | 'PIONEER' | 'PRO' | 'ELITE';
  storageLimit: number; // 0 means unlimited
  storageUsage: {
    total: number;
    audio: number;
    video: number;
    photos: number;
  };
  isPartner?: boolean;
  isAdFree?: boolean;
  crossoverConversions?: number; // lifetime Crossover conversions used (free tier is capped)
  isFeatured?: boolean;
  featuredArtistPhoto?: string;
  /** Separate profile picture for the user's Chora (music) artist identity.
   *  Falls back to photoURL when unset. */
  choraPhotoURL?: string;
  masterEmail?: string;
  aliases?: UserAlias[];
  partnerConfig?: PartnerConfig;
  hasCompletedOnboarding?: boolean;
  experienceMode?: ExperienceMode;
  /** How much of Plajah the left pillar shows (services/experienceScope): 'elevate' (came in through an
   *  Elevate door), 'starter' (chose "Start simple" — six core spaces for the first week), 'full'. */
  navScope?: 'elevate' | 'starter' | 'full';
  /** When navScope was last set (the starter week counts from here). */
  navScopeSince?: number;
  welcomeAchievementShown?: boolean;
  totalPoints?: number;
  /** Generated trading-card image (used as the profile's share/link-preview image). */
  statCardImageUrl?: string;
  /** Per-user stat-card customization (hero/cover overrides + accent). */
  statCardConfig?: StatCardConfig;
  onboardingStartTimestamp?: number;
  tooltipsEnabled?: boolean;
  /** Hymns, prayers and other tradition-specific faith assets: tailored to the member's church (default) or every tradition. */
  faithContentScope?: 'ORG' | 'ALL';
  frostedBackground?: string;
  themeBackgrounds?: { [theme: string]: string };
  videoBackgroundUrl?: string;
  videoBackgroundFrosted?: boolean;
  videoBackgroundBlur?: boolean;
  customBgEnabled?: boolean;      // false = hide frostedBackground/videoBackgroundUrl
  customThemeEnabled?: boolean;   // false = hide activeThemePreset slideshow
  defaultProfileTab?: 'FEED' | 'CONTENT' | 'ARTICLES' | 'PHOTOS' | 'VIDEOS' | 'TV' | 'GAMES' | 'LIVE_CHAT' | 'MERCH' | 'FOLLOWING' | 'FRIENDS' | 'INTERESTS' | 'LIBRARY' | 'MEMBERS';
  xHandle?: string;
  xUrl?: string;
  xEmbedHtml?: string;
  mastodonHandle?: string;
  mastodonInstance?: string; // e.g., mastodon.social
  blueskyHandle?: string; // e.g., username.bsky.social
  threadsHandle?: string; // e.g., username
  subscribedPodcastIds?: string[]; // Album IDs of podcasts user has subscribed to from the podcast section
  podcastRss?: PodcastRssSettings;
  avatar?: AvatarConfig;
  // Audius decentralized music platform
  audiusHandle?: string;       // e.g., "@myartist" on audius.co
  audiusUserId?: string;       // internal Audius user ID after OAuth
  audiusBearerToken?: string;  // OAuth bearer token for write API (stored encrypted in practice)
  // Stripe Connect — creator payouts
  stripeConnectAccountId?: string;   // acct_... Express account ID
  stripeConnectOnboarded?: boolean;  // details_submitted && charges_enabled
  stripeConnectPayoutsEnabled?: boolean;
  // Artist Mode — immersive landing page shown to visitors for 30 seconds
  artistModeEnabled?: boolean;
  // Artist Services
  artistServicesSubscription?: ArtistServicesSubscription;
  adCampaigns?: ArtistAdCampaign[];
  // Right Now — real-time presence sharing (opt-in)
  presenceEnabled?: boolean;
  // Intimate Mode (couples chat) — opt-in, 18+; accounts ship NOT enrolled
  intimateEnrolled?: boolean;
  intimateEnrolledAt?: number;
  dateOfBirth?: number;            // unix ms — captured at intimate enrollment (18+ gate)
  intimatePartnerUid?: string | null; // single active intimate partner at a time
  // Relationship status — public profile signal + the gate for Nibbles (couples chat).
  // Only personal accounts get relationship status (never brands, orgs, businesses, students,
  // children, or teachers — unless a teacher switches to their personal profile).
  relationshipStatus?: RelationshipStatus;
  relationshipPartnerUid?: string | null; // the linked spouse/partner
  relationshipPartnerName?: string;        // cached display name for the partner
  relationshipPublic?: boolean;            // show on the public profile (default: private — owner always sees their own)
  relationshipSince?: number;              // unix ms — when the link was confirmed
  /** Stashed personal relationship state when a teacher switches to TEACHER mode, restored on switching back to personal. */
  personalRelationshipBackup?: {
    relationshipStatus?: RelationshipStatus;
    relationshipPartnerUid?: string | null;
    relationshipPartnerName?: string;
    relationshipPublic?: boolean;
    relationshipSince?: number;
  } | null;
  nibblesTutorialSeen?: boolean;           // first-run Nibbles walkthrough shown
  // Smart Guide — contextual feature discovery assistant
  hasSeenSmartGuide?: boolean;
  smartGuideEnabled?: boolean;
  // Linked accounts for hot-switching (up to 4 slots)
  linkedAccounts?: LinkedAccount[];
}

// ── Right Now Presence ────────────────────────────────────────────────────────

export interface NowActiveEntry {
  uid: string;
  displayName: string;
  photoURL: string;
  type: 'TRACK' | 'VIDEO' | 'RADIO' | 'LIVE';
  // Track
  trackId?: string;
  trackTitle?: string;
  trackArtist?: string;
  albumId?: string;
  albumTitle?: string;
  albumCover?: string;
  // Video
  videoId?: string;
  videoTitle?: string;
  videoThumbnail?: string;
  // Creator of the content
  creatorUid?: string;
  creatorName?: string;
  // Timing
  startedAt: number;
  expiresAt: number;
}

// ── Creator Earnings ──────────────────────────────────────────────────────────

export type EarningCategory =
  | 'content_purchase' // albums, tracks, films and books bought or rented
  | 'tip'            // live stream tips & gift payments
  | 'digital_sale'   // music, books, movies sold individually
  | 'sanctuary'      // Sanctuary membership fees
  | 'plajahplus'     // Plajah+ subscriptions bound to this creator
  | 'store_order'    // merch / physical store orders
  | 'club'           // club membership fees
  | 'seedraiser'     // crowdfunding pledge
  | 'sync_license'   // music sync-license fee (track used in a film/video)
  | 'ad_patronage'   // Silent Album Canvas ads, Hide & Seek sponsorships, Sponsor-to-Unlock vaults, Attention Dividends
  | 'curator_coop'   // 15% Curator Co-Op billboard affiliate commissions
  | 'other';

export interface EarningSplit {
  creatorUid: string;
  displayName: string;
  photoURL?: string;
  amountCents: number;
  percentage: number;
}

export interface CreatorEarning {
  id: string;
  creatorUid: string;
  payerUid?: string;
  category: EarningCategory;
  grossCents: number;        // total charged
  platformFeeCents: number;  // Plajah's cut
  netCents: number;          // what creator receives before splits
  splits?: EarningSplit[];   // amounts paid to split partners
  creatorNetCents: number;   // what THIS creator keeps after splits
  title: string;             // "Tip from @user" / "Album: Name" / etc.
  stripePaymentIntentId?: string;
  stripeTransferId?: string;
  status: 'pending' | 'transferred' | 'paid_out';
  timestamp: number;
}

// ── Music sync-license grant (per-project) ────────────────────────────────────
// Created server-side (Stripe webhook) when a filmmaker licenses a track for a
// specific Fabula edit. Clears that track for that project.
export interface SyncLicenseGrant {
  id: string;
  buyerUid: string;        // the filmmaker who licensed the track
  editId: string;          // Fabula production/edit id (studio:prod:{id})
  editTitle?: string;
  trackId: string;
  albumId: string;
  trackTitle?: string;
  rightsOwnerUid: string;  // the musician paid
  feeCents: number;
  stripePaymentIntentId?: string;
  status: 'granted';
  createdAt: number;
}

// A filmmaker's request to license a track the artist hasn't priced yet. The owner
// responds: APPROVED (they set a price → the track becomes licensable) or DENIED.
export interface SyncLicenseRequest {
  id: string;
  requesterUid: string;
  requesterName?: string;
  ownerUid: string;         // the track's rights holder who responds
  trackId: string;
  albumId: string;
  trackTitle?: string;
  artist?: string;
  cover?: string;
  editId?: string;
  editTitle?: string;
  description: string;      // what the filmmaker wants to use it for
  status: 'PENDING' | 'APPROVED' | 'DENIED';
  priceUsd?: number;        // set by the owner on approval
  ownerNote?: string;
  createdAt: number;
  respondedAt?: number;
}

// ── Split Configuration ───────────────────────────────────────────────────────

export interface SplitRecipient {
  creatorUid: string;
  displayName: string;
  photoURL?: string;
  percentage: number;        // of the creator's net (after platform fee)
}

export interface SplitConfig {
  ownerUid: string;
  recipients: SplitRecipient[];  // must sum to < 100
  appliesTo: EarningCategory[];  // which categories this split applies to
  updatedAt: number;
}

// ── Payout Summary ────────────────────────────────────────────────────────────

export interface PayoutSummary {
  period: '7d' | '30d' | '90d' | '1y' | 'all';
  totalGrossCents: number;
  totalPlatformFeeCents: number;
  totalNetCents: number;
  byCategory: Record<EarningCategory, { grossCents: number; netCents: number; count: number }>;
  pendingCents: number;
  paidOutCents: number;
  transactions: CreatorEarning[];
}

export interface SystemStats {
  totalUsers: number;
  activeUsers24h: number;
  globalStorage: {
    total: number;
    audio: number;
    video: number;
    photos: number;
  };
  globalBandwidth: {
    daily: number;
    monthly: number;
  };
  sectionUsage: {
    music: number;
    video: number;
    books: number;
    photos: number;
  };
}

export interface AdConfig {
  id: string;
  title: string;
  imageUrl: string;
  linkUrl: string;
  placement: 'SIDEBAR' | 'FEED' | 'PLAYER' | 'BANNER';
  isActive: boolean;
  impressions: number;
  clicks: number;
  targetGenres?: string[];
}

export type UserAdPromotedType =
  | 'MUSIC' | 'VIDEO' | 'PODCAST' | 'ARTICLE'
  | 'BOOK'  | 'FILM'  | 'TV'      | 'GAME'
  | 'LIVE_EVENT' | 'SANCTUARY' | 'HARVEST_MARKET';

export interface UserAdTrack {
  id: string;
  title: string;
  url: string;
}

export interface UserAd {
  id: string;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
  isActive: boolean;

  /** Background fill of the billboard */
  backgroundType: 'video' | 'image' | 'cover_art';
  backgroundUrl?: string;

  /** Draggable profile-pic button position, 0–100 % of canvas */
  profilePicX: number;
  profilePicY: number;

  /** Promoted asset */
  promotedType?: UserAdPromotedType;
  promotedAssetId?: string;
  promotedAssetTitle?: string;
  promotedAssetImageUrl?: string;

  /** CTA tag shown at bottom */
  ctaText?: string;

  /** Autoplay-muted video teaser (centre of ad) */
  miniVideoUrl?: string;
  miniVideoAssetId?: string;

  /** Album sample player */
  albumPreviewId?: string;
  albumPreviewTitle?: string;
  albumPreviewTracks?: UserAdTrack[];
}

export interface Newsletter {
  id: string;
  artistId: string;
  title: string;
  content: string;
  timestamp: number;
  sentCount: number;
}

export interface MailingListSubscriber {
  id: string;
  artistId: string;
  subscriberId: string;
  subscriberEmail: string;
  subscriberName: string;
  timestamp: number;
}

export interface ExternalPlaylistTrack {
  id: string;           // e.g. "audius_abc123" or "ia_xyz"
  title: string;
  artist: string;
  url: string;
  thumbnailUrl?: string;
  source: 'AUDIUS' | 'INTERNET_ARCHIVE' | 'WIKIMEDIA' | 'JAMENDO' | 'SOUND_CLOUD';
  genre?: string;
  duration?: number;
}

export interface Playlist {
  id: string;
  ownerId: string;
  authorName?: string;
  authorPhoto?: string;
  title: string;
  description?: string;
  coverUrl?: string;
  coverImage?: string; // Unified with coverUrl usage in MusiView
  trackIds: string[];
  tracks?: Track[];
  externalTracks?: ExternalPlaylistTrack[]; // Audius / archive / vault tracks mixed in
  isDraft?: boolean;
  timestamp: number;
  updatedAt?: number;
  /** Set when this playlist mirrors a Melos Album Arranger running order — reordering here reorders the arrangement. */
  melosLink?: { prodId: string; arrangementId: string } | null;
}

export interface CommunityPlaylist extends Omit<Playlist, 'timestamp'> {
  tags: string[];                  // 'workout', 'wellness', 'meditation', 'study', 'hype', 'chill', 'sleep'
  likes: number;
  plays: number;
  isPublic: true;
  sharedAt: number;
  timestamp: number;
}

export interface MembershipTier {
  id: string;
  name: string;
  price: number;
  description: string;
  benefits: string[];
}

export interface ArtistMembershipConfig {
  isEnabled: boolean;
  fee: number;
  isWaitingListEnabled: boolean;
  description: string;
  tiers?: MembershipTier[];
}

export interface Membership {
  id: string;
  artistId: string;
  memberId: string;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED';
  startDate: number;
  expiryDate?: number;
}

/** Subscription bell level — how loudly a followed creator may notify you. */
export type NotifyLevel = 'ALL' | 'HIGHLIGHTS' | 'NONE';

export interface FollowRelation {
  id: string;
  followerId: string;
  followingId: string;
  /** Per-follow bell setting. Absent === 'ALL' (legacy follows stay noisy-by-default). */
  notifyLevel?: NotifyLevel;
  timestamp: number;
}

export interface Post {
  id: string;
  authorId: string;         // always the owning user's uid (permissions)
  authorName: string;
  authorPhoto: string;
  /** Set when posted "as" an organization — display uses the org identity. */
  authorIsOrg?: boolean;
  /** Authored by an education account → surfaces in the Academia school-community feed. */
  isEduPost?: boolean;
  /** The author's education role, denormalized for the school feed's badges/filtering. */
  eduRole?: 'SCHOOL' | 'TEACHER' | 'STUDENT' | 'PARENT';
  authorOrgId?: string;
  /** Elevate: who may see / comment. PUBLIC = open to everyone; MEMBERS = readable by all, org members + followers comment (legacy);
   *  INTERNAL = org members only: unreadable to everyone else (isPublic:false, purple in the org feed); DEPARTMENT = one ministry. */
  orgAudience?: 'PUBLIC' | 'MEMBERS' | 'INTERNAL' | 'DEPARTMENT';
  /** Elevate: department/ministry thread this post belongs to. */
  orgDepartmentId?: string;
  /** Elevate: specific department IDs this non-public post is shared with. */
  orgDepartmentIds?: string[];
  /** Elevate: specific sub-group / ministry group / room / channel IDs this post is shared with. */
  orgGroupIds?: string[];
  /** Elevate: specific roster/role groups (PASTORAL, LEADERSHIP, STAFF, VOLUNTEER, MEMBER) this post is shared with. */
  orgRosterGroups?: RosterGroup[];
  /** Elevate: optional sub-room inside a department. */
  orgRoomId?: string;
  /** Elevate: display labels for the targeted feeds/departments/groups shown on post badges. */
  orgTargetLabels?: string[];
  /** Elevate: shared by the per-department copies of one post aimed at several departments (shown once). */
  orgPostGroupId?: string;
  /** Elevate: 'ANNOUNCEMENT' = posted from the org page's Announcements box (shown there, not in the org feed). */
  orgPostKind?: 'ANNOUNCEMENT';
  text: string;
  /** Creator-applied safety labels — viewer settings decide blur/consent gating */
  contentLabels?: ('GRAPHIC_VIOLENCE' | 'MATURE_18' | 'ARTISTIC_NUDITY' | 'SENSITIVE_OTHER')[];
  media?: {
    type: 'PHOTO' | 'VIDEO' | 'AUDIO' | 'ALBUM' | 'LINK' | 'GIF' | 'STICKER' | 'MODEL3D';
    url?: string;
    id?: string; // For on-platform IDs
    title?: string;
    thumbnail?: string;
    width?: number;
    height?: number;
    aspectRatio?: number;
    originalUrl?: string;
    /** Accessibility description (alt text) authored in the composer. */
    alt?: string;
    /** Mux playback id — Plajah videos store an empty url + only this; the feed plays via HLS. */
    muxPlaybackId?: string;
    linkPreview?: {
      title?: string;
      description?: string;
      image?: string;
      url: string;
    };
  }[];
  likesCount: number;
  likedBy?: string[];
  commentsCount: number;
  timestamp: number;
  isPublic: boolean;
  sourceCollection?: 'feed' | 'posts' | 'private_posts' | 'circle_posts';
  /** Facebook-style audience (services/audienceCore). Absent = account default (public / followers). */
  audience?: 'PUBLIC' | 'FOLLOWERS' | 'CLOSE_FRIENDS' | 'FAMILY' | 'COLLEAGUES' | 'ONLY_ME' | 'CUSTOM';
  audienceSpec?: import('./services/audienceCore').AudienceSpec;
  /** circle_posts only: who can open it (rules read this). */
  audienceUids?: string[];
  audienceLists?: string[];
  /** Stamped by the composer for private accounts so PostCard can soft-gate. */
  authorIsPrivate?: boolean;
  albumEmbed?: Album; // For the mini player
  autoPlayEmbed?: boolean;
  modifiedAt?: number;
  targetUserId?: string;
  targetUserName?: string;
  tags?: string[];
  theme?: string;
  /** When set, this post's media/body is locked behind a Sanctuary (members or à la carte). */
  sanctuaryGate?: SanctuaryGate;
  /** Auto-created when the author goes live; cleared to a replay when it ends. */
  liveStreamId?: string;
  /** A Plajah game playable right in the timeline (services/gamerNet/social.ts → GameEmbedCard). */
  gameEmbed?: import('./services/gamerNet/social').GameEmbed;
  /** A live party game room (Sketch Rush) anyone can play from the card — services/liveGames/client.ts. */
  liveGameEmbed?: import('./services/liveGames/client').LiveGameEmbed;
  /** A Parlor table-game invite (services/gamerNet/gameInviteSend.ts): renders a Join card. */
  gameInviteEmbed?: import('./services/gamerNet/gameInviteSend').GameInviteEmbed;
  isLiveNow?: boolean;
  /** Live Room — when set, this post is a time-boxed live room (see services/roomService). */
  roomId?: string;
  roomTitle?: string;
  roomEndsAt?: number;
  /** "Today" — a 24h ephemeral clip on the creator's channel ring. TTL, not a separate system. */
  isToday?: boolean;
  expiresAt?: number;
  /** Live interactive poll */
  poll?: import('./components/PollCard').PollData;
  /** Embedded live data visualization */
  dataViz?: any;
  // ── Posting power (services/postingLogic.ts) ──
  /** Quote post: id + immutable snapshot of the source (survives source deletion). */
  quotedPostId?: string;
  quotedPost?: { id: string; authorId: string; authorName: string; authorPhoto: string; text: string; mediaThumb?: string; mediaType?: string; timestamp: number };
  /** Count of quote posts of this post (bounded +/-1 client increments). */
  quoteCount?: number;
  /** Where this post was also shared on the fediverse (written by the server after a cross-post; see routes/fediverseNative.ts). */
  fediverse?: { posts: { protocol: string; accountId: string; handle: string; url?: string; uri?: string; cid?: string; at: number }[] };
  /** Plain repost: this doc (id repost_{uid}_{origId}) re-shares `repostOf`. */
  repostOf?: string;
  repostCount?: number;
  /** Who may reply. UI-enforced (see canReply); absent === 'everyone'. */
  replyAudience?: 'everyone' | 'following' | 'mentioned' | 'none';
  /** Normalised lowercase tags parsed from text at create time. */
  hashtags?: string[];
  /** Previous text revisions, newest last, capped at 5. */
  editHistory?: { text: string; editedAt: number }[];
}

export interface FeedPage {
  id: string;
  type: 'IMAGE' | 'VIDEO' | 'TEXT' | 'MUSIC';
  url?: string;
  content?: string;
  media?: { url: string; type: 'IMAGE' | 'VIDEO' }[]; // For Photo Album (up to 4)
}

export interface FeedItem {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  // Engagement score — written on every interaction, feed sorts by this
  score?: number;
  scoreUpdatedAt?: number;
  // Interaction buckets (keys match feedScoreEngine action types)
  interactions?: {
    deep: Record<string, number>;
    medium: Record<string, number>;
    base: Record<string, number>;
    dmSharerIds?: string[];
  };
  // Creator signal snapshot denormalized at post-creation and refreshed hourly
  creatorSignals?: {
    hasPaidSanctuaryMembers: boolean;
    hasActivePitchDeck: boolean;
    hasActiveFundraiser: boolean;
    isNewProjectLaunch: boolean;
    isFediverseConnected: boolean;
    isVerifiedIndependent: boolean;
  };
  type: 'PICTURE' | 'SONG' | 'COMMENT' | 'VIDEO' | 'BOOK' | 'NEWS' | 'GAME' | 'WATCH_ALONG' | 'LIVE_FEED' | 'RESEARCH_PAPER';
  theme?: 'SCRAPBOOK' | 'PHOTO_ALBUM' | 'MUSIC_PLAYER' | 'NEWSPAPER' | 'ARCADE' | 'WATCH_ALONG' | 'LIVE_FEED' | 'STANDARD';
  title?: string; // For news headlines
  content: string; // Text content or comment
  imageUrl?: string;
  /** Full attached-media array (mirrors Post.media). Carried through the feed
   *  conversion so videos + multi-image posts render, not just the first image.
   *  Legacy `feed`-collection docs only have `imageUrl` — the renderer falls back. */
  media?: {
    type: 'PHOTO' | 'VIDEO' | 'AUDIO' | 'ALBUM' | 'LINK' | 'GIF' | 'STICKER' | 'MODEL3D';
    url?: string;
    id?: string;
    title?: string;
    thumbnail?: string;
    muxPlaybackId?: string;
    linkPreview?: { title?: string; description?: string; image?: string; url: string };
  }[];
  songUrl?: string;
  songTitle?: string;
  albumId?: string;
  timestamp: number;
  source?: string; // For news
  url?: string; // For news links
  parentId?: string; // For threaded replies
  sourceCollection?: 'feed' | 'posts'; // Indicates which Firestore collection this item came from
  pages?: FeedPage[]; // For Scrapbook and Photo Album
  gameId?: string;
  shareCount: number;
  commentCount?: number;
  playCount?: number;
  backgroundId?: string;
  articleIds?: string[];
  deepLinkUrl?: string;
  aspectRatio?: 'VERTICAL' | 'HORIZONTAL' | 'SQUARE';
  autoCrop?: boolean;
  likesCount?: number;
  mediaTimestamp?: number;
}

export interface LiveFeed {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerPhoto: string;
  title: string;
  url: string; // Embed URL (YouTube, Twitch, etc.)
  muxPlaybackId?: string; // For Mux live streams
  muxStreamId?: string;
  timestamp: number;
  status?: 'OFFLINE' | 'LIVE';
  isPublic?: boolean;
  price?: number;
  sanctuaryOnly?: boolean;
  genre?: string;
  subject?: string;
  brandId?: string;
  tags?: string[];
}

/** Saved after a live stream ends — rewatchable VOD via Mux asset. */
export interface StreamArchive {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerPhoto: string;
  title: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  /** Mux asset ID — asset may still be "preparing" for a few minutes after stream end. */
  muxAssetId: string | null;
  /** Mux playback ID — use https://stream.mux.com/{playbackId}.m3u8 once asset is ready. */
  muxPlaybackId: string | null;
  streamType: string;
}

export interface FanPage {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  members: string[];
  timestamp: number;
}

export type ClubChannelType = 'TEXT' | 'ANNOUNCEMENT' | 'MEDIA' | 'EVENTS';

export interface ClubChannel {
  id: string;
  name: string;
  type: ClubChannelType;
  description?: string;
  isReadOnly?: boolean;   // only admins/writers can post
  createdAt: number;
}

export type ClubType = 'CLUB' | 'CHARITY' | 'SANCTUARY';
export type ClubJoinProcess = 'AUTO' | 'REVIEW' | 'QUESTIONNAIRE';
export type ClubRole = 'OWNER' | 'ADMIN' | 'MODERATOR' | 'WRITER' | 'MEMBER';
export type ClubAssetType = 'MUSIC' | 'VIDEO' | 'PHOTO' | 'ARTICLE' | 'BOOK' | 'PLAYLIST' | 'WORLD' | 'LINK';

export interface Club {
  id: string;
  name: string;
  description: string;
  creatorId: string;
  admins: string[];
  moderators: string[];
  coverImage?: string;
  iconImage?: string;
  category: string;
  tags: string[];
  isPrivate: boolean;
  joinProcess: ClubJoinProcess;
  questionnaire?: string[];
  rules?: string;
  allowedAssetTypes: ClubAssetType[];
  linksAllowed: boolean;
  memberCount: number;
  type: ClubType;
  customBackground?: string;
  customThemeId?: string;
  customFont?: string;
  hasLiveChat: boolean;
  hasMerchStore: boolean;
  hasExclusiveEvents: boolean;
  externalJoinUrl?: string;
  monthlyPrice?: number;
  yearlyPrice?: number;
  charityGoal?: number;
  charityRaised?: number;
  charityOrgName?: string;
  slowMode?: boolean;
  slowModeSeconds?: number;
  isDemo?: boolean;
  linkedBookId?: string;    // links club to a specific book (Album type: BOOK)
  inviteToken?: string;     // shareable invite token for join links
  channels?: ClubChannel[]; // sub-channels (optional; default = single general channel)
  /** Official creator club: always owned by the creator and bound to their World/Sanctuary. */
  isOfficial?: boolean;
  worldId?: string;
  sanctuaryId?: string;     // == the creator's uid (sanctuaries/{ownerId})
  linkedFilmId?: string;
  /** Fan-room team id → the channel that is that team's room. */
  teamRooms?: Record<string, string>;
  timestamp: number;
  updatedAt: number;
}

export interface ClubMembership {
  id: string;
  clubId: string;
  userId: string;
  role: ClubRole;
  /** DECLINED = a club admin turned down this person's request (services/clubRequests). */
  status: 'ACTIVE' | 'PENDING' | 'BANNED' | 'DECLINED';
  displayName: string;
  photoUrl?: string;
  questionnaireAnswers?: string[];
  joinedAt: number;
  /** Team picked in a creator's fan room (official clubs): their room is club.teamRooms[teamId]. */
  teamId?: string;
}

// ─── CHURCH VERTICAL (Part 3) ───────────────────────────────────────────────
// A church is an Organization with orgType 'CHURCH'. Ministries are its sub-groups
// (youth, worship, prayer…) each with a leader + meeting time; service times drive
// the "plan your visit" surface. Giving/streaming/sermons layer on in later phases.

export interface Ministry {
  id: string;
  name: string;
  description?: string;
  leaderId?: string;
  leaderName?: string;
  meetingTime?: string;   // e.g. "Wednesdays 7:00 PM"
  iconEmoji?: string;
  // ── Elevate overhaul: sub-ministries / departments ─────────────────────────
  /** Template this department was seeded from (services/elevateTemplates.ts). Custom names are free. */
  templateKey?: string;
  /** 'MINISTRY' = member-facing group (Youth, Women's); 'DEPARTMENT' = operational (Finance, Media). */
  kind?: 'MINISTRY' | 'DEPARTMENT';
  /** Department heads / ministry leaders (uids). Heads get near-pastor operational privileges for THEIR department. */
  headUids?: string[];
  /** Nested sub-ministry: id of the parent ministry. */
  parentId?: string;
  /** Who can read + comment on this department's thread. Leaders can change it. */
  threadAudience?: 'DEPARTMENT' | 'ORG' | 'PUBLIC';
  /** Public ministry page: let non-members follow this ministry to join its feed. */
  allowFollowers?: boolean;
  /** Hidden from the public page (operations-only department like Finance). */
  isInternal?: boolean;
  order?: number;
  coverUrl?: string;
  /** Sub-chats ("rooms") inside this department's chat space — e.g. Media → Sunday production, Graphics.
   *  Every department always has its main room; these are the extra ones (services/orgChatService). */
  rooms?: MinistryRoom[];
}

/** A room = a sub-chat of a department. Seeded from the department template; leaders add their own. */
export interface MinistryRoom {
  id: string;
  name: string;
  description?: string;
  /** DEPARTMENT = everyone in the department; LEADERS = heads + org leads only. */
  audience?: 'DEPARTMENT' | 'LEADERS';
}

export interface ServiceTime {
  id: string;
  label: string;          // "Sunday Worship"
  day: string;            // "Sunday"
  time: string;           // "10:00 AM"
  isOnline?: boolean;
}

export interface GivingFund {
  id: string;
  name: string;           // "General", "Missions", "Building"
  description?: string;
  goal?: number;          // fundraising target ($), optional
  raised?: number;        // amount given so far ($)
  // Elevate ChMS finance (additive)
  restricted?: boolean;   // donor-restricted fund (vs unrestricted/general)
  budget?: number;        // annual budget/target for budget-vs-actual
  accountCode?: string;   // GL account / QuickBooks class for exports
  inactive?: boolean;     // hidden from entry, kept for history
}

/** Org-level finance settings (Elevate ChMS Finance Hub). Stored on organizations/{id}.financeSettings. */
export interface ChmsFinanceSettings {
  /** Online giving: charge donors the processing fee on top so the church receives 100% of the gift (default ON; donors may untick). Set false to stop offering it. */
  donorCoversFees?: boolean;
  /** Email a receipt (with PDF) for every online gift — the $250+ written acknowledgment (default ON; false turns it off). */
  emailReceipts?: boolean;
  /** Voids and batch-balance overrides at/above this dollar amount need a second authorised approver. 0 = always, undefined = never. */
  approvalThreshold?: number;
  /** Anomaly detector: flag a gift this many times larger than the giver's median. */
  anomalyMultiple?: number;
  /** Lapsed = no gift in this many days (default 60). */
  lapsedDays?: number;
  fiscalYearStartMonth?: number; // 1-12, default 1
  statementIntro?: string;
  /** Membership dues plan (services/duesCore) — tiers / fair share / voluntary, schedule, add-ons. */
  duesPlan?: import('./services/duesCore').DuesPlan;
  /** Default QuickBooks account names. */
  qbDepositAccount?: string;
  qbIncomeAccountPrefix?: string;
  // ── Spending approvals (services/acctSpending.ts) — additive ──
  /** Auto-approve any request at/under this amount unless the department has its own limit. */
  autoApproveUnder?: number;
  /** Per-department (ministry id) auto-approve limits; overrides autoApproveUnder. */
  deptAutoApprove?: Record<string, number>;
  /** Amounts at/above this need two different approvals (dept head/pastor + finance countersign). */
  dualApprovalAbove?: number;
  /** Recurring bills (rent, utilities…) that auto-draft as approved bills. */
  recurringBills?: RecurringBill[];
  /** ISO date the recurring sweep last ran (cheap guard). */
  recurringSweptAt?: string;
  // ── Budget Pulse (services/acctPulse.ts) — additive ──
  /** Yellow "watch" once this % of a budget is used (default 80). */
  budgetWatchPct?: number;
  /** Orange "at risk" once spend pace exceeds this % of the time elapsed (default 115). */
  budgetRiskPct?: number;
  /** Alert when org cash runway drops below this many months (default 3). */
  cashRunwayMonthsMin?: number;
  /** Turn off proactive Budget Pulse alerts/notifications for this org. */
  pulseAlertsOff?: boolean;
}

export interface RecurringBill {
  id: string; vendorName: string; vendorId?: string; description: string; amount: number;
  accountId: string; fundId?: string; deptId?: string;
  frequency: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
  nextDate: string;          // YYYY-MM-DD — next bill date to draft
  dueInDays?: number;        // due date offset from bill date (default 0)
  active: boolean;
}

// A community prayer request on a church/org page.
export interface ChurchPrayer {
  id: string;
  orgId: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  request: string;
  isPrivate?: boolean;        // visible to staff only
  prayingIds: string[];       // members who tapped "I'm praying"
  answered?: boolean;
  answeredNote?: string;
  timestamp: number;
}

// ── Event Intelligence ─────────────────────────────────────────────
// Turn one captured service/stream into publishable content (article/podcast/book)
// via ARIA. See docs/MINISTRY_CONTENT_SYNERGY_BLUEPRINT.md.

/** ARIA-surfaced supplemental context anchored to a moment in the source. */
export interface RepurposeSupplement {
  type: 'SCRIPTURE' | 'FACT' | 'CITATION' | 'DEFINITION' | 'MEDIA';
  label: string;
  detail: string;
  reference?: string;        // e.g. "John 3:16"
  source?: string;
  anchorTimecode?: number;   // seconds into the source
}

/** A still/photo tied to a quote's timecode, from a video frame or the event photo pool. */
export interface RepurposeStill {
  timecode: number;
  imageUrl?: string;
  quote: string;
  source: 'FRAME' | 'PHOTO_POOL';
}

export interface RepurposePullQuote {
  quote: string;
  timecode?: number;
}

/** One produced asset from a repurpose job (article/podcast/book chapter/clip). */
export interface RepurposeOutput {
  id: string;
  kind: 'ARTICLE' | 'PODCAST' | 'BOOK_CHAPTER' | 'CLIP';
  status: 'DRAFT' | 'APPROVED' | 'PUBLISHED';
  title: string;
  dek?: string;
  sections?: { heading: string; body: string }[];
  body?: string;
  pullQuotes?: RepurposePullQuote[];
  supplements?: RepurposeSupplement[];
  stills?: RepurposeStill[];
  audioUrl?: string;
  chapterId?: string;
  publishedRef?: string;     // id in its home collection once published
}

/** The spine: a capture → transcribe → ARIA → publish job for an org. */
export interface ContentRepurposeJob {
  id: string;
  orgId: string;
  createdBy: string;
  sourceType: 'REELLO' | 'LIVE' | 'UPLOAD';
  sourceId: string;
  sourceTitle?: string;
  faithContext?: boolean;    // church → detect scripture references
  status: 'CAPTURED' | 'TRANSCRIBING' | 'DRAFTING' | 'READY' | 'PUBLISHED' | 'ERROR';
  transcriptId?: string;
  outputs: RepurposeOutput[];
  createdAt: number;
  updatedAt?: number;
}

/** Optional, off-by-default geo auto check-in that feeds event photo pools. */
export interface CheckInPreferences {
  autoCheckIn: boolean;
  fences: { orgId: string; lat: number; lng: number; radiusM: number; label?: string }[];
}

// Multi-site: a church can have several campuses; each can publish a live program
// feed that a master-control location pulls as a switcher source.
export interface Campus {
  id: string;
  name: string;
  location?: string;
  isPrimary?: boolean;
}

export interface ProgramFeed {
  id: string;
  churchId: string;
  campusId: string;
  campusName: string;
  sessionId: string;      // rtc_sessions id the campus broadcasts its program on
  status: 'LIVE' | 'ENDED';
  startedAt: number;
}

// ─── ORGANIZATIONS (Part 2) ─────────────────────────────────────────────────
// A first-class parallel account — a merger of a business page + a club. Brand
// accounts are Organizations with orgType 'BRAND'; the church vertical specializes
// this same primitive (orgType 'CHURCH'), never forks it.

export type OrgType =
  | 'BRAND' | 'BUSINESS' | 'CHURCH' | 'NONPROFIT' | 'CULTURAL' | 'LABEL' | 'TEAM' | 'OTHER'
  // Non-Christian faith institution (mosque, temple, synagogue…) — same operational stack as CHURCH.
  | 'RELIGIOUS'
  // Business-page verticals (native templates)
  | 'STUDIO' | 'PUBLISHER' | 'REALTY' | 'RESTAURANT' | 'CLUB';
export type OrgRole = 'OWNER' | 'ADMIN' | 'STAFF' | 'MODERATOR' | 'MEMBER';

/** Fine-grained actions gated per org member (see services/orgPermissions.ts).
 *  Role sets a default permission tier; a membership may override with its own set. */
export type OrgPermission =
  | 'EDIT_PAGE' | 'MANAGE_EMPLOYEES' | 'MANAGE_ROLES' | 'POST_AS_ORG'
  | 'MANAGE_MONEY' | 'MANAGE_CONTENT' | 'MANAGE_ORDERS' | 'VIEW_ANALYTICS'
  // ── Elevate (ministry / institution) permissions — see services/elevateRoles.ts ──
  | 'MANAGE_GIVING'      // set up funds, payouts, giving config (finance + pastors)
  | 'VIEW_GIVING'        // see donation totals / records
  | 'VIEW_PRAYER'        // read the private prayer-request queue (pastors, ministers, prayer warriors)
  | 'MANAGE_PRAYER'      // mark answered / assign / delete prayer requests
  | 'MANAGE_SERMONS'     // Sermon Studio, transcribe → article/book, publish sermons
  | 'MANAGE_MEDIA'       // Master Control, livestream, Content HQ writes
  | 'MANAGE_MINISTRIES'  // create / edit sub-ministries & departments
  | 'MANAGE_ROSTER'      // edit pastoral / leadership / staff rosters + about blurbs
  | 'ASSIGN_ROLES'       // hand out roles (e.g. a pastor granting TRUSTEE)
  | 'MANAGE_STORE'       // merch store setup
  | 'MODERATE_THREADS'   // lock / pin / remove posts in org + department threads
  | 'MANAGE_ACCOUNTING'  // chart of accounts, journals, bills, bank reconciliation, period close
  | 'VIEW_ACCOUNTING'    // read-only books (trustees, external accountant / auditor)
  | 'SUBMIT_EXPENSES'    // submit expenses, bills and reimbursement requests
  | 'APPROVE_EXPENSES'   // approve / reject submitted expenses (dept heads: their own department)
  | 'MANAGE_INVITES';    // create role-setup links / QR codes

export interface OrgRosterMember {
  memberId: string;      // uid (or free id) of a person on the org's public roster
  name: string;
  photo?: string;
  role?: string;         // e.g. "Lead Vocalist", "Senior Pastor"
}

export interface Organization {
  id: string;
  orgType: OrgType;
  name: string;
  handle?: string;       // unique @handle for the org page
  tagline?: string;
  about: string;
  logoUrl?: string;
  coverUrl?: string;
  accentColor?: string;
  /** Default left-sidebar layout while someone is on this org's page (members can still change their own). See services/orgSidebarLayout. */
  sidebarDefault?: { enabled: boolean; hidden: string[]; updatedAt?: number; updatedBy?: string };
  /** Org theme: while someone is on this org's pages the platform wears it (palette, background, emoji/sticker/GIF pack). Members can opt out per-org. */
  themeSpec?: ThemeSpec;

  // Ownership & staff
  creatorId: string;
  admins: string[];
  /** Denormalized set of ACTIVE members holding MANAGE_CONTENT (staff/moderators). Maintained by
   *  organizationService.recomputeOrgStaffUids so Firestore rules can grant them Content HQ reads. */
  staffUids?: string[];

  // Community (from Club)
  channels?: ClubChannel[];
  isPrivate?: boolean;
  joinProcess?: ClubJoinProcess;
  monthlyPrice?: number;
  yearlyPrice?: number;

  // Roster + showcase (from BrandPublicPageData)
  roster?: OrgRosterMember[];
  featuredIds?: string[];               // album/video/post ids to feature
  socialLinks?: { instagram?: string; twitter?: string; spotify?: string; youtube?: string; website?: string };

  // Business face (from BusinessPage)
  category?: string;
  location?: { address?: string; city?: string; phone?: string; email?: string; website?: string };
  hours?: { [day: string]: { open: string; close: string; closed?: boolean } };
  isVerified?: boolean;

  // Money
  stripeAccountId?: string;

  // Metrics + flags
  followerCount?: number;
  memberCount?: number;
  isPublic?: boolean;
  isDemo?: boolean;
  tags?: string[];

  /** If migrated from a legacy BrandAccount, its id — prevents re-migration. */
  legacyBrandId?: string;

  // ── Business-page template + delegated roles ───────────────────────────────
  /** Business template this org was launched from (services/businessTemplates). */
  templateId?: string;
  /** Role definitions available to delegate to employees (seeded from the template, editable). */
  roleDefs?: { key: string; label: string; baseRole: OrgRole; description?: string; permissions?: OrgPermission[] }[];
  /** True once this org has been upgraded to a full business page (vs a plain brand/org). */
  isBusinessPage?: boolean;
  /** Optional link to a BusinessPage commerce/ops extension doc (businessPages/{id}). */
  businessPageId?: string;

  // ── Elevate overhaul ───────────────────────────────────────────────────────
  /** Linked Plajah ACCOUNT that IS this organization (account type ORGANIZATION / BRAND). Org ⇄ account stay in sync. */
  accountUid?: string;
  /** Extra ACCOUNT uids whose public media (live, videos, releases, TV channel) the org page shows —
   *  e.g. the media team's channel. Added by the owner via "Link a channel" (services/orgMedia). */
  contentUids?: string[];
  /** Free-form institution subtype, e.g. "Non-denominational", "Mosque", "Art museum". */
  orgKindLabel?: string;
  /** Denormalized role index — Firestore rules cannot query memberships, so these are derived by
   *  elevateService.recomputeOrgRoleIndex. NEVER trust client edits: derived from orgMemberships. */
  itAdminUids?: string[];    // owner + IT Admins: master access inside this org. Server-only (routes/elevateAccess.ts)
  seniorPastorUids?: string[]; // Senior Pastors: full finance access. Server-only
  pastorUids?: string[];     // senior pastors, pastors, ministers
  financeUids?: string[];    // finance roles with MANAGE_GIVING. This and the three money lists below are server-only
  prayerUids?: string[];     // may read the private prayer queue (pastors + prayer warriors)
  leaderUids?: string[];     // dept heads + ministry leaders
  givingViewUids?: string[]; // trustees etc. - read-only access to giving records
  accountingUids?: string[];     // MANAGE_ACCOUNTING
  accountingViewUids?: string[]; // VIEW_ACCOUNTING (incl. external accountant)
  /** Public page copy shown beside each roster ("Meet our pastors"). */
  rosterIntro?: { pastoral?: string; leadership?: string; staff?: string };
  /** Setup checklist progress so a new org knows what is wired. */
  setupState?: { departmentsSeeded?: boolean; rolesInvited?: boolean; givingReady?: boolean; storeReady?: boolean; completedAt?: number; moneySetup?: Record<string, boolean>; moneySetupDismissed?: boolean };
  /** Default audience for the org's own thread: members comment; everyone reads. */
  threadAudience?: 'ORG' | 'PUBLIC';

  // Church vertical (orgType 'CHURCH')
  ministries?: Ministry[];
  serviceTimes?: ServiceTime[];
  givingFunds?: GivingFund[];
  campuses?: Campus[];        // multi-site locations
  denomination?: string;
  statementOfFaith?: string;
  givingUrl?: string;         // external giving link (fallback to native Stripe giving)
  /** Other ways the church already takes gifts (Subsplash, Cash App) — money goes straight to the church. */
  givingLinks?: import('./services/givingLinks').GivingLinks;
  /** The org's own home-screen icon (services/orgAppIcon.ts). Public: it feeds /org/<id>'s manifest. */
  appIcon?: import('./services/orgAppIcon').OrgAppIcon;
  /** Faith tradition + its public tools (prayer times, Shabbat mode, zakat prices). services/faithTraditions. */
  faithSettings?: import('./services/faithTraditions').FaithSettings;
  /** Legal entity name + EIN printed on giving statements (Finance Hub settings). */
  /** The finance fields below live on organizations/{id}/private/finance; load them with services/orgFinance. */
  legalName?: string;
  ein?: string;
  statementFooter?: string;
  financeSettings?: ChmsFinanceSettings;
  /** Public, server-set: Stripe giving is connected. */
  canReceiveGiving?: boolean;
  /** Public: this org turned the donor fee-cover offer off. */
  donorFeeCoverOff?: boolean;

  // ── Org chat workspace (services/orgChatService) ───────────────────────────
  /** Set when the org's chat channels were last provisioned (mirrors productions). */
  chatProvisionedAt?: number;
  chatChannelKeys?: string[];

  // ── Accounts & access (services/elevateAccounts) ───────────────────────────
  /** Short code baked into the org's public join link / QR (plajah.com/?elevateJoin=<code>). */
  joinCode?: string;
  /** Prefix for generated member IDs (e.g. "GC" → GC-48213). Defaults to the org's initials. */
  memberNumberPrefix?: string;
  /** Provisioning defaults: pre-provision a Plajah account for every imported person (default true). */
  accountProvisioning?: { onImport?: boolean; defaultRoleKey?: string; lastRunAt?: number };
  /** Payroll connection (routes/payrollConnect.ts): which provider + company this org's staff directory syncs from.
   *  Never pay data, and never a token — organizations/* is world-readable; the Finch access token lives encrypted in
   *  the server-only collection payrollConnections/{orgId}. */
  payroll?: {
    provider?: 'paychex' | 'finch';
    paychexCompanyId?: string; paychexCompanyName?: string;
    /** Finch provider id ("gusto", "paychex_flex", "adp_run" …) and its display name. */
    finchProvider?: string; finchProviderName?: string;
    /** Finch's ids for the employer + this connection (useful for support; not secrets). */
    finchCompanyId?: string; finchConnectionId?: string;
    /** Finch products the employer granted — normally just ["directory"], plus "employment" when titles are wanted. */
    finchProducts?: string[];
    connectedBy?: string; connectedAt?: number;
  };

  /** Organization Security & Privacy posture (anti-screenshot financial shield, strict PII firewall, auto ID assignment). */
  securitySettings?: OrgSecuritySettings;

  createdAt: number;
  updatedAt: number;
}

// ── Elevate ChMS (church management) — people, finance, attendance ─────────────
// Replaces the shallow `congregants` CSV import. Top-level collections keyed by `orgId`.
// Finance collections are readable/writable ONLY by org.financeUids (MANAGE_GIVING) + pastors/admins;
// trustees (VIEW_GIVING) via org.givingViewUids read-only. See firestore.rules (chms*).
export type ChmsMemberStatus = 'VISITOR' | 'REGULAR' | 'MEMBER' | 'INACTIVE' | 'TRANSFERRED' | 'DECEASED';

export interface ChmsSource { system: string; id: string; importId?: string }

export type ChmsExtendedKinshipRole =
  | 'BROTHER'
  | 'SISTER'
  | 'SIBLING'
  | 'AUNT'
  | 'UNCLE'
  | 'GRANDPARENT'
  | 'GRANDCHILD'
  | 'COUSIN'
  | 'NIECE_NEPHEW'
  | 'GODPARENT'
  | 'IN_LAW';

export interface ChmsExtendedKinshipEdge {
  targetPersonId: string;
  targetName: string;
  targetHouseholdId?: string;
  relationship: ChmsExtendedKinshipRole;
  notes?: string;
}

export type ChmsTaxStatementScope =
  | 'JOINT_HOUSEHOLD'
  | 'HEAD_AND_SPOUSE'
  | 'INDIVIDUAL'
  | 'FAMILY_PACKET';

export interface ChmsPerson {
  id: string;
  orgId: string;
  householdId?: string;
  householdRole?: 'HEAD' | 'SPOUSE' | 'CHILD' | 'OTHER';
  firstName: string;
  lastName: string;
  preferredName?: string;
  email?: string;
  phone?: string;
  address?: { line1?: string; line2?: string; city?: string; region?: string; postal?: string };
  birthDate?: string;           // YYYY-MM-DD
  anniversary?: string;
  gender?: string;
  maritalStatus?: string;
  status: ChmsMemberStatus;
  memberSince?: string;
  baptismDate?: string;
  tags?: string[];
  skills?: string[];            // volunteer skills / spiritual gifts
  custom?: Record<string, string>;   // any unmapped source columns — nothing is dropped on import
  /** Plajah account this record is linked to (person claims it via invite) — new vs Servant Keeper. */
  linkedUid?: string;
  /** Pre-provisioned Plajah account (users/prov_… managed profile) waiting to be claimed. Cleared on claim
   *  (the membership's userId is rewritten to the real uid and linkedUid is set). services/elevateAccounts. */
  provisionedUid?: string;
  /** Human-friendly member ID printed on cards / statements and used to claim the pre-provisioned account.
   *  Imported from the source system's member number when present, else generated (e.g. "GC-48213"). */
  memberNumber?: string;
  /** Employment / staff ID auto-populated on backend approval or imported from payroll (e.g. "GCC-EMP-4821"). */
  employeeNumber?: string;
  /** Source system id, enables idempotent re-import. */
  source?: ChmsSource;
  photoUrl?: string;
  /** Ministry/department membership: org.ministries[].id list (chosen over tags so rosters stay id-stable). */
  ministryIds?: string[];
  /** Status workflow audit trail (Visitor→Regular→Member→…). */
  statusHistory?: { status: ChmsMemberStatus; at: number; by?: string; note?: string }[];
  /** Soft-delete (people are archived, not deleted). */
  archived?: boolean;
  /** Set on the dropped record of a merge (mergePeople). */
  mergedInto?: string;
  /** Opt-in: person allows their contact info to show in the member directory. */
  directoryVisible?: boolean;
  /**
   * Extended kinship privacy consent: when false, this member's extended family edges
   * (brothers, sisters, aunts, uncles, grandparents, cousins) are hidden from church leadership
   * and kinship graphs. Nuclear household roles (HEAD, SPOUSE, CHILD) remain intact.
   */
  allowExtendedRelationships?: boolean;
  /** Extended family connections across households (brothers, sisters, aunts, uncles, grandparents). */
  extendedRelationships?: ChmsExtendedKinshipEdge[];
  /** Preferred tax/giving statement scope for Finance runs. */
  statementScopePreference?: ChmsTaxStatementScope;
  /** Claim token used when a congregant links their Plajah account (rules verify it). */
  claimToken?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChmsHousehold {
  id: string; orgId: string; name: string; headPersonId?: string; spousePersonId?: string;
  address?: ChmsPerson['address']; source?: ChmsSource; createdAt: number;
}

export type ChmsGiftMethod = 'CASH' | 'CHECK' | 'CARD' | 'ACH' | 'ONLINE' | 'STOCK' | 'INKIND' | 'OTHER';

export interface ChmsContribution {
  id: string; orgId: string;
  personId?: string; householdId?: string; giverName?: string;   // anonymous gifts have no personId
  fundId: string; fundName: string;
  amount: number;                // dollars, > 0; splits are separate rows sharing splitGroupId
  splitGroupId?: string;
  date: string;                  // YYYY-MM-DD gift date
  method: ChmsGiftMethod;
  checkNumber?: string;
  batchId?: string;
  pledgeId?: string;
  memo?: string;
  tributeNote?: string;          // in memory / in honor of
  deductible: boolean;
  stripePaymentId?: string;      // online gifts merged from native giving — dedupes against import
  source?: ChmsSource;
  /** Gifts are never deleted: VOID keeps the ledger intact with who/why. */
  status: 'POSTED' | 'VOID';
  voidedBy?: string; voidReason?: string; voidedAt?: number;
  enteredBy: string; createdAt: number;
  // Finance Hub additions (all optional)
  /** Denormalized from ChmsPerson.linkedUid at write time — lets a member read ONLY their own gifts (rules). */
  linkedUid?: string;
  envelope?: string;
  anonymous?: boolean;
  /** Two-person integrity: a pending void awaiting a second approver. */
  voidRequest?: { by: string; byName?: string; reason: string; at: number };
  /** Tags a gift auto-created from a recurring schedule. */
  recurringKey?: string;
  // Stripe → ledger automation (server-written; see ChmsGiftStripeMeta)
  fee?: number; net?: number; refunded?: number; disputed?: boolean; payoutId?: string;
  /** Fee Stripe charged on the underlying charge, whoever bore it (see feePaidBy). */
  stripeFee?: number; feePaidBy?: 'platform' | 'org' | 'donor';
  /** Donor chose to cover the processing fee: fee they paid on top of `amount` (the church still received `amount` in full). */
  feeCoveredByDonor?: number; grossCharged?: number;
  stripeChargeId?: string; stripeSubscriptionId?: string; stripeInvoiceId?: string;
  disputeStatus?: string; refundJournaled?: number;
}

export interface ChmsBatch {
  id: string; orgId: string; name: string; date: string;
  expectedTotal?: number; expectedCount?: number;   // deposit-slip control totals for balancing
  status: 'OPEN' | 'BALANCED' | 'POSTED' | 'DEPOSITED';
  openedBy: string; closedBy?: string; depositedAt?: number; createdAt: number;
  // Finance Hub additions (all optional)
  postedAt?: number;
  /** Posted while out of balance — reason is mandatory; above threshold needs a second approver. */
  overrideReason?: string; overrideVariance?: number;
  overrideRequest?: { by: string; byName?: string; reason: string; variance: number; at: number };
  approvedBy?: string;
  depositRef?: string;
}

export interface ChmsPledge {
  id: string; orgId: string; personId?: string; householdId?: string; giverName?: string;
  fundId: string; fundName: string; amount: number; frequency: 'ONCE' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
  startDate: string; endDate?: string; status: 'ACTIVE' | 'FULFILLED' | 'CANCELLED';
  source?: ChmsSource; createdAt: number;
}

export interface ChmsAttendance {
  id: string; orgId: string; eventKey: string;     // e.g. "service:2026-10-04:10am" or "group:<ministryId>:<date>"
  eventLabel: string; date: string; ministryId?: string;
  personId?: string; guestName?: string; checkedInBy?: string; checkedInAt: number;
  source?: ChmsSource;
  /** Kiosk child-security code (printed on badge + pickup tag). */
  securityCode?: string;
  householdId?: string;
  visitor?: { phone?: string; email?: string; note?: string };
}

export interface ChmsNote {
  id: string; orgId: string; personId: string; authorUid: string; authorName: string;
  text: string; kind: 'CARE' | 'VISIT' | 'COUNSEL' | 'GENERAL';
  /** PASTORAL = pastors/ministers only; STAFF = staff. Finance can never read notes. */
  visibility: 'PASTORAL' | 'STAFF'; createdAt: number;
}

/** Ledger of every import run — powers preview history + one-click rollback. */
export interface ChmsImport {
  id: string; orgId: string; sourceSystem: string; startedBy: string; startedAt: number;
  counts: Record<string, { created: number; updated: number; skipped: number; failed: number }>;
  status: 'RUNNING' | 'DONE' | 'ROLLED_BACK' | 'FAILED'; fileNames: string[];
  warnings?: string[];
  /** Import engine extras (services/chmsImport). */
  rollbackAllowed?: boolean; rolledBackAt?: number; rolledBackBy?: string;
  totals?: { gifts: number; amount: number };
}

// ── Elevate Accounting stack (double-entry, fund-aware) ─────────────────────────
// Top-level collections keyed by orgId. Read: org.accountingViewUids (+ financeUids/pastorUids/admins).
// Write: org.accountingUids (MANAGE_ACCOUNTING) + financeUids/admins. Journals are never deleted — reversed.
// Pure posting logic lives in services/acctPosting.ts (no Firebase import) so server.ts can use it too.
export type AcctAccountType = 'ASSET' | 'LIABILITY' | 'NET_ASSET' | 'REVENUE' | 'EXPENSE';

/** Well-known accounts the automation posts to (resolved by systemKey, never by name). */
export type AcctSystemKey =
  | 'CASH_OPERATING' | 'STRIPE_CLEARING' | 'UNDEPOSITED_FUNDS' | 'ACCOUNTS_PAYABLE' | 'RECONCILIATION_DISCREPANCY'
  | 'CONTRIBUTIONS' | 'ONLINE_GIVING_FEES' | 'REFUNDS_CHARGEBACKS' | 'STRIPE_DISPUTE_FEES' | 'NET_ASSETS_RELEASED' | 'OPENING_BALANCE'
  | 'ACCOUNTS_RECEIVABLE' | 'INVOICE_REVENUE';   // Plajah Billing invoices

export interface AcctAccount {
  id: string; orgId: string; code: string; name: string;
  type: AcctAccountType; subtype?: string;
  /** Functional expense class for the 990 / functional-expense statement. */
  functionalClass?: 'PROGRAM' | 'MANAGEMENT' | 'FUNDRAISING';
  systemKey?: AcctSystemKey; parentId?: string; active: boolean; isSystem?: boolean;
  createdAt: number;
}

export interface AcctJournalLine {
  accountId: string; debit: number; credit: number;   // dollars, one of the two is 0
  fundId?: string; deptId?: string; memo?: string;
  /** Budget Pulse: tag a line to a project/campaign (AcctProject.id) — additive, optional. */
  projectId?: string;
}

export interface AcctJournal {
  id: string; orgId: string; date: string; period: string;   // period = 'YYYY-MM'
  memo: string; lines: AcctJournalLine[];
  source: { kind: 'CONTRIBUTION' | 'PAYOUT' | 'FEE' | 'REFUND' | 'DISPUTE' | 'EXPENSE' | 'BILL' | 'BILL_PAYMENT' | 'INVOICE' | 'INVOICE_PAYMENT' | 'BANK' | 'TRANSFER' | 'MANUAL' | 'OPENING' | 'REVERSAL'; id?: string };
  /** Deterministic idempotency key (e.g. "contrib:<id>") — re-posting the same event is a no-op. */
  key?: string;
  status: 'POSTED' | 'REVERSED'; reversalOf?: string; reversedBy?: string;
  createdBy: string; createdAt: number;
}

export interface AcctVendor {
  id: string; orgId: string; name: string; email?: string; phone?: string;
  address?: ChmsPerson['address']; taxId?: string; is1099?: boolean; w9Url?: string;
  defaultAccountId?: string; defaultFundId?: string; active: boolean; createdAt: number;
}

export type AcctExpenseStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'PAID' | 'VOID';
export interface AcctExpense {
  id: string; orgId: string;
  kind: 'EXPENSE' | 'BILL' | 'REIMBURSEMENT';            // BILL = pay later (AP); REIMBURSEMENT = staff paid out of pocket
  vendorId?: string; vendorName?: string; description: string;
  date: string; dueDate?: string; amount: number;
  accountId: string; fundId?: string; deptId?: string;   // deptId = ministry/department id (budget owner)
  receiptUrls?: string[]; invoiceNumber?: string;
  status: AcctExpenseStatus;
  submittedBy: string; submittedByName?: string; submittedAt?: number;
  approvedBy?: string; approvedAt?: number; rejectedReason?: string;
  paidAt?: number; paymentMethod?: 'CHECK' | 'ACH' | 'CARD' | 'CASH' | 'ONLINE'; checkNumber?: string; bankAccountId?: string;
  journalId?: string; paymentJournalId?: string;
  createdAt: number;
  // ── Spending flow (services/acctSpending.ts) — additive ──
  /** Purchase request (pre-approval): never payable itself; a later expense links via requestId. */
  isRequest?: boolean; requestId?: string;
  /** Approvals so far; `requiredApprovals` (default 1) is 2 above financeSettings.dualApprovalAbove. */
  approvals?: { uid: string; name?: string; at: number; note?: string }[];
  requiredApprovals?: number;
  rejectedBy?: string; rejectedAt?: number;
  voidReason?: string; voidedBy?: string; voidedAt?: number;
  recurringId?: string; payBatchId?: string;
  /** Reimbursements: who is owed the money (defaults to submitter). */
  payee?: string;
  deptName?: string; memo?: string;
  /** Budget Pulse: project/campaign this spend belongs to (AcctProject.id) — additive, optional. */
  projectId?: string;
}

export interface AcctBankAccount {
  id: string; orgId: string; name: string; last4?: string; accountId: string;   // accountId = GL cash account
  kind: 'CHECKING' | 'SAVINGS' | 'CREDIT_CARD' | 'STRIPE'; openingBalance?: number; active: boolean; createdAt: number;
  /** Set by the Books reconciliation screen when a statement is finished (locks the cleared lines). */
  lastReconciled?: { date: string; balance: number; at: number; by: string };
}

export interface AcctBankTxn {
  id: string; orgId: string; bankAccountId: string; date: string; amount: number;   // + deposit, - withdrawal
  description: string; externalId?: string;
  status: 'UNMATCHED' | 'MATCHED' | 'IGNORED'; matchedJournalId?: string; matchedPayoutId?: string;
  importId?: string; createdAt: number;
  /** Set when a reconciliation is finished — reconciled lines are locked. */
  reconciledAt?: number;
}

export interface AcctBudget {
  id: string; orgId: string; fiscalYear: number;
  /** amounts[0..11] = Jan..Dec (or fiscal-year months). */
  lines: { accountId: string; deptId?: string; fundId?: string; amounts: number[] }[];
  updatedAt: number;
}

// ── Budget Pulse (services/acctPulse.ts) — projects/campaigns + proactive alerts ───────────────
/** A budgeted project/campaign (building fund, mission trip, VBS). Spend is tagged via projectId (or fundId within dates). */
export interface AcctProject {
  id: string; orgId: string; name: string; deptId?: string; fundId?: string;
  budget: number; startDate: string; endDate: string;       // YYYY-MM-DD
  status: 'PLANNED' | 'ACTIVE' | 'DONE' | 'CANCELLED';
  createdBy?: string; createdAt: number; updatedAt?: number;
}
export type AcctAlertSeverity = 'INFO' | 'WATCH' | 'RISK' | 'CRITICAL';
/** Deduped alert (deterministic id = orgId_scope_kind_period) so each escalation level fires once. */
export interface AcctAlert {
  id: string; orgId: string;
  scope: 'ORG' | 'DEPT' | 'FUND' | 'PROJECT'; scopeId: string; deptId?: string;
  kind: string; severity: AcctAlertSeverity; period: string;
  title: string; message: string; nextStep?: string;
  amount?: number; daysLeft?: number | null;
  createdAt: number; source: 'server' | 'client';
  /** Who was notified; department heads read their alerts through this (see firestore.rules acctAlerts). */
  audienceUids?: string[];
  /** uid → timestamp. The only fields readers may update. */
  acknowledgedBy?: Record<string, number>;
  snoozedUntil?: Record<string, number>;
}

export interface AcctPeriod { id: string; orgId: string; period: string; status: 'OPEN' | 'CLOSED'; closedBy?: string; closedAt?: number; checklist?: Record<string, boolean>; }

// ── Stripe → ledger flow (written by server.ts; read by Finance Hub) ───────────
export interface ChmsPayout {
  id: string; orgId: string; stripeAccountId: string; stripePayoutId: string;
  amount: number; currency: string; arrivalDate: string; createdAt: number;
  status: 'pending' | 'in_transit' | 'paid' | 'failed' | 'canceled';
  method?: string; bankLast4?: string;
  gross?: number; fees?: number; refunds?: number; adjustments?: number; net?: number; lineCount?: number;
  reconciled: boolean; bankTxnId?: string; journalId?: string; syncedAt: number;
  /** Itemisation results (server): gifts matched, lines with no gift, payout.amount − sum(line net), Stripe couldn't itemise (manual payout). */
  matchedCount?: number; unmatchedCount?: number; difference?: number; unitemized?: boolean;
}

export interface ChmsPayoutLine {
  id: string; orgId: string; payoutId: string; stripeId: string;   // balance transaction id
  type: string; amount: number; fee: number; net: number; date: string; description?: string;
  contributionId?: string; stripePaymentId?: string;
}

/** Stripe processing fee / refund / dispute facts for a gift, attached to the contribution. */
export interface ChmsGiftStripeMeta { fee?: number; net?: number; refunded?: number; disputed?: boolean; payoutId?: string }

// ── Plajah Billing (invoices, estimates, payment links, payouts) ──────────────────
// ONE billing primitive for everyone doing business on Plajah: a personal profile (creator/freelancer),
// an organization (church/nonprofit/cultural), a business page, or a film production. Money moves on the
// ENTITY'S OWN Stripe account (direct charges via the Stripe-Account header) — Plajah never holds funds.
// Every feature sits behind a billing flag (services/billingFlags.ts): OFF = "Coming soon", never half-working.
export type BillingEntityKind = 'USER' | 'ORG' | 'BUSINESS' | 'PRODUCTION';

/** Who is billing. `ownerUid` is the Plajah user allowed to administer it (verified server-side). */
export interface BillingEntityRef { kind: BillingEntityKind; id: string }

/** Stripe connection state of an entity (stored on the entity doc as stripeAccountId + mirrored status). */
export interface BillingConnection {
  entity: BillingEntityRef; stripeAccountId?: string;
  chargesEnabled?: boolean; payoutsEnabled?: boolean; detailsSubmitted?: boolean;
  requirementsDue?: string[]; checkedAt?: number;
}

export interface BillingCustomer {
  id: string; entityKey: string;            // entityKey = `${kind}:${id}`
  name: string; email?: string; phone?: string; company?: string;
  address?: { line1?: string; line2?: string; city?: string; region?: string; postal?: string; country?: string };
  plajahUid?: string;                       // when the customer is a Plajah user → in-app delivery
  stripeCustomerId?: string;                // customer object on the ENTITY's Stripe account
  taxExempt?: boolean; notes?: string; createdAt: number; archived?: boolean;
}

export interface BillingItem {              // price book: reusable products / services
  id: string; entityKey: string; name: string; description?: string;
  unitAmount: number;                       // dollars
  unit?: string;                            // 'hour' | 'day' | 'each' …
  taxable?: boolean; accountId?: string;    // org books: revenue account for auto-posting
  active: boolean; createdAt: number;
}

export interface InvoiceLine { itemId?: string; description: string; quantity: number; unitAmount: number; taxable?: boolean }

export type InvoiceStatus = 'DRAFT' | 'OPEN' | 'PARTIAL' | 'PAID' | 'VOID' | 'UNCOLLECTIBLE' | 'OVERDUE';
export interface Invoice {
  id: string; entityKey: string; entity: BillingEntityRef;
  number: string; customerId: string; customerName: string; customerEmail?: string;
  lines: InvoiceLine[];
  subtotal: number; discount?: number; tax?: number; total: number; amountPaid: number; amountDue: number; // dollars
  currency: string;                         // 'usd'
  issueDate: string; dueDate: string;       // YYYY-MM-DD
  memo?: string; footer?: string; poNumber?: string; projectRef?: string;
  status: InvoiceStatus;
  /** Deposits / milestones: each installment is paid separately via the same hosted invoice page. */
  schedule?: { label: string; amount: number; dueDate: string; paid?: boolean }[];
  recurring?: { interval: 'week' | 'month' | 'year'; every: number; endDate?: string; nextRun?: string; templateOf?: string };
  stripeInvoiceId?: string; hostedUrl?: string; pdfUrl?: string;        // Stripe-hosted page + PDF on the entity's account
  reminders?: { beforeDueDays?: number[]; afterDueDays?: number[]; lastSentAt?: number };
  sentAt?: number; paidAt?: number; viewedAt?: number;
  scheduledSendAt?: number; offlinePayment?: { reason: string; method?: string; at: number };
  createdBy: string; createdAt: number; updatedAt: number;
}

export interface Estimate {                 // quote → accepted → converted to an Invoice
  id: string; entityKey: string; entity: BillingEntityRef; number: string;
  customerId: string; customerName: string; lines: InvoiceLine[]; total: number; validUntil?: string; memo?: string;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'CONVERTED';
  convertedInvoiceId?: string; acceptToken?: string; createdBy: string; createdAt: number;
}

export interface PaymentLink {              // reusable "pay me" link / QR (tip jar, deposits, retainers, tickets)
  id: string; entityKey: string; entity: BillingEntityRef; title: string; description?: string;
  amount?: number; allowCustomAmount?: boolean; active: boolean;
  stripePaymentLinkId?: string; url?: string; createdBy: string; createdAt: number;
}

/** Keys for services/billingFlags.ts — every one defaults OFF (Coming soon). */
export type BillingFlagKey =
  | 'INVOICES' | 'ESTIMATES' | 'RECURRING_INVOICES' | 'INSTALLMENTS' | 'REMINDERS' | 'PAYMENT_LINKS'
  | 'CUSTOMERS' | 'PRICE_BOOK' | 'BALANCE_DASHBOARD' | 'SALES_TAX' | 'ACCOUNTING_SYNC' | 'CREW_PAY' | 'PRODUCTION_FINANCE';

/** Per-entity billing defaults — doc `billingSettings/{entityKey}` (client-writable by entity admins; server builder adds the rule). */
export interface BillingSettings {
  entityKey: string; entity: BillingEntityRef;
  numberPrefix?: string;                    // e.g. "INV-"
  defaultTermsDays?: number;                // 0 = on receipt
  defaultMemo?: string; defaultFooter?: string;
  acceptCard?: boolean; acceptAch?: boolean;
  defaultReminders?: boolean;
  businessName?: string; logoUrl?: string; replyToEmail?: string;
  updatedAt: number;
}

/** Response of GET /api/billing/balance. Amounts in dollars. */
export interface BillingBalance {
  available: number; pending: number; currency?: string;
  payouts: { id: string; amount: number; status: string; arrivalDate: string; method?: string }[];
  last30: { gross: number; fees: number; refunds: number; net: number };
}

// ── Hiring / volunteers (ATS) — see docs/ATS_HIRING_VOLUNTEERS_PLAN.md ────────
// Built on the Organization backbone: a JobPosting belongs to an org; an Application is its
// OWN entity (an applicant is NOT a member yet) that, on HIRED, becomes an employee + badge.
export type ApplicationStage = 'APPLIED' | 'SCREENING' | 'INTERVIEW' | 'OFFER' | 'HIRED' | 'REJECTED' | 'WITHDRAWN';

export interface ApplicationQuestion {
  id: string;
  prompt: string;
  type: 'TEXT' | 'CHOICE' | 'BOOLEAN' | 'FILE';
  required?: boolean;
  options?: string[];
}

export interface JobPosting {
  id: string;
  orgId: string;
  postingType: 'JOB' | 'VOLUNTEER';
  title: string;
  roleKey?: string;
  /** Additional org-wide role keys held simultaneously (e.g. ['MEMBER', 'INSTRUCTOR', 'DEPARTMENT_VOLUNTEER']). */
  roleKeys?: string[];              // maps to the org's template roleDefs (the role being filled)
  productionId?: string;         // film staffing target; uses the same ATS without requiring an organization
  productionTitle?: string;
  productionDepartment?: string;
  productionRoleKey?: string;
  description: string;
  location?: string;
  isRemote?: boolean;
  employmentType?: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'GIG' | 'VOLUNTEER';
  compRange?: string;            // free-text pay range (jobs); shift needs (volunteers) use shiftNeeds
  shiftNeeds?: string;
  questions?: ApplicationQuestion[];
  status: 'OPEN' | 'PAUSED' | 'CLOSED';
  createdBy: string;
  createdAt: number;
  updatedAt?: number;
}

export interface StaffNote {
  id: string;
  authorUid: string;
  authorName?: string;
  text: string;
  timestamp: number;
}

export interface Application {
  id: string;
  jobId: string;
  orgId: string;
  productionId?: string;
  applicantUid?: string;         // absent for anonymous volunteer signups
  applicantName: string;
  applicantEmail?: string;
  applicantPhoto?: string;
  answers?: Record<string, string>;
  resumeUrl?: string;
  links?: string[];
  stage: ApplicationStage;
  rating?: number;               // 1-5, owner's rating
  notes?: StaffNote[];
  source?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface OrgMembership {
  id: string;
  orgId: string;
  userId: string;
  role: OrgRole;
  status: 'ACTIVE' | 'PENDING' | 'BANNED';
  displayName: string;
  photoUrl?: string;
  title?: string;        // staff title, e.g. "Youth Pastor", "Tour Manager"
  joinedAt: number;

  // ── Employee / delegated-role fields (business pages) ──────────────────────
  /** Template role key (services/businessTemplates.ts), e.g. "AR", "CHEF". Drives the badge. */
  roleKey?: string;
  /** IT Admin, Senior Pastor and finance roles actually held. Server-only: `roleKey`/`roleKeys` alone grant none of their powers. */
  protectedRoles?: string[];
  /** Additional org-wide role keys held simultaneously (e.g. ['MEMBER', 'INSTRUCTOR', 'DEPARTMENT_VOLUNTEER']). */
  roleKeys?: string[];
  /** True when this membership represents an employee (renders as a work badge). */
  isEmployee?: boolean;
  /** For an owner-created managed employee: the uid of the Firestore-only EMPLOYEE profile. */
  employeeProfileUid?: string;
  /** How this membership originated — set the accept handshake accordingly. */
  source?: 'OWNER_CREATED' | 'SELF_APPLIED';
  /** uid of the owner/admin who created or invited this member. */
  invitedBy?: string;
  /** When a PENDING membership was accepted → ACTIVE. */
  acceptedAt?: number;
  /** Per-member permission override; when unset, defaults derive from `role`. */
  permissions?: OrgPermission[];

  // ── Elevate roles + rosters ────────────────────────────────────────────────
  /** Which public roster this person sits on. */
  rosterGroup?: RosterGroup;
  /** Display ordering inside the roster (lower first). */
  rosterOrder?: number;
  /** True for the Senior Pastor / lead of the institution (shown first, pastoral roster). */
  isSenior?: boolean;
  /** About blurb SPECIFIC to this organization (separate from their personal Plajah bio). */
  aboutInOrg?: string;
  /** Org-specific headshot override (falls back to photoUrl). */
  orgPhotoUrl?: string;
  /** When true, this org role is mirrored onto the person's personal Plajah profile. */
  syncToProfile?: boolean;
  /** Roles held inside specific sub-ministries (a person can lead several). */
  ministryRoles?: { ministryId: string; roleKey: string; title?: string }[];
  /** Invite token this membership was redeemed from (rules verify it on create). */
  inviteToken?: string;

  // ── Pre-provisioned accounts (services/elevateAccounts) ────────────────────
  /** True while this seat belongs to a pre-provisioned (unclaimed) Plajah account. Cleared on claim. */
  isProvisioned?: boolean;
  /** The chmsPeople record this provisioned seat was created from (import / directory). */
  provisionedPersonId?: string;
  /** Member ID the person can claim with or auto-populated on backend approval (mirrors ChmsPerson.memberNumber). */
  memberNumber?: string;
  /** Employment / staff number auto-populated on backend approval (e.g. "GCC-EMP-4821"). */
  employeeNumber?: string;
  /** Lower-cased email the person can claim with (never shown publicly). */
  claimEmailLower?: string;
  /** Department / ministry ids this person belongs to (from the import or roster). */
  ministryIds?: string[];
  /** When a real person claimed the provisioned seat. */
  claimedAt?: number;
  /** Claim-invitation email state, written only by the server (routes/elevateInvites.ts). */
  claimInviteStatus?: 'SENT' | 'FAILED' | 'BOUNCED' | 'OPTED_OUT';
  claimInviteEmail?: string;
  claimInviteSentAt?: number;
  claimInviteCount?: number;
  /** Member onboarding details submitted with a PENDING membership request (doubles as church/org member onboarding). */
  onboarding?: OrgMembershipOnboarding;
}

/** Member onboarding payload submitted when requesting org/church membership (requires org approval).
 *  NOTE: Private contact/address/family fields are stored in `orgOnboardingVault/{membershipId}` and `chmsPeople/{id}`
 *  and NEVER exposed on public platform surfaces. */
export interface OrgMembershipOnboarding {
  firstName: string;
  lastName: string;
  preferredName?: string;
  email?: string;
  phone?: string;
  address?: {
    line1?: string;
    line2?: string;
    city?: string;
    region?: string;
    postal?: string;
  };
  birthDate?: string;
  maritalStatus?: string;
  familyMembers?: string;
  skills?: string[];
  memberNumber?: string;
  employeeNumber?: string;
  requestedRoleKey?: string;
  ministryIds?: string[];
  isExistingCongregant?: boolean;
  directoryVisible?: boolean;
  hasPrivateVault?: boolean;
  householdNote?: string;
  note?: string;
  submittedAt: number;
}

export interface OrgSecuritySettings {
  /** Block screenshots, PrintScreen, window-blur capture, and PDF printing on Finance, Giving & Accounting views (default: true). */
  blockFinancialScreenshots?: boolean;
  /** Render dynamic forensic watermark (viewer name + uid + timestamp) over financial ledgers (default: true). */
  financialWatermark?: boolean;
  /** Never expose member email, phone, or home address on any public org/profile UI (always enforced). */
  strictPublicPiiFirewall?: boolean;
  /** Default new member directory visibility to private/opt-in only (default: true). */
  directoryOptInOnly?: boolean;
  /** Auto-generate and populate Member ID & Employment Number on backend upon approval (default: true). */
  autoAssignIdsOnApproval?: boolean;
  /** Mask sensitive dollar amounts & PII by default until hovered or unlocked (screen-share safe mode). */
  defaultMaskMode?: boolean;
  updatedAt?: number;
  updatedBy?: string;
}

/** Which roster a role appears on. Org pages render PASTORAL → LEADERSHIP → STAFF; the rest are operational only. */
export type RosterGroup = 'PASTORAL' | 'LEADERSHIP' | 'STAFF' | 'VOLUNTEER' | 'MEMBER';

/** A role someone holds in an org, mirrored on their personal profile (users/{uid}.orgAffiliations). */
export interface OrgAffiliation {
  orgId: string;
  orgName: string;
  orgLogoUrl?: string;
  roleKey: string;
  title: string;          // "Senior Pastor", "Youth Leader"
  ministryName?: string;
  memberNumber?: string;
  employeeNumber?: string;
  about?: string;         // the org-specific about blurb
  since?: number;
}

/** A shareable role-setup invite (link / QR / email). Doc id IS the unguessable token. */
export interface OrgInvite {
  id: string;             // token
  orgId: string;
  orgName: string;
  roleKey: string;
  title?: string;
  ministryId?: string;
  rosterGroup?: RosterGroup;
  /** Pre-fill for the invitee. */
  inviteeName?: string;
  inviteeEmail?: string;
  /** If true the redeemed membership starts PENDING until an authorised member approves. */
  requireApproval?: boolean;
  maxUses: number;        // 1 = personal invite, N = a team link
  uses: number;
  expiresAt: number;
  createdBy: string;
  createdAt: number;
  revoked?: boolean;
}

export interface ClubPost {
  id: string;
  clubId: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  content: string;
  type: 'POST' | 'ANNOUNCEMENT' | 'ARTICLE_LINK';
  attachments?: Array<{ type: string; url: string; title?: string; thumbnailUrl?: string; assetId?: string }>;
  likes: string[];
  commentCount: number;
  isPinned: boolean;
  isBulletin: boolean;
  isNewArticle: boolean;
  channelId?: string;  // null = general channel
  timestamp: number;
}

export interface ClubGalleryItem {
  id: string;
  clubId: string;
  uploaderId: string;
  uploaderName: string;
  uploaderPhoto?: string;
  type: 'PHOTO' | 'VIDEO' | 'MUSIC' | 'ARTICLE' | 'BOOK' | 'PLAYLIST';
  url: string;
  thumbnailUrl?: string;
  title: string;
  description?: string;
  assetId?: string;
  likes: string[];
  timestamp: number;
}

export interface ClubChatMessage {
  id: string;
  clubId: string;
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  content: string;
  isSticky: boolean;
  timestamp: number;
}

export interface ClubEvent {
  id: string;
  clubId: string;
  hostId: string;
  title: string;
  description?: string;
  type: 'LIVE_TALK' | 'LIVE_STREAM' | 'WATCH_PARTY';
  scheduledAt: number;
  isExclusive: boolean;
  isActive: boolean;
  attendeeIds: string[];
  /** WATCH_PARTY: the movie/video/book/album this event plays, so the card + launcher know it. */
  linkedContentId?: string;
  linkedContentTitle?: string;
  linkedContentThumb?: string;
  /** Virtual (synced watch party) vs in-person. */
  isVirtual?: boolean;
  /** When live, the synchronized party (parties/{id}) attendees join to follow the host. */
  partyId?: string;
  timestamp: number;
}

export interface ClubStickyNote {
  id: string;
  clubId: string;
  userId: string;
  content: string;
  color: string;
  timestamp: number;
}

export interface BrandAccount {
  id: string;
  name: string;
  description: string;
  logoUrl?: string;
  coverUrl?: string;
  adminId: string;
  managers: string[];
  brandPages: string[];
  managedArtistIds: string[];
  timestamp: number;
}

export interface PPVEvent {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  /** Write-only input to createPPVEvent. Stored in ppv_events/{id}/private/stream; only old docs carry it here. */
  streamUrl?: string;
  price: number;
  isExclusive: boolean; // Members only
  startTime: number;
  duration: number; // in minutes
  status: 'UPCOMING' | 'LIVE' | 'ENDED';
  purchasedBy?: string[]; // UIDs
  photoPoolId?: string;
}

export interface Lesson {
  id: string;
  title: string;
  description: string;
  type: 'VIDEO' | 'AUDIO' | 'TEXT';
  contentUrl?: string;
  textContent?: string;
  order: number;
  /** Creator courses group lessons into modules/weeks. */
  section?: string;
  /** Free preview lesson, visible to non-enrolled visitors on the course page. */
  preview?: boolean;
}

export interface Assignment {
  id: string;
  title: string;
  description: string;
  dueDate: number;
  maxPoints: number;
}

export interface Submission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  contentUrl?: string;
  textContent?: string;
  grade?: number;
  feedback?: string;
  timestamp: number;
  /**
   * The class this submission belongs to. Required on create by the rules (the student must be in
   * that class's enrolledStudents); also lets the owner query a gradebook.
   */
  classroomId?: string;
}

export interface Classroom {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  price: number; // 0 for free
  syllabus: string;
  /**
   * Always [] on the public doc — the real coursework lives in
   * `classrooms/{id}/private/coursework` (owner + enrolled only; services/classroomCoursework).
   * Pre-split classes may still embed it here until the owner opens them. In-memory copies loaded
   * through the coursework service carry the real arrays.
   */
  lessons: Lesson[];
  assignments: Assignment[];
  /** Catalog-safe preview of the private coursework: lesson ids + titles only. */
  lessonOutline?: { id: string; title: string }[];
  /** Catalog-safe count of the private assignments. */
  assignmentCount?: number;
  /** Filled by services/classRoster for the class's teacher and students; lives on private/roster. */
  enrolledStudents: string[]; // UIDs
  /** Public seat count. */
  enrolledCount?: number;
  /** 'open' lets anyone self-enroll (publicly listed creator courses). Default closed: teacher add or join code. */
  enrollment?: 'open' | 'closed';
  liveSessionUrl?: string;
  category: string;
  // Which track this class belongs to. Both share the same classroom infrastructure:
  //   ACADEMIC — K-12/academia, run by a verified TEACHER (standards, Learner Ledger,
  //              provisioned student accounts). CREATOR — creator-economy course (MasterClass/
  //              Skillshare/tutoring-style) run by an INSTRUCTOR; learners self-enroll. Existing
  //              classes (no track) are treated as CREATOR. See docs/education blueprint.
  track?: 'ACADEMIC' | 'CREATOR';
  gradeBand?: string; // academic only — e.g. 'g34'
  schoolId?: string;  // the emergent School this classroom (a Club) belongs to
  // ── Creator-course fields (all optional; academic classes ignore them) ──
  /** DRAFT courses are hidden from the public directory. Missing = PUBLISHED (legacy classes). */
  status?: 'DRAFT' | 'PUBLISHED';
  tagline?: string;
  /** "By the end you will…" bullets shown on the course page. */
  outcomes?: string[];
  level?: 'beginner' | 'intermediate' | 'advanced' | 'all';
  format?: 'SELF_PACED' | 'COHORT' | 'LIVE';
  /** Cohort / live-series start (ms). */
  startDate?: number;
  /** Seat cap for cohort / live courses. 0 or missing = unlimited. */
  capacity?: number;
  accent?: string;
  createdAt?: number;
  publishedAt?: number;
  /** Evite / Event created to launch the course. */
  launchEventId?: string;
}

// ── Emergent school model ──────────────────────────────────────────────────────
// A school grows from teachers up: the first teacher to enter its name auto-creates it
// UNOFFICIAL; as colleagues join it becomes BUILDING; it turns OFFICIAL only when a verified
// teacher who works there claims it (or a district pre-provisions it). Mirrors the Clubs
// "Claim as Founder" pattern. Backend: routes/schools.ts + services/schoolService.ts.
export type SchoolState = 'UNOFFICIAL' | 'BUILDING' | 'OFFICIAL';
export type SchoolOrgType = 'school' | 'district' | 'homeschool' | 'pod' | 'micro-school' | 'university';

export interface School {
  id: string;
  name: string;
  normalizedName: string;      // lowercase/trimmed/de-punctuated — used to de-dupe on resolve
  state: SchoolState;
  orgType: SchoolOrgType;
  createdByUid: string;        // the first teacher (founder-of-record)
  createdAt: number;
  domain?: string;             // e.g. 'lincolnhs.edu' inferred from institutional teacher emails
  districtId?: string;         // set when under a district
  adminUids: string[];         // official admins — formed on claim / district provision
  teacherCount: number;
  overlayId?: string;          // framework overlay (secular/Catholic/Montessori/…)
  claimedByUid?: string;
  claimedAt?: number;
}

export type SchoolMemberStatus = 'PENDING' | 'CONFIRMED' | 'ADMIN';
export interface SchoolMembership {
  id: string;                  // `${schoolId}__${uid}`
  schoolId: string;
  uid: string;
  status: SchoolMemberStatus;  // PENDING → a colleague confirms → CONFIRMED; ADMIN once claimed
  role: 'TEACHER' | 'ADMIN';
  joinedAt: number;
  confirmedByUid?: string;
  emailDomain?: string;
}

export interface SchoolClaim {
  id: string;
  schoolId: string;
  requestedByUid: string;
  requestedAt: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  evidenceDomain?: string;     // the matching institutional email domain, if any
  resolvedAt?: number;
  resolvedByUid?: string;
}

export interface ClassroomModule {
  id: string;
  name: string;
  description: string;
  url: string; // The experience ID or route
  coverArt: string;
  createdAt: number;
  isActive: boolean;
}

export interface ProgressReport {
  id: string;
  classId: string;
  studentId: string;
  overallGrade: number;
  completedLessons: string[]; // Lesson IDs
  lastAccessed: number;
}

export interface VideoChatSession {
  id: string;
  roomId: string; // Linked to ChatRoom
  participants: { uid: string; displayName: string; photoURL: string; isMuted: boolean; isVideoOff: boolean }[];
  startTime: number;
  isActive: boolean;
}

export interface ArticleBlock {
  id: string;
  type: 'TEXT' | 'IMAGE' | 'AUDIO' | 'VIDEO' | 'QUOTE' | 'HEADING';
  content: string; // Text or URL
  layout?: 'FULL' | 'LEFT' | 'RIGHT' | 'CENTER'; // For text wrap
  caption?: string;
  assetId?: string; // Reference to backend asset
}

export interface Article {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  title: string;
  subtitle?: string;
  coverImage?: string;
  blocks: ArticleBlock[];
  timestamp: number;
  isPublic: boolean;
  tags?: string[];
  likesCount: number;
  commentsCount: number;
  readTime?: number; // in minutes
  category?: string;
  // News/sports aggregator fields
  url?: string;
  imageUrl?: string;
  source?: string;
  content?: string;
  // ── Tela-powered article engine + journalist toolset (services/journalist/*) ──
  /** Present when the article body is a Tela document. Absent = legacy blocks article (rendered via a read-only Tela bridge). */
  tela?: {
    docId: string;
    /** Newest published version. Live articles follow this. */
    versionId: string;
    templateId?: string;
    /** 'live' follows the newest version; 'archived' is pinned to `pinnedVersionId` and never changes. */
    mode: 'live' | 'archived';
    pinnedVersionId?: string;
  };
  status?: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'RETRACTED';
  publishedAt?: number;
  /** Derived at publish time so feeds, search and OG cards never need the Tela bundle. */
  bodyText?: string;
  bodyHtml?: string;
  wordCount?: number;
  /** Append-only public correction log (see services/journalist/correctionLog.ts). */
  notices?: Array<{ id: string; label: 'CORRECTION' | 'UPDATE' | 'EDITORS_NOTE' | 'RETRACTION' | 'CLARIFICATION'; text: string; at: number; byUid: string; byName: string; versionId?: string; previousVersionId?: string }>;
  disclosures?: { aiAssisted: boolean; aiNote?: string; sponsored: boolean; sponsorName?: string; affiliateLinks: boolean; conflictOfInterest: boolean; conflictNote?: string };
  imageRights?: Array<{ ref: string; credit: string; license: string; sourceUrl?: string }>;
  embargoUntil?: number;
  publicationId?: string;
  section?: string;
  /** 'FREE' (default) | 'SUBSCRIBERS' | 'PAID' (buy-to-own issue). */
  access?: 'FREE' | 'SUBSCRIBERS' | 'PAID';
  /** Members-only articles: the free preview shown to non-members (the full text is server-only). */
  preview?: string;
  /** True when the body lives in articles/{id}/private/body and is served by /api/articles/:id/body. */
  bodyPrivate?: boolean;
  modifiedAt?: number;
  /** Unpublished edits to an already-published (or scheduled) article. Never visible to readers; copied live only by an explicit publish (with a notice when the text changed). */
  draft?: { title: string; subtitle?: string; coverImage?: string; blocks: ArticleBlock[]; category?: string; tags?: string[]; savedAt: number } | null;
}

export interface LiveTalk {
  id: string;
  hostId: string;
  hostName: string;
  hostPhoto: string;
  title: string;
  description: string;
  topic: string;
  category: string;
  isActive: boolean;
  speakers: Array<{ uid: string; name: string; photoURL: string; isMuted: boolean }>;
  listeners: string[]; // UIDs
  /** UIDs of listeners requesting to speak (host approves → promoted to a speaker). */
  raisedHands?: string[];
  sharedAssets: SharedAsset[];
  timestamp: number;
}

export interface SharedAsset {
  id: string;
  type: 'MUSIC' | 'VIDEO' | 'ALBUM' | 'BOOK';
  title: string;
  url: string;
  sharedBy: string; // UID
  timestamp: number;
  mediaId?: string;
}

export type ExperienceMode =
  | 'RAW_DOG'
  | 'MUSIC_CREATOR'
  | 'WRITER'
  | 'SPORTS_FAN'
  | 'STORY_TELLER'
  | 'CONTENT_CREATOR'
  | 'SCIENCE_ENGINEER';

/** Maturity ceiling, lowest → highest. The safety engine hides anything above the
 *  viewer's ceiling. Child accounts default to 'PG'. */
export type MaturityRating = 'G' | 'PG' | 'PG13' | 'TEEN' | 'MATURE';

/** Mature theme categories that parents can automatically hide on a child's account. */
export type BlockedMatureTheme =
  | 'violence'      // Violence, combat, weapons, fighting
  | 'horror'        // Scary, horror, thriller, jump-scares
  | 'profanity'     // Strong language, cursing, insults
  | 'romance'       // Dating, romantic/suggestive themes
  | 'substances'    // Alcohol, tobacco, drugs, vaping
  | 'gambling'      // Casino, betting, loot-box mechanics
  | 'unratedUgc';   // Unmoderated / unrated community uploads

/** Platform sections that a parent can toggle on/off for a child. */
export type ControllableSurfaceGroup =
  | 'GAMES'         // Arcade & Games
  | 'VIDEOS'        // Reello & Video Hub
  | 'MOVIES_TV'     // Taleo Movies & Live TV
  | 'MUSIC'         // Chora Music & Radio
  | 'BOOKS'         // Lorea Books & Comics
  | 'FEED'          // Social Feed & Discussions
  | 'CHAT'          // Messaging & Live Rooms
  | 'LIVE_HUB'      // Live Streams & Events
  | 'CREATOR';      // Creation Studios & Labs

/** Category buckets for per-category daily time allowances. */
export type ChildActivityCategory =
  | 'learning'
  | 'games'
  | 'videos'
  | 'movies'
  | 'music'
  | 'books'
  | 'social'
  | 'creative'
  | 'other';

export interface ChildActivityEntry {
  id: string;
  timestamp: number;
  category: ChildActivityCategory;
  action: 'view_opened' | 'lesson_completed' | 'reading_session' | 'writing_session' | 'game_played' | 'video_watched' | 'post_created' | 'blocked_attempt';
  title: string;
  detail?: string;
  viewId?: string;
  durationMins?: number;
  flaggedReason?: string;
}

export interface ChildScreenTimeSummary {
  /** YYYY-MM-DD in local time */
  dateKey: string;
  totalMins: number;
  byCategory: Partial<Record<ChildActivityCategory, number>>;
  updatedAt: number;
}

export interface ParentalControls {
  /** Hide adult / explicit / NSFW / age-restricted content. ON by default for children
   *  and not child-overridable. */
  adultFilter: boolean;
  /** Highest maturity the viewer may see. */
  maxMaturity: MaturityRating;
  /** Run the social Feed through the safety filter (hide adult-themed posts). */
  hideAdultPosts: boolean;
  /** Re-skin the whole experience as Kids Mode (friendlier theme, curated entry points,
   *  adult surfaces hidden). */
  kidsMode: boolean;
  /** Daily screen-time cap in minutes (0 / undefined = unlimited). */
  dailyTimeLimitMins?: number;
  /** Allowed hours window (24h local), e.g. { start: 7, end: 20 }. */
  allowedHours?: { start: number; end: number };
  /** Guardian passcode (hashed) to unlock a locked session or change controls. */
  guardianPasscodeHash?: string;
  /** Surfaces a child may open in Kids Mode (allow-list of AppView ids). Empty = default set. */
  allowedSurfaces?: string[];
  /** Voca read-aloud: allow the browser's cloud speech recognition (audio goes to the browser vendor's speech
   *  service). Off by default for children — without it Voca runs in Listener mode (no audio processed). */
  speechRecognition?: boolean;
  /** Homeroom chat: text chat with classmates (voice notes are always available). Granted by the guardian
   *  on the child's request, with limits. */
  textChat?: { enabled: boolean; scope: 'classes' | 'classes_clubs'; hours?: { start: number; end: number }; expiresAt?: number; grantedAt?: number };
  /** Automatically hide content matching mature themes (violence, horror, romance, etc.). */
  autoHideMatureThemes?: boolean;
  /** Specific mature theme categories blocked on this account. */
  blockedThemes?: BlockedMatureTheme[];
  /** Automatically filter out common profanity/slurs across posts, comments, titles, and captions. */
  profanityFilter?: boolean;
  /** Custom list of words/phrases/topics blocked by the parent (case-insensitive match). */
  blockedWords?: string[];
  /** Platform surface groups disabled by the parent (e.g. ['GAMES', 'FEED', 'LIVE_HUB']). */
  blockedSurfaces?: ControllableSurfaceGroup[];
  /** Per-category daily time allowances in minutes (0 or undefined = no category-specific cap). */
  categoryLimitsMins?: Partial<Record<ChildActivityCategory, number>>;
  /** School-hours focus mode: restrict non-learning surfaces during weekday school hours (8am-3pm). */
  schoolHoursLearningOnly?: boolean;
  /** Parent-visible copy of the child's login password so the parent can view/remind the child. */
  /** Timestamp of last password reset by parent. */
  passwordUpdatedAt?: number;
  updatedAt?: number;
  updatedBy?: string;
}

export type AppView = 'LANDING' | 'DASHBOARD' | 'CREATOR' | 'PLAYER' | 'PREVIEW' | 'SEARCH' | 'FEED' | 'USER_PROFILE' | 'LIVE_HUB' | 'RADIO' | 'LIVE_TV' | 'GAMES' | 'CHAT' | 'GAME_PLAYER' | 'CLASSROOMS' | 'CLASSROOM_DETAIL' | 'PPV_EVENTS' | 'VIDEOS' | 'BOOKS' | 'BOOK_READER' | 'MUSIC' | 'GLOBAL_PHOTOS' | 'ART_GALLERY' | 'EVENT_PHOTO_POOL' | 'ADMIN_DASHBOARD' | 'ARTICLES' | 'ARTICLE_EDITOR' | 'ARTICLE_VIEW' | 'BRAND_DASHBOARD' | 'VIDEO_MANAGER' | 'SANCTUARY' | 'SANCTUARY_HUB' | 'STORE' | 'STORE_HUB' | 'GARAGE_SALE' | 'BUSINESS_PUBLIC' | 'BRAND_PUBLIC' | 'ADMIN_AD_DASHBOARD' | 'PARTNER_DASHBOARD' | 'HELP_CENTER' | 'MOVIE_UX' | 'CLUBS' | 'CHARITY' | 'MOVIES_TV' | 'APPS' | 'APP_DETAIL' | 'APP_PLAYER' | 'POSTMAN' | 'WORLDS' | 'WORLD_MANAGER' | 'LIVETALK_GALLERY' | 'TEAM_DETAIL' | 'PLAYER_DETAIL' | 'PRIVATE_BOARDS' | 'AVATAR_STUDIO' | 'DISCUSSION' | 'DELETE_ACCOUNT' | 'BROWSER' | 'BUSINESS_DASHBOARD' | 'PLAJAH_BUSINESS' | 'PRAXIS' | 'AD_PACKAGES' | 'RELLO' | 'PLAJAH_SPORTS' | 'CREATOR_PAYMENTS' | 'ARTIST_MANAGER' | 'MELOS' | 'CAREER_IMPORT' | 'ARTIST_BOARDS' | 'EVENT_PRODUCTION_STUDIO' | 'TICKET_DESIGNER' | 'PLAJAH_PIXELS' | 'BIBLE' | 'AMBO' | 'AMBO_PRO' | 'FOLLOW_ALONG' | 'MEETING_JOIN' | 'VESPERS' | 'SACRED_LIBRARY' | 'ATHLETE_SHOWCASE' | 'MATCH_FAN_ROOMS' | 'CLASS_POINTS' | 'ACADEMIA_TOUR' | 'ACADEMIA_HOME' | 'ACADEMIA_DIRECTORY' | 'LEARN' | 'HOMESCHOOL' | 'INQUIRY' | 'ACADEMIA_LANDING' | 'ACADEMIA_COURSES' | 'SCHOOL_PACKAGE' | 'LANGUAGE_QUEST' | 'EDU_SOCIAL' | 'KIDS_LIBRARY' | 'ROOM' | 'PODCAST_STUDIO' | 'LIVE_TRANSLATION' | 'PODCAST_CALLIN' | 'PODCAST_LISTEN' | 'ORG_HUB' | 'TELEPROMPTER' | 'SPATIAL_MIXER' | 'MELOS_BEATS' | 'MEDIA_CONVERTER' | 'TRANSCRIPT_GRAPHICS' | 'COMIC_MUSEUM' | 'AUDIUS_ARTIST' | 'PLAJAH_ELEVATE' | 'PLATFORM_CHANGELOG' | 'MEDIA_ROUTER' | 'CROSSOVER' | 'SMART_DIRECTOR' | 'HISTORY_QUEST' | 'TV_SEARCH' | 'TERRA' | 'TERRA_MAP' | 'TERRA_PASSPORT' | 'TERRA_STUDIO' | 'TERRA_SCOUT' | 'TERRA_FILM' | 'TERRA_FEED' | 'TERRA_LISTINGS' | 'TERRA_LAW' | 'TERRA_STATUTES' | 'TERRA_DESK' | 'TELA' | 'TELA_EMBED_DEMO' | 'CREATOR_HUB' | 'MACHINE_ATLAS' | 'CREATOR_COURSES' | 'JOURNALIST_DESK' | 'PUBLICATION_PAGE'
  | 'PLAJAH_FSE'
  | 'LIVE_FX_LAB'
  | 'DJ_CONSOLE'
  | 'CHORA_MIXER'
  | 'PROJECT_FIRSTLIGHT'
  | 'WELCOME_PACKAGE'
  | 'EVENTS' | 'EVITE_STUDIO' | 'EVENT_DETAIL' | 'EVENT_CREATE' | 'EVENT_DASHBOARD' | 'MY_TICKETS' | 'EVENT_KIOSK' | 'RELEASE_ANALYTICS'
  | 'EVENT_PRODUCTION' | 'EVENT_PRODUCTION_DETAIL' | 'ARTIST_SERVICES'
  // Internal pitch documents — not linked in nav. Access via ?view=pitch-music|pitch-film|pitch-writer
  | 'PITCH_MUSIC' | 'PITCH_FILM' | 'PITCH_WRITER'
  // Book Authoring Studio
  | 'BOOK_STUDIO'
  // Music sync-license request inbox (track owners respond to Fabula filmmakers)
  | 'LICENSE_REQUESTS'
  // Pitch Deck Studio
  | 'PITCH_DECK_STUDIO'
  // Live Audio FX Audition Studio
  | 'LIVE_FX_LAB'
  // History Moments — Chora (music) and Taleo (film/TV)
  | 'CHORA_HISTORY' | 'TALEO_HISTORY'
  // Ora — personal productivity & wellbeing suite (docs/PLAJAH_WELLBEING_SUITE_BLUEPRINT.md)
  | 'ORA'
  // Music Theory Studio — Chora
  | 'MUSIC_THEORY'
  // Chora Conservatory — music museum (composers/musicians) + music history
  | 'CHORA_CONSERVATORY'
  // Film School — Taleo
  | 'FILM_SCHOOL'
  // Math Classroom (BETA) — Classrooms
  | 'MATH_CLASSROOM'
  // Student assignment view — do a worksheet (tutor + auto-grade) or practice via Time Attack
  | 'STUDENT_ASSIGNMENT'
  // "Learn the platform" — the one home for every Academia demo, tour and sandbox.
  | 'ACADEMIA_DEMOS'
  // Resettable source-to-experience demo powered by the production rich-lesson contract.
  | 'RICH_LESSON_STUDIO_DEMO'
  // The Sky — a learner's position in the real standards prerequisite graph.
  | 'ACADEMIA_SKY'
  // Assigned template lesson — steps + materials + rubric, turned in and graded by hand.
  // Separate from STUDENT_ASSIGNMENT: that route's `id` is a worksheetId, this one's is a
  // templateAssignment, and a lesson has no fillable fields to auto-grade.
  | 'STUDENT_LESSON'
  // Reading Quest (BETA) — Classrooms, Class-Points-integrated
  | 'READING_QUEST'
  | 'VOCA'
  | 'STUDENT_HOME'
  // Penna — handwriting workshop (form-scoring, pen/touch tracing)
  | 'HANDWRITING_WORKSHOP'
  // Science Quest (BETA) — NGSS cartridge on the same chassis
  | 'SCIENCE_QUEST'
  // Learner Ledger / Academic Passport — the portable record across subjects
  | 'LEARNER_LEDGER'
  // Teacher Tools — gradebook, plan-from-mastery, creative assessment
  | 'TEACHER_TOOLS'
  // Learning Support: IEP / 504 / neurodiversity plans, supports, resources and community
  | 'ACADEMIA_SUPPORT'
  // Year Curriculum (K–8 Math + ELA, 180 days, Tela worksheets) and the global Education Council
  | 'ACADEMIA_YEAR'
  | 'EDUCATION_COUNCIL'
  // Scan school paper: worksheets → matched assignments, flyers → calendar + family + notes
  | 'ACADEMIA_SCAN'
  // Business School — entrepreneurship, venture stages, P&L, entity formation, GTM
  | 'BUSINESS_SCHOOL'
  | 'BIZ_SIM'
  // Core Academic Disciplines
  | 'MATH_SCHOOL'
  | 'SCIENCE_SCHOOL'
  | 'LANGUAGE_ARTS_SCHOOL'
  // School of Money — the financial-literacy flagship (data/finlitCurriculum.ts on the school chassis)
  | 'MONEY_SCHOOL'
  // Civics Hall — the founding-documents flagship w/ the Telescoping Text reader
  | 'CIVICS_HALL'
  // Real Estate School — full-stack property program, labs run on Terra parcels
  | 'REAL_ESTATE_SCHOOL'
  | 'ECON_SCHOOL'
  | 'PHILOSOPHY_SCHOOL'
  // School of Journalism — PreK → J-School curriculum, Student Newsroom and Press Room
  | 'JOURNALISM_SCHOOL'
  // STEM Track — K–12 science/technology/engineering/math on Plajah Build (data/stem, components/StemTrackView)
  | 'STEM_TRACK'
  // Art College — four-year studio + scholarship curriculum with live museum study (data/artCollege)
  | 'ART_COLLEGE'
  // Music Law Library — statutes, landmark cases, live feed and the law-music course (components/academia/MusicLawLibrary)
  | 'MUSIC_LAW'
  // Periodicals — Publication Studio (student / pro) and the Lorea issue reader (services/publication)
  | 'PUBLICATION_STUDIO'
  | 'ISSUE_READER'
  // Floor Plan Builder — to-scale event floor plans, checks, materials/budget, review (components/floorPlan)
  | 'FLOOR_PLAN_BUILDER'
  // Event Workspace — one place per event (components/eventWorkspace)
  | 'EVENT_WORKSPACE'
  // Practice portfolio — virtual cash, real prices, reasoned journal
  | 'PAPER_TRADING'
  | 'PAPER_TRADING_CLASS'
  // Classroom as a Club — room interior: feed, sub-group classes, members, points
  | 'CLASSROOM_CLUB'
  // Student card — school ID (front) ⇄ stat card (back), verifiable Ledger
  | 'STUDENT_ID_CARD'
  // Audio Book Studio — Lorea (MAI Voice 2 + MAI Transcribe 1.5)
  | 'AUDIO_BOOK_STUDIO'
  // Science & Engineering hub
  | 'PLAJAH_LABS'
  // Plajah Research Manifesto — 5-section research platform pitch
  | 'RESEARCH_MANIFESTO'
  // TV Studio — browser production switcher (Blackmagic-style)
  | 'TV_STUDIO'
  // People directory — filters SearchView to users only
  | 'PEOPLE'
  // Structured debate system
  | 'DEBATES' | 'DEBATE_DETAIL'
  // Social feature hubs
  | 'CHALLENGES' | 'BROADCAST_CHANNELS' | 'CLOSE_FRIENDS' | 'POLL_ARCHIVE'
  | 'SOCIAL_INSIGHTS' | 'SIGNATURE_MOMENTS'
  // Health & Fitness hub
  | 'HEALTH_FITNESS'
  // Script Writing Studio — film, TV, stage
  | 'SCRIPT_STUDIO'
  // Plajah Studio — Hootsuite/Buffer-class publishing & scheduling suite
  | 'PLAJAH_STUDIO'
  // FABULA — story-aware video editor (Productions / Slate / Edit)
  | 'FABULA'
  // Plajah Gallery — shareable, self-contained photo experience (album-like, 3 view types)
  | 'GALLERY'
  // Plajah Gallery — the creation / edit editor (Phase 2)
  | 'GALLERY_EDIT'
  // Tela — the unified document canvas (P0: canvas + Writer + Grid devices)
  | 'TELA'
  // Tela reference-embed demo (P2b — live/follow-latest/pinned side by side)
  | 'TELA_EMBED_DEMO'
  // Dossier — museum/biography/documentary experiences (Douglass first)
  | 'DOSSIER'
  // Lorea Exhibition Hall — craft of writing (story, character, plot, prose, poetry, rhythm, grammar, journalism)
  | 'LOREA_EXHIBITS'
  // Lorea Lexicon — dictionary, thesaurus, etymology, slang and multilingual words (services/lexicon)
  | 'LOREA_LEXICON'
  // Machine Soul: Detroit techno history exhibition, Berlin connection, Juan Atkins tribute, 90s spot previz
  | 'TECHNO_EXHIBIT'
  // Chora Mixes — the dedicated long-form DJ-set player (waveform + Pixels auto-show)
  | 'MIX_PLAYER'
  | 'CELL_ATLAS'
  | 'SHOW_MODE'
  // Chora Artist Page — music-centric artist profile (Editorial Gallery layout)
  | 'CHORA_ARTIST'
  | 'BACK_SHOW'
  // Personal Artist Page — enriched external artist from music locker (Wikipedia + MusicBrainz)
  | 'PERSONAL_ARTIST'
  // Plajah Home — Matter smart home controller, repurposed device hub, intercom & digital frames
  | 'PLAJAH_HOME'
  // LD — Lighting Designer (top-level experience, peer to Chora/Pixels/Melos)
  | 'LD_MODE'
  // Plajah Build — maker & engineering hub (Electronics, CAD/BIM/Make, Sewing & Plush, Biology, Maker Exchange)
  | 'PLAJAH_BUILD'
  | 'PLAJAH_FORGE'
  // Plajah Drive — personal + org file storage (B2 + Bunny); owner preview until DRIVE_ENABLED
  | 'PLAJAH_DRIVE'
  // Plajah Phone — default dialer + SMS app on Android (components/phone/PhoneHub)
  | 'PHONE_HUB'
  // Plajah Plan — personal planner: Today / List / Board (components/plan, docs/plajah-plan.md)
  | 'PLAN';

const APP_VIEW_RUNTIME_ALIASES: Record<string, AppView> = {
  TELA_STUDIO: 'TELA',
  ADMIN: 'ADMIN_DASHBOARD',
  SOCIAL: 'FEED',
  PODCASTS: 'PODCAST_STUDIO',
};

export const AppView: Record<string, AppView> = new Proxy(APP_VIEW_RUNTIME_ALIASES, {
  get(target, prop) {
    if (typeof prop === 'string') {
      return target[prop] ?? (prop as AppView);
    }
    return undefined;
  },
});

// ── Script Writing Studio ─────────────────────────────────────────────────────

export type ScriptFormat =
  | 'FEATURE_FILM' | 'TV_PILOT' | 'TV_EPISODE' | 'SHORT_FILM'
  | 'WEB_SERIES' | 'STAGE_PLAY' | 'AUDIO_DRAMA';

export type ScriptElementType =
  | 'SCENE_HEADING' | 'ACTION' | 'CHARACTER' | 'DIALOGUE'
  | 'PARENTHETICAL' | 'TRANSITION' | 'SHOT' | 'SECTION' | 'NOTE';

// Industry shooting-script revision ladder (White is the locked shooting draft;
// each subsequent published revision advances one colour).
export type RevisionColor =
  | 'WHITE' | 'BLUE' | 'PINK' | 'YELLOW' | 'GREEN' | 'GOLDENROD'
  | 'BUFF' | 'SALMON' | 'CHERRY' | 'TAN' | 'GRAY';

export interface ScriptElement {
  id: string;
  type: ScriptElementType;
  text: string;
  revColor?: RevisionColor;
  notes?: string;
  linkedCharId?: string;
  locked?: boolean;
}

export interface ScriptBeat {
  id: string;
  label: string;
  description: string;
  pageTarget?: number;
  sceneElementId?: string;
  actNumber: number;
  beatType: string;
  color?: string;
}

export interface ScriptTitlePage {
  title: string;
  writtenBy: string;
  basedOn?: string;
  draftDate: string;
  contact?: string;
  address?: string;
  wgaNumber?: string;
  revisionColor?: RevisionColor;
}

export interface ScriptData {
  id: string;
  format: ScriptFormat;
  genre?: string;
  logline?: string;
  synopsis?: string;
  titlePage: ScriptTitlePage;
  elements: ScriptElement[];
  beats: ScriptBeat[];
  linkedWorldId?: string;
  linkedCharacterIds?: string[];
  currentRevisionColor?: RevisionColor;
  pageCount?: number;
  ownerId?: string;
  createdAt?: number;
  updatedAt?: number;
}

/** Custom emojis / stickers / GIFs that travel with a theme (an org's pack shows on its pages). */
export interface ThemePackItem { id: string; name: string; url: string }
export interface ThemePack { emojis: ThemePackItem[]; stickers: ThemePackItem[]; gifs: ThemePackItem[] }

/**
 * A complete, user- or org-authored theme: base look + 4-level accent palette + background
 * (solid / gradient / pattern / media preset) + optional pack. See services/themePalette.ts,
 * services/themeBackground.ts and components/settings/ThemeStudio.tsx.
 */
export interface ThemeSpec {
  id?: string;
  name?: string;
  base: ThemeType;
  palette?: import('./services/themePalette').ThemePalette;
  background?: import('./services/themeBackground').ThemeBackground;
  /** When background.kind === 'media': photos/videos to play as a slideshow (loops through in order). */
  mediaAssets?: { id: string; url: string; type: 'PHOTO' | 'VIDEO' }[];
  /** Seconds each photo stays up in a slideshow (videos play to their end). */
  slideSeconds?: number;
  pack?: ThemePack;
  updatedAt?: number;
}

export type ThemeType = 'DARK' | 'LIGHT' | 'PASTEL' | 'PLAJAH' | 'BIG_SCREEN' | 'PHONE' | 'ETHEREAL' | 'NEBULA' | 'CITRUS';

// ── Structured Debate System ──────────────────────────────────────────────────

export type DebateStatus =
  | 'PENDING'       // challenger issued, waiting for defender to accept
  | 'ACTIVE'        // both parties engaged, 24h clock running
  | 'DECLINED'      // defender declined — polite auto-message shown
  | 'ENDED'         // 24h elapsed, awaiting Aria judgment
  | 'JUDGED';       // Aria has delivered a verdict

export type DebateSide = 'CHALLENGER' | 'DEFENDER' | 'CHALLENGER_SUPPORT' | 'DEFENDER_SUPPORT';

/** A span of text the challenger marked up in the original post */
export interface DebateHighlightSegment {
  start: number;
  end: number;
  text: string;
}

export interface Debate {
  id: string;
  // Source context — for post-level debates, sourceCommentId is empty string
  sourceCommentId: string;
  sourceCommentText: string;
  sourcePostId: string;
  // Post-level debate fields
  isPostDebate?: boolean;
  sourcePostText?: string;
  highlightedSegments?: DebateHighlightSegment[];
  challengePoints?: string[];
  // Participants
  challengerId: string;
  challengerName: string;
  challengerPhoto: string;
  defenderId: string;
  defenderName: string;
  defenderPhoto: string;
  // Topic
  topic: string;                // resolved from comment text
  // Timing
  createdAt: number;
  acceptedAt?: number;
  endsAt: number;               // acceptedAt + 24h
  // Engagement
  challengerSupporters: string[];   // uids who side with challenger
  defenderSupporters: string[];     // uids who side with defender
  postCount: number;
  viewCount: number;
  // Moderation
  disqualified: { uid: string; name: string; reason: string; at: number }[];
  // Verdict
  verdict?: DebateVerdict;
  // Display
  heroImageUrl?: string;
  status: DebateStatus;
  // Highlights shown in gallery
  highlightQuote?: string;
  highlightSide?: DebateSide;
}

export interface DebatePost {
  id: string;
  debateId: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  side: DebateSide;
  text: string;
  mediaUrl?: string;
  mediaType?: 'PHOTO' | 'VIDEO' | 'AUDIO';
  dataVizPresetId?: string;
  timestamp: number;
  isDisqualified: boolean;
  disqualifyReason?: string;
  flaggedForReview: boolean;
  reactions: Record<string, string[]>;   // emoji → [uid]
  replyToId?: string;
}

export interface DebateVerdict {
  winner: 'CHALLENGER' | 'DEFENDER' | 'DRAW';
  winnerUid?: string;
  winnerName?: string;
  challengerScore: number;      // 0–100
  defenderScore: number;        // 0–100
  consensusScore: number;       // % of observers who agreed with winner
  publicVoteChallenger: number; // % of supporters who sided with challenger
  publicVoteDefender: number;
  summary: string;              // Aria's narrative overview
  factCheck: string;            // what each side got right/wrong
  ignoredFacts: string;         // important facts both parties missed
  debateQuality: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR';
  disqualificationNotes?: string;
  academicScore: {
    logic: number;          // 0–10
    evidence: number;
    civility: number;
    clarity: number;
  };
  generatedAt: number;
}

// ── Dynamic Social Feature Types ──────────────────────────────────────────────

export interface Challenge {
  id: string;
  title: string;
  description: string;
  prompt: string;           // what creators should do
  category: 'MUSIC' | 'VIDEO' | 'ART' | 'WRITING' | 'PHOTO' | 'ANY';
  hashtag: string;          // e.g. #PlajahChallenge
  createdAt: number;
  endsAt: number;
  createdBy: string;        // uid — 'PLAJAH_SYSTEM' for platform challenges
  coverImage?: string;
  prize?: string;           // e.g. "Feature on homepage"
  entryCount: number;
  isActive: boolean;
}

export interface ChallengeEntry {
  id: string;
  challengeId: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  postId?: string;
  mediaUrl?: string;
  caption: string;
  votes: number;
  votedBy: string[];        // uids
  submittedAt: number;
}

export interface BroadcastChannel {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerPhoto: string;
  name: string;
  description?: string;
  coverImage?: string;
  subscriberCount: number;
  createdAt: number;
  lastPostAt?: number;
  isVerified?: boolean;
}

export interface BroadcastMessage {
  id: string;
  channelId: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'PHOTO' | 'VIDEO' | 'AUDIO';
  pollData?: { question: string; options: string[]; votes: Record<string, string[]> };
  timestamp: number;
  reactions: Record<string, string[]>; // emoji → [uid]
  pinned?: boolean;
}

export interface CloseFriend {
  uid: string;
  displayName: string;
  photoURL: string;
  addedAt: number;
  mutualScore?: number;     // interaction strength
}

export interface SignatureMoment {
  id: string;
  contentId: string;        // track/video/article ID
  contentType: 'TRACK' | 'VIDEO' | 'ARTICLE';
  contentTitle: string;
  timestampSec?: number;    // playback position in seconds (for audio/video)
  authorId: string;
  authorName: string;
  authorPhoto: string;
  note: string;             // why it matters
  likes: string[];          // uids
  createdAt: number;
}

export interface UserMoodStatus {
  emoji: string;
  label: string;
  updatedAt: number;
  expiresAt?: number;       // optional auto-clear
}

export interface TimedRevealSettings {
  revealAt: number;         // ms timestamp
  teaser?: string;          // shown before reveal
  isRevealed?: boolean;
}

export interface ThreadPost {
  id: string;
  parentId?: string;        // null for root; set for replies
  rootId: string;           // always the first post in the thread
  threadIndex: number;      // 0 = root, 1 = first reply, etc.
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  media?: { type: string; url: string }[];
  timestamp: number;
  likes: string[];
  replyCount: number;
}

// ── Do You Know (Aria feature discovery) ─────────────────────────────────────

export type DoYouKnowCategory =
  | 'UPLOAD' | 'SOCIAL' | 'MONETIZE' | 'AI' | 'LIVE' | 'COMMUNITY' | 'ANALYTICS' | 'CREATOR';

export interface DoYouKnowTip {
  id: string;
  category: DoYouKnowCategory;
  emoji: string;
  headline: string;
  body: string;
  cta: string;                // button label
  ctaView?: string;           // AppView to navigate to on CTA
  ariaPrompt: string;         // what to ask Aria when user wants more help
  requiredFeature?: string;   // optional — only show if user has not used this feature
  priority: number;           // higher = shown first
}

// ── Poll archive ──────────────────────────────────────────────────────────────

export interface PollArchiveEntry {
  id: string;
  postId: string;
  question: string;
  options: string[];
  votes: Record<string, string[]>; // optionIndex → [uid]
  totalVoters: number;
  createdAt: number;
  closedAt: number;
  winningOption?: string;
}

// ── Now Listening presence ────────────────────────────────────────────────────

export interface NowListeningPresence {
  uid: string;
  displayName: string;
  photoURL: string;
  trackId: string;
  trackTitle: string;
  artist: string;
  albumCover?: string;
  startedAt: number;         // timestamp when they started
  albumId?: string;
  isPublic: boolean;
}

export type AvatarStyle = 'ANIME' | 'CHIBI' | 'REALISTIC' | 'URBAN' | 'STREETWEAR' | 'CLAY';

export interface AvatarConfig {
  /** CHARACTER = a Ravencrest / Pumpkin Patch cast member (modelUrl = its GLB, thumbnailUrl = its portrait). */
  type: 'RPM' | 'VRM' | 'NONE' | 'CHARACTER';
  characterId?: string;
  characterName?: string;
  style: AvatarStyle;
  modelUrl?: string;
  rpmGlbUrl?: string;
  rpmAvatarId?: string;
  thumbnailUrl?: string;
  isActive: boolean;
  skinTone?: string;
  hairColor?: string;
  accessories?: string[]; // wardrobe item IDs equipped by the user
}

export interface ProfileThemePreset {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  mode: 'PHOTO_ONLY' | 'VIDEO_ONLY' | 'MIX';
  assets: { id: string; url: string; type: 'PHOTO' | 'VIDEO' }[];
  coverImage?: string;
  isPublic: boolean;
  downloads?: number;
  timestamp: number;
}

export interface AppNotification {
  id: string;
  userId: string;
  senderId: string;
  senderName: string;
  senderPhoto: string;
  type: 'MESSAGE' | 'COMMENT' | 'CONTENT' | 'SYSTEM' | 'LIKE' | 'FOLLOW' | 'HELLO';
  title: string;
  message: string;
  /** Optional quick-action ids the notification UI may render, e.g. ['WAVE_BACK','FOLLOW_BACK']. */
  actions?: string[];
  link?: string;
  targetId?: string;
  isRead: boolean;
  timestamp: number;
}

export interface ChatMessage {
  /** Room-encrypted native Tela snapshot; carries devices and bindings intact. */
  telaDocument?: string;
  /** The Post Man: this line announces a letter in chat_rooms/{roomId}/letters/{letterId}. */
  letterId?: string;
  id: string;
  senderId: string;
  senderName: string;
  senderPhoto: string;
  text?: string;
  voiceUrl?: string;
  imageUrl?: string;
  gifUrl?: string;
  mediaId?: string;
  mediaType?: 'ALBUM' | 'TRACK' | 'VIDEO' | 'TELA';
  timestamp: number;
  type: 'TEXT' | 'VOICE' | 'SYSTEM' | 'MEDIA' | 'ACTION' | 'IMAGE' | 'VIDEO_NOTE';
  videoNoteUrl?: string;
  burnAfterSeen?: boolean;
  burnAfter?: number;
  metadata?: {
    action?: string;
    time?: number;
    url?: string;
  };
  seenBy?: string[]; // Array of UIDs who have seen this message
  pageTag?: string; // Page the sender was visiting when they posted
  /** Stable pointer to a canonical production record rendered live in Chat. */
  productionEntity?: {
    productionId: string;
    entityType: 'TASK' | 'SCENE' | 'BREAKDOWN' | 'CALL_SHEET' | 'SCHEDULE' | 'DECISION' | 'ALERT' | 'MEMBER' | 'LOCATION';
    entityId: string;
    /** Optional workflow/version scope so a new revision requires a new acknowledgement. */
    actionId?: string;
  };
  threadRootId?: string;
  mentionUids?: string[];
  /** Epoch ms of the sender's last edit; shows "edited". */
  editedAt?: number;
  /** Set when deleted for everyone: content cleared, the doc stays as a tombstone. */
  deletedAt?: number;
  /** A file shared in chat (Storage chat/{roomId}/files/…); see services/chat/chatCore. */
  attachment?: ChatAttachment;
  /** Card for the first link in `text`, captured at send time (never in protected threads). */
  linkPreview?: { url: string; title: string; description?: string; image?: string; siteName: string };
  /** Plajah content shared in (song, album, Reello, video, Cinema title, file transfer) — plays inline. See services/chat/chatEmbed. */
  embed?: import('./services/chat/chatEmbed').ChatEmbed;
  /** Display name of the original author when this was forwarded from another room. */
  forwardedFrom?: string;
  /** Recap card for a recorded meeting (chat_rooms/{id}/recordings/{recordingId}). */
  meetingRecap?: MeetingRecapRef;
  /** Invite card for a scheduled meeting (chat_rooms/{id}/scheduled_meetings/{meetingId}). */
  meetingInvite?: MeetingInviteRef;
  /** Storage object this message owns (removed on delete/burn). */
  storagePath?: string;
}

// ─── CONTENT HQ / CREATIVE REVIEW ──────────────────────────────────────────
// One deliberately small workflow shared by creators, classrooms, clients and orgs.
export type HqScopeKind = 'user' | 'org' | 'business';
export type HqAssetStatus = 'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'DELIVERED' | 'ARCHIVED';
export type HqReviewDecision = 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED';
export type HqWorkspaceRole = 'OWNER' | 'MANAGER' | 'CONTRIBUTOR' | 'REVIEWER';

export interface HqAssetVersion {
  id: string;
  assetId: string;
  version: number;
  storagePath: string;
  url?: string;                 // legacy/token URL; protected assets use the download endpoint
  name: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByUid: string;
  uploadedByName?: string;
  createdAt: number;
  changeNote?: string;
  transcript?: string;
  captionUrl?: string;
}

export interface HqComment {
  id: string;
  assetId: string;
  versionId: string;
  authorUid: string;            // '' for account-free guest reviewers
  authorName: string;
  authorPhoto?: string;
  authorKind?: 'MEMBER' | 'GUEST';
  guestEmail?: string;          // only set for GUEST comments when the link requires it
  body: string;
  timeStartSeconds?: number;
  timeEndSeconds?: number;
  page?: number;
  x?: number;                   // normalized 0–1 annotation coordinate
  y?: number;
  visibility: 'EVERYONE' | 'INTERNAL';
  resolved: boolean;
  createdAt: number;
  resolvedAt?: number;
  resolvedByUid?: string;
}

// A decision left by an account-free reviewer through a share/review link. Distinct
// from HqReviewRequest (which keys decisions by a member uid) — a guest is identified
// by name (+ email when the link requires it) and tied to the share link, not an account.
export interface HqGuestDecision {
  id: string;
  shareId: string;
  assetId: string;
  versionId?: string;
  decision: 'APPROVED' | 'CHANGES_REQUESTED';
  note?: string;
  guestName: string;
  guestEmail?: string;
  createdAt: number;
}

export interface HqReviewRequest {
  id: string;
  assetId: string;
  versionId: string;
  requestedByUid: string;
  reviewerUids: string[];
  reviewerEmails?: string[];
  decisions: Record<string, HqReviewDecision>;
  deadlineAt?: number;
  message?: string;
  status: 'OPEN' | 'APPROVED' | 'CHANGES_REQUESTED' | 'CANCELED';
  createdAt: number;
  completedAt?: number;
}

export interface HqActivityEvent {
  id: string;
  assetId: string;
  scopeKind: HqScopeKind;
  scopeId: string;
  actorUid: string;
  actorName?: string;
  actorKind?: 'MEMBER' | 'GUEST' | 'SYSTEM';
  action: 'UPLOADED' | 'NEW_VERSION' | 'COMMENTED' | 'COMMENT_RESOLVED' | 'REVIEW_REQUESTED' |
    'APPROVED' | 'CHANGES_REQUESTED' | 'DELIVERED' | 'MOVED' | 'TRASHED' | 'RESTORED' |
    'DOWNLOADED' | 'SHARED' | 'RIGHTS_UPDATED' | 'PUBLISHED' |
    // Wave 3 trust hardening: server-side security events.
    'SCANNED' | 'QUARANTINED' | 'PURGED' | 'QUOTA_REJECTED' | 'ACCESS_CHANGED' | 'ACCESS_REVOKED';
  meta?: Record<string, string | number | boolean | null>;
  createdAt: number;
}

export interface HqShareLink {
  id: string;
  assetId: string;
  scopeKind: HqScopeKind;
  scopeId: string;
  tokenHash: string;
  createdByUid: string;
  label?: string;
  allowComments: boolean;
  allowApproval: boolean;       // account-free reviewer may Approve / Request changes
  allowDownload: boolean;
  requireEmail: boolean;
  passwordHash?: string;        // Pro: optional passphrase gate (DEFERRED — stored, not yet enforced)
  expiresAt?: number;
  revokedAt?: number;
  createdAt: number;
}

export interface ChatRoom {
  /** Never published into live production, including isolated participant feeds. */
  meetingModeratorIds?: string[];
  id: string;
  participants: string[]; // UIDs
  lastMessage?: string;
  /** Who posted lastMessage — unread = updatedAt past your read cursor and not you. */
  lastSenderId?: string;
  updatedAt: number;
  type: 'PRIVATE' | 'GROUP' | 'PUBLIC_LIVE' | 'CLASSROOM';
  /** For CLASSROOM rooms: the class this group thread belongs to. */
  classId?: string;
  name?: string; // For groups/public
  ownerId?: string; // For groups/public
  isPublic?: boolean;
  typingUsers?: string[]; // Array of UIDs currently typing
  // Song live chat metadata (populated for live_chat_* rooms)
  coverUrl?: string;
  mediaId?: string;
  mediaTitle?: string;
  mediaArtist?: string;
  // Intimate ("couples") mode — shared across both participants via the room doc
  isIntimate?: boolean;
  intimateBackgroundUrl?: string | null; // uploaded photo backdrop (null = use theme gradient)
  intimateTheme?: 'ROSE' | 'CANDLELIGHT' | 'MIDNIGHT';
  intimatePetName?: string | null; // nickname shown in the header
  // ─── Education / guardian transparency ─────────────────────────────────────
  /** Guardian uids automatically CC'd on this thread because a student/child is a participant.
   *  They're added to `participants` (so they see the whole thread) but tracked here so the UI
   *  can label them as read-only observers rather than active members. Set once per room. */
  ccGuardianUids?: string[];
  /** True once guardian CC has been resolved for this room (so the send path doesn't re-scan). */
  guardianCcResolved?: boolean;
  // ─── Source Mode: Protected Threads ────────────────────────────────────────
  /** When true, this thread obeys the protected-thread rules: no AI, no notification
   *  previews, photo EXIF stripped on send, breadcrumbs suspended, capture-deterred.
   *  Enforced through services/protectedThreads.ts. */
  protected?: boolean;
  /** Auto-delete window in days for a protected thread, or null/undefined to keep. */
  retentionDays?: number | null;
  // ─── Governed workspaces (Production / Organization) ──────────────────────
  /** Marks a normal group room as a governed workspace channel: a Film/Business
   *  production channel, or a native org workspace channel (business pages,
   *  churches, labels — the Organization backbone). */
  workspaceType?: 'PRODUCTION' | 'ORGANIZATION' | 'CLASSROOM_MEETING' | 'PRODUCTION_ROOM';
  /** For PRODUCTION_ROOM workspaces: the productionRooms/{id} doc this chat belongs to. */
  productionRoomId?: string;
  classroomId?: string;
  liveClassSessionId?: string;
  productionId?: string;
  productionTitle?: string;
  productionChannelKey?: string;
  productionChannelKind?: 'ANNOUNCEMENTS' | 'GENERAL' | 'SCHEDULE' | 'SAFETY' | 'HELP' | 'DEPARTMENT' | 'SHOOT_DAY';
  productionDepartment?: string;
  productionDayNumber?: number;
  channelDescription?: string;
  radioChannel?: number;
  /** Nibbles is deliberately unavailable in governed production rooms. */
  nibblesEnabled?: boolean;
  /** Announcements can be read by all crew while posting stays with production leadership.
   *  Org channels reuse the SAME two fields (leads = org owner/admins) so ChatWindow's
   *  existing enforcement applies unchanged. */
  postingPolicy?: 'ALL_MEMBERS' | 'PRODUCTION_LEADS';
  productionLeadUids?: string[];
  // ─── Organization workspace (workspaceType 'ORGANIZATION') ────────────────
  /** The organizations/{id} this channel belongs to. */
  orgId?: string;
  /** Denormalized org name for rail/space rendering without an org fetch. */
  orgName?: string;
  orgChannelKey?: string;
  orgChannelKind?: 'ANNOUNCEMENTS' | 'GENERAL' | 'TEAM';
  /** Department (org.ministries[].id) this TEAM channel belongs to. */
  orgDepartmentId?: string;
  /** Elevate: specific department IDs this non-public post is shared with. */
  orgDepartmentIds?: string[];
  /** Elevate: specific sub-group / ministry group / room / channel IDs this post is shared with. */
  orgGroupIds?: string[];
  /** Elevate: specific roster/role groups (PASTORAL, LEADERSHIP, STAFF, VOLUNTEER, MEMBER) this post is shared with. */
  orgRosterGroups?: RosterGroup[];
  /** Elevate: optional sub-room inside a department. */
  orgRoomId?: string;
  /** Elevate: display labels for the targeted feeds/departments/groups shown on post badges. */
  orgTargetLabels?: string[];
  /** For a department ROOM (sub-chat): the orgChannelKey of the department's main channel. */
  orgParentChannelKey?: string;
  /** Room audience: DEPARTMENT members or LEADERS only (mirrors MinistryRoom.audience). */
  orgRoomAudience?: 'DEPARTMENT' | 'LEADERS';
}

/**
 * Shared Couples Diary — a private notebook bound to an intimate DM pair.
 * Firestore doc id === the DM room id. Read/write gated to participantUids by rules;
 * entry `text` is additionally encrypted with a key derived from a shared safeword.
 */
export interface CouplesDiary {
  roomId: string;
  participantUids: string[];      // exactly the two DM participants
  safewordHash?: string;          // hashSecret(safeword) — absent until first set
  createdAt: number;
  entries: DiaryEntry[];
}

export interface DiaryEntry {
  id: string;
  authorUid: string;
  kind: 'NOTE' | 'PLAYLIST' | 'LINK';
  text?: string;                  // NOTE: ciphertext (encryptWith safeword-derived key)
  albumId?: string;               // PLAYLIST: album reference (not encrypted)
  trackId?: string;               // PLAYLIST: optional track reference
  mediaTitle?: string;            // PLAYLIST: cached title for display
  mediaCover?: string;            // PLAYLIST: cached cover for display
  url?: string;                   // LINK
  title?: string;                 // LINK: label
  mood?: 'LOVED' | 'HAPPY' | 'PLAYFUL' | 'INTIMATE';
  createdAt: number;
}

export interface CollabProject {
  telaDocument?: string;
  telaRevision?: number;
  id: string;
  name: string;
  chatRoomId: string;
  /** Optional Production Room this collaborative Tela board belongs to. */
  productionRoomId?: string;
  /** Linked Content HQ / Production Room assets referenced by ID (keeps Tela JSON compact). */
  linkedAssets?: { assetId: string; name: string; kind: string; mimeType?: string }[];
  whiteboardData?: string; // JSON string of Konva/Fabric state
  assets: { id: string; name: string; url: string; type: string }[];
  links: { title: string; url: string }[];
  updatedAt: number;
  ownerId: string;
}

// ─── Production Rooms (Universal Persistent Creative Rooms) ───────────────────
export type ProductionRoomOwnerKind = 'user' | 'org' | 'business';
export type ProductionRoomSubgroupKind = 'none' | 'department' | 'classroom' | 'teacher';
export type ProductionRoomVisibility = 'INVITE_ONLY' | 'SUBGROUP' | 'ORG_MEMBERS' | 'PUBLIC';
export type ProductionRoomAlertLevel = 'ALL' | 'MENTIONS_AND_REVIEWS' | 'MUTED';

export interface ProductionRoomActiveSession {
  mode: 'VIDEO' | 'AUDIO' | 'SOLO_RECORD';
  hostUid: string;
  hostName: string;
  startedAt: number;
  recording?: boolean;
  participantCount?: number;
}

export interface ProductionRoomMemberInfo {
  uid: string;
  displayName: string;
  photoURL?: string;
  sources: Array<'OWNER' | 'LEAD' | 'ORG' | 'DEPARTMENT' | 'CLASSROOM' | 'BUSINESS_STAFF' | 'INVITED'>;
  isLead: boolean;
}

export interface ProductionRoomQuotaSummary {
  scopeKind: ProductionRoomOwnerKind;
  scopeId: string;
  usedBytes: number;
  capBytes: number;
  roomBytes: number;
}

export interface ProductionRoom {
  id: string;
  isDefault: boolean;
  enabled: boolean;
  archived?: boolean;
  title: string;
  description?: string;
  /** Billing & storage owner — maps 1:1 to Content HQ OwnerScope & resolveHqCapBytes. */
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerScopeId: string;
  ownerUid: string;
  ownerLabel?: string;
  /** Optional subgroup attachment (department/ministry, classroom, or standalone teacher). */
  subgroupKind: ProductionRoomSubgroupKind;
  subgroupId?: string;
  subgroupLabel?: string;
  /** Default: 'INVITE_ONLY'. Can widen to SUBGROUP, ORG_MEMBERS, or PUBLIC. */
  visibility: ProductionRoomVisibility;
  /** Explicitly invited collaborators (inside or outside the org). */
  invitedUids: string[];
  /** Owner + org admins / department heads / classroom teacher who can manage scope & invites. */
  leadUids: string[];
  /** Server-resolved union of leads + scoped roster + invitedUids. */
  memberUids: string[];
  /** Per-member alert level overrides (default 'ALL'). */
  alertPrefs?: Record<string, ProductionRoomAlertLevel>;
  /** Linked dedicated ChatRoom (`prodroom_chat_<id>`) in chat_rooms. */
  chatRoomId: string;
  /** Default Tela-backed collaborative board (`prodroom_board_<id>`) in collab_projects. */
  defaultBoardId: string;
  /** All Tela boards/scripts pinned to this room (includes defaultBoardId). */
  boardIds: string[];
  /** Optional read-only references to existing Content HQ / library assets (zero storage duplication). */
  linkedAssetIds?: string[];
  /** Lightweight live discussion / recording status indicator. */
  activeSession?: ProductionRoomActiveSession | null;
  createdAt: number;
  updatedAt: number;
  lastActivityAt: number;
  lastActivitySummary?: string;
  lastActivityByUid?: string;
  lastActivityByName?: string;
}

export interface CallSession {
  id: string;
  callerId: string;
  receiverId: string;
  type: 'AUDIO' | 'VIDEO';
  status: 'RINGING' | 'CONNECTED' | 'ENDED' | 'MISSED';
  offer?: string; // WebRTC offer
  answer?: string; // WebRTC answer
  iceCandidates?: string[];
  timestamp: number;
  /** The chat room the call belongs to — the callee joins this rtc session on answer. */
  roomId?: string;
  roomName?: string;
  callerName?: string;
  callerPhoto?: string;
}

export interface PayItForwardPool {
  status: 'ACTIVE' | 'PASSED';
  lastWinnerId: string;
  lastWinTimestamp: number;
  totalGivenOutMonth: number;
  totalGivenOutYear: number;
  resetMonthTimestamp: number;
  resetYearTimestamp: number;
}

export interface PayItForwardVault {
  currentPot: number;
}

export interface PayItForwardWinner {
  id?: string;
  uid: string;
  amount: number;
  timestamp: number;
  status: 'PENDING' | 'CLAIMED' | 'PASSED';
}

export interface PayItForwardDonation {
  id?: string;
  amount: number;
  donorId: string;
  timestamp: number;
}

export interface RSSFeed {
  id: string;
  url: string;
  title: string;
  ownerId: string;
  timestamp: number;
}

export interface PodcastSeries {
  id: string;
  title: string;
  description: string;
  coverImage?: string;
  creatorId: string;
  rssUrl?: string;
  episodeIds: string[]; // Refs to Video or Track
  timestamp: number;
}

export interface PodcastMetadata {
  episodeNumber: number;
  seasonNumber?: number;
  isExplicit?: boolean;
  showTitle: string;
  category?: string;
}

/** A single segment marker along a mix — the optional cue sheet / tracklist. */
export interface MixCue {
  id: string;
  time: number;          // seconds from the start of the mix
  title: string;
  artist?: string;
  label?: string;        // e.g. "Track ID", "Acapella"
}

/** Chora Mixes metadata — attached to an Album with type:'MUSIC', subType:'MIX'. */
export interface MixMeta {
  /** Visual show for playback.
   *  AUTO = Pixels intelligent auto-show (ONE generator at a time, advanced on the music).
   *  AUTHORED = a saved Plajah Pixels cloud project the artist attached. */
  visualMode?: 'AUTO' | 'AUTHORED';
  /** Cloud PlajahProject id when visualMode==='AUTHORED' (users/{uid}/plajahProjects/{id}). */
  pixelsProjectId?: string;
  /** Where the mix audio came from. AUDIUS = a long-form set streamed from Audius (never re-hosted). */
  source?: 'UPLOAD' | 'REELLO' | 'DJ_MODE' | 'AUDIUS';
  /** Origin Reello video id when source==='REELLO' (mirrors Track.soundOfVideoId). */
  sourceVideoId?: string;
  /** Timestamped comments on/off for this mix (default true). */
  allowComments?: boolean;
  /** Optional cue sheet — segment markers along the mix. */
  cueSheet?: MixCue[];
  bpm?: number;
  /** Denormalized play length in seconds (mixes are long; avoids decoding to show a runtime). */
  durationSec?: number;
}

export interface ImportedRssEpisode {
  id: string;
  title: string;
  description?: string;
  audioUrl: string;
  imageUrl?: string;
  duration?: string;
  pubDate?: number;
  episodeNumber?: number;
  season?: number;
  isExplicit?: boolean;
  showTitle?: string;
  importedAt: number;
}

export interface PodcastRssSettings {
  externalFeedUrl?: string;
  feedTitle?: string;
  feedDescription?: string;
  feedImageUrl?: string;
  syncEnabled: boolean;
  lastSynced?: number;
  importedEpisodeCount?: number;
  isExplicit?: boolean;
  language?: string;
  category?: string;
}

export interface AdMarker {
  id: string;
  time: number;
  label?: string;
}

export interface AdCampaign {
  id: string;
  ownerId: string;
  title: string;
  name?: string; // Alias for title
  type: 'USER_PROMOTION' | 'PARTNER' | 'THIRD_PARTY';
  targetType: 'POST' | 'ALBUM' | 'PROFILE' | 'EXTERNAL';
  targetId?: string;
  externalUrl?: string;
  imageUrl: string;
  budget: number;
  frequency: number; // times per hour/day
  probability: number; // 0-1 weight
  isActive: boolean;
  status?: 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  targetInterests?: string[];
  timestamp: number;
}

export interface PartnerConfig {
  cloudProvider: 'AWS' | 'GCP' | 'AZURE' | 'ONEDRIVE';
  provider?: string; // Alias for cloudProvider
  bucketName: string;
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  endpoint?: string;
  externalEndpoint?: string;
  importStatus: 'IDLE' | 'SYNCING' | 'COMPLETED';
}

export interface UserAlias {
  id: string;
  email: string;
  provider: string;
  isVerified: boolean;
}

/** A saved account slot for hot-switching between up to 4 Firebase accounts. */
export interface LinkedAccount {
  slot: 1 | 2 | 3 | 4;
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  provider: string;
  lastUsed?: number;
}

export interface AdRatioConfig {
  userPromos: number; // e.g. 33
  partners: number;   // e.g. 33
  thirdParty: number; // e.g. 34
}

export interface StationIDStinger {
  id: string;
  name: string;
  url: string;
  duration: number;
}

export interface AutoFastChannelConfig {
  rulesEnabled: boolean;
  adInterval: number; // every N videos
  maxAdDuration: number; // seconds
}

export interface PlayerStats {
  id: string;
  name: string;
  position: string;
  number: string;
  photoUrl: string;
  stats: { [key: string]: string | number };
  recentNews?: any[];
}

export interface Team {
  id: string;
  name: string;
  location: string;
  abbreviation: string;
  logo: string;
  league: string;
  color?: string;
  roster: PlayerStats[];
  recentResults: any[];
  highlights: any[];
}

// ── LANDING PAGE BACKGROUND ───────────────────────────────────────────────────
export type LandingBgMode = 'EARTH' | 'PHOTO' | 'VIDEO' | 'SLIDESHOW';

export interface LandingBgAsset {
  id: string;
  type: 'photo' | 'video';
  url: string;
  thumbnailUrl?: string;
  /** Mux public playback id for video assets — the landing page streams HLS from it and uses its
   *  thumbnail as the poster; `url` (the Storage MP4) stays as the fallback. */
  muxPlaybackId?: string;
  name: string;
  size?: number;
  uploadedAt: number;
  isSelected: boolean; // pinned for PHOTO/VIDEO single-mode, included in slideshow
}

export interface LandingBgConfig {
  mode: LandingBgMode;
  slideshowIntervalMs: number; // default 5000
  overlayOpacity: number;      // 0–100, default 40
  assets: LandingBgAsset[];
}

export interface SportsHeroAsset {
  id: string;
  type: 'photo' | 'video';
  url: string;
  name: string;
  leagueId?: string;
  title?: string;
  subtitle?: string;
  uploadedAt: number;
  isSelected: boolean;
}

export interface SportsHeroConfig {
  assets: SportsHeroAsset[];
}

export interface SystemSettingsConfig {
  id: string;
  adRatios: AdRatioConfig;
  isLiveStreamAdsEnabledDefault: boolean;
  fastChannelAds: AutoFastChannelConfig;
  radioAdInterval: number; // every N songs
  stingers: StationIDStinger[];
  globalFreeStorageLimit: number;
  curatedMusicPlaylists?: string[]; // IDs of Playlists
  curatedVideoPlaylists?: string[]; // IDs of Video Playlists
  mustWatchMovies?: string[];       // IDs of Videos (Movies)
  landingBg?: LandingBgConfig;
  externalSocialLinks: {
    xEnabled: boolean;
    mastodonEnabled: boolean;
    blueskyEnabled: boolean;
    threadsEnabled: boolean;
  };
  crossoverEnabled?: boolean; // admin on/off for the standalone Crossover converter app
  updatedAt: number;
}

// ── ACHIEVEMENTS & GAMIFICATION ──────────────────────────────────────────────

export type AchievementCategory = 'USER' | 'ARTIST' | 'ORGANIZATION';
export type AchievementTriggerType =
  | 'FIRST_PLAY' | 'FIRST_ALBUM_LISTEN' | 'FIRST_SONG' | 'FIRST_MOVIE_COMPLETED'
  | 'FIRST_TV_COMPLETED' | 'FIRST_VIDEO_COMPLETED' | 'FIRST_GIFT' | 'FIRST_DONATION' | 'FIRST_STORE_PURCHASE' | 'LOYAL_SHOPPER'
  | 'FIRST_ENGAGEMENT' | 'FIRST_UPLOAD' | 'FIRST_LISTENER' | 'FIRST_FAN'
  | 'FIRST_SIGN_IN' | 'FIRST_FOLLOW' | 'WATCH_LIVE' | 'POST_COMMENT'
  | 'FIRST_LIVE_STREAM'
  | 'HNS_DISCOVER_FIRST' | 'HNS_BOTH_SLOTS' | 'HNS_ARTIST_10' | 'HNS_ARTIST_50'
  | 'THEME_FIRST_ADD' | 'THEME_RECEIVED' | 'USE_FEELING_LUCKY'
  // Academia — gamified learning
  | 'MATH_FIRST_SESSION' | 'MATH_STREAK_10' | 'MATH_TIME_ATTACK_100' | 'WORKSHEET_TURNED_IN' | 'WORKSHEET_PERFECT'
  // Games — Ravencrest (Cinema's Plajah Horror Classics collection)
  | 'RAVENCREST_TROLL_SLAYER' | 'RAVENCREST_DRACULA_SLAIN' | 'RAVENCREST_CURSE_BREAKER'
  // Games — Era Clash (Plajah Arcade 2D fighter, public/games/era-clash)
  | 'ERACLASH_FIRST_WIN' | 'ERACLASH_PERFECT_VICTORY' | 'ERACLASH_TALE_COMPLETE'
  // Kith sightings — minted server-side by routes/kithSightings.ts. The
  // achievement ids are these trigger strings, so a claim can mint without a
  // lookup. Kith itself is embargoed: show the mark, never the name.
  | 'KITH_SIGHTING_FIRST' | 'KITH_SIGHTING_10' | 'KITH_SIGHTING_50' | 'KITH_SIGHTING_100'
  | 'CUSTOM' | 'MANUAL';

export interface AchievementUnlockRequirement {
  type: 'METRIC' | 'ACTION' | 'CUSTOM';
  metric?: string; // e.g., 'listener_count', 'song_plays', 'followers'
  targetValue?: number;
  actionTrigger?: AchievementTriggerType;
  customCondition?: string; // For admin-defined complex logic
}

export interface AchievementReward {
  pointsBonus: number;
  platformBoost?: {
    type: 'FEATURED' | 'PROMOTED' | 'VISIBILITY_BOOST';
    durationMs: number;
  };
  unlocksFeatures?: string[]; // Feature IDs that unlock
  unlocksContent?: string[]; // Content IDs that unlock
  unlocksTheme?: string; // Theme ID
}

export interface AchievementAnimation {
  animationUrl?: string; // Custom animation file/URL
  soundEffectUrl?: string; // Custom sound effect
  animationType?: 'BOUNCE' | 'SLIDE' | 'FADE' | 'ROTATE' | 'SCALE'; // Default types
  soundType?: 'CHIME' | 'BELL' | 'FANFARE' | 'SPARKLE'; // Default sounds
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  triggerType: AchievementTriggerType;
  icon: string;
  backgroundColor?: string;
  pointsValue: number;
  points?: number; // legacy alias for pointsValue
  type?: string;   // legacy category label
  requirements: AchievementUnlockRequirement;
  rewards?: AchievementReward;
  animation?: AchievementAnimation;
  createdBy: 'SYSTEM' | 'ADMIN' | 'CREATOR';
  creatorId?: string;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
  // Linking fields
  albumId?: string; // For album-specific achievements
  fandomId?: string; // For fan-fandom-specific achievements
}

export interface UserAchievementProgress {
  id: string;
  userId: string;
  achievementId: string;
  achievement?: Achievement; // Denormalized for convenience
  unlockedAt?: number;
  progressValue?: number; // For % completion tracking
  isNew?: boolean; // UI flag for notification
  viewedAt?: number; // When user last saw this achievement
  timestamp: number;
}

// ── POINTS SYSTEM ────────────────────────────────────────────────────────────

export interface PointsTransaction {
  id: string;
  userId: string;
  amount: number;
  type: 'ACHIEVEMENT_UNLOCK' | 'DAILY_ACTIVITY' | 'SHARE' | 'LOGIN' | 'REWARD' | 'MANUAL' | 'REDEMPTION';
  source?: string; // e.g., achievement ID, activity type
  description?: string;
  timestamp: number;
  relatedEntityId?: string; // e.g., achievementId, eventId
}

export interface UserPointsBalance {
  id: string;
  userId: string;
  totalPoints: number;
  availablePlajahBucks: number;
  lifetime: number;
  lastEarnedAt?: number;
  timestamp?: number; // legacy alias for lastEarnedAt
  lastRedeemedAt?: number;
  pointsHistory?: PointsTransaction[];
}

// ── BADGE SYSTEM ────────────────────────────────────────────────────────────

export type BadgeType = 'PIONEER' | 'PIONEER_ELITE' | 'ARTIST' | 'CUSTOM';

export interface Badge {
  id: string;
  type: BadgeType;
  title: string;
  description: string;
  icon: string;
  backgroundColor?: string;
  displayPriority: number; // Lower = higher priority on display
  criteria: {
    maxUsersEligible?: number; // e.g., 100 for Pioneer
    createdBeforeDateMs?: number; // Account creation date threshold
    requiresAccountType?: 'ARTIST' | 'FAN' | 'BRAND' | 'ORGANIZATION';
    customCondition?: string;
  };
  isActive: boolean;
  createdAt: number;
}

export interface UserBadge {
  id: string;
  userId: string;
  badgeId: string;
  badge?: Badge; // Denormalized for convenience
  earnedAt: number;
  badgeType: BadgeType;
}

// ── DISCUSSION (Reddit-style forum) ──────────────────────────────────────────

export interface DiscussionBoard {
  id: string;
  name: string;
  slug: string;
  description: string;
  coverImage?: string;
  icon?: string;
  creatorId: string;
  memberCount: number;
  postCount: number;
  isNSFW: boolean;
  tags: string[];
  timestamp: number;
}

export interface DiscussionPost {
  id: string;
  boardId: string;
  boardName: string;
  authorId: string;
  aliasId?: string;
  displayName: string;
  displayPhoto?: string;
  isAnonymous: boolean;
  title: string;
  body: string;
  imageUrls?: string[];
  linkUrl?: string;
  upvotes: number;
  downvotes: number;
  commentCount: number;
  timestamp: number;
  isPinned?: boolean;
  flair?: string;
  reportedBy?: string[];  // UIDs who reported this post
  isRemoved?: boolean;
  removedReason?: string;
}

export interface DiscussionComment {
  id: string;
  postId: string;
  parentCommentId?: string;
  authorId: string;
  aliasId?: string;
  displayName: string;
  displayPhoto?: string;
  isAnonymous: boolean;
  body: string;
  upvotes: number;
  downvotes: number;
  replyCount: number;
  timestamp: number;
  depth: number;
  reportedBy?: string[];
  isRemoved?: boolean;
}

export interface DiscussionAlias {
  id: string;
  userId: string;
  name: string;
  avatar?: string;
  bio?: string;
  timestamp: number;
}

export interface DiscussionVote {
  id: string;
  userId: string;
  targetId: string;
  targetType: 'POST' | 'COMMENT';
  value: 1 | -1;
  timestamp: number;
}

// ── EXTENDED USER TYPE ADDITIONS ─────────────────────────────────────────────
// These fields should be added to the User interface:
//
// achievementIds?: string[]; // References to UserAchievementProgress docs
// pointsBalanceId?: string; // Reference to UserPointsBalance doc
// badgeIds?: string[]; // References to UserBadge docs
// pointsDisplayName?: 'POINTS' | 'PLAJAH_BUCKS' | 'BOTH'; // User preference
// gamificationOptOut?: boolean; // User can disable gamification notifications
// unlockedFeatures?: string[]; // Feature IDs unlocked via achievements

// ── STAT CARD (digital trading card) ─────────────────────────────────────────
// One generic schema so the SAME card renderer + image exporter works for a profile today and for
// worlds / characters / scenes / environments next. Built by services/statCardService.
export type StatCardKind = 'PROFILE' | 'WORLD' | 'CHARACTER' | 'SCENE' | 'ENVIRONMENT' | 'EMPLOYEE' | 'SEASON';
/** Visual variant. DEFAULT = Plajah brand gradient, round avatar. WORK_BADGE = blue+yellow
 *  employee work badge with a rectangular avatar (an actual work ID). */
export type StatCardVariant = 'DEFAULT' | 'WORK_BADGE';
export interface StatCardConfig {
  heroImage?: string;   // profile pic / hero override
  coverImage?: string;  // top cover that blends into the card background
  accent?: string;      // optional theme accent (defaults to the Plajah brand gradient)
  variant?: StatCardVariant;
  avatarShape?: 'CIRCLE' | 'RECT';
}
export interface StatCardCategoryRow { key: string; label: string; count: number; thumbnails: string[]; }
export interface StatCardStat { label: string; value: string | number; hint?: string; }
export interface StatCardSocial { platform: string; url: string; }
export interface StatCardData {
  kind: StatCardKind;
  id: string;
  title: string;
  subtitle?: string;
  heroImage?: string;
  coverImage?: string;
  accent?: string;
  variant?: StatCardVariant;           // DEFAULT | WORK_BADGE (employee work badge)
  avatarShape?: 'CIRCLE' | 'RECT';     // WORK_BADGE badges use a rectangular avatar
  verified?: boolean;
  stats: StatCardStat[];               // achievement score, points, followers, …
  categories: StatCardCategoryRow[];   // Music / Film-TV / Book rows (recent thumbs + totals)
  qrUrl: string;                       // what the QR encodes (the share link)
  shareUrl: string;
  socials?: StatCardSocial[];          // back side
  merch?: { label: string; url?: string; ownerId?: string };
  footnote?: string;
}

// ── FAST CHANNEL TYPES ────────────────────────────────────────────────────────

/** FM_BLOCK = a scheduled stretch of Plajah FM used as PROGRAMMING (fills the 24h grid when a channel
 *  has little content); commercials still run inside it per the channel's ad settings. */
/** GENERATIVE resolves to a SEED rather than to a file — see services/fast/generativeChannel.ts.
 *  Everything else in the carriage layer treats it like any other slot. */
export type FastChannelSlotType = 'VIDEO' | 'BUMPER' | 'AD_BREAK' | 'LIVE_INTERRUPT' | 'PUBLIC_DOMAIN' | 'FM_BLOCK' | 'GENERATIVE';

export interface FastChannelSlot {
  id: string;
  type: FastChannelSlotType;
  order: number;
  // VIDEO / PUBLIC_DOMAIN
  videoId?: string;
  videoUrl?: string;
  videoTitle?: string;
  videoThumbnail?: string;
  videoDurationSeconds?: number;
  // BUMPER
  bumperId?: string;
  bumperUrl?: string;
  bumperTitle?: string;
  bumperDurationSeconds?: number;
  // AD_BREAK
  adDurationSeconds?: number; // 30–180
  // LIVE_INTERRUPT — when to break to live and how long to stay
  liveInterruptAt?: number; // unix ms
  liveInterruptMaxDurationSeconds?: number;
  /** For a scheduled LIVE slot (esp. radio): where the live audio/video comes from — the account's own
   *  Reello live stream, a Live Talk room, or a podcast episode. Lets radio schedule live audio inline. */
  liveSourceKind?: 'reello_live' | 'live_talk' | 'podcast';
  liveSourceId?: string;      // stream/room/episode id
  liveSourceUrl?: string;     // direct audio/HLS url when known (podcast episode, external feed)
  liveSourceTitle?: string;
  // GENERATIVE — the programme is produced at playback from a seed derived from the date and
  // this slot's hour. There is no media id, no URL and no master; `generativeFormId` names the
  // character and the rest is a hash.
  generativeFormId?: string;
  generativeArcSec?: number;
  // per-slot overrides
  adMarkersSeconds?: number[]; // timestamps within this video to insert mid-roll ads
  adFrequencyOverrideMinutes?: number;
  // source
  sourceUserId?: string; // who owns this asset (for shared/granted content)
  isPublicDomain?: boolean;
  /** VIDEO slot that is a saved live-stream replay from Reello — playout shows a "REPLAY" bug. */
  isReplay?: boolean;
  /** BUMPER slot flagged as a channel promo (special slot, distinct from station IDs/transitions). */
  isPromo?: boolean;
  /** 'audio' for radio-station slots, 'video' (default) for TV channels — one scheduler, both media. */
  assetKind?: 'video' | 'audio';
  /** Corner-bug label rendered over playout (e.g. 'REPLAY', 'LIVE', 'PROMO'). */
  bugLabel?: string;
}

/** One line of an as-run log — proof of exactly what played and when (esp. ads), for reports. */
export interface AsRunEntry {
  slotId: string;
  type: FastChannelSlotType | 'OFF_AIR';
  title: string;
  startMs: number;
  endMs: number;
  durationSec: number;
  isAd: boolean;
  isReplay?: boolean;
  isPromo?: boolean;
}

/** FAST channel categories — the genre buckets platform guides (Roku/Samsung/LG) expect. */
export type FastChannelCategory =
  | 'Film' | 'TV' | 'Music' | 'News' | 'Sports' | 'Kids' | 'Comedy'
  | 'Documentary' | 'Faith' | 'Lifestyle' | 'Gaming' | 'Variety' | 'Education';

/**
 * The first-class identity of a creator's FAST channel — its brand, not its schedule. One per
 * creator for now (doc id === ownerId, aligning with fast_channel_schedules/{uid}). This is what a
 * program guide and the Live rails show: a real name, logo, number, and category rather than the
 * old "<displayName>'s Channel" fallback.
 */
export interface FastChannel {
  id: string;            // === ownerId
  ownerId: string;
  name: string;
  /** Per-sub-channel names the owner chose in the guide, keyed by the guide's sub-channel id
   *  (`fast_<ownerId>`, `live_<feedId>`). Independent of `name`, so renaming N.1 never renames N.2. */
  subNames?: Record<string, string>;
  /** Per-sub-channel logo URLs, same keys as `subNames`. `logoUrl` is the account default; a profile photo and then the Plajah chevron sit behind it. */
  subLogos?: Record<string, string>;
  number?: number;       // LCN — the channel number in a guide
  category?: FastChannelCategory;
  logoUrl?: string;
  tagline?: string;
  description?: string;
  language?: string;     // BCP-47, e.g. 'en'
  isPublished: boolean;  // appears in Live sections + feeds
  createdAt: number;
  updatedAt: number;
}

/**
 * A single video source an account broadcasts. An account may run up to THREE at once, each its own
 * channel in the Live sections:
 *   • FAST          — the looping VOD channel (schedule lives in fast_channel_schedules).
 *   • EXTERNAL_LIVE — a 24/7 re-broadcast of an outside feed (HLS/RTMP/YouTube/Twitch url).
 *   • REELLO_LIVE   — the account's own live show (Mux live; muxPlaybackId).
 */
export type ChannelSourceType = 'FAST' | 'EXTERNAL_LIVE' | 'REELLO_LIVE';
export interface ChannelSource {
  id: string;
  type: ChannelSourceType;
  name: string;
  isActive: boolean;
  url?: string;            // EXTERNAL_LIVE — the outside feed
  muxPlaybackId?: string;  // REELLO_LIVE — the account's live playback id
  logoUrl?: string;
  /** Sanctuary-gate this source — only members see it live; others don't get it in the lineup. */
  membersOnly?: boolean;
  updatedAt: number;
}
/** A named, reusable live feed URL in the account's library — picked from a dropdown when wiring an
 *  EXTERNAL_LIVE source, so a creator saves a link once (name + url) and reuses it. */
export interface SavedFeed {
  id: string;
  name: string;
  url: string;
  /** ON_PLATFORM = one of the account's own live streams; EXTERNAL = an outside url. */
  origin?: 'ON_PLATFORM' | 'EXTERNAL';
  muxPlaybackId?: string;
}

/** The account's sources + saved-feed library (doc id === ownerId). A regular account runs up to 3
 *  concurrent sources; BRAND / ORGANIZATION / PARTNER accounts may run more (multiple live feeds of
 *  one event — e.g. main + ASL + other languages). The library itself is unlimited for anyone. */
export interface ChannelSourceSet {
  ownerId: string;
  sources: ChannelSource[];
  savedFeeds?: SavedFeed[];
  updatedAt: number;
}

export interface FastChannelSchedule {
  userId: string;
  /**
   * The station's home timezone (IANA, e.g. "America/Detroit"). Day boundaries, weeklySlots selection
   * and time-of-day anchoring all resolve HERE, so every viewer worldwide is on the same programme at
   * the same instant and a published EPG can carry absolute times. Absent = legacy behaviour, where
   * each device anchors to its OWN midnight and viewers in different zones silently diverge.
   * Presentation still converts to the viewer's local zone — see services/platformClock.
   */
  timezone?: string;
  slots: FastChannelSlot[];
  // Global channel defaults
  adFrequencyMinutes: number; // insert an ad break every N minutes
  adDurationSeconds: number; // 30–180
  /** Commercial-free — no ad breaks at all (auto-generate skips them). Off = Plajah ad platform. */
  commercialFree?: boolean;
  loopSchedule: boolean;
  autoGenerated: boolean;
  includePublicDomain: boolean;
  /** Per-day schedules keyed 0=Sun … 6=Sat. When a day has an entry the playout + guide use it for
   *  that weekday; days without an entry fall back to `slots` (the default "same every day" loop). */
  weeklySlots?: Record<number, FastChannelSlot[]>;
  /** One date only ('YYYY-MM-DD' on the station's calendar): a holiday, a special, a planned week. Goes before
   *  `weeklySlots`; past dates are dropped at the next publish (services/fast/weekPlan). */
  dateSlots?: Record<string, FastChannelSlot[]>;
  /** Midnight-anchored playout: the day's slots start at local 00:00 and never clip an asset — when
   *  the next asset would cross midnight the channel shows a "Schedule resumes at midnight" card until
   *  00:00, then restarts. Off = the classic continuous epoch-anchored loop. */
  midnightAnchored?: boolean;
  /** 'tv' (default) or 'radio' — the same scheduler organizes both linear channels and radio stations. */
  stationKind?: 'tv' | 'radio';
  // Pending live interrupt
  pendingLiveInterrupt?: {
    scheduledAt: number; // unix ms
    maxDurationSeconds: number;
    /** Members-only live event — only Sanctuary members switch to it; others keep the regular loop. */
    membersOnly?: boolean;
  };
  lastUpdated: number;
}

/**
 * A PLATFORM-OWNED media asset in the central Plajah library (collection `platform_media`) — the one
 * repository every on-platform broadcast pulls Plajah branding from. Admin-managed.
 *   • PLATFORM_BUMPER  — Plajah-branded interstitial/ident any FAST channel or broadcast can insert.
 *   • PLATFORM_AD      — a house/platform ad (the ad rail can fall back to these).
 *   • TV_OPEN_BUMPER   — plays when the Plajah TV app launches (random per launch), replacing the
 *                        static splash on TV APKs.
 *   • TALEO_PREROLL    — the studio ident that plays before Taleo content (Netflix-tudum style).
 *   • PLATFORM_PROGRAM — full programming the platform provides that channels can source.
 *   • CHANNEL_PROMO    — cross-promo for Plajah channels/shows.
 */
export type PlatformMediaKind =
  | 'PLATFORM_BUMPER' | 'PLATFORM_AD' | 'TV_OPEN_BUMPER' | 'TALEO_PREROLL' | 'PLATFORM_PROGRAM' | 'CHANNEL_PROMO';

export interface PlatformMediaAsset {
  id: string;
  kind: PlatformMediaKind;
  title: string;
  url: string;               // video (or image) url in storage
  thumbnailUrl?: string;
  durationSeconds?: number;
  category?: string;         // optional grouping label (e.g. 'Ident', 'Interstitial')
  isActive: boolean;         // inactive = kept in the library but not served
  weight?: number;           // relative weight for weighted-random selection (default 1)
  createdBy?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChannelBumper {
  id: string;
  userId: string;
  title: string;
  url: string;
  thumbnailUrl?: string;
  type: 'INTRO' | 'OUTRO' | 'STATION_ID' | 'TRANSITION' | 'PROMO';
  durationSeconds: number;
  timestamp: number;
}

/** Grants a user (or the platform library) access to another creator's FAST channel assets */
export interface FastChannelAssetGrant {
  id: string;
  fromUserId: string;
  fromUserName: string;
  fromUserPhoto?: string;
  /** Target user UID, or '*' to add to the platform global library */
  toUserId: string;
  /** Specific video IDs; empty array means entire FAST channel library */
  assetIds: string[];
  entireLibrary: boolean;
  /** Whether this is a paid placement or free */
  isPaid: boolean;
  pricePerMonth?: number;
  isActive: boolean;
  timestamp: number;
}

/** An entry in the platform-wide FAST channel content library */
export interface FastChannelLibraryEntry {
  id: string;
  videoId: string;
  videoTitle: string;
  videoUrl: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  genre?: string;
  tags?: string[];
  ownerUserId: string;
  ownerName: string;
  isPublicDomain: boolean;
  isPaid: boolean;
  pricePerMonth?: number;
  timestamp: number;
}

// ═══════════════════════════════════════════════════════════════════════════════
// PLAJAH+ SUBSCRIPTIONS, BUSINESS, ADS, AND PLATFORM ECONOMY
// ═══════════════════════════════════════════════════════════════════════════════

export type SubscriptionTier = 1 | 2 | 3;

export interface PlajahPlusSubscription {
  id: string;
  subscriberId: string;
  stripeSubscriptionId: string;
  stripeCustomerId: string;
  tier: SubscriptionTier;
  status: 'active' | 'canceled' | 'past_due' | 'trialing' | 'incomplete';
  isMorph: boolean;
  boundCreatorId?: string;
  morphCreatorIds?: string[];
  morphMode?: 'SPLIT' | 'RANDOM';
  currentPeriodEnd: number;
  cancelAtPeriodEnd: boolean;
  storageLimitGb: number;
  monthlyPoints: number;
  createdAt: number;
  updatedAt: number;
  /** Set on the stand-in record for Plajah staff, who are comped and have nothing in Stripe. */
  comp?: 'staff';
}

export interface BusinessMenuItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  category: string;
  imageUrl?: string;
  isFeatured?: boolean;
  isAvailable?: boolean;
  tags?: string[];
}

export interface BusinessEvent {
  id: string;
  title: string;
  description?: string;
  date: string;
  time?: string;
  imageUrl?: string;
  isFree?: boolean;
  price?: number;
  ticketUrl?: string;
}

// A business booking a creator's radio/FAST cross-promo or commercial at the creator's set rate.
export interface PromoBooking {
  id: string;
  businessUid: string;     // requester (sellerId for rules)
  businessName: string;
  creatorUid: string;      // the artist (buyerId is n/a; creator = recipient)
  creatorName: string;
  kind:
    | 'RADIO_AD'
    | 'FAST_AD'
    | 'CROSS_PROMO'
    | 'ALBUM_CANVAS_AD'
    | 'HNS_SPONSOR'
    | 'SPONSOR_TO_UNLOCK'
    | 'SEEDRAISER_MATCH'
    | 'WORLD_GALLERY_PATRON';
  rate: number;            // $ the creator set for this kind, snapshotted at request time
  targetAlbumId?: string;
  artworkUrl?: string;
  ctaUrl?: string;
  ctaLabel?: string;
  themeColor?: string;
  intervalMinutes?: 10 | 15;
  message?: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'PAID';
  createdAt: number;
  respondedAt?: number;
}

// Staff roster + time clock for a business (register login by PIN, shift tracking → payroll export).
export interface StaffMember {
  id: string;
  businessUid: string;
  name: string;
  email?: string;
  role: 'OWNER' | 'MANAGER' | 'STAFF';
  /** True once a PIN exists. The PIN itself is NEVER stored on this doc: the salted hash lives in businesses/{b}/staffSecrets/{id} (server-only). */
  hasPin?: boolean;
  /** Explicit register permission override (RING_SALES|REFUND|DISCOUNT_OVERRIDE|CLOSE_DRAWER|VIEW_REPORTS); else role default. */
  registerPermissions?: string[];
  payType?: 'HOURLY' | 'SALARY';
  payRate?: number;         // $/hr for HOURLY (used for the payroll estimate)
  active: boolean;
  linkedUid?: string;       // optional Plajah account link
  createdAt: number;
}

export interface Shift {
  id: string;
  businessUid: string;
  staffId: string;
  staffName: string;
  clockIn: number;
  clockOut?: number;        // open shift while undefined
  breakMinutes?: number;
  note?: string;
}

// Time-off / PTO request (employee self-service → manager approval), part of the HR module.
export interface TimeOffRequest {
  id: string;
  businessUid: string;
  staffId: string;
  staffName: string;
  kind: 'PTO' | 'SICK' | 'UNPAID' | 'OTHER';
  startDate: number;
  endDate: number;
  hours?: number;
  reason?: string;
  status: 'PENDING' | 'APPROVED' | 'DENIED';
  createdAt: number;
  respondedAt?: number;
}

/** Register-floor settings, stored on `businesses/{ownerUid}.registerSettings` (JSON string; the server reads it). Owner-entered — no live tax tables. */
export interface RegisterSettings {
  tax?: { defaultRateBps: number; inclusive?: boolean; rates?: Record<string, number>; label?: string };
  /** Refunds at/above this need a manager PIN (cents). Default 5000. */
  refundApprovalCents?: number;
  /** Manual/percent discounts above this % of the ticket need DISCOUNT_OVERRIDE or a manager PIN. Default 10. Auto offers are not gated. */
  discountLimitPct?: number;
  /** Tip buttons shown at tender, in percent (default 15/18/20). */
  tipPresets?: number[];
}

export interface BusinessPage {
  id: string;
  ownerId: string;
  businessName: string;
  businessType: 'RETAIL' | 'RESTAURANT' | 'SERVICE' | 'ENTERTAINMENT' | 'TECH' | 'HEALTH' | 'OTHER' | string;
  tagline?: string;
  description: string;
  logoUrl?: string;
  coverUrl?: string;
  coverImageUrl?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  // Geofence for opt-in auto check-in (customer is auto-checked-in when their location confirms
  // they're within geoRadiusM of this point). Web attempts on page open; native does background.
  geoLat?: number;
  geoLng?: number;
  geoRadiusM?: number;
  phone?: string;
  email?: string;
  website?: string;
  socialLinks?: {
    instagram?: string;
    twitter?: string;
    facebook?: string;
    tiktok?: string;
    youtube?: string;
  };
  hours?: {
    [day: string]: { open: string; close: string; closed?: boolean };
  };
  amenities?: string[];
  priceRange?: '$' | '$$' | '$$$' | '$$$$';
  isPublic?: boolean;
  isVerified: boolean;
  plajahUserDiscountPct?: number;
  discount?: number;
  rating?: number;
  reviewCount?: number;
  stripeAccountId?: string;
  isAcceptingOrders: boolean;
  radioServiceEnabled: boolean;
  digitalSignageEnabled: boolean;
  crmEnabled: boolean;
  rewardsEnabled: boolean;
  rewardPointsPerDollar?: number;
  seedRaiserId?: string;
  tags?: string[];
  menuItems?: BusinessMenuItem[];
  galleryImages?: string[];
  events?: BusinessEvent[];
  promoBanner?: string;
  isDemo?: boolean;
  // ── Vertical pack (services/verticalPacks) — all optional, zero-migration ──
  /** Finer business type: a vertical pack id (e.g. 'salon_barbershop'). businessType stays the coarse vertical. */
  subtype?: string;
  packId?: string;
  packVersion?: number;
  packVocabulary?: Record<string, string>;
  packRoles?: { key: string; label: string; baseRole: string; description: string }[];
  /** Go-live checklist steps the owner ticked by hand. */
  packManualDone?: string[];
  // ── Staff seats (services/businessStaffCore) — written only by the server on invite redeem/edit/remove ──
  /** Plajah accounts that work this business with their own sign-in. */
  staffUids?: string[];
  staffSeats?: Record<string, import('./services/businessStaffCore').StaffSeat>;
  createdAt: number;
  updatedAt: number;
}

export interface BusinessOrder {
  id: string;
  businessId: string;
  customerId: string;
  customerName: string;
  customerPhotoURL?: string;
  items: { name: string; price: number; quantity: number; notes?: string }[];
  subtotal: number;
  discount: number;
  total: number;
  status: 'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface BusinessReward {
  id: string;
  businessId: string;
  customerId: string;
  points: number;
  lifetimePoints: number;
  createdAt: number;
  updatedAt: number;
}

export interface DigitalSignageSlide {
  id: string;
  businessId: string;
  /** Static: IMAGE/VIDEO/TEXT/PROMO. Live (bound to the commerce bus, re-render on every stock/price/deal change):
   *  PRODUCT = named storeProducts with live price + sold-out; MENU = a live price board for an inventory category;
   *  DEAL = an active offer from businesses/{uid}/offers; EVENT = the host's next upcoming events. */
  type: 'IMAGE' | 'VIDEO' | 'TEXT' | 'PROMO' | 'PRODUCT' | 'MENU' | 'DEAL' | 'EVENT';
  url?: string;
  headline?: string;
  subtext?: string;
  backgroundColor?: string;
  durationSeconds: number;
  isActive: boolean;
  order: number;
  /** Live bindings (PRODUCT / MENU / DEAL / EVENT). sellerUid = storeProducts.sellerId (the owner uid). */
  sellerUid?: string;
  productIds?: string[];
  category?: string;
  offerId?: string;
  /** Hide sold-out products instead of stamping them "Sold out". */
  hideSoldOut?: boolean;
}

export interface SeedRaiserCampaign {
  id: string;
  creatorId: string;
  creatorName: string;
  creatorPhoto?: string;
  title: string;
  description: string;
  category: 'MUSIC' | 'VIDEO' | 'ART' | 'TECH' | 'COMMUNITY' | 'BUSINESS' | 'OTHER';
  goalAmount: number;
  currentAmount: number;
  backerCount: number;
  endDate: number;
  rewards: SeedRaiserReward[];
  status: 'DRAFT' | 'ACTIVE' | 'FUNDED' | 'FAILED' | 'CANCELLED';
  coverUrl?: string;
  videoUrl?: string;
  updates: { id: string; title: string; text: string; timestamp: number }[];
  stripeConnectAccountId?: string;
  platformFeePct: number;
  createdAt: number;
}

export interface SeedRaiserReward {
  id: string;
  title: string;
  minPledge: number;
  description: string;
  limitedCount?: number;
  claimedCount: number;
  estimatedDelivery?: string;
  includes?: string[];
}

export interface SeedRaiserPledge {
  id: string;
  campaignId: string;
  backerId: string;
  backerName: string;
  backerPhoto?: string;
  amount: number;
  rewardId?: string;
  stripePaymentIntentId: string;
  status: 'PENDING' | 'COMPLETED' | 'REFUNDED';
  isAnonymous: boolean;
  message?: string;
  createdAt: number;
}

export type AdPackageType = 'BASIC' | 'FEATURED' | 'PREMIUM' | 'MAXIMUM';

export interface AdPackage {
  id: string;
  userId: string;
  packageType: AdPackageType;
  price: number;
  durationDays: number;
  boostMultiplier: number;
  contentId?: string;
  contentType?: string;
  stripePaymentIntentId: string;
  isActive: boolean;
  expiresAt: number;
  createdAt: number;
}

export type OffPlatformTier = 'STANDARD' | 'PREMIUM';

export interface OffPlatformPromotion {
  id: string;
  userId: string;
  tier: OffPlatformTier;
  price: number;
  stripeSubscriptionId: string;
  currentPeriodEnd: number;
  status: 'active' | 'canceled' | 'past_due';
  createdAt: number;
}

export interface AdBoostProfile {
  userId: string;
  subscriptionTierBoost: number;
  achievementBoostMultiplier: number;
  achievementBoostExpiresAt?: number;
  activeAdPackageBoost: number;
  activityScore: number;
  totalBoostScore: number;
  lastUpdated: number;
}

export interface AdSlotAllocation {
  userId: string;
  displayName: string;
  photoURL: string;
  contentId?: string;
  contentType?: string;
  boostScore: number;
  slotType: 'USER_PROMO' | 'CONTENT_PARTNER' | 'THIRD_PARTY';
  impressionWeight: number;
}

export interface CrmContact {
  id: string;
  businessId: string;
  userId?: string;
  name: string;
  email?: string;
  phone?: string;
  tags: string[];
  notes: string;
  rewardPoints: number;
  totalSpend: number;
  visitCount: number;
  lastVisit?: number;
  createdAt: number;
  // ── Pipeline CRM (services/opsPresets + services/crm) — all optional, zero-migration ──
  firstName?: string;
  lastName?: string;
  company?: string;
  address?: { line1?: string; line2?: string; city?: string; region?: string; postal?: string };
  /** Pipeline id from the business's ops preset (e.g. 'sales', 'showings'); stage id inside it. */
  pipelineId?: string;
  stageId?: string;
  stageEnteredAt?: number;
  /** Estimated value of the open deal, in cents. */
  dealValueCents?: number;
  source?: 'walk_in' | 'website' | 'pos' | 'event' | 'referral' | 'social' | 'ad' | 'mail' | 'import' | 'phone' | 'other';
  assignedTo?: string;
  nextActionAt?: number;
  nextAction?: string;
  lastContactAt?: number;
  /** Preset custom fields (vehicle of interest, move-in date, event date...). */
  custom?: Record<string, string>;
  /** Consent for marketing email / mail; transactional mail is always allowed. */
  marketingOptIn?: boolean;
  mailOptOut?: boolean;
  birthday?: string;
  updatedAt?: number;
}

/** One touchpoint on a CRM contact: a note, call, email, letter, stage move, sale, event RSVP... (crmActivities). */
export interface CrmActivity {
  id: string;
  businessId: string;
  contactId: string;
  kind: 'note' | 'call' | 'email' | 'push' | 'letter' | 'postcard' | 'meeting' | 'stage' | 'sale' | 'event' | 'task' | 'system';
  summary: string;
  body?: string;
  /** Correspondence template id when it was sent from a preset template. */
  templateId?: string;
  fromStageId?: string;
  toStageId?: string;
  amountCents?: number;
  dueAt?: number;
  doneAt?: number;
  byUid: string;
  byName?: string;
  at: number;
}

// ── SANCTUARY (TIERED FAN MEMBERSHIP) ────────────────────────────────────────

export interface SanctuaryTier {
  id: string;
  creatorId: string;
  name: string;
  description: string;
  price: number;          // monthly USD
  annualPrice?: number;   // annual discount option
  color: string;          // accent color for tier card
  iconEmoji: string;
  benefits: string[];
  exclusiveContentIds?: string[];  // Content IDs unlocked at this tier
  hasPrivateChat: boolean;
  hasMemberBadge: boolean;
  memberCount: number;
  isActive: boolean;
  sortOrder: number;
  createdAt: number;
}

export interface SanctuaryMembership {
  id: string;
  tierId: string;
  tierName: string;
  tierColor: string;
  creatorId: string;
  memberId: string;
  memberName: string;
  memberPhoto?: string;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'PENDING';
  startedAt: number;
  renewsAt: number;
  cancelledAt?: number;
  stripeSubscriptionId?: string;
}

// Everything a creator can lock inside a Sanctuary. Far beyond the original
// media types — secret playlists, remixes, whole films, deleted scenes, BTS,
// games, papers, private conversations, collaborations and live streams.
export type SanctuaryContentKind =
  | 'VIDEO' | 'AUDIO' | 'POST' | 'ARTICLE' | 'LIVE' | 'DOWNLOAD'
  | 'PLAYLIST' | 'REMIX' | 'BOOK' | 'FILM' | 'DELETED_SCENE' | 'BTS'
  | 'GAME' | 'WHITEPAPER' | 'RESEARCH' | 'CONVERSATION' | 'COLLAB' | 'LIVESTREAM';

// How a member gains access to a single item, independent of the sanctuary's
// overall model — this is what makes content (and chats) à la carte.
export type SanctuaryAccessType =
  | 'FREE'      // open to anyone (a public teaser / lead magnet)
  | 'TIER'      // unlocked by membership in one of requiredTierIds
  | 'ONE_TIME'; // buy this single item once (à la carte), no membership needed

export interface SanctuaryExclusiveContent {
  id: string;
  creatorId: string;
  sanctuaryId?: string;       // owner id (== creatorId); explicit for querying
  title: string;
  description?: string;
  type: SanctuaryContentKind;
  contentUrl?: string;
  thumbnailUrl?: string;
  previewUrl?: string;        // free teaser (clip / excerpt) shown before unlock
  mediaAssetId?: string;      // link to an existing album / film / book / playlist
  accessType?: SanctuaryAccessType;  // default 'TIER'
  requiredTierIds: string[];  // for TIER: member of at least one of these tiers
  oneTimePrice?: number;      // for ONE_TIME: à la carte unlock price (USD)
  isPublicPreview: boolean;
  publishedAt: number;
  likesCount: number;
  commentsCount: number;
}

export interface SanctuaryCreatorConfig {
  isEnabled: boolean;
  tiers: SanctuaryTier[];
  welcomeMessage?: string;
  coverImageUrl?: string;
  totalMembers: number;
  monthlyRevenue: number;
}

// ── SANCTUARY (Patreon / Kickstarter / GoFundMe hybrid) ─────────────────────────
// A Sanctuary is a first-class, distinct-from-a-Club space any account can run —
// a user OR an organization. One per account by default (doc id == ownerId), it
// carries identity, an access model, an optional crowdfunding campaign, and its
// own gated feed. Tiers / memberships / exclusive content remain keyed by the
// owner (creatorId == ownerId).

export type SanctuaryVisibility = 'PUBLIC' | 'PRIVATE'; // PRIVATE = hidden, invite/member only
export type SanctuaryAccessModel = 'FREE' | 'PAID' | 'MIXED'; // the sanctuary's overall posture
export type SanctuaryOwnerType = 'USER' | 'ORG';

// A Sanctuary crowdfunding campaign. IMMEDIATE-PAYOUT ONLY — a pledge is charged
// at pledge time and settles straight to the creator's connected Stripe account
// (Connect Direct; Plajah never holds the money). There is NO escrow / all-or-nothing:
// the goal is aspirational (shown as a progress bar), never enforced or auto-refunded.
//   • DONATION — personal-cause fundraiser, gifts & tips (GoFundMe-style, no reward)
//   • PROJECT  — back-a-project / direct support (a promised reward = a pre-order)
export type SanctuaryCampaignKind = 'DONATION' | 'PROJECT';

export interface SanctuaryCampaign {
  isActive: boolean;
  kind: SanctuaryCampaignKind;
  title: string;
  story?: string;
  goalAmount: number;      // aspirational target (USD) — shown, never enforced
  raisedAmount: number;
  backerCount: number;
  deadline?: number;       // optional shown deadline (ms) — does NOT gate payout
}

export interface Sanctuary {
  id: string;              // == ownerId (uid or orgId)
  ownerId: string;
  ownerType: SanctuaryOwnerType;
  ownerName: string;
  ownerPhoto?: string;
  name: string;            // the sanctuary's own name ("The Vault", "Backstage"…)
  handle?: string;         // unique @handle
  tagline?: string;
  about?: string;
  bannerUrl?: string;
  avatarUrl?: string;
  coverUrl?: string;       // full-bleed Membership Home cover band (falls back to bannerUrl)
  category?: string;       // genre / discipline shown in the identity subtitle line
  location?: string;       // optional locale shown in the identity subtitle line
  showMonthlyTotal?: boolean; // creator opts to expose the monthly membership total publicly
  accentColor?: string;    // creator accent (layered over the sanctuary skin)
  visibility: SanctuaryVisibility;
  accessModel: SanctuaryAccessModel;
  welcomeMessage?: string;
  campaign?: SanctuaryCampaign;
  memberCount: number;
  contentCount?: number;
  isEnabled: boolean;
  /** Clubs bound to this Sanctuary (official creator clubs); their rooms are listed inside. */
  linkedClubIds?: string[];
  createdAt: number;
  updatedAt: number;
}

// The gated social feed inside a Sanctuary. Public-preview posts are visible to
// anyone (teasers); member/tier/one-time posts require access.
export interface SanctuaryPost {
  id: string;
  sanctuaryId: string;     // owner id
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  content: string;
  attachments?: Array<{ type: string; url: string; title?: string; thumbnailUrl?: string; assetId?: string }>;
  accessType: SanctuaryAccessType;   // FREE teaser vs TIER vs ONE_TIME
  requiredTierIds?: string[];
  oneTimePrice?: number;
  isPinned?: boolean;
  likes: string[];
  commentCount: number;
  timestamp: number;
}

// Member chat inside a Sanctuary. A channel can be open to all members or gated
// (à la carte paid chat) — access is decided by the same SanctuaryAccessType rules.
export interface SanctuaryChatMessage {
  id: string;
  sanctuaryId: string;
  channelId?: string;      // undefined = the main members lounge
  senderId: string;
  senderName: string;
  senderPhoto?: string;
  content: string;
  timestamp: number;
}

// A gated media wall inside a Sanctuary (photos, clips, stems, artwork).
export interface SanctuaryGalleryItem {
  id: string;
  sanctuaryId: string;
  uploaderId: string;
  uploaderName: string;
  type: 'PHOTO' | 'VIDEO' | 'AUDIO';
  url: string;
  thumbnailUrl?: string;
  title?: string;
  accessType: SanctuaryAccessType;
  requiredTierIds?: string[];
  oneTimePrice?: number;
  timestamp: number;
}

// A scheduled member event (livestream, AMA, watch party, listening session).
export interface SanctuaryEvent {
  id: string;
  sanctuaryId: string;
  hostId: string;
  title: string;
  description?: string;
  type: 'LIVESTREAM' | 'AMA' | 'WATCH_PARTY' | 'LISTENING' | 'CALL';
  scheduledAt: number;
  accessType: SanctuaryAccessType;
  requiredTierIds?: string[];
  attendeeIds: string[];
  isLive?: boolean;
  timestamp: number;
}

// A one-time backing of a Sanctuary's crowdfunding campaign (Stripe-recorded).
// Charged as a Connect Direct destination charge — the money already settled to the
// creator; platformFeeCents is the application fee Plajah took (0 for DONATION / Plajah+).
export interface SanctuaryPledge {
  id: string;
  sanctuaryId: string;
  backerId: string;
  amount: number;
  kind?: SanctuaryCampaignKind;
  platformFeeCents?: number;
  createdAt: number;
}

// An à la carte unlock — a one-time purchase of a single content item or post.
export interface SanctuaryPurchase {
  id: string;
  sanctuaryId: string;
  buyerId: string;
  itemId: string;          // content or post id
  itemType: 'CONTENT' | 'POST' | 'CHAT';
  amount: number;          // USD paid
  purchasedAt: number;
}

// A portable gate any platform asset can carry so it can be locked behind a
// Sanctuary — a secret track, a whole film, a research paper, a private chat.
export interface SanctuaryGate {
  sanctuaryId: string;        // owning sanctuary (ownerId)
  accessType: SanctuaryAccessType;
  requiredTierIds?: string[]; // for TIER
  oneTimePrice?: number;      // for ONE_TIME
  previewUrl?: string;        // optional free teaser
  label?: string;             // e.g. "Members only", "Backstage tier"
}

// ── STORE & E-COMMERCE ────────────────────────────────────────────────────────

export type StoreProductCategory =
  | 'APPAREL' | 'MUSIC' | 'ACCESSORIES' | 'DIGITAL'
  | 'COLLECTIBLES' | 'BOOKS' | 'ELECTRONICS' | 'HOME' | 'ART' | 'OTHER'
  | 'WELLNESS' | 'JEWELRY';

export interface StoreProductVariant {
  id: string;
  name: string;    // e.g. "Large / Black"
  sku?: string;
  stock: number;
  priceModifier?: number; // + or - from base price
  imageUrl?: string;
  barcode?: string;
}

export interface StoreProduct {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerPhoto?: string;
  title: string;
  description: string;
  category: StoreProductCategory;
  price: number;
  compareAtPrice?: number;  // crossed-out original price
  images: string[];
  variants?: StoreProductVariant[];
  stock: number;            // total across all variants
  lowStockThreshold?: number; // inventory alert level; at/below this the item flags "low stock"
  // ── Inventory (see services/inventoryCore.ts) ──
  /** false = no countable stock (print-on-demand / digital / external): always sellable, no numbers shown. Default derives from isDigital + fulfillmentSource. */
  trackInventory?: boolean;
  /** Keep selling at 0 (made-to-order / pre-order). */
  allowBackorder?: boolean;
  /** LIVE per-variant on-hand, keyed by variant id — a map so the server can increment it atomically. Wins over variants[].stock. */
  variantStock?: Record<string, number>;
  costPrice?: number;         // what one unit costs you → margin + inventory value
  sku?: string;
  barcode?: string;
  // ── Register floor (see services/taxCore.ts / ebtCore.ts) ──
  /** Tax class → rate lookup in the business's RegisterSettings. 'STANDARD' | 'EXEMPT' | 'GROCERY_FOOD' | 'PREPARED_FOOD' | custom. Default STANDARD. */
  taxClass?: string;
  /** Eligible for SNAP/EBT (staple foods). Never taxed when paid with SNAP tender. */
  snapEligible?: boolean;
  /** Minimum buyer age (e.g. 18, 21). The register forces a "Verify ID" confirm before the sale. */
  ageRestricted?: number;
  weight?: number;          // grams, for shipping calc
  isDigital: boolean;
  digitalFileUrl?: string;
  tags?: string[];
  // ── Rich product-page fields (high-end shopping experience) ──
  features?: string[];                              // bullet highlights
  specs?: { label: string; value: string }[];       // details / dimensions / material
  colorOptions?: { name: string; hex: string }[];   // swatch selector
  sizeOptions?: string[];                            // size selector
  isClothing?: boolean;                              // enables AI try-on
  rating?: number;
  reviewCount?: number;
  soldCount?: number;
  isFeatured?: boolean;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
  worldId?: string;         // linked world/brand
  // ── Ownership (a store can belong to a user OR an org/brand) ──
  sellerType?: 'USER' | 'ORG';
  /** ORG stores only: the department/ministry (org.ministries[].id) whose shop this product belongs to.
   *  Unset = the org's main shop. The product is still sold by the org account (sellerId). */
  ministryId?: string;
  // ── Media / DAM link (surfaces a store product in the Content Asset Manager) ──
  videoUrl?: string;
  linkedAssetId?: string;   // Track/Video/Album this product is tied to
  // ── Pluggable fulfillment (provider-agnostic; folded in from the legacy merch model) ──
  fulfillmentSource?: 'printful' | 'gelato' | 'manual' | 'external' | 'api';
  fulfillmentProviderId?: string;   // generic external provider id (any fulfillment API)
  fulfillmentExternalId?: string;   // this product's id in the provider's catalog
  printfulSyncProductId?: number;
  printfulVariantId?: number;
  externalStoreUrl?: string;        // Shopify/WooCommerce/etc. product URL
  // ── Consolidation bridge: set when this doc was migrated from a legacy MerchItem ──
  legacyMerchId?: string;
}

export interface StoreOrderItem {
  productId: string;
  variantId?: string;
  title: string;
  imageUrl?: string;
  price: number;
  quantity: number;
}

export type StoreOrderStatus = 'PENDING' | 'CONFIRMED' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'REFUNDED';

export interface StoreOrder {
  id: string;
  buyerId: string;
  buyerName: string;
  buyerEmail?: string;
  items: StoreOrderItem[];
  subtotal: number;
  shippingCost: number;
  tax: number;
  total: number;
  status: StoreOrderStatus;
  shippingAddress?: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  trackingNumber?: string;
  stripePaymentIntentId?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface StoreCartItem {
  product: StoreProduct;
  variantId?: string;
  variantName?: string;
  quantity: number;
}

export interface StoreReview {
  id: string;
  productId: string;
  reviewerId: string;
  reviewerName: string;
  reviewerPhoto?: string;
  rating: number;      // 1-5
  title?: string;
  body: string;
  images?: string[];
  isVerifiedPurchase: boolean;
  helpfulCount: number;
  timestamp: number;
  editedAt?: number;
  sellerId?: string;
  /** The shop's public answer (server-written). */
  sellerReply?: string;
  sellerReplyAt?: number;
}

// ── GARAGE SALE (AUCTIONS) ────────────────────────────────────────────────────

export type GarageSaleStatus = 'DRAFT' | 'ACTIVE' | 'ENDED' | 'SOLD' | 'CANCELLED';
export type GarageSaleCondition = 'NEW' | 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'PARTS_ONLY';

export interface GarageSaleItem {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerPhoto?: string;
  title: string;
  description: string;
  condition: GarageSaleCondition;
  category: StoreProductCategory;
  images: string[];
  startingBid: number;
  reservePrice?: number;    // Hidden minimum acceptable price
  buyItNowPrice?: number;   // Instant purchase option
  currentBid?: number;
  currentBidderId?: string;
  currentBidderName?: string;
  bidCount: number;
  watchers: string[];       // UIDs watching this auction
  startTime: number;
  endTime: number;
  status: GarageSaleStatus;
  winnerId?: string;
  winnerName?: string;
  finalPrice?: number;
  shippingCost?: number;
  isLocalPickup?: boolean;
  tags?: string[];
  createdAt: number;
  // ── Optional: route a share of proceeds to a Sanctuary fundraiser/campaign ──
  sanctuaryFundraiserLink?: {
    sanctuaryId: string;        // the owning Sanctuary (campaign lives on sanctuaries/{id})
    campaignTitle?: string;     // denormalized for display
    percentToRaise: number;     // 0–100 of the final sale price
    message?: string;           // "Proceeds support our album fund drive"
    raisedViaAuction?: number;  // running total contributed by this auction (server-updated)
  };
}

export interface GarageSaleBid {
  id: string;
  itemId: string;
  bidderId: string;
  bidderName: string;
  bidderPhoto?: string;
  amount: number;
  isAutoBid?: boolean;
  maxAutoBid?: number;      // Auto-bidding ceiling
  timestamp: number;
}

// ── CHAT EXTENSIONS (REACTIONS, REPLIES, PINS) ────────────────────────────────

export interface ChatReaction {
  emoji: string;
  userIds: string[];       // UIDs who reacted with this emoji
}

export interface ChatPoll {
  question: string;
  options: string[];
  votes: Record<string, string>;  // uid -> optionIndex string
  endsAt?: number;
  allowMultiple?: boolean;
}

// Extended ChatMessage fields (merged into ChatMessage via optional fields)
// replyToId, reactions, isPinned, poll added to ChatMessage interface above

// ── COMMENT POLLS ─────────────────────────────────────────────────────────────

export interface PostPoll {
  id: string;
  postId: string;           // or clubPostId, etc.
  creatorId: string;
  question: string;
  options: string[];
  votes: Record<string, number[]>; // optionIndex string -> array of voterUIDs
  allowMultiple: boolean;
  endsAt?: number;
  createdAt: number;
  isAnonymous: boolean;
}

// ── BRAND PUBLIC PAGE ─────────────────────────────────────────────────────────

export interface BrandPublicPageData {
  id: string;
  brandId: string;
  adminId: string;
  brandName: string;
  tagline?: string;
  about: string;
  coverImageUrl?: string;
  logoUrl?: string;
  accentColor?: string;
  roster: {
    artistId: string;
    artistName: string;
    artistPhoto?: string;
    role?: string;          // e.g. "Lead Vocalist", "Manager"
  }[];
  featuredReleaseIds: string[];  // Album/Video IDs
  socialLinks?: {
    instagram?: string;
    twitter?: string;
    spotify?: string;
    website?: string;
  };
  pressKitUrl?: string;
  contactEmail?: string;
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
}

// ── CLASSROOM EXTENSIONS ──────────────────────────────────────────────────────

export interface LiveClassSession {
  id: string;
  classroomId: string;
  hostId: string;
  title: string;
  scheduledAt: number;
  durationMinutes: number;
  meetingUrl?: string;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED';
  recordingUrl?: string;
  attendeeIds: string[];
  createdAt: number;
}

export interface StudentGrade {
  id: string;
  classroomId: string;
  studentId: string;
  studentName: string;
  assignmentId: string;
  grade: number;
  maxPoints: number;
  feedback?: string;
  gradedBy: string;
  gradedAt: number;
}

export interface EnrollmentRequest {
  id: string;
  classroomId: string;
  studentId: string;
  studentName: string;
  studentPhoto?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedAt: number;
  message?: string;
}

// ── Pitch Deck types ───────────────────────────────────────────────────────────

export type PitchDeckTheme = 'music' | 'film' | 'business' | 'fashion';
export type PitchElementType = 'text' | 'image' | 'video' | 'button' | 'shape';
export type PitchTransition = 'fade' | 'slide-left' | 'slide-up' | 'zoom' | 'none';

export interface PitchElement {
  id: string;
  type: PitchElementType;
  // Position on slide (% of slide dimensions)
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  zIndex?: number;
  opacity?: number;
  // Text
  content?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string;
  fontStyle?: 'normal' | 'italic';
  color?: string;
  textAlign?: 'left' | 'center' | 'right';
  lineHeight?: number;
  letterSpacing?: number;
  textShadow?: string;
  // Image
  src?: string;
  objectFit?: 'cover' | 'contain' | 'fill';
  borderRadius?: number;
  cutoutApplied?: boolean;     // AI background removal has been applied
  originalSrc?: string;        // pre-cutout original
  shadow?: string;
  // Video
  videoSrc?: string;
  autoPlay?: boolean;
  loop?: boolean;
  muted?: boolean;
  // Button / CTA
  href?: string;
  label?: string;
  btnColor?: string;
  btnTextColor?: string;
  btnBorderRadius?: number;
  // Shape
  shapeType?: 'rect' | 'circle' | 'triangle' | 'line';
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  // Animation (entrance)
  animation?: 'fade-in' | 'slide-up' | 'pop' | 'none';
  animationDelay?: number;
}

export interface PitchSlide {
  id: string;
  order: number;
  // Background
  bgType: 'color' | 'gradient' | 'image' | 'video';
  bgValue: string;            // hex, gradient CSS, image URL, or video URL
  bgOverlay?: string;         // rgba overlay on top of image/video bg
  // Elements
  elements: PitchElement[];
  // Narration
  narrationSegmentMs?: [number, number]; // [startMs, endMs] of narration audio
  // Timing
  transition?: PitchTransition;
  duration?: number;          // auto-advance after N seconds (0 = manual)
  // Layout hint for reflow
  layout?: 'hero' | 'split' | 'full-media' | 'text-only' | 'cta';
}

export interface PitchDeck {
  id: string;
  title: string;
  subtitle?: string;
  theme: PitchDeckTheme;
  slides: PitchSlide[];
  // Audio
  narrationUrl?: string;       // full narration audio track (synced to slides)
  bgMusicUrl?: string;
  bgMusicVolume?: number;      // 0-1
  // Linked monetization page
  ctaUrl?: string;             // destination for all CTA buttons
  ctaLabel?: string;
  linkedTo?: {
    type: 'sanctuary' | 'charity' | 'business' | 'club';
    id: string;
    displayName: string;
  };
  // Meta
  createdBy: string;
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
  // Sharing / embed
  embedCode?: string;          // generated <iframe> embed HTML
  verticalVideoUrl?: string;   // pre-rendered 9:16 version
  thumbnailUrl?: string;
  coverImageUrl?: string;      // hero image used in the deck cover slide
}

// AppView addition for PitchDeck Studio is in the AppView type — see above in types.ts

// ── Events & Ticketing ────────────────────────────────────────────────────────

export type EventType = 'IN_PERSON' | 'VIRTUAL' | 'HYBRID';
export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'ON_SALE' | 'SOLD_OUT' | 'CANCELLED' | 'COMPLETED';
export type TicketStatus = 'VALID' | 'USED' | 'REFUNDED' | 'CANCELLED' | 'TRANSFERRED';
export type RefundPolicy = 'NO_REFUND' | '24H' | '48H' | '7D' | '30D';

export interface TicketTier {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  quantity: number;
  sold: number;
  perOrderMin: number;
  perOrderMax: number;
  isVisible: boolean;
  saleStartDate?: number;
  saleEndDate?: number;
  benefits: string[];
  color: string;
  physicalTicketAvailable: boolean;
  customPackagingAvailable: boolean;
  customPackagingFeeCents: number;
}

export interface ItineraryItem {
  id: string;
  time: string;
  title: string;
  description?: string;
  performer?: string;
  type: 'DOORS' | 'PERFORMANCE' | 'BREAK' | 'WORKSHOP' | 'MEET_GREET' | 'CEREMONY' | 'OTHER';
  durationMins?: number;
}

export type AlbumArtTransform = 'VINYL_RECORD' | 'HOLOGRAPHIC_FOIL' | 'CASSETTE_TAPE' | 'NEON_CYBERPUNK' | 'GOLD_EMBOSSED' | 'CRT_GLITCH' | 'MATTE_EDITORIAL' | 'NONE';

export interface TelaTicketDesign {
  /** Native authored composition; review templates are not exposed in the live picker. */
  templateId?: string;
  eraId: string;
  eraName: string;
  palette: [string, string, string, string];
  typography: string;
  albumArtTransform: AlbumArtTransform;
  videoUrl?: string;
  videoLoopEnabled?: boolean;
  audioTrackId?: string;
  audioTrackTitle?: string;
  audioPreviewUrl?: string;
  customStampText?: string;
  hologramIntensity?: number;
  motionGrain?: boolean;
}

export interface EventEviteGuest {
  id: string;
  name: string;
  email: string;
  phone?: string;
  status: 'INVITED' | 'ATTENDING' | 'MAYBE' | 'DECLINED' | 'CHECKED_IN';
  tierName?: string;
  plusOnes: number;
  dietaryOrNotes?: string;
  invitedAt: number;
  respondedAt?: number;
  ticketId?: string;
}

// ── Event Package Add-ons & Beverage/Dining Pass Types ───────────────────────

export type EventPackageCategory = 'ALCOHOL' | 'DRINK' | 'FOOD_AND_BEVERAGE' | 'CUSTOM';
export type EventPackageType = 'UNLIMITED' | 'QUANTITY_CREDITS' | 'VALUE_ALLOWANCE';

export interface EventPackageAddon {
  id: string;
  name: string;
  category: EventPackageCategory;
  type: EventPackageType;
  description: string;
  priceCents: number;
  totalUnits: number; // e.g. 5 items/tokens, 5000 cents ($50 allowance), or -1 for unlimited
  unitName: string; // 'Drinks', 'Entrees', 'Dollars', 'Tokens'
  eligibleItems: string[];
  eligibleItemsDescription: string;
  stations: string[]; // ['Main Stage Bar', 'Patio Lounge', 'Food Truck Row']
  cooldownMinutes?: number; // e.g. 5 minutes between drinks (anti-abuse anti-stacking rule)
  souvenirCupIncluded?: boolean;
  icon?: string;
  badgeColor?: string;
  isActive: boolean;
}

export interface PackageRedemptionRecord {
  id: string;
  timestamp: number;
  unitsRedeemed: number;
  itemName: string;
  stationName: string;
  staffUid?: string;
  staffName?: string;
  notes?: string;
}

export interface TicketPurchasedPackage {
  id: string;
  packageAddonId: string;
  name: string;
  category: EventPackageCategory;
  type: EventPackageType;
  totalUnits: number;
  remainingUnits: number;
  unitName: string;
  eligibleItems: string[];
  eligibleItemsDescription: string;
  stations: string[];
  cooldownMinutes?: number;
  lastRedeemedAt?: number;
  souvenirCupIncluded?: boolean;
  badgeColor?: string;
  redemptions: PackageRedemptionRecord[];
}

export interface PlajahEvent {
  id: string;
  creatorUid: string;
  creatorName: string;
  /** The org or business this event is run under (verified server-side on create). Absent = personal event. */
  host?: { kind: 'org' | 'business'; id: string; name?: string };
  /** Ops-preset event playbook key it was started from (services/opsPresets). */
  playbookKey?: string;
  creatorPhotoURL?: string;
  title: string;
  subtitle?: string;
  description: string;
  coverImage?: string;
  heroVideoUrl?: string;
  galleryImages?: string[];
  type: EventType;
  status: EventStatus;
  // Location
  venueName?: string;
  venueAddress?: string;
  city?: string;
  state?: string;
  country?: string;
  lat?: number;
  lng?: number;
  // Virtual
  streamUrl?: string;
  streamPassword?: string;
  virtualPlatform?: string;
  // Timing
  startDate: number;
  endDate: number;
  doorsOpenDate?: number;
  timezone: string;
  // Tickets
  tiers: TicketTier[];
  totalCapacity: number;
  totalSold: number;
  // Itinerary
  itinerary: ItineraryItem[];
  // Settings
  requiresApproval: boolean;
  refundPolicy: RefundPolicy;
  ageRestriction?: string;
  dresscode?: string;
  accessibilityInfo?: string;
  faqItems?: { question: string; answer: string }[];
  // Promo
  promoCodes?: { code: string; discountPct: number; usesLeft: number }[];
  // Platform integrations
  linkedAlbumId?: string;
  sanctuaryMembersOnly?: boolean;
  plajahPlusDiscount?: number;
  linkedFastChannelId?: string;
  linkedLiveStreamId?: string;
  // Kiosk & Check-In
  kioskEnabled: boolean;
  geofenceRadiusMeters?: number;
  autoCheckInEnabled?: boolean;
  // Printing & Tela Ticket Design
  printingEnabled: boolean;
  printNodeApiKey?: string;
  printNodePrinterId?: string;
  customTicketDesignUrl?: string;
  ticketDesign?: TelaTicketDesign;
  // Live Photo Pool
  photoPoolEnabled?: boolean;
  photoPoolId?: string;
  // Evites & Guestlist
  evitesEnabled?: boolean;
  guests?: EventEviteGuest[];
  // Package Add-ons (Beverage & Food packages)
  packages?: EventPackageAddon[];
  // Sharing / SEO
  slug?: string;
  metaTitle?: string;
  metaDescription?: string;
  // Analytics
  viewCount: number;
  shareCount: number;
  // Meta
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface EventTicket {
  id: string;
  eventId: string;
  eventTitle: string;
  eventStartDate: number;
  eventVenue?: string;
  eventCoverImage?: string;
  tierId: string;
  tierName: string;
  tierColor: string;
  holderName: string;
  holderEmail: string;
  holderUid?: string;
  orderNumber: string;
  quantity: number;
  unitPriceCents: number;
  totalPriceCents: number;
  status: TicketStatus;
  checkedInAt?: number;
  checkedInBy?: string;
  stripePaymentIntentId?: string;
  // Physical
  physicalRequested: boolean;
  customPackagingRequested: boolean;
  shippingAddress?: {
    name: string; line1: string; line2?: string;
    city: string; state: string; zip: string; country: string;
  };
  printedAt?: number;
  mailedAt?: number;
  trackingNumber?: string;
  // Transfer
  transferredTo?: string;
  transferredAt?: number;
  ticketDesign?: TelaTicketDesign;
  // Package Add-ons (Active Beverage/Food package tracking & redemptions)
  packages?: TicketPurchasedPackage[];
  createdAt: number;
}

export interface EventKioskSession {
  id: string;
  eventId: string;
  creatorUid: string;
  deviceLabel: string;
  startedAt: number;
  lastActivityAt: number;
  ordersCount: number;
  totalRevenueCents: number;
  isActive: boolean;
}

// ── Event Production Management ───────────────────────────────────────────────

export type EventProductionType = 'CONCERT' | 'FILM_PREMIERE' | 'BOOK_SIGNING' | 'GAME_LAUNCH' | 'PODCAST_LIVE' | 'ART_SHOW' | 'COMEDY_SHOW' | 'CUSTOM';

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE' | 'BLOCKED';
export type VendorStatus = 'PROSPECTING' | 'CONTACTED' | 'NEGOTIATING' | 'CONTRACTED' | 'PAID' | 'CANCELLED';
export type ContractType = 'VENUE' | 'SOUND_AV' | 'CATERING' | 'SECURITY' | 'PHOTOGRAPHER' | 'MUSICIAN_PERFORMER' | 'MARKETING_PR' | 'LIGHTING' | 'TRANSPORT' | 'CUSTOM';

export interface EventTask {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  dueDate?: number;
  assignedTo?: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  isAiSuggested?: boolean;
  completedAt?: number;
  notes?: string;
}

export interface EventVendor {
  id: string;
  name: string;
  type: ContractType;
  contactName?: string;
  email?: string;
  phone?: string;
  website?: string;
  quoteCents?: number;
  finalCents?: number;
  status: VendorStatus;
  contractSigned: boolean;
  contractUrl?: string;
  depositPaidCents?: number;
  depositDueDate?: number;
  finalPaymentDueDate?: number;
  stripePaymentIntentId?: string;
  notes?: string;
  introLetterDraft?: string;
  createdAt: number;
}

export interface EventBudgetItem {
  id: string;
  category: string;
  label: string;
  estimatedCents: number;
  actualCents?: number;
  vendorId?: string;
  dueDate?: number;
  isPaid: boolean;
  paidAt?: number;
  stripePaymentIntentId?: string;
  notes?: string;
}

export interface EventProductionProject {
  id: string;
  creatorUid: string;
  eventId?: string;
  title: string;
  type: EventProductionType;
  eventDate?: number;
  venue?: string;
  city?: string;
  status: 'PLANNING' | 'IN_PROGRESS' | 'READY' | 'COMPLETED' | 'CANCELLED';
  tasks: EventTask[];
  vendors: EventVendor[];
  budgetItems: EventBudgetItem[];
  totalBudgetCents: number;
  isFreeEvent: boolean;
  museChatHistory?: { role: 'user' | 'assistant'; content: string; timestamp: number }[];
  createdAt: number;
  updatedAt: number;
}

// ── Artist Services & Ads ─────────────────────────────────────────────────────

export type ArtistAdPlatform = 'PLAJAH' | 'GOOGLE' | 'META' | 'BING' | 'TIKTOK';
export type ArtistAdStatus = 'DRAFT' | 'PENDING_REVIEW' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'REJECTED';
export type ArtistAdObjective = 'AWARENESS' | 'TRAFFIC' | 'ENGAGEMENT' | 'TICKET_SALES' | 'MERCH_SALES' | 'FOLLOWERS' | 'STREAMS';

export interface ArtistAdCreative {
  headline: string;
  description: string;
  imageUrl?: string;
  videoUrl?: string;
  ctaText: string;
  destinationUrl: string;
}

export interface ArtistAdCampaign {
  id: string;
  creatorUid: string;
  name: string;
  objective: ArtistAdObjective;
  platforms: ArtistAdPlatform[];
  status: ArtistAdStatus;
  creative: ArtistAdCreative;
  dailyBudgetCents: number;
  totalBudgetCents: number;
  spentCents: number;
  startDate: number;
  endDate?: number;
  targeting?: {
    ageMin?: number; ageMax?: number;
    locations?: string[];
    interests?: string[];
    lookalike?: boolean;
  };
  analytics: {
    impressions: number; clicks: number; ctr: number;
    conversions: number; cpc: number; spend: number;
  };
  externalCampaignIds?: Record<string, string>;
  linkedEventId?: string;
  linkedAlbumId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ArtistServicesSubscription {
  uid: string;
  plan: 'PER_EVENT' | 'MONTHLY';
  status: 'ACTIVE' | 'CANCELLED' | 'TRIAL';
  stripeSubscriptionId?: string;
  monthlyFeeCents: 499;
  perEventFeeCents: 2999;
  freeEventsUsed: number;
  currentPeriodEnd?: number;
  adBudgetCents: number;
  adBudgetUsedCents: number;
  createdAt: number;
}

// ═══════════════════════════════════════════════════════════════════════════
// ORA — personal productivity & wellbeing suite
// Blueprint: docs/PLAJAH_WELLBEING_SUITE_BLUEPRINT.md
//
// PRIVACY CONTRACT. Everything in this section is the most sensitive data on
// the platform. None of it may ever be written to a feed, a search index, an
// OG/link preview, a recommendation surface, an ad rail, or a training set.
// All Ora documents live under users/{uid}/ora_* and are owner-only by rule.
// ═══════════════════════════════════════════════════════════════════════════

/** Which Plajah service proved a goal. `MANUAL` means the user said so. */
export type OraSourceService =
  | 'MANUAL' | 'CHORA' | 'LOREA' | 'REELLO' | 'TALEO' | 'FABULA'
  | 'ATHLETE' | 'ACADEMIA' | 'SANCTUARY' | 'ORA';

/**
 * The provenance chip — the single thing no standalone tracker can print.
 * A goal is `verified` only when a real platform signal moved it.
 */
export interface OraProvenance {
  service: OraSourceService;
  /** Human label shown on the chip, e.g. "Chora" or "Lorea reader". */
  label: string;
  /** Deep link to the artefact that proved it, when there is one. */
  ref?: string;
  /** When the signal was last read. */
  checkedAt: number;
}

/** Tides — the five-second check-in. Deliberately cheaper than unlocking a phone. */
export interface OraCheckin {
  id: string;
  /** Local calendar day, YYYY-MM-DD. One canonical check-in per day (last write wins). */
  day: string;
  /** 1 = worst, 5 = best. Never rendered as a score or averaged into a "grade". */
  mood: 1 | 2 | 3 | 4 | 5;
  energy?: 1 | 2 | 3 | 4 | 5;
  /** Freeform single-line note. Encrypted at rest like a journal entry. */
  note?: string;
  /** Where the check-in was captured, for the rail's own analytics only. */
  surface?: 'RAIL' | 'ROOM' | 'RITUAL';
  createdAt: number;
}

/** Longhand — a journal entry. Body is stored encrypted; title is not. */
export interface OraEntry {
  id: string;
  day: string;
  title?: string;
  /** Ciphertext (see services/cryptoService encryptWith). Never plaintext at rest. */
  body: string;
  /** Attachments live in the Content Asset Manager, referenced not embedded. */
  assetIds?: string[];
  moodAtWriting?: 1 | 2 | 3 | 4 | 5;
  /** Prompt shown when the entry was written, if any. */
  promptId?: string;
  /** Private is the floor and the default. Nothing moves up without a deliberate act. */
  visibility: 'PRIVATE' | 'CIRCLE' | 'SHARED' | 'SANCTUARY';
  /** Set only when visibility is SHARED — the second author's uid. */
  sharedWithUid?: string;
  createdAt: number;
  updatedAt: number;
}

/** Compass — a goal. The unit that auto-verification acts on. */
export interface OraGoal {
  id: string;
  title: string;
  detail?: string;
  /** Season the goal belongs to, e.g. "2026-Q3". */
  season: string;
  /** Countable goals show a bar; binary goals show a state. */
  target?: number;
  progress: number;
  unit?: string;
  /** How progress arrives. AUTO goals are read from a platform adapter. */
  mode: 'AUTO' | 'MANUAL';
  provenance?: OraProvenance;
  /** Adapter key for AUTO goals, e.g. 'chora.releases' or 'lorea.wordcount'. */
  adapter?: string;
  status: 'ACTIVE' | 'DONE' | 'ARCHIVED';
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

/** Rituals — a named chain of Ora actions (Stoic's structure, Finch's warmth). */
export interface OraRitual {
  id: string;
  name: string;
  /** Local time HH:MM the ritual is offered. Never a hard notification by default. */
  at?: string;
  steps: Array<'CHECKIN' | 'JOURNAL' | 'BREATH' | 'GOALS' | 'GRATITUDE'>;
  /** Days of week, 0=Sun. Empty means every day. */
  days: number[];
  active: boolean;
  createdAt: number;
}

/**
 * Streaks that forgive. The category's dark pattern is punishing lapses, which
 * is also why people delete these apps — so a miss costs a grace, not the streak.
 */
export interface OraStreak {
  current: number;
  longest: number;
  /** Misses forgiven this month. Refills monthly; never shown as a failure. */
  gracesLeft: number;
  lastDay?: string;
}

/**
 * Stillness — one completed practice session.
 *
 * Logged only when a session actually finishes or is stopped part-way; a session
 * the user abandoned by navigating away is not counted, because inflating
 * practice minutes would corrupt the one thing Ora promises to get right.
 */
export interface OraSession {
  id: string;
  day: string;
  kind: 'BREATH' | 'STILL' | 'REST' | 'FOCUS';
  /** Breath pattern key, when kind is BREATH. */
  pattern?: string;
  /** Seconds actually practised, not the length that was scheduled. */
  seconds: number;
  /** True when the full planned duration elapsed. */
  completed: boolean;
  createdAt: number;
}

/** The per-user root document. Small, hot, read on app boot. */
export interface OraProfile {
  uid: string;
  /** Ora is opt-in. Nothing renders, and nothing is written, until this is true. */
  enabled: boolean;
  /** Quiet Hours dims the rest of Plajah while a session is running. */
  quietHours: boolean;
  streak: OraStreak;
  /** Re-auth before opening the room, for users who want the extra door. */
  lockRoom?: boolean;
  createdAt: number;
  updatedAt: number;
}

/* ═══════════════════════════════════════════════════════════════════════════
   THE POST MAN — mail, letters, and the desk around them.

   Replaces the AI Studio applet that Plajah used to load in an iframe. That
   version stored every user's Gmail tokens under a single Firestore document
   named `default_user`, because it ran on a different origin and had no idea
   who was signed in. Nothing below is shared between users: mail lives at
   users/{uid}/postman_* and tokens never reach the client at all.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Rooms in the app. Only LETTERS is built; the rest are declared so the nav
 *  and the persistence layer do not need editing when each one lands. */
/** LETTERS = Plajah-to-Plajah correspondence; INBOX = connected Gmail. */
export type PostmanRoom = 'LETTERS' | 'INBOX' | 'CALENDAR' | 'CAMPAIGNS' | 'SOURCES';

/** Tier-two theming: the reading and writing surface only. The chrome always
 *  follows the platform theme — see the two-tier rule in styles/postman.css. */
export type PostmanLetterSkin = 'plate' | 'ink' | 'void' | 'brute';

export interface PostmanAddress {
  name: string;
  email: string;
}

/** A connected mail account, as the CLIENT sees it. The server holds the OAuth
 *  tokens and never serialises them into this shape. */
export interface PostmanAccount {
  /** Deterministic, URL-safe id derived from the address by the server. */
  id: string;
  provider: 'google' | 'microsoft';
  email: string;
  displayName?: string;
  connectedAt: string;
  /** 'reauth' means the refresh token was rejected and the user must reconnect. */
  status: 'ok' | 'reauth';
}

/** A message in the list. Body is fetched separately — a list of 25 full bodies
 *  is megabytes of third-party HTML nobody has asked to read yet. */
export interface PostmanMessage {
  id: string;
  threadId: string;
  accountId: string;
  provider: 'google' | 'microsoft';
  from: PostmanAddress;
  to: PostmanAddress[];
  subject: string;
  snippet: string;
  /** ISO 8601. */
  date: string;
  unread: boolean;
  starred: boolean;
}

/** A message with its body loaded. `bodyHtml` is sanitised server-side and
 *  rendered inside a sandboxed container — treat it as hostile regardless. */
export interface PostmanMessageDetail extends PostmanMessage {
  bodyHtml?: string;
  bodyText?: string;
}

/** An outgoing letter. `inReplyTo` + `threadId` keep replies threaded. */
export interface PostmanDraft {
  accountId: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  bodyHtml: string;
  bodyText: string;
  inReplyTo?: string;
  threadId?: string;
}

/** Per-user app preferences. Small, read on room open, written on change.
 *  Stored at users/{uid}/postman_prefs/settings. */
export interface PostmanPrefs {
  letterSkin: PostmanLetterSkin;
  /** Last account the user was reading, so the room reopens where they left it. */
  lastAccountId?: string;
  /** Dim the chrome while reading and writing. */
  focusMode: boolean;
  updatedAt: number;
}

/* ═══════════════════════════════════════════════════════════════════════════
   CAMPAIGNS — The Post Man's business side.

   Individuals get an inbox; businesses and organisations get broadcast. The
   audience already lives on the platform (followers, Sanctuary backers, club
   members, ticket buyers, customers), so a campaign mails people who genuinely
   opted in rather than a list imported from somewhere else.

   Compliance lives in routes/campaigns.ts and is enforced server-side — these
   types describe what the client is allowed to see, not what it is trusted with.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Who the mail says it is from. Incomplete profiles cannot send — the postal
 *  address is a legal requirement in every marketing email, not a nicety. */
export interface CampaignSender {
  fromName: string;
  replyTo: string;
  postalAddress: string;
  /** What the audience opted into, restated in the footer. */
  listDescription: string;
  updatedAt: string;
}

/** Server's verdict on whether this sender may send yet, and what is missing. */
export interface CampaignSenderReadiness {
  ready: boolean;
  missing: string[];
}

/** Audience sizes, computed server-side from the sender's own list. */
export interface CampaignAudience {
  total: number;
  /** Unsubscribed, bounced or complained — permanently excluded. */
  suppressed: number;
  deliverable: number;
}

/** A send that happened. Kept as the record of what went out, to how many, and
 *  under which sender details — the proof you want if a complaint arrives. */
export interface Campaign {
  id: string;
  ownerId: string;
  subject: string;
  recipientCount: number;
  failedCount: number;
  fromName: string;
  replyTo: string;
  postalAddress: string;
  sentAt: string;
}

/** Someone who must never be mailed again by this sender. */
export interface CampaignSuppression {
  email: string;
  reason: string;
  at: string;
}

/* ═══════════════════════════════════════════════════════════════════════════
   SOURCE MODE — Phase 1.

   Two features share these types: the Source Vault (real client-side encryption,
   Plajah cannot read it) and Protected Threads (operational hardening on chat and
   mail — no AI, no notification previews, EXIF stripped, auto-delete). Spec:
   the "Source Mode — Phase 1" artifact. Deliberately NOT full anonymity; the
   disclosure panel in the UI states the limits.
   ═══════════════════════════════════════════════════════════════════════════ */

/** A way to reach a source, kept inside the encrypted record. */
export interface SourceContact {
  kind: 'signal' | 'phone' | 'email' | 'proton' | 'other';
  value: string;
  note?: string;
}

/** The decryptable body of a vault record. Everything a source's safety depends on. */
export interface SourceRecordInput {
  /** The name used in conversation — the only identity that ever leaves the vault. */
  codename: string;
  /** The real identity. The single most sensitive field on the platform. */
  realName?: string;
  contacts: SourceContact[];
  /** What was agreed — on/off record, embargo, anonymity terms. */
  agreedTerms?: string;
  notes?: string;
  /** Protected chat/mail threads tied to this source, by id. */
  linkedThreadIds: string[];
}

/** A vault record as returned to the UI: the body plus storage timestamps. */
export interface SourceRecord extends SourceRecordInput {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** True when the stored ciphertext failed to decrypt (wrong key / tampering). */
  corrupt?: boolean;
}

/** Lock/unlock state broadcast by sourceVaultService. */
export interface VaultState {
  unlocked: boolean;
  /** Whether a vault has been set up, or 'unknown' before the first check. */
  exists: boolean | 'unknown';
}

/** Per-thread protection settings. Stored on chat_rooms/{id}. */
export interface ProtectedThreadConfig {
  protected: boolean;
  /** Auto-delete window in days, or null to keep until manually removed. */
  retentionDays: number | null;
}

// ── Tela — the unified document canvas (P0) ──────────────────────────────────
// CRDT-friendly by construction: every frame / device / block / cell has a
// stable id, ordering lives in arrays of ids, and all mutations are ops-shaped
// (see components/tela/TelaView.tsx applyTelaOp) so multiplayer later is not a
// rewrite. Content lives OPFS-first (services/telaStore.ts); Firestore holds a
// small per-doc manifest for listing/sync only.

export type TelaFrameKind = 'PAPER' | 'SCREEN' | 'BOARD';

export type TelaFramePreset =
  | 'LETTER' | 'A4' | 'BOOKLET'            // paper
  | 'SIGNAGE_1080x1920' | 'PHONE' | 'SQUARE' // screens
  | 'FREE'                                  // freeform boards
  | (string & {});

/** A bounded region on the canvas — what you print, present, publish. */
export interface TelaFrame {
  id: string;
  kind: TelaFrameKind;
  preset: TelaFramePreset;
  /** Canvas-space position + natural size in CSS px (96dpi ⇒ 816px = 8.5in). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Ordered devices hosted by this frame (ids into TelaDoc.devices). */
  deviceIds: string[];
  /** Optional user label shown in the frame chrome. */
  label?: string;
  /** Page setup is independent of the board and exports with this frame. */
  orientation?: 'PORTRAIT' | 'LANDSCAPE';
  /** Comic Book page flag & undoable comic document snapshot when this frame is a comic book page. */
  isComicPage?: boolean;
  comicPageSnapshot?: unknown;
}

export type TelaBlockKind = 'h1' | 'h2' | 'p' | 'li' | 'ol' | 'quote';

/** Creative-writing meaning is data, not just formatting. */
export type TelaTextSemanticKind = 'LYRIC' | 'POETRY' | 'NOTE' | 'JOURNAL' | 'QUOTE';

export interface TelaSemanticSpan {
  id: string;
  kind: TelaTextSemanticKind;
  startOffset: number;
  endOffset: number;
  text: string;
  label?: string;
  createdAt: number;
}

/**
 * A Tela component can be the editor for a record owned by another Plajah
 * surface. The adapter hydrates from the source and writes changes back.
 */
export interface TelaDomainBinding {
  /** LOREA + SCRIPT: a Writer bound to Lorea's screenwriter (Firestore scripts/{recordId}); see services/script/screenplay.ts. */
  /** PLAN: a Plajah Plan project's document — its brief (Writer) and its tasks (Base); see services/plan/telaProject.ts. */
  provider: 'MELOS' | 'NOTEBOOK' | 'PLAJAH' | 'LOREA' | 'PLAN';
  entity: 'SONG' | 'TRACKLIST' | 'NOTEBOOK' | 'JOURNAL' | 'PROFILE_NOTES' | 'SCRIPT' | 'PLAN_BRIEF' | 'PLAN_TASKS';
  direction: 'BIDIRECTIONAL';
  productionId?: string;
  recordId?: string;
  storageKey?: string;
  field?: string;
  label?: string;
  /** Sensitive components are scrambled before the Tela bundle is stored, and stay out of shared sessions. Not real encryption: see telaStore. */
  encryptedAtRest?: boolean;
}

/** One Writer block. `text` is inline HTML (only strong/em/br/code survive). */
export interface TelaBlock {
  id: string;
  kind: TelaBlockKind;
  text: string;
  /** Optional per-line alignment override inside rich text boxes / Writer. */
  align?: 'left' | 'center' | 'right' | 'justify';
  /** Assignment authoring semantics captured from a Writer text selection. */
  assignmentRole?: 'QUESTION' | 'INSTRUCTION';
  assignmentFieldId?: string;
  assignmentSourceText?: string;
  /** Whole-block meaning plus exact highlighted semantic ranges. */
  textRole?: TelaTextSemanticKind;
  semanticLabel?: string;
  semanticSpans?: TelaSemanticSpan[];
  /** Stable source identity for round-tripping structured lyric sections. */
  domainBlockId?: string;
  domainBlockKind?: string;
  domainBlockLocked?: boolean;
  /** Lesson presentation roles: the Academia lesson presenter reads these; other surfaces treat the block as plain text. */
  lesson?: { role: 'lede' | 'body' | 'callout' | 'list'; bullet?: string; item?: number; variant?: string; label?: string; emphasised?: boolean; section?: number; sourceIndex?: number };
}

export interface TelaWriterDevice {
  id: string;
  type: 'WRITER';
  blocks: TelaBlock[];
  mode?: 'DOCUMENT' | 'SONGWRITING' | 'POETRY' | 'NOTES' | 'JOURNAL';
  domainBinding?: TelaDomainBinding;
  /** Rich text story (text engine). When present it is the source of truth and `blocks` is derived from it. See docs/tela/WRITER.md. */
  story?: import('./services/text/model').TextStory;
  /** Document parts beside the story: sections + page setup, styles, notes, comments, media, floats, review settings. */
  document?: import('./services/text/document/types').WriterDocumentParts;
}

/** Cells keyed by A1-style refs; raw strings ('=A1+B2' formulas included). */
export interface TelaGridDevice {
  id: string;
  type: 'GRID';
  rows: number;
  cols: number;
  cells: Record<string, string>;
  /** Full multi-sheet workbook (sheet engine). When present it is the source of truth; `cells` is the legacy view. */
  workbook?: import('./services/tela/sheet/model').Workbook;
}

// ── Base (database) device — typed fields + rows (P1) ────────────────────────

/** SIGNATURE / INITIALS hold an encoded drawn or typed mark (services/tela/share/shareModes encodeSignature). */
export type TelaFieldType = 'TEXT' | 'NUMBER' | 'SELECT' | 'CHECKBOX' | 'DATE' | 'SIGNATURE' | 'INITIALS';

/** The student-facing response surface for an assignment question. */
export type TelaResponseType =
  | 'SHORT_TEXT' | 'LONG_TEXT' | 'NUMBER'
  | 'MULTIPLE_CHOICE' | 'TRUE_FALSE'
  | 'ATTACHMENT' | 'AUDIO' | 'VIDEO' | 'LINK';

export type TelaAssignmentAudienceRole = 'STUDENT' | 'TEACHER' | 'PARENT';

export interface TelaAssignmentSourceRef {
  deviceId: string;
  blockId?: string;
  objectId?: string;
  /** The exact highlighted phrase retained even if the source is edited later. */
  selectedText?: string;
  startOffset?: number;
  endOffset?: number;
}

/** Durable interactive properties attached to one answer field. */
export interface TelaQuestionProperties {
  kind: 'QUESTION';
  prompt: string;
  responseType: TelaResponseType;
  required: boolean;
  points: number;
  source?: TelaAssignmentSourceRef;
  correctAnswer?: string;
  acceptedAnswers?: string[];
  tolerance?: number;
  options?: string[];
  /** Progressive coaching only; students never receive the answer key through this property. */
  hints?: string[];
  standards?: string[];
  rubricTarget?: string;
  allowedFileTypes?: string[];
  /** Tela enforces 60 seconds for native audio/video capture. */
  maxRecordingSeconds?: number;
  longerVideoPolicy?: 'LINK_ONLY';
  externalVideoProviders?: string[];
  gradingVisibility?: TelaAssignmentAudienceRole[];
}

export interface TelaFieldGrade {
  fieldId: string;
  status: 'CORRECT' | 'INCORRECT' | 'MANUAL_REVIEW' | 'UNANSWERED';
  earned: number;
  possible: number;
  /** Safe for students: coaching without exposing the answer key. */
  studentTip?: string;
  /** Teacher/parent-only explanation. */
  evaluatorNote?: string;
}

export interface TelaSubmissionGrade {
  earned: number;
  possible: number;
  percent: number;
  needsManualReview: boolean;
  fields: TelaFieldGrade[];
  evaluatedAt: number;
}

export type TelaAssignmentAuditStatus = 'ASSIGNED' | 'OPENED' | 'SUBMITTED' | 'TURNED_IN';

/** Durable authorship/timing evidence stored beside each assignment response. */
export interface TelaAssignmentSubmissionAudit {
  studentId: string;
  studentName: string;
  status: TelaAssignmentAuditStatus;
  assignedAt?: number;
  openedAt: number;
  submittedAt?: number;
  turnedInAt?: number;
  durationMs?: number;
}

export interface TelaAssignmentQualityFeedback {
  id: string;
  actorId?: string;
  actorName?: string;
  role: TelaAssignmentAudienceRole | 'AUTHOR';
  rating: number;
  comment?: string;
  category?: 'ACCURACY' | 'LAYOUT' | 'USABILITY' | 'ACCESSIBILITY' | 'OTHER';
  createdAt: number;
}

export interface TelaAssignmentQualityEvent {
  id: string;
  kind: 'CRASH' | 'RENDER_FAILURE' | 'SCAN_FAILURE' | 'FORMAT_FAILURE' | 'SUBMISSION_FAILURE' | 'USER_REPORT';
  severity: 'INFO' | 'WARNING' | 'ERROR' | 'FATAL';
  message: string;
  source?: string;
  createdAt: number;
}

export interface TelaAssignmentQualitySummary {
  events: TelaAssignmentQualityEvent[];
  feedback: TelaAssignmentQualityFeedback[];
  updatedAt: number;
}

/** One typed column in a Base. */
export interface TelaField {
  id: string;
  name: string;
  type: TelaFieldType;
  /** SELECT choices (ignored by other types). */
  options?: string[];
  /** Worksheet semantics: printed content is never mistaken for student input. */
  semanticRole?: 'RESPONSE' | 'PRINTED_CONTENT' | 'TEACHER_KEY';
  /** Normalized position on the source page, 0..100. */
  layout?: { x: number; y: number; w: number; h: number; pageId?: string };
  validation?: {
    mode: 'EXACT' | 'NUMERIC_TOLERANCE' | 'CHOICE' | 'MATH_EXPRESSION' | 'MANUAL';
    expected?: string;
    tolerance?: number;
    /** Tela/Grid-compatible formula used for live checking when present. */
    formula?: string;
  };
  /** Present when the Base field is an interactive assignment answer. */
  interaction?: TelaQuestionProperties;
  /** Field name in a bidirectionally bound source record. */
  domainField?: string;
}

/** One Base record: field id → cell value (all stringly-typed; CHECKBOX = '1'|''). */
export interface TelaRow {
  id: string;
  values: Record<string, string>;
  /**
   * When present, this row was produced by a binding and is re-synced (replaced)
   * whenever the source changes. Manual rows never carry this tag, so they are
   * never touched by derivation.
   */
  derivedFromBindingId?: string;
  /** Role-aware evaluation produced when an assignment Form is submitted. */
  grading?: TelaSubmissionGrade;
  /** Who submitted, when they opened, and when the platform accepted the turn-in. */
  submissionAudit?: TelaAssignmentSubmissionAudit;
}

/** Database device — the system of record other devices bind to. P1 view = table. */
export interface TelaBaseDevice {
  id: string;
  type: 'BASE';
  name?: string;
  fields: TelaField[];
  rows: TelaRow[];
  domainBinding?: TelaDomainBinding;
}

export type TelaNoteKind = 'NOTE' | 'JOURNAL' | 'LYRIC_IDEA' | 'POEM' | 'OBSERVATION' | 'RESEARCH';

export interface TelaNoteEntry {
  id: string;
  kind: TelaNoteKind;
  title: string;
  blocks: TelaBlock[];
  tags: string[];
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  privacy?: 'PRIVATE' | 'SHARED';
  domainRecordId?: string;
}

/** The common note/journal surface used across Plajah. */
export interface TelaNotesDevice {
  id: string;
  type: 'NOTES';
  name?: string;
  entries: TelaNoteEntry[];
  activeEntryId?: string;
  defaultKind?: TelaNoteKind;
  domainBinding?: TelaDomainBinding;
}

/** Input surface writing into a Base (in the same doc, by device id). */
export interface TelaFormDevice {
  id: string;
  type: 'FORM';
  baseDeviceId?: string;
  title?: string;
  /** Positioned overlays retain page fidelity; FLOW is the accessible reflow posture. */
  presentation?: 'POSITIONED' | 'FLOW';
  pageDeviceId?: string;
  assignment?: {
    enabled: true;
    assignmentId?: string;
    createdAt?: number;
    previewRole?: TelaAssignmentAudienceRole;
    showStudentTips?: boolean;
    maxRecordedVideoSeconds: number;
    longerVideoPolicy: 'LINK_ONLY';
    externalVideoProviders: string[];
    /** Assignment-scoped quality record; never mixed into student answer values. */
    quality?: TelaAssignmentQualitySummary;
  };
}

// ── Vector device — SVG objects, resolution-independent (P2) ─────────────────
// Rendered as SVG so every object (and TEXT via <text>) stays razor-sharp at any
// zoom — this satisfies the sharp-text mandate for DOM/SVG postures. The WGSL /
// Slug analytic-curve text engine (spec §04) is a LATER dedicated push; SVG text
// delivers sharp-at-zoom today.

export type TelaVectorObjectKind = 'RECT' | 'ELLIPSE' | 'LINE' | 'PATH' | 'TEXT' | 'IMAGE' | 'LOTTIE' | 'MOTION_TEMPLATE' | 'VISUALIZER';

// ── Lottie — native animation objects (kind 'LOTTIE') ────────────────────────
// A Lottie (.json) or dotLottie (.lottie) animation placed on a vector artboard
// like any other box object (x/y/w/h, rotation, opacity, blend, shadow). The
// runtime + deterministic seek live in services/tela/telaLottie.ts so Fabula,
// presentations, Ambo and the broadcast titler can composite the same motion.

/** Where the animation bytes live. Resolution order: inlineJson → assetId → url. */
export interface TelaLottieSource {
  format: 'json' | 'dotlottie';
  /** Small Lottie JSON embedded in the doc (≤ ~200 KB) — travels with every copy. */
  inlineJson?: string;
  /** Local Tela asset store id (OPFS → localStorage), see services/tela/telaAssetStore. */
  assetId?: string;
  /** Durable URL (Storage download URL / remote URL). */
  url?: string;
  /** Present when uploaded to Storage (users/{uid}/tela/…). */
  storagePath?: string;
  /** Guest object: URL with no local/durable copy — gone on reload. */
  sessionOnly?: boolean;
  name?: string;
  bytes?: number;
}

export type TelaLottieDirection = 'forward' | 'reverse' | 'bounce' | 'reverse-bounce';

export interface TelaLottieSpec {
  source: TelaLottieSource;
  /** Composition size from the file (w/h) — the aspect the fit is computed against. */
  intrinsicWidth: number;
  intrinsicHeight: number;
  /** Cached metadata (filled on import; refreshed when the player loads). */
  frameRate?: number;
  totalFrames?: number;
  markers?: string[];
  themes?: string[];
  /** Slot ids found in the animation, with their kind (for editable titles/colours). */
  slotInfo?: Array<{ id: string; kind: 'color' | 'text' | 'scalar' | 'vector' | 'image' | 'unknown'; default?: unknown }>;
  autoplay: boolean;
  loop: boolean;
  /** Playback rate multiplier (1 = authored speed). */
  speed: number;
  direction: TelaLottieDirection;
  /** Play only part of the animation. `unit` decides how start/end are read. */
  segment?: { start: number; end: number; unit: 'frame' | 'second' };
  /** Named marker to play instead of a segment (dotLottie / Lottie markers). */
  marker?: string;
  /** Seconds on the frame/document timeline before playback starts (frame holds at segment start). */
  startOffset?: number;
  /** Frame shown for thumbnails, print, reduced motion and before playback. */
  posterFrame?: number;
  /** Cached poster raster (data URL, ≤ 360px long side) for static renders. */
  posterSrc?: string;
  fit: 'contain' | 'cover' | 'fill';
  /** dotLottie theme id (manifest.themes). */
  themeId?: string;
  /** Lottie slot overrides keyed by slot id — the raw `{ p: { a, k } }` slot payloads. */
  slots?: Record<string, unknown>;
}

// ── Motion templates — code-driven animated graphics (kind 'MOTION_TEMPLATE') ──
// "Both": the designer stays CODE (Ambo slide templates / scripture looks in
// services/ambo), and a Tela object READS that code by reference — template id,
// theme, field values and overrides — while the Tela doc owns the timing
// (entrance at startOffset, hold, exit, loop). One pure renderer
// (services/tela/telaMotionTemplate.ts → renderMotionTemplateAt) draws any frame
// deterministically for Tela, Fabula title clips, exports and the titler.

export interface TelaMotionTemplateTiming {
  /** Seconds after the object appears (or the clip starts) before the entrance begins. */
  startOffset?: number;
  /** Entrance length (default: the theme's / transition's own). */
  enterSec?: number;
  /** Hold length; omitted = hold until cleared (or 4 s when looping). */
  holdSec?: number;
  /** Exit length (default: the theme's / transition's own). */
  exitSec?: number;
  /** Replay enter → hold → exit forever. */
  loop?: boolean;
  /** Empty gap between loop cycles (default 0.6 s). */
  gapSec?: number;
}

/** A live visualizer placed on a page. `value` is a platform visualizer value: a generator / Flux mode
 *  ("FLUX_CANVAS_EMBER_BARK"), "SHADER:<name>" or "MILKDROP:<preset>" — the same values Stage stores. */
export interface TelaVisualizerSpec {
  value: string;
  name?: string;
  /** Shader source, kept so a shader placed from the library renders even if its catalog name changes. */
  shaderSrc?: string;
  /** What it reacts to: whatever plays on the Plajah player, the microphone, or nothing (idle motion). */
  audio?: 'player' | 'mic' | 'none';
  /** Pace multiplier (1 = normal). */
  speed?: number;
  /** Flux Canvas: pattern morph and the beat-locked director (default on). */
  morph?: boolean;
  director?: boolean;
  /** Still frame (data URL) for print / PDF / image export and static previews. */
  posterSrc?: string;
}

/** Pixels / Fabula effects on an image: a chain of effect steps (a single effect or a Look), an overall amount. */
export interface TelaPixelsFx {
  steps: { effectId: string; params?: number[]; mix?: number }[];
  /** 0..1 blend of the effect over the original. */
  amount: number;
  name?: string;
  /** Animate the effect live (and react to the Plajah player) wherever the document plays. */
  live?: boolean;
  /** The filtered picture (data URL), used by every static path: thumbnails, print, PDF, export. */
  filteredSrc?: string;
}

export interface TelaMotionTemplateSpec {
  kind: 'slide' | 'scripture';
  /** Slide: Ambo slide-template id (services/ambo/slideTemplates/registry). */
  templateId?: string;
  /** Scripture: scripture layout id (services/ambo/scriptureLayouts). */
  layoutId?: string;
  /** Slide: theme id (one of the platform slide themes). */
  theme?: string;
  /** Slide: field values (missing keys fall back to the template defaults). Scripture: text / reference / translation / copyright. */
  fields?: Record<string, string>;
  /** Slide: ThemeOverrides from a saved template (palette, motion, faces). */
  overrides?: Record<string, unknown>;
  /** Scripture: accent colour. */
  accent?: string;
  /** Scripture: entrance/exit transition id. */
  transition?: string;
  timing: TelaMotionTemplateTiming;
  /** Provenance when inserted from a saved/shared/community template (templateLibrary id). */
  savedTemplateId?: string;
  name?: string;
  /** Cached poster raster (data URL, ≤ 360px long side) for thumbnails, print and static exports. */
  posterSrc?: string;
}

export interface TelaVectorNode {
  id: string;
  x: number;
  y: number;
  /** Absolute cubic Bezier handles in the path's source coordinate system. */
  inX?: number;
  inY?: number;
  outX?: number;
  outY?: number;
  smooth?: boolean;
}

export interface TelaShadow { x: number; y: number; blur: number; color: string; }
export interface TelaGradientStop { offset: number; color: string; opacity?: number; }
export interface TelaGradientPaint {
  kind: 'LINEAR' | 'RADIAL';
  angle?: number;
  stops: TelaGradientStop[];
}

/** One vector object. Box kinds use x/y/w/h; LINE/PATH use `points` (flat pairs). */
export interface TelaVectorObject {
  id: string;
  kind: TelaVectorObjectKind;
  /** Bounding box in artboard px (RECT / ELLIPSE / TEXT origin box). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** LINE = [x1,y1,x2,y2]; PATH = flat polyline [x0,y0,x1,y1,…] in artboard px. */
  points?: number[];
  fill: string;        // css color or 'none'
  gradient?: TelaGradientPaint;
  /** A live visual (visualizer, Chora visual, live video, 3D avatar) painting the shape:
   *  fill / texture / mask / gradient-map (gradient-map uses `gradient`). RECT and ELLIPSE. */
  visualFill?: import('./services/visualFill/visualFill').VisualPaint;
  stroke: string;      // css color or 'none'
  strokeWidth: number;
  rotation: number;    // degrees, about the object's own centre
  opacity: number;     // 0..1
  // ── TEXT-only ──
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number;
  // ── Typography controls (template engine) ──
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  /** Tracking as a fraction of the font size (0.12 = 12%). */
  letterSpacing?: number;
  /** Leading as a multiple of the font size (default 1.22). */
  lineHeight?: number;
  textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  /** Word-wrap the text inside the object's width (explicit \n still breaks). */
  wrap?: boolean;
  /** Rich structured paragraphs inside a text box (headings, body, lists, quotes). */
  blocks?: TelaBlock[];
  /**
   * TEXT: what kind of text layer this is. LAYER = a page-sized, transparent sheet of
   * text lifted off the page (born when you type with the Type tool; text flows inside
   * the page margins and empty sheet area clicks through). BOX = a framed text box you
   * size and place. Unset = legacy / template text.
   */
  textRole?: 'LAYER' | 'BOX';
  /** Card background fill behind the text box (hex, rgba or css color). */
  backgroundColor?: string;
  /** Internal padding in px (default 0 or 12 for cards). */
  padding?: number;
  /** Multi-column typography layout inside the box (1, 2, or 3). */
  columns?: number;
  // ── Advanced Typography & Text Art Engine ──
  /** 3D Extrusion depth in px (0 = 2D, e.g. 8-40px). */
  extrusion3D?: number;
  /** 3D perspective pitch tilt (-45 to 45 deg). */
  tiltX?: number;
  /** 3D perspective yaw tilt (-45 to 45 deg). */
  tiltY?: number;
  /** 3D PBR Material preset. */
  material3D?: 'OBSIDIAN' | 'CHROME_LIQUID' | 'GOLD_BRASS' | 'CRYSTAL_GLASS' | 'NEON_CYAN' | 'NEON_MAGENTA' | 'HOLOGRAPHIC' | 'BAUHAUS_CLAY';
  /** Text mask clipping mode. */
  textMask?: 'NONE' | 'IMAGE' | 'GRADIENT' | 'KNOCKOUT';
  /** Image URL or asset path used for text clipping mask. */
  textMaskUrl?: string;
  /** Kinetic & Sacred Geometry shape confinement (Calligram / Wave / Spiral / Helix). */
  textArrayShape?: 'NONE' | 'CIRCLE' | 'HEART' | 'STAR' | 'DIAMOND' | 'CLOUD' | 'WAVE' | 'SPIRAL' | 'DNA_HELIX';
  /** Firefly-style Generative Text prompt effect. */
  generativeEffect?: {
    prompt: string;
    style: 'JUNGLE_FLORAL' | 'CYBER_CIRCUIT' | 'MOLTEN_MAGMA' | 'GLACIAL_ICE' | 'GOLDEN_FILIGREE' | 'COSMIC_NEBULA' | 'SWEET_CANDY' | 'STEAMPUNK';
    textureUrl?: string;
    intensity?: number;
  };
  /** Letter-level transformer adjustments: scatter, baseline wobble, or custom spacing. */
  letterTransform?: {
    wobble?: number;
    scatter?: number;
    dropCap?: boolean;
    curve?: number;
  };
  // ── Shape finish ──
  /** Corner radius for RECT (px). */
  rx?: number;
  shadow?: TelaShadow;
  blendMode?: TelaBlendMode;
  /** Gaussian blur radius (px). */
  blur?: number;
  strokeDash?: number[];
  /** Template semantics — galleries, Aria and "replace image" affordances read this. */
  templateRole?: 'GROUND' | 'IMAGE_SLOT' | 'HEADLINE' | 'DECK' | 'BODY' | 'CAPTION' | 'LABEL' | 'FOLIO' | 'ORNAMENT' | 'RULE' | 'LOGO' | 'BYLINE' | 'DATELINE' | 'PULLQUOTE' | 'CREDIT' | 'SIDEBAR' | 'HERO' | 'KICKER' | 'FOOTNOTE' | 'PRICE' | 'SKU' | 'SPEC' | 'COVER_TITLE' | 'COVER_LINE' | 'RUNNING_HEAD' | 'AD_SLOT';
  /**
   * When set, a TEXT object renders the plain text of that Writer device live
   * (the binding-graph "text" edge). The object's own `text` is kept as a
   * fallback / caption and is never destroyed by the binding.
   */
  boundWriterDeviceId?: string;
  sourceSegmentId?: string;
  semanticRole?: 'PRINTED_CONTENT' | 'QUESTION' | 'INSTRUCTION' | 'RESPONSE_GUIDE' | 'ARTWORK';
  /** Connects a visible question/answer guide to its Base field. */
  assignmentFieldId?: string;
  /** Selectable crop retained for a semantically detected illustration/diagram. */
  sourceImageSrc?: string;
  /** This device's own copy of the picture (services/tela/telaAssetStore asset id). Drawn first, so it shows offline and
   * signed out; sourceImageSrc is the synced copy other devices use. */
  localMediaKey?: string;
  sourceCrop?: { x: number; y: number; width: number; height: number; sourceWidth: number; sourceHeight: number };
  objectLabel?: string;
  // ── Slide-editor (Ambo) extras — all optional, ignored by other Tela surfaces ──
  /** Image fit inside the box (default cover). */
  imageFit?: 'cover' | 'contain' | 'fill';
  /** Normalised 0-1 crop of the source image shown in the box. */
  imageCrop?: { x: number; y: number; w: number; h: number };
  /** TEXT: underline / strike-through, vertical alignment and shrink-to-fit. */
  underline?: boolean;
  strike?: boolean;
  vAlign?: 'top' | 'middle' | 'bottom';
  autoFit?: boolean;
  /** Editor state: hidden objects are not drawn; locked objects cannot be moved. */
  hidden?: boolean;
  locked?: boolean;
  /** Objects sharing a groupId select and move together. */
  groupId?: string;
  /** Linked layers (Photoshop "Link Layers"): objects sharing a linkId move together but stay separate layers. */
  linkId?: string;
  /** Raw passthrough of an Ambo layer this object stands for (kept verbatim; see services/ambo/telaSlide.ts). */
  amboLayer?: unknown;
  /** Exact SVG outline fallback when no compatible open font can reproduce the glyphs. */
  svgPathData?: string;
  /** Nodes make traced outlines editable instead of leaving them as opaque SVG. */
  pathNodes?: TelaVectorNode[];
  pathClosed?: boolean;
  /** Original path bounds; x/y are the editable Tela placement. */
  pathOriginX?: number;
  pathOriginY?: number;
  pathOriginW?: number;
  pathOriginH?: number;
  /** Vector-engine finish (fill rule, multi-stop/mesh/pattern paint, stroke style, material, clip); see services/tela/geometry. */
  geom?: import('./services/tela/geometry/model').TelaGeomExt;
  /** Studio editor metadata (live source, type story, symbol link, clip mask); art renders without it. See services/tela/studio/model.ts. */
  studio?: import('./services/tela/studio/model').TelaStudioObjectExt;
  fontMatch?: {
    family: string;
    source: 'OPEN_FONT' | 'SYSTEM' | 'GLYPH_OUTLINE' | 'UNKNOWN';
    confidence: number;
    fallbackFamilies?: string[];
  };
  /** Pipeline provenance keeps layout, artwork, OCR and interaction layers inspectable. */
  reconstructionLayer?: 'LAYOUT' | 'ARTWORK' | 'TEXT' | 'INTERACTION';
  detectedLabel?: string;
  detectionConfidence?: number;
  parentRegionId?: string;
  /** LOTTIE-only: the animation source + playback/timing settings. */
  lottie?: TelaLottieSpec;
  /** MOTION_TEMPLATE-only: which code template to draw, its content and the doc-owned timing. */
  motionTemplate?: TelaMotionTemplateSpec;
  /** VISUALIZER-only: a live platform visualizer (Pixels generator, shader, MilkDrop, Flux, Flux Canvas, Typo). */
  visualizer?: TelaVisualizerSpec;
  /** IMAGE-only: Pixels / Fabula effects applied to the picture (baked into `filteredSrc`; optionally live). */
  pixelsFx?: TelaPixelsFx;
}

/** Vector design surface — an artboard of SVG objects (z-order = array order). */
export interface TelaVectorDevice {
  id: string;
  type: 'VECTOR';
  name?: string;
  /** Artboard size in px; objects are positioned within. */
  width: number;
  height: number;
  /** Optional explicit artboard background color; unset / null / 'transparent' displays a transparency checkerboard. */
  backgroundColor?: string | null;
  /** Index 0 = back of the stack, last = front. */
  objects: TelaVectorObject[];
  trace?: {
    sourceDeviceId?: string;
    sourceLayerId?: string;
    preset: 'LINE_ART' | 'LOGO' | 'DETAILED';
    createdAt: number;
    pathCount: number;
    /** Counts are retained so reconstruction quality is visible rather than implied. */
    layoutObjectCount?: number;
    artworkObjectCount?: number;
    textObjectCount?: number;
    interactionObjectCount?: number;
    recognizedRegions?: number;
    understandingSummary?: string;
  };
  /** Selectable raster region produced by semantic document segmentation. */
  sourceImageSrc?: string;
  sourceCrop?: { x: number; y: number; width: number; height: number; sourceWidth: number; sourceHeight: number };
  objectLabel?: string;
  /** Studio document data (swatches, nested groups, symbols, brushes, guides, grid). See services/tela/studio/model.ts. */
  studio?: import('./services/tela/studio/model').TelaStudioDeviceExt;
}

// ── Image device — stacked raster layers + non-destructive adjustments (P2) ──
// Adjustments apply via CSS `filter` and blend via CSS `mix-blend-mode` — honest
// for P2; a GPU/canvas bake is a later push.

export type TelaBlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten'
  | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light'
  | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity';

/** Non-destructive per-layer adjustments (neutral = the defaults below). */
export interface TelaImageAdjust {
  brightness: number; // 1 = neutral
  contrast: number;   // 1 = neutral
  saturate: number;   // 1 = neutral
  exposure: number;   // 0 = neutral (stops-ish, folded into brightness)
  blur: number;       // px, 0 = none
  warmth?: number;    // -100..100
  tint?: number;      // -100..100
  highlights?: number;// -100..100
  shadows?: number;   // -100..100
  vignette?: number;  // 0..100
  grain?: number;     // 0..100
  activeLutId?: string; // id of active cinematic or camera LUT
  lutStrength?: number; // 0..1 (default 1)
  lutCube?: string;    // inline .cube data or cached 3D LUT
}

export interface TelaLayerMask {
  kind: 'LUMA_GRADIENT' | 'ALPHA_IMAGE' | 'SHAPE';
  enabled: boolean;
  invert?: boolean;
  /** Black→white luminance ramp. Black hides, white reveals. */
  angle?: number;
  blackPoint?: number;
  whitePoint?: number;
  midpoint?: number;
  src?: string;
  shape?: 'RECT' | 'ELLIPSE' | 'ROUNDED';
  feather?: number;
}

export interface TelaImageLayerGroup {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blend: TelaBlendMode;
  mask?: TelaLayerMask;
  parentGroupId?: string;
}

export interface TelaImageLayer {
  id: string;
  name?: string;
  /** Firebase Storage download URL, a remote URL, or a guest object: URL. */
  src: string;
  mediaKind?: 'IMAGE' | 'VIDEO' | 'LOTTIE';
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  /** Present when uploaded to Storage (users/{uid}/tela/…) — lets us clean up. */
  storagePath?: string;
  /** Guest object: URLs don't survive a reload — flagged so the UI can say so. */
  sessionOnly?: boolean;
  x: number;
  y: number;
  scale: number;      // 1 = natural
  rotation?: number;  // degrees around the layer centre
  groupId?: string;
  mask?: TelaLayerMask;
  opacity: number;    // 0..1
  blend: TelaBlendMode;
  visible: boolean;
  adjust: TelaImageAdjust;
  /** Optional Photoshop-style non-destructive layer effects (drop shadow, glow, stroke, bevel, overlays). */
  styles?: import('./services/tela/geometry/materials/filters').LayerStyleSpec;
}

/** Raster design surface — a stack of image layers (z-order = array order). */
export interface TelaImageDevice {
  id: string;
  type: 'IMAGE';
  name?: string;
  width: number;
  height: number;
  /** Index 0 = bottom of the stack, last = top. */
  layers: TelaImageLayer[];
  groups?: TelaImageLayerGroup[];
  /** Raster engine document (services/tela/raster). When present it is the source of truth; `layers` is the legacy view. */
  raster?: import('./services/tela/raster/model').RasterDocument;
  /** Image Studio pixel-history position (`<journal epoch>:<cursor>`) paired with `raster` (components/tela/image/historyBridge.ts). */
  rasterRev?: string;
  /** Cached flattened composite for embeds / Fabula / print (components/tela/image/previewCache.ts). Valid while `key` matches the raster. */
  rasterPreview?: TelaImageRasterPreview;
}

/** Flattened raster preview: an OPFS asset (this device) and/or a durable URL (other devices, Post Man recipients). */
export interface TelaImageRasterPreview { key: string; width: number; height: number; assetId?: string; src?: string; at: number }

// ── Chart device — live 2D/3D data visualization (P3) ───────────────────────

export type TelaChartKind =
  | 'BAR' | 'LINE' | 'AREA' | 'DONUT' | 'SCATTER' | 'RADAR'
  | 'WATERFALL' | 'FUNNEL' | 'GAUGE' | 'BAR_3D' | 'SCATTER_3D' | 'SURFACE_3D';

export type TelaChartStyle =
  | 'PLAJAH' | 'SWISS' | 'BAUHAUS' | 'EDITORIAL' | 'NEON' | 'GLASS'
  | 'INK' | 'TOPOGRAPHIC' | 'SPORTS' | 'BROADCAST' | 'MONO' | 'CEREMONIAL'
  | 'CLASSICAL' | 'REBEL' | 'FUTURIST' | 'WORLD_ATLAS' | 'BAROQUE' | 'RADICAL_MINIMAL';

export interface TelaChartSeries {
  id: string;
  name: string;
  /** GRID source: A1 range such as B2:B12. Formula cells are evaluated live. */
  range?: string;
  /** BASE source: field id containing numeric values. */
  fieldId?: string;
  /** INLINE source or durable fallback when a source is detached. */
  values?: number[];
  color?: string;
}

export interface TelaChartDataBinding {
  sourceType: 'INLINE' | 'GRID' | 'BASE';
  sourceDeviceId?: string;
  /** GRID label range (A2:A12). */
  labelRange?: string;
  /** BASE field id used for labels. */
  labelFieldId?: string;
  labels?: string[];
  series: TelaChartSeries[];
}

export interface TelaChartDevice {
  id: string;
  type: 'CHART';
  name?: string;
  title: string;
  subtitle?: string;
  width: number;
  height: number;
  kind: TelaChartKind;
  style: TelaChartStyle;
  binding: TelaChartDataBinding;
  showLegend: boolean;
  showValues: boolean;
  interactive: boolean;
  animation: {
    preset: 'NONE' | 'RISE' | 'DRAW' | 'CASCADE' | 'ORBIT' | 'MORPH';
    durationMs: number;
    staggerMs: number;
    loop?: boolean;
  };
  transition: {
    in: 'NONE' | 'FADE' | 'WIPE' | 'ZOOM' | 'FLIP';
    out: 'NONE' | 'FADE' | 'WIPE' | 'ZOOM' | 'FLIP';
  };
  camera?: { yaw: number; pitch: number; depth: number };
  bio?: TelaBioSimulationRef;
}

export type TelaMediaKind = 'IMAGE' | 'AUDIO' | 'VIDEO' | 'MODEL_3D' | 'PDF' | 'FONT' | 'ARCHIVE' | 'FILE';

/** A portable asset placed on any Tela canvas. The URL is durable for signed-in
 * users and may be session-only for guests (mirroring image-layer behavior). */
export interface TelaMediaDevice {
  id: string;
  type: 'MEDIA';
  kind: TelaMediaKind;
  name: string;
  src: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  storagePath?: string;
  sessionOnly?: boolean;
  /** Set when this model was sculpted in Argilla, so it can be reopened as clay. */
  argillaProjectId?: string;
  /** Set when this is a CAD/BIM model or drawing (services/cad). `src` is the display
   * (GLB for 3D, SVG for a 2D drawing), so surfaces that ignore this still show it. */
  cad?: TelaCadRef;
  /** Set when this is a molecular structure from the Biology Lab (services/bio). */
  bio?: TelaBioStructureRef;
  /** Set when this is a schematic from the Electronics Lab (services/elec). `src` is the SVG sheet. */
  elec?: TelaElecRef;
  /** Set when this is a Themed Show (services/slideshow). Kind is IMAGE and `src` is the cover,
   * so surfaces that ignore this still show a still; Tela plays it live with ShowPlayer. */
  show?: TelaShowRef;
}

/** A Themed Show placed in a Tela document. Only the reference is stored: the show itself lives
 * in the owner's account (creative cloud 'slideshow') and at public-shows/<owner>/<id>/show.json. */
export interface TelaShowRef {
  owner: string;
  id: string;
  title?: string;
  cover?: string;
  /** when the referenced copy was published (ms); a change reloads players */
  publishedAt?: number;
  /** how it opens: the timeline (as rendered) or the interactive live show */
  mode?: 'timeline' | 'interactive';
}

/** A circuit drawn in the Electronics Lab: the editable circuit is kept so the lab can reopen it. */
export interface TelaElecRef {
  name: string;
  /** services/elec Circuit as JSON. */
  circuitSrc: string;
  circuitStoragePath?: string;
  stats: { parts: number; nets: number; errors: number; warnings: number };
}

export interface TelaBioStructureRef {
  kind: 'STRUCTURE';
  /** PDB ID, AlphaFold entry or file name. */
  id: string;
  title: string;
  /** The original PDB/mmCIF text, kept so the lab can reopen it. */
  sourceSrc: string;
  sourceStoragePath?: string;
  sourceName: string;
  /** Required by CC-BY sources (AlphaFold); shown on the item. */
  credit: string;
  licence: string;
  style: string;
  color: string;
  stats: { atoms: number; residues: number; chains: number };
}

/** Set on a CHART made from a Biology Lab simulation: the model and settings that produced it. */
export interface TelaBioSimulationRef {
  kind: 'SIMULATION';
  modelName: string;
  /** SBML of the model with the slider values at the time it was added. */
  sbmlSrc: string;
  sbmlStoragePath?: string;
  tEnd: number;
  method: string;
}

export interface TelaCadRef {
  /** MODEL: 3D part/assembly/building. DRAFT_2D: an AutoCAD-style drawing. */
  role: 'MODEL' | 'DRAFT_2D';
  format: string;
  units: string;
  /** Semantic model (layers, entities, elements, property sets) as JSON. */
  modelSrc: string;
  modelStoragePath?: string;
  /** The original file, kept so nothing is lost when our reading is partial. */
  sourceSrc: string;
  sourceStoragePath?: string;
  sourceName: string;
  stats: { elements: number; meshes: number; triangles: number; layers: number; entities: number; sizeMm: [number, number, number] };
}

/** A typed teaching figure (plate, audio, video, diagram, timeline, graph). Data charts use the native CHART device instead. */
export interface TelaFigureDevice {
  id: string;
  type: 'FIGURE';
  /** The lesson Figure model (components/learn/lesson/figures.ts); kept structural here so types.ts stays dependency-free. */
  figure: any;
  /** Index of the Writer text block this figure follows. */
  after?: number;
}

/** Live maths inside a document: code cells with their answers, charts and simulations (services/compute). */
export interface TelaComputeCell { id: string; kind: 'CODE' | 'NOTE'; text: string; /** Python or R. Without it, Compute's own maths. */ lang?: 'python' | 'r'; /** what it gave when last run, so a page reads and prints without running */ out?: import('./services/compute/run').Output[] }
export interface TelaComputeDevice {
  id: string; type: 'COMPUTE'; name?: string; width: number; height: number; cells: TelaComputeCell[]; ranAt?: number;
  /** Files the cells read, by fingerprint. The files themselves stay with the person. */
  files?: { name: string; size: number; sha256: string }[];
  /** What the last run used, such as { Python: '3.14.2', numpy: '2.4.6' }. */
  versions?: Record<string, string>;
  /** A Museion research project whose live readings the cells can use with data('name'). */
  project?: { id: string; title: string };
}

export type TelaDevice =
  | TelaFigureDevice
  | TelaWriterDevice | TelaGridDevice | TelaBaseDevice | TelaFormDevice
  | TelaVectorDevice | TelaImageDevice | TelaChartDevice | TelaNotesDevice | TelaMediaDevice | TelaComputeDevice;

// ── The binding graph — typed, directional links between devices (P1) ─────────
// A binding is `source device · selector → target device · role`. Edits flow
// downstream live; targets restyle, never restate. Two concrete kinds ship in
// P1: 'items' (Writer list/paragraph lines → Base rows) and 'ref' (Grid formula
// reaching another device, e.g. =Sheet2!A1 / =SUM(Orders.price)).

export type TelaBindingKind = 'items' | 'ref';

export interface TelaBinding {
  id: string;
  kind: TelaBindingKind;
  sourceDeviceId: string;
  /** What part of the source feeds the binding (e.g. 'items' = list/para lines). */
  sourceSelector: string;
  targetDeviceId: string;
  /** The role the data plays in the target (e.g. 'rows'). */
  targetRole: string;
  /** items→base field mapping: which Base field receives the text / the number. */
  mapping?: { text?: string; number?: string };
}

/** One Tela file = one canvas. Content bundle stored in OPFS; manifest synced. */
export interface TelaDoc {
  /** Stored shape version; services/tela/migrate upgrades older files on every load. Absent = 0. */
  schemaVersion?: number;
  /** Present when this doc is an Academia lesson: base lesson id, theme and the order figures sit in. */
  lesson?: { lessonId: string; courseTitle?: string; theme?: string; figures: Array<{ deviceId: string; after: number; caption: string; credit?: string; sourceUrl?: string; alt?: string; layout?: string }> };
  /** Versioned template provenance and media recipes travel with editable copies. */
  templatePreset?: {
    schemaVersion: 1;
    templateId: string;
    status: 'review' | 'available';
    motion?: { duration: number; tracks: Array<{ objectId: string; property: 'rotation' | 'x' | 'y' | 'opacity'; from: number; to: number; delay: number; duration: number; loop?: 'restart' }> };
    audio?: { notes: number[]; tempo: number };
  };
  id: string;
  ownerId: string;
  title: string;
  /** Ordered — index 0 is the frame Page posture opens on. */
  frames: TelaFrame[];
  /** Device store, referenced from frames by id. */
  devices: Record<string, TelaDevice>;
  /** The binding graph (P1). Optional for back-compat with P0 bundles. */
  bindings?: TelaBinding[];
  /** Living layer: behaviours, music scores and narration that make the document's pages interactive in the reader. See services/living/contracts.ts. Export strips it. */
  living?: import('./services/living/contracts').LivingBook;
  /** Self-description of a published picture book, comic, or graphic novel: who wrote it, under what licence, for what ages, and how it was made. */
  publication?: { kind: 'picture-book' | 'comic-book' | 'manga' | 'graphic-novel'; bookId: string; templateId: string; author: string; license: string; licenseId?: string; ageMin: number; ageMax: number; language: string; aiDisclosure: string; pageCount: number };
  /** The works this document cites and the citation style it uses (services/tela/citations). Kept in the document so a shared copy is complete. */
  sources?: { style: string; refs: import('./services/museion/refs').Ref[]; /** a journal's name, for a style from the style library */ styleName?: string; /** a style file someone brought themselves */ styleFile?: string };
  /** Print production spec (trim, bleed, press condition, binding, marks, spots). See services/print. */
  print?: import('./services/print/types').DocPrintSpec;
  /** Periodical issue this doc lays out (services/publication). */
  issue?: { publicationId: string; issueId: string; volume?: number; number: number; date: string };
  /** The organization this document was made for (announcements, Classwork, org templates). Gates sharing it as a public template (services/templates/docTemplateLibrary). */
  orgOrigin?: { orgId: string; orgName?: string };
  /** Accounts that have edited this doc, so the Tela home page can list "Mine" as made or worked on by you (services/tela/recentScope). */
  editedBy?: string[];
  /** What the document is for. 'PRESENTATION' opens ready to present (e.g. a Themed Show doc). */
  docType?: 'PRESENTATION';
  createdAt: number;
  updatedAt: number;
  /** Last structural assignment formatting pass. Source content remains editable. */
  assignmentFormat?: {
    profile: 'PLAJAH_PLUS';
    version: 1;
    appliedAt: number;
    frameId: string;
    confidence: number;
    questionsDetected: number;
    answerFieldsCreated: number;
    objectsAligned: number;
  };
  // ── Versioning (P2b — the platform document layer) ───────────────────────
  /**
   * Published lock state. `true` after a Lock/Publish; an author must Unlock
   * (rights-gated) before editing. Absent on P0/P1 bundles (treated as unlocked).
   */
  locked?: boolean;
  /**
   * The version id most recently published from this doc. `follow-latest`
   * embeds resolve to this snapshot; the LIVE doc keeps mutating past it while
   * unlocked. Absent until the first Lock.
   */
  currentVersionId?: string;
}

/** The lightweight listing/sync record (the only part Firestore sees in P0). */
export interface TelaDocMeta {
  id: string;
  ownerId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Newest published version (P2b) — mirrors TelaDoc.currentVersionId. */
  latestVersionId?: string;
  /** The organization the doc was made for (TelaDoc.orgOrigin, or the shared project's orgId). */
  orgId?: string;
  orgName?: string;
  /** Accounts that have edited it (TelaDoc.editedBy). */
  editedBy?: string[];
  /** Display name of the person who shared it with you; set only on docs other people shared. */
  sharedBy?: string;
}

// ── Versions — immutable published snapshots (P2b) ───────────────────────────
// Lock = publish: the doc bundle is frozen under a new versionId. Embeds that
// follow-latest jump to the newest version; sold/licensed copies PIN to the
// versionId they were bought at and never mutate under the reader. Stored in
// OPFS under /tela/versions/<docId>/<versionId>.json (localStorage fallback);
// content stays on-device exactly like the live bundle.

/** One immutable published snapshot of a doc. */
export interface TelaVersion {
  versionId: string;
  docId: string;
  createdAt: number;
  /** The frozen doc bundle at publish time (JSON-serializable, deep-cloned). */
  bundle: TelaDoc;
  /** Optional human label ("v3", "Spring menu") — informational only. */
  label?: string;
}

/** Lightweight version listing record (no bundle). */
export interface TelaVersionMeta {
  versionId: string;
  docId: string;
  createdAt: number;
  label?: string;
}

/* ═══════════════════════════════════════════════════════════════════════════
   ADVANCE THREAT PROTECTION & CHIEF SECURITY OFFICER (CSO) TYPES
   ═══════════════════════════════════════════════════════════════════════════ */

export type ThreatSeverity = 'SUSPECTED' | 'MALICIOUS_RED';

export type ThreatVector = 
  | 'BOT_SCRAPING'
  | 'CREDENTIAL_STUFFING'
  | 'SQLI_ATTEMPT'
  | 'XSS_ATTEMPT'
  | 'SSRF_ATTEMPT'
  | 'SESSION_HIJACK'
  | 'PRIVILEGE_ESCALATION'
  | 'TOKEN_POISONING'
  | 'CHAT_DIRTY_DOZEN'
  | 'DDOS_BURST'
  | 'IMPOSSIBLE_TRAVEL'
  | 'ANOMALOUS_API_VELOCITY';

export interface SecurityGeoPing {
  id: string;
  lat: number;
  lng: number;
  country: string;
  city: string;
  ip: string;
  severity: ThreatSeverity;
  vector: ThreatVector;
  timestamp: number;
  summary: string;
  targetEndpoint: string;
}

export interface SecurityThreatEvent {
  id: string;
  timestamp: number;
  ip: string;
  userAgent?: string;
  geo: {
    lat: number;
    lng: number;
    country: string;
    city: string;
  };
  severity: ThreatSeverity;
  vector: ThreatVector;
  targetEndpoint: string;
  targetUid?: string;
  targetEmail?: string;
  payloadSnippet?: string;
  riskScore: number; // 0 - 100
  mitigated: boolean;
  mitigationAction?: 'BLOCKED_IP' | 'CHALLENGE_ISSUED' | 'SESSION_TERMINATED' | 'USER_WARNED' | 'LOGGED_MONITOR';
  details: string;
  /** True for events created by the admin "simulate attack" test buttons — never real traffic. */
  simulated?: boolean;
}

export interface SecurityPlatformStats {
  healthScore: number; // 0 - 100 (e.g. 98)
  threatLevel: 'NORMAL' | 'ELEVATED' | 'CRITICAL_RED';
  activeThreatCount: number;
  blockedAttacks24h: number;
  botTrafficPercent: number;
  csoMode: 'CLOUD_GEMINI' | 'LOCAL_PHI4' | 'HYBRID_ACTIVE' | 'SECURITY_COUNCIL';
  lastAssessmentAt: number;
  recentPings: SecurityGeoPing[];
  attackDistribution: { vector: ThreatVector; count: number }[];
  timeline: { time: string; normal: number; suspected: number; malicious: number }[];
  /** Where these numbers come from. 'SIMULATION' = only admin test events; show it as such. */
  dataSource?: 'COUNCIL' | 'SIMULATION' | 'NONE';
  /** Metrics with no real source — the UI renders them as "n/a" instead of a number. */
  unavailableMetrics?: string[];
  metricNotes?: Record<string, string>;
  councilLastRunAt?: number;
}

export interface CsoAssessment {
  id: string;
  timestamp: number;
  csoAgentName: string;
  threatLevel: 'NORMAL' | 'ELEVATED' | 'CRITICAL_RED';
  executiveSummary: string;
  riskScore: number;
  indicatorsOfCompromise: string[];
  recommendedActions: string[];
  activeContainments: string[];
  engineUsed: 'CLOUD_GEMINI' | 'LOCAL_PHI4' | 'SECURITY_HEURISTICS' | 'SECURITY_COUNCIL';
}

export interface UserThreatWarning {
  id: string;
  targetUid: string;
  targetEmail?: string;
  timestamp: number;
  severity: ThreatSeverity;
  detectedVector: ThreatVector;
  originLocation: string;
  originIp: string;
  guidanceMessage: string;
  resolved: boolean;
}

/* ═══════════════════════════════════════════════════════════════════════════
   PLAJAH ELEVATE — MOBILIZATION, MULTI-SHIFT VOLUNTEERING, PEER SPOKES,
   PETITIONS / COVENANTS & NON-SMS REMINDER SYNERGY ENGINE
   ═══════════════════════════════════════════════════════════════════════════ */

/** Non-SMS communication channels for Elevate mobilization reminders and follow-ups. */
export type ElevateReminderChannel =
  | 'IN_APP_PUSH'
  | 'POST_MAN_EMAIL'
  | 'MINISTRY_ROOM_PING'
  | 'CALENDAR_ICS';

/** Interactive quick-action buttons embedded inside Plajah In-App Notifications & Post Man emails. */
export type ElevateReminderQuickAction =
  | 'CONFIRM_SHIFT'
  | 'RELEASE_SEAT_TO_WAITLIST'
  | 'OPEN_CHECKIN_PASS'
  | 'JOIN_MINISTRY_ROOM'
  | 'BRING_A_FRIEND'
  | 'UPLOAD_TO_PHOTO_POOL';

export interface ElevateReminderCadenceConfig {
  enabled: boolean;
  channels: ElevateReminderChannel[];
  /** Send role briefing / orientation packet (Ambo cue sheet, Chora stems, or safety notes) 72h prior. */
  send72hPrepBrief: boolean;
  /** Send 1-tap attendance confirmation 24h prior (releasing a seat auto-promotes the waitlist). */
  send24hConfirmPing: boolean;
  /** Send 1h prior sanctuary geofence / QR check-in pass and live room link. */
  send1hDoorsPass: boolean;
  /** Post-event synergy hooks unique to Plajah. */
  postEventSynergy: {
    sendImpactReceipt: boolean;
    promptCommunityPhotoPool: boolean;
    autoQueueAriaRepurposeBrief: boolean;
    nextStepCta?: 'JOIN_MINISTRY' | 'SIGN_COVENANT' | 'RECURRING_GIVING' | 'HOST_SPOKE';
  };
}

/** Plajah-exclusive "Volunteer-to-Unlock" reward attached to a volunteer shift slot. */
export interface ElevateShiftRewardUnlock {
  plajahPoints: number;
  badgeTitle?: string;
  /** Unlocks a Sanctuary asset (Chora stems, Taleo film pass, Lorea Living Book, or Merch voucher). */
  sanctuaryUnlockKind?: 'CHORA_STEMS' | 'TALEO_SCREENING_PASS' | 'LOREA_LIVING_BOOK' | 'SANCTUARY_BADGE';
  sanctuaryUnlockTitle?: string;
  sanctuaryAssetId?: string;
  /** Credits verified hours toward the member's OraGoal & ChmsPerson Impact Passport. */
  stampOraGoalProvenance?: boolean;
}

export interface ElevateShiftSlot {
  id: string;
  driveId: string;
  orgId: string;
  ministryId?: string;
  campusId?: string;
  roleTitle: string;
  description?: string;
  dateISO: string;          // e.g. '2026-10-25'
  startTime: string;        // e.g. '08:30 AM'
  endTime: string;          // e.g. '11:30 AM'
  durationHours: number;    // e.g. 3
  locationLabel: string;
  capacity: number;
  confirmedCount: number;
  waitlistCount: number;
  checkedInCount: number;
  waitlistEnabled: boolean;
  skillsRequired?: string[];
  rewardUnlock?: ElevateShiftRewardUnlock;
}

export type ElevateShiftSignupStatus =
  | 'CONFIRMED'
  | 'WAITLISTED'
  | 'CHECKED_IN'
  | 'COMPLETED'
  | 'CANCELLED';

export interface ElevateShiftSignup {
  id: string;
  driveId: string;
  slotId: string;
  orgId: string;
  /** Coalition referral attribution when signed up via a co-hosting Elevate partner org. */
  sourceOrgId?: string;
  uid: string;
  userName: string;
  userEmail?: string;
  userAvatar?: string;
  status: ElevateShiftSignupStatus;
  confirmedAttendance24h?: boolean;
  signedUpAt: number;
  promotedFromWaitlistAt?: number;
  checkedInAt?: number;
  completedAt?: number;
  verifiedHours: number;
  checkInMethod?: 'QR_PASS' | 'SANCTUARY_GEOFENCE' | 'LEADER_ROSTER';
  unlockedRewardTitle?: string;
}

export interface ElevateShiftDrive {
  id: string;
  orgId: string;
  ministryId?: string;
  linkedEventId?: string;
  title: string;
  subtitle: string;
  category: 'SUNDAY_SANCTUARY' | 'COMMUNITY_OUTREACH' | 'CULTURAL_DOCENT' | 'RAPID_RELIEF' | 'YOUTH_MENTORSHIP';
  coverUrl?: string;
  coordinatorName: string;
  coordinatorRole?: string;
  slots: ElevateShiftSlot[];
  reminderCadence: ElevateReminderCadenceConfig;
  coalitionPartnerOrgIds?: string[];
  createdAt: number;
  updatedAt: number;
}

/** Petitions, Open Letters, Congregational Covenants & Non-Monetary Action Pledges. */
export type ElevatePetitionKind =
  | 'COVENANT'
  | 'PETITION'
  | 'OPEN_LETTER'
  | 'ACTION_PLEDGE';

export interface ElevatePetitionMilestone {
  id: string;
  targetSignatures: number;
  title: string;
  description: string;
  unlockType: 'SPONSOR_GIVING_MATCH' | 'SANCTUARY_MEDIA_DROP' | 'TELA_DOSSIER_PUBLICATION' | 'CITY_COUNCIL_DELIVERY';
  matchAmountUsd?: number;
  sponsorName?: string;
  unlocked: boolean;
  unlockedAt?: number;
}

export interface ElevatePetitionSignature {
  id: string;
  petitionId: string;
  orgId: string;
  sourceOrgId?: string;
  uid: string;
  signerName: string;
  signerCity?: string;
  signerRoleBadge?: string; // e.g. 'Verified Member · Grace Chapel' | 'Elder' | 'Community Ally'
  comment?: string;
  /** Optional 30s Plajah Voice or Video Testimony attached to the signature. */
  testimonyKind?: 'TEXT' | 'VOICE_30S' | 'VIDEO_30S';
  testimonyMediaUrl?: string;
  testimonyDurationSec?: number;
  pledgedHours?: number;
  isPublic: boolean;
  createdAt: number;
}

export interface ElevatePetitionDrive {
  id: string;
  orgId: string;
  ministryId?: string;
  kind: ElevatePetitionKind;
  title: string;
  summary: string;
  bodyMarkdown: string;
  recipientTarget?: string; // e.g. 'Atlanta Housing Authority & Faith Coalition' or 'Grace Chapel Congregation'
  goalSignatures: number;
  signatureCount: number;
  verifiedMemberCount: number;
  voiceTestimonyCount: number;
  totalPledgedHours: number;
  milestones: ElevatePetitionMilestone[];
  coalitionPartnerOrgIds?: string[];
  telaExportReady?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Distributed Peer-to-Peer Chapter & Spoke Event Hosting (with Plajah Community Screening Licenses). */
export interface ElevateCommunityScreeningLicense {
  assetKind: 'TALEO_FILM' | 'REELLO_LIVE_STREAM' | 'CHORA_WORSHIP_SET' | 'LOREA_LIVING_BOOK';
  assetId: string;
  assetTitle: string;
  licenseCode: string;
  includesAmboSlideDeck: boolean;
  includesDiscussionGuide: boolean;
}

export interface ElevateSpokeHostEvent {
  id: string;
  campaignId: string;
  parentOrgId: string;
  hostUid: string;
  hostName: string;
  hostRoleBadge: string;
  title: string;
  city: string;
  neighborhood: string;
  venueKind: 'HOME_SANCTUARY' | 'CAMPUS_CHAPTER' | 'ALLIED_CHURCH' | 'COMMUNITY_CENTER' | 'VIRTUAL_ROOM';
  dateISO: string;
  timeLabel: string;
  capacity: number;
  rsvpCount: number;
  checkedInCount: number;
  status: 'PENDING_VETTING' | 'APPROVED_LIVE' | 'COMPLETED' | 'DECLINED';
  hostVetted: boolean;
  notes?: string;
  createdAt: number;
}

export interface ElevateSpokeCampaign {
  id: string;
  orgId: string;
  title: string;
  subtitle: string;
  description: string;
  toolkitSummary: string[];
  /** Plajah-exclusive: grant approved peer hosts a license to screen a Taleo film, Reello stream, or Chora set. */
  screeningLicense?: ElevateCommunityScreeningLicense;
  requireHostVetting: boolean;
  spokes: ElevateSpokeHostEvent[];
  createdAt: number;
}

/** External CRM & Coalition Sync Bridge (NGP VAN, EveryAction, Planning Center, NationBuilder, Salesforce). */
export type ElevateExternalCrmProvider =
  | 'PLANNING_CENTER'
  | 'SERVANT_KEEPER'
  | 'NGP_VAN_EVERYACTION'
  | 'NATIONBUILDER'
  | 'SALESFORCE_NONPROFIT';

export interface ElevateCrmSyncProfile {
  id: string;
  orgId: string;
  provider: ElevateExternalCrmProvider;
  label: string;
  direction: 'IMPORT' | 'EXPORT' | 'BIDIRECTIONAL';
  syncPeopleToChms: boolean;
  syncShiftsToAttendance: boolean;
  syncPetitionsToTags: boolean;
  syncGivingToPledges: boolean;
  webhookEndpoint?: string;
  lastSyncedAt?: number;
  lastSyncedRecordCount?: number;
  status: 'CONNECTED' | 'READY_CSV' | 'SYNCING';
}

export interface ElevateImpactPassport {
  uid: string;
  orgId: string;
  verifiedVolunteerHours: number;
  completedShiftsCount: number;
  upcomingShiftsCount: number;
  petitionsSignedCount: number;
  spokesHostedCount: number;
  plajahPointsEarned: number;
  unlockedRewards: string[];
  badges: string[];
}

export type ElevateCampaignJurisdiction =
  | 'GRASSROOTS_MUNICIPAL'
  | 'SCHOOL_BOARD_COUNTY'
  | 'STATE_LEGISLATIVE'
  | 'BALLOT_MEASURE'
  | 'FEDERAL_FEC';

export type ElevateCampaignTaxClassification =
  | '501C3_PUBLIC_CHARITY'
  | '501C4_CIVIC_ACTION'
  | '527_CANDIDATE_COMMITTEE'
  | 'BALLOT_QUESTION_COMMITTEE';

export interface ElevateCampaignDonorAttestation {
  isUsCitizenOrPermanentResident: boolean;
  isPersonalFunds: boolean;
  isNotFederalOrMunicipalContractor: boolean;
  isPersonalCardNotCorporate: boolean;
  isAtLeast18: boolean;
}

export interface ElevateCampaignContributionRecord {
  id: string;
  orgId: string;
  donorFullName: string;
  donorEmail: string;
  streetAddress: string;
  city: string;
  state: string;
  postalCode: string;
  occupation: string;
  employer: string;
  amountUsd: number;
  aggregateCycleToDateUsd: number;
  electionCycle: string;
  attestation: ElevateCampaignDonorAttestation;
  receiptNotice: string;
  createdAt: number;
}

export interface ElevateCivicCampaignComplianceConfig {
  enabled: boolean;
  taxClassification: ElevateCampaignTaxClassification;
  jurisdiction: ElevateCampaignJurisdiction;
  committeeLegalName: string;
  candidateName?: string;
  officeSought?: string;
  treasurerFullName: string;
  committeeRegistrationId?: string;
  authorizedByCandidate: boolean;
  perDonorElectionLimitUsd: number;
  itemizationThresholdUsd: number;
  electionCycleLabel: string;
  /** 26 U.S.C. § 501(c)(3) Johnson Amendment firewall: blocks 501(c)(3) orgs from co-hosting partisan drives */
  johnsonAmendmentFirewallActive: boolean;
  /** 18 U.S.C. § 597 Anti-Vote-Buying guard: rewards allowed only on volunteer labor shifts, never on voting/registration */
  antiVoteBuyingRewardGuardActive: boolean;
  /** 11 CFR § 114.2 Corporate In-Kind Ban: disables corporate sponsor matching grants on partisan candidate petitions */
  blockCorporateInKindMatchActive: boolean;
  /** Statutory AI / Synthetic Media Disclosure on ARIA / Fabula / Reello campaign broadcasts */
  syntheticMediaDisclosureActive: boolean;
  /** Replaces 501(c)(3) tax-deductible receipt language with statutory non-deductible notice */
  taxDeductibleReceiptsDisabled: boolean;
}
