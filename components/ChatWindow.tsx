import { UserAvatar } from './avatar/UserAvatar';
import { ChallengeButton } from './games/social/ChallengeButton';
import { InviteToPartyButton } from './games/together/InviteToPartyButton';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useContextMenu, type MenuNode } from './ui/ContextMenu';
import {
  Send, Mic, Video, Phone, Plus, Image as ImageIcon, Sparkles,
  ChevronLeft, MoreVertical, X, Play, Pause, Layers, Music,
  Check, CheckCheck, User, Download, StopCircle, Reply, Pin,
  Forward, Search, Globe, Smile, Hash, Copy, Trash2, Star,
  Bold, Italic, Link, AtSign, BarChart2, AlertCircle, Volume2,
  Flame, Timer, Camera, Radio, Heart, Palette, Gift, EyeOff, ShieldCheck, ClipboardList, Database, MessagesSquare,
  Paperclip, Pencil, Flag, Ban, BellOff, Bell, FileText, ExternalLink, Headphones, CalendarPlus, ListChecks,
} from 'lucide-react';
import { addTaskToPlan } from './plan/planClient';
import {
  editMessage, deleteMessageForEveryone, uploadChatBlob, uploadChatAttachment, previewForMessage,
  listenMyRoomPrefs, markRoomRead,
} from '../services/chat/chatActions';
import {
  canEditMessage, canForwardMessage, isTombstone, isRoomMuted, muteLabel, formatBytes,
  ATTACHMENT_ACCEPT, MAX_ATTACHMENT_BYTES, type RoomPrefs, type ChatAttachment,
} from '../services/chat/chatCore';
import { blockUser } from '../services/socialSafetyService';
import ReportDialog from './safety/ReportDialog';
import ChatForwardPicker from './chat/ChatForwardPicker';
import ChatNotifyPanel from './chat/ChatNotifyPanel';
import { ChatAttachmentCard, ChatLinkPreviewCard } from './chat/ChatMessageExtras';
import ChatEmbedCard from './chat/ChatEmbedCard';
import { embedForMessage, cleanEmbed } from '../services/chat/chatEmbed';
import { MeetingRecapCard, MeetingRecordingsPanel } from './meetings/MeetingRecapCard';
import { HuddleBanner } from './meetings/Huddle';
import { ScheduleMeetingDialog, MeetingInviteCard } from './meetings/ScheduleMeeting';
import { useCallOptional } from '../contexts/CallContext';
import { motion, AnimatePresence } from 'motion/react';
import { ChatMessage, ChatRoom, UserProfile, CollabProject, Album } from '../types';
import {
  sendMessage, listenToMessages, auth,
  createCollabProject, fetchCollabProjects, fetchUserContent,
  updateTypingStatus, markMessageAsSeen, fetchUserProfiles,
  uploadFile, updateRoomIntimate, updateUserProfile,
} from '../services/backendService';
import { fetchEarlierMessages, listenToTyping, type MessageWindowMeta } from '../services/socialPerf';
import { mergeMessagePages, slideMessageWindow } from '../services/socialPerfCore';
import { encryptText, decryptText } from '../services/cryptoService';
import { markProtectedSurfaceOpen, setThreadProtected } from '../services/protectedThreads';
import { isProbablyImage, stripImageMetadata } from '../services/exifService';
import { Shield } from 'lucide-react';
import GifStickerPicker from './GifStickerPicker';
import VoiceRecorder from './VoiceRecorder';
import WalkieTalkie from './WalkieTalkie';
import ProductionPTT from './film/ProductionPTT';
import ProductionChatContextPanel from './film/ProductionChatContextPanel';
import ProductionEntityCard from './film/ProductionEntityCard';
import ProductionArtifactPicker from './film/ProductionArtifactPicker';
import ChatThreadPanel from './ChatThreadPanel';
import type { ProductionEntityRef } from '../services/productionChatArtifacts';
import CouplesDiaryView from './CouplesDiaryView';
import GameMagic8Ball from './GameMagic8Ball';
import NibblesTutorial from './NibblesTutorial';
import { callItOff } from '../services/intimateGating';
import { playSendChime, playGiftChime, playHeartPop } from '../services/intimateSoundFX';
import {
  doc, updateDoc, arrayUnion, arrayRemove, deleteDoc, collection,
} from 'firebase/firestore';
import { db, storage } from '../services/firebase';
import { ref as storageRef, deleteObject } from 'firebase/storage';
import RichText from '../src/lib/richText';
import ConversationBackground from './chat/ConversationBackground';
import ChatTelaDocument, { SendTelaDocument } from './chat/ChatTelaDocument';
import { TeacherBadge } from './TeacherVerification';

import UserNameLink from './UserNameLink';
// ── Extended ChatMessage with reactions + reply ───────────────────────────────
type ExtendedMessage = ChatMessage & {
  replyToId?: string;
  replyToText?: string;
  replyToSender?: string;
  reactions?: Record<string, string[]>;  // emoji → UIDs
  isPinned?: boolean;
  forwardedFrom?: string;
  burnAfterSeen?: boolean; // arm flag — countdown starts when recipient sees it
  burnAfter?: number;      // epoch ms set by markMessageAsSeen when recipient views
  videoNoteUrl?: string;
  gifUrl?: string;         // GIF (Giphy) attached to the message
  // Intimate "gift" media — wrapped until the recipient opens it, then permanently
  // deletes (doc + Storage object) 60s after opening.
  giftMedia?: boolean;
  giftOpenedAt?: number;
  storagePath?: string;    // so the burn effect can delete the Storage object too
};

// ── Intimate ("couples") mode — shared, per-room romantic theming ──────────────
type IntimateThemeKey = 'ROSE' | 'CANDLELIGHT' | 'MIDNIGHT';
const INTIMATE_THEMES: Record<IntimateThemeKey, {
  label: string; grad: string; accent: string; ownBubble: string; otherBubble: string;
}> = {
  ROSE:        { label: 'Rose',        grad: 'linear-gradient(160deg,#1a0008 0%,#2d0010 50%,#0d0005 100%)', accent: '#ff6b6b', ownBubble: 'rgba(192,57,43,0.85)',  otherBubble: 'rgba(255,107,107,0.12)' },
  CANDLELIGHT: { label: 'Candlelight', grad: 'linear-gradient(160deg,#1a1005 0%,#2b1a08 50%,#0d0800 100%)', accent: '#f0a860', ownBubble: 'rgba(200,120,40,0.85)',  otherBubble: 'rgba(240,168,96,0.12)' },
  MIDNIGHT:    { label: 'Midnight',    grad: 'linear-gradient(160deg,#05061a 0%,#0d1030 50%,#03040d 100%)', accent: '#8ab4ff', ownBubble: 'rgba(70,90,190,0.85)',   otherBubble: 'rgba(138,180,255,0.12)' },
};
const intimateThemeOf = (room: ChatRoom): typeof INTIMATE_THEMES[IntimateThemeKey] =>
  INTIMATE_THEMES[((room as any).intimateTheme as IntimateThemeKey) in INTIMATE_THEMES ? (room as any).intimateTheme : 'ROSE'];

/** Slow-drifting hearts rendered behind the conversation while intimate mode is on. */
const FloatingHearts: React.FC<{ accent: string }> = ({ accent }) => {
  const hearts = [0, 1, 2, 3, 4, 5, 6, 7];
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      <style>{`@keyframes intimateHeartRise{0%{transform:translateY(20px) scale(.6);opacity:0}12%{opacity:.5}70%{opacity:.35}100%{transform:translateY(-110%) scale(1);opacity:0}}`}</style>
      {hearts.map((i) => (
        <Heart
          key={i}
          size={10 + (i % 4) * 6}
          fill={accent}
          stroke="none"
          style={{
            position: 'absolute',
            bottom: '-20px',
            left: `${(i * 12 + 6) % 96}%`,
            opacity: 0,
            animation: `intimateHeartRise ${9 + (i % 5) * 3}s linear ${i * 1.4}s infinite`,
          }}
        />
      ))}
    </div>
  );
};

interface ChatWindowProps {
  room: ChatRoom;
  profiles?: Record<string, UserProfile>;
  currentUserProfile?: UserProfile;
  onBack?: () => void;
  onOpenCollab: (projectId: string) => void;
  onStartVideo?: () => void;
  onStartAudio?: () => void;
  readOnly?: boolean;
}

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏', '💯', '🎯'];
// Stable default: a fresh {} per render re-ran the profile-merge effect forever (CollabDock passes no profiles).
const NO_PROFILES: Record<string, UserProfile> = {};

// ── Voice player ──────────────────────────────────────────────────────────────
const VoicePlayer: React.FC<{ src: string }> = ({ src }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const a = new Audio(src);
    audioRef.current = a;
    a.onloadedmetadata = () => setDuration(a.duration);
    a.ontimeupdate = () => setProgress(a.currentTime / (a.duration || 1));
    a.onended = () => { setPlaying(false); setProgress(0); };
    return () => { a.pause(); a.src = ''; };
  }, [src]);

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <div className="flex items-center gap-3 min-w-[200px]">
      <button onClick={() => {
        if (!audioRef.current) return;
        playing ? audioRef.current.pause() : audioRef.current.play();
        setPlaying(p => !p);
      }} className="w-9 h-9 bg-white/20 hover:bg-white/30 rounded-full flex items-center justify-center shrink-0 transition-all">
        {playing ? <Pause size={13} fill="white" /> : <Play size={13} fill="white" />}
      </button>
      <div className="flex-1 space-y-1">
        <div
          className="h-1.5 rounded-full bg-white/20 cursor-pointer overflow-hidden"
          onClick={e => {
            const r = e.currentTarget.getBoundingClientRect();
            if (audioRef.current) audioRef.current.currentTime = ((e.clientX - r.left) / r.width) * (audioRef.current.duration || 0);
          }}
        >
          <div className="h-full rounded-full bg-white transition-all" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="text-[9px] font-mono opacity-50">{fmt(playing && audioRef.current ? audioRef.current.currentTime : duration)}</span>
      </div>
      <Volume2 size={12} className="opacity-30 shrink-0" />
    </div>
  );
};

// ── Room Avatar (inline helper) ───────────────────────────────────────────────
const RoomHeaderAvatar: React.FC<{ room: ChatRoom; profiles: Record<string, UserProfile> }> = ({ room, profiles }) => {
  const uid = auth.currentUser?.uid;
  if (room.type === 'PRIVATE') {
    const otherId = room.participants.find(id => id !== uid);
    const p = otherId ? profiles[otherId] : null;
    return (
      <div className="w-9 h-9 rounded-xl overflow-hidden border border-white/10 shrink-0">
        {p?.photoURL ? <UserAvatar uid={otherId} src={p.photoURL} alt="" className="w-full h-full object-cover" /> : <div className="w-full h-full bg-white/10 flex items-center justify-center"><User size={14} className="text-white/20" /></div>}
      </div>
    );
  }
  // Song live chat — show cover art
  if (room.id.startsWith('live_chat_') && room.coverUrl) {
    return (
      <div className="w-9 h-9 rounded-xl overflow-hidden border border-orange-500/30 shrink-0 relative">
        <img src={room.coverUrl} alt={room.name} className="w-full h-full object-cover" />
        <div className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 bg-red-500 rounded-full border border-black" />
      </div>
    );
  }
  return (
    <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 shrink-0 flex items-center justify-center">
      <Hash size={16} className="text-white/40" />
    </div>
  );
};

