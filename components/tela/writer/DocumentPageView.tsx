// DocumentPageView — a Writer document drawn by the real paginator (services/text/document:
// layoutDocument → pageToSvg): page size and margins, tables with borders/shading/merges,
// footnotes, headers and footers, floating pictures.
//
// Table cells are edited in place: click a cell and a text surface opens exactly over it (same
// page scale, the cell's own story), so typing, formatting and paste behave like the body. Every
// keystroke is a normal Writer op on the cell's story ({ kind: 'cell' } target), so undo,
// co-editing and every export see it. A small bar adds or removes rows and columns.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TextSystem, TextOp, TextStory } from '../../../services/text';
import { documentEnv, ensureDocumentResources, allStories, layoutDocument, pageToSvg, type WriterDocument, type PlacedCell } from '../../../services/text/document';
import { cellPos, deleteColumn, deleteRow, insertColumn, insertRow } from '../../../services/text/document/tables';
import type { WriterOp } from '../../../services/text/document/ops';
import { ensureStoryResources, layoutStory } from '../../../services/text/layout/flow';
import TextSurface from '../../text/TextSurface';

/** Imported pages with content the editable surface can't draw yet: tables, pictures in a sentence, floats. */
export function documentNeedsPageView(doc: WriterDocument): boolean {
  if (!doc.source) return false;
  if (Object.keys(doc.floats || {}).length) return true;
  return doc.story.paragraphs.some(p => !!p.table || p.runs.some(r => !!r.attrs?.object && !r.attrs.field && r.attrs.object.id !== 'field'));
}

interface Props {
  system: TextSystem;
  doc: WriterDocument;
  readOnly?: boolean;
  /** Writer ops for cell edits and table structure changes. */
  onWriterEdit?: (ops: WriterOp[]) => void;
  /** Switch to editing the body text. */
  onEdit?: () => void;
}

type PageOut = { svg: string; width: number; height: number; cells: PlacedCell[] };

