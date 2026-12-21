// The Apex Career screen in the map menu's briefing panel: the series ladder and licences, the season's next round (your qualifying lap and
// grid slot), the championship table, team offers and past seasons. Logic lives in career.ts; this only draws it and calls back into the game.
import { Career, ME, circuitName, seriesName, type EntryCar } from './career';
import { SERIES, TEAM_BY_ID } from './series';

export interface CareerUiOpts {
  /** the career (a getter: a cloud load swaps the save) */
  career: () => Career;
  brief: HTMLElement;
  back: () => void;
  /** the player's active garage car, as a championship entry */
  car: () => EntryCar | null;
  credits: () => number;
  /** take an entry fee; false if the player can't afford it */
  spend: (credits: number, label: string) => boolean;
  /** start a drive at a circuit from the briefing panel */
  start: (circuit: string, btn: HTMLButtonElement) => void;
  /** the circuit's ideal-line lap (s), for the qualifying preview; null while its course isn't loaded */
  par: (circuit: string) => number | null;
  banner: (t: string, k?: 'ok' | 'bad' | 'gold' | '') => void;
  /** the story campaign card drawn above the career (The Long Road) */
  story?: () => string;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (t: number | null): string => (t == null || !isFinite(t) ? '—' : `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`);
const ACC = '#ff5d73';
const btn = (a: string, label: string, extra = '', primary = false): string =>
  `<button class="cx" data-a="${a}" ${extra} style="height:32px;padding:0 14px;border-radius:999px;border:1px solid ${primary ? 'transparent' : 'rgba(255,255,255,.22)'};background:${primary ? 'linear-gradient(135deg,#6B0099,#D40055)' : 'rgba(255,255,255,.06)'};color:#fff;font:600 11px Outfit,sans-serif;letter-spacing:.12em;cursor:pointer;white-space:nowrap">${label}</button>`;

export function createCareerPanel(o: CareerUiOpts): { open: () => void } {
  let c = o.career();
  function seasonHtml(): string {
    const se = c.season!, series = c.series(se.series)!, nr = c.nextRound()!;
    const par = o.par(nr.circuit), mine = c.bestLap(nr.circuit, se.carUid);
    const plan = par ? c.grid(par) : null, slot = plan ? plan.grid.indexOf(ME) + 1 : null;
    const team = se.team ? TEAM_BY_ID[se.team] : null;
    const st = c.standings();
    const rows = st.map((r) => `<tr style="${r.isMe ? 'color:#ffd166;font-weight:700' : ''}"><td style="padding:2px 6px 2px 0;opacity:.7">${r.pos}</td><td>${esc(r.name)}</td><td style="opacity:.6;font-size:10px">${esc(r.team)}</td><td style="text-align:right">${r.wins ? `${r.wins}W ` : ''}${r.points}</td></tr>`).join('');
    const lapNote = mine == null
      ? `<b style="color:#ffd166">No lap yet in this car:</b> you start from the back. Practise the circuit first; your best lap in this car is your qualifying lap.`
      : `Your qualifying lap: <b>${fmt(mine)}</b>${slot ? ` · <b style="color:#ffd166">P${slot}</b> on the grid` : ''}. Practise again to improve it.`;
    return `<div style="font:600 10px Outfit,sans-serif;letter-spacing:.24em;color:${series.color}">${esc(series.name.toUpperCase())} · SEASON ${se.no}</div>
      <div style="font:800 22px Outfit,sans-serif;margin:4px 0 0">Round ${nr.index + 1} of ${series.rounds.length}: ${esc(nr.name)}</div>
      <div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.7);margin:2px 0 8px">${nr.laps} lap${nr.laps > 1 ? 's' : ''} · 12 cars · ${team ? `driving for ${esc(team.name)} (${team.salary.toLocaleString()} cr a round)` : 'privateer'}</div>
      <div style="font:400 12px Inter,sans-serif;line-height:1.5;padding:9px 12px;border-radius:14px;background:rgba(255,255,255,.05);margin-bottom:8px">${lapNote}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">${btn('race', `RACE ROUND ${nr.index + 1}`, '', true)}${btn('practice', 'PRACTICE')}</div>
      <table style="width:100%;border-collapse:collapse;font:400 12px Inter,sans-serif">${rows}</table>
      <div style="margin-top:8px">${btn('retire', 'RETIRE FROM SEASON')}</div>`;
  }
  function ladderHtml(): string {
    const car = o.car();
    const con = c.save.contract;
    const rows = SERIES.map((s) => {
      const lic = c.hasLicence(s.id), open = c.unlocked(s.id), block = c.blocker(s.id, car);
      const fee = con?.series === s.id ? 0 : s.entry;
      let action = '';
      if (!open) action = `<span style="font:500 11px Inter,sans-serif;color:rgba(255,255,255,.45)">locked</span>`;
      else if (!lic) action = btn('licence', 'LICENCE TEST', `data-s="${s.id}"`);
      else if (!block) action = btn('enter', fee ? `ENTER · ${fee.toLocaleString()} CR` : 'ENTER · TEAM PAYS', `data-s="${s.id}"`, true);
      const note = !open ? block ?? '' : !lic ? `${s.licence.name}: a ${s.licence.medal} lap at ${circuitName(s.licence.circuit)}, ${s.licence.maxHits} contacts at most` : block ?? `${s.rounds.length} rounds · entry ${fee ? fee.toLocaleString() + ' cr' : 'paid by your team'} · winner ${s.prize[0].toLocaleString()} cr`;
      return `<div style="display:flex;align-items:center;gap:10px;margin:6px 0;padding:9px 14px;border-radius:16px;border:1px solid rgba(255,255,255,${open ? '.2' : '.08'});background:rgba(255,255,255,${open ? '.06' : '.02'})">
        <span style="width:8px;height:8px;border-radius:50%;background:${open ? s.color : '#555'}"></span>
        <div style="flex:1;min-width:0"><div style="font:700 14px Outfit,sans-serif">${esc(s.name)} <span style="font:600 10px Outfit,sans-serif;opacity:.6">PI ${s.minPi}–${s.maxPi}</span></div><div style="font:400 11px Inter,sans-serif;color:rgba(255,255,255,.6)">${esc(note)}</div></div>${action}</div>`;
    }).join('');
    const offers = c.save.offers.map((x, i) => { const t = TEAM_BY_ID[x.team]; return `<div style="display:flex;gap:10px;align-items:center;margin:5px 0;padding:8px 12px;border-radius:14px;border:1px solid ${t.color}66"><div style="flex:1"><b>${esc(t.name)}</b><div style="font:400 11px Inter,sans-serif;opacity:.7">${esc(seriesName(x.series))} · ${x.salary.toLocaleString()} cr a round · they want P${x.target} or better</div></div>${btn('sign', 'SIGN', `data-i="${i}"`)}</div>`; }).join('');
    const hist = c.save.history.slice(-4).reverse().map((h) => `<div style="font:400 11px Inter,sans-serif;opacity:.75">Season ${h.no}: ${esc(seriesName(h.series))}, P${h.pos} · ${h.points} pts · ${h.wins} win${h.wins === 1 ? '' : 's'}${h.pos === 1 ? ' · CHAMPION' : ''}</div>`).join('');
    return `<div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.7);margin-bottom:4px">Entry car: <b>${esc(car?.name ?? 'none')}</b>${car ? ` · PI ${Math.round(car.pi)}` : ''} · ${o.credits().toLocaleString()} cr${con ? ` · signed to <b>${esc(TEAM_BY_ID[con.team].name)}</b> for the ${esc(seriesName(con.series))}` : ''}</div>
      ${rows}
      ${offers ? `<div style="font:600 10px Outfit,sans-serif;letter-spacing:.22em;color:#ffd166;margin-top:10px">OFFERS FOR NEXT SEASON</div>${offers}` : ''}
      ${hist ? `<div style="font:600 10px Outfit,sans-serif;letter-spacing:.22em;opacity:.6;margin-top:10px">PAST SEASONS</div>${hist}` : ''}`;
  }
  function open(): void {
    c = o.career();
    o.brief.style.borderColor = ACC + '88';
    o.brief.style.maxHeight = '80vh'; o.brief.style.overflowY = 'auto';
    o.brief.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:${ACC};box-shadow:0 0 10px ${ACC}"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:${ACC}">APEX CAREER</span><span style="margin-left:auto;font:600 10px Outfit,sans-serif;letter-spacing:.18em;opacity:.6">REPUTATION ${c.save.rep}</span></div>
      ${o.story ? o.story() : ''}
      <div style="margin-top:6px">${c.season ? seasonHtml() : ladderHtml()}</div>
      <button id="briefBack" style="margin-top:10px;height:42px;padding:0 24px;background:rgba(255,255,255,.06);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:999px;font:600 12px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer">BACK</button>`;
    o.brief.style.display = 'block';
    o.brief.querySelectorAll<HTMLButtonElement>('.cx').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.a, sid = b.dataset.s ?? '';
        if (a === 'licence') { const arm = c.armLicence(sid); if (arm) { o.banner(`Licence test: set a ${c.series(sid)!.licence.medal} lap`, 'gold'); o.start(arm.circuit, b); } return; }
        if (a === 'enter') {
          const car = o.car(); if (!car) return;
          const se = c.series(sid)!, fee = c.save.contract?.series === sid ? 0 : se.entry;
          if (o.credits() < fee) { o.banner(`Entry is ${fee.toLocaleString()} cr`, 'bad'); return; }
          const r = c.enter(sid, car);
          if (!r.ok) { o.banner(r.reason ?? 'Cannot enter', 'bad'); return; }
          o.spend(r.fee, `${se.name} entry`);
          o.banner(`Entered the ${se.name}`, 'gold'); open(); return;
        }
        if (a === 'sign') { const k = c.sign(Number(b.dataset.i)); if (k) o.banner(`Signed for ${TEAM_BY_ID[k.team].name}`, 'gold'); open(); return; }
        if (a === 'retire') { if (b.dataset.sure) { c.retire(); o.banner('Retired from the season', ''); open(); } else { b.dataset.sure = '1'; b.textContent = 'TAP AGAIN TO RETIRE'; } return; }
        const nr = c.nextRound(); if (!nr) return;
        if (a === 'practice') { c.disarm(); o.start(nr.circuit, b); return; }
        if (a === 'race') {
          const se = c.season!, car = o.car();
          if (!car || car.uid !== se.carUid) { o.banner('Race in the car you entered the season with', 'bad'); return; }
          c.armRound(); o.start(nr.circuit, b);
        }
      };
    });
    (document.getElementById('briefBack') as HTMLElement).onclick = () => { o.brief.style.maxHeight = ''; o.brief.style.overflowY = ''; o.back(); };
  }
  return { open };
}
