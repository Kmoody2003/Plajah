// pageTypes — the one list of page types Tela offers, with one name each. The header's New page
// menu, the Insert menu, the left rail and the empty-page buttons all render this list, so a type
// is never "Writer page" in one place and "Document" in another.

import React from 'react';
import { BarChart3, BookHeart, BookOpen, Database, Feather, FileText, FormInput, Grid3X3, Image as ImageIcon, Monitor, Music2, Shapes, Sigma } from 'lucide-react';

export interface PageTypeHandlers {
  document: () => void;
  spreadsheet: () => void;
  database: () => void;
  form: () => void;
  notes: () => void;
  design: () => void;
  image: () => void;
  comic: () => void;
  chart: () => void;
  compute: () => void;
  screen: () => void;
  lyrics: () => void;
  poetry: () => void;
}

export interface PageType { id: keyof PageTypeHandlers; label: string; desc: string; hint?: string; icon: React.ReactNode; color: string; core?: boolean; run: () => void }

/** Every page type, in menu order. `core` types also sit on the left rail. */
export function pageTypes(h: PageTypeHandlers, size = 15): PageType[] {
  const t = (id: keyof PageTypeHandlers, label: string, desc: string, icon: React.ReactNode, color: string, hint?: string, core?: boolean): PageType => ({ id, label, desc, icon, color, hint, core, run: h[id] });
  return [
    t('document', 'Document', 'A page for writing prose.', <FileText size={size} />, 'var(--pj-lilac,#D0BCFF)', 'Letter', true),
    t('spreadsheet', 'Spreadsheet', 'Rows, columns and formulas.', <Grid3X3 size={size} />, 'var(--pj-cyan,#00DAF3)', undefined, true),
    t('database', 'Database', 'A table of structured records.', <Database size={size} />, 'var(--pj-success,#06D6A0)', undefined, true),
    t('design', 'Design', 'Shapes, type and pictures on an artboard.', <Shapes size={size} />, 'var(--pj-lilac,#D0BCFF)', 'Vector', true),
    t('image', 'Image', 'Photo editing with layers.', <ImageIcon size={size} />, 'var(--pj-cyan,#00DAF3)', 'Layers', true),
    t('comic', 'Comic page', 'Panels, balloons and captions.', <BookOpen size={size} />, '#D0BCFF', '6.625×10.25″', true),
    t('chart', 'Chart', 'Data visualization in 2D or 3D.', <BarChart3 size={size} />, 'var(--pj-orange,#FF8C00)'),
    t('compute', 'Compute', 'Live maths, charts and simulations, MATLAB-style.', <Sigma size={size} />, 'var(--pj-cyan,#00DAF3)'),
    t('form', 'Form', 'An interactive form that fills a database.', <FormInput size={size} />, 'var(--pj-magenta,#D40055)'),
    t('notes', 'Notes and journal', 'A stack of note cards or entries.', <BookHeart size={size} />, 'var(--pj-cyan,#00DAF3)'),
    t('lyrics', 'Lyrics', 'A document set up for songwriting.', <Music2 size={size} />, 'var(--pj-orange,#FF8C00)'),
    t('poetry', 'Poetry', 'A document set up for poems.', <Feather size={size} />, 'var(--pj-magenta,#D40055)'),
    t('screen', 'Screen', 'A 1080×1920 screen for signage or social.', <Monitor size={size} />, 'var(--pj-orange,#FF8C00)', '1080×1920'),
  ];
}

/** The list as menu rows (used inside any dropdown that supplies its own row class). */
export const PageTypeMenu: React.FC<{ handlers: PageTypeHandlers; itemClass: string; onPicked?: () => void; testIdPrefix?: string }> = ({ handlers, itemClass, onPicked, testIdPrefix = 'new-page' }) => (
  <>
    {pageTypes(handlers).map(p => (
      <button key={p.id} className={itemClass} data-testid={`${testIdPrefix}-${p.id}`} onClick={() => { p.run(); onPicked?.(); }}>
        <span style={{ color: p.color, display: 'inline-flex' }}>{p.icon}</span> {p.label}
        {p.hint && <span className="ml-auto text-[.62rem] text-white/40">{p.hint}</span>}
      </button>
    ))}
  </>
);
