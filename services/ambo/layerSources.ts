// layerSources — one adapter per layer content kind.
//
// Every source answers the same question: "give me your current frame as
// something drawImage can take". That single contract is what lets Ambo
// composite Pixels generators, Fabula video, dotLottie graphics, scripture and
// plain text in one stack without any of them knowing about each other.
//
// Sources are STATEFUL and long-lived. A background loop that keeps playing
// while slides change is only possible because the source outlives the slide
// that introduced it — see layerRenderer's reconcile().

import { otherAudioFactor, subscribeAudioPriority } from './audioPriority';
import { ReactivityConditioner, REACTIVITY_STRENGTH, getReactivityMode } from './audioReactivity';
import { FluxMusicSampler } from '../fabula/fluxMusic';
import { SILENT_AUDIO } from '../fabula/fluxNode';
import { amboAudio } from './amboAudioEngine';
import { bus as audioBus } from './audioBus';
import { attachVideo, BEFORE_SEEK, getVideoSyncRole, hasMaster as hasVideoMaster } from './videoSync';
import type { LayerContent } from './showModel';
import { lyricClockPos } from './showModel';
import { lyricStyleById, renderLyricFrame } from './lyricStyles';
import { proceduralScale, markTransientSpike } from './renderBudget';
import { createTelaTemplateSource, isMediaTemplate } from './telaTemplateSource';
import { renderScripture, scriptureLayoutById, transitionById } from './scriptureLayouts';
import { decoAlpha, type ScriptureState } from './scriptureKit';
import { getScriptureLook, subscribeScriptureLook } from './scriptureLook';
import { getScriptureReading, subscribeScriptureReading, syncActiveScriptureReading } from './autoScripture';
import { TypoScriptureBackground } from './typoScriptureBackground';
import { chapterContextFor } from './scriptureContext';
import { resolveTypoText, type TypoTextSource } from './typoText';
import { numParam, hexToRgb01 } from './visualizerParams';
import { genPalette } from '../../components/plajahPixels/engine/core/generatorPalettes';
// (scripture is drawn by scriptureLayouts via ScriptureSource)
import {
  createSlideBox, createScriptureBox, createScriptureWithReferenceBoxes,
  renderAutoFitText, autoFitFontSize, autoFlowText,
  SCRIPTURE_AUTO_FIT, DEFAULT_AUTO_FIT,
  type TextBoundingBox, type AutoFitConfig,
} from '../tela/textAutoFit';

import { FabulaGraphicSource, FabulaCgLiveSource } from './fabulaCgSource';
import { SharedVisualSource } from './sharedVisualSource';
import { hasNativePlayout, nativePath, takeNativeClip, warmNativeClip, type NativeClip } from './nativePlayout';
import { takeWarmVideo, warmImage, warmVideos, type WarmImage } from './mediaWarm';
import { parseVideoFields } from './slideTemplates/videoSlide';
import type { LayerSlot, LiveStack } from './showModel';

export interface LayerSource {
  readonly kind: string;
  /** Current frame, or null when not ready yet. */
  frame(timeSec: number): CanvasImageSource | null;
  /** Natural size, when known — lets the compositor letterbox correctly. */
  size(): { w: number; h: number } | null;
  /** True once there is something worth showing. */
  ready(): boolean;
  /** True when it will never have a picture (missing file, blocked host): stop waiting for it. */
  failed?(): boolean;
  /** Update internal render target dimensions in-place without rebuilding state. */
  resize?(w: number, h: number): void;
  dispose(): void;
}

/**
 * Scales an output frame size proportionally so the longest edge is at most `maxEdge`
 * while preserving the exact output aspect ratio (preventing drawCover crop on non-16:9 displays).
 */
export function scaleVisualizerSize(fw: number, fh: number, maxEdge = 1280): { w: number; h: number } {
  const safeW = Math.max(2, fw || 1280);
  const safeH = Math.max(2, fh || 720);
  const s = Math.min(1, maxEdge / Math.max(safeW, safeH, 1));
  return {
    w: Math.max(2, Math.round(safeW * s)),
    h: Math.max(2, Math.round(safeH * s)),
  };
}

const off = (w: number, h: number): HTMLCanvasElement => {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  return { width: w, height: h, getContext: () => null } as any;
};

// ── Text ─────────────────────────────────────────────────────────────────────

/** Greedy wrap at a pixel budget — the renderer's own, independent of slide splitting. */
function wrapToWidth(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const probe = line ? `${line} ${w}` : w;
    if (ctx.measureText(probe).width <= maxW || !line) line = probe;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}

export class TextSource implements LayerSource {
  readonly kind = 'TEXT';
  private canvas: HTMLCanvasElement;
  private dirty = true;
  private last = '';

  constructor(private content: Extract<LayerContent, { kind: 'TEXT' }>, private w = 1920, private h = 1080) {
    this.canvas = off(w, h);
  }

  update(content: Extract<LayerContent, { kind: 'TEXT' }>) {
    this.content = content;
    this.dirty = true;
  }

  private render() {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, this.w, this.h);

    const s = this.content.style ?? {};
    const family = s.font ?? '"Palatino Linotype", Palatino, Georgia, serif';
    const text = this.content.blocks.map(b => b.text).join('\n');

    // Authored sizes/boxes live on the 1920×1080 artboard (like freeform slides):
    // scale them uniformly to this frame so text matches the slide on every output.
    const k = Math.min(this.w / 1920, this.h / 1080);
    const ox = (this.w - 1920 * k) / 2, oy = (this.h - 1080 * k) / 2;
    const b = (s as { boundingBox?: TextBoundingBox }).boundingBox;
    const box: TextBoundingBox = b
      ? { ...b, x: b.x * k + ox, y: b.y * k + oy, w: b.w * k, h: b.h * k }
      : createSlideBox(this.w, this.h, 0.05);
    const size = s.size != null ? Math.round(s.size * k) : undefined;
    const config: AutoFitConfig = {
      ...DEFAULT_AUTO_FIT,
      preferredFontSize: size ?? Math.round(this.h * 0.09),
      minFontSize: Math.round(this.h * 0.028),
      maxFontSize: size ?? Math.round(this.h * 0.12),
      lineHeight: s.lineHeight ?? 1.32,
      maxLines: s.maxLines ?? 0,
      enabled: s.autoFit !== false,
    };

    renderAutoFitText(ctx, text, box, config, {
      fontFamily: family,
      color: s.color ?? '#ffffff',
      align: (s.align ?? 'center') as CanvasTextAlign,
      shadow: s.shadow !== false,
      outline: s.outline,
    });

    this.last = text;
    this.dirty = false;
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.canvas.width = w; this.canvas.height = h;
    this.dirty = true;
  }

  frame() {
    if (this.dirty) this.render();
    return this.canvas;
  }
  size() { return { w: this.w, h: this.h }; }
  ready() { return true; }
  dispose() { /* canvas is GC'd */ }
}

// ── Scripture — reuses the ONE renderer the switcher already uses ────────────

/** Draw parts (art with its blend, then words, then any crossfade) into one picture. */
function mergeParts(ctx: CanvasRenderingContext2D, parts: Array<{ img: CanvasImageSource; blend?: GlobalCompositeOperation; alpha?: number }>, w: number, h: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, w, h);
  for (const p of parts) {
    ctx.globalAlpha = p.alpha ?? 1;
    // Blend modes act on what is beneath in the stack, which a lone picture does not have.
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(p.img, 0, 0, w, h);
  }
  ctx.globalAlpha = 1;
}


export class ScriptureSource implements LayerSource {
  readonly kind = 'SCRIPTURE';
  private canvas: HTMLCanvasElement;
  private prev: HTMLCanvasElement | null = null;   // outgoing frame during a LOOK change crossfade
  /** Text-only verse change: the outgoing verse, animated out over a held background. */
  private swapFrom: { text: string; reference: string; translation?: string } | null = null;
  private swapAt = 0;
  private swapMs = 0;
  /** Blend mode output: background art and text rendered as separate parts. */
  private bgCanvas: HTMLCanvasElement | null = null;
  private textCanvas: HTMLCanvasElement | null = null;
  private lastParts: Array<{ img: CanvasImageSource; blend?: GlobalCompositeOperation; alpha?: number }> | null = null;
  private born = frameNow();
  private changeAt = 0;
  private exitAt = 0;
  private exitMs = 0;
  private dirty = true;
  private typo: TypoScriptureBackground | null = null;
  /** Live Pixels generator for looks that declare `generator`. */
  private gen: LayerSource | null = null;
  private genMode = '';
  private offLook: () => void;
  private offReading: () => void;
  private static readonly VERSE_XFADE_MS = 350;
  /** The chapter's other verses from Lectio, for typographic backgrounds. */
  private context: string[] | null = null;
  private contextKey = '';
  /** Background motion clock + smoothed rate (eases between hold and transition speeds). */
  private mt = 0;
  private rate = 1;
  private lastNow = 0;

  constructor(private content: Extract<LayerContent, { kind: 'SCRIPTURE' }>, private w = 1920, private h = 1080) {
    this.canvas = off(w, h);
    // A look change (layout/transition/accent) repaints every screen showing it.
    this.shownLayout = this.layoutId();
    this.offLook = subscribeScriptureLook(() => {
      // Changing the default look while this verse is up: crossfade to the new one.
      if (this.layoutId() !== this.shownLayout) this.beginLookFade();
      this.dirty = true; this.syncTypo();
    });
    this.offReading = subscribeScriptureReading(() => {
      this.dirty = true;
    });
    this.syncTypo();
    this.loadContext();
    if (this.content.reference) {
      void syncActiveScriptureReading({ reference: this.content.reference, refId: this.content.refId, translation: this.content.translation }, this.content.translation);
    }
  }

  /** The layout last drawn — a change in what layoutId() resolves to starts a crossfade. */
  private shownLayout = '';
  private beginLookFade() {
    this.shownLayout = this.layoutId();
    if (typeof document === 'undefined') return;
    this.snapshotPrev();
    this.changeAt = frameNow();
  }

  /** The picture on screen now (art + words), held for a look-change crossfade. */
  private snapshotPrev() {
    const prev = off(this.w, this.h);
    const pc = prev.getContext('2d');
    if (pc && this.lastParts) mergeParts(pc, this.lastParts.filter(p => p.img !== this.prev), this.w, this.h);
    this.prev = prev;
  }

  /** Ask Lectio for the rest of the chapter (cached there; async). */
  private loadContext() {
    const key = `${this.content.reference}|${this.content.translation ?? ''}`;
    if (key === this.contextKey) return;
    this.contextKey = key;
    void chapterContextFor(this.content.reference, this.content.translation).then(ctx => {
      if (this.contextKey !== key || !ctx) return;
      this.context = ctx.others.map(v => `${v.verse} ${v.text}`);
      this.dirty = true;
      if (this.typo && this.context.length) this.typo.setText(ctx.others.slice(0, 6).map(v => v.text).join(' '));
    });
  }

  private text() { return (this.content.lines ?? []).join(' ').replace(/\s+/g, ' ').trim(); }
  private layoutId() { return this.content.layoutId ?? getScriptureLook().layoutId; }
  private transition() { return this.content.transition ?? getScriptureLook().transition; }
  private accent() { return this.content.accent ?? getScriptureLook().accent; }

