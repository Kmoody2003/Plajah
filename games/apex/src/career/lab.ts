// career-lab.html: the Apex Career screen and the festival panel's discipline/season section, on fake saves (dev only).
import { Career, emptyCareer, ME } from './career';
import { createCareerPanel } from './careerUi';
import { FestTour, emptyTour } from '../garage/festTour';
import { tourHtml } from '../garage/festTourUi';
import { Story, emptyStory } from './story';
import { storyHtml } from './storyUi';

const car = { uid: 'car1', carId: 'continental', pi: 540, name: 'Meridian Continental 67' };
function scene(kind: string): Career {
  const c = new Career(emptyCareer());
  c.licenceRun('club', 92, 80, 1);
  if (kind === 'ladder') return c;
  c.enter('club', car);
  c.practiceLap('riverwalk_arts_short_course', 'car1', 80 * 1.12);
  c.practiceLap('civic_riverfront_circuit', 'car1', 80 * 1.16);
  const races = kind === 'season' ? 2 : 4;
  for (let i = 0; i < races && c.season; i++) { const p = c.grid(80, 6)!; const o = [...p.onTrack]; const me = o.indexOf(ME); o.splice(me, 1); o.splice(Math.min(i, o.length), 0, ME); c.recordRound(p, o); }
  return c;
}
function show(kind: string): void {
  const c = scene(kind);
  const t = new FestTour(emptyTour()), now = Date.now();
  const st = new Story(emptyStory(), () => undefined);
  const el = document.getElementById('career')!;
  const snap = () => ({ career: c.save, tour: t.save });
  createCareerPanel({ career: () => c, brief: el, back: () => undefined, car: () => car, credits: () => 18500, spend: () => true, start: () => undefined, par: () => 80, banner: (m) => console.log('[banner]', m), story: () => storyHtml(st, snap(), 'career') }).open();
  for (const e of [{ kind: 'race', circuit: 'harbor_district_circuit', pos: 1, field: 12 }, { kind: 'race', circuit: 'great_lakes_cliff_raceway', pos: 3, field: 12 }, { kind: 'show', channel: 'opus', key: 'a' }, { kind: 'stars', n: 4 }, { kind: 'site' }, { kind: 'km', km: 34 }] as const) for (let k = 0; k < 3; k++) t.feed(e as never, now);
  for (const o of st.check(snap())) console.log('[story] closed', o.chapter.title);
  if (kind !== 'ladder') st.note({ kind: 'round', series: 'club', order: [ME, 'rhys'] }, snap());
  document.getElementById('fest')!.innerHTML = `<div style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:#ff2d9a">CHORA FEST</div><div style="font:800 26px Outfit,sans-serif;margin:4px 0 2px">4,250 Fest Points</div><div style="opacity:.6;font-size:12px">(outpost list as today)</div>` + storyHtml(st, snap(), 'festival') + tourHtml(t, now, { open: false, why: 'Open every outpost', won: false });
}
document.querySelectorAll<HTMLButtonElement>('#ctl button').forEach((b) => { b.onclick = () => show(b.dataset.s!); });
show('season');
