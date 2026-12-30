// The drawing check as it runs in Plajah: reports go to Tutto, models open in CAD, and Aria can look when asked.
import React, { Suspense, useEffect, useState } from 'react';
import { auth } from '../../services/backendService';
import { planPrompt } from '../../services/plans/lookPrompt';
import { nameOf, phrases } from '../../services/plans/readSheet';
import type { CadModel } from '../../services/cad/model';
import type { Box, PlanSheet } from '../../services/plans/types';
import type { ArchiveDrawing } from '../../services/build/launch';
import { Button } from '../ui';
import ProjectReview from './ProjectReview';

const CadRoom = React.lazy(() => import('../cad/CadRoom'));
/** The marked part of a sheet as a small JPEG, with a little room around it. */
function cut(c: HTMLCanvasElement, s: PlanSheet, b: Box | null): string { const k = c.width / s.paper[0], [x, y, w, h] = b ? [b[0] - 30, b[1] - 30, b[2] + 60, b[3] + 60] : [0, 0, ...s.paper], f = Math.min(1, 1280 / Math.max(w * k, h * k)), o = document.createElement('canvas'); o.width = Math.max(8, Math.round(w * k * f)); o.height = Math.max(8, Math.round(h * k * f)); const g = o.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, x * k, y * k, w * k, h * k, 0, 0, o.width, o.height); return o.toDataURL('image/jpeg', 0.82).replace(/^data:image\/jpeg;base64,/, ''); }
async function askAria(getToken: () => Promise<string | null>, s: PlanSheet, picture: HTMLCanvasElement | null, b: Box | null, question: string): Promise<string> {
  const c = picture ?? await (await import('../../services/plans/intake')).pictureOf(s, [], 2400), image = cut(c, s, b), printed = phrases(s.words.filter(w => !b || (w.x < b[0] + b[2] + 30 && w.x + w.w > b[0] - 30 && w.y < b[1] + b[3] + 30 && w.y + w.h > b[1] - 30))).map(p => p.t).join('\n').slice(0, 3000), { hasDeviceVision } = await import('../../services/workspace/lookAtScreen');
  if (await hasDeviceVision()) { const { nativeLlmLook } = await import('../../services/windowsBridgeService'), r = await nativeLlmLook(image, planPrompt(question, nameOf(s), printed), { maxTokens: 420, timeoutMs: 180_000 }); if (r.success && r.text.trim()) return r.text.trim(); }
  const token = await getToken(); if (!token) throw new Error('Sign in so Aria can look at the drawing.'); const r = await fetch('/api/build/plans/look', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ image, question, printed, sheet: nameOf(s) }) }), j = await r.json().catch(() => ({})); if (!r.ok || typeof j.seen !== 'string') throw new Error(j.error || 'Aria could not look at the drawing just now.'); return j.seen;
}
async function writeUp(title: string, html: string) { const [{ paperDoc }, { saveTelaDoc }, { openDoc }] = await Promise.all([import('../museion/workspace/paperDoc'), import('../../services/telaStore'), import('../museion/workspace/tools')]), doc = await paperDoc(html, title, auth.currentUser?.uid ?? 'me', 'review'); if (!(await saveTelaDoc(doc)).ok) throw new Error('This device could not save the report. Free some space and try again.'); openDoc(doc.id); }

/** An archive drawing as a file, so it is read like any other. The full scan is used when it is a kind we open. */
async function fetched(d: ArchiveDrawing): Promise<File> { for (const u of [d.full, d.image]) { if (!u) continue; try { const r = await fetch(u); if (!r.ok) continue; const b = await r.blob(), kind = /tiff/.test(b.type) || /\.tiff?($|\?)/i.test(u) ? 'tif' : /pdf/.test(b.type) ? 'pdf' : /png/.test(b.type) ? 'png' : /webp/.test(b.type) ? 'webp' : /jpe?g/.test(b.type) || /\.jpe?g($|\?)/i.test(u) ? 'jpg' : ''; if (kind) return new File([b], `${d.name.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 90).trim()}.${kind}`, { type: b.type }); } catch { /* try the smaller copy */ } } throw new Error('The archive did not send this drawing. Try again in a moment.'); }

const PlansRoom: React.FC<{ start?: 'example' | 'learn'; drawing?: ArchiveDrawing; getToken: () => Promise<string | null>; onClose: () => void }> = ({ start, drawing, getToken, onClose }) => {
  const [model, setModel] = useState<CadModel | null>(null), u = auth.currentUser, [got, setGot] = useState<File[] | null>(null), [err, setErr] = useState('');
  useEffect(() => { if (!drawing) return; let on = true; fetched(drawing).then(f => on && setGot([f]), e => on && setErr(String(e?.message ?? e))); return () => { on = false; }; }, [drawing]);
  if (drawing && !got) return <div style={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', gap: 16, justifyItems: 'center', padding: 24, background: 'var(--pj-bg, #0c0509)' }}><p role="status">{err || 'Getting the drawing…'}</p>{err && <Button onClick={onClose}>Back</Button>}</div>;
  return <div style={{ position: 'absolute', inset: 0, overflow: 'auto', background: 'var(--pj-bg, #0c0509)' }}>
    <div hidden={!!model} data-plans-room style={{ height: '100%' }}><ProjectReview start={start} files={got ?? undefined} explain={!!got} name={u?.displayName ?? 'You'} backTo="Build" onClose={onClose} onBuild={m => setModel(structuredClone(m))} onAskAria={(s, c, b, q) => askAria(getToken, s, c, b, q)} onWrite={async (t, h) => { await writeUp(t, h); onClose(); }} /></div>
    {model && <Suspense fallback={<p role="status" style={{ padding: 24 }}>Opening the model…</p>}><CadRoom initialModel={model} getToken={getToken} onClose={() => setModel(null)} /></Suspense>}
  </div>;
};
export default PlansRoom;