  /** Start/stop the TYPO-engine background when the layout wants one. */
  private syncTypo() {
    if (typeof document === 'undefined') return;
    const vol = scriptureLayoutById(this.layoutId()).typoVolume;
    if (vol && !this.typo) this.typo = new TypoScriptureBackground(this.w, this.h, vol, this.context?.length ? this.context.slice(0, 6).join(' ') : this.text());
    else if (!vol && this.typo) { this.typo.dispose(); this.typo = null; }
    // Pixels generator background (half-res: it's atmosphere behind type).
    const mode = scriptureLayoutById(this.layoutId()).generator || '';
    if (mode !== this.genMode) {
      this.gen?.dispose(); this.gen = null; this.genMode = mode;
      // Shared with every other monitor showing this look (one GPU instance per window).
      if (mode) this.gen = createSource({ kind: 'GENERATOR', mode } as any, { w: Math.min(960, Math.round(this.w / 2)), h: Math.min(540, Math.round(this.h / 2)) });
    }
  }

  update(content: Extract<LayerContent, { kind: 'SCRIPTURE' }>) {
    const textChanged = (content.lines ?? []).join('|') !== (this.content.lines ?? []).join('|') || content.reference !== this.content.reference;
    const lookChanged = content.layoutId !== this.content.layoutId;
    if (typeof document !== 'undefined') {
      if (lookChanged) {
        // A different look: crossfade the whole frame.
        this.snapshotPrev();
        this.changeAt = frameNow();
        this.shownLayout = content.layoutId ?? getScriptureLook().layoutId;
      } else if (textChanged) {
        // Verse → verse: ONLY the text transitions; the background stays up.
        this.swapFrom = { text: this.text(), reference: this.content.reference ?? '', translation: this.content.translation };
        this.swapAt = frameNow();
        const vt = transitionById(content.verseTransition ?? getScriptureLook().verseTransition);
        this.swapMs = Math.max(350, vt.inSec * 800);
      }
    }
    this.content = content;
    this.dirty = true;
    if (textChanged || lookChanged) {
      this.syncTypo();
      this.loadContext();
      if (content.reference) {
        void syncActiveScriptureReading({ reference: content.reference, refId: content.refId, translation: content.translation }, content.translation);
      }
    }
  }

  private blend(): { mode: GlobalCompositeOperation; alpha: number } {
    const mode = (this.content.bgBlend ?? getScriptureLook().bgBlend ?? 'normal') as string;
    const alpha = this.content.bgOpacity ?? getScriptureLook().bgOpacity ?? 1;
    return { mode: (mode === 'normal' ? 'source-over' : mode) as GlobalCompositeOperation, alpha };
  }

  /**
   * At full quality: one picture, drawn exactly as the look was designed. Under load (or for a blend
   * mode): the look's ART renders at the render budget's scale — it is atmosphere, and ~90% of a
   * look's cost — while its WORDS rasterise at full resolution on their own layer in the same draw
   * (ScriptureState.textLayer). Before, scripture had no way to shed load at all once frame-skipping
   * went: 71 of 84 looks ran over 8 ms a frame at 1080p on an iGPU, and verse transitions stuttered
   * on any GPU that could not keep up.
   */
  parts(): Array<{ img: CanvasImageSource; blend?: GlobalCompositeOperation; alpha?: number }> | null {
    return this.render();
  }

  /** Called by LayerRenderer when the slot is cleared: play the exit, return its length. */
  beginExit(): number {
    this.exitAt = frameNow();
    this.exitMs = transitionById(this.transition()).outSec * 1000;
    return this.exitMs;
  }

  /** One merged picture, for consumers that do not composite parts (ghost exits, thumbnails). */
  frame() {
    const parts = this.render();
    const ctx = this.canvas.getContext('2d');
    if (!ctx || !parts) return null;
    mergeParts(ctx, parts, this.w, this.h);
    return this.canvas;
  }

  private render(): Array<{ img: CanvasImageSource; blend?: GlobalCompositeOperation; alpha?: number }> | null {
    if (typeof document === 'undefined') return null;
    const now = frameNow();
    const layout = scriptureLayoutById(this.layoutId());
    const tr = transitionById(this.transition());
    const t = Math.max(0, (now - this.born) / 1000);
    const enterP = Math.min(1, t / tr.inSec);
    const exitP = this.exitAt ? Math.min(1, Math.max(0, (now - this.exitAt) / Math.max(1, this.exitMs))) : 0;
    const xfading = !!this.prev && now - this.changeAt < ScriptureSource.VERSE_XFADE_MS;
    // Motion clock: subtle–moderate while the verse holds, dynamic through
    // entrances, exits and verse changes; eased so speed never jumps.
    const dt = this.lastNow ? Math.min(0.1, Math.max(0, (now - this.lastNow) / 1000)) : 0;
    this.lastNow = now;
    const target = 1 + 3 * (1 - enterP) + 3 * exitP + (xfading ? 1.6 : 0);
    this.rate += (target - this.rate) * Math.min(1, dt * 6);
    this.mt += dt * this.rate;
    const settled = enterP >= 1 && !exitP && !xfading && !layout.animated && !this.typo && !this.gen && !this.swapFrom;
    if (settled && !this.dirty && this.lastParts) return this.lastParts;

    const rd = getScriptureReading();
    const matchesReading = rd && (
      (this.content.refId && rd.refId === this.content.refId) ||
      (this.content.reference && rd.reference.toLowerCase() === this.content.reference.toLowerCase())
    );
    const base: ScriptureState = {
      w: this.w, h: this.h, t,
      text: this.text(),
      lines: this.content.lines,
      reference: this.content.reference ?? '',
      translation: this.content.translation,
      copyright: this.content.copyright,
      accent: this.accent(),
      refScale: (this.content as any).refScale ?? getScriptureLook().refScale,
      enterP, exitP,
      transition: tr.id,
      typoFrame: this.typo?.frame(now) ?? null,
      context: this.context ?? undefined,
      mt: this.mt,
      genFrame: this.gen ? (this.gen.frame(t) as CanvasImageSource | null) : null,
      highlightWord: matchesReading ? rd.globalWordIndex : undefined,
    };
    // Text-only verse swap in progress?
    const swapP = this.swapFrom ? Math.min(1, Math.max(0, (now - this.swapAt) / Math.max(1, this.swapMs))) : 1;
    if (this.swapFrom && swapP >= 1) this.swapFrom = null;
    const vt = transitionById(this.content.verseTransition ?? getScriptureLook().verseTransition).id;
    const heldDeco = decoAlpha(base);

    const b = this.blend();
    const blended = !(b.mode === 'source-over' && b.alpha >= 1);
    // Under load the look's art renders smaller (it is ~90% of a look's cost); the words never do.
    const k = proceduralScale();
    const split = blended || k < 0.999;
    const aw = split ? Math.max(2, Math.round(this.w * k)) : this.w, ah = split ? Math.max(2, Math.round(this.h * k)) : this.h;
    const art = this.bgCanvas ?? (this.bgCanvas = off(aw, ah));
    if (art.width !== aw || art.height !== ah) { art.width = aw; art.height = ah; }
    const ac = art.getContext('2d');
    if (!ac) return null;
    ac.setTransform(1, 0, 0, 1, 0, 0);
    ac.clearRect(0, 0, aw, ah);
    let words: HTMLCanvasElement | null = null;
    let textLayer: ScriptureState['textLayer'];
    if (split) {
      words = this.textCanvas ?? (this.textCanvas = off(this.w, this.h));
      if (words.width !== this.w || words.height !== this.h) { words.width = this.w; words.height = this.h; }
      const tc = words.getContext('2d');
      if (!tc) return null;
      tc.setTransform(1, 0, 0, 1, 0, 0);
      tc.globalAlpha = 1;
      tc.clearRect(0, 0, this.w, this.h);
      textLayer = { ctx: tc, w: this.w, h: this.h, k: aw / this.w };
      ac.setTransform(aw / this.w, 0, 0, ah / this.h, 0, 0);
    }
    // One draw: art onto the (possibly smaller) art canvas, words onto the full-size words layer.
    const st: ScriptureState = textLayer ? { ...base, textLayer } : base;
    if (this.swapFrom) {
      renderScripture(ac, layout.id, { ...st, decoP: heldDeco, enterP: swapP, exitP: 0, transition: vt });
      renderScripture(ac, layout.id, { ...st, text: this.swapFrom.text, reference: this.swapFrom.reference, translation: this.swapFrom.translation, decoP: 0, enterP: 1, exitP: swapP, transition: vt, highlightWord: undefined });
    } else {
      renderScripture(ac, layout.id, st);
    }
    ac.setTransform(1, 0, 0, 1, 0, 0);
    if (words) { const tc = words.getContext('2d'); tc?.setTransform(1, 0, 0, 1, 0, 0); }

    const out: Array<{ img: CanvasImageSource; blend?: GlobalCompositeOperation; alpha?: number }> = words
      ? [{ img: art, blend: b.mode, alpha: b.alpha }, { img: words }]
      : [{ img: art }];
    // Look change: fade the previous look's picture out over the new one.
    if (xfading && this.prev) out.push({ img: this.prev, alpha: Math.max(0, 1 - (now - this.changeAt) / ScriptureSource.VERSE_XFADE_MS) });
    else if (this.prev && !xfading) this.prev = null;
    this.lastParts = out;
    this.dirty = false;
    return out;
  }

  /** Re-lay the verse out at a new output size without restarting its look. */
  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.canvas.width = w; this.canvas.height = h;
    this.prev = null; this.bgCanvas = null; this.textCanvas = null; this.lastParts = null;
    if (this.typo) { this.typo.dispose(); this.typo = null; }
    this.gen?.resize?.(Math.min(960, Math.round(w / 2)), Math.min(540, Math.round(h / 2)));
    this.syncTypo();
    this.dirty = true;
  }
  size() { return { w: this.w, h: this.h }; }
  ready() { return !!(this.content.lines?.length); }
  dispose() { this.offLook(); this.offReading(); this.typo?.dispose(); this.typo = null; this.gen?.dispose(); this.gen = null; }
}

// ── Image ────────────────────────────────────────────────────────────────────

export class ImageSource implements LayerSource {
  readonly kind = 'IMAGE';
  /** Shared with every renderer in this window, and usually decoded already: it was cued first. */
  private img: WarmImage;

  constructor(src: string) { this.img = warmImage(src); }

  frame() { return this.img.ok ? this.img.el : null; }
  size() { return this.img.ok ? { w: this.img.el.naturalWidth, h: this.img.el.naturalHeight } : null; }
  ready() { return this.img.ok; }
  failed() { return this.img.failed; }
  dispose() { /* the warm cache owns the element */ }
}

// ── Video ────────────────────────────────────────────────────────────────────

export class VideoSource implements LayerSource {
  readonly kind = 'VIDEO';
  readonly el: HTMLVideoElement;
  private routed = false;
  private disposed = false;
  private hls: { destroy(): void } | null = null;
  private detachSync: () => void = () => {};

  /** Set when the Windows engine plays this clip under the page: there is nothing here to draw. */
  readonly clip: NativeClip | null;

