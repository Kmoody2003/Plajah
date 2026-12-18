// services/transcriptGraphics/graphicRenderer.ts
// Unified high-resolution Canvas2D renderer and 32-bit RGBA Alpha PNG exporter.
//
// Reuses Plajah Stage's real template engines:
//   · Stage Scripture Layouts (`services/ambo/scriptureLayouts.ts` -> renderScripture)
//   · Stage Slide Templates (`services/ambo/slideTemplates/canvasRender.ts` -> renderSlideTemplate)
//   · Stage Broadcast Address-Only Lower Thirds (styled directly from Stage's visual grammar,
//     guaranteed transparent alpha background so they key cleanly over video in any NLE)
//   · Fabula CG Broadcast Lower Thirds (`services/fabula/cg/cgRender.ts` -> drawCgGraphic)
//
// Supports full-frame 1920x1080 / 4K alpha PNG export, tight alpha-bounds trimming,
// and single-click batch ZIP export (via `fflate`) with SRT + JSON + CMX3600 EDL.

import { zipSync, strToU8 } from 'fflate';
import {
  renderScripture,
  scriptureLayoutById,
  SCRIPTURE_LAYOUTS,
  type ScriptureState,
} from '../ambo/scriptureLayouts';
import {
  SERIF, SANS, DISPLAY, GROTESK, GOLD, rgba,
} from '../ambo/scriptureKit';
import {
  buildSlideObjects,
  resolveTheme,
  GROUND_FIELD,
} from '../ambo/slideTemplates/registry';
import {
  drawSlideObjects,
  loadSlideFonts,
  renderSlideTemplate,
} from '../ambo/slideTemplates/canvasRender';
import { themeById } from '../ambo/slideTemplates/themes';
import { findCgGraphic } from '../fabula/cg/cgLibrary';
import { drawCgGraphic, ensureCgFonts, preloadCgImages } from '../fabula/cg/cgRender';
import { formatTimecode, segmentsToSrt } from './mediaTranscriber';
import type {
  GraphicCueItem,
  LowerThirdPosition,
  StageLowerThirdStyleId,
  TranscriptDocument,
} from './types';

export interface StageLowerThirdStyleMeta {
  id: StageLowerThirdStyleId;
  name: string;
  blurb: string;
}

export const STAGE_LOWER_THIRD_STYLES: StageLowerThirdStyleMeta[] = [
  { id: 'stage-gold-bar', name: 'Stage Broadcast Gold Bar', blurb: 'Stage classic dark gradient plate with gold accent rule and serif address.' },
  { id: 'stage-glass-pill', name: 'Stage Frosted Glass Pill', blurb: 'Translucent frosted pill with luminous rim and crisp display typography.' },
  { id: 'stage-sanctuary-card', name: 'Stage Sanctuary Engraved', blurb: 'Deep nave navy card with double gold hairline and corner diamond ornament.' },
  { id: 'stage-minimal-rule', name: 'Stage Swiss Minimal', blurb: 'Clean editorial bar with bold accent stripe and crisp modern sans.' },
  { id: 'stage-caption-pill', name: 'Stage Compact Caption', blurb: 'Unobtrusive compact lower-third badge built for live streams.' },
  { id: 'stage-scenic-badge', name: 'Stage Scenic Art Badge', blurb: 'Lower third featuring a masked preview tile of the scripture’s generated art.' },
];

export const FABULA_CG_LT_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'sanctuary.lt-strap', label: 'Sanctuary · Worship Strap' },
  { id: 'sanctuary.lt-kicker', label: 'Sanctuary · Kicker Two-Line' },
  { id: 'sanctuary.lt-minimal', label: 'Sanctuary · Hairline Minimal' },
  { id: 'glasshouse.lt-strap', label: 'Glasshouse · Frosted Strap' },
  { id: 'glasshouse.lt-minimal', label: 'Glasshouse · Minimal' },
  { id: 'meridian.lt-strap', label: 'Meridian · Broadcast News' },
  { id: 'swiss.lt-minimal', label: 'Swiss Line · Editorial' },
  { id: 'opera.lt-kicker', label: 'Opera · Cinema Gilt' },
  { id: 'atlas.lt-strap', label: 'Atlas · Documentary' },
];

