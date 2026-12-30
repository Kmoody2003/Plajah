// Turns a paper read by services/museion/tex.ts into a normal Tutto document, page by page.
import type { TelaDevice, TelaDoc, TelaFrame, TelaWriterDevice } from '../../../types';
import type { PrismFile } from '../../../services/museion/prism';
import { importHtml } from '../../../services/text/formats/html';
import { blocksHash, deriveBlocks, documentEnv, ensureDocumentResources, layoutDocument } from '../../../services/text/document';
import { splitDocumentIntoPages } from '../../tela/import/documentPages';

export const PAPER_DOC = 'tela_paper_';
export async function paperDoc(html: string, title: string, ownerId: string, projectId: string, prefix = PAPER_DOC): Promise<TelaDoc> {
  const doc = importHtml(html, { title }).doc; let pageOf: Map<string, number> | undefined;
  try { const { getSharedTextSystem } = await import('../../tela/TelaWriter'), env = documentEnv(await getSharedTextSystem(), doc); await ensureDocumentResources(env, doc); pageOf = new Map(layoutDocument(env, doc).paragraphPage); } catch { /* pages are estimated instead */ }
  const now = Date.now(), k = `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`, frames: TelaFrame[] = [], devices: Record<string, TelaDevice> = {}; let y = 0;
  splitDocumentIntoPages(doc, pageOf).forEach((page, i) => { const { story, ...parts } = page, blocks = deriveBlocks(story), id = `dev_${k}_${i}`, s = parts.sections[0].setup, w = Math.round(s.width), h = Math.round(s.height); devices[id] = { id, type: 'WRITER', blocks, story, document: { ...parts, blocksHash: blocksHash(blocks) } } as TelaWriterDevice; frames.push({ id: `frame_${k}_${i}`, kind: 'PAPER', preset: s.size === 'letter' && s.orientation === 'portrait' ? 'LETTER' : 'FREE', x: 0, y, w, h, deviceIds: [id], label: `Page ${i + 1}` }); y += h + 54; });
  return { id: `${prefix}${projectId}_${k}`, ownerId, title, frames, devices, bindings: [], createdAt: now, updatedAt: now } as TelaDoc;
}
/** Figures as pictures no wider than a page needs. A PDF figure shows its first page. */
export async function drawPicture(f: PrismFile): Promise<string | null> {
  const ext = f.path.split('.').pop()!.toLowerCase(), c = document.createElement('canvas'), g = c.getContext('2d')!;
  if (ext === 'pdf') { const { loadPdfjs } = await import('../../../services/tela/pdf/client'), page = await (await (await loadPdfjs()).getDocument({ data: new Uint8Array(await (await f.open()).arrayBuffer()), isEvalSupported: false }).promise).getPage(1), v0 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: Math.min(4, 1400 / v0.width) }); c.width = Math.ceil(v.width); c.height = Math.ceil(v.height); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await page.render({ canvasContext: g, viewport: v, canvas: c }).promise; return c.toDataURL('image/png'); }
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }[ext]; if (!mime) return null;
  const url = URL.createObjectURL(new Blob([await f.open()], { type: mime })), img = new Image(); try { img.src = url; await img.decode(); const w = img.naturalWidth || 1000, h = img.naturalHeight || 700, k = Math.min(1, 1400 / w) * (ext === 'svg' ? Math.max(1, 1000 / w) : 1); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); if (mime === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.drawImage(img, 0, 0, c.width, c.height); return c.toDataURL(mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9); } finally { URL.revokeObjectURL(url); }
}