  constructor(content: Extract<LayerContent, { kind: 'VIDEO' }>, audioEnabled = false, native = false) {
    this.clip = native ? takeNativeClip(content.src, content.inSec) : null;
    const warm = this.clip ? this.clip as unknown as HTMLVideoElement : audioEnabled || getVideoSyncRole() === 'follower' ? takeWarmVideo(content.src) : null; // Program's, never a monitor's
    const v: HTMLVideoElement = warm ?? (typeof document !== 'undefined'
      ? markStageMedia(document.createElement('video'))
      : ({ crossOrigin: '', playsInline: true, loop: true, muted: true, volume: 0, src: '', currentTime: 0, readyState: 0, videoWidth: 1920, videoHeight: 1080, play: () => Promise.resolve(), pause: () => {}, load: () => {} } as any));
    v.crossOrigin = 'anonymous';
    v.playsInline = true;
    v.loop = content.loop ?? true;
    // When audioEnabled is true (Studio Program Monitor), video plays audio unless explicitly muted.
    // When audioEnabled is false (Preview, secondary screens), keep video muted to prevent audio doubling.
    v.muted = audioEnabled ? (content.muted ?? false) : true;
    v.volume = audioEnabled ? (content.volume ?? 1.0) : 0;
    // The one window that makes sound routes the video's audio through the
    // Ambo mixer (Video channel) — metered, limited, and feeding visualizers.
    // A second audible renderer of the same clip (device monitors, multiview) is a
    // SHADOW of the first: silent and unrouted, so the room never hears it twice.
    const shadow = audioEnabled && hasVideoMaster(content.src);
    if (audioEnabled && !shadow && typeof document !== 'undefined') this.routed = amboAudio.attachElement(v, 'video');
    if (!warm) this.setSrc(v, content.src);
    if (content.inSec && Math.abs(v.currentTime - content.inSec) > 0.05) v.currentTime = content.inSec;
    void v.play().catch(() => { /* autoplay blocked until a gesture */ });
    // ONE clock: the audible studio Program clip is the authority; output windows
    // follow it; the studio preview free-runs but stays commandable by the transport bar.
    this.detachSync = attachVideo(v, { key: content.src, master: audioEnabled });

    // LoopDeck auto-advance support: dispatch ambo:video-loop when video completes a full loop iteration
    if (typeof window !== 'undefined' && typeof v.addEventListener === 'function' && getVideoSyncRole() === 'studio') {
      let lastTime = 0;
      v.addEventListener('timeupdate', () => {
        if (!v.seeking && v.currentTime < lastTime - 0.4 && lastTime > 0.5) {
          window.dispatchEvent(new CustomEvent('ambo:video-loop', { detail: { src: content.src, duration: v.duration } }));
        }
        lastTime = v.currentTime;
      });
      v.addEventListener('ended', () => {
        window.dispatchEvent(new CustomEvent('ambo:video-loop', { detail: { src: content.src, duration: v.duration, ended: true } }));
      });
    }

    this.el = v;
    if (!this.clip) v.addEventListener?.(BEFORE_SEEK, this.hold);
  }

  /** Mux / Reello streams are HLS: Chromium has no native HLS, so attach hls.js there. */
  private setSrc(v: HTMLVideoElement, src: string) {
    const isHls = /\.m3u8(\?|#|$)/i.test(src);
    const native = typeof v.canPlayType === 'function' && v.canPlayType('application/vnd.apple.mpegurl') !== '';
    if (!isHls || native || typeof document === 'undefined') { v.src = src; return; }
    void import('hls.js').then(({ default: Hls }) => {
      if (this.disposed) return;
      if (!Hls.isSupported()) { v.src = src; return; }
      const h = new Hls({ enableWorker: true });
      this.hls = h;
      h.loadSource(src);
      h.attachMedia(v);
      h.on(Hls.Events.MANIFEST_PARSED, () => { void v.play().catch(() => { /* */ }); });
    }).catch(() => { v.src = src; });
  }

  /** The last picture before a seek or a loop: a seeking video draws nothing, which showed as black. */
  private held: HTMLCanvasElement | null = null;
  private hold = () => {
    const v = this.el;
    if (v.readyState < 2 || !v.videoWidth || typeof document === 'undefined') return;
    const c = this.held ?? (this.held = document.createElement('canvas'));
    if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; }
    try { c.getContext('2d')?.drawImage(v, 0, 0); } catch { /* keep the one before */ }
  };

  frame() {
    const v = this.el;
    if (this.clip) return null;
    if (v.readyState < 2) return this.held;
    // The browser wraps a looping clip with a seek of its own, and does not say so beforehand.
    if (v.loop && v.duration - v.currentTime < 0.12) this.hold();
    return v;
  }
  size() { return this.el.videoWidth ? { w: this.el.videoWidth, h: this.el.videoHeight } : null; }
  ready() { return this.el.readyState >= 2; }
  failed() { return !!this.el.error; }
  dispose() {
    this.disposed = true;
    this.el.removeEventListener?.(BEFORE_SEEK, this.hold);
    this.held = null;
    this.detachSync();
    try { this.hls?.destroy(); this.hls = null; } catch { /* */ }
    try { this.el.pause(); this.el.removeAttribute?.('src'); this.el.load(); } catch { /* */ }
    if (this.routed) amboAudio.detachElement(this.el);
  }
}

// ── Lottie — dotLottie renders straight to a canvas ─────────────────────────

export class LottieSource implements LayerSource {
  readonly kind = 'LOTTIE';
  private canvas: HTMLCanvasElement;
  private player: any = null;
  private ok = false;

  constructor(content: Extract<LayerContent, { kind: 'LOTTIE' }>, w = 1920, h = 1080) {
    this.canvas = off(w, h);
    void (async () => {
      try {
        const mod: any = await import('@lottiefiles/dotlottie-web');
        const Ctor = mod.DotLottie ?? mod.default?.DotLottie;
        if (!Ctor) return;
        this.player = new Ctor({
          canvas: this.canvas,
          src: content.src,
          loop: content.loop ?? true,
          autoplay: true,
          speed: content.speed ?? 1,
        });
        this.ok = true;
      } catch { this.ok = false; }
    })();
  }

  frame() { return this.ok ? this.canvas : null; }
  size() { return { w: this.canvas.width, h: this.canvas.height }; }
  ready() { return this.ok; }
  dispose() { try { this.player?.destroy?.(); } catch { /* */ } }
}

// ── Generator — Pixels' GLSL backgrounds, on their own GL canvas ────────────
//
// GeneratorRenderer draws into a pooled FBO texture, so a tiny present pass
// blits that texture onto the canvas the 2D compositor can drawImage.
//
// A GENERATOR `mode` can be any visualizer the library lists, so the source
// picks a render path per mode:
//   · gen      — a Pixels GEN_GLSL mode (GeneratorRenderer)
//   · flux     — a Flux three.js scene (FLUX_*; shared renderFluxLatest env)
//   · gl       — a Studio GL preset (STUDIO_PLASMA / STUDIO_RAYMARCH; GLRenderer)
//   · milkdrop — `MILKDROP:<preset name>` (butterchurn via milkdropDriver)
//   · fallback — anything else: an honest labelled card, never a black box.

const PRESENT_VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2);
  gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