// ── Image Preloader Cache ────────────────────────────────────────────────────

const loadedImages = new Map<string, HTMLImageElement>();

export async function loadImageElement(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src || typeof Image === 'undefined') return null;
  const cached = loadedImages.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) return cached;
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedImages.set(src, img);
      if (loadedImages.size > 48) loadedImages.delete(loadedImages.keys().next().value as string);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const iw = img.naturalWidth || img.width || w;
  const ih = img.naturalHeight || img.height || h;
  const k = Math.max(w / iw, h / ih);
  const dw = iw * k;
  const dh = ih * k;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof (ctx as any).roundRect === 'function') {
    (ctx as any).roundRect(x, y, w, h, rr);
  } else {
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}

// ── Address-Only Broadcast Lower Third Renderer (100% Alpha Safe) ────────────

function anchorCoords(
  pos: LowerThirdPosition,
  W: number,
  H: number,
  boxW: number,
  boxH: number,
): { x: number; y: number } {
  const mx = Math.round(W * 0.052);
  const my = Math.round(H * 0.068);
  switch (pos) {
    case 'bottom-center':
      return { x: Math.round((W - boxW) / 2), y: H - my - boxH };
    case 'bottom-right':
      return { x: W - mx - boxW, y: H - my - boxH };
    case 'top-left':
      return { x: mx, y: my };
    case 'top-right':
      return { x: W - mx - boxW, y: my };
    case 'bottom-left':
    default:
      return { x: mx, y: H - my - boxH };
  }
}

