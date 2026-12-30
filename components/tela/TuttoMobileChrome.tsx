/**
 * TuttoMobileChrome — Responsive Mobile & Foldable UI Suite for Plajah Tutto (formerly Tela).
 *
 * Implements Claude's approved Tutto mobile boards (`Main`, `Editor`, `Layers`, `Style`,
 * `Export`, `TextEdit`, `Landscape`, `Foldable`) across dark & light Plajah themes:
 *   - TuttoMobileHome       : Home / file browser overlay with quick format pills & 2-col card grid
 *   - TuttoMobileTopBar     : Slim 48px bar (Back/Home, Title, Undo/Redo, Zoom Fit, ONE Export CTA)
 *   - TuttoMobileToolDock   : Floating bottom dock (portrait/foldable) or 56px left rail (landscape)
 *   - TuttoSelectionPill    : Quick selection context pill above the dock on phone portrait
 *   - TuttoMobileInspector  : Slide-up bottom sheets (portrait), right side sheet (landscape),
 *                             or fixed right two-pane inspector (foldable >= 720px)
 *   - TuttoKeyboardTextBar  : Single-row text formatting bar floating above the soft keyboard
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { TemplateShelf } from '../writing/TemplateShelf';
import type { WriteKind } from '../writing/StartWriting';
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDown,
  ArrowUp,
  Bold,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  FileUp,
  Folder,
  Home,
  Image as ImageIcon,
  Italic,
  Layers,
  LayoutGrid,
  Lock,
  MessageSquare,
  Minus,
  MousePointer2,
  Pencil,
  PenLine,
  Plus,
  Presentation,
  Redo2,
  Search,
  Shapes,
  Sliders,
  Sparkles,
  Square,
  Star,
  Trash2,
  Type,
  Underline,
  Undo2,
  Unlock,
  Users,
  X,
  Atom,
} from 'lucide-react';
import type {
  TelaDocMeta,
  TelaFrame,
  TelaImageDevice,
  TelaImageLayer,
  TelaVectorDevice,
  TelaVectorObject,
} from '../../types';
import type { ExportActions } from './shell/ExportDialog';
import type { TelaHomeDocumentKind } from './TelaHome';
import { deviceToSvg } from '../../services/tela/geometry/serialize';
import {
  ensureFontsLoaded,
  fontCss,
  fontKeysInStacks,
  FONTS,
  type FontKey,
} from '../../services/tela/telaFonts';
import { filterRecents, isSharedWithMe, type RecentScope } from '../../services/tela/recentScope';
import { TELA_TEMPLATE_GALLERY, type TelaDesignTemplate } from '../../services/tela/telaTemplateRegistry';
import {
  buildExportFilename,
  computeSheetHeightPx,
  supportsTransparency,
  TUTTO_LANDSCAPE_DOCK_W,
  TUTTO_MOBILE_TOPBAR_H,
  type TuttoExportFormat,
  type TuttoExportScale,
  type TuttoKeyboardState,
  type TuttoPaneLayout,
  type TuttoSheetDetent,
  type TuttoSheetId,
} from '../../services/tela/tuttoMobileLayout';

// ── Plajah Theme-Reactive Tokens ─────────────────────────────────────────────

const T = {
  ground: 'var(--bg-color, #020202)',
  chrome: 'color-mix(in srgb, var(--bg-color, #020202) 92%, transparent)',
  sheetBg: 'color-mix(in srgb, var(--bg-color, #0b0912) 96%, var(--pj-text, #ffffff) 4%)',
  surface: 'var(--pj-surface, rgba(255,255,255,0.05))',
  surface2: 'var(--pj-surface-2, rgba(255,255,255,0.09))',
  glass: 'var(--pj-glass-2, rgba(255,255,255,0.08))',
  border: 'var(--pj-border, rgba(255,255,255,0.11))',
  borderStrong: 'var(--pj-border-strong, rgba(255,255,255,0.22))',
  text: 'var(--pj-text, #F5F3F7)',
  text2: 'var(--pj-text-2, rgba(245,243,247,0.78))',
  muted: 'var(--pj-text-muted, rgba(245,243,247,0.58))',
  eyebrow: 'var(--pj-accent-ink, #FF8C00)',
  activeBg: 'var(--pj-purple-soft, rgba(107,0,153,0.24))',
  activeBorder: 'rgba(107,0,153,0.58)',
  cyan: 'var(--pj-cyan, #00DAF3)',
  danger: 'var(--pj-danger, #EF4444)',
  dangerSoft: 'var(--pj-danger-soft, rgba(239,68,68,0.14))',
  success: 'var(--pj-success, #06D6A0)',
  gradBrand: 'var(--pj-grad-brand, linear-gradient(135deg, #6B0099 0%, #D40055 100%))',
  glowBrand: 'var(--pj-glow-brand, 0 6px 22px rgba(212,0,85,0.34))',
  fontDisplay: "var(--font-display, 'Outfit', system-ui, sans-serif)",
  fontBody: "var(--font-body, 'Inter', system-ui, sans-serif)",
} as const;

const GRADIENT_CTA_CLASS =
  'bg-gradient-to-br from-[#6B0099] to-[#D40055] active:scale-[0.97] transition-transform';

const MOBILE_FONT_KEYS: FontKey[] = [
  'outfit',
  'inter',
  'dmSans',
  'spaceGrotesk',
  'playfair',
  'lora',
  'cinzel',
  'bebas',
  'bangers',
  'jetbrains',
  'caveat',
];

const FILL_SWATCHES = [
  '#FFFFFF',
  '#020202',
  '#1B1523',
  '#6B0099',
  '#D40055',
  '#FF8C00',
  '#FFB347',
  '#00DAF3',
  '#06D6A0',
  '#F59E0B',
  '#EF4444',
  '#D0BCFF',
];

const STROKE_SWATCHES = ['none', '#FFFFFF', '#020202', '#6B0099', '#D40055', '#00DAF3', '#FF8C00'];

const FONT_WEIGHTS: Array<{ value: number; label: string }> = [
  { value: 400, label: 'Reg' },
  { value: 500, label: 'Med' },
  { value: 600, label: 'Semi' },
  { value: 700, label: 'Bold' },
  { value: 800, label: 'Black' },
];

const CARD_ACCENT_SWATCHES = [
  { paper: '#3A0757', ink: '#FF8C00' },
  { paper: '#FFFFFF', ink: '#2B1A3A' },
  { paper: '#F7EBD9', ink: '#B5122F' },
  { paper: '#10202A', ink: '#00DAF3' },
  { paper: '#1D1433', ink: '#D0BCFF' },
];

function formatRelativeDate(ts: number): string {
  if (!ts) return 'Recent';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 2) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.round(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

async function renderSvgToRasterBlob(
  svgMarkup: string,
  width: number,
  height: number,
  scale: TuttoExportScale,
  format: 'PNG' | 'JPG' | 'WEBP',
  transparent: boolean,
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgMarkup], { type: 'image/svg+xml' }));
  try {
    const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not rasterize page artwork.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D export is unavailable.');
    if (!transparent || format === 'JPG') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
    const mime =
      format === 'JPG' ? 'image/jpeg' : format === 'WEBP' ? 'image/webp' : 'image/png';
    const quality = format === 'PNG' ? undefined : 0.92;
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error(`${format} encoding failed.`))),
        mime,
        quality,
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function renderImageDeviceToRasterBlob(
  imgDevice: TelaImageDevice,
  scale: TuttoExportScale,
  format: 'PNG' | 'JPG' | 'WEBP',
  transparent: boolean,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(imgDevice.width * scale));
  canvas.height = Math.max(1, Math.round(imgDevice.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D export is unavailable.');
  if (!transparent || format === 'JPG') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  for (const layer of imgDevice.layers) {
    if (!layer.visible || !layer.src) continue;
    try {
      const el = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = layer.src;
      });
      ctx.save();
      ctx.globalAlpha = layer.opacity ?? 1;
      ctx.drawImage(
        el,
        layer.x * scale,
        layer.y * scale,
        layer.w * scale,
        layer.h * scale,
      );
      ctx.restore();
    } catch {
      // Skip layers that fail CORS image load rather than aborting the whole export
    }
  }
  const mime =
    format === 'JPG' ? 'image/jpeg' : format === 'WEBP' ? 'image/webp' : 'image/png';
  const quality = format === 'PNG' ? undefined : 0.92;
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error(`${format} encoding failed.`))),
      mime,
      quality,
    );
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. MOBILE HOME / FILE BROWSER OVERLAY (`Main.dc.html`)
// ═════════════════════════════════════════════════════════════════════════════

export interface TuttoMobileHomeProps {
  recent: TelaDocMeta[];
  viewerUid: string | null;
  memberOrgIds: string[];
  layout: TuttoPaneLayout;
  onOpen: (id: string) => void;
  onCreateNewDesign: () => void;
  onCreateDoc: (kind: TelaHomeDocumentKind) => void;
  /** Opens the template sheet at one kind of writing. */
  onTemplates?: (kind: WriteKind) => void;
  onCreatePoster: () => void;
  onCreateComic: () => void;
  onOpenPdf: () => void;
  onCreateSlides: () => void;
  onOpen3D: () => void;
  onChooseTemplate: (template: TelaDesignTemplate) => void;
  onImport: () => void;
  onBack?: () => void;
}