const PRESENT_FS = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform vec2 uRes;
out vec4 o; void main(){ o = texture(uTex, gl_FragCoord.xy/uRes); }`;

export const MILKDROP_PREFIX = 'MILKDROP:';
/** `TYPO:<volume key>` — one of Chora's kinetic-typography volumes, audio-reactive. */
export const TYPO_PREFIX = 'TYPO:';

/** Legacy / placeholder mode names that older shows and the DJ injector use. */
const GEN_MODE_ALIASES: Record<string, string> = {
  AUDIO_WAVE_SPECTRUM: 'SPECTRUM',
  FLUX: 'FLUX_FIELD',
  SHADER: 'KALEIDOSCOPE',
  MILKDROP: MILKDROP_PREFIX,
  BUTTERCHURN_COSMIC: MILKDROP_PREFIX,
  BUTTERCHURN_ACID: MILKDROP_PREFIX,
  BUTTERCHURN_NEON: MILKDROP_PREFIX,
  BUTTERCHURN_LORENZ: MILKDROP_PREFIX,
};

export function normalizeGeneratorMode(mode: string | undefined | null): string {
  const m = (mode || '').trim();
  return GEN_MODE_ALIASES[m] ?? m;
}

/** "STUDIO_AURORA" → "Studio Aurora"; "MILKDROP:Geiss - X" → "Geiss - X". */
function humanizeMode(mode: string): string {
  if (mode.startsWith(MILKDROP_PREFIX)) return mode.slice(MILKDROP_PREFIX.length) || 'Milkdrop';
  if (mode.length > 48 || /[\n{;]/.test(mode)) return 'Custom visual';
  return mode.toLowerCase().split(/[_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Visualizer';
}

// Visualizers with no analyser connected still get gentle synthetic "idle"
// audio, so a reactive mode on an empty stage moves instead of sitting dead.
const synthFreq = new Uint8Array(256);
const synthWave = new Uint8Array(256);
function synthAudio(t: number) {
  for (let i = 0; i < 256; i++) {
    synthFreq[i] = Math.max(0, Math.min(255, 120 * Math.exp(-i / 42) * (0.6 + 0.4 * Math.sin(t * 2.2 - i * 0.05)) + 20));
    synthWave[i] = Math.max(0, Math.min(255, 128 + 48 * Math.sin(t * 6 + i * 0.19) * (0.6 + 0.4 * Math.sin(t * 0.7))));
  }
  return { freq: synthFreq, wave: synthWave };
}

// Real mix → visuals, with an idle floor: as the Ambo master goes silent the
// synthetic motion fades in, so a visual reacts to music when there is music
// and still breathes (rather than freezing) when there isn't.
const liveFreq = new Uint8Array(256), liveWave = new Uint8Array(256);
const rawFreq = new Uint8Array(1024), rawWave = new Uint8Array(2048);
let liveStamp = -1;
function readLive(analyser: AnalyserNode, t: number): { freq: Uint8Array; wave: Uint8Array; level: number } {
  if (liveStamp === t) return { freq: liveFreq, wave: liveWave, level: liveLevel };
  const nb = Math.min(1024, analyser.frequencyBinCount), nw = Math.min(2048, analyser.fftSize);
  const f = rawFreq.subarray(0, nb), w = rawWave.subarray(0, nw);
  analyser.getByteFrequencyData(f);
  analyser.getByteTimeDomainData(w);
  let sum = 0;
  for (let i = 0; i < 256; i++) { liveFreq[i] = f[Math.min(nb - 1, i)]; sum += liveFreq[i]; }
  for (let i = 0; i < 256; i++) liveWave[i] = w[Math.floor((i / 256) * nw)];
  const level = sum / 256 / 255;
  // Stretch each frequency group between its own floor and ceiling so the visuals MOVE with the
  // music (raw analyser bytes sit high and barely vary — see audioReactivity.ts). Silence is left alone.
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (level > 0.012) {
    reactivity.strength = REACTIVITY_STRENGTH[getReactivityMode()];
    const b = reactivity.apply(liveFreq, Math.min(0.25, (nowMs - reactivityAt) / 1000 || 0.016));
    liveBeat = b.pulse;
  } else { liveBeat = Math.max(0, liveBeat - 0.05); if (level < 0.004) reactivity.reset(); }
  reactivityAt = nowMs;
  // 0 → fully idle, 1 → fully live (crossover around a quiet room's floor)
  const live = Math.min(1, level / 0.06);
  if (live < 1) {
    const s = synthAudio(t);
    const k = (1 - live) * 0.65;
    for (let i = 0; i < 256; i++) {
      liveFreq[i] = Math.min(255, liveFreq[i] + s.freq[i] * k);
      liveWave[i] = Math.round(liveWave[i] * live + (128 + (s.wave[i] - 128) * k) * (1 - live));
    }
  }
  liveLevel = level;
  liveStamp = t;
  return { freq: liveFreq, wave: liveWave, level };
}
let liveLevel = 0;
let liveBeat = 0;
let reactivityAt = 0;
const reactivity = new ReactivityConditioner();

function feedAudioTexture(audio: any, analyser: AnalyserNode | null, t: number) {
  if (!audio) return;
  try {
    if (analyser) {
      const l = readLive(analyser, t);
      audio.updateFromArrays(l.freq, l.wave, 48000);
      return;
    }
    const s = synthAudio(t);
    audio.updateFromArrays(s.freq, s.wave, 48000);
  } catch { /* audio is optional */ }
}

function bandsFrom(analyser: AnalyserNode | null, t: number) {
  if (analyser) {
    try {
      const f = readLive(analyser, t).freq;
      const avg = (a: number, b: number) => { let s = 0; const e = Math.min(f.length, b); for (let i = a; i < e; i++) s += f[i]; return e > a ? s / (e - a) / 255 : 0; };
      const bass = avg(0, 8), mid = avg(8, 64), treble = avg(64, 256);
      return { bass, mid, treble, level: (bass + mid + treble) / 3, beat: liveBeat };
    } catch { /* fall through */ }
  }
  const bass = 0.35 + 0.2 * Math.sin(t * 2.1), mid = 0.3 + 0.15 * Math.sin(t * 1.3 + 1), treble = 0.22 + 0.1 * Math.sin(t * 3.1 + 2);
  return { bass, mid, treble, level: (bass + mid + treble) / 3, beat: 0 };
}

/** Free a WebGL context NOW rather than at GC — browsers cap live contexts at ~16. */
function loseGL(gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined) {
  try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* */ }
}

/** Honest "can't render this here" card — labelled, gently animated, never black. */
function drawFallbackCard(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, title: string, note: string) {
  const a = t * 0.35;
  const grad = ctx.createLinearGradient(w * (0.5 + 0.4 * Math.sin(a)), 0, w * (0.5 + 0.4 * Math.cos(a * 0.7)), h);
  grad.addColorStop(0, '#100720');
  grad.addColorStop(0.45, '#2a1040');
  grad.addColorStop(1, '#061727');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(0, 218, 243, 0.07)';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.55);
  for (let x = 0; x <= w; x += 24) ctx.lineTo(x, h * 0.55 + Math.sin(x * 0.006 + a * 2) * h * 0.06);
  ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
  const s = Math.max(10, Math.round(h * 0.055));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = `600 ${s}px system-ui, sans-serif`;
  ctx.fillText(title.length > 40 ? title.slice(0, 38) + '…' : title, w / 2, h * 0.44);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = `500 ${Math.round(s * 0.6)}px system-ui, sans-serif`;
  ctx.fillText(note, w / 2, h * 0.44 + s * 1.3);
}

/** While a visualizer is still loading (lazy modules, three.js, butterchurn), show
 *  a labelled card after a short grace period instead of a black hole. */
function pendingFrame(holder: { pendingCanvas?: HTMLCanvasElement | null; w: number; h: number; bornAt: number }, t: number, title: string): HTMLCanvasElement | null {
  if (Date.now() - holder.bornAt < 400) return null;
  if (!holder.pendingCanvas) holder.pendingCanvas = off(holder.w, holder.h);
  const ctx = holder.pendingCanvas.getContext('2d');
  if (!ctx) return null;
  drawFallbackCard(ctx, holder.w, holder.h, t, title, 'Loading visual…');
  return holder.pendingCanvas;
}

// One wall clock for every Flux consumer: the three.js env (and its camera
// director) is shared, so feeding it several unrelated clocks makes it jitter.
const fluxT0 = typeof performance !== 'undefined' ? performance.now() : 0;
const fluxClock = () => ((typeof performance !== 'undefined' ? performance.now() : 0) - fluxT0) / 1000;

// Milkdrop needs an AudioContext to construct even when we inject waveforms;
// one suspended context is shared instead of one per source.
let sharedMilkdropCtx: AudioContext | null = null;
function milkdropAudioCtx(): AudioContext | null {
  if (sharedMilkdropCtx) return sharedMilkdropCtx;
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    sharedMilkdropCtx = AC ? new AC() : null;
  } catch { sharedMilkdropCtx = null; }
  return sharedMilkdropCtx;
}

type GenPath = 'pending' | 'gen' | 'flux' | 'gl' | 'milkdrop' | 'typo' | 'fallback';

// ── Shared Persistent WebGL2 Visualizer Host ──────────────────────────────────
// Creating & destroying a brand-new WebGL2 context + recompiling GLSL→HLSL shaders
// on every visualizer switch caused 1–4 second load stalls and VRAM churn on Windows
// NVIDIA Quadro / ANGLE D3D11. One persistent shared host keeps compiled WebGLPrograms
// warm for the entire session so switching back to any visualizer is < 1 ms!

interface GenModules {
  glUtil: typeof import('../../components/plajahPixels/engine/core/glUtil');
  gens: typeof import('../../components/plajahPixels/engine/core/generators');
  AudioTexture: typeof import('../../components/plajahPixels/engine/core/audioTexture').AudioTexture;
  types: typeof import('../../components/plajahPixels/types');
}

interface SharedGenHost {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  renderer: InstanceType<GenModules['gens']['GeneratorRenderer']>;
  audio: InstanceType<GenModules['AudioTexture']>;
  prog: WebGLProgram;
  uTex: WebGLUniformLocation | null;
  uRes: WebGLUniformLocation | null;
  vao: WebGLVertexArrayObject;
  activeUsers: Set<string>;
}

let genModulesPromise: Promise<GenModules> | null = null;
let sharedGenHost: SharedGenHost | null = null;
let nextGenLayerSeq = 1;

function loadGenModules(): Promise<GenModules> {
  if (!genModulesPromise) {
    genModulesPromise = Promise.all([
      import('../../components/plajahPixels/engine/core/glUtil'),
      import('../../components/plajahPixels/engine/core/generators'),
      import('../../components/plajahPixels/engine/core/audioTexture'),
      import('../../components/plajahPixels/types'),
    ]).then(([glUtil, gens, { AudioTexture }, types]) => ({ glUtil, gens, AudioTexture, types }));
  }
  return genModulesPromise;
}

function getOrCreateSharedGenHost(mods: GenModules, w: number, h: number): SharedGenHost | null {
  if (sharedGenHost && !sharedGenHost.gl.isContextLost()) {
    return sharedGenHost;
  }
  if (sharedGenHost) {
    try { sharedGenHost.renderer.dispose(); sharedGenHost.audio.dispose(); } catch { /* */ }
    sharedGenHost = null;
  }
  if (typeof document === 'undefined') return null;
  const canvas = off(Math.max(2, w), Math.max(2, h));
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
    desynchronized: false,
  }) as WebGL2RenderingContext | null;
  if (!gl) return null;
  const renderer = new mods.gens.GeneratorRenderer(gl, { live: true });
  const audio = new mods.AudioTexture(gl);
  const prog = mods.glUtil.createProgram(gl, PRESENT_VS, PRESENT_FS);
  const uTex = gl.getUniformLocation(prog, 'uTex');
  const uRes = gl.getUniformLocation(prog, 'uRes');
  const vao = mods.glUtil.createFullscreenQuad(gl);
  sharedGenHost = { canvas, gl, renderer, audio, prog, uTex, uRes, vao, activeUsers: new Set() };
  return sharedGenHost;
}

/**
 * Background prewarmer: pre-imports visualizer JS modules, boots the shared WebGL2 host,
 * and kicks off non-blocking KHR_parallel_shader_compile for upcoming show visualizers
 * so clicking any visualizer feels instantaneous with zero UI stutter.
 */
export async function prewarmStageVisualizers(modes: string[] = []): Promise<void> {
  if (typeof document === 'undefined') return;
  try {
    const mods = await loadGenModules();
    const host = getOrCreateSharedGenHost(mods, 1280, 720);
    if (!host) return;
    const unique = Array.from(new Set(modes.map(normalizeGeneratorMode).filter(Boolean)));
    const targets = unique.length
      ? unique.slice(0, 6)
      : ['STUDIO_AURORA', 'COSMIC_NEBULA', 'AUDIO_WAVE_SPECTRUM', 'FLUID_SILK'];
    let needsFlux = false;
    for (const m of targets) {
      if (mods.gens.hasGenerator(m)) {
        try { host.renderer.warmupMode(m); } catch { /* */ }
      } else if ((mods.types as any).MODE_TO_FLUX_SCENE?.[m]) {
        needsFlux = true;
      }
    }
    if (needsFlux) {
      void import('../../components/plajahPixels/engine/core/flux').then(f => f.prewarmFluxEnv()).catch(() => {});
    }
  } catch { /* non-fatal idle prewarm */ }
}

/** Diagnostic hook for tests and telemetry. */
export function sharedVisualizerHostStats(): { ready: boolean; activeUsers: number; cachedPrograms: number } {
  return {
    ready: !!sharedGenHost && !sharedGenHost.gl.isContextLost(),
    activeUsers: sharedGenHost?.activeUsers.size ?? 0,
    cachedPrograms: sharedGenHost?.renderer.cachedProgramCount ?? 0,
  };
}

export class GeneratorSource implements LayerSource {
  readonly kind = 'GENERATOR';
  private layerId = `gen_${nextGenLayerSeq++}`;
  private usingSharedHost = false;
  private shaderReady = false;
  private canvas: HTMLCanvasElement;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private renderer: any = null;
  private audio: any = null;
  private prog: WebGLProgram | null = null;
  private uTex: WebGLUniformLocation | null = null;
  private uRes: WebGLUniformLocation | null = null;
  private vao: any = null;
  private path: GenPath = 'pending';
  private mode: string;
  private fluxScene = '';
  private fluxMusic = new FluxMusicSampler();
  private glKey = '';
  private flux: { render: (spec: any, w: number, h: number, t: number, a?: any, sizeK?: number) => HTMLCanvasElement | null; status: () => string } | null = null;
  private milk: any = null;
  private typo: TypoScriptureBackground | null = null;
  private fluxDrawn = false;
  private fallbackNote = 'Not available on this output';
  private disposed = false;
  private analyserNode: AnalyserNode | null = null;
  private audioSrc = '';
  /** Speed-scaled visual clock (params.speed), so a slider never jumps the picture. */
  private vt = 0;
  private lastT = -1;
  private typoText = '';
  private typoCheckAt = 0;
  bornAt = Date.now();
  pendingCanvas: HTMLCanvasElement | null = null;

  constructor(private content: Extract<LayerContent, { kind: 'GENERATOR' }>, public w = 1280, public h = 720) {
    this.canvas = off(w, h);
    this.mode = normalizeGeneratorMode(content.mode);
    void this.init();
    this.setAudioSource(this.wantedAudioSource());
  }

  /** Which render path this source resolved to (for diagnostics / tests). */
  get renderPath(): GenPath { return this.path; }

  private wantedAudioSource(): 'ambo-playback' | 'live-input' | 'none' {
    const v = (this.content as any).audioSource ?? this.content.params?.audioSource;
    return v === 'live-input' || v === 'none' ? v : 'ambo-playback';
  }

  /** Same visualizer, new settings: repaint with them — never a restart. */
  update(content: Extract<LayerContent, { kind: 'GENERATOR' }>) {
    this.content = content;
    const a = this.wantedAudioSource();
    if (a !== this.audioSrc) this.setAudioSource(a);
    this.typoCheckAt = 0;   // re-resolve the words now (source / custom text may have changed)
  }

  /** The words a TYPO layer should spell now, from its params + the text bus. */
  private resolveTypoWords(): string {
    const p = this.content.params ?? {};
    const src = (typeof p.textSource === 'string' ? p.textSource : 'auto') as TypoTextSource;
    let t = resolveTypoText(src, typeof p.customText === 'string' ? p.customText : undefined) || (this.content as any).text || 'PLAJAH AMBO CHORA FABULA';
    const max = Math.round(numParam(p, 'maxWords', 24));
    const words = t.split(/\s+/).filter(Boolean);
    if (words.length > max) t = words.slice(0, max).join(' ');
    if (numParam(p, 'uppercase', 1) >= 0.5) t = t.toUpperCase();
    return t;
  }

  private liveIn: { stream: MediaStream; ctx: AudioContext } | null = null;
  private releaseLiveIn() {
    if (!this.liveIn) return;
    try { this.liveIn.stream.getTracks().forEach(t => t.stop()); void this.liveIn.ctx.close(); } catch { /* */ }
    this.liveIn = null;
  }

  /** A host outside Stage (e.g. a Tela document) supplies its own analyser — the Plajah player's,
   *  or null for gentle idle motion. Replaces whatever audio source was set. */
  useAnalyser(node: AnalyserNode | null): void {
    this.releaseLiveIn();
    this.audioSrc = 'external';
    this.analyserNode = node;
  }

  setAudioSource(source: 'ambo-playback' | 'live-input' | 'none'): void {
    this.audioSrc = source;
    this.releaseLiveIn();
    if (source === 'ambo-playback') {
      this.analyserNode = (typeof window !== 'undefined' ? (window as any).getAmboMasterAnalyser?.() : null) ?? null;
    } else if (source === 'live-input') {
      this.analyserNode = null;
      navigator.mediaDevices?.getUserMedia({ audio: true }).then(stream => {
        // The operator switched again (or the layer went away) before the grant came back.
        if (this.disposed || this.audioSrc !== 'live-input') { stream.getTracks().forEach(t => t.stop()); return; }
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const src = audioCtx.createMediaStreamSource(stream);
        this.analyserNode = audioCtx.createAnalyser();
        this.analyserNode.fftSize = 256;
        src.connect(this.analyserNode);
        this.liveIn = { stream, ctx: audioCtx };
      }).catch(() => {});
    } else {
      this.analyserNode = null;
    }
  }

  private toFallback(note?: string) {
    if (this.usingSharedHost) {
      try { sharedGenHost?.activeUsers.delete(this.layerId); } catch { /* */ }
      try { sharedGenHost?.renderer.releaseLayer(this.layerId); } catch { /* */ }
      if (this.gl?.isContextLost()) {
        sharedGenHost = null;
      }
      this.usingSharedHost = false;
    } else {
      loseGL(this.gl);
    }
    this.gl = null; this.renderer = null; this.prog = null; this.audio = null; this.vao = null;
    if (note) this.fallbackNote = note;
    // A canvas that already holds a WebGL context cannot hand out a 2D one.
    this.canvas = off(this.w, this.h);
    this.ctx2d = this.canvas.getContext('2d');
    this.path = 'fallback';
  }

  private async init() {
    const mode = this.mode;
    try {
      const mods = await loadGenModules();
      if (this.disposed) return;
      const { gens, types } = mods;

      // 1) Pixels GEN_GLSL generator — runs on the single persistent SharedGenGLHost so compiled
      //    shaders stay warm across switches (< 1 ms switch time, zero WebGL context churn).
      if (gens.hasGenerator(mode)) {
        const host = getOrCreateSharedGenHost(mods, this.w, this.h);
        if (!host) { this.toFallback('WebGL2 unavailable'); return; }
        host.activeUsers.add(this.layerId);
        this.usingSharedHost = true;
        this.gl = host.gl;
        this.renderer = host.renderer;
        this.audio = host.audio;
        this.prog = host.prog;
        this.uTex = host.uTex;
        this.uRes = host.uRes;
        this.vao = host.vao;
        // Kick off non-blocking background compile right away (and flag spike window on first compile).
        const alreadyCompiled = host.renderer.warmupMode(mode);
        this.shaderReady = alreadyCompiled;
        if (!alreadyCompiled) markTransientSpike(1200);
        this.path = 'gen';
        return;
      }

      // 2) Flux three.js scene — rendered by the shared env, returned zero-copy when ready.
      const fluxScene = (types as any).MODE_TO_FLUX_SCENE?.[mode] as string | undefined;
      if (fluxScene) {
        const flux = await import('../../components/plajahPixels/engine/core/flux');
        if (this.disposed) return;
        this.fluxScene = fluxScene;
        this.flux = { render: flux.renderFluxLatest as any, status: flux.fluxStatus };
        this.ctx2d = this.canvas.getContext('2d');
        // Warm Three.js environment cleanly without a throwaway 64x36 RenderTarget resize cycle.
        markTransientSpike(1200);
        void flux.prewarmFluxEnv();
        this.path = 'flux';
        return;
      }

      // 3) Studio GL preset (Plasma / Raymarch).
      const studioKey = (types as any).MODE_TO_STUDIO_SCENE?.[mode] as string | undefined;
      if (studioKey === 'plasma' || studioKey === 'raymarch') {
        const { GLRenderer } = await import('../../components/plajahPixels/engine/webgl/glRenderer');
        if (this.disposed) return;
        const r = new GLRenderer(this.canvas);
        if (!r.ok) { loseGL(r.gl); this.toFallback('WebGL2 unavailable'); return; }
        this.renderer = r;
        this.gl = r.gl;
        this.glKey = studioKey;
        this.path = 'gl';
        return;
      }

      // 4) Milkdrop preset.
      if (mode.startsWith(MILKDROP_PREFIX)) {
        const actx = milkdropAudioCtx();
        if (!actx) { this.toFallback('Audio engine unavailable'); return; }
        const { createMilkdropDriver } = await import('../../components/plajahPixels/engine/core/milkdropDriver');
        const drv = await createMilkdropDriver({ width: this.w, height: this.h, audioCtx: actx, fps: 60 });
        if (this.disposed) { try { drv?.dispose(); loseGL(drv?.canvas.getContext('webgl2') as any); } catch { /* */ } return; }
        if (!drv) { this.toFallback('Milkdrop unavailable'); return; }
        const name = mode.slice(MILKDROP_PREFIX.length);
        drv.setPreset(name ? name : 0, 0);
        this.milk = drv;
        try { (drv as any).setSize?.(this.w, this.h); } catch { /* the output may have changed size while it loaded */ }
        this.path = 'milkdrop';
        return;
      }

      // 5) Typography — Chora's TYPO engine, audio-reactive via this layer's analyser.
      if (mode.startsWith(TYPO_PREFIX)) {
        const key = mode.slice(TYPO_PREFIX.length) || 'SPHERE';
        this.ctx2d = this.canvas.getContext('2d');
        this.typoText = this.resolveTypoWords();
        this.typoCheckAt = performance.now();
        this.typo = new TypoScriptureBackground(this.w, this.h, key, this.typoText, 2560);
        this.typo.analyser = this.analyserNode;
        this.path = 'typo';
        return;
      }
    } catch (err) {
      console.warn('[ambo] generator init failed for', mode, err);
      this.toFallback('Failed to start');
      return;
    }

    this.toFallback('Not available on this output');
  }

  frame(timeSec: number) {
    if (this.disposed) return null;
    // 'none' means none: don't quietly fall back to the Ambo master.
    if (!this.analyserNode && this.audioSrc === 'ambo-playback' && typeof window !== 'undefined') {
      this.analyserNode = (window as any).getAmboMasterAnalyser?.() ?? null;
    }
    const p = this.content.params ?? {};
    // Speed-scaled clock: integrate so moving the slider changes pace, never position.
    const speed = Math.max(0, numParam(p, 'speed', 1));
    if (this.lastT < 0) this.vt = timeSec * speed;
    else this.vt += Math.max(0, Math.min(0.25, timeSec - this.lastT)) * speed;
    this.lastT = timeSec;
    const vt = this.vt;

    try {
      if (this.path === 'gen' && this.gl && this.renderer && this.prog) {
        const gl = this.gl;
        if (gl.isContextLost()) { this.toFallback('Graphics context lost'); return this.frame(timeSec); }
        const host = this.usingSharedHost ? sharedGenHost : null;
        const targetCanvas = host ? host.canvas : this.canvas;
        if (targetCanvas.width !== this.w || targetCanvas.height !== this.h) {
          targetCanvas.width = this.w;
          targetCanvas.height = this.h;
        }
        if (!this.shaderReady) {
          if (!this.renderer.isReady(this.mode)) {
            return pendingFrame(this, timeSec, humanizeMode(this.mode));
          }
          this.shaderReady = true;
          markTransientSpike(500);
        }
        feedAudioTexture(this.audio, this.analyserNode, vt);

        const tex = this.renderer.render(this.layerId, this.mode, this.w, this.h, {
          time: vt,
          audio: this.audio,
          colors: [
            hexToRgb01(p.color0 ?? genPalette(this.mode)?.[0], [0.55, 0.36, 0.95]),
            hexToRgb01(p.color1 ?? genPalette(this.mode)?.[1], [0.83, 0, 0.33]),
            hexToRgb01(p.color2 ?? genPalette(this.mode)?.[2], [1, 0.55, 0]),
          ],
          params: [numParam(p, 'p0', 0.5), numParam(p, 'p1', 0.5), numParam(p, 'p2', 0.5), numParam(p, 'p3', 0.5)],
        });

        // Present the generator texture onto the shared WebGL canvas.
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.w, this.h);
        gl.disable(gl.BLEND);
        gl.useProgram(this.prog);
        gl.bindVertexArray(this.vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(this.uTex, 0);
        gl.uniform2f(this.uRes, this.w, this.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);

        // Zero-copy fast path when only one active visualizer uses the shared host; when two
        // DIFFERENT visualizers are live simultaneously (e.g. Program vs Preview), snapshot to
        // our own 2D canvas so sibling monitors never see each other's pixels.
        if (host && host.activeUsers.size > 1) {
          if (!this.ctx2d) this.ctx2d = this.canvas.getContext('2d');
          if (this.ctx2d) {
            if (this.canvas.width !== this.w || this.canvas.height !== this.h) {
              this.canvas.width = this.w;
              this.canvas.height = this.h;
            }
            this.ctx2d.globalCompositeOperation = 'copy';
            this.ctx2d.drawImage(targetCanvas, 0, 0, this.w, this.h);
            return this.canvas;
          }
        }
        return targetCanvas;
      }

      if (this.path === 'gl' && this.renderer) {
        if (this.gl?.isContextLost()) { this.toFallback('Graphics context lost'); return this.frame(timeSec); }
        const b = bandsFrom(this.analyserNode, vt);
        const col = (k: string, d: string) => (typeof p[k] === 'string' && /^#[0-9a-f]{6}$/i.test(p[k] as string) ? (p[k] as string) : d);
        this.renderer.resize();
        this.renderer.draw(this.glKey, vt * 1000, b, { speed: 1, glow: numParam(p, 'glow', 1) } as any,
          [col('color0', '#8b5cf6'), col('color1', '#d40055'), col('color2', '#ff8c00'), col('color3', '#0a0612')]);
        return this.canvas;
      }

      if (this.path === 'flux' && this.flux && this.ctx2d) {
        const t = fluxClock();
        let fluxAudio = SILENT_AUDIO;
        const an = this.analyserNode;
        if (an) {
          readLive(an, t);   // fills rawFreq with the analyser's first min(1024, bins) bins
          const nb = Math.min(1024, an.frequencyBinCount);
          // those bins span only nb/bins of the spectrum: scale the rate so Flux's bands land on the right Hz
          fluxAudio = this.fluxMusic.sample(rawFreq.subarray(0, nb), t, (an.context?.sampleRate || 48000) * nb / Math.max(1, an.frequencyBinCount));
        }
        const fp = this.content.params ?? {};
        const src = this.flux.render({ scene: this.fluxScene, morph: numParam(fp, 'morph', 1) >= 0.5, director: numParam(fp, 'director', 1) >= 0.5 } as any, this.w, this.h, t, fluxAudio, Math.max(1, Math.max(this.w, this.h) / 1280));
        if (src) {
          this.fluxDrawn = true;
          // Zero-copy direct return: skips an extra full-frame 1280x720 GPU->2D->GPU copy every frame!
          return src;
        }
        if (this.flux.status() === 'failed') { this.toFallback('3D engine unavailable'); return this.frame(timeSec); }
        if (!this.fluxDrawn) drawFallbackCard(this.ctx2d, this.w, this.h, timeSec, humanizeMode(this.mode), 'Loading 3D scene…');
        return this.canvas;
      }

      if (this.path === 'milkdrop' && this.milk) {
        let wave: Uint8Array | null = null;
        if (this.analyserNode) {
          try { wave = readLive(this.analyserNode, timeSec).wave; } catch { wave = null; }
        }
        if (!wave) wave = synthAudio(timeSec).wave;
        this.milk.renderFrame(wave);
        return this.milk.canvas as HTMLCanvasElement;
      }

      if (this.path === 'typo' && this.typo) {
        // Words from the text bus (scripture / song / transcription / custom / data), ~4×/s.
        const nowMs = performance.now();
        if (nowMs - this.typoCheckAt > 250) {
          this.typoCheckAt = nowMs;
          const words = this.resolveTypoWords();
          if (words !== this.typoText) { this.typoText = words; this.typo.setText(words); }
        }
        this.typo.wordPace = numParam(p, 'wordPace', 0.85);
        this.typo.analyser = this.analyserNode;
        this.typo.followMaster = this.audioSrc !== 'none';
        const c = this.typo.frame();
        if (c) {
          if (!this.ctx2d) this.ctx2d = this.canvas.getContext('2d');
          this.ctx2d?.drawImage(c, 0, 0, this.w, this.h);
        } else if (this.ctx2d) {
          drawFallbackCard(this.ctx2d, this.w, this.h, timeSec, humanizeMode(this.mode), 'Loading typography…');
        }
        return this.canvas;
      }

      if (this.path === 'fallback' && this.ctx2d) {
        drawFallbackCard(this.ctx2d, this.w, this.h, timeSec, humanizeMode(this.mode), this.fallbackNote);
        return this.canvas;
      }
      if (this.path === 'pending') return pendingFrame(this, timeSec, humanizeMode(this.mode));
    } catch (err) {
      console.warn('[ambo] generator frame failed for', this.mode, err);
      this.toFallback('Render error');
    }
    return null;
  }

  size() { return { w: this.w, h: this.h }; }
  ready() {
    if (this.path === 'pending') return false;
    if (this.path === 'gen' && !this.shaderReady && this.renderer?.isReady) {
      this.shaderReady = !!this.renderer.isReady(this.mode);
      return this.shaderReady;
    }
    if (this.path === 'flux') return this.fluxDrawn;
    return true;
  }
  resize(fw: number, fh: number, maxEdge?: number) {
    const { w, h } = scaleVisualizerSize(fw, fh, maxEdge);
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    if (this.canvas) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    try { this.milk?.setSize?.(w, h); } catch { /* */ }
    try { this.typo?.resize(w, h); } catch { /* */ }
  }
  dispose() {
    this.disposed = true;
    this.releaseLiveIn();
    if (this.usingSharedHost) {
      // Release only this layer's dynamic FBO/FluidSim state — keep the shared WebGL2 context
      // and compiled shader cache warm so switching back is instant!
      try { sharedGenHost?.activeUsers.delete(this.layerId); } catch { /* */ }
      try { sharedGenHost?.renderer.releaseLayer(this.layerId); } catch { /* */ }
      this.usingSharedHost = false;
      this.gl = null; this.renderer = null; this.audio = null; this.prog = null; this.vao = null;
    } else {
      try { if (this.path === 'gen') { this.renderer?.dispose?.(); this.audio?.dispose?.(); } } catch { /* */ }
      loseGL(this.gl);
      this.gl = null; this.renderer = null;
    }
    try { if (this.milk) { this.milk.dispose(); loseGL(this.milk.canvas.getContext('webgl2')); } } catch { /* */ }
    try { this.typo?.dispose(); } catch { /* */ }
    this.typo = null;
    this.milk = null;
  }
}

// ── Shader — Custom GLSL / Shaders from Plajah Pixels Library ─────────────────
//
// Library shaders are Shadertoy-style (`void mainImage(out vec4, in vec2)`) and
// render through Pixels' ShaderRenderer — the same surface the Pixels gallery,
// its thumbnails and the offline renderer use. A raw `void main()` fragment is
// still accepted for hand-written sources. A shader that will not compile shows
// a labelled card, not transparency.

export class ShaderSource implements LayerSource {
  readonly kind = 'SHADER';
  private canvas: HTMLCanvasElement;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private renderer: any = null;
  private audio: any = null;
  private prog: WebGLProgram | null = null;
  private vao: any = null;
  private uTime: WebGLUniformLocation | null = null;
  private uRes: WebGLUniformLocation | null = null;
  private uTex: WebGLUniformLocation | null = null;
  private uPRes: WebGLUniformLocation | null = null;
  private path: 'pending' | 'shadertoy' | 'raw' | 'fallback' = 'pending';
  private checked = false;
  private compiled = false;
  private disposed = false;
  private note = 'Shader unavailable';
  bornAt = Date.now();
  pendingCanvas: HTMLCanvasElement | null = null;

  /** Set by hosts outside Stage: their analyser (or null = idle). Undefined = the Stage mix. */
  externalAnalyser: AnalyserNode | null | undefined = undefined;

  constructor(private content: Extract<LayerContent, { kind: 'SHADER' }>, public w = 1280, public h = 720) {
    this.canvas = off(w, h);
    void this.init();
  }

  get renderPath() { return this.path; }

  /** Same source, new params (parameters panel): picked up next frame, no recompile. */
  update(content: Extract<LayerContent, { kind: 'SHADER' }>) { this.content = content; }

  private toFallback(note: string) {
    loseGL(this.gl);
    this.gl = null; this.renderer = null; this.prog = null;
    this.note = note;
    this.canvas = off(this.w, this.h);
    this.ctx2d = this.canvas.getContext('2d');
    this.path = 'fallback';
  }

  private async init() {
    const src = this.content.src || '';
    markTransientSpike(1000);
    try {
      const glUtil = await import('../../components/plajahPixels/engine/core/glUtil');
      if (this.disposed) return;
      if (/\bmainImage\s*\(/.test(src)) {
        const [{ ShaderRenderer }, { AudioTexture }] = await Promise.all([
          import('../../components/plajahPixels/engine/core/shaderRenderer'),
          import('../../components/plajahPixels/engine/core/audioTexture'),
        ]);
        if (this.disposed) return;
        const gl = glUtil.createGL(this.canvas);
        if (!gl) { this.toFallback('WebGL2 unavailable'); return; }
        this.gl = gl;
        this.renderer = new ShaderRenderer(gl, { live: true });
        this.audio = new AudioTexture(gl);
        this.prog = glUtil.createProgram(gl, PRESENT_VS, PRESENT_FS);
        this.uTex = gl.getUniformLocation(this.prog, 'uTex');
        this.uPRes = gl.getUniformLocation(this.prog, 'uRes');
        this.vao = glUtil.createFullscreenQuad(gl);
        this.path = 'shadertoy';
        return;
      }
      if (src.includes('void main')) {
        const gl = glUtil.createGL(this.canvas);
        if (!gl) { this.toFallback('WebGL2 unavailable'); return; }
        let fsSrc = src;
        if (!fsSrc.startsWith('#version')) {
          fsSrc = `#version 300 es\nprecision highp float;\nuniform float uTime;\nuniform vec2 uRes;\nout vec4 fragColor;\n` + fsSrc;
        }
        this.gl = gl;
        this.prog = glUtil.createProgram(gl, PRESENT_VS, fsSrc);
        this.uTime = gl.getUniformLocation(this.prog, 'uTime') || gl.getUniformLocation(this.prog, 'time') || gl.getUniformLocation(this.prog, 'iTime');
        this.uRes = gl.getUniformLocation(this.prog, 'uRes') || gl.getUniformLocation(this.prog, 'resolution') || gl.getUniformLocation(this.prog, 'iResolution');
        this.vao = glUtil.createFullscreenQuad(gl);
        this.path = 'raw';
        return;
      }
    } catch (err) {
      console.warn('[ambo] shader failed to compile', err);
      this.toFallback('Shader failed to compile');
      return;
    }
    this.toFallback(src.trim() ? 'Unrecognised shader format' : 'No shader source');
  }

  frame(timeSec: number) {
    if (this.disposed) return null;
    try {
      if (this.path === 'shadertoy' && this.gl && this.renderer && this.prog) {
        const gl = this.gl;
        if (gl.isContextLost()) { this.toFallback('Graphics context lost'); return this.frame(timeSec); }
        // Compile without blocking: a synchronous compile froze this window's whole picture.
        if (!this.compiled && !(this.compiled = this.renderer.warm(this.content.src))) return pendingFrame(this, timeSec, 'Shader');
        const analyser: AnalyserNode | null = this.externalAnalyser !== undefined ? this.externalAnalyser
          : (typeof window !== 'undefined' ? (window as any).getAmboMasterAnalyser?.() : null) ?? null;
        feedAudioTexture(this.audio, analyser, timeSec);
        const p = this.content.params ?? {};
        const num = (k: string, d: number) => (typeof p[k] === 'number' ? (p[k] as number) : d);
        const tex = this.renderer.render('bg', this.content.src, this.w, this.h, {
          time: timeSec, audio: this.audio,
          params: [num('p0', 0.5), num('p1', 0.5), num('p2', 0.5), num('p3', 0.5)],
        });
        if (!this.checked) {
          this.checked = true;
          // ShaderRenderer caches a null program for a source that failed to compile.
          const entry = this.renderer.progs?.get?.(this.content.src);
          if (entry && !entry.p) { this.toFallback('Shader failed to compile'); return this.frame(timeSec); }
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.w, this.h);
        gl.disable(gl.BLEND);
        gl.useProgram(this.prog);
        gl.bindVertexArray(this.vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(this.uTex, 0);
        gl.uniform2f(this.uPRes, this.w, this.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        return this.canvas;
      }
      if (this.path === 'raw' && this.gl && this.prog) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.w, this.h);
        gl.useProgram(this.prog);
        gl.bindVertexArray(this.vao);
        if (this.uTime) gl.uniform1f(this.uTime, timeSec);
        if (this.uRes) gl.uniform2f(this.uRes, this.w, this.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        return this.canvas;
      }
      if (this.path === 'fallback' && this.ctx2d) {
        drawFallbackCard(this.ctx2d, this.w, this.h, timeSec, 'Shader', this.note);
        return this.canvas;
      }
      if (this.path === 'pending') return pendingFrame(this, timeSec, 'Shader');
    } catch (err) {
      console.warn('[ambo] shader frame failed', err);
      this.toFallback('Render error');
    }
    return null;
  }

  size() { return { w: this.w, h: this.h }; }
  ready() {
    if (this.path === 'shadertoy' && !this.compiled) this.compiled = !!this.renderer?.warm(this.content.src);
    return this.path !== 'pending' && (this.path !== 'shadertoy' || this.compiled);
  }
  resize(fw: number, fh: number, maxEdge?: number) {
    const { w, h } = scaleVisualizerSize(fw, fh, maxEdge);
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    if (this.canvas) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }
  dispose() {
    this.disposed = true;
    try { this.renderer?.dispose?.(); this.audio?.dispose?.(); } catch { /* */ }
    loseGL(this.gl);
    this.gl = null; this.renderer = null;
  }
}