function drawStageAddressLowerThird(
  ctx: CanvasRenderingContext2D,
  item: GraphicCueItem,
  W: number,
  H: number,
  artImg: HTMLImageElement | null,
): void {
  const styleId = (item.layoutId || 'stage-gold-bar') as StageLowerThirdStyleId;
  const accent = item.accent || GOLD;
  const k = Math.min(W / 1920, H / 1080);

  // For scripture lower thirds in addressOnly mode, display ONLY the scripture address
  // (plus optional translation tag when toggled on). Never clutter with full verse text.
  const mainLabel = (item.ruleKind === 'scripture' && item.addressOnly
    ? item.reference || item.headline
    : item.headline || item.reference || 'Untitled'
  ).trim();

  const subLabel = item.ruleKind === 'scripture' && item.addressOnly
    ? (item.showTranslationInLowerThird ? item.translation.trim() : '')
    : (item.subtitle || '').trim();

  const kickerLabel = item.ruleKind === 'scripture' && item.addressOnly
    ? ''
    : (item.kicker || '').trim();

  const hasThumb = styleId === 'stage-scenic-badge' && !!artImg;
  const fontScale = Math.max(0.7, Math.min(1.6, item.refScale ? item.refScale / 1.2 : 1));
  const titleSize = Math.round((styleId === 'stage-caption-pill' ? 38 : 50) * k * fontScale);
  const subSize = Math.round(23 * k * fontScale);
  const kickSize = Math.round(17 * k * fontScale);

  const titleFont =
    styleId === 'stage-glass-pill' ? `600 ${titleSize}px ${DISPLAY}` :
    styleId === 'stage-minimal-rule' ? `700 ${titleSize}px ${GROTESK}` :
    styleId === 'stage-caption-pill' ? `600 ${titleSize}px ${SANS}` :
    `600 ${titleSize}px ${SERIF}`;

  const subFont = `600 ${subSize}px ${SANS}`;
  const kickFont = `700 ${kickSize}px ${SANS}`;

  ctx.save();
  ctx.font = titleFont;
  const mainW = ctx.measureText(mainLabel).width;
  ctx.font = subFont;
  const subW = subLabel ? ctx.measureText(subLabel.toUpperCase()).width * 1.15 : 0;
  ctx.font = kickFont;
  const kickW = kickerLabel ? ctx.measureText(kickerLabel.toUpperCase()).width * 1.2 : 0;

  const padX = Math.round((styleId === 'stage-caption-pill' ? 34 : 44) * k);
  const padY = Math.round((styleId === 'stage-caption-pill' ? 20 : 28) * k);
  const thumbW = hasThumb ? Math.round(112 * k) : 0;
  const thumbGap = hasThumb ? Math.round(24 * k) : 0;
  const maxBoxW = Math.round(W * 0.86);

  const textColW = Math.min(
    maxBoxW - padX * 2 - thumbW - thumbGap,
    Math.max(mainW, subW, kickW, 240 * k),
  );
  const boxW = Math.min(maxBoxW, Math.round(textColW + padX * 2 + thumbW + thumbGap));

  let contentH = titleSize * 1.12;
  if (kickerLabel) contentH += kickSize * 1.55;
  if (subLabel) contentH += subSize * 1.5;
  const boxH = Math.max(hasThumb ? Math.round(116 * k) : 0, Math.round(contentH + padY * 2));

  const { x, y } = anchorCoords(item.position || 'bottom-left', W, H, boxW, boxH);
  const radius =
    styleId === 'stage-glass-pill' ? Math.round(boxH * 0.48) :
    styleId === 'stage-caption-pill' ? Math.round(16 * k) :
    styleId === 'stage-scenic-badge' ? Math.round(18 * k) :
    styleId === 'stage-sanctuary-card' ? Math.round(4 * k) :
    styleId === 'stage-minimal-rule' ? 0 : Math.round(6 * k);

  // Plate background (alpha outside the plate remains 0!)
  ctx.save();
  if (styleId === 'stage-glass-pill') {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 32 * k;
    ctx.shadowOffsetY = 10 * k;
    roundRectPath(ctx, x, y, boxW, boxH, radius);
    const g = ctx.createLinearGradient(x, y, x, y + boxH);
    g.addColorStop(0, 'rgba(20, 18, 36, 0.84)');
    g.addColorStop(1, 'rgba(10, 9, 22, 0.72)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(1.5, 2 * k);
    ctx.stroke();
    // Luminous top highlight
    const rim = ctx.createLinearGradient(x + radius, y, x + boxW - radius, y);
    rim.addColorStop(0, 'rgba(255,255,255,0)');
    rim.addColorStop(0.5, rgba(accent, 0.85));
    rim.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rim;
    ctx.fillRect(x + radius * 0.7, y, boxW - radius * 1.4, Math.max(2, 2.5 * k));
  } else if (styleId === 'stage-sanctuary-card') {
    const th = themeById('sanctuary');
    ctx.shadowColor = 'rgba(0,0,0,0.52)';
    ctx.shadowBlur = 28 * k;
    ctx.shadowOffsetY = 8 * k;
    roundRectPath(ctx, x, y, boxW, boxH, radius);
    const g = ctx.createLinearGradient(x, y, x + boxW, y + boxH);
    g.addColorStop(0, 'rgba(17, 26, 44, 0.94)');
    g.addColorStop(1, 'rgba(11, 16, 29, 0.88)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = rgba(accent || th.c.accent, 0.72);
    ctx.lineWidth = Math.max(1.5, 2 * k);
    ctx.stroke();
    const inset = Math.round(7 * k);
    ctx.strokeStyle = rgba(accent || th.c.accent, 0.28);
    ctx.lineWidth = Math.max(1, 1.2 * k);
    ctx.strokeRect(x + inset, y + inset, boxW - inset * 2, boxH - inset * 2);
    // Corner gold diamond lozenge
    const d = 6 * k;
    ctx.save();
    ctx.translate(x + inset, y + boxH / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = accent;
    ctx.fillRect(-d / 2, -d / 2, d, d);
    ctx.restore();
  } else if (styleId === 'stage-minimal-rule') {
    ctx.shadowColor = 'rgba(0,0,0,0.34)';
    ctx.shadowBlur = 22 * k;
    ctx.shadowOffsetY = 6 * k;
    ctx.fillStyle = 'rgba(244, 241, 234, 0.96)';
    ctx.fillRect(x, y, boxW, boxH);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = accent;
    ctx.fillRect(x, y, Math.max(6, 9 * k), boxH);
  } else if (styleId === 'stage-caption-pill') {
    roundRectPath(ctx, x, y, boxW, boxH, radius);
    ctx.fillStyle = 'rgba(8, 8, 14, 0.84)';
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.5);
    ctx.lineWidth = Math.max(1.2, 1.6 * k);
    ctx.stroke();
  } else {
    // 'stage-gold-bar' & 'stage-scenic-badge' (Stage Broadcast Classic)
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 30 * k;
    ctx.shadowOffsetY = 8 * k;
    roundRectPath(ctx, x, y, boxW, boxH, radius);
    const g = ctx.createLinearGradient(x, y, x + boxW, y);
    g.addColorStop(0, 'rgba(9, 7, 16, 0.94)');
    g.addColorStop(0.82, 'rgba(13, 10, 24, 0.86)');
    g.addColorStop(1, 'rgba(13, 10, 24, 0.68)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    // Gold vertical bar on left
    const barW = Math.max(5, 7 * k);
    ctx.fillStyle = accent;
    roundRectPath(ctx, x, y, barW, boxH, Math.min(radius, barW / 2));
    ctx.fill();
    // Subtle gold top sweep hairline
    const topG = ctx.createLinearGradient(x, y, x + boxW, y);
    topG.addColorStop(0, rgba(accent, 0.9));
    topG.addColorStop(0.7, rgba(accent, 0.35));
    topG.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = topG;
    ctx.fillRect(x, y, boxW, Math.max(2, 2.5 * k));
  }
  ctx.restore();

  // Optional masked scripture art thumbnail on left edge
  if (hasThumb && artImg) {
    const tx = x + Math.round(18 * k);
    const ty = y + Math.round(14 * k);
    const th = boxH - Math.round(28 * k);
    ctx.save();
    roundRectPath(ctx, tx, ty, thumbW, th, Math.round(10 * k));
    ctx.clip();
    const iw = artImg.naturalWidth || thumbW;
    const ih = artImg.naturalHeight || th;
    const sc = Math.max(thumbW / iw, th / ih);
    ctx.drawImage(artImg, tx + (thumbW - iw * sc) / 2, ty + (th - ih * sc) / 2, iw * sc, ih * sc);
    ctx.restore();
    ctx.save();
    roundRectPath(ctx, tx, ty, thumbW, th, Math.round(10 * k));
    ctx.strokeStyle = rgba(accent, 0.55);
    ctx.lineWidth = Math.max(1, 1.5 * k);
    ctx.stroke();
    ctx.restore();
  }

  // Typography stack
  const isLightPlate = styleId === 'stage-minimal-rule';
  const textInk = isLightPlate ? '#141416' : '#FFFFFF';
  const subInk = isLightPlate ? '#5A5854' : accent;

  const textStartX = x + padX + (hasThumb ? thumbW + thumbGap - Math.round(12 * k) : 0);
  let curY = y + (boxH - contentH) / 2;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  if (kickerLabel) {
    ctx.font = kickFont;
    ctx.fillStyle = isLightPlate ? accent : rgba(accent, 0.92);
    (ctx as any).letterSpacing = `${Math.round(kickSize * 0.18)}px`;
    ctx.fillText(kickerLabel.toUpperCase(), textStartX, curY, textColW);
    (ctx as any).letterSpacing = '0px';
    curY += kickSize * 1.55;
  }

  ctx.font = titleFont;
  ctx.fillStyle = textInk;
  if (!isLightPlate) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10 * k;
    ctx.shadowOffsetY = 2 * k;
  }
  ctx.fillText(mainLabel, textStartX, curY, textColW);
  ctx.shadowColor = 'transparent';
  curY += titleSize * 1.14;

  if (subLabel) {
    ctx.font = subFont;
    ctx.fillStyle = subInk;
    (ctx as any).letterSpacing = `${Math.round(subSize * 0.14)}px`;
    ctx.fillText(subLabel.toUpperCase(), textStartX, curY + 2 * k, textColW);
    (ctx as any).letterSpacing = '0px';
  }

  ctx.restore();
}

// ── Stage Slide Template Field Mapping ────────────────────────────────────────

function slideFieldsForItem(item: GraphicCueItem): Record<string, string> {
  const fields: Record<string, string> = {};
  switch (item.layoutId) {
    case 'sermon-point':
      fields.number = item.reference || '1';
      fields.kicker = item.kicker || 'POINT';
      fields.point = item.body || item.headline;
      fields.support = item.subtitle || '';
      break;
    case 'big-quote':
      fields.quote = item.body || item.headline;
      fields.attribution = item.reference || item.subtitle || item.kicker;
      break;
    case 'sermon-title':
      fields.series = item.kicker || 'MESSAGE';
      fields.title = item.headline;
      fields.speaker = item.subtitle || '';
      fields.reference = item.reference || '';
      break;
    case 'giving':
      fields.kicker = item.kicker || 'TITHES & OFFERINGS';
      fields.title = item.headline || 'Generosity';
      fields.message = item.body || 'Thank you for giving.';
      break;
    case 'speaker':
      fields.kicker = item.kicker || 'SPEAKER';
      fields.name = item.headline;
      fields.role = item.subtitle || '';
      fields.bio = item.body || '';
      if (item.imageUrl) fields.photoUrl = item.imageUrl;
      break;
    case 'announcement':
      fields.kicker = item.kicker || 'ANNOUNCEMENT';
      fields.title = item.headline;
      fields.detail = item.body || '';
      break;
    case 'cine-story':
      fields.heading = item.headline;
      if (item.imageUrl) fields.image = item.imageUrl;
      break;
    case 'cine-title':
      fields.kicker = item.kicker || 'SCRIPTURE';
      fields.title = item.headline;
      if (item.imageUrl) fields.image = item.imageUrl;
      break;
    case 'benediction':
      fields.kicker = item.kicker || 'BLESSING';
      fields.text = item.body || item.headline;
      fields.reference = item.reference || '';
      break;
    default:
      fields.kicker = item.kicker || '';
      fields.title = item.headline;
      fields.subtitle = item.subtitle || '';
      fields.detail = item.body || '';
      fields.text = item.body || '';
      fields.quote = item.body || item.headline;
      fields.reference = item.reference || '';
      if (item.imageUrl) fields.imageUrl = item.imageUrl;
      break;
  }
  if (item.transparentBackground) {
    fields[GROUND_FIELD] = 'translucent';
  }
  return fields;
}

// ── Main Render Entry ─────────────────────────────────────────────────────────

/**
 * Render any `GraphicCueItem` into an existing Canvas2D context at W×H.
 * Always clears to transparent RGBA (`0,0,0,0`) first so transparent regions preserve true alpha.
 */
export async function renderGraphicItemToCanvas(
  ctx: CanvasRenderingContext2D,
  item: GraphicCueItem,
  W: number,
  H: number,
): Promise<void> {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const hasArt = item.imageMode !== 'template' && !!item.imageUrl;
  const artImg = hasArt ? await loadImageElement(item.imageUrl) : null;

  // 1. Fabula CG renderer (always alpha-transparent around plates!)
  if (item.renderer === 'fabula-cg') {
    const cg = findCgGraphic(item.cgGraphicId || 'sanctuary.lt-strap');
    if (cg) {
      await ensureCgFonts(cg);
      const isAddrOnly = item.ruleKind === 'scripture' && item.addressOnly;
      const fields: Record<string, string> = {};
      for (const f of cg.fields || []) {
        if (/kicker|tag|label|eyebrow/i.test(f.key)) {
          fields[f.key] = isAddrOnly ? (item.showTranslationInLowerThird ? item.translation : 'SCRIPTURE') : (item.kicker || 'SCRIPTURE');
        } else if (/sub|role|detail|line2|source/i.test(f.key)) {
          fields[f.key] = isAddrOnly ? (item.showTranslationInLowerThird ? item.translation : '') : (item.subtitle || item.reference || '');
        } else {
          fields[f.key] = isAddrOnly ? (item.reference || item.headline) : (item.headline || item.reference);
        }
      }
      const ref = {
        graphicId: cg.id,
        fields,
        palette: item.accent ? { accent: item.accent } : undefined,
      };
      await preloadCgImages(cg, ref);
      drawCgGraphic(ctx, cg, 3.0, Infinity, W, H, ref, { tracking: false });
      ctx.restore();
      return;
    }
  }

  // 2. Stage Address-Only Broadcast Lower Third (100% alpha PNG ready!)
  if (item.kind === 'lower-third' && (item.renderer === 'stage-address-lt' || item.addressOnly)) {
    drawStageAddressLowerThird(ctx, item, W, H, artImg);
    ctx.restore();
    return;
  }

  // 3. Stage Slide Templates (Full Page)
  if (item.renderer === 'stage-slide') {
    const fields = slideFieldsForItem(item);
    const objs = buildSlideObjects(item.layoutId, item.themeId, fields, W, H);
    if (objs) {
      await loadSlideFonts(objs);
      if (artImg && !item.transparentBackground) {
        drawCoverImage(ctx, artImg, W, H);
        if (item.imageScrimOpacity > 0) {
          ctx.fillStyle = `rgba(6,5,12,${Math.max(0, Math.min(0.85, item.imageScrimOpacity))})`;
          ctx.fillRect(0, 0, W, H);
        }
      }
      const th = resolveTheme(item.themeId, fields);
      const clock = { t: 0, enterT: Infinity, exitT: -1, reduced: true };
      const stripGround = item.transparentBackground || !!artImg;
      drawSlideObjects(ctx, objs, th, W, H, clock, stripGround ? (o) => o.templateRole !== 'GROUND' : undefined);
    } else {
      renderSlideTemplate(ctx, item.layoutId, item.themeId, fields, W, H, { t: 0, enterP: 1, exitP: 0, reducedMotion: true });
    }
    ctx.restore();
    return;
  }

  // 4. Stage Scripture Layouts (`services/ambo/scriptureLayouts.ts` — ALL Stage defaults!)
  const chosenLayout = scriptureLayoutById(item.layoutId);
  let effectiveLayoutId = chosenLayout.id;

  if (item.transparentBackground && chosenLayout.background === 'opaque') {
    // User explicitly requested PNG alpha key on an opaque layout → use Stage's transparent typography look
    effectiveLayoutId = item.kind === 'lower-third' ? 'lower-third' : 'story-verse';
  } else if (artImg && !item.transparentBackground) {
    // Draw generated/custom scripture imagery full-bleed beneath Stage's scripture layout!
    drawCoverImage(ctx, artImg, W, H);
    if (item.imageScrimOpacity > 0) {
      const rg = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.08, W / 2, H * 0.48, Math.max(W, H) * 0.65);
      rg.addColorStop(0, `rgba(7,5,12,${Math.min(0.85, item.imageScrimOpacity * 1.15)})`);
      rg.addColorStop(1, `rgba(7,5,12,${Math.min(0.75, item.imageScrimOpacity * 0.65)})`);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }
    if (chosenLayout.background === 'opaque') {
      // Opaque layouts fill the full canvas; overlay Story Verse typography cleanly over the generated art!
      effectiveLayoutId = 'story-verse';
    }
  }

  const state: ScriptureState = {
    w: W,
    h: H,
    t: 2.5,
    mt: 2.5,
    text: item.body || item.headline,
    reference: item.reference || item.headline,
    translation: item.translation || undefined,
    accent: item.accent || GOLD,
    refScale: item.refScale || 1.35,
    enterP: 1,
    exitP: 0,
    transition: 'crossfade',
  };
  renderScripture(ctx, effectiveLayoutId, state);
  ctx.restore();
}

// ── Alpha Channel Inspection, Trimming & PNG Export ───────────────────────────

/** Check whether a canvas actually contains transparent pixels (alpha < 255). */
export function canvasHasTransparency(canvas: HTMLCanvasElement): boolean {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    // Sample edges + sparse grid first for instant speed even on 4K canvases.
    const { width: W, height: H } = canvas;
    const data = ctx.getImageData(0, 0, W, H).data;
    const step = Math.max(4, Math.floor((W * H) / 4096) * 4);
    for (let i = 3; i < data.length; i += step) {
      if (data[i] < 250) return true;
    }
    // Check four corners explicitly
    const corners = [3, (W - 1) * 4 + 3, ((H - 1) * W) * 4 + 3, (W * H - 1) * 4 + 3];
    for (const idx of corners) {
      if (data[idx] < 250) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Crop a transparent canvas tightly around its visible non-zero-alpha pixels. */
export function trimCanvasAlpha(src: HTMLCanvasElement, padding = 16): HTMLCanvasElement {
  const ctx = src.getContext('2d', { willReadFrequently: true });
  if (!ctx) return src;
  const W = src.width;
  const H = src.height;
  const data = ctx.getImageData(0, 0, W, H).data;
  let minX = W;
  let minY = H;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (data[row + x * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return src;

  const x0 = Math.max(0, minX - padding);
  const y0 = Math.max(0, minY - padding);
  const cw = Math.min(W - x0, maxX - minX + 1 + padding * 2);
  const ch = Math.min(H - y0, maxY - minY + 1 + padding * 2);

  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d')!.drawImage(src, x0, y0, cw, ch, 0, 0, cw, ch);
  return out;
}

/** Safe filename stem for a cue graphic (timecoded + type + sanitized title). */
export function graphicFileName(item: GraphicCueItem, index?: number): string {
  const tc = formatTimecode(item.startSec, true).replace(/:/g, '-');
  const tag = item.kind === 'lower-third' ? 'LT' : 'FP';
  const slug = (item.reference || item.headline || 'graphic')
    .replace(/[:/\\?*"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  const num = index !== undefined ? `${String(index + 1).padStart(2, '0')}_` : '';
  return `${num}${tc}_${tag}_${slug || 'graphic'}.png`;
}

/** Render a graphic item into a 32-bit RGBA PNG Blob with alpha channel intact. */
export async function renderGraphicToPngBlob(
  item: GraphicCueItem,
  opts: { width?: number; height?: number } = {},
): Promise<{ blob: Blob; width: number; height: number; hasTransparency: boolean; filename: string }> {
  const W = opts.width ?? 1920;
  const H = opts.height ?? 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: true })!;
  await renderGraphicItemToCanvas(ctx, item, W, H);

  const finalCanvas = item.trimToBounds ? trimCanvasAlpha(canvas, 20) : canvas;
  const hasTransparency = canvasHasTransparency(finalCanvas);

  const blob = await new Promise<Blob>((resolve, reject) => {
    finalCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('PNG export failed'))),
      'image/png',
    );
  });

  return {
    blob,
    width: finalCanvas.width,
    height: finalCanvas.height,
    hasTransparency,
    filename: graphicFileName(item),
  };
}

/** Build a CMX3600 EDL for the exported graphics so editors can conform in Resolve/Premiere/Fabula. */
export function graphicsToEdl(items: GraphicCueItem[], title = 'CUE GRAPHICS', fps = 30): string {
  const tc = (s: number) => {
    const f = Math.round((Math.max(0, s) + 3600) * fps);
    const ff = f % fps;
    const tot = (f - ff) / fps;
    const ss = tot % 60;
    const mm = Math.floor(tot / 60) % 60;
    const hh = Math.floor(tot / 3600);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(hh)}:${p(mm)}:${p(ss)}:${p(ff)}`;
  };
  const lines = [`TITLE: ${title.toUpperCase()}`, 'FCM: NON-DROP FRAME', ''];
  items.forEach((item, i) => {
    const dur = Math.max(1, item.endSec - item.startSec);
    const fname = graphicFileName(item, i);
    lines.push(`${String(i + 1).padStart(3, '0')}  AX       V     C        ${tc(0)} ${tc(dur)} ${tc(item.startSec)} ${tc(item.startSec + dur)}`);
    lines.push(`* FROM CLIP NAME: ${fname}`);
    lines.push(`* COMMENT: ${item.kind.toUpperCase()} | ${item.reference || item.headline}`);
  });
  return lines.join('\n') + '\n';
}

/** Batch render all selected graphics as PNGs (with alpha channel) and bundle into a .ZIP. */
export async function exportGraphicsPackZip(
  items: GraphicCueItem[],
  transcript: TranscriptDocument | null,
  opts: {
    width?: number;
    height?: number;
    onProgress?: (done: number, total: number, currentName: string) => void;
  } = {},
): Promise<{ blob: Blob; filename: string; count: number }> {
  const files: Record<string, Uint8Array> = {};
  const manifest: Array<Record<string, unknown>> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const fname = graphicFileName(item, i);
    opts.onProgress?.(i, items.length, fname);
    const rendered = await renderGraphicToPngBlob(item, { width: opts.width, height: opts.height });
    const bytes = new Uint8Array(await rendered.blob.arrayBuffer());
    const folder = item.kind === 'lower-third' ? 'lower-thirds' : 'full-pages';
    files[`${folder}/${fname}`] = bytes;
    manifest.push({
      file: `${folder}/${fname}`,
      id: item.id,
      groupId: item.groupId,
      kind: item.kind,
      ruleKind: item.ruleKind,
      startSec: item.startSec,
      endSec: item.endSec,
      reference: item.reference,
      headline: item.headline,
      body: item.body,
      translation: item.translation,
      addressOnly: item.addressOnly,
      width: rendered.width,
      height: rendered.height,
      hasAlphaChannel: rendered.hasTransparency,
      layoutId: item.layoutId,
      imageMode: item.imageMode,
    });
  }

  if (transcript) {
    files['transcript.txt'] = strToU8(
      transcript.segments
        .map((s) => `[${formatTimecode(s.startSec, true)}] ${s.text}`)
        .join('\n'),
    );
    files['transcript.srt'] = strToU8(segmentsToSrt(transcript.segments));
  }
  files['cues.json'] = strToU8(JSON.stringify({ exportedAt: new Date().toISOString(), count: items.length, items: manifest }, null, 2));
  files['cues.edl'] = strToU8(graphicsToEdl(items, transcript?.sourceName || 'Cue Graphics'));

  opts.onProgress?.(items.length, items.length, 'Packaging ZIP...');
  const zipped = zipSync(files, { level: 0 }); // PNGs are already compressed; store fast
  const baseName = (transcript?.sourceName || 'cue-graphics')
    .replace(/\.[^.]+$/, '')
    .replace(/[^\w\-]+/g, '_')
    .slice(0, 40);
  return {
    blob: new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' }),
    filename: `${baseName}_graphics_alpha_pngs.zip`,
    count: items.length,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }, 25_000);
}

export { SCRIPTURE_LAYOUTS };
