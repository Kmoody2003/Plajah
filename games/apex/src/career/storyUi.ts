// The Long Road card: drawn at the top of both the Career panel and the Chora Fest panel, so each half shows what the other half owes the
// chapter. `here` marks which panel it sits in: that side's goal is listed first.
import { CHAPTERS, type Side, type Snap, type Story } from './story';
import { TEAM_BY_ID } from './series';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const SIDE: Record<Side, { label: string; color: string }> = { career: { label: 'CAREER', color: '#ff5d73' }, festival: { label: 'CHORA FEST', color: '#ff2d9a' } };

export function storyHtml(st: Story, snap: Omit<Snap, 'story'>, here: Side): string {
  const n = CHAPTERS.length;
  const dots = CHAPTERS.map((_, i) => `<span style="flex:1;height:4px;border-radius:2px;background:${i < st.save.done ? '#ffd166' : i === st.save.done ? 'rgba(255,209,102,.45)' : 'rgba(255,255,255,.12)'}"></span>`).join('');
  const head = `<div style="display:flex;align-items:center;gap:8px;font:600 10px Outfit,sans-serif;letter-spacing:.24em;color:#ffd166"><span style="flex:1">THE LONG ROAD · STORY</span><span style="opacity:.7">${Math.min(st.save.done + 1, n)} / ${n}</span></div><div style="display:flex;gap:3px;margin:5px 0 8px">${dots}</div>`;
  const wrap = (inner: string): string => `<div style="margin:6px 0 10px;padding:11px 13px;border-radius:16px;border:1px solid rgba(255,209,102,.35);background:linear-gradient(135deg,rgba(255,209,102,.08),rgba(255,45,154,.05))">${head}${inner}</div>`;
  const ch = st.chapter;
  if (!ch) {
    const last = CHAPTERS[n - 1];
    return wrap(`<div style="font:800 17px Outfit,sans-serif">The road is yours</div><div style="font:400 12px Inter,sans-serif;line-height:1.5;opacity:.8;margin-top:4px">${esc(last.close)}</div><div style="font:400 11px Inter,sans-serif;opacity:.6;margin-top:6px">Keep racing: every championship and every festival season is still there.</div>`);
  }
  const goals = st.goals(snap).sort((a, b) => (a.goal.side === here ? -1 : 0) - (b.goal.side === here ? -1 : 0));
  const rows = goals.map((g) => {
    const sd = SIDE[g.goal.side];
    const prog = g.need > 1 ? `<span style="opacity:.6">${Math.min(g.have, g.need)}/${g.need}</span>` : '';
    return `<div style="display:flex;gap:8px;align-items:center;margin:4px 0;font:400 12px Inter,sans-serif;opacity:${g.met ? 0.6 : 1}">
      <span style="width:14px;text-align:center;color:${g.met ? '#7bd88f' : 'rgba(255,255,255,.4)'}">${g.met ? '✓' : '○'}</span>
      <span style="font:700 9px Outfit,sans-serif;letter-spacing:.14em;color:${sd.color};min-width:72px">${sd.label}</span>
      <span style="flex:1">${esc(g.goal.text)}</span>${prog}</div>`;
  }).join('');
  const r = ch.reward, t = r.offer ? TEAM_BY_ID[r.offer.team] : null;
  const pay = [r.credits ? `${r.credits.toLocaleString()} cr` : '', r.fp ? `${r.fp.toLocaleString()} Fest Points` : '', t ? `an offer from ${t.name}` : ''].filter(Boolean).join(' · ');
  return wrap(`<div style="font:800 17px Outfit,sans-serif">Chapter ${st.save.done + 1}: ${esc(ch.title)}</div>
    <div style="font:500 11px Inter,sans-serif;opacity:.6;margin:1px 0 5px">${esc(ch.place)} · ${esc(ch.who)}</div>
    <div style="font:400 12px Inter,sans-serif;line-height:1.5;opacity:.85;margin-bottom:6px">${esc(ch.open)}</div>
    ${rows}
    <div style="font:400 11px Inter,sans-serif;opacity:.6;margin-top:6px">Both goals close the chapter: ${esc(pay)}.</div>`);
}