/**
 * Render one still of a visualizer through the exact source the monitors use —
 * for library thumbnails of modes the shared preview engine cannot draw (Flux
 * 3D, Studio GL presets, Milkdrop). Builds, renders a few frames, snapshots,
 * and frees its GL context. Returns a data URL, or null if nothing rendered.
 */
export async function snapshotVisualizer(
  content: Extract<LayerContent, { kind: 'GENERATOR' | 'SHADER' }>,
  w = 320, h = 180, atSec = 6, timeoutMs = 15000,
): Promise<string | null> {
  const src: GeneratorSource | ShaderSource = content.kind === 'GENERATOR'
    ? new GeneratorSource(content, w, h)
    : new ShaderSource(content, w, h);
  try {
    const t0 = Date.now();
    while (!src.ready() && Date.now() - t0 < timeoutMs) await new Promise(r => setTimeout(r, 40));
    if (!src.ready()) return null;
    const out = off(w, h);
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    // Flux loads three.js lazily and Milkdrop needs a few frames to build up.
    let drew = false;
    for (let i = 0; i < 90 && Date.now() - t0 < timeoutMs; i++) {
      const f = src.frame(atSec + i / 30);
      const path = (src as any).renderPath;
      if (path === 'flux' && !(src as any).fluxDrawn) { await new Promise(r => setTimeout(r, 60)); continue; }
      if (f) { ctx.drawImage(f, 0, 0, w, h); drew = true; }
      if (path === 'milkdrop' && i < 40) continue;
      if (drew) break;
    }
    return drew ? out.toDataURL('image/jpeg', 0.75) : null;
  } catch {
    return null;
  } finally {
    src.dispose();
  }
}