// ── Reaction badge ────────────────────────────────────────────────────────────
const ReactionBadge: React.FC<{
  emoji: string; count: number; hasReacted: boolean;
  onClick: () => void;
}> = ({ emoji, count, hasReacted, onClick }) => (
  <button
    onClick={onClick}
    className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border transition-all ${
      hasReacted ? 'bg-small-orange/20 border-small-orange/40 text-small-orange' : 'bg-white/5 border-white/10 hover:bg-white/10'
    }`}
  >
    <span>{emoji}</span>
    <span className="font-bold text-[9px]">{count}</span>
  </button>
);

// ── Main Component ─────────────────────────────────────────────────────────────
const ChatWindow: React.FC<ChatWindowProps> = ({
  room, profiles: externalProfiles = NO_PROFILES, currentUserProfile, onBack, onOpenCollab, onStartVideo, onStartAudio, readOnly = false,
}) => {
  const [messages, setMessages] = useState<ExtendedMessage[]>([]);
  // Paging: the listener only holds the newest page; "Load earlier" pulls older pages on demand.
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const windowCursorRef = useRef<MessageWindowMeta['cursor']>(null);
  const earlierCursorRef = useRef<MessageWindowMeta['cursor']>(null);
  const messagesRef = useRef<ExtendedMessage[]>([]);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const [liveTypers, setLiveTypers] = useState<string[]>([]);
  const [decryptedMessages, setDecryptedMsgs] = useState<ExtendedMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>(externalProfiles);
  const [collabProjects, setCollabProjects] = useState<CollabProject[]>([]);
  const [showCollabMenu, setShowCollabMenu] = useState(false);
  const [showMediaSelector, setShowMediaSelector] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showGif, setShowGif] = useState(false);
  const [userMedia, setUserMedia] = useState<Album[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const giftNextRef = useRef(false);            // next image send is a wrapped gift
  const [screenGuard, setScreenGuard] = useState(false); // blur the intimate convo when unfocused

  // New UX state
  const [replyTo, setReplyTo] = useState<ExtendedMessage | null>(null);
  const [pinnedMessages, setPinnedMessages] = useState<ExtendedMessage[]>([]);
  const [showPinnedPanel, setShowPinnedPanel] = useState(false);
  const [searchMode, setSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  // Message right-click / long-press menu — the shared design-system primitive.
  const msgMenu = useContextMenu<ExtendedMessage>((m) => {
    const items: MenuNode<ExtendedMessage>[] = [
      { id: 'reply', label: 'Reply', icon: <Reply size={14} />, onSelect: (mm) => { setReplyTo(mm); inputRef.current?.focus(); } },
      { id: 'thread', label: 'Reply in thread', icon: <MessagesSquare size={14} />, onSelect: (mm) => setThreadRoot(mm) },
      { id: 'react', label: 'React', icon: <Smile size={14} />, onSelect: (mm) => setShowEmojiPicker(mm.id) },
      { id: 'copy', label: 'Copy', icon: <Copy size={14} />, onSelect: (mm) => handleCopyText(mm.text) },
      { id: 'pin', label: m.isPinned ? 'Unpin' : 'Pin', icon: <Pin size={14} />, onSelect: (mm) => handlePinMessage(mm.id, !!mm.isPinned) },
    ];
    // Plajah Plan: turn a message into a task linked back to this conversation.
    if (m.text?.trim() && m.type !== 'SYSTEM') items.push({
      id: 'plan', label: 'Add to Plan', icon: <ListChecks size={14} />,
      onSelect: (mm) => {
        const text = String(mm.text || '').trim();
        addTaskToPlan({
          title: text.split(/\r?\n/)[0].slice(0, 200), parse: true,
          notes: `${mm.senderName || 'Someone'} in chat: ${text}`.slice(0, 4000),
          source: { kind: 'chat', id: `${room.id}~${mm.id}`, label: `Chat · ${room.name || 'conversation'}` },
        }).then(() => flash('Added to your plan.')).catch(() => flash('That didn’t reach your plan. Try again.'));
      },
    });
    if (canForwardMessage(m)) items.push({ id: 'forward', label: 'Forward', icon: <Forward size={14} />, onSelect: (mm) => setForwardSource(mm) });
    if (canEditMessage(m, uid)) items.push({ id: 'edit', label: 'Edit', icon: <Pencil size={14} />, onSelect: (mm) => startEdit(mm) });
    if (m.senderId === uid) {
      items.push({ kind: 'separator' }, { id: 'delete', label: 'Delete for everyone', danger: true, icon: <Trash2 size={14} />, onSelect: (mm) => handleDeleteMessage(mm) });
    } else if (uid && m.type !== 'SYSTEM') {
      items.push(
        { kind: 'separator' },
        { id: 'report', label: 'Report message', danger: true, icon: <Flag size={14} />, onSelect: (mm) => setReportTarget(mm) },
        { id: 'block', label: `Block ${m.senderName || 'sender'}`, danger: true, icon: <Ban size={14} />, onSelect: (mm) => handleBlockSender(mm) },
      );
    }
    return items;
  });
  // Edit-in-place: the composer switches to "Editing" and Send saves the change.
  const [editing, setEditing] = useState<ExtendedMessage | null>(null);
  const [forwardSource, setForwardSource] = useState<ExtendedMessage | null>(null);
  const [reportTarget, setReportTarget] = useState<ExtendedMessage | null>(null);
  const [showNotifyPanel, setShowNotifyPanel] = useState(false);
  const [showRecordings, setShowRecordings] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const call = useCallOptional();
  const canMeet = !!call && !readOnly && room.type !== 'PUBLIC_LIVE';
  const startHuddle = () => { try { call?.startHuddle(room); } catch (e: any) { flash(e?.message || 'The huddle could not start.'); } };
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (text: string) => {
    setNotice(text);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 3200);
  };
  const [roomPrefs, setRoomPrefs] = useState<RoomPrefs | null>(null);
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const [attachProgress, setAttachProgress] = useState<number | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState<string | null>(null); // messageId
  const [showFediversePanel, setShowFediversePanel] = useState(false);
  const [fediverseText, setFediverseText] = useState('');
  const [showMembersPanel, setShowMembersPanel] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showWalkie, setShowWalkie] = useState(false);
  const [showProductionPicker, setShowProductionPicker] = useState(false);
  const [threadRoot, setThreadRoot] = useState<ExtendedMessage | null>(null);

  // Burn-after-read (self-destructing) toggle
  const [burnMode, setBurnMode]             = useState(false);
  // Video note recording
  const [showVideoNote, setShowVideoNote]   = useState(false);
  const [videoRecording, setVideoRecording] = useState(false);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const videoStreamRef  = useRef<MediaStream | null>(null);
  const videoRecorderRef = useRef<MediaRecorder | null>(null);
  const videoChunksRef  = useRef<Blob[]>([]);

  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // ── Intimate mode (shared, read from the room doc) ──────────────────────────
  const isIntimate = !!room.isIntimate;
  // Source Mode — Protected Threads. Local state seeded from the room doc so the toggle
  // is responsive even if the parent does not immediately re-supply the room prop.
  const [protectedThread, setProtectedThread] = useState(!!room.protected);
  const [retentionDays, setRetentionDays] = useState<number | null>(room.retentionDays ?? null);
  useEffect(() => { setProtectedThread(!!room.protected); }, [room.id, room.protected]);
  useEffect(() => { setRetentionDays(room.retentionDays ?? null); }, [room.id, room.retentionDays]);
  const intimateTheme = intimateThemeOf(room);
  const intimateBg = room.intimateBackgroundUrl || undefined;
  const petName = room.intimatePetName || undefined;
  const [showIntimatePanel, setShowIntimatePanel] = useState(false);
  const [showDiary, setShowDiary] = useState(false);
  const [show8Ball, setShow8Ball] = useState(false);
  const [petNameDraft, setPetNameDraft] = useState('');
  const [intimateBgBusy, setIntimateBgBusy] = useState(false);
  const intimateBgInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => { setPetNameDraft(room.intimatePetName || ''); }, [room.id, room.intimatePetName]);

  // First-run walkthrough — fires the first time you enter a Nibbles room.
  const [showNibblesTutorial, setShowNibblesTutorial] = useState(false);
  const myUid = auth.currentUser?.uid;
  const tutKey = myUid ? `nibbles_tut_${myUid}` : 'nibbles_tut';
  useEffect(() => {
    if (!isIntimate) return;
    const seen = currentUserProfile?.nibblesTutorialSeen || (typeof localStorage !== 'undefined' && localStorage.getItem(tutKey) === '1');
    if (!seen) setShowNibblesTutorial(true);
  }, [isIntimate, currentUserProfile?.nibblesTutorialSeen, tutKey]);
  const dismissTutorial = () => {
    setShowNibblesTutorial(false);
    try { localStorage.setItem(tutKey, '1'); } catch { /* private mode */ }
    if (myUid) updateUserProfile(myUid, { nibblesTutorialSeen: true }).catch(() => {});
  };

  const handleIntimateBgFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    setIntimateBgBusy(true);
    try {
      const url = await uploadFile(`chat_intimate/${room.id}/bg_${Date.now()}_${file.name.replace(/[^\w.\-]+/g, '_')}`, file);
      await updateRoomIntimate(room.id, { intimateBackgroundUrl: url });
    } catch (err) { console.error('Intimate background upload failed', err); }
    setIntimateBgBusy(false);
  };
  const savePetName = () => updateRoomIntimate(room.id, { intimatePetName: petNameDraft.trim() || null });

  // Merge external profiles
  useEffect(() => {
    setProfiles(prev => ({ ...externalProfiles, ...prev }));
  }, [externalProfiles]);

  // Decrypt messages
  useEffect(() => {
    if (messages.length === 0) { setDecryptedMsgs([]); return; }
    let cancelled = false;
    Promise.all(messages.map(async m => ({
      ...m,
      text: m.text ? await decryptText(m.text, room.id) : m.text,
    }))).then(dec => {
      if (!cancelled) {
        setDecryptedMsgs(dec as ExtendedMessage[]);
        setPinnedMessages(dec.filter(m => (m as ExtendedMessage).isPinned) as ExtendedMessage[]);
      }
    });
    return () => { cancelled = true; };
  }, [messages, room.id]);

  useEffect(() => {
    // New room → drop the previous room's pages/cursors.
    messagesRef.current = [];
    windowCursorRef.current = null;
    earlierCursorRef.current = null;
    setHasEarlier(false);
    setLiveTypers([]);
    const unsubTyping = listenToTyping(room.id, setLiveTypers);
    const unsub = listenToMessages(room.id, (msgs, meta) => {
      // Keep older pages + messages that slid out of the newest-N window on screen.
      const next = slideMessageWindow(messagesRef.current, msgs as ExtendedMessage[], !!meta?.hasMore);
      messagesRef.current = next;
      setMessages(next);
      windowCursorRef.current = meta?.cursor ?? null;
      if (!earlierCursorRef.current) setHasEarlier(!!meta?.hasMore);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      // Only mark-as-seen (and arm burn timers) in PRIVATE DMs — not in PUBLIC_LIVE channels
      if (room.type === 'PRIVATE') {
        const last = msgs[msgs.length - 1];
        if (last && last.senderId !== auth.currentUser?.uid && !last.seenBy?.includes(auth.currentUser?.uid ?? '')) {
          markMessageAsSeen(room.id, last.id);
        }
      }
    });

    fetchUserProfiles(room.participants).then(ps => {
      const m: Record<string, UserProfile> = {};
      ps.forEach(p => { m[p.uid] = p; });
      setProfiles(prev => ({ ...prev, ...m }));
    });
    fetchCollabProjects(room.id).then(setCollabProjects);
    if (auth.currentUser) fetchUserContent(auth.currentUser.uid).then(setUserMedia);

    return () => {
      unsub();
      unsubTyping();
      // Unconditional: the throttle only writes "stopped" if we last said "typing" (the old
      // `if (isTyping)` read a stale closure value and never cleared).
      updateTypingStatus(room.id, false);
    };
  }, [room.id]);

  // Per-room mute + read cursor (users/{uid}/chat_prefs/{roomId}).
  useEffect(() => listenMyRoomPrefs((all) => setRoomPrefs(all[room.id] || null)), [room.id]);
  // Reading the room moves your cursor — only while the window is actually visible.
  useEffect(() => {
    const mark = () => { if (!document.hidden) void markRoomRead(room.id, room.updatedAt); };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [room.id, room.updatedAt, messages.length]);
  // Leaving edit mode when switching rooms.
  useEffect(() => { setEditing(null); setForwardSource(null); setReportTarget(null); }, [room.id]);

  // "Load earlier": one older page, keeping the reader's scroll position anchored.
  const loadEarlier = useCallback(async () => {
    const cursor = earlierCursorRef.current || windowCursorRef.current;
    if (!cursor || loadingEarlier) return;
    setLoadingEarlier(true);
    const el = messagesScrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const prevTop = el?.scrollTop ?? 0;
    try {
      const page = await fetchEarlierMessages<ExtendedMessage>(room.id, cursor);
      earlierCursorRef.current = page.cursor;
      setHasEarlier(page.hasMore);
      const next = mergeMessagePages(page.messages, messagesRef.current);
      messagesRef.current = next;
      setMessages(next);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight + prevTop;
      }));
    } catch (e) {
      console.warn('[ChatWindow] load earlier failed', e);
    } finally {
      setLoadingEarlier(false);
    }
  }, [room.id, loadingEarlier]);

  // Auto-grow the message box with its content (WhatsApp/Telegram style): 1 line → up to ~6,
  // then it scrolls internally. Reset to one line after the message is sent.
  const autosize = (ta: HTMLTextAreaElement | null) => {
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  };
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    autosize(e.target);
    if (!isTyping) setIsTyping(true);
    updateTypingStatus(room.id, true); // throttled to ≤1 write/3s — doubles as the TTL heartbeat
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      setIsTyping(false);
      updateTypingStatus(room.id, false);
    }, 3000);
  };
  // Enter behaviour: on a desktop (fine pointer) Enter sends, Shift+Enter adds a newline.
  // On touch phones Enter inserts a newline (like WhatsApp) and you tap Send.
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && editing) { e.preventDefault(); cancelEdit(); return; }
    // Up arrow in an empty box edits your last message (Slack habit).
    if (e.key === 'ArrowUp' && !inputText && !editing) {
      const mine = [...decryptedMessages].reverse().find(m => canEditMessage(m, uid));
      if (mine) { e.preventDefault(); startEdit(mine); }
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey) return;
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (!coarse) { e.preventDefault(); handleSend(); }
  };

  // Guards against a double-send: a rapid double-click, or Enter-then-click, used to fire
  // sendMessage twice (two Firestore docs → two bubbles) because the input was cleared only
  // AFTER the await. Now we re-entrancy-guard and clear the input BEFORE awaiting.
  const sendingRef = useRef(false);
  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = inputText.trim();
    if (!text && editing) { flash('A message cannot be empty. Delete it instead.'); return; }
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    if (isTyping) { setIsTyping(false); updateTypingStatus(room.id, false); clearTimeout(typingTimeoutRef.current!); }

    if (editing) {
      const target = editing;
      setEditing(null);
      setInputText('');
      if (inputRef.current) inputRef.current.style.height = 'auto';
      try {
        if (text !== (target.text || '').trim()) await editMessage(room.id, target.id, text, target.linkPreview?.url);
      } catch (err: any) {
        setEditing(target);
        setInputText(text);
        flash(err?.message || 'Could not save your edit. Try again.');
      } finally {
        sendingRef.current = false;
      }
      return;
    }

    // Clear the composer immediately so a second submit finds it empty (and the UI feels instant).
    const savedReply = replyTo;
    const wasBurn = burnMode;
    setInputText('');
    if (inputRef.current) inputRef.current.style.height = 'auto'; // collapse back to one line
    setReplyTo(null);
    // Burn is intentional + one-shot: disarm after sending so it NEVER becomes the default
    // that silently destroys every subsequent message.
    if (wasBurn) setBurnMode(false);

    try {
      const encrypted = await encryptText(text, room.id);
      const msgData: any = {
        senderId: auth.currentUser?.uid || '',
        senderName: auth.currentUser?.displayName || 'Anonymous',
        senderPhoto: auth.currentUser?.photoURL || '',
        text: encrypted,
        type: 'TEXT',
      };
      const lower = text.toLowerCase();
      msgData.mentionUids = Object.entries(profiles).filter(([, profile]) => {
        const name = (profile.displayName || '').toLowerCase();
        return name && (lower.includes(`@${name}`) || lower.includes(`@${name.split(' ')[0]}`));
      }).map(([mentionedUid]) => mentionedUid);
      if (savedReply) {
        msgData.replyToId = savedReply.id;
        msgData.replyToText = savedReply.text?.slice(0, 80);
        msgData.replyToSender = savedReply.senderName;
      }
      if (burnMode) {
        msgData.burnAfterSeen = true; // countdown starts when recipient sees it, not now
      }
      const messageId = await sendMessage(room.id, msgData);
      if (isIntimate) playSendChime();
      // Link card after the send so the message never waits on someone else's website.
      if (messageId && !wasBurn && !isIntimate && /https?:\/\//.test(text)) {
        void previewForMessage(room.id, text).then((linkPreview) => {
          if (linkPreview) return updateDoc(doc(db, 'chat_rooms', room.id, 'messages', messageId), { linkPreview });
        }).catch(() => { /* a missing card is fine */ });
      }
    } catch {
      // Restore the text so the user can retry a failed send.
      setInputText(text);
    } finally {
      sendingRef.current = false;
    }
  };

  // Send a GIF (Giphy) — carries a gifUrl the bubble renders inline.
  const sendGif = async (url: string) => {
    setShowGif(false);
    await sendMessage(room.id, {
      senderId: auth.currentUser?.uid || '',
      senderName: auth.currentUser?.displayName || 'Anonymous',
      senderPhoto: auth.currentUser?.photoURL || '',
      text: '',
      gifUrl: url,
      type: 'IMAGE',
      ...(replyTo ? { replyToId: replyTo.id, replyToText: replyTo.text?.slice(0, 80), replyToSender: replyTo.senderName } : {}),
    } as any);
    setReplyTo(null);
  };

  // ── Video note handlers ───────────────────────────────────────────────────────
  const openVideoNote = async () => {
    setShowVideoNote(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      videoStreamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        videoPreviewRef.current.play().catch(() => {});
      }
    } catch {
      setShowVideoNote(false);
    }
  };

  const startVideoRecord = () => {
    if (!videoStreamRef.current) return;
    videoChunksRef.current = [];
    const recorder = new MediaRecorder(videoStreamRef.current);
    recorder.ondataavailable = e => { if (e.data.size > 0) videoChunksRef.current.push(e.data); };
    recorder.onstop = async () => {
      const blob = new Blob(videoChunksRef.current, { type: 'video/webm' });
      closeVideoNote();
      try {
        // Notes live in Storage (not inside the message doc): no 1 MB cap, and a burn deletes the file too.
        const { url, path } = await uploadChatBlob(room.id, 'video', blob, 'video-note.webm');
        await sendMessage(room.id, {
          senderId: auth.currentUser?.uid || '',
          senderName: auth.currentUser?.displayName || 'Anonymous',
          senderPhoto: auth.currentUser?.photoURL || '',
          videoNoteUrl: url,
          storagePath: path,
          type: 'VIDEO_NOTE',
          ...(burnMode ? { burnAfterSeen: true } : {}),
        });
      } catch (err: any) {
        flash(err?.message || 'Your video note did not send. Try again.');
      }
    };
    recorder.start();
    videoRecorderRef.current = recorder;
    setVideoRecording(true);
  };

  const stopVideoRecord = () => {
    videoRecorderRef.current?.stop();
    setVideoRecording(false);
  };

  const closeVideoNote = () => {
    videoStreamRef.current?.getTracks().forEach(t => t.stop());
    videoStreamRef.current = null;
    setShowVideoNote(false);
    setVideoRecording(false);
  };

  // Take a still photo from the live camera preview and send it as an IMAGE.
  const capturePhoto = async () => {
    const v = videoPreviewRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise(res => canvas.toBlob(b => res(b), 'image/jpeg', 0.9));
    if (!blob) return;
    setUploadingImage(true);
    try {
      const path = `chat/${room.id}/images/${Date.now()}_photo.jpg`;
      const url = await uploadFile(path, new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
      if (url) {
        await sendMessage(room.id, {
          senderId: auth.currentUser?.uid || '',
          senderName: auth.currentUser?.displayName || 'Anonymous',
          senderPhoto: auth.currentUser?.photoURL || '',
          imageUrl: url,
          type: 'IMAGE',
        } as any);
      }
    } finally {
      setUploadingImage(false);
      closeVideoNote();
    }
  };

  // ── Capture deterrence (intimate) ─────────────────────────────────────────────
  // Browsers can't block screenshots, but we blur/black-out the whole conversation the
  // moment the tab loses focus or is backgrounded — defeating casual "switch away and
  // capture" and many screen-recorders (which trigger a visibility change). Paired with
  // the per-image identity watermark, leaks are deterred + traceable.
  // Also active for protected threads: a source's messages should black out the moment
  // the tab is backgrounded, exactly as intimate chats do.
  useEffect(() => {
    if (!isIntimate && !protectedThread) { setScreenGuard(false); return; }
    const onVis = () => setScreenGuard(document.hidden);
    const onBlur = () => setScreenGuard(true);
    const onFocus = () => setScreenGuard(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [isIntimate, protectedThread]);

  // While a protected thread is open, suspend the breadcrumb trail so "opened
  // conversation with <name>" cannot survive into a bug report.
  useEffect(() => {
    if (!protectedThread) return;
    markProtectedSurfaceOpen(true);
    return () => markProtectedSurfaceOpen(false);
  }, [protectedThread, room.id]);

  const toggleProtected = async () => {
    const next = !protectedThread;
    // Turning protection ON defaults to a 30-day auto-delete window — the spec's most
    // legally protective control, on by default. Turning it OFF clears retention.
    const nextRetention = next ? (retentionDays ?? 30) : null;
    setProtectedThread(next);
    setRetentionDays(nextRetention);
    try {
      await setThreadProtected(room.id, next, nextRetention);
    } catch {
      setProtectedThread(!next); // revert on failure
      setRetentionDays(room.retentionDays ?? null);
    }
  };

  // Cycle the auto-delete window: 7 → 30 → 90 → Off → 7. Only meaningful while protected.
  const cycleRetention = async () => {
    const order: (number | null)[] = [7, 30, 90, null];
    const idx = order.findIndex((v) => v === retentionDays);
    const next = order[(idx + 1) % order.length];
    setRetentionDays(next);
    try { await setThreadProtected(room.id, true, next); } catch { setRetentionDays(retentionDays); }
  };

  // Retention sweep: in a protected thread, permanently delete messages older than the
  // window (doc + any Storage object), reusing the burn mechanism. Runs on load and
  // whenever the message set changes; a message crossing the line is removed within a tick.
  useEffect(() => {
    if (!protectedThread || !retentionDays) return;
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    decryptedMessages.forEach((m) => {
      const ts = (m as ExtendedMessage).timestamp;
      if (typeof ts === 'number' && ts < cutoff) burnMessage(m as ExtendedMessage);
    });
  }, [protectedThread, retentionDays, decryptedMessages]); // eslint-disable-line react-hooks/exhaustive-deps

  // Permanently remove a burned/gift message — the Firestore doc AND any Storage object.
  const burnMessage = (m: ExtendedMessage) => {
    deleteDoc(doc(db, 'chat_rooms', room.id, 'messages', m.id)).catch(() => {});
    if (m.storagePath) { try { deleteObject(storageRef(storage, m.storagePath)); } catch { /* gone */ } }
  };

  // ── Auto-delete burned messages ───────────────────────────────────────────────
  useEffect(() => {
    const now = Date.now();
    const timers: ReturnType<typeof setTimeout>[] = [];

    decryptedMessages.forEach(m => {
      if (!m.burnAfter) return;
      const msLeft = m.burnAfter - now;
      if (msLeft <= 0) burnMessage(m);                                  // already expired
      else timers.push(setTimeout(() => burnMessage(m), msLeft));       // when countdown hits zero
    });

    return () => timers.forEach(clearTimeout);
  }, [decryptedMessages, room.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSendVoice = async (blob: Blob) => {
    setShowVoiceRecorder(false);
    try {
      const ext = (blob.type || '').includes('mp4') ? 'm4a' : (blob.type || '').includes('ogg') ? 'ogg' : 'webm';
      const { url, path } = await uploadChatBlob(room.id, 'voice', blob, `voice-note.${ext}`);
      await sendMessage(room.id, {
        senderId: auth.currentUser?.uid || '',
        senderName: auth.currentUser?.displayName || 'Anonymous',
        senderPhoto: auth.currentUser?.photoURL || '',
        voiceUrl: url,
        storagePath: path,
        type: 'VOICE',
      });
    } catch (err: any) {
      flash(err?.message || 'Your voice note did not send. Try again.');
    }
  };

  // Any file: images take the photo path (EXIF strip, inline preview); everything else is a file card.
  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (file.size >= MAX_ATTACHMENT_BYTES) { flash(`That file is ${formatBytes(file.size)}. Files can be up to 50 MB.`); return; }
    if (file.type.startsWith('image/')) { await sendImageFile(file, file.name, false); return; }
    setAttachProgress(0);
    try {
      const attachment = await uploadChatAttachment(room.id, file, (p) => setAttachProgress(p));
      await sendMessage(room.id, {
        senderId: auth.currentUser?.uid || '',
        senderName: auth.currentUser?.displayName || 'Anonymous',
        senderPhoto: auth.currentUser?.photoURL || '',
        attachment,
        type: 'TEXT',
        ...(replyTo ? { replyToId: replyTo.id, replyToText: replyTo.text?.slice(0, 80), replyToSender: replyTo.senderName } : {}),
      } as any);
      setReplyTo(null);
    } catch (err: any) {
      flash(err?.message || 'That file did not send. Try again.');
    } finally {
      setAttachProgress(null);
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked: Blob | undefined = e.target.files?.[0];
    const originalName = e.target.files?.[0]?.name || 'photo.jpg';
    const isGift = giftNextRef.current; giftNextRef.current = false;
    if (!picked) return;
    await sendImageFile(picked, originalName, isGift);
  };

  const sendImageFile = async (picked: Blob, originalName: string, isGift: boolean) => {
    let file: Blob = picked;
    setUploadingImage(true);
    try {
      // In a protected thread, strip EXIF/GPS before the bytes ever leave the device —
      // location in a photo is a classic way a source is unmasked. Detect images by magic
      // bytes (not the often-empty MIME type). Fail CLOSED: if it can't be sanitised, abort.
      if (protectedThread && (await isProbablyImage(file))) {
        try {
          file = await stripImageMetadata(file);
        } catch {
          alert('That image could not be stripped of its location data, so it was not sent. Try another photo.');
          return;
        }
      }
      const safeName = protectedThread ? `${Date.now()}.jpg` : originalName;
      const path = `chat/${room.id}/images/${Date.now()}_${safeName}`;
      const url = await uploadFile(path, new File([file], safeName, { type: file.type || 'image/jpeg' }));
      if (url) {
        await sendMessage(room.id, {
          senderId: auth.currentUser?.uid || '',
          senderName: auth.currentUser?.displayName || 'Anonymous',
          senderPhoto: auth.currentUser?.photoURL || '',
          imageUrl: url,
          type: 'IMAGE',
          // Gift media (intimate): wrapped until opened, then vanishes 60s after opening.
          // storagePath lets delete-for-everyone remove the photo itself, not just the message.
          storagePath: path,
          ...(isGift ? { giftMedia: true } : {}),
        } as any);
      }
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  // Recipient opens a gift → reveal it and arm the 60s permadelete (doc + Storage object).
  const openGift = (m: ExtendedMessage) => {
    if (m.giftOpenedAt) return;
    playGiftChime();
    updateDoc(doc(db, 'chat_rooms', room.id, 'messages', m.id), {
      giftOpenedAt: Date.now(),
      burnAfter: Date.now() + 60_000,
    }).catch(() => {});
  };
  const sendGift = () => { giftNextRef.current = true; imageInputRef.current?.click(); };

  // Intimate emotes — tap to send a big romantic emote (rendered large for lone emoji).
  const INTIMATE_EMOTES = ['💗', '😘', '🥰', '😍', '💋', '🌹', '🔥', '💞', '💌', '🫶'];
  const sendEmote = async (emote: string) => {
    playHeartPop();
    await sendMessage(room.id, {
      senderId: auth.currentUser?.uid || '',
      senderName: auth.currentUser?.displayName || 'Anonymous',
      senderPhoto: auth.currentUser?.photoURL || '',
      text: emote,
      type: 'TEXT',
    });
  };

  const handleReact = async (msgId: string, emoji: string) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const msg = decryptedMessages.find(m => m.id === msgId);
    if (!msg) return;
    const current = (msg.reactions?.[emoji] || []) as string[];
    const hasReacted = current.includes(uid);
    const msgRef = doc(db, 'chat_rooms', room.id, 'messages', msgId);
    const field = `reactions.${emoji}`;
    if (hasReacted) {
      await updateDoc(msgRef, { [field]: arrayRemove(uid) });
    } else {
      await updateDoc(msgRef, { [field]: arrayUnion(uid) });
    }
    setShowEmojiPicker(null);
  };

  const handlePinMessage = async (msgId: string, currentPinned: boolean) => {
    const msgRef = doc(db, 'chat_rooms', room.id, 'messages', msgId);
    await updateDoc(msgRef, { isPinned: !currentPinned });
  };

  const handleDeleteMessage = async (msg: ExtendedMessage) => {
    if (!window.confirm('Delete this message for everyone?')) return;
    if (editing?.id === msg.id) { setEditing(null); setInputText(''); }
    try {
      await deleteMessageForEveryone(room.id, msg);
    } catch {
      flash('That message could not be deleted. Try again.');
    }
  };

  const startEdit = (msg: ExtendedMessage) => {
    setReplyTo(null);
    setEditing(msg);
    setInputText(msg.text || '');
    requestAnimationFrame(() => { autosize(inputRef.current); inputRef.current?.focus(); });
  };
  const cancelEdit = () => {
    setEditing(null);
    setInputText('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
  };

  const handleBlockSender = async (msg: ExtendedMessage) => {
    const name = profiles[msg.senderId]?.displayName || msg.senderName || 'this person';
    if (!window.confirm(`Block ${name}? They won't be able to message you, and you won't see their posts.`)) return;
    try {
      await blockUser(msg.senderId);
      flash(`${name} is blocked. You can unblock them from Blocked accounts in Settings.`);
    } catch {
      flash(`Could not block ${name}. Try again.`);
    }
  };

  const handleCopyText = (text?: string) => {
    if (text) navigator.clipboard.writeText(text);
  };

  const handleBroadcastToFediverse = async () => {
    if (!fediverseText.trim()) return;
    try {
      const res = await fetch('/api/fediverse/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${await auth.currentUser?.getIdToken()}`,
        },
        body: JSON.stringify({ text: fediverseText, url: window.location.href }),
      });
      if (res.ok) {
        setFediverseText('');
        setShowFediversePanel(false);
        await sendMessage(room.id, {
          senderId: auth.currentUser?.uid || '',
          senderName: auth.currentUser?.displayName || 'Anonymous',
          senderPhoto: auth.currentUser?.photoURL || '',
          text: await encryptText(`📡 Posted to Fediverse: "${fediverseText}"`, room.id),
          type: 'SYSTEM',
        });
      }
    } catch (err) {
      console.error('Fediverse broadcast failed:', err);
    }
  };

  const handleCreateCollab = async () => {
    const name = prompt('Collaboration board name:');
    if (name) {
      const id = await createCollabProject(name, room.id);
      setCollabProjects(prev => [...prev, { id, name, chatRoomId: room.id, assets: [], links: [], updatedAt: Date.now(), ownerId: auth.currentUser?.uid || '' }]);
      onOpenCollab(id);
    }
  };

  const handleSendMedia = async (media: Album) => {
    await sendMessage(room.id, {
      senderId: auth.currentUser?.uid || '',
      senderName: auth.currentUser?.displayName || 'Anonymous',
      senderPhoto: auth.currentUser?.photoURL || '',
      mediaId: media.id,
      mediaType: 'ALBUM',
      embed: cleanEmbed({ kind: 'ALBUM', id: media.id, title: media.title, subtitle: media.artist, imageUrl: media.coverThumb || media.coverImage }),
      text: await encryptText(`Shared: ${media.title}`, room.id),
      type: 'MEDIA',
    });
    setShowMediaSelector(false);
  };

  const handleSendProductionEntity = async (choice: { reference: ProductionEntityRef; title: string; detail: string }) => {
    await sendMessage(room.id, {
      senderId: auth.currentUser?.uid || '', senderName: auth.currentUser?.displayName || 'Crew', senderPhoto: auth.currentUser?.photoURL || '',
      text: await encryptText(`Shared live production data: ${choice.title}`, room.id), type: 'ACTION', productionEntity: choice.reference,
    });
    setShowProductionPicker(false);
  };

  const uid = auth.currentUser?.uid;
  // Typing now lives in chat_rooms/{id}/meta/typing (liveTypers); room.typingUsers is the legacy fallback field.
  const typingUsers = Array.from(new Set([...(room.typingUsers || []), ...liveTypers])).filter(id => id !== uid);
  const roomName = room.type === 'PRIVATE'
    ? (profiles[room.participants.find(id => id !== uid) ?? '']?.displayName || 'Direct Message')
    : (room.name || (room.type === 'PUBLIC_LIVE' ? 'Live Channel' : 'Group Chat'));
  const walkiePeerUid = room.type === 'PRIVATE' ? room.participants.find(id => id !== uid) : undefined;
  const isProductionRoom = room.workspaceType === 'PRODUCTION' && !!room.productionId && !!room.productionChannelKey;
  // Org workspace channels (workspaceType 'ORGANIZATION') reuse the same governance
  // fields, so #announcements posting stays with org leads with no new plumbing.
  const isOrgRoom = room.workspaceType === 'ORGANIZATION' && !!room.orgId;
  const canPostToRoom = (!isProductionRoom && !isOrgRoom) || room.postingPolicy !== 'PRODUCTION_LEADS' || !!uid && (room.productionLeadUids || []).includes(uid);
  const [showProductionContext, setShowProductionContext] = useState(false);

  const displayedMessages = searchMode && searchQuery
    ? decryptedMessages.filter(m => m.text?.toLowerCase().includes(searchQuery.toLowerCase()))
    : decryptedMessages.filter(message => !message.threadRootId);

  return (
    <div className="relative isolate flex flex-col h-full overflow-hidden bg-black/10">
      {!isIntimate && uid && <ConversationBackground key={`${uid}:${room.id}`} roomId={room.id} userId={uid} />}
      <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageFile} />
      <input ref={attachInputRef} type="file" accept={ATTACHMENT_ACCEPT} className="hidden" onChange={handleAttachFile} />
      {notice && (
        <div role="status" className="absolute left-1/2 -translate-x-1/2 top-16 z-[80] max-w-[90%] px-4 py-2 rounded-full bg-black/90 border border-white/15 text-[11px] text-white shadow-2xl text-center">
          {notice}
        </div>
      )}
      <input ref={intimateBgInputRef} type="file" accept="image/*" className="hidden" onChange={handleIntimateBgFile} />

      {/* ── Capture guard — blacks out the intimate conversation when unfocused/backgrounded ── */}
      {isIntimate && screenGuard && (
        <div className="absolute inset-0 z-[70] flex flex-col items-center justify-center gap-2 text-center px-8"
          style={{ background: 'rgba(6,2,4,0.98)', backdropFilter: 'blur(24px)' }}>
          <EyeOff size={26} style={{ color: intimateTheme.accent }} />
          <p className="text-[11px] font-black uppercase tracking-widest" style={{ color: intimateTheme.accent }}>Hidden while you're away</p>
          <p className="text-[10px] text-white/40 max-w-xs">This intimate conversation is concealed when the window loses focus. Return to it to keep reading.</p>
        </div>
      )}

      {/* ── Intimate backdrop — photo or theme gradient + scrim + ambient hearts ── */}
      {isIntimate && (
        <div className="absolute inset-0 -z-10 pointer-events-none">
          {intimateBg
            ? <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${intimateBg})` }} />
            : <div className="absolute inset-0" style={{ background: intimateTheme.grad }} />}
          {/* readability scrim — darker over a photo than over the gradient */}
          <div className="absolute inset-0" style={{ background: intimateBg ? 'rgba(8,0,4,0.66)' : 'rgba(0,0,0,0.28)' }} />
          <div className="absolute -top-16 -left-16 w-72 h-72 rounded-full blur-[90px]" style={{ background: `${intimateTheme.accent}22` }} />
          <div className="absolute -bottom-16 -right-10 w-64 h-64 rounded-full blur-[80px]" style={{ background: `${intimateTheme.accent}18` }} />
          <FloatingHearts accent={intimateTheme.accent} />
        </div>
      )}

      {/* ── HEADER — song live chat gets a full cover banner ───────── */}
      {room.id.startsWith('live_chat_') && room.coverUrl && (
        <div className="shrink-0 relative h-24 overflow-hidden">
          <img src={room.coverUrl} alt="" className="w-full h-full object-cover opacity-50" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent to-black/80" />
          <div className="absolute bottom-2 left-4 right-4">
            <p className="text-base font-black text-white truncate">{room.name || 'Live Chat'}</p>
            {room.mediaArtist && <p className="text-xs text-orange-400 font-bold">{room.mediaArtist}</p>}
          </div>
        </div>
      )}

      {/* ── HEADER ──────────────────────────────────────────────────── */}
      <div className="shrink-0 px-4 py-3 bg-black/30 backdrop-blur-xl border-b border-white/[0.06] flex items-center gap-3 z-20">
        {onBack && (
          <button onClick={onBack} className="lg:hidden p-2 hover:bg-white/10 rounded-xl transition-all shrink-0">
            <ChevronLeft size={18} />
          </button>
        )}

        <RoomHeaderAvatar room={room} profiles={profiles} />

        <div className="flex-1 min-w-0" onClick={() => room.type === 'GROUP' && setShowMembersPanel(true)} style={{ cursor: room.type === 'GROUP' ? 'pointer' : 'default' }}>
          <h3 className="text-sm font-black uppercase tracking-wider truncate flex items-center gap-1.5">
            {protectedThread && <Shield size={12} className="text-small-orange shrink-0" aria-label="Protected thread" />}
            {roomName}
            {room.type === 'PRIVATE' && <TeacherBadge profile={profiles[room.participants.find(id => id !== auth.currentUser?.uid) || '']} className="shrink-0" />}
          </h3>
          <div className="flex items-center gap-2">
            {typingUsers.length > 0 ? (
              <span className="text-[9px] font-bold text-small-orange">typing…</span>
            ) : (
              <>
                {isIntimate && petName ? (
                  <span className="text-[9px] font-black flex items-center gap-1" style={{ color: intimateTheme.accent }}>
                    <Heart size={9} fill="currentColor" /> {petName}
                  </span>
                ) : (
                  <span className="text-[9px] font-bold text-white/25">
                    {isProductionRoom ? `${room.productionTitle} · ${room.participants.length} crew` : room.type === 'PRIVATE' ? 'Direct Message' : `${room.participants.length} members`}
                  </span>
                )}
                {isRoomMuted(roomPrefs) && (
                  <button onClick={() => setShowNotifyPanel(true)} title={muteLabel(roomPrefs) || 'Muted'}
                    className="flex items-center gap-1 text-[9px] font-bold text-white/35 hover:text-white transition-colors">
                    <BellOff size={9} /> Muted
                  </button>
                )}
                {pinnedMessages.length > 0 && (
                  <button onClick={() => setShowPinnedPanel(p => !p)} className="flex items-center gap-1 text-[9px] font-bold text-amber-400 hover:text-amber-300 transition-colors">
                    <Pin size={9} />
                    {pinnedMessages.length} pinned
                  </button>
                )}
                {!!room.ccGuardianUids?.length && (
                  <span
                    title="A parent/guardian is copied on this conversation for student safety."
                    className="flex items-center gap-1 text-[9px] font-black text-green-400"
                  >
                    <ShieldCheck size={9} /> Parent copied
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isIntimate && (
            <button
              onClick={() => setShowIntimatePanel(p => !p)}
              title="Nibbles settings"
              className="p-2 rounded-xl transition-all"
              style={{ color: showIntimatePanel ? intimateTheme.accent : undefined, background: showIntimatePanel ? `${intimateTheme.accent}22` : undefined }}
            >
              <Heart size={17} fill={showIntimatePanel ? 'currentColor' : 'none'} className={showIntimatePanel ? '' : 'text-white/30 hover:text-white'} />
            </button>
          )}
          <button onClick={() => { setSearchMode(p => !p); }} className={`p-2 rounded-xl transition-all ${searchMode ? 'bg-small-orange/20 text-small-orange' : 'text-white/30 hover:text-white hover:bg-white/5'}`}>
            <Search size={17} />
          </button>
          {canMeet && (
            <button onClick={startHuddle} title={call?.huddleRoomId === room.id ? 'You are in this huddle' : 'Start a huddle (audio, no ringing)'}
              aria-pressed={call?.huddleRoomId === room.id}
              className={`p-2 rounded-xl transition-all ${call?.huddleRoomId === room.id ? 'bg-emerald-400/20 text-emerald-300' : 'text-white/30 hover:text-white hover:bg-white/5'}`}>
              <Headphones size={17} />
            </button>
          )}
          <button onClick={onStartAudio} className="p-2 text-white/30 hover:text-white hover:bg-white/5 rounded-xl transition-all" title="Voice call">
            <Phone size={17} />
          </button>
          <button onClick={onStartVideo} className="p-2 text-white/30 hover:text-white hover:bg-white/5 rounded-xl transition-all" title="Video call">
            <Video size={17} />
          </button>
          {walkiePeerUid && uid && (
            <ChallengeButton uid={walkiePeerUid} name={profiles[walkiePeerUid]?.displayName || 'them'} source="chat" label=""
              className="p-2 rounded-xl transition-all text-white/30 hover:text-fuchsia-300 hover:bg-white/5 inline-flex items-center" />
          )}
          {walkiePeerUid && uid && (
            <InviteToPartyButton uid={walkiePeerUid} name={profiles[walkiePeerUid]?.displayName || 'them'} label=""
              className="p-2 rounded-xl transition-all text-white/30 hover:text-cyan-300 hover:bg-white/5 inline-flex items-center" />
          )}
          {walkiePeerUid && uid && (
            <button onClick={() => setShowWalkie(p => !p)} title="Two-Way (walkie-talkie)" className={`hidden sm:flex fold:hidden p-2 rounded-xl transition-all ${showWalkie ? 'bg-small-orange/20 text-small-orange' : 'text-white/30 hover:text-white hover:bg-white/5'}`}>
              <Radio size={17} />
            </button>
          )}
          {isProductionRoom && uid && (
            <button onClick={() => setShowWalkie(p => !p)} title={`Production PTT channel ${room.radioChannel || 1}`} className={`hidden sm:flex fold:hidden p-2 rounded-xl transition-all ${showWalkie ? 'bg-small-orange/20 text-small-orange' : 'text-white/30 hover:text-white hover:bg-white/5'}`}>
              <Radio size={17} />
            </button>
          )}
          {isProductionRoom && uid && (
            <button onClick={() => setShowProductionContext(p => !p)} title="Production context and my notes" className={`hidden sm:flex fold:hidden p-2 rounded-xl transition-all ${showProductionContext ? 'bg-brand-purple/20 text-brand-lilac' : 'text-white/30 hover:text-white hover:bg-white/5'}`}>
              <ClipboardList size={17} />
            </button>
          )}
          <button
            onClick={() => setShowCollabMenu(p => !p)}
            className={`hidden sm:flex fold:hidden p-2 rounded-xl transition-all ${showCollabMenu ? 'bg-small-orange/20 text-small-orange' : 'text-white/30 hover:text-white hover:bg-white/5'}`}
          >
            <Layers size={17} />
          </button>
          <div className="relative">
            <button onClick={() => setShowMoreMenu(p => !p)} className="p-2 text-white/30 hover:text-white hover:bg-white/5 rounded-xl transition-all">
              <MoreVertical size={17} />
            </button>
            <AnimatePresence>
              {showMoreMenu && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                  className="absolute right-0 top-full mt-2 bg-[#111] border border-white/10 rounded-2xl p-2 z-50 shadow-2xl min-w-[160px]"
                >
                  {[
                    // Walkie + Collab live in the header on tablet+, but are hidden on phone — surface them here.
                    ...(walkiePeerUid && uid ? [{ icon: Radio, label: 'Two-Way', action: () => setShowWalkie(p => !p), phoneOnly: true }] : []),
                    ...(isProductionRoom && uid ? [{ icon: Radio, label: `Production PTT · CH ${room.radioChannel || 1}`, action: () => setShowWalkie(p => !p), phoneOnly: true }, { icon: ClipboardList, label: 'My production context', action: () => setShowProductionContext(p => !p), phoneOnly: true }] : []),
                    { icon: Layers, label: 'Collab Boards', action: () => setShowCollabMenu(p => !p), phoneOnly: true },
                    { icon: Pin, label: `${showPinnedPanel ? 'Hide' : 'Show'} Pinned`, action: () => setShowPinnedPanel(p => !p), phoneOnly: false },
                    { icon: Shield, label: protectedThread ? 'Protected ✓' : 'Protect thread', action: () => { void toggleProtected(); setShowMoreMenu(false); }, phoneOnly: false },
                    ...(protectedThread ? [{ icon: Timer, label: `Auto-delete: ${retentionDays ? `${retentionDays}d` : 'Off'}`, action: () => { void cycleRetention(); }, phoneOnly: false }] : []),
                    { icon: isRoomMuted(roomPrefs) ? BellOff : Bell, label: isRoomMuted(roomPrefs) ? 'Notifications: muted' : 'Notifications', action: () => setShowNotifyPanel(true), phoneOnly: false },
                    ...(canMeet ? [{ icon: CalendarPlus, label: 'Schedule meeting', action: () => setShowSchedule(true), phoneOnly: false }] : []),
                    { icon: Video, label: 'Recordings', action: () => setShowRecordings(true), phoneOnly: false },
                    { icon: Globe, label: 'Fediverse Broadcast', action: () => { setShowFediversePanel(p => !p); setShowMoreMenu(false); }, phoneOnly: false },
                    { icon: Globe, label: 'Members', action: () => { setShowMembersPanel(p => !p); setShowMoreMenu(false); }, phoneOnly: false },
                  ].map(({ icon: Icon, label, action, phoneOnly }) => (
                    <button
                      key={label}
                      onClick={() => { action(); setShowMoreMenu(false); }}
                      className={`${phoneOnly ? 'flex sm:hidden fold:flex' : 'flex'} w-full items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/5 transition-all text-left`}
                    >
                      <Icon size={14} className="text-white/40" />
                      <span className="text-[10px] font-black uppercase tracking-widest">{label}</span>
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {canMeet && <HuddleBanner roomId={room.id} selfId={uid} inThisHuddle={call?.huddleRoomId === room.id} onJoin={startHuddle} />}

      {/* ── INTIMATE SETTINGS PANEL ─────────────────────────────────── */}
      <AnimatePresence>
        {isIntimate && showIntimatePanel && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="absolute right-3 top-16 z-40 w-72 p-4 rounded-2xl border shadow-2xl backdrop-blur-2xl"
            style={{ background: 'rgba(12,4,8,0.92)', borderColor: `${intimateTheme.accent}40` }}
          >
            <div className="flex items-center gap-2 mb-3">
              <Heart size={13} fill={intimateTheme.accent} stroke="none" />
              <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: intimateTheme.accent }}>Nibbles</span>
              <button onClick={() => setShowIntimatePanel(false)} className="ml-auto p-1 text-white/30 hover:text-white"><X size={13} /></button>
            </div>

            {/* Shared Diary + game */}
            <div className="grid grid-cols-2 gap-2 mb-3">
              <button
                onClick={() => { setShowDiary(true); setShowIntimatePanel(false); }}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all"
                style={{ background: `${intimateTheme.accent}1e`, color: intimateTheme.accent }}
              >
                <Heart size={13} fill="currentColor" /> Diary
              </button>
              <button
                onClick={() => { setShow8Ball(true); setShowIntimatePanel(false); }}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all"
                style={{ background: `${intimateTheme.accent}1e`, color: intimateTheme.accent }}
              >
                <Sparkles size={13} /> 8-Ball
              </button>
            </div>

            {/* Background */}
            <p className="text-[8px] font-black uppercase tracking-widest text-white/30 mb-1.5">Background</p>
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => intimateBgInputRef.current?.click()}
                disabled={intimateBgBusy}
                className="flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-[9px] font-black uppercase tracking-widest transition-all disabled:opacity-40"
              >
                <ImageIcon size={12} /> {intimateBgBusy ? 'Uploading…' : 'Upload photo'}
              </button>
              {intimateBg && (
                <button
                  onClick={() => updateRoomIntimate(room.id, { intimateBackgroundUrl: null })}
                  className="px-2 py-2 rounded-xl bg-white/5 hover:bg-red-500/20 hover:text-red-400 text-white/40 text-[9px] font-black uppercase tracking-widest transition-all"
                >Clear</button>
              )}
            </div>

            {/* Theme presets */}
            <p className="text-[8px] font-black uppercase tracking-widest text-white/30 mb-1.5 flex items-center gap-1"><Palette size={9} /> Theme</p>
            <div className="grid grid-cols-3 gap-2 mb-3">
              {(Object.keys(INTIMATE_THEMES) as IntimateThemeKey[]).map((key) => {
                const th = INTIMATE_THEMES[key];
                const active = (room.intimateTheme || 'ROSE') === key;
                return (
                  <button
                    key={key}
                    onClick={() => updateRoomIntimate(room.id, { intimateTheme: key })}
                    className="flex flex-col items-center gap-1 p-2 rounded-xl border transition-all"
                    style={{ borderColor: active ? th.accent : 'rgba(255,255,255,0.08)', background: active ? `${th.accent}18` : 'transparent' }}
                  >
                    <span className="w-full h-6 rounded-md" style={{ background: th.grad }} />
                    <span className="text-[8px] font-black uppercase tracking-widest" style={{ color: active ? th.accent : 'rgba(255,255,255,0.4)' }}>{th.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Pet name */}
            <p className="text-[8px] font-black uppercase tracking-widest text-white/30 mb-1.5">Pet name</p>
            <div className="flex gap-2">
              <input
                value={petNameDraft}
                onChange={(e) => setPetNameDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') savePetName(); }}
                maxLength={40}
                placeholder="e.g. My Love"
                className="flex-1 min-w-0 bg-white/[0.06] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-white/20 outline-none focus:border-white/30"
              />
              <button onClick={savePetName} className="px-3 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest text-black" style={{ background: intimateTheme.accent }}>Save</button>
            </div>

            {/* Call it off — permanently end the connection (deletes thread + diary for both) */}
            <div className="mt-4 pt-3 border-t border-white/5">
              <button
                onClick={async () => {
                  if (!uid) return;
                  if (!confirm('Call it off? This permanently deletes your entire conversation AND your shared diary for BOTH of you. This cannot be undone.')) return;
                  await callItOff(room.id, uid);
                  setShowIntimatePanel(false);
                  onBack?.();
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest text-red-400 bg-red-500/10 hover:bg-red-500/20 transition-all"
              >
                <Flame size={12} /> Call it off — End connection
              </button>
              <p className="text-[8px] text-white/25 text-center mt-1.5 normal-case tracking-normal">Erases the whole thread + diary for both of you.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── SHARED COUPLES DIARY ────────────────────────────────────── */}
      {isIntimate && showDiary && (
        <CouplesDiaryView
          roomId={room.id}
          participantUids={room.participants}
          accent={intimateTheme.accent}
          onClose={() => setShowDiary(false)}
        />
      )}

      {/* ── MAGIC 8-BALL (hidden inputs) ─────────────────────────────── */}
      {isIntimate && show8Ball && (
        <GameMagic8Ball roomId={room.id} accent={intimateTheme.accent} onClose={() => setShow8Ball(false)} />
      )}

      {isIntimate && showNibblesTutorial && (
        <NibblesTutorial accent={intimateTheme.accent} onClose={dismissTutorial} />
      )}

      {/* ── TWO-WAY (WALKIE-TALKIE) ─────────────────────────────────── */}
      {showWalkie && walkiePeerUid && uid && (
        <div className="fixed right-4 top-20 z-[60]">
          <WalkieTalkie selfUid={uid} peerUid={walkiePeerUid} peerName={roomName} onClose={() => setShowWalkie(false)} />
        </div>
      )}
      {showWalkie && isProductionRoom && uid && (
        <div className="fixed right-4 top-20 z-[60]">
          <ProductionPTT productionId={room.productionId!} channelKey={room.productionChannelKey!} channelName={roomName} radioChannel={room.radioChannel || 1} selfUid={uid} selfName={auth.currentUser?.displayName || 'Crew'} onClose={() => setShowWalkie(false)} />
        </div>
      )}
      {showProductionContext && isProductionRoom && uid && <ProductionChatContextPanel room={room} uid={uid} onClose={() => setShowProductionContext(false)} />}

      {/* ── SEARCH BAR ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {searchMode && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="shrink-0 px-4 py-2 bg-black/20 border-b border-white/[0.05] overflow-hidden"
          >
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20" size={14} />
              <input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search messages…"
                className="w-full bg-white/[0.06] border border-white/10 rounded-xl pl-9 pr-4 py-2 text-sm text-white placeholder-white/20 outline-none focus:border-small-orange/40 transition-all"
                autoFocus
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── PINNED PANEL ──────────────────────────────────────────── */}
      <AnimatePresence>
        {showPinnedPanel && pinnedMessages.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="shrink-0 px-4 py-2 bg-amber-500/5 border-b border-amber-500/20 overflow-hidden"
          >
            <div className="flex items-center gap-2 mb-1.5">
              <Pin size={12} className="text-amber-400" />
              <span className="text-[9px] font-black uppercase tracking-widest text-amber-400">Pinned Messages</span>
            </div>
            <div className="space-y-1 max-h-28 overflow-y-auto scrollbar-hide">
              {pinnedMessages.map(m => (
                <div key={m.id} className="text-[10px] text-white/60 truncate px-2 py-1 bg-white/[0.03] rounded-lg">
                  <span className="text-white/30 mr-1">{m.senderName}:</span>
                  {m.text || '[media]'}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── FEDIVERSE PANEL ─────────────────────────────────────────── */}
      <AnimatePresence>
        {showFediversePanel && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="shrink-0 p-4 bg-gradient-to-r from-indigo-500/10 to-purple-500/10 border-b border-indigo-500/20 overflow-hidden"
          >
            <div className="flex items-center gap-2 mb-2">
              <Globe size={14} className="text-indigo-400" />
              <span className="text-[9px] font-black uppercase tracking-widest text-indigo-400">Broadcast to Fediverse (Mastodon + Bluesky)</span>
              <button onClick={() => setShowFediversePanel(false)} className="ml-auto p-1 hover:bg-white/10 rounded-lg"><X size={12} /></button>
            </div>
            <textarea
              value={fediverseText}
              onChange={e => setFediverseText(e.target.value)}
              placeholder="What's happening? This will post to all your connected fediverse accounts…"
              rows={2}
              maxLength={500}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder-white/20 outline-none focus:border-indigo-500/50 resize-none transition-all"
            />
            <div className="flex items-center justify-between mt-2">
              <span className="text-[9px] text-white/20">{fediverseText.length}/500</span>
              <button
                onClick={handleBroadcastToFediverse}
                disabled={!fediverseText.trim()}
                className="px-4 py-1.5 bg-indigo-500 text-white text-[9px] font-black uppercase tracking-widest rounded-full hover:bg-indigo-400 transition-all disabled:opacity-30"
              >
                Broadcast
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── COLLAB DROPDOWN ─────────────────────────────────────────── */}
      <AnimatePresence>
        {showCollabMenu && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="absolute top-[4rem] right-4 bg-black/90 backdrop-blur-2xl border border-white/10 rounded-2xl p-4 z-30 shadow-2xl w-72"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-black uppercase tracking-widest">Collab Boards</span>
              <button onClick={handleCreateCollab} className="px-3 py-1.5 bg-small-orange text-white text-[8px] font-black uppercase tracking-widest rounded-full hover:bg-small-orange/80 transition-all">+ New</button>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto scrollbar-hide">
              {collabProjects.map(p => (
                <button key={p.id} onClick={() => { onOpenCollab(p.id); setShowCollabMenu(false); }}
                  className="w-full p-3 bg-white/5 border border-white/10 rounded-xl text-left hover:bg-white/10 transition-all flex items-center gap-3">
                  <Layers size={14} className="text-small-orange shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-wider truncate">{p.name}</p>
                    <p className="text-[8px] text-white/25">{p.assets?.length ?? 0} assets</p>
                  </div>
                </button>
              ))}
              {collabProjects.length === 0 && <p className="text-[9px] text-white/20 text-center py-4">No boards — create one</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MESSAGES ────────────────────────────────────────────────── */}
      <div
        ref={messagesScrollRef}
        className="relative z-10 flex-1 overflow-y-auto px-4 py-4 space-y-2 scrollbar-hide"
        onClick={() => { setShowEmojiPicker(null); setShowMoreMenu(false); }}
      >
        {hasEarlier && !(searchMode && searchQuery) && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); loadEarlier(); }}
              disabled={loadingEarlier}
              className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] font-bold uppercase tracking-widest text-white/50 hover:text-white disabled:opacity-40 transition-colors"
            >
              {loadingEarlier ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}
        {displayedMessages.map((msg, i) => {
          const isMe = msg.senderId === uid;
          // Plajah content (song, album, Reello, video, Cinema, file transfer) plays inline in the bubble.
          const sharedEmbed = embedForMessage(msg);
          const captionText = sharedEmbed
            ? (sharedEmbed.url ? (msg.text || '').replace(sharedEmbed.url, '').trim() : (/^Shared: /.test(msg.text || '') ? '' : (msg.text || '')))
            : '';
          const isSeen = (msg.seenBy?.length ?? 0) > (isMe ? 1 : 0);
          const showName = !isMe && room.type !== 'PRIVATE';
          const senderProfile = profiles[msg.senderId];
          const hasReactions = msg.reactions && Object.values(msg.reactions).some(uids => uids.length > 0);
          const threadReplies = decryptedMessages.filter(reply => reply.threadRootId === msg.id);

          if (msg.type === 'SYSTEM') {
            return (
              <div key={msg.id} className="flex justify-center py-1">
                <span className="text-[8px] font-bold uppercase tracking-widest text-white/20 bg-white/5 px-3 py-1.5 rounded-full">{msg.text}</span>
              </div>
            );
          }

          if (isTombstone(msg)) {
            return (
              <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'} px-9`}>
                <span className="flex items-center gap-1.5 text-[11px] italic text-white/30 px-3 py-1.5 rounded-2xl border border-dashed border-white/10">
                  <Trash2 size={11} /> {isMe ? 'You deleted this message' : `${senderProfile?.displayName || msg.senderName} deleted this message`}
                </span>
              </div>
            );
          }

          return (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex items-end gap-2 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}
            >
              {/* Avatar */}
              <div className="w-7 h-7 rounded-lg overflow-hidden border border-white/10 flex-shrink-0 bg-white/5 mb-1">
                {msg.senderPhoto
                  ? <UserAvatar uid={msg.senderId} src={msg.senderPhoto} alt="" className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center"><User size={10} className="text-white/20" /></div>}
              </div>

              {/* Bubble */}
              <div className={`${msg.productionEntity ? 'max-w-[92%] sm:max-w-[82%]' : 'max-w-[72%] sm:max-w-[62%]'} flex flex-col gap-1 ${isMe ? 'items-end' : 'items-start'}`}>
                {showName && <UserNameLink uid={msg.senderId} className="text-[8px] font-black uppercase tracking-widest text-white/30 px-1 hover:text-white/70">{senderProfile?.displayName || msg.senderName}</UserNameLink>}
                {uid && msg.mentionUids?.includes(uid) && <span className="type-label-sm text-brand-orange px-1">Mentioned you</span>}
                {msg.forwardedFrom && (
                  <span className="flex items-center gap-1 px-1 text-[10px] italic text-white/35"><Forward size={10} /> Forwarded from {msg.forwardedFrom}</span>
                )}

                {/* Reply-to preview */}
                {msg.replyToId && (
                  <div className={`px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 text-[9px] max-w-full overflow-hidden ${isMe ? 'rounded-br-sm' : 'rounded-bl-sm'}`}>
                    <span className="text-small-orange font-black uppercase">{msg.replyToSender}: </span>
                    <span className="text-white/40 truncate">{msg.replyToText}</span>
                  </div>
                )}

                {/* Main bubble */}
                <div
                  className={`${msg.productionEntity ? 'p-0 bg-transparent' : 'px-4 py-3'} rounded-2xl relative cursor-pointer select-text ${
                    msg.productionEntity ? '' : isMe
                      ? 'bg-small-orange text-white rounded-br-sm'
                      : 'bg-white/[0.08] backdrop-blur-md text-white rounded-bl-sm border border-white/[0.06]'
                  } ${msg.isPinned ? 'ring-1 ring-amber-400/30' : ''} ${editing?.id === msg.id ? 'ring-2 ring-white/60' : ''}`}
                  style={isIntimate ? { backgroundColor: isMe ? intimateTheme.ownBubble : intimateTheme.otherBubble } : undefined}
                  {...(readOnly ? {} : msgMenu.bind(msg))}
                  onDoubleClick={() => { if (!readOnly) setReplyTo(msg); }}
                >
                  {msg.isPinned && <Pin size={9} className="absolute top-1.5 right-1.5 text-amber-400 opacity-60" />}
                  {(msg.burnAfterSeen || msg.burnAfter) && (
                    <div className="absolute top-1.5 left-1.5 flex items-center gap-1 text-[8px] font-black text-orange-400 opacity-70">
                      <Flame size={9} />
                      {msg.burnAfter ? 'Burning…' : 'Burns on read'}
                    </div>
                  )}

                  {msg.productionEntity && uid ? (
                    <ProductionEntityCard reference={msg.productionEntity} uid={uid} readOnly={readOnly} />
                  ) : msg.type === 'VIDEO_NOTE' && msg.videoNoteUrl ? (
                    <div className="w-40 h-40 rounded-full overflow-hidden border-4 border-white/20 relative">
                      <video src={msg.videoNoteUrl} className="w-full h-full object-cover" controls playsInline loop />
                    </div>
                  ) : msg.type === 'VOICE' && msg.voiceUrl ? (
                    <VoicePlayer src={msg.voiceUrl} />
                  ) : (msg as any).gifUrl ? (
                    <img src={(msg as any).gifUrl} alt="GIF" className="rounded-xl max-w-[220px] max-h-[300px] object-contain" loading="lazy" />
                  ) : msg.type === 'IMAGE' && msg.imageUrl ? (
                    (msg.giftMedia && !isMe && !msg.giftOpenedAt) ? (
                      // Wrapped gift — recipient must open it; then it vanishes 60s later.
                      <button
                        onClick={() => openGift(msg)}
                        className="flex flex-col items-center gap-1.5 px-6 py-6 rounded-2xl border transition-all hover:scale-[1.02]"
                        style={{ background: `${intimateTheme.accent}14`, borderColor: `${intimateTheme.accent}44` }}
                      >
                        <span className="text-2xl">🎁</span>
                        <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: intimateTheme.accent }}>A gift for you — tap to open</span>
                        <span className="text-[8px] text-white/40 uppercase tracking-widest">Vanishes 60s after opening</span>
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <div className="relative">
                          <img src={msg.imageUrl} alt="" className="rounded-xl max-w-[min(260px,72vw)] max-h-[340px] object-cover" loading="lazy" />
                          {isIntimate && (
                            // Faint identity watermark — makes any leaked capture traceable.
                            <div className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden rounded-xl">
                              <span className="text-[10px] font-black uppercase tracking-[0.3em] rotate-[-24deg] whitespace-nowrap"
                                style={{ color: 'rgba(255,255,255,0.16)', textShadow: '0 1px 2px rgba(0,0,0,0.4)' }}>
                                {(currentUserProfile?.displayName || auth.currentUser?.displayName || 'private')} · private
                              </span>
                            </div>
                          )}
                        </div>
                        {(msg.giftMedia && msg.giftOpenedAt) ? (
                          <span className="flex items-center gap-1.5 text-[8px] font-bold uppercase tracking-widest text-rose-300">
                            <Flame size={9} /> Vanishing — gift disappears 60s after opening
                          </span>
                        ) : (
                          <a href={msg.imageUrl} download target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-[8px] font-bold uppercase tracking-widest opacity-60 hover:opacity-100 transition-opacity">
                            <Download size={9} /> Download
                          </a>
                        )}
                      </div>
                    )
                  ) : msg.letterId ? (
                    // The Post Man: this line announces a letter. Letters are read on paper, not in a bubble.
                    <div className="flex flex-col gap-2 min-w-[200px]">
                      <p className="text-sm">{msg.text}</p>
                      <button
                        type="button"
                        onClick={() => void import('../services/postman/postmanIntent').then(m => m.openPostman({ room: 'LETTERS', roomId: room.id }))}
                        className="self-start text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                      >
                        ✉ Read the letter
                      </button>
                    </div>
                  ) : msg.mediaType === 'TELA' && msg.telaDocument ? (
                    <ChatTelaDocument message={msg} roomId={room.id} />
                  ) : msg.meetingInvite ? (
                    <MeetingInviteCard roomId={room.id} invite={msg.meetingInvite}
                      onJoin={call ? (m) => { try { call.joinScheduledMeeting(room, m); } catch (e: any) { flash(e?.message || 'Could not join.'); } } : undefined} />
                  ) : msg.meetingRecap ? (
                    <MeetingRecapCard roomId={room.id} recap={msg.meetingRecap} summary={(msg.text || '').replace(/^Meeting recap: [^\n]*\n?/, '')} />
                  ) : msg.attachment ? (
                    <ChatAttachmentCard attachment={msg.attachment} />
                  ) : sharedEmbed ? (
                    <div className="flex flex-col gap-2">
                      {captionText && (
                        <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
                          <RichText text={captionText} clean={false} scripturePreview={false} />
                        </p>
                      )}
                      <ChatEmbedCard embed={sharedEmbed.embed} />
                    </div>
                  ) : (
                    <p className={`leading-relaxed break-words whitespace-pre-wrap ${
                      msg.text && msg.text.trim().length <= 6 && !/[a-z0-9]/i.test(msg.text) && /\p{Extended_Pictographic}/u.test(msg.text)
                        ? 'text-4xl leading-none' : 'text-sm'
                    }`}>
                      <RichText text={msg.text || ''} clean={false} scripturePreview={false} />
                    </p>
                  )}
                  {msg.linkPreview && !msg.attachment && !sharedEmbed && <ChatLinkPreviewCard preview={msg.linkPreview} />}
                </div>

                {!readOnly && (threadReplies.length > 0 || !!room.workspaceType) && (
                  <button onClick={() => setThreadRoot(msg)} className="flex items-center gap-1 px-2 type-label-sm text-[var(--text-secondary)] hover:text-brand-orange"><MessagesSquare size={11} /> {threadReplies.length ? `${threadReplies.length} thread ${threadReplies.length === 1 ? 'reply' : 'replies'}` : 'Start thread'}</button>
                )}

                {/* Reactions */}
                {hasReactions && (
                  <div className="flex flex-wrap gap-1 px-1">
                    {Object.entries(msg.reactions!).map(([emoji, uids]) =>
                      uids.length > 0 ? (
                        <ReactionBadge
                          key={emoji}
                          emoji={emoji}
                          count={uids.length}
                          hasReacted={uids.includes(uid || '')}
                          onClick={() => { if (!readOnly) handleReact(msg.id, emoji); }}
                        />
                      ) : null
                    )}
                    {!readOnly && <button
                      onClick={() => setShowEmojiPicker(showEmojiPicker === msg.id ? null : msg.id)}
                      className="w-6 h-6 flex items-center justify-center rounded-full bg-white/5 border border-white/10 hover:bg-white/10 transition-all"
                    >
                      <Plus size={9} className="text-white/30" />
                    </button>}
                  </div>
                )}

                {/* Emoji picker for this message */}
                <AnimatePresence>
                  {!readOnly && showEmojiPicker === msg.id && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      className="flex items-center gap-1.5 bg-black/90 backdrop-blur-xl border border-white/10 rounded-2xl p-2 shadow-xl z-40"
                    >
                      {QUICK_REACTIONS.map(emoji => (
                        <button
                          key={emoji}
                          onClick={() => handleReact(msg.id, emoji)}
                          className="w-8 h-8 flex items-center justify-center rounded-xl hover:bg-white/10 transition-all text-lg"
                        >
                          {emoji}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Timestamp + status */}
                <div className={`flex items-center gap-1.5 px-1 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                  <span className="text-[8px] font-bold text-white/20">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {msg.editedAt && (
                    <span className="text-[8px] font-bold text-white/25" title={`Edited ${new Date(msg.editedAt).toLocaleString()}`}>edited</span>
                  )}
                  {isMe && (isSeen ? <CheckCheck size={10} className="text-blue-400" /> : <Check size={10} className="text-white/20" />)}
                  <button
                    onClick={() => setShowEmojiPicker(showEmojiPicker === msg.id ? null : msg.id)}
                    className="p-0.5 opacity-0 group-hover:opacity-100 hover:opacity-100 text-white/20 hover:text-white transition-all"
                  >
                    <Smile size={11} />
                  </button>
                </div>
              </div>
            </motion.div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* ── CONTEXT MENU ────────────────────────────────────────────── */}
      <AnimatePresence>
        {msgMenu.node}
      </AnimatePresence>

      {/* ── MEDIA SELECTOR ──────────────────────────────────────────── */}
      <AnimatePresence>
        {showMediaSelector && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="absolute bottom-20 left-4 right-4 bg-black/90 backdrop-blur-2xl border border-white/10 rounded-2xl p-4 z-30 shadow-2xl max-h-[45vh] overflow-y-auto scrollbar-hide"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-black uppercase tracking-widest">Share from Library</span>
              <button onClick={() => setShowMediaSelector(false)}><X size={16} /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {/* Intimate-only music is hidden outside intimate chats (sendable only here). */}
              {userMedia.filter(m => isIntimate || !m.isIntimateOnly).map(media => (
                <button key={media.id} onClick={() => handleSendMedia(media)}
                  className="aspect-square rounded-xl overflow-hidden relative group border border-white/10">
                  <img src={media.coverImage || ''} className="w-full h-full object-cover group-hover:scale-110 transition-all duration-500" loading="lazy" />
                  {media.isIntimateOnly && (
                    <div className="absolute top-1 right-1 w-4 h-4 rounded-full grid place-items-center" style={{ background: 'rgba(0,0,0,0.6)' }}>
                      <Heart size={8} fill={intimateTheme.accent} stroke="none" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center">
                    <span className="text-[8px] font-black uppercase tracking-widest text-white">{media.title}</span>
                  </div>
                </button>
              ))}
              {userMedia.filter(m => isIntimate || !m.isIntimateOnly).length === 0 && <p className="col-span-3 text-[9px] text-white/20 text-center py-6">No media in library</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── INPUT AREA ──────────────────────────────────────────────── */}
      <div className="shrink-0 bg-black/25 backdrop-blur-xl border-t border-white/[0.05]">
        {readOnly ? (
          <div className="px-4 py-4 flex items-center gap-3"><ShieldCheck size={18} className="text-brand-orange shrink-0" /><div><p className="type-label-lg">Showcase channel</p><p className="type-body-sm text-[var(--text-secondary)]">This production is read-only. Copy the project to message, acknowledge, call, and run the workflow yourself.</p></div></div>
        ) : !canPostToRoom ? (
          <div className="px-4 py-4 flex items-center gap-3"><ShieldCheck size={18} className="text-brand-orange shrink-0" /><div><p className="type-label-lg">Production announcements are read-only</p><p className="type-body-sm text-[var(--text-secondary)]">Producer and AD leadership publish the authoritative update here. Reply in General or Schedule & Calls.</p></div></div>
        ) : <>
        {/* Edit banner */}
        {editing && (
          <div className="px-4 pt-2">
            <div className="flex items-center gap-2 px-3 py-2 bg-white/[0.06] border border-white/15 rounded-xl">
              <Pencil size={12} className="text-white/70 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-[9px] font-black text-white/80">Editing message</span>
                <p className="text-[9px] text-white/40 truncate">Enter saves · Esc cancels</p>
              </div>
              <button type="button" onClick={cancelEdit} aria-label="Cancel editing" className="p-1 hover:bg-white/10 rounded-lg shrink-0">
                <X size={12} className="text-white/50" />
              </button>
            </div>
          </div>
        )}
        {attachProgress !== null && (
          <div className="px-4 pt-2">
            <div className="flex items-center gap-2 text-[10px] text-white/50">
              <Paperclip size={11} /> Uploading file… {Math.round(attachProgress)}%
              <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-small-orange" style={{ width: `${Math.min(100, attachProgress)}%` }} /></div>
            </div>
          </div>
        )}
        {/* Reply preview */}
        <AnimatePresence>
          {replyTo && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="px-4 pt-2 overflow-hidden"
            >
              <div className="flex items-center gap-2 px-3 py-2 bg-small-orange/10 border border-small-orange/20 rounded-xl">
                <Reply size={12} className="text-small-orange shrink-0" />
                <div className="flex-1 min-w-0">
                  <span className="text-[9px] font-black text-small-orange">{replyTo.senderName}</span>
                  <p className="text-[9px] text-white/40 truncate">{replyTo.text || '[media]'}</p>
                </div>
                <button onClick={() => setReplyTo(null)} className="p-1 hover:bg-white/10 rounded-lg shrink-0">
                  <X size={12} className="text-white/30" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="p-3 relative">
          {/* Emoji picker — same set used by the universal composer */}
          <AnimatePresence>
            {showEmoji && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setShowEmoji(false)} />
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
                  className="absolute bottom-full left-3 mb-2 z-40 bg-[#141019] border border-white/10 rounded-2xl shadow-2xl p-2 grid grid-cols-8 gap-1 w-[292px]">
                  {['😀','😂','🥺','😍','🔥','👏','🎵','🎨','🌟','💯','🚀','❤️','🎉','👀','🤔','😎','🙏','💪','🌈','✨','😅','🥳','😭','🙌'].map(e => (
                    <button key={e} type="button" onClick={() => { setInputText(t => t + e); setShowEmoji(false); inputRef.current?.focus(); }}
                      className="text-xl p-1 rounded-lg hover:bg-white/10 transition-all">{e}</button>
                  ))}
                </motion.div>
              </>
            )}
          </AnimatePresence>
          {/* GIF picker — shared GifStickerPicker (same as the composer) */}
          <AnimatePresence>
            {showGif && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setShowGif(false)} />
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
                  className="absolute bottom-full left-3 mb-2 z-40 w-[320px] max-w-[88vw]">
                  <GifStickerPicker onSelect={(url) => sendGif(url)} onClose={() => setShowGif(false)} intimate={isIntimate} />
                </motion.div>
              </>
            )}
          </AnimatePresence>
          {showProductionPicker && isProductionRoom && uid && <ProductionArtifactPicker productionId={room.productionId!} uid={uid} userName={auth.currentUser?.displayName || 'Crew'} onSelect={handleSendProductionEntity} onClose={() => setShowProductionPicker(false)} />}
          {/* Intimate emote bar — tap to send a romantic emote */}
          {isIntimate && !showVoiceRecorder && (
            <div className="flex items-center gap-1 mb-2 overflow-x-auto no-scrollbar">
              {INTIMATE_EMOTES.map(e => (
                <button key={e} type="button" onClick={() => sendEmote(e)}
                  className="shrink-0 w-8 h-8 grid place-items-center rounded-lg text-lg hover:bg-white/10 hover:scale-110 transition-all">
                  {e}
                </button>
              ))}
            </div>
          )}
          {showVoiceRecorder ? (
            <VoiceRecorder onSend={handleSendVoice} onCancel={() => setShowVoiceRecorder(false)} />
          ) : (
            // WhatsApp/Telegram-style composer: the message box sits ON TOP and auto-expands;
            // the attachment options live on their own row BELOW so the text box is never
            // squished on a phone. Empty box → mic; typed text → send (WhatsApp behaviour).
            <form onSubmit={handleSend} className="flex flex-col gap-2">
              {/* Row 1 — the message box (auto-grows) + mic/send */}
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  value={inputText}
                  onChange={handleInputChange}
                  onKeyDown={handleInputKeyDown}
                  rows={1}
                  placeholder={editing ? 'Edit your message…' : burnMode ? '🔥 Burns 30s after read…' : replyTo ? `Reply to ${replyTo.senderName}…` : 'Message…'}
                  className={`flex-1 resize-none bg-white/[0.06] border rounded-3xl px-4 py-3 text-[15px] leading-snug text-white placeholder-white/25 focus:bg-white/[0.08] transition-colors outline-none min-w-0 max-h-[140px] overflow-y-auto no-scrollbar ${
                    burnMode ? 'border-orange-400/30 focus:border-orange-400/60' : 'border-white/[0.08] focus:border-small-orange/40'
                  }`}
                />
                {inputText.trim() || editing ? (
                  <button type="submit" title={editing ? 'Save edit' : 'Send'}
                    className="w-11 h-11 grid place-items-center bg-small-orange text-white rounded-full hover:bg-small-orange/80 active:scale-95 transition-all shrink-0">
                    {editing ? <Check size={19} /> : <Send size={19} />}
                  </button>
                ) : (
                  <button type="button" onClick={() => setShowVoiceRecorder(true)} title="Voice message"
                    className="w-11 h-11 grid place-items-center bg-white/[0.08] text-white/60 hover:text-small-orange hover:bg-white/[0.12] active:scale-95 rounded-full transition-all shrink-0">
                    <Mic size={19} />
                  </button>
                )}
              </div>

              {/* Row 2 — attachment + option buttons (scrolls horizontally if it overflows) */}
              <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar -mb-0.5">
                <button type="button" onClick={() => { setShowMediaSelector(p => !p); setShowCollabMenu(false); }} title="Share a song"
                  className="p-2 text-white/35 hover:text-small-orange hover:bg-white/5 rounded-xl transition-all shrink-0">
                  <Music size={19} />
                </button>
                {isProductionRoom && <button type="button" onClick={() => setShowProductionPicker(value => !value)} title="Share live production data" className={`p-2 rounded-xl transition-all shrink-0 ${showProductionPicker ? 'text-brand-orange bg-white/10' : 'text-white/35 hover:text-brand-orange hover:bg-white/5'}`}><Database size={19} /></button>}
                <button type="button" onClick={() => attachInputRef.current?.click()} disabled={attachProgress !== null} title="Attach a file"
                  className="p-2 text-white/35 hover:text-small-orange hover:bg-white/5 rounded-xl transition-all disabled:opacity-30 shrink-0">
                  <Paperclip size={19} />
                </button>
                <button type="button" onClick={() => imageInputRef.current?.click()} disabled={uploadingImage} title="Photo"
                  className="p-2 text-white/35 hover:text-small-orange hover:bg-white/5 rounded-xl transition-all disabled:opacity-30 shrink-0">
                  {uploadingImage
                    ? <div className="w-[19px] h-[19px] border-2 border-small-orange/30 border-t-small-orange rounded-full animate-spin" />
                    : <ImageIcon size={19} />}
                </button>
                <button type="button" onClick={openVideoNote} title="Video note"
                  className="p-2 text-white/35 hover:text-small-orange hover:bg-white/5 rounded-xl transition-all shrink-0">
                  <Camera size={19} />
                </button>
                {!isIntimate && <SendTelaDocument roomId={room.id} />}
                <button type="button" onClick={() => { setShowEmoji(v => !v); setShowGif(false); }} title="Emoji"
                  className={`p-2 rounded-xl transition-all shrink-0 ${showEmoji ? 'text-small-orange bg-white/10' : 'text-white/35 hover:text-small-orange hover:bg-white/5'}`}>
                  <Smile size={19} />
                </button>
                <button type="button" onClick={() => { setShowGif(v => !v); setShowEmoji(false); }} title="GIF"
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-black transition-all shrink-0 ${showGif ? 'text-small-orange bg-white/10' : 'text-white/35 hover:text-small-orange hover:bg-white/5'}`}>
                  GIF
                </button>
                <button type="button" onClick={() => setBurnMode(m => !m)} title="Burn after read (30s)"
                  className={`p-2 rounded-xl transition-all shrink-0 ${burnMode ? 'text-orange-400 bg-orange-400/15' : 'text-white/35 hover:text-orange-400 hover:bg-white/5'}`}>
                  <Flame size={19} />
                </button>
                {isIntimate && (
                  <button type="button" onClick={sendGift} disabled={uploadingImage} title="Send a gift photo (vanishes 60s after opening)"
                    className="p-2 rounded-xl transition-all disabled:opacity-30 shrink-0" style={{ color: intimateTheme.accent }}>
                    <Gift size={19} />
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
        </>}
      </div>

      {threadRoot && <ChatThreadPanel room={room} root={threadRoot} replies={decryptedMessages.filter(message => message.threadRootId === threadRoot.id)} profiles={profiles} canPost={canPostToRoom} onClose={() => setThreadRoot(null)} />}

      {forwardSource && (
        <ChatForwardPicker
          message={forwardSource}
          currentRoomId={room.id}
          onClose={() => setForwardSource(null)}
          onForwarded={(name) => { setForwardSource(null); flash(`Forwarded to ${name}`); }}
        />
      )}
      {showRecordings && <MeetingRecordingsPanel roomId={room.id} onClose={() => setShowRecordings(false)} />}
      {showSchedule && <ScheduleMeetingDialog roomId={room.id} roomName={roomName} onClose={() => setShowSchedule(false)} onScheduled={() => flash('Meeting scheduled and pinned in this chat.')} />}
      {showNotifyPanel && (
        <ChatNotifyPanel roomId={room.id} roomName={roomName} prefs={roomPrefs} onClose={() => setShowNotifyPanel(false)} />
      )}
      <ReportDialog
        open={!!reportTarget}
        onClose={() => setReportTarget(null)}
        targetType="message"
        targetId={reportTarget ? `${room.id}:${reportTarget.id}` : ''}
        targetUid={reportTarget?.senderId}
        parentId={room.id}
        snapshot={reportTarget?.text || reportTarget?.attachment?.name || ''}
        targetName={reportTarget?.senderName}
      />

      {/* ── VIDEO NOTE MODAL ────────────────────────────────────────── */}
      <AnimatePresence>
        {showVideoNote && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/90 backdrop-blur-xl z-[500] flex flex-col items-center justify-center gap-6 p-8"
          >
            <div className="w-64 h-64 rounded-full overflow-hidden border-4 border-small-orange/40 bg-black relative shadow-2xl">
              <video ref={videoPreviewRef} autoPlay muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
              {videoRecording && (
                <div className="absolute top-3 right-3 flex items-center gap-1 px-2 py-1 bg-red-500/80 rounded-full">
                  <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
                  <span className="text-[8px] font-black text-white uppercase tracking-widest">REC</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-5">
              {/* Take a photo (hidden while a video is recording) */}
              {!videoRecording && (
                <button onClick={capturePhoto} title="Take a photo"
                  className="w-14 h-14 rounded-full bg-white/10 hover:bg-white/20 border border-white/25 flex items-center justify-center transition-all active:scale-95">
                  <Camera size={22} className="text-white" />
                </button>
              )}
              {!videoRecording ? (
                <button
                  onClick={startVideoRecord}
                  title="Record a video"
                  className="w-16 h-16 rounded-full bg-red-500 hover:bg-red-400 flex items-center justify-center shadow-[0_0_30px_rgba(239,68,68,0.5)] transition-all active:scale-95"
                >
                  <div className="w-6 h-6 rounded-full bg-white" />
                </button>
              ) : (
                <button
                  onClick={stopVideoRecord}
                  className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 flex items-center justify-center shadow-[0_0_30px_rgba(239,68,68,0.5)] transition-all"
                >
                  <div className="w-6 h-6 rounded-sm bg-white" />
                </button>
              )}
              <button onClick={closeVideoNote} className="p-3 bg-white/10 rounded-full hover:bg-white/20 transition-all">
                <X size={20} />
              </button>
            </div>
            <p className="text-[9px] font-black uppercase tracking-widest text-white/30">
              {videoRecording ? 'Recording — tap square to stop & send' : 'Tap the camera for a photo · the red circle to record'}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── MEMBERS SIDE PANEL ──────────────────────────────────────── */}
      <AnimatePresence>
        {showMembersPanel && room.type === 'GROUP' && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            className="absolute right-0 top-0 bottom-0 w-72 bg-[#0e0e0e] border-l border-white/[0.06] z-40 flex flex-col shadow-2xl"
          >
            <div className="p-5 border-b border-white/[0.06] flex items-center justify-between">
              <span className="text-sm font-black uppercase tracking-tighter">Members ({room.participants.length})</span>
              <button onClick={() => setShowMembersPanel(false)} className="p-1.5 hover:bg-white/10 rounded-xl"><X size={16} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 scrollbar-hide">
              {room.participants.map(participantId => {
                const p = profiles[participantId];
                const isOwner = participantId === room.ownerId;
                return (
                  <div key={participantId} className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.05]">
                    <div className="w-9 h-9 rounded-xl overflow-hidden border border-white/10 shrink-0">
                      {p?.photoURL
                        ? <UserAvatar uid={participantId} src={p.photoURL} alt="" className="w-full h-full object-cover" />
                        : <div className="w-full h-full bg-white/10 flex items-center justify-center"><User size={14} className="text-white/20" /></div>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-black uppercase tracking-wider truncate">{p?.displayName || 'Loading…'}</p>
                      {isOwner && <p className="text-[8px] text-small-orange font-bold uppercase tracking-widest">Owner</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ChatWindow;
