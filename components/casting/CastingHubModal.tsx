/**
 * CastingHubModal: the Cast sheet.
 *
 * An overlay on top of whatever page is open, never a page of its own: a floating panel docked
 * above the player on desktop, a bottom sheet on phones. The page behind stays visible and
 * usable; Esc, Android Back, a tap outside, or the X closes it, and casting carries on.
 *
 * Targets (services/casting/unifiedCastingService):
 *  • Google Cast: Chromecast, Google TV, Nest, TVs with Chromecast built in (Chrome / Edge)
 *  • AirPlay: Apple TV, HomePod, AirPlay 2 TVs incl. Samsung / LG / Vizio / Sony (Safari)
 *  • Nearby devices: the system cast picker (Chrome on Android)
 *  • Plajah on your TV: Samsung, LG, Fire TV, Android TV running Plajah (same account, or a pair code)
 *  • Matter TVs: Fire TV, LG / Samsung Matter TVs, through the native Matter sender (Android app
 *    only; the section is absent everywhere else)
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Cast, Tv, Volume2, VolumeX, X, Play, Pause, KeyRound, Loader2, AlertCircle, Airplay, Smartphone, Check, Square, Wifi } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useUnifiedCasting } from '../../hooks/useUnifiedCasting';
import { useBackLayer } from '../../hooks/useBackLayer';
import { useOptionalGlobalPlayerState } from '../../contexts/GlobalPlayerContext';
import { resolveCastMedia } from '../../services/casting/castMedia';
import type { TvTarget } from '../../services/tv/tvReceiverService';
import { auth } from '../../services/backendService';
import { matterCastingService, type MatterCastingPlayer, type MatterSenderState } from '../../services/matterCastingService';
import { speakers, onRoutesChanged, type SpeakerRoute } from '../../services/speakerGroupsBridge';

interface CastingHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  media: {
    title: string;
    artist?: string;
    albumTitle?: string;
    imageUrl?: string;
    contentUrl?: string;
    mediaType?: 'audio' | 'video';
  };
}

const ACCENT = '#00F5D4';
const PROTOCOL_LABEL: Record<string, string> = {
  google_cast: 'Google Cast',
  airplay: 'AirPlay',
  remote_playback: 'Nearby device',
  plajah_tv: 'Plajah TV',
  matter: 'Matter',
};

function useIsPhone() {
  const q = '(max-width: 639px)';
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return m;
}

/** Same-account TVs live, plus TVs paired by code. Only while the sheet is open. */
function usePlajahTvs(active: boolean) {
  const [signedIn, setSignedIn] = useState(() => !!auth.currentUser);
  const [targets, setTargets] = useState<TvTarget[]>([]);
  useEffect(() => auth.onAuthStateChanged(u => setSignedIn(!!u)), []);
  useEffect(() => {
    if (!active || !signedIn) return;
    let stop: (() => void) | undefined; let dead = false;
    import('../../services/tv/tvReceiverService').then(m => {
      if (!dead) stop = m.listenToMyTvTargets(setTargets);
    }).catch(() => {});
    return () => { dead = true; stop?.(); };
  }, [active, signedIn]);
  return { signedIn, targets };
}

/** Android app: Cast devices from the native plugin (the web Cast SDK can't run in a WebView). */
function useNativeCastRoutes(active: boolean, enabled: boolean) {
  const [routes, setRoutes] = useState<SpeakerRoute[]>([]);
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    if (!active || !enabled) return;
    let dead = false;
    const off = onRoutesChanged(r => { if (!dead) setRoutes(r); });
    setScanning(true);
    void speakers.startDiscovery().then(r => { if (!dead) setRoutes(r); });
    const t = window.setTimeout(() => { if (!dead) setScanning(false); }, 8000);
    return () => { dead = true; off(); window.clearTimeout(t); setScanning(false); void speakers.stopDiscovery(); };
  }, [active, enabled]);
  return { routes, scanning };
}

