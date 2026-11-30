// Send lab: the real Send window (Manage links) and recipient page on an in-memory fake transfers
// API. No Firebase, no B2. Sample files (image, video, audio, PDF, CSV, text) are made in the
// browser so every previewer and player can be checked.
//   npx vite --config send-lab.vite.config.mjs -> http://127.0.0.1:3247/send-lab.html
// ?view=public shows the recipient page; ?view=manage (default) the Send window on Manage links.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import SendManager from '../../components/files/SendManager';
import { startSend } from '../../services/drive/activeSends';
import { TransferPreviewModal, canPreview, type PreviewFile } from '../../components/files/TransferFilePreview';

const MB = 1024 ** 2, GB = 1024 ** 3, DAY = 86_400_000;
const params = new URLSearchParams(location.search);
const now = Date.now();

// ── sample files made in the browser ──────────────────────────────────────────────────────
async function makeSamples(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 800;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 1200, 800);
  grad.addColorStop(0, '#2b1055'); grad.addColorStop(1, '#ff8a3d');
  g.fillStyle = grad; g.fillRect(0, 0, 1200, 800);
  g.fillStyle = '#fff'; g.font = 'bold 72px sans-serif'; g.fillText('Princess Astro Cats', 120, 420);
  out.image = URL.createObjectURL(await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png')));

  // 3 s video from the canvas
  try {
    const stream = (c as any).captureStream(30) as MediaStream;
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    rec.ondataavailable = e => chunks.push(e.data);
    const stopped = new Promise(r => (rec.onstop = r));
    rec.start();
    const t0 = performance.now();
    await new Promise<void>(res => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        g.fillStyle = `hsl(${(t * 120) % 360},70%,40%)`; g.fillRect(0, 0, 1200, 800);
        g.fillStyle = '#fff'; g.fillText(`Sunday service  ${t.toFixed(1)} s`, 120, 420);
        if (t < 3) requestAnimationFrame(tick); else res();
      };
      tick();
    });
    rec.stop(); await stopped;
    out.video = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
  } catch { out.video = ''; }

  // 2 s tone as WAV
  const sr = 22050, n = sr * 2, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((i / sr) * 2 * Math.PI * 440) * 8000 * Math.min(1, (n - i) / 2000), true);
  out.audio = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));

  // minimal 2-page PDF
  const pdf = (() => {
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 7 0 R >> >> >>',
      '', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>', '',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    const s1 = 'BT /F1 28 Tf 72 700 Td (Sermon notes - page 1) Tj ET';
    const s2 = 'BT /F1 28 Tf 72 700 Td (Page 2: Psalm 23) Tj ET';
    objs[3] = `<< /Length ${s1.length} >>\nstream\n${s1}\nendstream`;
    objs[5] = `<< /Length ${s2.length} >>\nstream\n${s2}\nendstream`;
    let body = '%PDF-1.4\n';
    const offs: number[] = [];
    objs.forEach((o, i) => { offs.push(body.length); body += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = body.length;
    body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
    body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return body;
  })();
  out.pdf = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
  out.csv = URL.createObjectURL(new Blob(['Item,Qty,Cost\nChairs,120,"$1,800"\nSound desk,1,"$2,400"\nLights,16,"$960"\n'], { type: 'text/csv' }));
  out.text = URL.createObjectURL(new Blob(['Order of service\n\n1. Welcome\n2. Worship set\n3. Sermon: "Light in the dark"\n4. Communion\n'], { type: 'text/plain' }));
  return out;
}

// ── fake server state ─────────────────────────────────────────────────────────────────────
type Row = any;
const files = (list: Array<[string, number, string, string]>) => list.map(([name, size, mime, sample], i) => ({ fileId: `f_${name.replace(/\W/g, '')}${i}`, name, size, mime, mode: size > 100 * MB ? 'multipart' : 'single', sample }));
const rows: Row[] = [
  { id: 'tr_resume01', title: 'Easter rehearsal footage', message: '', days: 30, totalBytes: 18.4 * GB, status: 'uploading', createdAt: now - 3 * 3600_000, expiresAt: now + 29 * DAY,
    maxDownloads: null, downloadCount: 0, passwordProtected: false, emailedTo: [], recipients: ['team@church.org'],
    files: files([['Cam A.mov', 12 * GB, 'video/quicktime', ''], ['Cam B.mov', 6.4 * GB, 'video/quicktime', '']]) },
  { id: 'tr_active01', title: 'Sunday service package', message: 'Everything for this week — video, slides and the order of service.', days: 7, totalBytes: 1.2 * GB, status: 'ready',
    createdAt: now - 26 * 3600_000, expiresAt: now + 5 * DAY, maxDownloads: 50, downloadCount: 7, lastDownloadAt: now - 40 * 60_000, passwordProtected: false,
    emailedTo: ['ana@example.com', 'ben@example.com'], recipients: [],
    files: files([['Sunday service.webm', 980 * MB, 'video/webm', 'video'], ['Sermon notes.pdf', 2.1 * MB, 'application/pdf', 'pdf'], ['Order of service.txt', 4 * 1024, 'text/plain', 'text'],
      ['Worship intro.wav', 48 * MB, 'audio/wav', 'audio'], ['Poster.png', 3.4 * MB, 'image/png', 'image'], ['Budget.csv', 2 * 1024, 'text/csv', 'csv'], ['Slides.pptx', 22 * MB, 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '']]) },
  { id: 'tr_locked01', title: 'Master mixes', message: '', days: 30, totalBytes: 640 * MB, status: 'ready', createdAt: now - 3 * DAY, expiresAt: now + 20 * DAY,
    maxDownloads: null, downloadCount: 2, passwordProtected: true, emailedTo: ['label@example.com'], recipients: [],
    files: files([['Aurora master.wav', 320 * MB, 'audio/wav', 'audio'], ['Polar night master.wav', 320 * MB, 'audio/wav', 'audio']]) },
  { id: 'tr_expired01', title: '', message: '', days: 7, totalBytes: 12 * MB, status: 'ready', createdAt: now - 10 * DAY, expiresAt: now - 3 * DAY,
    maxDownloads: null, downloadCount: 14, passwordProtected: false, emailedTo: [], recipients: [], files: files([['Flyer final.png', 12 * MB, 'image/png', 'image']]) },
];

function fakeApi(samples: Record<string, string>) {
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  const find = (id: string) => rows.find(r => r.id === id);
  return {
    async listMine() {
      await wait(200);
      return { transfers: rows.map(r => ({ ...r, files: r.files.map(({ sample, ...f }: any) => f) })),
        allowance: { plan: 'free', staff: false, usedBytes: 83 * GB, limitBytes: 100 * GB, hard: true, emailsUsed: 12, emailsLimit: 100, maxEmailRecipients: 10, adSupported: true, resetsAt: Date.UTC(2026, 11, 1) } };
    },
    async revoke(id: string) { await wait(150); rows.splice(rows.findIndex(r => r.id === id), 1); return { revoked: true }; },
    async progress(id: string) {
      await wait(350);
      const r = find(id);
      const partSize = 64 * MB;
      return { transferId: id, title: r.title, createdAt: r.createdAt, expiresAt: r.expiresAt, totalBytes: r.totalBytes, doneBytes: 12 * GB + 2.1 * GB,
        files: r.files.map((f: any, i: number) => {
          const parts = Math.ceil(f.size / partSize), doneParts = i === 0 ? parts : Math.floor(parts * 0.33);
          return { ...f, partSize, parts, done: Object.fromEntries(Array.from({ length: doneParts }, (_, k) => [k + 1, `"e${k}"`])), doneBytes: Math.min(f.size, doneParts * partSize) };
        }) };
    },
    async fileLink(id: string, fileId: string) {
      await wait(150);
      const f = find(id)?.files.find((x: any) => x.fileId === fileId);
      if (!f?.sample || !samples[f.sample]) throw new Error('No sample for this file in the lab.');
      return { url: samples[f.sample], expiresAt: now + 600_000 };
    },
    async resume(id: string, picked: File[], cb: any) {
      const r = find(id);
      const total = r.totalBytes;
      let sent = 14.1 * GB;
      cb.onProgress?.(2, 'Checking what already arrived…');
      await wait(500);
      while (sent < total) {
        if (cb.signal?.aborted) throw new Error('Send cancelled.');
        await wait(250);
        sent = Math.min(total, sent + 95 * MB);
        cb.onStats?.({ sentBytes: sent, totalBytes: total, bytesPerSec: 380 * MB, etaSec: (total - sent) / (380 * MB), filesDone: sent > 12 * GB ? 1 : 0, filesTotal: 2, active: 8, waitingForNetwork: false });
        cb.onProgress?.(5 + Math.round((sent / total) * 90), 'Sending…');
      }
      r.status = 'ready';
      return { transferId: id, shareUrl: `${location.origin}/?view=transfer&id=${id}`, expiresAt: r.expiresAt, skippedBytes: 14.1 * GB };
    },
  };
}

/** A live upload in the "Sending now" list. */
function simulateSend() {
  const total = 4.6 * GB;
  startSend({ title: 'Choir recording (multitrack)', fileCount: 12, totalBytes: total }, async cb => {
    cb.onTransferId('tr_live01');
    let sent = 0;
    const t0 = performance.now();
    while (sent < total) {
      if (cb.signal.aborted) throw new Error('Send cancelled.');
      await new Promise(r => setTimeout(r, 250));
      sent = Math.min(total, sent + 60 * MB);
      const rate = sent / ((performance.now() - t0) / 1000);
      cb.onStats({ sentBytes: sent, totalBytes: total, bytesPerSec: rate, etaSec: (total - sent) / rate, filesDone: Math.floor((sent / total) * 12), filesTotal: 12, active: 8, waitingForNetwork: false });
      cb.onProgress(5 + Math.round((sent / total) * 90), 'Sending…');
    }
    return { transferId: 'tr_live01', shareUrl: `${location.origin}/?view=transfer&id=tr_live01` };
  });
}

const App: React.FC = () => {
  const [samples, setSamples] = useState<Record<string, string> | null>(null);
  useEffect(() => { makeSamples().then(setSamples); }, []);
  useEffect(() => { if (samples && params.get('live') !== '0') simulateSend(); }, [samples]);
  if (!samples) return <div className="p-8 text-white/70 bg-[#07080d] min-h-screen">Making sample files…</div>;
  const api = fakeApi(samples) as any;
  (window as any).__send = { rows, samples };

  if (params.get('view') === 'viewer') {
    const r = rows.find(x => x.id === 'tr_active01');
    const list: PreviewFile[] = r.files.filter((f: any) => canPreview(f.name, f.mime));
    return (
      <TransferPreviewModal files={list} startId={params.get('file') || list[0].fileId}
        getUrl={async f => (await api.fileLink('tr_active01', f.fileId)).url} onDownload={() => {}} onClose={() => {}} />
    );
  }
  return (
    <div className="min-h-screen bg-[#07080d] text-white flex items-start justify-center p-4">
      <div className="w-full max-w-3xl rounded-3xl border border-white/15 bg-[#10121b] shadow-2xl p-5">
        <h2 className="text-sm font-bold mb-3">Plajah Send · Manage links (lab)</h2>
        <SendManager api={api} />
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);
