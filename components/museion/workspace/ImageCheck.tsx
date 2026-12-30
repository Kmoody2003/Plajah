// Looks for the same picture, or a piece of one, used more than once. Everything stays on this device.
import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../ui';
import { TURNS, type Box, type Match, type Pic } from '../../../services/museion/imageCheck';
import { Badge, Problem } from '../research/parts';

interface Shown { name: string; url: string; pic: Pic }
const SIDE = 640, MAX = 40;
async function open(name: string, b: Blob): Promise<Shown> {
  const img = await createImageBitmap(b).catch(() => { throw new Error(`${name} is not a picture this browser can open. Save it as PNG or JPEG.`); }), k = Math.min(1, SIDE / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k)), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h); img.close(); const d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h); for (let i = 0; i < g.length; i++) g[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
  return { name, url: c.toDataURL('image/jpeg', 0.85), pic: { name, w, h, g } };
}
const Side: React.FC<{ s: Shown; boxes: Box[] }> = ({ s, boxes }) => <figure style={{ margin: 0, flex: '1 1 220px', minWidth: 0 }}><div style={{ position: 'relative' }}><img src={s.url} alt={s.name} style={{ width: '100%', display: 'block', borderRadius: 8 }} />{boxes.map((b, i) => <span key={i} aria-hidden style={{ position: 'absolute', left: `${(b.x / s.pic.w) * 100}%`, top: `${(b.y / s.pic.h) * 100}%`, width: `${(b.w / s.pic.w) * 100}%`, height: `${(b.h / s.pic.h) * 100}%`, outline: '3px solid #FFD400', boxShadow: '0 0 0 5px #000', borderRadius: 2 }} />)}</div><figcaption className="mu-dim" style={{ fontSize: 14, marginTop: 6, overflowWrap: 'anywhere' }}>{s.name}</figcaption></figure>;

export const ImageCheck: React.FC<{ start?: File[]; onLog?: (text: string) => Promise<unknown> }> = ({ start, onLog }) => {
  const [pics, setPics] = useState<Shown[]>([]), [found, setFound] = useState<{ matches: Match[]; plain: number[] } | null>(null), [say, setSay] = useState(''), [err, setErr] = useState(''), [logged, setLogged] = useState(false), pick = useRef<HTMLInputElement>(null), w = useRef<Worker>(undefined);
  useEffect(() => () => w.current?.terminate(), []);
  const read = async (files: File[]) => {
    if (!files.length) return; setErr(''); setFound(null); setLogged(false); w.current?.terminate(); setSay('Opening your pictures…'); const got: Shown[] = []; let more = 0;
    try { for (const f of files) {
      if (got.length >= MAX) { more++; continue; }
      if (/\.pdf$/i.test(f.name)) { const { loadPdfjs } = await import('../../../services/tela/pdf/client'), pdf = await (await loadPdfjs()).getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise; for (let n = 1; n <= pdf.numPages; n++) { if (got.length >= MAX) { more++; continue; } const page = await pdf.getPage(n), v = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 1400 / Math.max(v.width, v.height) }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp } as any).promise; got.push(await open(`${f.name}, page ${n}`, await new Promise<Blob>(z => c.toBlob(b => z(b!))))); setSay(`Reading page ${n} of ${pdf.numPages}…`); } }
      else got.push(await open(f.name, f)); }
      setPics(got); setSay('Comparing…'); const work = (w.current = new Worker(new URL('../../../services/museion/imageCheck.worker.ts', import.meta.url), { type: 'module' }));
      work.onmessage = e => { if (e.data.done) { setFound(e.data.done); setSay(more ? `Only the first ${MAX} pictures were compared. ${more} were left out.` : ''); work.terminate(); } else setSay(`Comparing, ${e.data.n} of ${e.data.of}…`); }; work.onerror = () => { setErr('The comparison stopped. Try fewer pictures at a time.'); setSay(''); work.terminate(); }; work.postMessage(got.map(x => x.pic));
    } catch (e: any) { setErr(e.message); setSay(''); }
  };
  useEffect(() => { if (start?.length) void read(start); }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const what = (m: Match) => `${m.a === m.b ? 'The same patch appears twice in this picture' : m.whole ? 'These look like the same picture' : 'Part of one appears in the other'}${m.turn ? `, ${TURNS[m.turn]}` : ''}`;
  return <div style={{ marginTop: 10 }}><p className="mu-dim" style={{ maxWidth: '66ch', marginBottom: 12 }}>Choose your figures or a PDF. This compares every picture with every other, and with itself, even if a copy was turned, mirrored or brightened. It misses copies that were resized or tilted. Your pictures stay on this device.</p>
    <input ref={pick} type="file" hidden multiple accept="image/*,.pdf" onChange={e => { void read([...(e.target.files ?? [])]); e.target.value = ''; }} /><Button onClick={() => pick.current?.click()}>Choose pictures</Button><p role="status" className="mu-dim" style={{ marginTop: 8 }}>{say}</p><Problem>{err}</Problem>
    {found && <div>{found.matches.length === 0 ? <Badge tone="good">No repeats found in {pics.length} {pics.length === 1 ? 'picture' : 'pictures'}</Badge> : <><Badge tone="warn">{found.matches.length} {found.matches.length === 1 ? 'thing' : 'things'} to look at</Badge><p className="mu-dim" style={{ margin: '8px 0', maxWidth: '66ch' }}>A repeat can be right: a shared control, a zoomed panel, a logo. Look at each one, and say so in the caption when it is on purpose.</p></>}
      {found.plain.length > 0 && <p className="mu-dim" style={{ marginTop: 8 }}>Too plain to compare: {found.plain.map(i => pics[i].name).join(', ')}.</p>}
      {found.matches.slice(0, 30).map((m, i) => <div key={i} className="mu-box" style={{ marginTop: 14 }}><b>{what(m)}</b><div className="mu-row" style={{ alignItems: 'flex-start', gap: 16, marginTop: 10 }}>{m.a === m.b ? <Side s={pics[m.a]} boxes={[m.at, m.to]} /> : <><Side s={pics[m.a]} boxes={[m.at]} /><Side s={pics[m.b]} boxes={[m.to]} /></>}</div></div>)}
      {onLog && <div style={{ marginTop: 14 }}>{logged ? <span role="status">Added to the lab log.</span> : <Button onClick={() => onLog(`Checked ${pics.length} pictures for repeats. ${found.matches.length ? found.matches.slice(0, 20).map(m => `${what(m)}: ${pics[m.a].name}${m.a === m.b ? '' : ` and ${pics[m.b].name}`}.`).join('\n') : 'None found.'}`.slice(0, 3900)).then(() => setLogged(true), e => setErr(e.message))}>Note this in the lab log</Button>}</div>}</div>}
  </div>;
};