const DocumentPageView: React.FC<Props> = ({ system, doc, readOnly, onWriterEdit, onEdit }) => {
  const [pages, setPages] = useState<PageOut[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ page: number; cellId: string } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // The cell editor opens on mouse-down; give its text input focus so typing lands in the cell.
  useEffect(() => {
    if (!editing) return;
    const t = setTimeout(() => rootRef.current?.querySelector<HTMLTextAreaElement>('.tela-cell-editor textarea')?.focus({ preventScroll: true }), 30);
    return () => clearTimeout(t);
  }, [editing]);
  const editSystem = useMemo<TextSystem>(() => {
    const env = documentEnv(system, doc);
    return { ...system, env, sheet: doc.styles, ensure: story => ensureStoryResources(env, story), layout: (story, fr, o) => layoutStory(env, story, fr, o) };
    // The stylesheet is what matters for the editor; doc changes on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [system, doc.styles]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const env = documentEnv(system, doc);
        await ensureDocumentResources(env, doc);
        // Table cells are stories too: load their fonts before layout.
        await ensureStoryResources(env, { id: 'cells', paragraphs: allStories(doc).slice(1).flatMap(s => s.paragraphs.filter(p => !p.table)) });
        const layout = layoutDocument(env, doc);
        if (!live) return;
        setPages(layout.pages.map(p => ({ svg: pageToSvg(env, doc, p), width: p.width, height: p.height, cells: p.tables.flatMap(t => t.cells) })));
        setError(null);
      } catch (e) {
        if (live) setError((e as Error)?.message || 'This page could not be laid out.');
      }
    })();
    return () => { live = false; };
  }, [system, doc]);

  const tableOf = useCallback((tableId: string) => doc.story.paragraphs.find(p => p.id === tableId && p.table), [doc]);

  const changeTable = useCallback((cell: PlacedCell, f: (t: NonNullable<ReturnType<typeof tableOf>>['table'] & object, pos: { row: number; col: number }) => ReturnType<typeof insertRow> | null) => {
    const p = tableOf(cell.tableId);
    if (!p?.table || !onWriterEdit) return;
    const pos = cellPos(p.table, cell.cellId);
    if (!pos) return;
    const next = f(p.table, pos);
    if (next === null) {
      onWriterEdit([{ type: 'text', target: { kind: 'body' }, ops: [{ type: 'removeParagraphs', ids: [p.id] }] }]);
      setEditing(null);
      return;
    }
    onWriterEdit([{ type: 'text', target: { kind: 'body' }, ops: [{ type: 'replaceParagraph', paragraph: { ...p, table: next } }] }]);
  }, [tableOf, onWriterEdit]);

  if (error) return <div style={{ padding: 24, color: '#8a1f3d', font: '13px system-ui' }}>{error}</div>;
  if (!pages) return <div style={{ padding: 24, color: '#6E6480', font: '13px system-ui' }}>Laying out pages…</div>;
  const canEdit = !readOnly && !!onWriterEdit;

  return (
    <div ref={rootRef} className="tela-writer-pages" style={{ position: 'relative', background: '#fff' }}>
      {pages.map((p, i) => {
        const pct = (v: number, of: number) => `${(v / of) * 100}%`;
        const active = editing?.page === i ? p.cells.find(c => c.cellId === editing.cellId) : undefined;
        const story: TextStory | undefined = active ? tableOf(active.tableId)?.table?.rows.find(r => r.id === active.rowId)?.cells.find(c => c.id === active.cellId)?.story : undefined;
        return (
          <div key={i} style={{ position: 'relative', width: '100%', aspectRatio: `${p.width} / ${p.height}`, borderBottom: i < pages.length - 1 ? '1px dashed #E3DEEA' : undefined }}>
            {/* pageToSvg escapes all document text; it draws glyph outlines, not markup from the file. */}
            <div style={{ position: 'absolute', inset: 0 }} dangerouslySetInnerHTML={{ __html: p.svg.replace('<svg ', '<svg style="width:100%;height:100%;display:block" ') }} />
            {canEdit && p.cells.map(c => (
              <div key={c.cellId + c.row} data-table-cell={c.cellId} title="Click to edit this cell"
                onMouseDown={e => { e.stopPropagation(); setEditing({ page: i, cellId: c.cellId }); }}
                style={{ position: 'absolute', left: pct(c.box.x, p.width), top: pct(c.box.y, p.height), width: pct(c.box.width, p.width), height: pct(c.box.height, p.height), cursor: 'text' }} />
            ))}
            {active && story && (
              <div className="tela-cell-editor" onMouseDown={e => e.stopPropagation()}
                style={{ position: 'absolute', left: pct(active.box.x, p.width), top: pct(active.box.y, p.height), width: pct(active.box.width, p.width), minHeight: pct(active.box.height, p.height), background: active.shading || '#fff', outline: '2px solid #6B0099', zIndex: 4 }}>
                <TextSurface
                  key={active.cellId}
                  system={editSystem}
                  story={story}
                  frames={[{ id: 'cell', x: active.dx - active.box.x, y: active.dy - active.box.y, width: Math.max(8, active.box.width - 2 * (active.dx - active.box.x)), height: 4000 }]}
                  viewBox={[0, 0, active.box.width, active.box.height]}
                  caretAtEnd
                  onChange={(_s: TextStory, ops: TextOp[]) => onWriterEdit!([{ type: 'text', target: active.target, ops }])}
                  showFrames={false}
                  style={{ width: '100%', display: 'block' }}
                />
                <div onMouseDown={e => e.preventDefault()}
                  style={{ position: 'absolute', top: -30, left: 0, display: 'flex', gap: 3, padding: 3, background: '#F5F2F8', border: '1px solid #E3DEEA', borderRadius: 8, font: '700 10.5px system-ui', whiteSpace: 'nowrap', zIndex: 5 }}>
                  {([
                    ['Row above', () => changeTable(active, (t, q) => insertRow(t, q.row, false))],
                    ['Row below', () => changeTable(active, (t, q) => insertRow(t, q.row, true))],
                    ['Column left', () => changeTable(active, (t, q) => insertColumn(t, q.col, false))],
                    ['Column right', () => changeTable(active, (t, q) => insertColumn(t, q.col, true))],
                    ['Delete row', () => { changeTable(active, (t, q) => deleteRow(t, q.row)); setEditing(null); }],
                    ['Delete column', () => { changeTable(active, (t, q) => deleteColumn(t, q.col)); setEditing(null); }],
                    ['Done', () => setEditing(null)],
                  ] as [string, () => void][]).map(([label, run]) => (
                    <button key={label} type="button" onClick={run}
                      style={{ height: 22, padding: '0 7px', borderRadius: 5, border: 'none', cursor: 'pointer', background: label === 'Done' ? '#6B0099' : 'transparent', color: label === 'Done' ? '#fff' : '#4a3d5c', font: 'inherit' }}>{label}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {onEdit && !readOnly && (
        <button type="button" onClick={onEdit} title="Edit the body text on this page (tables stay in the document and in every export)"
          style={{ position: 'absolute', top: 8, left: 10, zIndex: 3, height: 24, padding: '0 10px', borderRadius: 6, border: '1px solid #E3DEEA', background: '#F5F2F8', color: '#4a3d5c', font: '700 11px system-ui', cursor: 'pointer' }}>
          Edit body text
        </button>
      )}
    </div>
  );
};

export default DocumentPageView;
