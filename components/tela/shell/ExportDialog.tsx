// ExportDialog — the one place to export from Tela. Pick what (this page or the whole document),
// then the format; print production (bleed, press PDFs, wraps) is one link away. Replaces the
// header PDF button, the Export menu, the File menu's export items and More → Export HTML.

import React, { useEffect, useState } from 'react';
import { FileDown, FileText, Image as ImageIcon, LayoutPanelTop, Monitor, Printer, Shapes, X } from 'lucide-react';
import { EXPORT_FORMATS, type DocFormat } from '../../../services/text/formats';

export interface ExportActions {
  pageLabel: string;
  hasDocumentPages: boolean;
  hasVectorPage: boolean;
  printPage: () => void;
  printAll: () => void;
  documentAs: (format: DocFormat) => void;
  latex: () => void;
  pageHtml: () => void;
  pageSvg: () => void;
  pagePng: () => void;
  pageData: () => void;
  telaFile: () => void;
  printProduction: () => void;
}

type Scope = 'page' | 'all';
interface Row { id: string; label: string; detail: string; ext: string; icon: React.ReactNode; run: () => void; disabledReason?: string }

export const ExportDialog: React.FC<{ actions: ExportActions; onClose: () => void; initialScope?: Scope }> = ({ actions: a, onClose, initialScope = 'all' }) => {
  const [scope, setScope] = useState<Scope>(initialScope);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rows: Row[] = scope === 'all'
    ? [
      { id: 'pdf-all', label: 'PDF', detail: 'Every page, ready to print or share', ext: 'pdf', icon: <FileDown size={15} />, run: a.printAll },
      ...EXPORT_FORMATS.map(f => ({
        id: `doc-${f.format}`, label: f.label, detail: f.format === 'docx' ? 'Opens in Word, Google Docs and Pages' : f.format === 'odt' ? 'Opens in LibreOffice' : f.format === 'md' ? 'For notes apps and code repositories' : f.format === 'txt' ? 'Words only' : f.format === 'html' ? 'One self-contained web page' : 'Opens in most word processors',
        ext: f.ext, icon: <FileText size={15} />, run: () => a.documentAs(f.format),
        disabledReason: a.hasDocumentPages ? undefined : 'Add a document page to export this format',
      })),
      { id: 'latex', label: 'LaTeX', detail: 'For Overleaf and journals: the .tex, the .bib and the pictures', ext: 'zip', icon: <FileText size={15} />, run: a.latex, disabledReason: a.hasDocumentPages ? undefined : 'Add a document page to export this format' },
      { id: 'tela', label: 'Tela file', detail: 'The whole document, to open in Tela anywhere', ext: 'tela', icon: <LayoutPanelTop size={15} />, run: a.telaFile },
    ]
    : [
      { id: 'pdf-page', label: 'PDF', detail: 'This page at its exact size', ext: 'pdf', icon: <FileDown size={15} />, run: a.printPage },
      { id: 'png', label: 'Picture', detail: 'This page rendered as an image', ext: 'png', icon: <ImageIcon size={15} />, run: a.pagePng, disabledReason: a.hasVectorPage ? undefined : 'Available for design pages' },
      { id: 'svg', label: 'Vector', detail: 'Editable shapes for other design apps', ext: 'svg', icon: <Shapes size={15} />, run: a.pageSvg, disabledReason: a.hasVectorPage ? undefined : 'Available for design pages' },
      { id: 'html', label: 'Web page', detail: 'This page as one web page', ext: 'html', icon: <Monitor size={15} />, run: a.pageHtml },
      { id: 'json', label: 'Page data', detail: 'This page as editable data', ext: 'json', icon: <FileText size={15} />, run: a.pageData },
    ];

  return (
    <div role="dialog" aria-modal="true" aria-label="Export" className="fixed inset-0 z-[300] flex items-center justify-center" style={{ background: 'rgba(2,2,2,.6)' }} onMouseDown={onClose}>
      <div className="w-[min(520px,94vw)] max-h-[86vh] overflow-y-auto rounded-[16px] p-4" style={{ background: 'rgba(20,13,30,.985)', border: '1px solid rgba(255,255,255,.13)', boxShadow: '0 24px 70px rgba(0,0,0,.6)' }} onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 mb-3">
          <h2 className="text-[1rem] font-bold text-white flex-1">Export</h2>
          <button onClick={onClose} aria-label="Close" className="grid place-items-center w-8 h-8 rounded-[8px] text-white/60 hover:text-white hover:bg-white/10"><X size={16} /></button>
        </div>
        <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-[10px] mb-3" style={{ background: 'rgba(255,255,255,.05)' }}>
          {(['all', 'page'] as Scope[]).map(s => (
            <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s)} data-testid={`export-scope-${s}`}
              className="h-8 rounded-[8px] text-[.74rem] font-bold transition-colors"
              style={scope === s ? { background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))', color: '#fff' } : { color: 'rgba(255,255,255,.6)' }}>
              {s === 'all' ? 'Whole document' : `This page · ${a.pageLabel}`}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1">
          {rows.map(r => (
            <button key={r.id} data-testid={`export-${r.id}`} title={r.disabledReason} onClick={() => { if (r.disabledReason) return; r.run(); onClose(); }}
              className="flex items-center gap-3 px-3 py-2.5 rounded-[10px] text-left transition-colors hover:bg-white/[.07]"
              style={{ opacity: r.disabledReason ? 0.45 : 1, cursor: r.disabledReason ? 'default' : 'pointer' }}>
              <span className="grid place-items-center w-8 h-8 rounded-[8px] text-[#D0BCFF]" style={{ background: 'rgba(208,188,255,.1)' }}>{r.icon}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[.8rem] font-bold text-white">{r.label}</span>
                <span className="block text-[.68rem] text-white/50 truncate">{r.disabledReason || r.detail}</span>
              </span>
              <span className="text-[.62rem] font-bold text-white/35">.{r.ext}</span>
            </button>
          ))}
        </div>
        <button onClick={() => { a.printProduction(); onClose(); }} data-testid="export-print-production"
          className="mt-3 w-full flex items-center justify-center gap-2 h-9 rounded-[10px] text-[.74rem] font-bold text-[#8FF5FF] hover:bg-white/[.06]" style={{ border: '1px solid rgba(143,245,255,.25)' }}>
          <Printer size={14} /> Print production: bleed, press PDFs and wraps
        </button>
      </div>
    </div>
  );
};

export default ExportDialog;
