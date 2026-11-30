// DocumentPageView — a Writer document drawn by the real paginator (services/text/document:
// layoutDocument → pageToSvg): page size and margins, tables with borders/shading/merges,
// footnotes, headers and footers, floating pictures. The editable page surface can't draw tables
// yet, so imported pages that contain them show through this view until the person edits text.

import React, { useEffect, useState } from 'react';
import type { TextSystem } from '../../../services/text';
import { documentEnv, ensureDocumentResources, allStories, layoutDocument, pageToSvg, type WriterDocument } from '../../../services/text/document';
import { ensureStoryResources } from '../../../services/text/layout/flow';

export function documentNeedsPageView(doc: WriterDocument): boolean {
  return !!doc.source && doc.story.paragraphs.some(p => !!p.table);
}

const DocumentPageView: React.FC<{ system: TextSystem; doc: WriterDocument; onEdit?: () => void }> = ({ system, doc, onEdit }) => {
  const [pages, setPages] = useState<{ svg: string; width: number; height: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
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
        setPages(layout.pages.map(p => ({ svg: pageToSvg(env, doc, p), width: p.width, height: p.height })));
      } catch (e) {
        if (live) setError((e as Error)?.message || 'This page could not be laid out.');
      }
    })();
    return () => { live = false; };
  }, [system, doc]);

  if (error) return <div style={{ padding: 24, color: '#8a1f3d', font: '13px system-ui' }}>{error}</div>;
  if (!pages) return <div style={{ padding: 24, color: '#6E6480', font: '13px system-ui' }}>Laying out pages…</div>;
  return (
    <div className="tela-writer-pages" style={{ position: 'relative', background: '#fff' }} onDoubleClick={onEdit}>
      {pages.map((p, i) => (
        // pageToSvg escapes all document text; it draws glyph outlines, not markup from the file.
        <div key={i} style={{ width: '100%', aspectRatio: `${p.width} / ${p.height}`, borderBottom: i < pages.length - 1 ? '1px dashed #E3DEEA' : undefined }}
          dangerouslySetInnerHTML={{ __html: p.svg.replace('<svg ', '<svg style="width:100%;height:100%;display:block" ') }} />
      ))}
      {onEdit && (
        <button type="button" onClick={onEdit} title="Edit the text on this page (tables stay in the document and in every export)"
          style={{ position: 'absolute', top: 8, left: 10, zIndex: 3, height: 24, padding: '0 10px', borderRadius: 6, border: '1px solid #E3DEEA', background: '#F5F2F8', color: '#4a3d5c', font: '700 11px system-ui', cursor: 'pointer' }}>
          Edit text
        </button>
      )}
    </div>
  );
};

export default DocumentPageView;
