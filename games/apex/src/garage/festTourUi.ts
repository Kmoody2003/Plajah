// The festival panel's long-arc section (logic in festTour.ts): six discipline bars, this week's season playlist, and the Finale.
import { DISCIPLINES, MAX_DISC_LEVEL, levelCredits, SEASON_PAY, type FestTour } from './festTour';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function tourHtml(t: FestTour, nowMs: number, finale: { open: boolean; why: string; won: boolean }): string {
  const se = t.season(nowMs), done = t.seasonDone(nowMs);
  const days = Math.max(0, Math.ceil((se.endsMs - nowMs) / 86400e3));
  const bars = DISCIPLINES.map((d) => {
    const p = t.progress(d.id), feat = d.id === se.featured;
    return `<div style="margin:5px 0" title="${esc(d.how)}"><div style="display:flex;font:600 11px Outfit,sans-serif;letter-spacing:.06em"><span style="flex:1">${esc(d.name)}${feat ? ' <span style="color:#ffd166">· FEATURED x1.5</span>' : ''}</span><span style="opacity:.75">LV ${p.level}${p.level < MAX_DISC_LEVEL ? ` · next ${levelCredits(p.level + 1).toLocaleString()} cr${p.level + 1 === 5 || p.level + 1 === 10 ? ' + car' : ''}` : ' · MAX'}</span></div>
      <div style="height:6px;border-radius:3px;background:rgba(255,255,255,.1);overflow:hidden;margin-top:3px"><div style="height:100%;width:${Math.round(p.frac * 100)}%;background:${d.color}"></div></div></div>`;
  }).join('');
  const ch = done.map((x) => `<div style="display:flex;gap:8px;align-items:center;font:400 11.5px Inter,sans-serif;margin:3px 0;opacity:${x.done ? 0.6 : 1}"><span style="width:14px;text-align:center;color:${x.done ? '#7bd88f' : 'rgba(255,255,255,.4)'}">${x.done ? '✓' : '○'}</span><span style="flex:1">${esc(x.c.id === 'featured' ? x.c.title.replace('the featured discipline', DISCIPLINES.find((d) => d.id === se.featured)!.name) : x.c.title)}</span><span style="opacity:.6">${x.c.target > 1 ? `${Math.floor(Math.min(x.v, x.c.target)).toLocaleString()}/${x.c.target.toLocaleString()}` : ''}</span></div>`).join('');
  const n = done.filter((x) => x.done).length;
  return `<div style="margin-top:12px;font:600 10px Outfit,sans-serif;letter-spacing:.24em;color:#ff2d9a">DISCIPLINES · LEVEL ${t.totalLevel()} OF 60</div>${bars}
    <div style="margin-top:12px;padding:10px 12px;border-radius:16px;border:1px solid rgba(255,209,102,.35);background:rgba(255,209,102,.06)">
      <div style="display:flex;font:700 14px Outfit,sans-serif"><span style="flex:1">${esc(se.name)} Season</span><span style="font:500 11px Inter,sans-serif;opacity:.7">${n}/6 · ends in ${days} day${days === 1 ? '' : 's'}</span></div>
      <div style="font:400 11px Inter,sans-serif;opacity:.7;margin:2px 0 6px">3 done: ${SEASON_PAY[1].toLocaleString()} cr · all 6: ${SEASON_PAY[2].toLocaleString()} cr and the season car. Same playlist for every player this week.</div>${ch}</div>
    <div style="display:flex;align-items:center;gap:10px;margin-top:10px;padding:9px 14px;border-radius:16px;border:1px solid rgba(255,45,154,${finale.open ? '.6' : '.15'})">
      <div style="flex:1"><div style="font:700 14px Outfit,sans-serif">Festival Finale</div><div style="font:400 11px Inter,sans-serif;opacity:.65">${finale.won ? 'Won. The festival is yours; race it again any time.' : `Superior Range Circuit, full field. ${esc(finale.why)}.`}</div></div>
      ${finale.open ? '<button class="fxt" data-a="finale" style="height:32px;padding:0 14px;border-radius:999px;border:1px solid #ff2d9a;background:rgba(255,45,154,.25);color:#fff;font:600 11px Outfit,sans-serif;letter-spacing:.12em;cursor:pointer">RACE THE FINALE</button>' : '<span style="font:500 11px Inter,sans-serif;color:rgba(255,255,255,.45)">locked</span>'}</div>`;
}