// ── Audio ────────────────────────────────────────────────────────────────────
//
// Has no picture — frame() returns null and the compositor skips it — but the
// source is still created and kept alive by the renderer, which is what gives
// it a lifecycle: it starts when its layer appears, fades and stops when the
// layer is cleared or replaced.
//
// ONLY ONE WINDOW MAY PLAY. If every output window built its own AudioSource,
// a service with five outputs would play five slightly-out-of-phase copies.
// The renderer's `audioEnabled` option gates construction; it is true in the
// studio and false in output windows.

export class AudioSource implements LayerSource {
  readonly kind = 'AUDIO';
  private el: HTMLAudioElement | null = null;
  private target: number;
  /** The bed's own fade level, before the video-priority factor is applied. */
  private level: number;
  private fadeTimer: ReturnType<typeof setInterval> | null = null;
  private gone = false;
  private offPriority: () => void = () => {};
  private routed = false;
  private slaved = false;

  constructor(content: Extract<LayerContent, { kind: 'AUDIO' }>) {
    this.target = content.volume ?? 1;
    const fadeIn = content.fadeInSec ?? 0;
    this.level = fadeIn > 0 ? 0 : this.target;

    // Check if this audio file is already actively playing in audioBus or DJ deck
    const curBus = audioBus.state.queue[audioBus.state.index];
    const isSameBus = curBus && (
      (curBus.url && content.src && curBus.url === content.src) ||
      curBus.id === (content as any).id
    );
    const busIsPlaying = isSameBus && (audioBus.isAudiblyPlaying() || audioBus.state.playing || audioBus.state.deck);
    if (busIsPlaying) {
      this.slaved = true;
      return;
    }

    const a = markStageMedia(new Audio());
    a.crossOrigin = 'anonymous';
    a.loop = content.loop ?? false;
    a.preload = 'auto';
    a.src = content.src;
    this.el = a;
    this.apply();
    // Through the Ambo mixer (Slide Audio channel): metered, limited, visible
    // to the visualizers. AudioSource only exists in the window that plays.
    this.routed = amboAudio.attachElement(a, 'slides');

    // With scope 'all', a video with sound on Program ducks/silences this bed
    // too (audioPriority.ts). The default policy leaves it alone.
    this.offPriority = subscribeAudioPriority(() => this.apply());

    // Autoplay needs a prior gesture. The operator has always clicked something
    // by the time a cue fires, but if it's blocked we retry on the next one
    // rather than failing silently for the rest of the service.
    void a.play().catch(() => {
      const retry = () => { void a.play().catch(() => {}); window.removeEventListener('pointerdown', retry); };
      window.addEventListener('pointerdown', retry, { once: true });
    });

    if (fadeIn > 0) this.ramp(this.target, fadeIn);
  }

