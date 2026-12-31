// ExportDialog — sleek Plajah-native export hub for Tutto.
// Surfaces Image Formats (PNG, JPG, WebP, SVG) and Adobe save-back (.psd, .ai)
// right up front alongside PDF, Word, Markdown, LaTeX, HTML, and .tela project files.

import React, { useEffect, useState } from 'react';
import {
  FileDown, FileText, Image as ImageIcon, Layers, LayoutPanelTop, Loader2,
  Monitor, PenTool, Printer, Shapes, X,
} from 'lucide-react';
import { EXPORT_FORMATS, type DocFormat } from '../../../services/text/formats';
import type { ImageExportOptions, RasterImageFormat } from '../../../services/telaPageExport';
import { CANVAS_BRAND } from '../../../services/tela/telaBrand';

export interface ExportActions {
  pageLabel: string;
  hasDocumentPages: boolean;
  hasVectorPage: boolean;
  hasImagePage?: boolean;
  printPage: () => void;
  printAll: () => void;
  documentAs: (format: DocFormat) => void;
  latex: () => void;
  pageHtml: () => void;
  pageSvg: (opts?: { transparent?: boolean }) => void;
  pagePng: (opts?: ImageExportOptions) => void | Promise<void>;
  pageRaster?: (format: RasterImageFormat, opts?: ImageExportOptions) => void | Promise<void>;
  pagePsd?: (opts?: { transparent?: boolean }) => void | Promise<void>;
  pageAi?: (opts?: { transparent?: boolean }) => void | Promise<void>;
  pageData: () => void;
  telaFile: () => void;
  printProduction: () => void;
}

type Scope = 'page' | 'all';
interface Row {
  id: string;
  label: string;
  detail: string;
  ext: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
  disabledReason?: string;
}