/** Matter TVs on this Wi-Fi (native sender). Browses only while the sheet is open. */
function useMatterTvs(active: boolean, enabled: boolean) {
  const [m, setM] = useState<MatterSenderState>(() => matterCastingService.getState());
  useEffect(() => matterCastingService.subscribe(setM), []);
  useEffect(() => {
    if (!active || !enabled) return;
    void matterCastingService.startDiscovery();
    return () => { void matterCastingService.stopDiscovery(); };
  }, [active, enabled]);
  return m;
}

const Row: React.FC<{
  icon: React.ReactNode; title: string; sub: string; onClick?: () => void; disabled?: boolean;
  busy?: boolean; active?: boolean; trailing?: React.ReactNode;
}> = ({ icon, title, sub, onClick, disabled, busy, active, trailing }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled || busy}
    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition-colors ${
      active ? 'bg-[#00F5D4]/12 ring-1 ring-[#00F5D4]/40'
        : disabled ? 'opacity-45 cursor-not-allowed' : 'hover:bg-white/[0.07] active:bg-white/10'
    }`}
  >
    <span className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${active ? 'bg-[#00F5D4] text-black' : 'bg-white/[0.06] text-white/80'}`}>
      {icon}
    </span>
    <span className="min-w-0 flex-1">
      <span className="block text-[13.5px] font-semibold text-white truncate">{title}</span>
      <span className="block text-[11.5px] text-white/50 truncate">{sub}</span>
    </span>
    {busy ? <Loader2 size={16} className="animate-spin text-[#00F5D4] shrink-0" />
      : active ? <Check size={16} className="text-[#00F5D4] shrink-0" />
      : trailing}
  </button>
);

