// The course film: aerial, medium and tight shots of the course, photographed in this game beforehand (tools/film/courseFilm.mjs) and played back while the race
// is built. Nothing in it needs the game: the browser plays the pictures and makes the cuts itself, so the show runs smoothly however busy the game thread is.
// Each race gets its own edit, by one of the show's directors.

export type ShotSize = 'wide' | 'medium' | 'tight';
export interface FilmShot { name: string; size: ShotSize; sec: number; file: string }
export interface FilmReel { tod: string; shots: FilmShot[] }
/** one shot in the edit: from `from` seconds into its file, on screen from `at` to `at + hold` */
export interface FilmCut { shot: FilmShot; from: number; at: number; hold: number }

/** played before its cut, so the picture is already moving when it comes on */
export const PRE_ROLL = 1.2;
/** the film is never shorter than this */
export const FILM_MIN = 10;

interface Director { id: string; open: ShotSize[]; then: ShotSize[]; hold: [number, number] }
/** the director council: how each opens, the rhythm of sizes after that, and how long they stay on a picture */
export const DIRECTORS: Director[] = [
  { id: 'classical', open: ['wide'], then: ['medium', 'tight', 'wide'], hold: [6, 8] },            // the place, the road, the detail
  { id: 'minimal', open: ['wide'], then: ['wide', 'medium'], hold: [9.5, 11] },                    // few pictures, each held
  { id: 'rebel', open: ['tight'], then: ['medium', 'tight', 'wide'], hold: [3.6, 5] },             // on the asphalt first, the city after
  { id: 'futurist', open: ['medium'], then: ['medium', 'wide', 'tight'], hold: [5, 6.5] },         // always travelling
  { id: 'baroque', open: ['tight'], then: ['wide', 'medium', 'wide'], hold: [6.5, 9] },            // a detail, then the reveal
];

/** this race's edit: another director and another first picture than last time, no picture twice until all have been seen, never two of a size in a row if it can be helped */
export function editFilm(reel: FilmReel, random: () => number, last: { director?: string; first?: string } = {}, total = 60): { director: string; cuts: FilmCut[] } {
  const pick = <T,>(a: T[]): T => a[Math.min(a.length - 1, Math.floor(random() * a.length))];
  const d = pick(DIRECTORS.filter((x) => x.id !== last.director)), cuts: FilmCut[] = []; let left = reel.shots.slice(), at = 0, prev: FilmShot | null = null;
  while (at < total && reel.shots.length) {
    if (!left.length) left = reel.shots.filter((s) => s !== prev || reel.shots.length === 1);
    const want = cuts.length ? d.then[(cuts.length - 1) % d.then.length] : pick(d.open);
    let pool = left.filter((s) => s.size === want); if (!cuts.length && pool.some((s) => s.name !== last.first)) pool = pool.filter((s) => s.name !== last.first);
    if (!pool.length) pool = left.filter((s) => s.size !== prev?.size); if (!pool.length) pool = left;
    const shot = pick(pool), hold = Math.min(shot.sec - PRE_ROLL - 0.4, d.hold[0] + (d.hold[1] - d.hold[0]) * random()), spare = Math.max(0, shot.sec - PRE_ROLL - hold - 0.3);
    cuts.push({ shot, from: PRE_ROLL + spare * random(), at, hold }); at += hold; prev = shot; left = left.filter((s) => s !== shot);
  }
  return { director: d.id, cuts };
}

const KEY = 'apex.film.last', BASE = 'https://plajahgames.b-cdn.net/games/apex/broadcast/film/v1/';   // our games bucket (scripts/games/uploadCourseFilms.ts): browsers keep a clip for a year, so a reshoot gets a new v-folder
const reels = new Map<string, Promise<FilmReel | null>>();
/** the course's reel, or null where none has been filmed (or this browser cannot play it) */
export function filmReel(id: string): Promise<FilmReel | null> {
  let p = reels.get(id);
  if (!p) reels.set(id, p = (async () => {
    if (!document.createElement('video').canPlayType('video/mp4; codecs="av01.0.09M.10"')) return null;
    const r = await fetch(`${BASE}${id}/film.json`); if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) return null;
    const j = await r.json() as FilmReel; return j.shots?.length ? j : null;
  })().catch(() => { reels.delete(id); return null; }));                 // no connection just now: asked again next time
  return p;
}

