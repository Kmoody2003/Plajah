// A signed document on paper: the text exactly as it was signed, the signatures, and how to check them. Pure.
import type { SignatureMark } from './signCore';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const SIGNED_CSS = `@page{margin:18mm 16mm}body{font:13px/1.5 system-ui,'Segoe UI',Arial,sans-serif;max-width:178mm;margin:0 auto}.text{white-space:pre-line;font-variant-numeric:tabular-nums}.marks{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:26px 0 18px}.mark{break-inside:avoid}.mark svg{display:block;height:20mm;width:66mm;border-bottom:1.5px solid #111}.typed{height:20mm;width:66mm;display:flex;align-items:flex-end;border-bottom:1.5px solid #111;font:italic 25px Georgia,serif}.soft{color:#555;font-size:11px;overflow-wrap:anywhere;break-inside:avoid}`;
export interface SignedPaper { text: string; title: string; docHash: string; finalHash?: string; origin: string; tz?: string; marks: Array<{ name: string; at?: number; mark?: SignatureMark; /** Confirmed with a fingerprint, face or Windows Hello. */ sealed?: boolean }> }
export function signedHtml(p: SignedPaper): string {
  const when = (ms: number) => new Date(ms).toLocaleString('en-US', { ...(p.tz ? { timeZone: p.tz } : {}), dateStyle: 'long', timeStyle: 'long' });
  const mark = (m?: SignatureMark) => (!m ? '<div class="typed"></div>' : m.method === 'drawn' ? `<svg viewBox="0 0 400 120" preserveAspectRatio="xMinYMax meet"><path d="${esc(m.data)}" fill="none" stroke="#111" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>` : `<div class="typed">${esc(m.data)}</div>`);
  return `<div class="text">${esc(p.text.replace(/\f/g, '\n'))}</div><div class="marks">${p.marks.map((m) => `<div class="mark">${mark(m.mark)}<b>${esc(m.name)}</b><br>${m.at ? `Signed electronically ${esc(when(m.at))}` : m.mark ? 'Signed electronically' : 'Not signed'}${m.sealed ? '<br>Confirmed on the signer’s own device' : ''}</div>`).join('')}</div>
<p class="soft">Signed with Tela Sign.${p.finalHash ? ` Anyone can check it at ${esc(p.origin)}/api/tela/sign/verify/${esc(p.finalHash)}` : ''}<br>Fingerprint of the text: ${esc(p.docHash)}</p>`;
}