export const CastingHubModal: React.FC<CastingHubModalProps> = ({ isOpen, onClose, media }) => {
  const cast = useUnifiedCasting();
  const player = useOptionalGlobalPlayerState();
  const isPhone = useIsPhone();
  const panelRef = useRef<HTMLDivElement>(null);
  const { signedIn, targets } = usePlajahTvs(isOpen);
  const [busy, setBusy] = useState<string | null>(null);
  const [pairOpen, setPairOpen] = useState(false);
  const [pairCode, setPairCode] = useState('');
  const [pairErr, setPairErr] = useState<string | null>(null);
  const matter = useMatterTvs(isOpen, cast.abilities.matter);
  const nativeCast = useNativeCastRoutes(isOpen, cast.abilities.nativeCast);
  const [tvCode, setTvCode] = useState('');

  const clearError = cast.clearError; // module-level action, stable across renders
  const close = useCallback(() => { clearError(); setPairOpen(false); onClose(); }, [clearError, onClose]);
  useBackLayer(isOpen, close);

  // Warm the Cast SDK so the first tap opens the picker straight away.
  useEffect(() => { if (isOpen) void cast.prepare(); }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc, and a click anywhere outside the panel (desktop), close it without blocking the page.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!panelRef.current || !t || panelRef.current.contains(t)) return;
      // The cast buttons that open the sheet toggle it themselves.
      if ((t as Element).closest?.('[data-cast-trigger]')) return;
      close();
    };
    window.addEventListener('keydown', onKey, true);
    const id = window.setTimeout(() => document.addEventListener('pointerdown', onDown, true), 0);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.clearTimeout(id);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [isOpen, close]);

  const hasMedia = !!resolveCastMedia(media) || !!media.contentUrl;
  const nothingPlaying = !media.title || media.title === 'Nothing playing';

  /** TV now plays the stream itself: pause here so they don't double up, then get out of the way. */
  const afterRemoteHandoff = () => {
    try { player?.pause?.(); } catch { /* */ }
    window.setTimeout(close, 900);
  };

  const doGoogle = async () => {
    setBusy('google');
    const r = await cast.castWithGoogle(media);
    setBusy(null);
    if (r === 'remote') afterRemoteHandoff();
  };
  const doTv = async (t: TvTarget) => {
    const key = `tv:${t.deviceId}`;
    setBusy(key);
    const r = await cast.sendToPlajahTv(t, media);
    setBusy(null);
    if (r === 'remote') afterRemoteHandoff();
  };
  const doNativeCast = async (r: SpeakerRoute) => {
    setBusy(`gcast:${r.id}`);
    const res = await cast.castToNativeCast(r, media);
    setBusy(null);
    if (res === 'remote') afterRemoteHandoff();
  };
  const doMatter = async (p: MatterCastingPlayer) => {
    setBusy(`matter:${p.id}`);
    setTvCode('');
    const r = await cast.castToMatter(p, media);
    setBusy(null);
    if (r === 'remote') afterRemoteHandoff();
  };
  const pairing = matter.pairing;
  const matterPrompt = pairing.step === 'enterTvCode' || pairing.step === 'showPhoneCode' || pairing.step === 'noApp';
  const doPair = async () => {
    setPairErr(null);
    const code = pairCode.trim().toUpperCase();
    if (!code) return;
    setBusy('pair');
    try {
      const m = await import('../../services/tv/tvReceiverService');
      await m.claimTvPairing(code);
      setPairCode(''); setPairOpen(false);
    } catch (e: any) {
      setPairErr(e?.message || 'That code did not work. Check the code on the TV.');
    } finally { setBusy(null); }
  };

  const ab = cast.abilities;
  const active = cast.activeDevice;
  const isActive = (p: string, id?: string) => cast.isCasting && active?.protocol === p && (!id || active?.id === id);

  const panel = (
    <motion.div
      ref={panelRef}
      role="dialog"
      aria-label="Cast to a TV or speaker"
      initial={isPhone ? { y: '100%' } : { opacity: 0, y: 12, scale: 0.98 }}
      animate={isPhone ? { y: 0 } : { opacity: 1, y: 0, scale: 1 }}
      exit={isPhone ? { y: '100%' } : { opacity: 0, y: 12, scale: 0.98 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={isPhone
        ? 'fixed inset-x-0 bottom-0 z-[10001] max-h-[78vh] flex flex-col rounded-t-3xl border-t border-white/10 pb-[env(safe-area-inset-bottom)]'
        : 'fixed right-4 bottom-24 z-[10001] w-[380px] max-h-[min(640px,calc(100vh-120px))] flex flex-col rounded-3xl border border-white/10'}
      style={{
        background: 'rgba(14,14,20,0.94)',
        backdropFilter: 'blur(24px) saturate(140%)',
        WebkitBackdropFilter: 'blur(24px) saturate(140%)',
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
      }}
    >
      {isPhone && <div className="mx-auto mt-2 mb-1 h-1 w-10 rounded-full bg-white/20" />}

      {/* Header: what's playing + close */}
      <div className="flex items-center gap-3 px-4 pt-3 pb-3 border-b border-white/[0.07]">
        <div className="w-11 h-11 rounded-xl overflow-hidden bg-white/5 shrink-0 grid place-items-center">
          {media.imageUrl ? <img src={media.imageUrl} alt="" className="w-full h-full object-cover" /> : <Cast size={18} className="text-white/50" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/40">Cast</div>
          <div className="text-[14px] font-semibold text-white truncate">{nothingPlaying ? 'Nothing playing' : media.title}</div>
          {media.artist && <div className="text-[12px] text-white/50 truncate">{media.artist}</div>}
        </div>
        <button type="button" onClick={close} aria-label="Close" className="p-2 rounded-full hover:bg-white/10 text-white/60 hover:text-white">
          <X size={18} />
        </button>
      </div>

      <div className="overflow-y-auto px-2.5 py-2.5 space-y-1">
        {/* Now casting */}
        {cast.isCasting && active && (
          <div className="mx-1 mb-2 p-3 rounded-2xl border border-[#00F5D4]/35 bg-[#00F5D4]/[0.07]">
            <div className="flex items-center gap-2.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-white truncate">Playing on {active.name}</div>
                <div className="text-[11px] text-white/50">{PROTOCOL_LABEL[active.protocol]}</div>
              </div>
              {(active.protocol === 'google_cast' || active.protocol === 'matter') && (
                <button type="button" onClick={cast.togglePlayPause} aria-label="Play or pause on TV" className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white">
                  {cast.remotePaused ? <Play size={14} /> : <Pause size={14} />}
                </button>
              )}
              <button type="button" onClick={() => void cast.stopCasting()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-red-500/25 text-white text-[12px] font-semibold">
                <Square size={11} /> Stop
              </button>
            </div>
            {active.protocol === 'google_cast' && (
              <div className="flex items-center gap-2.5 mt-3">
                <button type="button" onClick={cast.toggleMute} aria-label={cast.isMuted ? 'Unmute TV' : 'Mute TV'} className="text-white/60 hover:text-white">
                  {cast.isMuted || cast.volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
                <input
                  type="range" min={0} max={1} step={0.01}
                  value={cast.isMuted ? 0 : cast.volume}
                  onChange={(e) => cast.setVolume(parseFloat(e.target.value))}
                  aria-label="TV volume"
                  className="flex-1 h-1.5 appearance-none rounded-full cursor-pointer"
                  style={{ background: `linear-gradient(90deg, ${ACCENT} ${(cast.isMuted ? 0 : cast.volume) * 100}%, rgba(255,255,255,0.15) ${(cast.isMuted ? 0 : cast.volume) * 100}%)` }}
                />
              </div>
            )}
          </div>
        )}

        {cast.lastError && (
          <div className="mx-1 mb-1 flex items-start gap-2 p-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-[12px] text-red-200">
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            <span className="flex-1">{cast.lastError}</span>
            <button type="button" onClick={cast.clearError} aria-label="Dismiss" className="text-red-200/70 hover:text-white"><X size={13} /></button>
          </div>
        )}

        {nothingPlaying && !cast.isCasting && (
          <div className="mx-1 mb-1 p-2.5 rounded-xl bg-white/[0.04] text-[12px] text-white/55">
            Start a song, video, or channel, then pick where to play it.
          </div>
        )}

        {/* System pickers */}
        <div className="px-2 pt-1 pb-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-white/35">Cast from this device</div>

        {ab.nativeCast ? (
          <>
            {nativeCast.routes.length === 0 && (
              <Row
                icon={nativeCast.scanning ? <Loader2 size={18} className="animate-spin" /> : <Cast size={18} />}
                title="Google Cast"
                sub={nativeCast.scanning ? 'Looking for Chromecast, Google TV and Nest on this Wi-Fi…' : 'No Cast devices found on this Wi-Fi'}
                disabled
              />
            )}
            {nativeCast.routes.map(r => {
              const key = `gcast:${r.id}`;
              return (
                <Row
                  key={key}
                  icon={r.deviceType === 'tv' ? <Tv size={18} /> : <Cast size={18} />}
                  title={r.name}
                  sub={`Google Cast${r.isGroup ? ' · speaker group' : ''}${r.description ? ` · ${r.description}` : ''}`}
                  onClick={() => void doNativeCast(r)}
                  disabled={!hasMedia || (busy !== null && busy !== key)}
                  busy={busy === key}
                  active={isActive('google_cast', key)}
                />
              );
            })}
          </>
        ) : ab.googleCast ? (
          <Row
            icon={<Cast size={18} />}
            title="Google Cast"
            sub="Chromecast, Google TV, Nest, TVs with Chromecast built in"
            onClick={doGoogle}
            disabled={!hasMedia}
            busy={busy === 'google'}
            active={isActive('google_cast')}
          />
        ) : (
          <Row icon={<Cast size={18} />} title="Google Cast" sub="Open Plajah in Chrome or Edge to use Google Cast" disabled />
        )}

        {ab.airplay && (
          <Row
            icon={<Airplay size={18} />}
            title="AirPlay"
            sub="Apple TV, HomePod, and AirPlay TVs (Samsung, LG, Vizio, Sony)"
            onClick={() => cast.openAirPlay(media)}
            disabled={!hasMedia}
            active={isActive('airplay')}
          />
        )}

        {ab.remotePlayback && (
          <Row
            icon={<Smartphone size={18} />}
            title="Nearby TVs and speakers"
            sub="Your device's own cast list"
            onClick={() => void cast.openRemotePlayback(media)}
            disabled={!hasMedia}
            active={isActive('remote_playback')}
          />
        )}

        {/* Plajah TVs */}
        <div className="px-2 pt-3 pb-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-white/35">Plajah on your TV</div>
        {!signedIn ? (
          <div className="px-3 py-2 text-[12px] text-white/50">Sign in to see the TVs on your account.</div>
        ) : (
          <>
            {targets.length === 0 && (
              <div className="px-3 py-2 text-[12px] text-white/50 leading-relaxed">
                Open Plajah on a Samsung, LG, Fire TV, or Android TV signed in to your account and it shows up here. Someone else's TV? Pair it with the code on its screen.
              </div>
            )}
            {targets.map(t => {
              const key = `tv:${t.deviceId}`;
              return (
                <Row
                  key={t.kind === 'own' ? t.deviceId : `p_${t.code}`}
                  icon={<Tv size={18} />}
                  title={t.name}
                  sub={`${t.online ? 'Online' : 'Offline'}${t.kind === 'paired' ? ' · paired' : ''}`}
                  onClick={() => void doTv(t)}
                  disabled={!t.online || !hasMedia}
                  busy={busy === key}
                  active={isActive('plajah_tv', key)}
                  trailing={<span className={`w-2 h-2 rounded-full shrink-0 ${t.online ? 'bg-emerald-400' : 'bg-white/20'}`} />}
                />
              );
            })}
            {pairOpen ? (
              <form onSubmit={(e) => { e.preventDefault(); void doPair(); }} className="flex items-center gap-2 px-2 pt-1">
                <input
                  autoFocus
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                  placeholder="Code on the TV"
                  aria-label="TV pairing code"
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-black/40 border border-white/10 text-white text-[13px] font-mono uppercase tracking-widest outline-none focus:border-[#00F5D4]/60"
                />
                <button type="submit" disabled={busy === 'pair'} className="h-9 px-3.5 rounded-xl text-[12px] font-bold text-black" style={{ background: ACCENT }}>
                  {busy === 'pair' ? <Loader2 size={14} className="animate-spin" /> : 'Pair'}
                </button>
              </form>
            ) : (
              <button type="button" onClick={() => setPairOpen(true)} className="flex items-center gap-2 px-3 py-2 text-[12px] font-semibold text-white/60 hover:text-white">
                <KeyRound size={13} /> Pair a TV with a code
              </button>
            )}
            {pairErr && <div className="px-3 pb-1 text-[11.5px] text-red-300">{pairErr}</div>}
          </>
        )}

        {/* Matter TVs (native sender, Android app only) */}
        {ab.matter && (
          <>
            <div className="flex items-center gap-2 px-2 pt-3 pb-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-white/35">
              <span className="flex-1">Matter TVs</span>
              {matter.scanning
                ? <Loader2 size={11} className="animate-spin" aria-label="Looking for Matter TVs" />
                : (
                  <button type="button" onClick={() => void matterCastingService.startDiscovery()} className="normal-case tracking-normal text-[11px] text-white/50 hover:text-white">
                    Look again
                  </button>
                )}
            </div>
            {matter.players.length === 0 && (
              <div className="px-3 py-2 text-[12px] text-white/50 leading-relaxed">
                {matter.scanning
                  ? 'Looking for Fire TV and Matter TVs on this Wi-Fi…'
                  : 'No Matter TVs found. The TV must be on and on the same Wi-Fi as this phone.'}
              </div>
            )}
            {matter.players.map(p => {
              const key = `matter:${p.id}`;
              const thisPairing = pairing.step !== 'idle' && pairing.deviceId === p.id;
              return (
                <React.Fragment key={key}>
                  <Row
                    icon={<Wifi size={18} />}
                    title={p.name}
                    sub={p.isConnected ? 'Paired · Matter' : `Tap to pair${p.ipAddresses[0] ? ` · ${p.ipAddresses[0]}` : ''}`}
                    onClick={() => void doMatter(p)}
                    disabled={!hasMedia || busy !== null}
                    busy={busy === key && !matterPrompt}
                    active={isActive('matter', key)}
                  />
                  {thisPairing && pairing.step === 'enterTvCode' && (
                    <form
                      onSubmit={(e) => { e.preventDefault(); void matterCastingService.submitPasscode(tvCode); }}
                      className="mx-1 mb-1 p-2.5 rounded-xl bg-white/[0.04] space-y-2"
                    >
                      <div className="text-[12px] text-white/70">Type the code shown on {p.name}.</div>
                      <div className="flex items-center gap-2">
                        <input
                          autoFocus inputMode="numeric" autoComplete="one-time-code"
                          value={tvCode}
                          onChange={(e) => setTvCode(e.target.value.replace(/[^\d-]/g, '').slice(0, 9))}
                          placeholder="1234-5678"
                          aria-label="Code shown on the TV"
                          className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-black/40 border border-white/10 text-white text-[14px] font-mono tracking-widest outline-none focus:border-[#00F5D4]/60"
                        />
                        <button type="submit" disabled={tvCode.replace(/\D/g, '').length !== 8} className="h-9 px-3.5 rounded-xl text-[12px] font-bold text-black disabled:opacity-40" style={{ background: ACCENT }}>
                          Pair
                        </button>
                      </div>
                      {matter.error && <div className="text-[11.5px] text-red-300">{matter.error}</div>}
                      <button type="button" onClick={() => void matterCastingService.cancelPairing()} className="text-[11.5px] text-white/50 hover:text-white">Cancel</button>
                    </form>
                  )}
                  {thisPairing && pairing.step === 'showPhoneCode' && (
                    <div className="mx-1 mb-1 p-2.5 rounded-xl bg-white/[0.04]">
                      <div className="text-[12px] text-white/70">On {p.name}, accept Plajah and enter this code:</div>
                      <div className="my-1.5 text-[22px] font-mono font-bold tracking-[0.2em] text-[#00F5D4]">{pairing.passcode}</div>
                      <button type="button" onClick={() => void matterCastingService.cancelPairing()} className="text-[11.5px] text-white/50 hover:text-white">Cancel</button>
                    </div>
                  )}
                  {thisPairing && pairing.step === 'noApp' && (
                    <div className="mx-1 mb-1 p-2.5 rounded-xl bg-white/[0.04] text-[12px] text-white/70">
                      {p.name} does not have Plajah yet. Install it from the TV's app store if it asks, then try again.
                      <button type="button" onClick={() => void matterCastingService.cancelPairing()} className="block mt-1.5 text-[11.5px] text-white/50 hover:text-white">Cancel</button>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </>
        )}

        <div className="px-3 pt-2 pb-1 text-[11px] text-white/35 leading-relaxed">
          {ab.matter
            ? 'Samsung TVs: use AirPlay from an iPhone, iPad, or Mac, or open Plajah on the TV.'
            : 'Samsung TVs: use AirPlay from an iPhone, iPad, or Mac, or open Plajah on the TV. Matter TVs: open Plajah on the TV and pick it above, or cast from the Plajah Android app.'}
        </div>
      </div>
    </motion.div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <React.Fragment key="cast-sheet">
          {/* Phones get a light scrim to tap away; desktop keeps the page fully usable. */}
          {isPhone && (
            <motion.div
              key="cast-scrim"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[10000] bg-black/35"
              onClick={close}
            />
          )}
          {panel}
        </React.Fragment>
      )}
    </AnimatePresence>,
    document.body,
  );
};

export default CastingHubModal;
