// The cards away from the table: lessons and challenges, the locker, and the panel that says what a lesson wants while you play it. What is true about them is in school.ts and services/gamerNet/cosmetics/pool.ts.
import { POOL_ITEMS, POOL_KINDS, poolAsk, poolOwned, poolStars, poolToward, poolWorn, type PoolItem, type PoolKind, type PoolProgress } from '../../../services/gamerNet/cosmetics/pool';
import { swatch } from '../../../services/gamerNet/cosmetics/poolSwatch';
import { CHALLENGES, LESSONS, lessonOf, type Stars, type Task } from './school';
import { btn, type MatchUi } from './match';

export const starRow = (n: number, of = 3): string => `<span class="stars" role="img" aria-label="${n} of ${of} stars">${'★'.repeat(n)}<i>${'★'.repeat(of - n)}</i></span>`;
export const nextLesson = (p: PoolProgress): string | null => LESSONS.find((l) => !p.lessons.includes(l.id))?.tasks[0].id ?? null;
/** What follows a task: the rest of its lesson, the next lesson, or the next challenge. */
export function after(id: string): Task | null { const l = lessonOf(id); if (l) { const i = l.tasks.findIndex((t) => t.id === id); return l.tasks[i + 1] ?? LESSONS[LESSONS.indexOf(l) + 1]?.tasks[0] ?? null; } return CHALLENGES[CHALLENGES.findIndex((t) => t.id === id) + 1] ?? null; }

let tab: 'lessons' | 'challenges' = 'lessons';
/** Choose a lesson or a challenge. */
export function learn(ui: MatchUi, p: PoolProgress, go: (id: string) => void, back: () => void, open?: 'lessons' | 'challenges'): void {
  if (open) tab = open; const on = (v: boolean): string => `aria-pressed="${v}"`, first = nextLesson(p);
  const list = tab === 'lessons' ? LESSONS.map((l) => { const done = p.lessons.includes(l.id); return `<button data-k="go:${l.tasks[0].id}"${l.tasks[0].id === first ? ' class="next"' : ''}><span><b>${l.title}</b><small>${l.about}</small></span><em>${done ? '<span class="tick" aria-label="Done">✓</span>' : l.tasks[0].id === first ? 'Start' : ''}</em></button>`; }) : CHALLENGES.map((t) => `<button data-k="go:${t.id}"><span><b>${t.title}</b><small>${t.goal}</small></span><em>${starRow(p.stars[t.id] ?? 0)}</em></button>`);
  ui.show(`<header><h2 id="cardT">Learn and practise</h2>${btn('Back', 'back')}</header><div class="row tabs">${`<button class="pill" data-k="tab:lessons" ${on(tab === 'lessons')}>Lessons ${p.lessons.length}/${LESSONS.length}</button><button class="pill" data-k="tab:challenges" ${on(tab === 'challenges')}>Challenges ${poolStars(p)}/${CHALLENGES.length * 3} ★</button>`}</div><div class="tasks">${list.join('')}</div>`, (k) => { const [a, b] = k.split(/:(.*)/s); if (a === 'back') back(); else if (a === 'tab') { tab = b as typeof tab; learn(ui, p, go, back); } else if (a === 'go') { ui.close(); go(b); } }, 'big');
  if (tab === 'lessons') document.querySelector<HTMLElement>('.tasks .next')?.focus({ preventScroll: true });
}