export const TuttoMobileHome: React.FC<TuttoMobileHomeProps> = ({
  recent,
  viewerUid,
  memberOrgIds,
  layout,
  onOpen,
  onCreateNewDesign,
  onCreateDoc,
  onTemplates,
  onCreatePoster,
  onCreateComic,
  onOpenPdf,
  onCreateSlides,
  onOpen3D,
  onChooseTemplate,
  onImport,
  onBack,
}) => {
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'home' | 'files' | 'shared' | 'templates'>('home');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'mine' | 'shared'>('all');

  const quickFormats = useMemo(
    () => [
      { id: 'doc', label: 'Doc', mark: 'Aa', tint: 'rgba(0,218,243,0.16)', ink: '#00B8CC', run: () => onCreateDoc('BLANK') },
      { id: 'poster', label: 'Poster', mark: '◩', tint: 'rgba(212,0,85,0.16)', ink: '#D40055', run: onCreatePoster },
      { id: 'comic', label: 'Comic', mark: '▦', tint: 'rgba(107,0,153,0.20)', ink: '#9B3FD0', run: onCreateComic },
      { id: 'pdf', label: 'PDF', mark: 'PDF', tint: 'rgba(255,140,0,0.16)', ink: '#E07B00', run: onOpenPdf },
      { id: 'slides', label: 'Slides', mark: '▣', tint: 'rgba(99,102,241,0.18)', ink: '#818CF8', run: onCreateSlides },
      { id: '3d', label: '3D', mark: '3D', tint: 'rgba(6,214,160,0.16)', ink: '#04A87E', run: onOpen3D },
    ],
    [onCreateDoc, onCreatePoster, onCreateComic, onOpenPdf, onCreateSlides, onOpen3D],
  );

  const visibleDocs = useMemo(() => {
    const scope: RecentScope =
      activeTab === 'shared' || scopeFilter === 'shared'
        ? { kind: 'shared' }
        : scopeFilter === 'mine'
          ? { kind: 'mine' }
          : { kind: 'mine' };
    const base =
      activeTab === 'shared' || scopeFilter === 'shared'
        ? recent.filter(d => isSharedWithMe(d, viewerUid))
        : scopeFilter === 'all'
          ? recent
          : filterRecents(recent, scope, viewerUid, memberOrgIds);
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(d => (d.title || 'Untitled').toLowerCase().includes(q));
  }, [recent, viewerUid, memberOrgIds, activeTab, scopeFilter, search]);

  const templates = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = TELA_TEMPLATE_GALLERY.slice(0, 16);
    if (!q) return list;
    return list.filter(
      t =>
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q),
    );
  }, [search]);

  const gridCols = layout.isTwoPane ? 'grid-cols-3' : 'grid-cols-2';

  return (
    <div
      data-testid="tutto-mobile-home"
      className="flex-1 w-full h-full min-h-0 flex flex-col relative overflow-hidden"
      style={{
        background: T.ground,
        color: T.text,
        fontFamily: T.fontBody,
      }}
    >
      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-36 custom-scrollbar">
        {/* Top Row: Back (optional) + Tutto mark + Import */}
        <div className="flex items-center gap-2.5 min-h-[48px]">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="grid place-items-center rounded-full shrink-0"
              style={{
                width: 44,
                height: 44,
                background: T.surface,
                border: `1px solid ${T.border}`,
                color: T.text,
              }}
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <span
            className="grid place-items-center rounded-[11px] shrink-0"
            style={{ width: 34, height: 34, background: '#6B0099', color: '#FFFFFF' }}
          >
            <LayoutGrid size={18} />
          </span>
          <span
            style={{
              fontFamily: T.fontDisplay,
              fontWeight: 700,
              fontSize: 22,
              letterSpacing: '-0.02em',
              color: T.text,
            }}
          >
            Tutto
          </span>
          <span className="flex-1" />
          <button
            type="button"
            onClick={onImport}
            aria-label="Import file"
            className="inline-flex items-center gap-1.5 px-3.5 rounded-full font-semibold text-[13px] shrink-0"
            style={{
              minHeight: 44,
              background: T.surface,
              border: `1px solid ${T.border}`,
              color: T.text,
            }}
          >
            <FileUp size={16} />
            <span>Import</span>
          </button>
        </div>

        {/* Eyebrow + Outfit Display Title */}
        <div
          className="mt-3 uppercase font-bold"
          style={{
            fontSize: 11,
            letterSpacing: '0.16em',
            color: T.eyebrow,
          }}
        >
          TUTTO · DOCS · POSTERS · COMICS · PDF · SLIDES · 3D
        </div>
        <h1
          className="mt-1.5"
          style={{
            fontFamily: T.fontDisplay,
            fontWeight: 700,
            fontSize: layout.isTwoPane ? 34 : 30,
            lineHeight: 1.1,
            letterSpacing: '-0.02em',
            color: T.text,
          }}
        >
          Make anything.
        </h1>

        {/* Search Pill */}
        <label
          className="mt-4 flex items-center gap-2.5 px-4 rounded-full"
          style={{
            minHeight: 46,
            background: T.surface,
            border: `1px solid ${T.border}`,
            color: T.muted,
          }}
        >
          <Search size={17} className="shrink-0" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={activeTab === 'templates' ? 'Search templates' : 'Search your files'}
            aria-label="Search your files"
            className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[15px]"
            style={{ color: T.text }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="grid place-items-center rounded-full shrink-0"
              style={{ width: 32, height: 32, color: T.muted }}
            >
              <X size={15} />
            </button>
          )}
        </label>

        {/* Quick Format Pills (Doc, Poster, Comic, PDF, Slides, 3D) */}
        <div className="mt-4">
          <div className="flex items-center justify-between mb-2">
            <h2
              style={{
                fontFamily: T.fontDisplay,
                fontWeight: 600,
                fontSize: 16,
                color: T.text,
              }}
            >
              Start new
            </h2>
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'templates' ? 'home' : 'templates')}
              className="text-[13px] font-semibold px-2 rounded-full"
              style={{ minHeight: 44, color: T.text2 }}
            >
              {activeTab === 'templates' ? 'Back to files' : 'Templates'}
            </button>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            {quickFormats.map(item => (
              <button
                key={item.id}
                type="button"
                data-testid={`tutto-quick-${item.id}`}
                onClick={item.run}
                className="inline-flex items-center gap-2 pl-2 pr-3.5 rounded-full shrink-0 font-semibold text-[13px]"
                style={{
                  minHeight: 44,
                  background: T.surface,
                  border: `1px solid ${T.border}`,
                  color: T.text,
                }}
              >
                <span
                  className="grid place-items-center rounded-full text-[11px] font-extrabold shrink-0"
                  style={{
                    width: 28,
                    height: 28,
                    background: item.tint,
                    color: item.ink,
                  }}
                >
                  {item.mark}
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {onTemplates && !search && activeTab !== 'templates' && <TemplateShelf onPick={onTemplates} />}

        {/* Templates Tab OR Recent Cloud Documents 2-col Card Grid */}
        {activeTab === 'templates' ? (
          <div className="mt-5">
            <h2
              className="mb-3"
              style={{
                fontFamily: T.fontDisplay,
                fontWeight: 600,
                fontSize: 18,
                color: T.text,
              }}
            >
              Templates ({templates.length})
            </h2>
            <div className={`grid ${gridCols} gap-3`}>
              {templates.map((tpl, idx) => {
                const swatch = CARD_ACCENT_SWATCHES[idx % CARD_ACCENT_SWATCHES.length];
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => onChooseTemplate(tpl)}
                    className="flex flex-col text-left gap-2 rounded-[20px] p-3"
                    style={{
                      background: T.surface,
                      border: `1px solid ${T.border}`,
                      color: T.text,
                    }}
                  >
                    <div
                      className="w-full h-24 rounded-[14px] grid place-items-center"
                      style={{ background: swatch.paper }}
                    >
                      <div className="w-[64%] flex flex-col gap-1.5">
                        <div className="h-2 w-[78%] rounded-full" style={{ background: swatch.ink }} />
                        <div className="h-1.5 w-[52%] rounded-full opacity-60" style={{ background: swatch.ink }} />
                      </div>
                    </div>
                    <div className="text-[13px] font-semibold truncate w-full">{tpl.name}</div>
                    <div className="text-[11px] truncate w-full" style={{ color: T.muted }}>
                      {tpl.category} · {tpl.pages.length}p
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="mt-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2
                style={{
                  fontFamily: T.fontDisplay,
                  fontWeight: 600,
                  fontSize: 18,
                  color: T.text,
                }}
              >
                {activeTab === 'shared' ? 'Shared with you' : 'Recent documents'}
              </h2>
              <div className="flex items-center gap-1">
                {(['all', 'mine', 'shared'] as const).map(f => {
                  const on = (activeTab === 'shared' ? 'shared' : scopeFilter) === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => {
                        setScopeFilter(f);
                        if (activeTab === 'shared' && f !== 'shared') setActiveTab('home');
                      }}
                      className="px-3 rounded-full text-[12px] font-semibold capitalize"
                      style={{
                        minHeight: 44,
                        background: on ? T.activeBg : 'transparent',
                        border: `1px solid ${on ? T.activeBorder : T.border}`,
                        color: on ? T.text : T.muted,
                      }}
                    >
                      {f}
                    </button>
                  );
                })}
              </div>
            </div>

            {visibleDocs.length === 0 ? (
              <div
                className="rounded-[20px] p-6 text-center"
                style={{
                  background: T.surface,
                  border: `1px solid ${T.border}`,
                }}
              >
                <div
                  className="text-[15px] font-semibold"
                  style={{ fontFamily: T.fontDisplay, color: T.text }}
                >
                  {search ? 'No matching documents' : 'Your canvas library is ready'}
                </div>
                <p className="mt-1 text-[13px]" style={{ color: T.muted }}>
                  {search
                    ? `Nothing matched "${search}". Try a different title or start a new design.`
                    : 'Tap New design below or pick a quick format to begin.'}
                </p>
              </div>
            ) : (
              <div className={`grid ${gridCols} gap-3`} data-testid="tutto-recent-grid">
                {visibleDocs.slice(0, 24).map((item, idx) => {
                  const swatch = CARD_ACCENT_SWATCHES[idx % CARD_ACCENT_SWATCHES.length];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onOpen(item.id)}
                      className="flex flex-col gap-2 text-left rounded-[20px] p-2.5"
                      style={{
                        background: T.surface,
                        border: `1px solid ${T.border}`,
                        color: T.text,
                        minHeight: 164,
                      }}
                    >
                      <div
                        className="w-full h-[108px] rounded-[14px] grid place-items-center overflow-hidden"
                        style={{
                          background: T.surface2,
                          border: `1px solid ${T.border}`,
                        }}
                      >
                        <div
                          className="rounded-[4px] flex flex-col justify-end p-2 gap-1 shadow-md"
                          style={{
                            width: 68,
                            height: 86,
                            background: swatch.paper,
                          }}
                        >
                          <div className="h-1.5 w-[72%] rounded-full" style={{ background: swatch.ink }} />
                          <div className="h-1 w-[46%] rounded-full opacity-60" style={{ background: swatch.ink }} />
                        </div>
                      </div>
                      <div className="px-1 min-w-0 w-full">
                        <div className="text-[14px] font-semibold truncate">
                          {item.title || 'Untitled document'}
                        </div>
                        <div className="text-[12px] truncate mt-0.5" style={{ color: T.muted }}>
                          {item.sharedBy ? `Shared · ${item.sharedBy}` : formatRelativeDate(item.updatedAt)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ONE Purple-to-Magenta Gradient CTA on Home */}
      <button
        type="button"
        data-testid="tutto-new-design-cta"
        onClick={onCreateNewDesign}
        className={`fixed right-5 z-30 inline-flex items-center gap-2 px-5 rounded-full font-bold text-[15px] ${GRADIENT_CTA_CLASS}`}
        style={{
          bottom: 84,
          minHeight: 50,
          backgroundImage: T.gradBrand,
          boxShadow: T.glowBrand,
          color: '#FFFFFF',
        }}
      >
        <Plus size={18} />
        <span>New design</span>
      </button>

      {/* Bottom Tab Bar (Home / Files / Shared / Templates) */}
      <nav
        aria-label="Tutto navigation"
        className="shrink-0 grid grid-cols-4 px-3 pt-1.5 pb-2.5 z-20"
        style={{
          minHeight: 68,
          background: T.chrome,
          borderTop: `1px solid ${T.border}`,
          backdropFilter: 'blur(18px)',
        }}
      >
        {(
          [
            { id: 'home', label: 'Home', icon: <Home size={19} /> },
            { id: 'files', label: 'Files', icon: <Folder size={19} /> },
            { id: 'shared', label: 'Shared', icon: <Users size={19} /> },
            { id: 'templates', label: 'Templates', icon: <LayoutGrid size={19} /> },
          ] as const
        ).map(tab => {
          const on = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold"
              style={{
                minHeight: 48,
                color: on ? T.text : T.muted,
              }}
            >
              <span
                className="grid place-items-center rounded-full px-4 py-1"
                style={{
                  background: on ? T.activeBg : 'transparent',
                }}
              >
                {tab.icon}
              </span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// 2. SLIM 48px MOBILE EDITOR TOP BAR (`Editor.dc.html`)
// ═════════════════════════════════════════════════════════════════════════════

export interface TuttoMobileTopBarProps {
  title: string;
  saveLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  zoom: number;
  exportSheetActive: boolean;
  onHome: () => void;
  onRenameTitle: (next: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomFit: () => void;
  onOpenExport: () => void;
}

export const TuttoMobileTopBar: React.FC<TuttoMobileTopBarProps> = ({
  title,
  saveLabel,
  canUndo,
  canRedo,
  zoom,
  exportSheetActive,
  onHome,
  onRenameTitle,
  onUndo,
  onRedo,
  onZoomFit,
  onOpenExport,
}) => {
  const [editingTitle, setEditingTitle] = useState(false);

  return (
    <header
      data-testid="tutto-mobile-topbar"
      className="shrink-0 flex items-center gap-1 px-1.5 relative z-[95] select-none"
      style={{
        height: TUTTO_MOBILE_TOPBAR_H,
        background: T.chrome,
        borderBottom: `1px solid ${T.border}`,
        backdropFilter: 'blur(18px)',
        fontFamily: T.fontBody,
      }}
    >
      {/* Back / Home */}
      <button
        type="button"
        onClick={onHome}
        aria-label="Back to Tutto Home"
        className="grid place-items-center rounded-full shrink-0"
        style={{ width: 44, height: 44, color: T.text }}
      >
        <ChevronLeft size={20} />
      </button>

      {/* Document Title */}
      <div className="flex-1 min-w-0 pr-1">
        {editingTitle ? (
          <input
            autoFocus
            value={title}
            onChange={e => onRenameTitle(e.target.value)}
            onBlur={() => setEditingTitle(false)}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === 'Escape') setEditingTitle(false);
            }}
            aria-label="Document title"
            className="w-full h-9 px-2.5 rounded-full text-[14px] font-semibold outline-none"
            style={{
              background: T.surface2,
              border: `1px solid ${T.borderStrong}`,
              color: T.text,
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingTitle(true)}
            className="w-full text-left flex flex-col justify-center min-w-0 rounded-xl px-1"
            style={{ minHeight: 44 }}
            title="Tap to rename document"
          >
            <span
              className="block text-[14px] font-semibold truncate leading-tight"
              style={{ fontFamily: T.fontDisplay, color: T.text }}
            >
              {title || 'Untitled design'}
            </span>
            <span className="block text-[10px] truncate leading-tight" style={{ color: T.muted }}>
              {saveLabel}
            </span>
          </button>
        )}
      </div>

      {/* Undo / Redo */}
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        aria-label="Undo"
        className="grid place-items-center rounded-full shrink-0 disabled:opacity-30"
        style={{ width: 44, height: 44, color: T.text }}
      >
        <Undo2 size={18} />
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        aria-label="Redo"
        className="grid place-items-center rounded-full shrink-0 disabled:opacity-30"
        style={{ width: 44, height: 44, color: T.text }}
      >
        <Redo2 size={18} />
      </button>

      {/* Zoom % Fit Pill */}
      <button
        type="button"
        onClick={onZoomFit}
        aria-label="Fit page to screen"
        data-testid="tutto-zoom-fit"
        className="inline-flex items-center justify-center px-2.5 rounded-full text-[12px] font-bold shrink-0"
        style={{
          minHeight: 44,
          minWidth: 52,
          background: T.surface,
          border: `1px solid ${T.border}`,
          color: T.text2,
        }}
      >
        {Math.round(zoom * 100)}%
      </button>

      {/* ONE Gradient Export Pill (yields gradient while Export Sheet is showing its own primary CTA) */}
      <button
        type="button"
        data-testid="tutto-mobile-export-btn"
        onClick={onOpenExport}
        className={`inline-flex items-center gap-1.5 px-3.5 rounded-full text-[13px] font-bold shrink-0 ${
          exportSheetActive ? '' : GRADIENT_CTA_CLASS
        }`}
        style={
          exportSheetActive
            ? {
                minHeight: 44,
                background: T.activeBg,
                border: `1px solid ${T.activeBorder}`,
                color: T.text,
              }
            : {
                minHeight: 44,
                backgroundImage: T.gradBrand,
                boxShadow: T.glowBrand,
                color: '#FFFFFF',
              }
        }
      >
        <FileDown size={15} />
        <span>Export</span>
      </button>
    </header>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// 3. FLOATING BOTTOM TOOL DOCK / LANDSCAPE LEFT RAIL
// ═════════════════════════════════════════════════════════════════════════════

export interface TuttoMobileToolDockProps {
  mode: 'bottom' | 'left-rail';
  activeTool: string;
  activeSheet: TuttoSheetId;
  foldableTab: 'layers' | 'style' | 'export';
  isTwoPane: boolean;
  onSelectTool: () => void;
  onTypeTool: () => void;
  onAddShape: (kind: 'RECT' | 'CIRCLE' | 'STAR' | 'CALLOUT') => void;
  onImageTool: () => void;
  onDrawTool: () => void;
  /** Research, maths, science and the other subject tools. */
  onSubjectTools: () => void;
  onForgeAI: () => void;
  onOpenLayers: () => void;
  onOpenStyle: () => void;
}

export const TuttoMobileToolDock: React.FC<TuttoMobileToolDockProps> = ({
  mode,
  activeTool,
  activeSheet,
  foldableTab,
  isTwoPane,
  onSelectTool,
  onTypeTool,
  onAddShape,
  onImageTool,
  onDrawTool,
  onSubjectTools,
  onForgeAI,
  onOpenLayers,
  onOpenStyle,
}) => {
  const [shapesMenuOpen, setShapesMenuOpen] = useState(false);

  const isDrawActive =
    activeTool === 'ink' || activeTool === 'pencil' || activeTool === 'pen';
  const isTypeActive = activeTool === 'text' || activeTool === 'type';
  const layersOn = isTwoPane ? foldableTab === 'layers' : activeSheet === 'layers';
  const styleOn = isTwoPane ? foldableTab === 'style' : activeSheet === 'style';

  const items = [
    {
      id: 'select',
      label: 'Select',
      icon: <MousePointer2 size={18} />,
      active: activeTool === 'select' && !shapesMenuOpen && !activeSheet,
      onClick: () => {
        setShapesMenuOpen(false);
        onSelectTool();
      },
    },
    {
      id: 'type',
      label: 'Type',
      icon: <Type size={18} />,
      active: isTypeActive,
      onClick: () => {
        setShapesMenuOpen(false);
        onTypeTool();
      },
    },
    {
      id: 'shapes',
      label: 'Shapes',
      icon: <Shapes size={18} />,
      active: shapesMenuOpen,
      onClick: () => setShapesMenuOpen(v => !v),
    },
    {
      id: 'image',
      label: 'Image',
      icon: <ImageIcon size={18} />,
      active: false,
      onClick: () => {
        setShapesMenuOpen(false);
        onImageTool();
      },
    },
    {
      id: 'draw',
      label: 'Draw',
      icon: <Pencil size={18} />,
      active: isDrawActive,
      onClick: () => {
        setShapesMenuOpen(false);
        onDrawTool();
      },
    },
    {
      id: 'subject',
      label: 'Tools',
      icon: <Atom size={18} />,
      active: false,
      onClick: () => {
        setShapesMenuOpen(false);
        onSubjectTools();
      },
    },
    {
      id: 'forge',
      label: 'Forge AI',
      icon: <Sparkles size={18} />,
      active: false,
      accent: true,
      onClick: () => {
        setShapesMenuOpen(false);
        onForgeAI();
      },
    },
    {
      id: 'layers',
      label: 'Layers',
      icon: <Layers size={18} />,
      active: layersOn,
      onClick: () => {
        setShapesMenuOpen(false);
        onOpenLayers();
      },
    },
    {
      id: 'style',
      label: 'Style',
      icon: <Sliders size={18} />,
      active: styleOn,
      onClick: () => {
        setShapesMenuOpen(false);
        onOpenStyle();
      },
    },
  ];

  const shapeChoices: Array<{
    kind: 'RECT' | 'CIRCLE' | 'STAR' | 'CALLOUT';
    label: string;
    icon: React.ReactNode;
  }> = [
    { kind: 'RECT', label: 'Rect', icon: <Square size={16} /> },
    { kind: 'CIRCLE', label: 'Circle', icon: <Circle size={16} /> },
    { kind: 'STAR', label: 'Star', icon: <Star size={16} /> },
    { kind: 'CALLOUT', label: 'Callout', icon: <MessageSquare size={16} /> },
  ];

  if (mode === 'left-rail') {
    return (
      <nav
        aria-label="Tutto tools"
        data-testid="tutto-landscape-rail"
        className="shrink-0 flex flex-col items-center py-1.5 gap-1 overflow-y-auto no-scrollbar relative z-[85] select-none"
        style={{
          width: TUTTO_LANDSCAPE_DOCK_W,
          background: T.chrome,
          borderRight: `1px solid ${T.border}`,
        }}
      >
        {items.map(item => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-pressed={item.active}
            title={item.label}
            onClick={item.onClick}
            className="flex flex-col items-center justify-center rounded-2xl shrink-0 transition-colors"
            style={{
              width: 46,
              height: 44,
              background: item.active ? T.activeBg : 'transparent',
              border: `1px solid ${item.active ? T.activeBorder : 'transparent'}`,
              color: item.accent && !item.active ? T.eyebrow : item.active ? T.text : T.muted,
            }}
          >
            {item.icon}
          </button>
        ))}

        {shapesMenuOpen && (
          <div
            className="fixed z-[110] flex flex-col gap-1 p-1.5 rounded-2xl shadow-2xl"
            style={{
              left: TUTTO_LANDSCAPE_DOCK_W + 8,
              top: TUTTO_MOBILE_TOPBAR_H + 12,
              background: T.sheetBg,
              border: `1px solid ${T.borderStrong}`,
              backdropFilter: 'blur(20px)',
            }}
          >
            {shapeChoices.map(s => (
              <button
                key={s.kind}
                type="button"
                onClick={() => {
                  onAddShape(s.kind);
                  setShapesMenuOpen(false);
                }}
                className="inline-flex items-center gap-2 px-3 rounded-xl text-[13px] font-semibold"
                style={{ minHeight: 44, color: T.text }}
              >
                {s.icon}
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        )}
      </nav>
    );
  }

  return (
    <div
      className="pointer-events-none absolute left-0 right-0 bottom-3 px-2.5 flex flex-col items-center gap-2 z-[85] select-none"
      style={{ fontFamily: T.fontBody }}
    >
      {/* Floating Shape Picker Strip */}
      {shapesMenuOpen && (
        <div
          className="pointer-events-auto flex items-center gap-1 p-1.5 rounded-full shadow-xl"
          style={{
            background: T.sheetBg,
            border: `1px solid ${T.borderStrong}`,
            backdropFilter: 'blur(20px)',
          }}
        >
          {shapeChoices.map(s => (
            <button
              key={s.kind}
              type="button"
              onClick={() => {
                onAddShape(s.kind);
                setShapesMenuOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 rounded-full text-[12px] font-semibold"
              style={{
                minHeight: 44,
                background: T.surface,
                color: T.text,
              }}
            >
              {s.icon}
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Floating Bottom Tool Dock */}
      <nav
        aria-label="Tutto tool dock"
        data-testid="tutto-bottom-dock"
        className="pointer-events-auto max-w-full flex items-center gap-1 px-2 py-1.5 rounded-[24px] overflow-x-auto no-scrollbar shadow-2xl"
        style={{
          background: T.chrome,
          border: `1px solid ${T.borderStrong}`,
          backdropFilter: 'blur(20px) saturate(150%)',
        }}
      >
        {items.map(item => (
          <button
            key={item.id}
            type="button"
            data-testid={`tutto-dock-${item.id}`}
            aria-label={item.label}
            aria-pressed={item.active}
            onClick={item.onClick}
            className="flex flex-col items-center justify-center gap-0.5 px-2 rounded-[16px] shrink-0 transition-colors"
            style={{
              minWidth: 52,
              minHeight: 48,
              background: item.active ? T.activeBg : 'transparent',
              border: `1px solid ${item.active ? T.activeBorder : 'transparent'}`,
              color: item.accent && !item.active ? T.eyebrow : item.active ? T.text : T.muted,
            }}
          >
            {item.icon}
            <span className="text-[10px] font-semibold leading-none">{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// 4. FLOATING SELECTION CONTEXT PILL (Phone Portrait quick actions)
// ═════════════════════════════════════════════════════════════════════════════

export interface TuttoSelectionPillProps {
  selectedVec: TelaVectorObject | null;
  selectedImg: TelaImageLayer | null;
  onOpenStyle: () => void;
  onEditText: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

export const TuttoSelectionPill: React.FC<TuttoSelectionPillProps> = ({
  selectedVec,
  selectedImg,
  onOpenStyle,
  onEditText,
  onDuplicate,
  onDelete,
}) => {
  if (!selectedVec && !selectedImg) return null;
  const isText = selectedVec?.kind === 'TEXT';
  const swatch =
    selectedVec && selectedVec.fill && selectedVec.fill !== 'none'
      ? selectedVec.fill
      : selectedVec?.stroke && selectedVec.stroke !== 'none'
        ? selectedVec.stroke
        : '#6B0099';

  return (
    <div
      data-testid="tutto-selection-pill"
      className="pointer-events-auto absolute left-3 right-3 bottom-[84px] z-[82] flex items-center gap-1 px-1.5 rounded-full shadow-xl select-none"
      style={{
        height: 52,
        background: T.chrome,
        border: `1px solid ${T.borderStrong}`,
        backdropFilter: 'blur(20px)',
      }}
    >
      <button
        type="button"
        onClick={onOpenStyle}
        className="inline-flex items-center gap-1.5 px-3.5 rounded-full text-[13px] font-bold"
        style={{
          minHeight: 44,
          background: T.activeBg,
          color: T.text,
        }}
      >
        <Sliders size={15} />
        <span>Style</span>
      </button>

      {selectedVec && (
        <button
          type="button"
          onClick={onOpenStyle}
          aria-label="Fill color"
          className="grid place-items-center rounded-full shrink-0"
          style={{ width: 44, height: 44 }}
        >
          <span
            className="w-5 h-5 rounded-full"
            style={{ background: swatch, border: `2px solid ${T.text}` }}
          />
        </button>
      )}

      {isText && (
        <button
          type="button"
          onClick={onEditText}
          aria-label="Edit text"
          className="inline-flex items-center gap-1 px-2.5 rounded-full text-[12px] font-semibold"
          style={{ minHeight: 44, color: T.text }}
        >
          <PenLine size={16} />
          <span>Edit</span>
        </button>
      )}

      <span className="flex-1" />

      <button
        type="button"
        onClick={onDuplicate}
        aria-label="Duplicate layer"
        className="grid place-items-center rounded-full shrink-0"
        style={{ width: 44, height: 44, color: T.text }}
      >
        <Copy size={17} />
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label="Delete layer"
        className="grid place-items-center rounded-full shrink-0"
        style={{ width: 44, height: 44, color: T.danger }}
      >
        <Trash2 size={17} />
      </button>
    </div>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// 5. SHEETS / FOLDABLE TWO-PANE INSPECTOR (Layers / Style / Export)
// ═════════════════════════════════════════════════════════════════════════════

export interface TuttoMobileInspectorProps {
  layout: TuttoPaneLayout;
  keyboard: TuttoKeyboardState;
  activeSheet: TuttoSheetId;
  foldableTab: 'layers' | 'style' | 'export';
  onChangeTab: (tab: 'layers' | 'style' | 'export') => void;
  onCloseSheet: () => void;

  // Document & selection data
  docTitle: string;
  frames: TelaFrame[];
  activeFrame: TelaFrame | null;
  onSelectFrame: (frameId: string) => void;
  vecDevice: TelaVectorDevice | null;
  imgDevice: TelaImageDevice | null;
  selectedId: string | null;
  onSelectId: (id: string | null) => void;

  // Layer actions
  onAddTextLayer: () => void;
  onAddShapeLayer: (kind: 'RECT' | 'CIRCLE' | 'STAR' | 'CALLOUT') => void;
  onAddImageLayer: () => void;
  onUpdateVector: (objectId: string, patch: Partial<TelaVectorObject>) => void;
  onDeleteVector: (objectId: string) => void;
  onDuplicateVector: (object: TelaVectorObject) => void;
  onReorderVector: (objectId: string, toIndex: number) => void;
  onUpdateImage: (layerId: string, patch: Partial<TelaImageLayer>) => void;
  onDeleteImage: (layerId: string) => void;
  onDuplicateImage: (layer: TelaImageLayer) => void;
  onReorderImage: (layerId: string, toIndex: number) => void;
  onStartTextEdit: (objectId: string) => void;

  // Export actions
  exportActions: ExportActions;
}

export const TuttoMobileInspector: React.FC<TuttoMobileInspectorProps> = props => {
  const {
    layout,
    keyboard,
    activeSheet,
    foldableTab,
    onChangeTab,
    onCloseSheet,
  } = props;

  const [detent, setDetent] = useState<TuttoSheetDetent>('half');
  const dragStartYRef = useRef<number | null>(null);

  const isPane = layout.sheetPresentation === 'right-pane';
  const isRightSheet = layout.sheetPresentation === 'right-sheet';
  const currentTab: 'layers' | 'style' | 'export' = isPane
    ? foldableTab
    : activeSheet ?? 'layers';

  useEffect(() => {
    if (activeSheet) setDetent('half');
  }, [activeSheet]);

  if (!isPane && !activeSheet) return null;

  const sheetBody = (
    <div
      className="flex-1 min-h-0 overflow-y-auto px-4 pb-6 pt-2 custom-scrollbar"
      style={{ fontFamily: T.fontBody, color: T.text }}
    >
      {currentTab === 'layers' && <TuttoLayersContent {...props} />}
      {currentTab === 'style' && <TuttoStyleContent {...props} />}
      {currentTab === 'export' && <TuttoExportContent {...props} />}
    </div>
  );

  const tabBar = (
    <div
      className="shrink-0 flex items-center gap-1 px-3 py-2"
      style={{ borderBottom: `1px solid ${T.border}` }}
    >
      {(
        [
          { id: 'layers', label: 'Layers', icon: <Layers size={15} /> },
          { id: 'style', label: 'Style', icon: <Sliders size={15} /> },
          { id: 'export', label: 'Export', icon: <Download size={15} /> },
        ] as const
      ).map(tab => {
        const on = currentTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            data-testid={`tutto-sheet-tab-${tab.id}`}
            onClick={() => onChangeTab(tab.id)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full text-[13px] font-bold transition-colors"
            style={{
              minHeight: 44,
              background: on ? T.activeBg : 'transparent',
              border: `1px solid ${on ? T.activeBorder : 'transparent'}`,
              color: on ? T.text : T.muted,
            }}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        );
      })}
      {!isPane && (
        <button
          type="button"
          onClick={onCloseSheet}
          aria-label="Close panel"
          className="grid place-items-center rounded-full shrink-0 ml-0.5"
          style={{ width: 44, height: 44, color: T.muted }}
        >
          <X size={19} />
        </button>
      )}
    </div>
  );

  // ── Foldable Open: Fixed Right Two-Pane Inspector ──────────────────────────
  if (isPane) {
    return (
      <aside
        data-testid="tutto-foldable-inspector"
        aria-label="Inspector pane"
        className="shrink-0 flex flex-col min-h-0 h-full select-none z-30"
        style={{
          width: layout.inspectorWidth,
          background: T.sheetBg,
          borderLeft: `1px solid ${T.border}`,
        }}
      >
        {tabBar}
        {sheetBody}
      </aside>
    );
  }

  // ── Phone Landscape: Slide-over Right Side Sheet ───────────────────────────
  if (isRightSheet) {
    return (
      <div
        className="fixed inset-0 z-[120] flex justify-end"
        style={{ top: TUTTO_MOBILE_TOPBAR_H }}
      >
        <div
          aria-hidden="true"
          className="flex-1"
          style={{ background: 'rgba(0,0,0,0.45)' }}
          onClick={onCloseSheet}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={`${currentTab} sheet`}
          data-testid={`tutto-right-sheet-${currentTab}`}
          className="h-full flex flex-col shadow-2xl"
          style={{
            width: layout.inspectorWidth,
            background: T.sheetBg,
            borderLeft: `1px solid ${T.borderStrong}`,
          }}
        >
          {tabBar}
          {sheetBody}
        </aside>
      </div>
    );
  }

  // ── Phone Portrait: Slide-Up Bottom Sheet (half + full detents, 28px top radius) ──
  const sheetHeight = computeSheetHeightPx(layout.height, detent, keyboard.keyboardHeight);

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col justify-end"
      style={{ paddingBottom: keyboard.accessoryBottom }}
    >
      <div
        aria-hidden="true"
        className="flex-1"
        style={{ background: 'rgba(0,0,0,0.48)' }}
        onClick={onCloseSheet}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`${currentTab} sheet`}
        data-testid={`tutto-bottom-sheet-${currentTab}`}
        className="w-full flex flex-col shadow-2xl overflow-hidden transition-[height] duration-200"
        style={{
          height: sheetHeight,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          background: T.sheetBg,
          borderTop: `1px solid ${T.borderStrong}`,
        }}
      >
        {/* Drag / Tap Grabber Handle */}
        <button
          type="button"
          aria-label={detent === 'half' ? 'Expand sheet' : 'Collapse sheet'}
          onClick={() => setDetent(d => (d === 'half' ? 'full' : 'half'))}
          onTouchStart={e => {
            dragStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchEnd={e => {
            const startY = dragStartYRef.current;
            dragStartYRef.current = null;
            const endY = e.changedTouches[0]?.clientY;
            if (startY == null || endY == null) return;
            const dy = endY - startY;
            if (dy > 64) {
              if (detent === 'full') setDetent('half');
              else onCloseSheet();
            } else if (dy < -42) {
              setDetent('full');
            }
          }}
          className="w-full shrink-0 grid place-items-center"
          style={{ height: 28 }}
        >
          <span
            className="rounded-full"
            style={{ width: 40, height: 4, background: T.borderStrong }}
          />
        </button>

        {tabBar}
        {sheetBody}
      </section>
    </div>
  );
};

// ── Sheet 1: Layers ──────────────────────────────────────────────────────────

const TuttoLayersContent: React.FC<TuttoMobileInspectorProps> = ({
  frames,
  activeFrame,
  onSelectFrame,
  vecDevice,
  imgDevice,
  selectedId,
  onSelectId,
  onAddTextLayer,
  onAddShapeLayer,
  onAddImageLayer,
  onUpdateVector,
  onDeleteVector,
  onDuplicateVector,
  onReorderVector,
  onUpdateImage,
  onDeleteImage,
  onDuplicateImage,
  onReorderImage,
}) => {
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  const vecObjects = vecDevice?.objects ?? [];
  const imgLayers = imgDevice?.layers ?? [];
  const totalLayers = vecObjects.length + imgLayers.length;

  const selectedVecIdx = selectedId
    ? vecObjects.findIndex(o => o.id === selectedId)
    : -1;
  const selectedVec = selectedVecIdx >= 0 ? vecObjects[selectedVecIdx] : null;

  const selectedImgIdx = selectedId
    ? imgLayers.findIndex(l => l.id === selectedId)
    : -1;
  const selectedImg = selectedImgIdx >= 0 ? imgLayers[selectedImgIdx] : null;

  return (
    <div className="flex flex-col gap-3">
      {/* Eyebrow + Add Layer CTA */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div
            className="text-[10px] font-bold uppercase tracking-[0.16em]"
            style={{ color: T.eyebrow }}
          >
            LAYERS · {totalLayers}
          </div>
          <div
            className="text-[16px] font-semibold truncate"
            style={{ fontFamily: T.fontDisplay, color: T.text }}
          >
            {activeFrame?.label || 'Active Page'}
          </div>
        </div>
        <button
          type="button"
          data-testid="tutto-add-layer-btn"
          onClick={() => setAddMenuOpen(v => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 rounded-full text-[13px] font-bold shrink-0"
          style={{
            minHeight: 44,
            background: T.activeBg,
            border: `1px solid ${T.activeBorder}`,
            color: T.text,
          }}
        >
          <Plus size={16} />
          <span>Add Layer</span>
        </button>
      </div>

      {/* Quick Add Layer Strip */}
      {addMenuOpen && (
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              onAddTextLayer();
              setAddMenuOpen(false);
            }}
            className="flex items-center justify-center gap-1.5 rounded-2xl text-[13px] font-semibold"
            style={{
              minHeight: 44,
              background: T.surface,
              border: `1px solid ${T.border}`,
              color: T.text,
            }}
          >
            <Type size={15} /> Text
          </button>
          <button
            type="button"
            onClick={() => {
              onAddShapeLayer('RECT');
              setAddMenuOpen(false);
            }}
            className="flex items-center justify-center gap-1.5 rounded-2xl text-[13px] font-semibold"
            style={{
              minHeight: 44,
              background: T.surface,
              border: `1px solid ${T.border}`,
              color: T.text,
            }}
          >
            <Square size={15} /> Shape
          </button>
          <button
            type="button"
            onClick={() => {
              onAddImageLayer();
              setAddMenuOpen(false);
            }}
            className="flex items-center justify-center gap-1.5 rounded-2xl text-[13px] font-semibold"
            style={{
              minHeight: 44,
              background: T.surface,
              border: `1px solid ${T.border}`,
              color: T.text,
            }}
          >
            <ImageIcon size={15} /> Image
          </button>
        </div>
      )}

      {/* Multi-page quick switcher if doc has > 1 frame */}
      {frames.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {frames.map((frame, i) => {
            const on = frame.id === activeFrame?.id;
            return (
              <button
                key={frame.id}
                type="button"
                onClick={() => onSelectFrame(frame.id)}
                className="px-3 rounded-full text-[12px] font-semibold shrink-0"
                style={{
                  minHeight: 44,
                  background: on ? T.activeBg : T.surface,
                  border: `1px solid ${on ? T.activeBorder : T.border}`,
                  color: on ? T.text : T.muted,
                }}
              >
                {frame.label || `Page ${i + 1}`}
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Layer Quick Actions (Reorder Up/Down, Duplicate, Delete) */}
      {(selectedVec || selectedImg) && (
        <div
          className="grid grid-cols-4 gap-1.5 p-1.5 rounded-2xl"
          style={{
            background: T.surface,
            border: `1px solid ${T.border}`,
          }}
        >
          <button
            type="button"
            aria-label="Move layer up"
            disabled={
              selectedVec
                ? selectedVecIdx >= vecObjects.length - 1
                : selectedImgIdx >= imgLayers.length - 1
            }
            onClick={() => {
              if (selectedVec) onReorderVector(selectedVec.id, selectedVecIdx + 1);
              else if (selectedImg) onReorderImage(selectedImg.id, selectedImgIdx + 1);
            }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold disabled:opacity-35"
            style={{ minHeight: 44, color: T.text }}
          >
            <ArrowUp size={16} />
            <span>Up</span>
          </button>
          <button
            type="button"
            aria-label="Move layer down"
            disabled={selectedVec ? selectedVecIdx <= 0 : selectedImgIdx <= 0}
            onClick={() => {
              if (selectedVec) onReorderVector(selectedVec.id, Math.max(0, selectedVecIdx - 1));
              else if (selectedImg) onReorderImage(selectedImg.id, Math.max(0, selectedImgIdx - 1));
            }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold disabled:opacity-35"
            style={{ minHeight: 44, color: T.text }}
          >
            <ArrowDown size={16} />
            <span>Down</span>
          </button>
          <button
            type="button"
            aria-label="Duplicate layer"
            onClick={() => {
              if (selectedVec) onDuplicateVector(selectedVec);
              else if (selectedImg) onDuplicateImage(selectedImg);
            }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold"
            style={{ minHeight: 44, color: T.text }}
          >
            <Copy size={16} />
            <span>Copy</span>
          </button>
          <button
            type="button"
            aria-label="Delete layer"
            onClick={() => {
              if (selectedVec) onDeleteVector(selectedVec.id);
              else if (selectedImg) onDeleteImage(selectedImg.id);
            }}
            className="flex flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold"
            style={{ minHeight: 44, color: T.danger, background: T.dangerSoft }}
          >
            <Trash2 size={16} />
            <span>Delete</span>
          </button>
        </div>
      )}

      {/* Vector Objects List (top-most first) */}
      <div className="flex flex-col gap-1.5">
        {[...vecObjects].reverse().map(obj => {
          const isSelected = obj.id === selectedId;
          const isText = obj.kind === 'TEXT';
          const swatch =
            obj.fill && obj.fill !== 'none'
              ? obj.fill
              : obj.stroke && obj.stroke !== 'none'
                ? obj.stroke
                : '#6B0099';
          const name = isText
            ? obj.objectLabel || obj.text?.split('\n')[0] || 'Text layer'
            : obj.objectLabel || `${obj.kind[0]}${obj.kind.slice(1).toLowerCase()} layer`;

          return (
            <div
              key={obj.id}
              onClick={() => onSelectId(obj.id)}
              className="flex items-center gap-2 pl-2.5 pr-1 rounded-2xl cursor-pointer transition-colors"
              style={{
                minHeight: 54,
                background: isSelected ? T.activeBg : T.surface,
                border: `1px solid ${isSelected ? T.cyan : T.border}`,
                opacity: obj.hidden ? 0.5 : 1,
              }}
            >
              <span
                className="w-8 h-8 rounded-xl shrink-0 grid place-items-center"
                style={
                  isText
                    ? { background: 'rgba(255,140,0,0.18)', color: T.eyebrow }
                    : { background: swatch, border: `1px solid ${T.borderStrong}` }
                }
              >
                {isText ? <Type size={15} /> : null}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold truncate">{name}</div>
                <div className="text-[11px]" style={{ color: T.muted }}>
                  {obj.kind} · {Math.round((obj.opacity ?? 1) * 100)}%
                </div>
              </div>
              <button
                type="button"
                aria-label={obj.hidden ? 'Show layer' : 'Hide layer'}
                onClick={e => {
                  e.stopPropagation();
                  onUpdateVector(obj.id, { hidden: !obj.hidden });
                }}
                className="grid place-items-center rounded-full shrink-0"
                style={{ width: 44, height: 44, color: obj.hidden ? T.muted : T.text }}
              >
                {obj.hidden ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
              <button
                type="button"
                aria-label={obj.locked ? 'Unlock layer' : 'Lock layer'}
                onClick={e => {
                  e.stopPropagation();
                  onUpdateVector(obj.id, { locked: !obj.locked });
                }}
                className="grid place-items-center rounded-full shrink-0"
                style={{ width: 44, height: 44, color: obj.locked ? T.eyebrow : T.muted }}
              >
                {obj.locked ? <Lock size={17} /> : <Unlock size={17} />}
              </button>
            </div>
          );
        })}

        {/* Image Raster Layers (top-most first) */}
        {[...imgLayers].reverse().map(layer => {
          const isSelected = layer.id === selectedId;
          return (
            <div
              key={layer.id}
              onClick={() => onSelectId(layer.id)}
              className="flex items-center gap-2 pl-2.5 pr-1 rounded-2xl cursor-pointer transition-colors"
              style={{
                minHeight: 54,
                background: isSelected ? T.activeBg : T.surface,
                border: `1px solid ${isSelected ? T.cyan : T.border}`,
                opacity: layer.visible ? 1 : 0.5,
              }}
            >
              <span
                className="w-8 h-8 rounded-xl shrink-0 overflow-hidden grid place-items-center"
                style={{ background: T.surface2, border: `1px solid ${T.border}` }}
              >
                {layer.src ? (
                  <img src={layer.src} alt="" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={15} />
                )}
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-semibold truncate">
                  {layer.name || 'Image layer'}
                </div>
                <div className="text-[11px]" style={{ color: T.muted }}>
                  Image · {Math.round((layer.opacity ?? 1) * 100)}%
                </div>
              </div>
              <button
                type="button"
                aria-label={layer.visible ? 'Hide image layer' : 'Show image layer'}
                onClick={e => {
                  e.stopPropagation();
                  onUpdateImage(layer.id, { visible: !layer.visible });
                }}
                className="grid place-items-center rounded-full shrink-0"
                style={{ width: 44, height: 44, color: layer.visible ? T.text : T.muted }}
              >
                {layer.visible ? <Eye size={17} /> : <EyeOff size={17} />}
              </button>
              <button
                type="button"
                aria-label={layer.locked ? 'Unlock image layer' : 'Lock image layer'}
                onClick={e => {
                  e.stopPropagation();
                  onUpdateImage(layer.id, { locked: !layer.locked });
                }}
                className="grid place-items-center rounded-full shrink-0"
                style={{ width: 44, height: 44, color: layer.locked ? T.eyebrow : T.muted }}
              >
                {layer.locked ? <Lock size={17} /> : <Unlock size={17} />}
              </button>
            </div>
          );
        })}

        {totalLayers === 0 && (
          <div
            className="rounded-2xl p-5 text-center"
            style={{ background: T.surface, border: `1px solid ${T.border}` }}
          >
            <div className="text-[14px] font-semibold">No layers yet</div>
            <p className="mt-1 text-[12px]" style={{ color: T.muted }}>
              Add text, shapes, or photos to build this page.
            </p>
            <div className="mt-3 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={onAddTextLayer}
                className="px-4 rounded-full text-[13px] font-bold"
                style={{
                  minHeight: 44,
                  background: T.activeBg,
                  border: `1px solid ${T.activeBorder}`,
                  color: T.text,
                }}
              >
                + Text
              </button>
              <button
                type="button"
                onClick={() => onAddShapeLayer('RECT')}
                className="px-4 rounded-full text-[13px] font-bold"
                style={{
                  minHeight: 44,
                  background: T.surface2,
                  border: `1px solid ${T.border}`,
                  color: T.text,
                }}
              >
                + Shape
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ── Sheet 2: Style / Properties ──────────────────────────────────────────────

const TuttoStyleContent: React.FC<TuttoMobileInspectorProps> = ({
  activeFrame,
  vecDevice,
  imgDevice,
  selectedId,
  onSelectId,
  onAddTextLayer,
  onAddShapeLayer,
  onUpdateVector,
  onUpdateImage,
  onStartTextEdit,
}) => {
  const selectedVec =
    vecDevice && selectedId
      ? vecDevice.objects.find(o => o.id === selectedId) ?? null
      : null;
  const selectedImg =
    imgDevice && selectedId
      ? imgDevice.layers.find(l => l.id === selectedId) ?? null
      : null;

  if (!selectedVec && !selectedImg) {
    const firstObj = vecDevice?.objects.at(-1) ?? null;
    const firstImg = imgDevice?.layers.at(-1) ?? null;
    return (
      <div className="flex flex-col gap-3">
        <div
          className="text-[10px] font-bold uppercase tracking-[0.16em]"
          style={{ color: T.eyebrow }}
        >
          STYLE &amp; PROPERTIES
        </div>
        <div
          className="rounded-2xl p-5 text-center"
          style={{ background: T.surface, border: `1px solid ${T.border}` }}
        >
          <div
            className="text-[15px] font-semibold"
            style={{ fontFamily: T.fontDisplay }}
          >
            Nothing selected
          </div>
          <p className="mt-1 text-[13px]" style={{ color: T.muted }}>
            Tap any layer on the canvas to edit fill, stroke, opacity, corners, alignment, or type.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {(firstObj || firstImg) && (
              <button
                type="button"
                onClick={() => onSelectId(firstObj?.id ?? firstImg?.id ?? null)}
                className="px-4 rounded-full text-[13px] font-bold"
                style={{
                  minHeight: 44,
                  background: T.activeBg,
                  border: `1px solid ${T.activeBorder}`,
                  color: T.text,
                }}
              >
                Select top layer
              </button>
            )}
            <button
              type="button"
              onClick={onAddTextLayer}
              className="px-4 rounded-full text-[13px] font-semibold"
              style={{
                minHeight: 44,
                background: T.surface2,
                border: `1px solid ${T.border}`,
                color: T.text,
              }}
            >
              + Text
            </button>
            <button
              type="button"
              onClick={() => onAddShapeLayer('RECT')}
              className="px-4 rounded-full text-[13px] font-semibold"
              style={{
                minHeight: 44,
                background: T.surface2,
                border: `1px solid ${T.border}`,
                color: T.text,
              }}
            >
              + Shape
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Image Layer Style Controls
  if (selectedImg) {
    const opacityPct = Math.round((selectedImg.opacity ?? 1) * 100);
    return (
      <div className="flex flex-col gap-4">
        <div>
          <div
            className="text-[10px] font-bold uppercase tracking-[0.16em]"
            style={{ color: T.eyebrow }}
          >
            IMAGE LAYER
          </div>
          <div
            className="text-[16px] font-semibold truncate"
            style={{ fontFamily: T.fontDisplay }}
          >
            {selectedImg.name || 'Image Layer'}
          </div>
        </div>

        {/* Opacity */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[12px] font-semibold">
            <span style={{ color: T.text2 }}>Opacity</span>
            <span style={{ color: T.muted }}>{opacityPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={opacityPct}
            aria-label="Image opacity"
            onChange={e => onUpdateImage(selectedImg.id, { opacity: Number(e.target.value) / 100 })}
            className="pj-range w-full"
            style={{ minHeight: 44 }}
          />
        </div>

        {/* Blend Mode */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: T.text2 }}>
            Blend mode
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {(['normal', 'multiply', 'screen', 'overlay'] as const).map(mode => {
              const on = (selectedImg.blend || 'normal') === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdateImage(selectedImg.id, { blend: mode })}
                  className="rounded-full text-[12px] font-semibold capitalize"
                  style={{
                    minHeight: 44,
                    background: on ? T.activeBg : T.surface,
                    border: `1px solid ${on ? T.activeBorder : T.border}`,
                    color: on ? T.text : T.muted,
                  }}
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Vector Object Style Controls
  const obj = selectedVec!;
  const isText = obj.kind === 'TEXT';
  const frameW = vecDevice?.width ?? activeFrame?.w ?? 816;
  const frameH = vecDevice?.height ?? activeFrame?.h ?? 1056;
  const opacityPct = Math.round((obj.opacity ?? 1) * 100);
  const strokeWidth = Math.round(obj.strokeWidth ?? 0);
  const cornerRadius = Math.round(obj.rx ?? 0);
  const fontSize = Math.round(obj.fontSize ?? 24);
  const fontWeight = obj.fontWeight ?? 400;
  const currentFontKey = fontKeysInStacks([obj.fontFamily || fontCss('inter')])[0] || 'inter';
  const hexFill = /^#[0-9a-f]{6}$/i.test(obj.fill || '') ? obj.fill : '#6B0099';
  const patch = (p: Partial<TelaVectorObject>) => onUpdateVector(obj.id, p);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div
            className="text-[10px] font-bold uppercase tracking-[0.16em]"
            style={{ color: T.eyebrow }}
          >
            {isText ? 'TYPOGRAPHY & STYLE' : `${obj.kind} STYLE`}
          </div>
          <div
            className="text-[16px] font-semibold truncate"
            style={{ fontFamily: T.fontDisplay }}
          >
            {obj.objectLabel || (isText ? obj.text?.split('\n')[0] : obj.kind) || 'Layer'}
          </div>
        </div>
        {isText && (
          <button
            type="button"
            onClick={() => onStartTextEdit(obj.id)}
            className="inline-flex items-center gap-1.5 px-3.5 rounded-full text-[13px] font-bold shrink-0"
            style={{
              minHeight: 44,
              background: T.activeBg,
              border: `1px solid ${T.activeBorder}`,
              color: T.text,
            }}
          >
            <PenLine size={15} />
            <span>Edit text</span>
          </button>
        )}
      </div>

      {/* Typography Section (for TEXT layers) */}
      {isText && (
        <div
          className="flex flex-col gap-3 p-3 rounded-2xl"
          style={{ background: T.surface, border: `1px solid ${T.border}` }}
        >
          <div className="text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: T.muted }}>
            Font
          </div>

          {/* Font Family Selector */}
          <select
            aria-label="Font family"
            value={currentFontKey}
            onChange={e => {
              const key = e.target.value as FontKey;
              ensureFontsLoaded([key]);
              patch({ fontFamily: fontCss(key) });
            }}
            className="w-full px-3.5 rounded-full text-[14px] font-semibold outline-none"
            style={{
              minHeight: 44,
              background: T.surface2,
              border: `1px solid ${T.borderStrong}`,
              color: T.text,
            }}
          >
            {MOBILE_FONT_KEYS.map(key => (
              <option key={key} value={key} style={{ color: '#120B1C', background: '#FFFFFF' }}>
                {FONTS[key].family}
              </option>
            ))}
          </select>

          {/* Font Size Stepper + Bold / Italic / Underline */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <div
              className="inline-flex items-center rounded-full"
              style={{ background: T.surface2, border: `1px solid ${T.border}` }}
            >
              <button
                type="button"
                aria-label="Decrease font size"
                onClick={() => patch({ fontSize: Math.max(8, fontSize - 2) })}
                className="grid place-items-center rounded-full"
                style={{ width: 44, height: 44, color: T.text }}
              >
                <Minus size={16} />
              </button>
              <span className="min-w-[44px] text-center text-[13px] font-bold">
                {fontSize}
              </span>
              <button
                type="button"
                aria-label="Increase font size"
                onClick={() => patch({ fontSize: Math.min(240, fontSize + 2) })}
                className="grid place-items-center rounded-full"
                style={{ width: 44, height: 44, color: T.text }}
              >
                <Plus size={16} />
              </button>
            </div>

            <button
              type="button"
              aria-label="Bold"
              aria-pressed={fontWeight >= 700}
              onClick={() => patch({ fontWeight: fontWeight >= 700 ? 400 : 700 })}
              className="grid place-items-center rounded-full"
              style={{
                width: 44,
                height: 44,
                background: fontWeight >= 700 ? T.activeBg : T.surface2,
                border: `1px solid ${fontWeight >= 700 ? T.activeBorder : T.border}`,
                color: T.text,
              }}
            >
              <Bold size={17} />
            </button>
            <button
              type="button"
              aria-label="Italic"
              aria-pressed={obj.fontStyle === 'italic'}
              onClick={() =>
                patch({ fontStyle: obj.fontStyle === 'italic' ? 'normal' : 'italic' })
              }
              className="grid place-items-center rounded-full"
              style={{
                width: 44,
                height: 44,
                background: obj.fontStyle === 'italic' ? T.activeBg : T.surface2,
                border: `1px solid ${obj.fontStyle === 'italic' ? T.activeBorder : T.border}`,
                color: T.text,
              }}
            >
              <Italic size={17} />
            </button>
            <button
              type="button"
              aria-label="Underline"
              aria-pressed={!!obj.underline}
              onClick={() => patch({ underline: !obj.underline })}
              className="grid place-items-center rounded-full"
              style={{
                width: 44,
                height: 44,
                background: obj.underline ? T.activeBg : T.surface2,
                border: `1px solid ${obj.underline ? T.activeBorder : T.border}`,
                color: T.text,
              }}
            >
              <Underline size={17} />
            </button>
          </div>

          {/* Font Weight Pills */}
          <div className="grid grid-cols-5 gap-1">
            {FONT_WEIGHTS.map(w => {
              const on = fontWeight === w.value;
              return (
                <button
                  key={w.value}
                  type="button"
                  onClick={() => patch({ fontWeight: w.value })}
                  className="rounded-full text-[11px] font-semibold"
                  style={{
                    minHeight: 44,
                    background: on ? T.activeBg : 'transparent',
                    border: `1px solid ${on ? T.activeBorder : T.border}`,
                    color: on ? T.text : T.muted,
                  }}
                >
                  {w.label}
                </button>
              );
            })}
          </div>

          {/* Text Align */}
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { align: 'left', icon: <AlignLeft size={17} />, label: 'Left' },
                { align: 'center', icon: <AlignCenter size={17} />, label: 'Center' },
                { align: 'right', icon: <AlignRight size={17} />, label: 'Right' },
              ] as const
            ).map(a => {
              const on = (obj.textAlign || 'left') === a.align;
              return (
                <button
                  key={a.align}
                  type="button"
                  aria-label={`Align text ${a.label}`}
                  aria-pressed={on}
                  onClick={() => patch({ textAlign: a.align })}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold"
                  style={{
                    minHeight: 44,
                    background: on ? T.activeBg : T.surface2,
                    border: `1px solid ${on ? T.activeBorder : T.border}`,
                    color: on ? T.text : T.muted,
                  }}
                >
                  {a.icon}
                  <span>{a.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Fill Color Swatches */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[12px] font-semibold">
          <span style={{ color: T.text2 }}>{isText ? 'Text color' : 'Fill'}</span>
          <span style={{ color: T.muted }}>{obj.fill || 'none'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {FILL_SWATCHES.map(hex => {
            const on = (obj.fill || '').toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Fill ${hex}`}
                onClick={() => patch({ fill: hex })}
                className="grid place-items-center rounded-full"
                style={{ width: 44, height: 44 }}
              >
                <span
                  className="w-7 h-7 rounded-full grid place-items-center"
                  style={{
                    background: hex,
                    border: on ? `2.5px solid ${T.cyan}` : `1.5px solid ${T.borderStrong}`,
                  }}
                >
                  {on && (
                    <Check
                      size={13}
                      style={{ color: hex === '#FFFFFF' || hex === '#FFB347' || hex === '#D0BCFF' ? '#120B1C' : '#FFFFFF' }}
                    />
                  )}
                </span>
              </button>
            );
          })}
          {!isText && (
            <button
              type="button"
              aria-label="No fill"
              onClick={() => patch({ fill: 'none' })}
              className="grid place-items-center rounded-full text-[11px] font-bold"
              style={{
                width: 44,
                height: 44,
                background: obj.fill === 'none' ? T.activeBg : T.surface,
                border: `1px solid ${obj.fill === 'none' ? T.cyan : T.border}`,
                color: T.muted,
              }}
            >
              ∅
            </button>
          )}
          <label
            aria-label="Custom fill color"
            className="grid place-items-center rounded-full cursor-pointer"
            style={{
              width: 44,
              height: 44,
              background: T.surface,
              border: `1px solid ${T.border}`,
            }}
          >
            <span
              className="w-6 h-6 rounded-full"
              style={{
                background: 'conic-gradient(#FF8C00, #D40055, #6B0099, #00DAF3, #06D6A0, #FF8C00)',
              }}
            />
            <input
              type="color"
              value={hexFill}
              onChange={e => patch({ fill: e.target.value })}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* Stroke Color & Width */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[12px] font-semibold">
          <span style={{ color: T.text2 }}>Stroke</span>
          <span style={{ color: T.muted }}>
            {obj.stroke === 'none' || strokeWidth === 0 ? 'None' : `${strokeWidth}px`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {STROKE_SWATCHES.map(hex => {
            const on = (obj.stroke || 'none').toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={hex === 'none' ? 'No stroke' : `Stroke ${hex}`}
                onClick={() =>
                  patch({
                    stroke: hex,
                    strokeWidth: hex === 'none' ? 0 : Math.max(2, strokeWidth),
                  })
                }
                className="grid place-items-center rounded-full"
                style={{ width: 44, height: 44 }}
              >
                {hex === 'none' ? (
                  <span
                    className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-bold"
                    style={{
                      background: T.surface,
                      border: on ? `2px solid ${T.cyan}` : `1px solid ${T.borderStrong}`,
                      color: T.muted,
                    }}
                  >
                    ∅
                  </span>
                ) : (
                  <span
                    className="w-7 h-7 rounded-full"
                    style={{
                      background: hex,
                      border: on ? `2.5px solid ${T.cyan}` : `1.5px solid ${T.borderStrong}`,
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
        <input
          type="range"
          min={0}
          max={24}
          value={strokeWidth}
          aria-label="Stroke width"
          onChange={e => {
            const w = Number(e.target.value);
            patch({
              strokeWidth: w,
              stroke: w > 0 && (!obj.stroke || obj.stroke === 'none') ? '#FFFFFF' : obj.stroke,
            });
          }}
          className="pj-range w-full"
          style={{ minHeight: 44 }}
        />
      </div>

      {/* Opacity Slider */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between text-[12px] font-semibold">
          <span style={{ color: T.text2 }}>Opacity</span>
          <span style={{ color: T.muted }}>{opacityPct}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={opacityPct}
          aria-label="Layer opacity"
          onChange={e => patch({ opacity: Number(e.target.value) / 100 })}
          className="pj-range w-full"
          style={{ minHeight: 44 }}
        />
      </div>

      {/* Corner Radius */}
      {(obj.kind === 'RECT' || obj.kind === 'TEXT' || obj.kind === 'IMAGE') && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[12px] font-semibold">
            <span style={{ color: T.text2 }}>Corner radius</span>
            <span style={{ color: T.muted }}>{cornerRadius} px</span>
          </div>
          <input
            type="range"
            min={0}
            max={64}
            value={cornerRadius}
            aria-label="Corner radius"
            onChange={e => patch({ rx: Number(e.target.value) })}
            className="pj-range w-full"
            style={{ minHeight: 44 }}
          />
        </div>
      )}

      {/* Frame Alignment Buttons */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-semibold" style={{ color: T.text2 }}>
          Align on page
        </span>
        <div className="grid grid-cols-6 gap-1">
          {[
            { label: 'Align left', icon: <AlignHorizontalJustifyStart size={16} />, run: () => patch({ x: 24 }) },
            { label: 'Align center X', icon: <AlignHorizontalJustifyCenter size={16} />, run: () => patch({ x: Math.round((frameW - obj.w) / 2) }) },
            { label: 'Align right', icon: <AlignHorizontalJustifyEnd size={16} />, run: () => patch({ x: Math.max(0, Math.round(frameW - obj.w - 24)) }) },
            { label: 'Align top', icon: <AlignVerticalJustifyStart size={16} />, run: () => patch({ y: 24 }) },
            { label: 'Align middle Y', icon: <AlignVerticalJustifyCenter size={16} />, run: () => patch({ y: Math.round((frameH - obj.h) / 2) }) },
            { label: 'Align bottom', icon: <AlignVerticalJustifyEnd size={16} />, run: () => patch({ y: Math.max(0, Math.round(frameH - obj.h - 24)) }) },
          ].map(btn => (
            <button
              key={btn.label}
              type="button"
              aria-label={btn.label}
              title={btn.label}
              onClick={btn.run}
              className="grid place-items-center rounded-xl"
              style={{
                minHeight: 44,
                background: T.surface,
                border: `1px solid ${T.border}`,
                color: T.text,
              }}
            >
              {btn.icon}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

// ── Sheet 3: Export ──────────────────────────────────────────────────────────

const TuttoExportContent: React.FC<TuttoMobileInspectorProps> = ({
  docTitle,
  frames,
  activeFrame,
  vecDevice,
  imgDevice,
  exportActions,
  onCloseSheet,
  layout,
}) => {
  const [format, setFormat] = useState<TuttoExportFormat>('PNG');
  const [scale, setScale] = useState<TuttoExportScale>(2);
  const [transparent, setTransparent] = useState(false);
  const [pdfScope, setPdfScope] = useState<'page' | 'all'>('all');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const canTransparent = supportsTransparency(format);
  const isRaster = format === 'PNG' || format === 'JPG' || format === 'WEBP';
  const baseW = vecDevice?.width ?? imgDevice?.width ?? activeFrame?.w ?? 816;
  const baseH = vecDevice?.height ?? imgDevice?.height ?? activeFrame?.h ?? 1056;
  const outW = Math.round(baseW * (isRaster ? scale : 1));
  const outH = Math.round(baseH * (isRaster ? scale : 1));

  const runExport = async () => {
    setBusy(true);
    setStatus(null);
    const title = activeFrame?.label ? `${docTitle || 'Tutto'}-${activeFrame.label}` : docTitle || 'Tutto';
    try {
      if (format === 'PDF') {
        if (pdfScope === 'all') exportActions.printAll();
        else exportActions.printPage();
        setStatus('Opened print-to-PDF sheet.');
        if (!layout.isTwoPane) onCloseSheet();
        return;
      }

      if (format === 'SVG') {
        if (vecDevice) {
          const svg = deviceToSvg(vecDevice, {
            background: transparent ? undefined : '#ffffff',
          });
          triggerBlobDownload(
            new Blob([svg], { type: 'image/svg+xml' }),
            buildExportFilename(title, 'SVG', 1),
          );
          setStatus('Downloaded SVG vector.');
        } else {
          exportActions.pageSvg();
          setStatus('Exported SVG.');
        }
        return;
      }

      // Raster: PNG / JPG / WEBP
      const useAlpha = canTransparent && transparent;
      if (vecDevice) {
        const svg = deviceToSvg(vecDevice, {
          background: useAlpha ? undefined : '#ffffff',
        });
        const blob = await renderSvgToRasterBlob(svg, vecDevice.width, vecDevice.height, scale, format, useAlpha);
        triggerBlobDownload(blob, buildExportFilename(title, format, scale));
        setStatus(`Downloaded ${format} (${outW} × ${outH}px).`);
      } else if (imgDevice) {
        const blob = await renderImageDeviceToRasterBlob(imgDevice, scale, format, useAlpha);
        triggerBlobDownload(blob, buildExportFilename(title, format, scale));
        setStatus(`Downloaded ${format} (${outW} × ${outH}px).`);
      } else if (exportActions.hasVectorPage) {
        exportActions.pagePng();
        setStatus('Exported page image.');
      } else {
        exportActions.printPage();
        setStatus('Document page opened in Print / PDF export.');
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div
          className="text-[10px] font-bold uppercase tracking-[0.16em]"
          style={{ color: T.eyebrow }}
        >
          EXPORT · {activeFrame?.label || 'DOCUMENT'}
        </div>
        <div
          className="text-[16px] font-semibold"
          style={{ fontFamily: T.fontDisplay }}
        >
          {outW} × {outH} px{format === 'PDF' ? ` · ${pdfScope === 'all' ? `${frames.length} pages` : '1 page'}` : ''}
        </div>
      </div>

      {/* Format Pills: PNG, JPG, WebP, PDF, SVG */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[12px] font-semibold" style={{ color: T.text2 }}>
          Format
        </span>
        <div className="grid grid-cols-5 gap-1.5">
          {(['PNG', 'JPG', 'WEBP', 'PDF', 'SVG'] as const).map(fmt => {
            const on = format === fmt;
            return (
              <button
                key={fmt}
                type="button"
                data-testid={`tutto-export-fmt-${fmt.toLowerCase()}`}
                onClick={() => setFormat(fmt)}
                className="rounded-full text-[12px] font-bold"
                style={{
                  minHeight: 44,
                  background: on ? T.activeBg : T.surface,
                  border: `1px solid ${on ? T.activeBorder : T.border}`,
                  color: on ? T.text : T.muted,
                }}
              >
                {fmt === 'WEBP' ? 'WebP' : fmt}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scale 1× / 2× / 3× (for Raster) OR Page Scope (for PDF) */}
      {isRaster ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: T.text2 }}>
            Scale
          </span>
          <div className="grid grid-cols-3 gap-2">
            {([1, 2, 3] as const).map(s => {
              const on = scale === s;
              return (
                <button
                  key={s}
                  type="button"
                  data-testid={`tutto-export-scale-${s}x`}
                  onClick={() => setScale(s)}
                  className="rounded-full text-[13px] font-bold"
                  style={{
                    minHeight: 44,
                    background: on ? T.activeBg : T.surface,
                    border: `1px solid ${on ? T.activeBorder : T.border}`,
                    color: on ? T.text : T.muted,
                  }}
                >
                  {s}×
                </button>
              );
            })}
          </div>
        </div>
      ) : format === 'PDF' ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold" style={{ color: T.text2 }}>
            Pages
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'all', label: `All pages (${frames.length})` },
                { id: 'page', label: 'This page' },
              ] as const
            ).map(opt => {
              const on = pdfScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPdfScope(opt.id)}
                  className="rounded-full text-[13px] font-bold"
                  style={{
                    minHeight: 44,
                    background: on ? T.activeBg : T.surface,
                    border: `1px solid ${on ? T.activeBorder : T.border}`,
                    color: on ? T.text : T.muted,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Transparent Background Toggle */}
      <button
        type="button"
        role="switch"
        aria-checked={canTransparent && transparent}
        disabled={!canTransparent}
        onClick={() => setTransparent(v => !v)}
        data-testid="tutto-export-transparent"
        className="flex items-center justify-between gap-3 px-4 rounded-2xl text-left disabled:opacity-45"
        style={{
          minHeight: 52,
          background: T.surface,
          border: `1px solid ${T.border}`,
          color: T.text,
        }}
      >
        <div>
          <div className="text-[14px] font-semibold">Transparent background</div>
          <div className="text-[11px]" style={{ color: T.muted }}>
            {canTransparent ? 'Remove white paper backdrop' : `${format} exports with solid paper`}
          </div>
        </div>
        <span
          className="w-12 h-7 rounded-full p-1 transition-colors flex items-center shrink-0"
          style={{
            background: canTransparent && transparent ? T.cyan : T.surface2,
            justifyContent: canTransparent && transparent ? 'flex-end' : 'flex-start',
          }}
        >
          <span className="w-5 h-5 rounded-full bg-white shadow" />
        </span>
      </button>

      {/* ONE Gradient Primary Export CTA */}
      <button
        type="button"
        disabled={busy}
        data-testid="tutto-export-trigger"
        onClick={() => void runExport()}
        className={`w-full inline-flex items-center justify-center gap-2 rounded-full font-bold text-[15px] disabled:opacity-60 ${GRADIENT_CTA_CLASS}`}
        style={{
          minHeight: 50,
          backgroundImage: T.gradBrand,
          boxShadow: T.glowBrand,
          color: '#FFFFFF',
        }}
      >
        <Download size={18} />
        <span>
          {busy
            ? 'Exporting…'
            : `Export ${format === 'WEBP' ? 'WebP' : format}${isRaster ? ` (${scale}×)` : ''}`}
        </span>
      </button>

      {status && (
        <div
          role="status"
          className="px-3.5 py-2.5 rounded-2xl text-[12px] font-semibold"
          style={{
            background: T.surface,
            border: `1px solid ${T.border}`,
            color: T.text2,
          }}
        >
          {status}
        </div>
      )}

      {/* Secondary Export Utilities */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={() => exportActions.telaFile()}
          className="inline-flex items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold"
          style={{
            minHeight: 44,
            background: T.surface,
            border: `1px solid ${T.border}`,
            color: T.text2,
          }}
        >
          <FileText size={14} />
          <span>Save .tela</span>
        </button>
        <button
          type="button"
          onClick={() => exportActions.pageHtml()}
          className="inline-flex items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold"
          style={{
            minHeight: 44,
            background: T.surface,
            border: `1px solid ${T.border}`,
            color: T.text2,
          }}
        >
          <Presentation size={14} />
          <span>Web page</span>
        </button>
      </div>
    </div>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// 6. KEYBOARD-UP TEXT FORMATTING BAR (`TextEdit.dc.html`)
// ═════════════════════════════════════════════════════════════════════════════

export interface TuttoKeyboardTextBarProps {
  visible: boolean;
  keyboard: TuttoKeyboardState;
  textObject: TelaVectorObject | null;
  onUpdate: (patch: Partial<TelaVectorObject>) => void;
  onDone: () => void;
}

export const TuttoKeyboardTextBar: React.FC<TuttoKeyboardTextBarProps> = ({
  visible,
  keyboard,
  textObject,
  onUpdate,
  onDone,
}) => {
  const [tray, setTray] = useState<'none' | 'font' | 'color'>('none');

  useEffect(() => {
    if (!visible) setTray('none');
  }, [visible]);

  if (!visible || !textObject) return null;

  const fontSize = Math.round(textObject.fontSize ?? 24);
  const isBold = (textObject.fontWeight ?? 400) >= 700;
  const isItalic = textObject.fontStyle === 'italic';
  const align = textObject.textAlign || 'left';
  const color = textObject.fill && textObject.fill !== 'none' ? textObject.fill : '#1B1523';
  const currentFontKey =
    fontKeysInStacks([textObject.fontFamily || fontCss('inter')])[0] || 'inter';
  const fontLabel = FONTS[currentFontKey]?.family.split(' ')[0] || 'Font';

  const nextAlign = (): 'left' | 'center' | 'right' =>
    align === 'left' ? 'center' : align === 'center' ? 'right' : 'left';

  // Keep soft keyboard focused when tapping formatting buttons
  const keepFocus = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
  };

  return (
    <div
      data-testid="tutto-keyboard-textbar"
      className="fixed left-0 right-0 z-[140] flex flex-col select-none"
      style={{
        bottom: keyboard.accessoryBottom,
        fontFamily: T.fontBody,
      }}
    >
      {/* Optional Pop-up Font or Color Swatch Strip right above the bar */}
      {tray === 'font' && (
        <div
          className="flex items-center gap-1.5 px-3 py-2 overflow-x-auto no-scrollbar"
          style={{
            background: T.sheetBg,
            borderTop: `1px solid ${T.borderStrong}`,
          }}
        >
          {MOBILE_FONT_KEYS.map(key => {
            const on = key === currentFontKey;
            return (
              <button
                key={key}
                type="button"
                onMouseDown={keepFocus}
                onClick={() => {
                  ensureFontsLoaded([key]);
                  onUpdate({ fontFamily: fontCss(key) });
                  setTray('none');
                }}
                className="px-3.5 rounded-full text-[13px] font-semibold shrink-0"
                style={{
                  minHeight: 44,
                  fontFamily: fontCss(key),
                  background: on ? T.activeBg : T.surface,
                  border: `1px solid ${on ? T.activeBorder : T.border}`,
                  color: T.text,
                }}
              >
                {FONTS[key].family}
              </button>
            );
          })}
        </div>
      )}

      {tray === 'color' && (
        <div
          className="flex items-center gap-1 px-2.5 py-1.5 overflow-x-auto no-scrollbar"
          style={{
            background: T.sheetBg,
            borderTop: `1px solid ${T.borderStrong}`,
          }}
        >
          {FILL_SWATCHES.map(hex => {
            const on = color.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                type="button"
                aria-label={`Text color ${hex}`}
                onMouseDown={keepFocus}
                onClick={() => {
                  onUpdate({ fill: hex });
                  setTray('none');
                }}
                className="grid place-items-center rounded-full shrink-0"
                style={{ width: 44, height: 44 }}
              >
                <span
                  className="w-6 h-6 rounded-full"
                  style={{
                    background: hex,
                    border: on ? `2.5px solid ${T.cyan}` : `1.5px solid ${T.borderStrong}`,
                  }}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Compact Single-Row Accessory Bar: Font, Size -/+, Bold, Italic, Align, Color, Done */}
      <div
        role="toolbar"
        aria-label="Text formatting"
        className="flex items-center gap-1 px-2 py-1 overflow-x-auto no-scrollbar"
        style={{
          minHeight: 54,
          background: T.chrome,
          borderTop: `1px solid ${T.borderStrong}`,
          backdropFilter: 'blur(20px)',
        }}
      >
        {/* Font */}
        <button
          type="button"
          onMouseDown={keepFocus}
          onClick={() => setTray(t => (t === 'font' ? 'none' : 'font'))}
          className="inline-flex items-center gap-1 px-3 rounded-full text-[13px] font-semibold shrink-0"
          style={{
            minHeight: 44,
            background: tray === 'font' ? T.activeBg : T.surface,
            border: `1px solid ${tray === 'font' ? T.activeBorder : T.border}`,
            color: T.text,
          }}
        >
          <span>{fontLabel}</span>
        </button>

        {/* Size - / + */}
        <div
          className="inline-flex items-center rounded-full shrink-0"
          style={{ background: T.surface, border: `1px solid ${T.border}` }}
        >
          <button
            type="button"
            aria-label="Decrease font size"
            onMouseDown={keepFocus}
            onClick={() => onUpdate({ fontSize: Math.max(8, fontSize - 2) })}
            className="grid place-items-center rounded-full"
            style={{ width: 44, height: 44, color: T.text }}
          >
            <Minus size={15} />
          </button>
          <span className="min-w-[28px] text-center text-[12px] font-bold" style={{ color: T.text }}>
            {fontSize}
          </span>
          <button
            type="button"
            aria-label="Increase font size"
            onMouseDown={keepFocus}
            onClick={() => onUpdate({ fontSize: Math.min(240, fontSize + 2) })}
            className="grid place-items-center rounded-full"
            style={{ width: 44, height: 44, color: T.text }}
          >
            <Plus size={15} />
          </button>
        </div>

        {/* Bold */}
        <button
          type="button"
          aria-label="Bold"
          aria-pressed={isBold}
          onMouseDown={keepFocus}
          onClick={() => onUpdate({ fontWeight: isBold ? 400 : 700 })}
          className="grid place-items-center rounded-full shrink-0"
          style={{
            width: 44,
            height: 44,
            background: isBold ? T.activeBg : 'transparent',
            border: `1px solid ${isBold ? T.activeBorder : 'transparent'}`,
            color: T.text,
          }}
        >
          <Bold size={17} />
        </button>

        {/* Italic */}
        <button
          type="button"
          aria-label="Italic"
          aria-pressed={isItalic}
          onMouseDown={keepFocus}
          onClick={() => onUpdate({ fontStyle: isItalic ? 'normal' : 'italic' })}
          className="grid place-items-center rounded-full shrink-0"
          style={{
            width: 44,
            height: 44,
            background: isItalic ? T.activeBg : 'transparent',
            border: `1px solid ${isItalic ? T.activeBorder : 'transparent'}`,
            color: T.text,
          }}
        >
          <Italic size={17} />
        </button>

        {/* Align */}
        <button
          type="button"
          aria-label={`Text alignment: ${align}`}
          onMouseDown={keepFocus}
          onClick={() => onUpdate({ textAlign: nextAlign() })}
          className="grid place-items-center rounded-full shrink-0"
          style={{ width: 44, height: 44, color: T.text }}
        >
          {align === 'center' ? (
            <AlignCenter size={17} />
          ) : align === 'right' ? (
            <AlignRight size={17} />
          ) : (
            <AlignLeft size={17} />
          )}
        </button>

        {/* Color */}
        <button
          type="button"
          aria-label="Text color"
          onMouseDown={keepFocus}
          onClick={() => setTray(t => (t === 'color' ? 'none' : 'color'))}
          className="grid place-items-center rounded-full shrink-0"
          style={{
            width: 44,
            height: 44,
            background: tray === 'color' ? T.activeBg : 'transparent',
          }}
        >
          <span
            className="w-5 h-5 rounded-full"
            style={{ background: color, border: `2px solid ${T.text}` }}
          />
        </button>

        <span className="flex-1 min-w-[4px]" />

        {/* Done */}
        <button
          type="button"
          data-testid="tutto-textbar-done"
          onClick={() => {
            setTray('none');
            onDone();
          }}
          className="px-4 rounded-full text-[13px] font-bold shrink-0"
          style={{
            minHeight: 44,
            background: T.activeBg,
            border: `1px solid ${T.activeBorder}`,
            color: T.text,
          }}
        >
          Done
        </button>
      </div>
    </div>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// 7. FLOATING MULTI-PAGE PILL (`Editor.dc.html` top-right page stepper)
// ═════════════════════════════════════════════════════════════════════════════

export const TuttoMobilePagePill: React.FC<{
  frames: TelaFrame[];
  activeFrameId: string | null;
  onSelectFrame: (id: string) => void;
}> = ({ frames, activeFrameId, onSelectFrame }) => {
  if (frames.length <= 1) return null;
  const idx = Math.max(0, frames.findIndex(f => f.id === activeFrameId));
  return (
    <div
      data-testid="tutto-page-pill"
      className="absolute right-3 top-3 z-[80] inline-flex items-center rounded-full shadow-lg select-none"
      style={{
        height: 44,
        background: T.chrome,
        border: `1px solid ${T.borderStrong}`,
        backdropFilter: 'blur(16px)',
        color: T.text2,
      }}
    >
      <button
        type="button"
        aria-label="Previous page"
        disabled={idx <= 0}
        onClick={() => { if (idx > 0) onSelectFrame(frames[idx - 1].id); }}
        className="grid place-items-center rounded-full disabled:opacity-30"
        style={{ width: 44, height: 44, color: T.text }}
      >
        <ChevronLeft size={16} />
      </button>
      <span className="px-1 text-[12px] font-bold whitespace-nowrap">
        {idx + 1} / {frames.length}
      </span>
      <button
        type="button"
        aria-label="Next page"
        disabled={idx >= frames.length - 1}
        onClick={() => { if (idx < frames.length - 1) onSelectFrame(frames[idx + 1].id); }}
        className="grid place-items-center rounded-full disabled:opacity-30"
        style={{ width: 44, height: 44, color: T.text }}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
};