interface Roll { cut: FilmCut; v: HTMLVideoElement; started: boolean }
export class CourseFilm {
  private readonly root = document.createElement('div');
  private rolls: Roll[] = [];
  private cuts: FilmCut[] = [];
  private from = 0;
  private timer = 0;
  private gone = false;
  readonly director: string;
  playing = false;
  constructor(readonly id: string, reel: FilmReel) {
    this.root.setAttribute('data-testid', 'course-film'); this.root.style.cssText = 'position:fixed;inset:0;z-index:38;background:#05070c;overflow:hidden;visibility:hidden';
    document.body.appendChild(this.root);
    let last: { director?: string; first?: string } = {}; try { last = (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, typeof last>)[id] ?? {}; } catch { /* storage blocked */ }
    const e = editFilm(reel, Math.random, last); this.cuts = e.cuts; this.director = e.director; this.tod = reel.tod; this.load(0); this.load(1);
  }
  /** the light the course was filmed in */
  readonly tod: string;
  private load(i: number): void {
    const cut = this.cuts[i]; if (!cut || this.rolls[i]) return;
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.disablePictureInPicture = true;
    v.style.cssText = `position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:${i ? 0 : 1};z-index:${i};will-change:opacity`;
    v.src = `${BASE}${this.id}/${cut.shot.file}`; v.currentTime = Math.max(0, cut.from - (i ? PRE_ROLL : 0)); this.root.appendChild(v); this.rolls[i] = { cut, v, started: false };
  }
  private sign: { box: HTMLElement; bar: HTMLElement; label: HTMLElement; count: HTMLElement } | null = null;
  private done = 0;
  /** how far the race behind the film is: a line in the black bar under the picture (the broadcast's bars and captions lie over the film, so it lies over them) and what is being made now. It only ever moves forward, and the browser's
   *  compositor eases it, so it keeps moving however busy the game thread is */
  progress(share: number, label: string, count = ''): void {
    if (this.gone) return;
    if (!this.sign) {
      const box = document.createElement('div'); box.setAttribute('role', 'progressbar'); box.setAttribute('aria-label', 'Loading the race'); box.setAttribute('data-testid', 'film-loading');
      box.style.cssText = 'position:fixed;inset:auto 0 0 0;z-index:41;pointer-events:none;padding:0 3vw 14px;font:700 13px Outfit,Inter,sans-serif;color:#fff;letter-spacing:.04em';
      box.innerHTML = `<style>@keyframes cfSpin{to{transform:rotate(360deg)}}@keyframes cfRun{from{transform:translate3d(-100%,0,0)}to{transform:translate3d(500%,0,0)}}</style>
<div style="display:flex;align-items:center;justify-content:flex-end;gap:10px;margin-bottom:9px;text-shadow:0 1px 3px #000"><span style="width:14px;height:14px;border-radius:50%;border:2px solid rgba(255,255,255,.28);border-top-color:#ffb45e;will-change:transform;animation:cfSpin .9s linear infinite"></span><span data-l></span><span data-c style="color:#ffb45e;font-variant-numeric:tabular-nums"></span></div>
<div style="position:relative;height:4px;border-radius:2px;overflow:hidden;background:rgba(255,255,255,.2)"><div data-b style="position:absolute;inset:0;background:linear-gradient(90deg,#ff8c00,#ffb45e);transform-origin:0 50%;transform:scaleX(0);will-change:transform;transition:transform 1.4s cubic-bezier(.2,0,0,1)"></div><div style="position:absolute;top:0;bottom:0;left:0;width:20%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.75),transparent);will-change:transform;animation:cfRun 1.9s linear infinite"></div></div>`;
      document.body.appendChild(box); box.style.visibility = this.playing ? 'visible' : 'hidden'; this.sign = { box, bar: box.querySelector('[data-b]')!, label: box.querySelector('[data-l]')!, count: box.querySelector('[data-c]')! };
    }
    this.done = Math.max(this.done, Math.min(1, share)); this.sign.bar.style.transform = `scaleX(${this.done.toFixed(3)})`; this.sign.bar.closest('[role]')!.setAttribute('aria-valuenow', String(Math.round(this.done * 100)));
    if (this.sign.label.textContent !== label) this.sign.label.textContent = label; if (this.sign.count.textContent !== count) this.sign.count.textContent = count;
  }
  /** the first picture can play now, and the second is on its way */
  get ready(): boolean { return (this.rolls[0]?.v.readyState ?? 0) >= 3; }
  /** the picture in front right now */
  get front(): HTMLVideoElement | null { for (let i = this.rolls.length - 1; i >= 0; i--) { const r = this.rolls[i]; if (r?.v.isConnected && +getComputedStyle(r.v).opacity > 0.5) return r.v; } return null; }
  get seconds(): number { return this.playing ? (performance.now() - this.from) / 1000 : 0; }
  start(): void {
    if (this.playing || this.gone) return; this.playing = true; this.from = performance.now(); this.root.style.visibility = 'visible'; if (this.sign) this.sign.box.style.visibility = 'visible'; void this.rolls[0].v.play().catch(() => undefined); this.rolls[0].started = true;
    try { const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>; all[this.id] = { director: this.director, first: this.cuts[0].shot.name }; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
    this.timer = window.setInterval(() => this.roll(), 120);
  }
  /** start the next picture a moment before its cut and leave the cut itself to the browser: a busy game thread cannot delay it */
  private roll(): void {
    const t = this.seconds;
    for (let i = 1; i < this.cuts.length; i++) {
      const c = this.cuts[i], r = this.rolls[i]; if (t < c.at - 6) break; if (!r) { this.load(i); continue; } if (r.started || t < c.at - PRE_ROLL) continue;
      if (r.v.readyState < 3) break;                                                             // not here yet: the picture before it stays on
      r.started = true; void r.v.play().catch(() => undefined);
      r.v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 40, delay: Math.max(0, (c.at - t) * 1000), fill: 'both' }).onfinish = () => { for (let k = 0; k < i; k++) this.free(k); }; if (i > 1) setTimeout(() => { for (let k = 0; k < i - 1; k++) this.free(k); }, 1500);
    }
  }
  private free(k: number): void { const v = this.rolls[k]?.v; if (!v?.isConnected) return; v.pause(); v.removeAttribute('src'); v.load(); v.remove(); }
  /** pictures shown and lost so far, for the timing lab */
  stats(): { director: string; shown: number; lost: number; cuts: string[] } { let shown = 0, lost = 0; for (const r of this.rolls) { const q = r?.v.isConnected ? r.v.getVideoPlaybackQuality() : null; if (q) { shown += q.totalVideoFrames; lost += q.droppedVideoFrames; } } return { director: this.director, shown, lost, cuts: this.cuts.map((c) => `${c.shot.name} ${c.at.toFixed(1)}+${c.hold.toFixed(1)}`) }; }
  /** cut to the live picture, which has just been drawn underneath */
  lift(): void { if (this.gone) return; this.sign?.box.remove(); this.gone = true; this.playing = false; clearInterval(this.timer); this.root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).onfinish = () => this.clear(); setTimeout(() => this.clear(), 600); }        // in a headset's session the page does not animate, so that end never comes: the film stayed, and hung as a black wall before every pause menu and replay
  drop(): void { this.gone = true; this.playing = false; clearInterval(this.timer); this.clear(); }
  private clear(): void { this.sign?.box.remove(); this.rolls.forEach((_, i) => this.free(i)); this.root.remove(); }
}