let shelf: PoolKind = 'cue';
/** The locker: put on what you have, see what the rest asks for. */
export function locker(ui: MatchUi, now: () => PoolProgress, wear: (i: PoolItem) => void, back: () => void, seen: (k: PoolKind) => void, open?: PoolKind): void {
  if (open) shelf = open; const p = now(), worn = poolWorn(p), have = POOL_ITEMS.filter((i) => poolOwned(i, p)).length; seen(shelf);
  ui.show(`<header><h2 id="cardT">Locker</h2>${btn('Back', 'back')}</header><p class="small">${have} of ${POOL_ITEMS.length} earned. These are looks only: nothing here changes how the balls roll.</p><div class="row tabs">${POOL_KINDS.map(([k, n]) => `<button class="pill" data-k="shelf:${k}" aria-pressed="${k === shelf}">${n}</button>`).join('')}</div><div class="shelf">${POOL_ITEMS.filter((i) => i.kind === shelf).map((i) => { const mine = poolOwned(i, p), [a, b] = poolToward(i.need, p); return `<button data-k="wear:${i.id}" aria-pressed="${worn[shelf].id === i.id}"${mine ? '' : ' aria-disabled="true" class="locked"'}>${swatch(i)}<b>${i.name}</b><small>${mine ? i.about : `${poolAsk(i.need)}${b > 1 ? ` (${Math.min(a, b)} of ${b})` : ''}`}</small></button>`; }).join('')}</div>`, (k) => {
    const [a, b] = k.split(':'); if (a === 'back') { back(); return; } if (a === 'shelf') shelf = b as PoolKind; if (a === 'wear') { const i = POOL_ITEMS.find((q) => q.kind === shelf && q.id === b)!; if (!poolOwned(i, p)) return; wear(i); } locker(ui, now, wear, back, seen); document.querySelector<HTMLElement>(`.card [data-k="${k}"]`)?.focus({ preventScroll: true });
  }, 'big peek');
}
/** What was just earned. */
export const earned = (got: PoolItem[]): string => (got.length ? `<div class="earned"><b>New in your locker</b>${got.map((i) => `<div>${swatch(i)}<span>${i.name}</span></div>`).join('')}</div>` : '');

/** The panel at the top while a lesson or a challenge is on the table. */
export class DrillPanel {
  readonly el = document.createElement('div'); constructor(host: HTMLElement, act: (k: string) => void) { this.el.className = 'drill'; this.el.hidden = true; host.append(this.el); this.el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-d]'); if (b) { act(b.dataset.d!); b.blur(); } }); }
  show(t: Task | null, p: PoolProgress, left = ''): void { this.el.hidden = !t; if (!t) return; const l = lessonOf(t.id), many = l && l.tasks.length > 1 ? ` ${l.tasks.indexOf(t) + 1} of ${l.tasks.length}` : ''; this.el.innerHTML = `<div class="what"><small>${l ? `Lesson: ${l.title}${many}` : 'Challenge'}</small>${l ? '' : starRow(p.stars[t.id] ?? 0)}</div><b>${t.goal}</b><p>${t.tip}</p>${left ? `<p class="left" role="status">${left}</p>` : ''}<div class="row"><button class="pill" data-d="show">Show me</button><button class="pill" data-d="again">Start over</button><button class="pill" data-d="list">All ${l ? 'lessons' : 'challenges'}</button></div>`; }
}
/** Done. */
export function passed(ui: MatchUi, t: Task, v: { stars: Stars; why: string }, got: PoolItem[], fresh: boolean, act: (k: 'next' | 'again' | 'list') => void): void {
  const l = lessonOf(t.id), last = l && l.tasks.at(-1) === t, n = after(t.id), title = l ? (last ? `Lesson done: ${l.title}` : 'That is it') : v.stars === 3 ? 'Three stars' : v.stars === 2 ? 'Two stars' : 'One star';
  ui.show(`<h2 id="cardT">${title}</h2>${l ? '' : `<div class="bigstars">${starRow(v.stars)}</div>`}${v.why ? `<p>${v.why}</p>` : ''}${!l && !fresh ? '<p class="small">Your best stays as it was.</p>' : ''}${earned(got)}<footer>${btn(l ? 'All lessons' : 'All challenges', 'list')}${btn('Again', 'again', !l && v.stars < 3)}${n ? btn(l ? (last ? `Next: ${lessonOf(n.id)?.title}` : 'Next') : 'Next challenge', 'next', !!l || v.stars === 3) : ''}</footer>`, (k) => { ui.close(); act(k as 'next'); });
}