export const ExportDialog: React.FC<{
  actions: ExportActions;
  onClose: () => void;
  initialScope?: Scope;
}> = ({ actions: a, onClose, initialScope = 'page' }) => {
  const canVisualExport = a.hasVectorPage || !!a.hasImagePage;
  const [scope, setScope] = useState<Scope>(initialScope);
  const [scale, setScale] = useState<1 | 2 | 3>(2);
  const [transparent, setTransparent] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const runAction = async (id: string, fn: () => void | Promise<void>) => {
    setErrorMsg(null);
    setBusyId(id);
    try {
      await fn();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusyId(null);
    }
  };

  const docRows: Row[] = scope === 'all'
    ? [
        { id: 'pdf-all', label: 'PDF (All Pages)', detail: 'Every page, print-ready or shareable', ext: 'pdf', icon: <FileDown size={15} />, run: a.printAll },
        ...EXPORT_FORMATS.map(f => ({
          id: `doc-${f.format}`,
          label: f.label,
          detail:
            f.format === 'docx' ? 'Opens in Word, Google Docs and Pages' :
            f.format === 'odt' ? 'Opens in LibreOffice Writer' :
            f.format === 'md' ? 'Markdown for notes & docs' :
            f.format === 'txt' ? 'Plain text words only' :
            f.format === 'html' ? 'Self-contained web document' :
            'Rich text for word processors',
          ext: f.ext,
          icon: <FileText size={15} />,
          run: () => a.documentAs(f.format),
          disabledReason: a.hasDocumentPages ? undefined : 'Add a Document page to export this format',
        })),
        { id: 'latex', label: 'LaTeX Archive', detail: 'Overleaf / journal bundle (.tex, .bib, assets)', ext: 'zip', icon: <FileText size={15} />, run: a.latex, disabledReason: a.hasDocumentPages ? undefined : 'Add a Document page to export this format' },
        { id: 'tela', label: `${CANVAS_BRAND} project`, detail: 'Full editable project file', ext: 'tela', icon: <LayoutPanelTop size={15} />, run: a.telaFile },
      ]
    : [
        { id: 'pdf-page', label: 'PDF (This Page)', detail: 'Current page at exact artboard dimensions', ext: 'pdf', icon: <FileDown size={15} />, run: a.printPage },
        { id: 'html', label: 'Web Page', detail: 'Current page as standalone HTML', ext: 'html', icon: <Monitor size={15} />, run: a.pageHtml },
        { id: 'json', label: 'Page Data', detail: 'Structured editable JSON snapshot', ext: 'json', icon: <FileText size={15} />, run: a.pageData },
        { id: 'tela', label: `${CANVAS_BRAND} project`, detail: 'Full editable project file', ext: 'tela', icon: <LayoutPanelTop size={15} />, run: a.telaFile },
      ];

  const visualDisabled = canVisualExport ? undefined : 'Switch to a Design or Image page';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export"
      data-keep-dark="1"
      className="fixed inset-0 z-[300] flex items-center justify-center p-4"
      style={{ background: 'rgba(6, 4, 12, 0.72)', backdropFilter: 'blur(6px)' }}
      onMouseDown={onClose}
    >
      <div
        className="w-[min(580px,96vw)] max-h-[88vh] overflow-y-auto custom-scrollbar rounded-[18px] p-5"
        style={{
          background: 'linear-gradient(180deg, rgba(24, 17, 38, 0.99) 0%, rgba(15, 11, 24, 0.99) 100%)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          boxShadow: '0 28px 80px rgba(0,0,0,0.72), 0 0 0 1px rgba(107,0,153,0.28)',
          color: '#F4F2F8',
        }}
        onMouseDown={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2.5 mb-3.5">
          <span
            className="w-8 h-8 rounded-[10px] grid place-items-center text-white shrink-0"
            style={{ background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' }}
          >
            <FileDown size={16} />
          </span>
          <div className="flex-1 min-w-0">
            <h2 className="text-[1rem] font-bold text-white leading-tight">Export · {a.pageLabel}</h2>
            <p className="text-[11px] text-white/65 truncate">Export crisp images, save back to Adobe PSD / AI, or download documents</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="grid place-items-center w-8 h-8 rounded-[9px] text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/[0.14] border border-white/10"
          >
            <X size={16} />
          </button>
        </div>

        {errorMsg && (
          <div className="mb-3 px-3 py-2 rounded-[10px] bg-red-500/15 border border-red-400/40 text-[11.5px] text-red-200">
            {errorMsg}
          </div>
        )}

        {/* Section 1: Quick Image Formats — always prominent and visible */}
        <div className="mb-4 p-3 rounded-[14px]" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.11)' }}>
          <div className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
            <div className="flex items-center gap-1.5">
              <ImageIcon size={13} className="text-[#00DAF3]" />
              <span className="text-[11px] font-extrabold uppercase tracking-[.08em] text-white/90">Image Formats</span>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/85 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={transparent}
                  onChange={e => setTransparent(e.target.checked)}
                  className="accent-[#00DAF3] rounded cursor-pointer"
                />
                Transparent BG
              </label>
              <div className="inline-flex items-center rounded-[7px] p-0.5 bg-black/35 border border-white/15">
                {([1, 2, 3] as const).map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScale(s)}
                    className={`px-1.5 h-5 rounded-[5px] text-[10px] font-mono font-bold transition ${
                      scale === s ? 'bg-[#00DAF3]/25 text-[#9FF3FF]' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {s}×
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              {
                id: 'png',
                label: 'PNG',
                sub: transparent ? 'Transparent' : 'Lossless',
                accent: '#00DAF3',
                icon: <ImageIcon size={15} />,
                disabled: visualDisabled,
                run: () => (a.pageRaster ? a.pageRaster('png', { scale, transparent }) : a.pagePng({ scale, transparent })),
              },
              {
                id: 'jpg',
                label: 'JPG',
                sub: 'Compact photo',
                accent: '#FF8C00',
                icon: <ImageIcon size={15} />,
                disabled: visualDisabled,
                run: () => (a.pageRaster ? a.pageRaster('jpeg', { scale, transparent: false }) : a.pagePng({ scale, transparent: false })),
              },
              {
                id: 'webp',
                label: 'WebP',
                sub: 'Web optimized',
                accent: '#34D399',
                icon: <ImageIcon size={15} />,
                disabled: visualDisabled,
                run: () => (a.pageRaster ? a.pageRaster('webp', { scale, transparent }) : a.pagePng({ scale, transparent })),
              },
              {
                id: 'svg',
                label: 'SVG',
                sub: 'Crisp vector',
                accent: '#D0BCFF',
                icon: <Shapes size={15} />,
                disabled: a.hasVectorPage ? undefined : 'Design pages only',
                run: () => a.pageSvg({ transparent }),
              },
            ].map(card => (
              <button
                key={card.id}
                type="button"
                data-testid={`export-${card.id}`}
                disabled={!!card.disabled || !!busyId}
                title={card.disabled || `Export as .${card.id}`}
                onClick={() => void runAction(card.id, card.run)}
                className="flex flex-col items-start gap-1 p-2.5 rounded-[11px] text-left transition border hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  background: 'rgba(255,255,255,0.06)',
                  borderColor: 'rgba(255,255,255,0.14)',
                }}
              >
                <div className="flex items-center justify-between w-full">
                  <span style={{ color: card.accent }}>{busyId === card.id ? <Loader2 size={15} className="animate-spin" /> : card.icon}</span>
                  <span className="text-[9.5px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-black/35 text-white/80">
                    .{card.id}
                  </span>
                </div>
                <span className="text-[12.5px] font-extrabold text-white mt-0.5">{card.label}</span>
                <span className="text-[10px] text-white/65 leading-tight">{card.disabled || card.sub}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Section 2: Save Back to Adobe Photoshop (.psd) & Adobe Illustrator (.ai) */}
        <div className="mb-4 p-3 rounded-[14px]" style={{ background: 'linear-gradient(135deg, rgba(107,0,153,0.16) 0%, rgba(0,218,243,0.10) 100%)', border: '1px solid rgba(208,188,255,0.24)' }}>
          <div className="flex items-center gap-1.5 mb-2.5">
            <Layers size={13} className="text-[#D0BCFF]" />
            <span className="text-[11px] font-extrabold uppercase tracking-[.08em] text-white/95">Save Back to Adobe Files</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="export-psd"
              disabled={!canVisualExport || !a.pagePsd || !!busyId}
              title={visualDisabled || 'Export layered Adobe Photoshop .psd file'}
              onClick={() => a.pagePsd && void runAction('psd', () => a.pagePsd!({ transparent }))}
              className="flex items-center gap-3 p-3 rounded-[11px] text-left transition border hover:bg-white/[0.12] disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: 'rgba(12, 24, 46, 0.72)', borderColor: 'rgba(49, 168, 255, 0.45)' }}
            >
              <span className="w-9 h-9 rounded-[9px] grid place-items-center font-black text-[13px] shrink-0" style={{ background: '#001E36', color: '#31A8FF', border: '1px solid #31A8FF66' }}>
                {busyId === 'psd' ? <Loader2 size={16} className="animate-spin" /> : 'Ps'}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[12.5px] font-extrabold text-white">Photoshop (.psd)</span>
                <span className="block text-[10.5px] text-white/70 truncate">Layers, folders, blend modes, text &amp; fx</span>
              </span>
            </button>

            <button
              type="button"
              data-testid="export-ai"
              disabled={!canVisualExport || !a.pageAi || !!busyId}
              title={visualDisabled || 'Export PDF-compatible Adobe Illustrator .ai file'}
              onClick={() => a.pageAi && void runAction('ai', () => a.pageAi!({ transparent }))}
              className="flex items-center gap-3 p-3 rounded-[11px] text-left transition border hover:bg-white/[0.12] disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: 'rgba(42, 20, 8, 0.72)', borderColor: 'rgba(255, 154, 0, 0.48)' }}
            >
              <span className="w-9 h-9 rounded-[9px] grid place-items-center font-black text-[13px] shrink-0" style={{ background: '#330000', color: '#FF9A00', border: '1px solid #FF9A0066' }}>
                {busyId === 'ai' ? <Loader2 size={16} className="animate-spin" /> : <PenTool size={15} />}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[12.5px] font-extrabold text-white">Illustrator (.ai)</span>
                <span className="block text-[10.5px] text-white/70 truncate">Editable vector paths, text &amp; artboard</span>
              </span>
            </button>
          </div>
        </div>

        {/* Section 3: Documents, PDF & Project Scope Tabs */}
        <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-[10px] mb-2.5" style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,0.09)' }}>
          {(['page', 'all'] as Scope[]).map(s => (
            <button
              key={s}
              role="tab"
              aria-selected={scope === s}
              onClick={() => setScope(s)}
              data-testid={`export-scope-${s}`}
              className="h-8 rounded-[8px] text-[.74rem] font-bold transition-colors truncate px-2"
              style={
                scope === s
                  ? { background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))', color: '#fff' }
                  : { color: 'rgba(255,255,255,.75)' }
              }
            >
              {s === 'all' ? 'Whole Document' : `This Page · ${a.pageLabel}`}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-1">
          {docRows.map(r => (
            <button
              key={r.id}
              data-testid={`export-${r.id}`}
              title={r.disabledReason}
              disabled={!!r.disabledReason || !!busyId}
              onClick={() => { if (!r.disabledReason) void runAction(r.id, r.run); }}
              className="flex items-center gap-3 px-3 py-2 rounded-[10px] text-left transition-colors hover:bg-white/[.09] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span className="grid place-items-center w-8 h-8 rounded-[8px] text-[#D0BCFF] shrink-0" style={{ background: 'rgba(208,188,255,.14)' }}>
                {busyId === r.id ? <Loader2 size={15} className="animate-spin" /> : r.icon}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[.8rem] font-bold text-white">{r.label}</span>
                <span className="block text-[.69rem] text-white/65 truncate">{r.disabledReason || r.detail}</span>
              </span>
              <span className="text-[.64rem] font-mono font-bold text-white/65 shrink-0">.{r.ext}</span>
            </button>
          ))}
        </div>

        <button
          onClick={() => { a.printProduction(); onClose(); }}
          data-testid="export-print-production"
          className="mt-3 w-full flex items-center justify-center gap-2 h-9 rounded-[10px] text-[.75rem] font-bold text-[#9FF3FF] hover:bg-[#00DAF3]/12 transition-colors"
          style={{ border: '1px solid rgba(0, 218, 243, 0.35)' }}
        >
          <Printer size={14} /> Print production: bleed, press PDFs &amp; wraps
        </button>
      </div>
    </div>
  );
};

export default ExportDialog;