  private apply() {
    if (!this.el) return;
    try { this.el.volume = Math.min(1, Math.max(0, this.level * otherAudioFactor())); } catch { /* */ }
  }

  private ramp(to: number, seconds: number, then?: () => void) {
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    const step = 50;
    const steps = Math.max(1, Math.round((seconds * 1000) / step));
    const from = this.level;
    let i = 0;
    this.fadeTimer = setInterval(() => {
      i++;
      this.level = from + (to - from) * (i / steps);
      this.apply();
      if (i >= steps) {
        if (this.fadeTimer) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        then?.();
      }
    }, step);
  }

  update(content: Extract<LayerContent, { kind: 'AUDIO' }>) {
    this.target = content.volume ?? 1;
    if (this.el) this.el.loop = content.loop ?? false;
    if (!this.fadeTimer) { this.level = this.target; this.apply(); }
  }

  /** Fade out, then stop — so clearing a bed doesn't chop it off. */
  fadeOutAndStop(seconds: number) {
    if (this.slaved) return;
    this.ramp(0, seconds, () => { try { this.el?.pause(); } catch { /* */ } });
  }

  frame() { return null; }
  size() { return null; }
  ready() { return !this.gone; }

  dispose() {
    this.gone = true;
    this.offPriority();
    if (this.routed && this.el) amboAudio.detachElement(this.el);
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    if (this.el) {
      try { this.el.pause(); this.el.src = ''; } catch { /* */ }
    }
  }
}

// ── Clock / timer ────────────────────────────────────────────────────────────

export class ClockSource implements LayerSource {
  readonly kind = 'CLOCK';
  private canvas = off(960, 240);

  constructor(private label: () => string) {}

  frame() {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, 960, 240);
    ctx.font = 'bold 150px ui-monospace, "Cascadia Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(this.label(), 480, 120);
    return this.canvas;
  }
  size() { return { w: 960, h: 240 }; }
  ready() { return true; }
  dispose() { /* */ }
}

// ── Live Video Source (DeckLink, Switcher PGM/AUX, NDI, Camera) ─────────────

import { getAppOutputStream, onAppOutputStream, onAppOutputRemoved } from '../mediaEngine/bridge';
import { isNativeLiveInput, subscribeLiveFrames } from './liveInputs';
import { frameNow, frameWallMs } from './frameClock';
import { markStageMedia } from './stageSession';

export class LiveSource implements LayerSource {
  readonly kind = 'live';
  private video: HTMLVideoElement;
  private unsubscribe?: () => void;
  private unsubscribeRemoval?: () => void;
  private isReady = false;
  /** NDI/OMT network feeds: frames received by the Windows shell (never carries sound — see liveInputs). */
  private bitmap: ImageBitmap | null = null;

  constructor(private content: Extract<LayerContent, { kind: 'LIVE' }>) {
    this.video = markStageMedia(document.createElement('video'));
    if (isNativeLiveInput(content.inputId)) {
      this.unsubscribe = subscribeLiveFrames(content.inputId, 1280, b => { this.bitmap = b; this.isReady = true; });
      return;
    }
    this.video.autoplay = true;
    this.video.muted = true;
    this.video.playsInline = true;
    this.unsubscribeRemoval = onAppOutputRemoved(content.inputId, () => {
      this.video.srcObject = null;
      this.isReady = false;
    });

    if (content.stream) {
      this.video.srcObject = content.stream;
      this.video.play().catch(() => {});
      this.isReady = true;
    } else if (content.inputId) {
      const existing = getAppOutputStream(content.inputId);
      if (existing) {
        this.video.srcObject = existing;
        this.video.play().catch(() => {});
        this.isReady = true;
      }
      this.unsubscribe = onAppOutputStream(content.inputId, (stream) => {
        this.video.srcObject = stream;
        this.video.play().catch(() => {});
        this.isReady = true;
      });
    }
  }

  frame(): CanvasImageSource | null {
    if (this.bitmap) return this.bitmap;
    return (this.isReady && this.video.readyState >= 2) ? this.video : null;
  }

  size(): { w: number; h: number } | null {
    if (this.bitmap) return { w: this.bitmap.width, h: this.bitmap.height };
    return {
      w: this.video.videoWidth || 1920,
      h: this.video.videoHeight || 1080,
    };
  }

  ready(): boolean {
    if (this.bitmap) return true;
    return this.isReady && this.video.readyState >= 2;
  }

  dispose(): void {
    this.unsubscribeRemoval?.();
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = undefined;
    }
    this.video.pause();
    this.video.srcObject = null;
  }
}

// ── Factory ──────────────────────────────────────────────────────────────────

export function createSource(
  content: LayerContent,
  frame: { w: number; h: number },
  timers?: Record<string, number>,
  audioEnabled = false,
  native = false,
): LayerSource | null {
  switch (content.kind) {
    // Gated so only one window in the building actually makes noise.
    case 'AUDIO': return audioEnabled ? new AudioSource(content) : null;
    case 'TEXT': return new TextSource(content, frame.w, frame.h);
    case 'LYRICS': return new LyricSource(content, frame.w, frame.h);
    case 'TELA_TEMPLATE': return createTelaTemplateSource(content, frame.w, frame.h, audioEnabled);
    case 'SCRIPTURE': return new ScriptureSource(content, frame.w, frame.h);
    case 'IMAGE': return new ImageSource(content.src);
    case 'VIDEO': return new VideoSource(content, audioEnabled, native);
    case 'LIVE': return new LiveSource(content);
    case 'LOTTIE': return new LottieSource(content, frame.w, frame.h);
    // One GPU instance per look per window: Program, Preview and every multiview tile share it
    // (see sharedVisualSource) instead of each rendering the same look again.
    case 'GENERATOR': {
      return new SharedVisualSource(content, frame.w, frame.h, (c, w, h) => new GeneratorSource(c, w, h));
    }
    case 'SHADER': {
      return new SharedVisualSource(content, frame.w, frame.h, (c, w, h) => new ShaderSource(c, w, h));
    }
    case 'FABULA_GRAPHIC': return new FabulaGraphicSource(content, frame.w, frame.h);
    case 'FABULA_CG_LIVE': return new FabulaCgLiveSource(frame.w, frame.h);
    case 'CLOCK': return new ClockSource(() => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    case 'TIMER': return new ClockSource(() => {
      const s = Math.max(0, Math.floor(timers?.[content.timerId] ?? 0));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    });
    default: return null;   // AUDIO has no picture; WEB handled by host
  }
}

/** True when a content change can be pushed into an existing source rather than
 *  rebuilding it — the difference between a lyric change and a video restart. */
export function canUpdateInPlace(a: LayerContent, b: LayerContent): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'TEXT' || a.kind === 'SCRIPTURE') return true;
  // A re-anchored clock, a new style or the next song: repaint, never rebuild.
  if (a.kind === 'LYRICS') return true;
  // Field edits repaint — but a media template (video/audio) owns playback: any change starts it fresh.
  if (a.kind === 'TELA_TEMPLATE' && b.kind === 'TELA_TEMPLATE') return !(isMediaTemplate(a.templateId) || isMediaTemplate(b.templateId)) || JSON.stringify(a) === JSON.stringify(b);
  if (a.kind === 'IMAGE' && b.kind === 'IMAGE') return a.src === b.src;
  if (a.kind === 'VIDEO' && b.kind === 'VIDEO') return a.src === b.src;
  if (a.kind === 'LIVE' && b.kind === 'LIVE') return a.inputId === b.inputId;
  if (a.kind === 'GENERATOR' && b.kind === 'GENERATOR') return a.mode === b.mode;
  if (a.kind === 'SHADER' && b.kind === 'SHADER') return a.src === b.src;
  if (a.kind === 'LOTTIE' && b.kind === 'LOTTIE') return a.src === b.src;
  // Same CG graphic = a field edit (score, name) — repaint without replaying the IN.
  if (a.kind === 'FABULA_GRAPHIC' && b.kind === 'FABULA_GRAPHIC') return a.ref.graphicId === b.ref.graphicId;
  if (a.kind === 'FABULA_CG_LIVE' && b.kind === 'FABULA_CG_LIVE') return true;
  // Same track = a volume/loop change, not a restart from the top.
  if (a.kind === 'AUDIO' && b.kind === 'AUDIO') return a.src === b.src;
  return a.kind === 'CLOCK' || a.kind === 'TIMER';
}

// ── Lyrics ───────────────────────────────────────────────────────────────────
// Chora lyric sync, drawn by one of the council-credited looks in
// lyricStyles.ts. The song position comes from the content's clock anchor, so
// every output window animates the type itself in step with the music.

export class LyricSource implements LayerSource {
  readonly kind = 'LYRICS';
  /** Full-size frame: the whole look at scale 1, or scene + type merged on demand for frame(). */
  private canvas: HTMLCanvasElement;
  /** Split mode: the scene at the render budget's scale, and the words at full size. */
  private scene: HTMLCanvasElement | null = null;
  private text: HTMLCanvasElement | null = null;
  private lines: Array<{ time: number; text: string }>;
  private lastSplitAt = -1;

  constructor(private content: Extract<LayerContent, { kind: 'LYRICS' }>, private w: number, private h: number) {
    this.canvas = off(w, h);
    this.lines = [...(content.lines || [])].sort((a, b) => a.time - b.time);
  }

  update(content: Extract<LayerContent, { kind: 'LYRICS' }>) {
    if (content.lines !== this.content.lines) this.lines = [...(content.lines || [])].sort((a, b) => a.time - b.time);
    this.content = content;
  }

  /**
   * Scene below full resolution, type on top at full resolution — two draws for the
   * compositor instead of one full-size look, which is what keeps a fill-limited GPU at rate.
   */
  parts(timeSec: number): Array<{ img: CanvasImageSource }> | null {
    const style = lyricStyleById(this.content.styleId);
    const k = proceduralScale();
    if (k >= 0.999 || !style.splitText) return null;
    const sw = Math.max(2, Math.round(this.w * k)), sh = Math.max(2, Math.round(this.h * k));
    if (!this.scene) this.scene = off(sw, sh);
    if (this.scene.width !== sw || this.scene.height !== sh) { this.scene.width = sw; this.scene.height = sh; }
    if (!this.text) this.text = off(this.w, this.h);
    if (this.text.width !== this.w || this.text.height !== this.h) { this.text.width = this.w; this.text.height = this.h; }
    const sc = this.scene.getContext('2d'), tc = this.text.getContext('2d');
    if (!sc || !tc) return null;
    sc.imageSmoothingQuality = 'high';
    const c = this.content;
    renderLyricFrame(sc, style, this.lines, lyricClockPos(c.clock, frameWallMs()), this.w, this.h,
      { title: c.title, artist: c.artist, bpm: c.bpm, firstBeat: c.firstBeat }, { ctx: tc, w: this.w, h: this.h });
    this.lastSplitAt = timeSec;
    return [{ img: this.scene }, { img: this.text }];
  }

  frame(timeSec = 0) {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return null;
    // Someone wants a single image (ghost exit, thumbnail): merge the split parts when they are fresh.
    if (this.scene && this.text && this.lastSplitAt === timeSec && proceduralScale() < 0.999) {
      ctx.clearRect(0, 0, this.w, this.h);
      ctx.drawImage(this.scene, 0, 0, this.w, this.h);
      ctx.drawImage(this.text, 0, 0);
      return this.canvas;
    }
    const c = this.content;
    renderLyricFrame(ctx, lyricStyleById(c.styleId), this.lines, lyricClockPos(c.clock, frameWallMs()), this.w, this.h,
      { title: c.title, artist: c.artist, bpm: c.bpm, firstBeat: c.firstBeat });
    return this.canvas;
  }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.canvas.width = w; this.canvas.height = h;
  }
  size() { return { w: this.w, h: this.h }; }
  ready() { return true; }
  dispose() { this.scene = this.text = null; }
}

/**
 * Pay the one-time cost of the text looks (font rasterisation, look modules, scratch canvases —
 * ~60 ms for the first scripture and ~30 ms for the first lyric look, measured) while Stage is idle,
 * so the first take of the service dissolves without a hitch. Safe to call more than once.
 */
let prewarmed = false;
export function prewarmStageLooks(w = 1920, h = 1080): void {
  if (prewarmed || typeof document === 'undefined') return;
  prewarmed = true;
  const ric = (globalThis as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => number);
  const later = (fn: () => void) => (ric ? ric(fn, { timeout: 3000 }) : setTimeout(fn, 800));
  const warm = (content: LayerContent) => later(() => {
    try {
      const s: any = createSource(content, { w, h });
      if (!s) return;
      for (let i = 0; i < 2; i++) { if (s.parts) s.parts(1 + i / 60); else s.frame(1 + i / 60); }
      s.dispose();
    } catch { /* warming is best effort */ }
  });
  // Plain text: fitting the first slide to its box measured fonts for ~85 ms, on the take's own frame.
  warm({ kind: 'TEXT', blocks: [{ text: 'Welcome to our service', role: 'title' }, { text: 'We are so glad you are here today', role: 'body' }] } as LayerContent);
  warm({ kind: 'SCRIPTURE', refId: 'warm', reference: 'John 3:16', lines: ['For God so loved the world'] } as LayerContent);
  warm({ kind: 'LYRICS', lines: [{ time: 0, text: 'Great is Thy faithfulness' }], styleId: 'sanctuary', clock: { anchorMs: Date.now(), anchorPos: 0, rate: 1, playing: true } } as LayerContent);
}

// ── Preroll ──────────────────────────────────────────────────────────────────
// Everything a cue will need, loaded in THIS window before the take: pictures decoded, clips
// paused on their first frame, visualizers compiled and drawn once, template fonts and images in.
// The studio calls it for its own Program bus, and every output window calls it on a CUE message.

const VISUAL_WARM_MAX = 3;
const VISUAL_WARM_TIMEOUT_MS = 10000;
const warmVisuals = new Map<string, { src: LayerSource; wantedAt: number }>();
const warmedTemplates = new Set<string>();

/** Draw a warming visualizer until it has its first picture, then leave it idle (it costs nothing). */
function pumpVisual(key: string) {
  const t0 = performance.now();
  const step = (ts: number) => {
    const v = warmVisuals.get(key);
    if (!v || ts - t0 > VISUAL_WARM_TIMEOUT_MS) return;
    try { v.src.frame(ts / 1000); if (v.src.ready()) return; } catch { return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function prerollCue(stacks: LiveStack[], live: LiveStack, frame: { w: number; h: number }): void {
  if (typeof document === 'undefined') return;
  const now = Date.now();
  const clips: Array<{ src: string; inSec?: number }> = [];
  const visuals = new Set<string>();
  for (const stack of stacks) {
    for (const slot of Object.keys(stack) as LayerSlot[]) {
      const c = stack[slot]?.content as LayerContent | undefined;
      const on = live[slot]?.content;
      // Already on air in this slot: the take keeps the running source.
      if (!c || (on && canUpdateInPlace(on, c) && !(c.kind === 'TELA_TEMPLATE'))) continue;
      try {
        if (c.kind === 'IMAGE') warmImage(c.src);
        else if (c.kind === 'VIDEO' && hasNativePlayout() && nativePath(c.src)) warmNativeClip(c.src, c.inSec);
        else if (c.kind === 'VIDEO') clips.push({ src: c.src, inSec: c.inSec });
        else if (c.kind === 'LOTTIE') { void import('@lottiefiles/dotlottie-web'); if (!warmedTemplates.has(c.src)) { warmedTemplates.add(c.src); void fetch(c.src).catch(() => {}); } }
        else if (c.kind === 'GENERATOR' || c.kind === 'SHADER') {
          const key = JSON.stringify([c, frame.w, frame.h]);
          visuals.add(key);
          const have = warmVisuals.get(key);
          if (have) { have.wantedAt = now; continue; }
          if (visuals.size > VISUAL_WARM_MAX) continue;
          const src = createSource(c, frame);
          if (src) { warmVisuals.set(key, { src, wantedAt: now }); pumpVisual(key); }
        } else if (c.kind === 'TELA_TEMPLATE') {
          if (isMediaTemplate(c.templateId)) {
            const v = parseVideoFields(c.fields || {});
            if (v.url) clips.push({ src: v.url, inSec: v.inSec || undefined });
            continue;
          }
          const key = JSON.stringify([c, frame.w, frame.h]);
          if (warmedTemplates.has(key)) continue;
          if (warmedTemplates.size > 200) warmedTemplates.clear();
          warmedTemplates.add(key);
          // Building it asks for its fonts; one frame asks for its pictures. Both are cached per window.
          const t = createSource(c, frame);
          t?.frame(0); t?.dispose();
        }
      } catch { /* warming is best effort */ }
    }
  }
  warmVideos(clips);
  // Let go of looks nobody has cued for a few seconds (long enough for a take in flight to claim them).
  for (const [key, v] of [...warmVisuals]) {
    if (visuals.has(key) || (now - v.wantedAt < 4000 && warmVisuals.size <= VISUAL_WARM_MAX * 2)) continue;
    warmVisuals.delete(key);
    try { v.src.dispose(); } catch { /* */ }
  }
}

/** Pictures the rest of the show uses, so jumping to any slide is as quick as taking the cued one. */
export function prerollImages(srcs: string[]): void {
  if (typeof document === 'undefined') return;
  for (const s of srcs) if (s) warmImage(s);
}
