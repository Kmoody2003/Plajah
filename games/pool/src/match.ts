// What a match shows round the table: choosing one, the score, the questions the rules ask, and how it ended. No rules here: they are in services/gamerNet/games/pool.ts.
import { RACES, groupOf, onTable, picks, seatGroup, targets, type Call, type Pick, type PoolGame, type PoolState, type Ruling, type Seat } from '../../../services/gamerNet/games/pool';
import { POOL_PLAYERS, poolPlayer, type PoolPlayer } from '../../../services/gamerNet/games/poolBot';
import { colourOf } from './balls3d';
import type { NetMatch } from './net';

export interface Line { shots: number; made: number; run: number; best: number; fouls: number }
export interface Match { s: PoolState; foe: PoolPlayer | null; lines: [Line, Line]; /** Against someone on another screen. */ net?: NetMatch }
export interface Setup { game: PoolGame; foe: PoolPlayer['id'] | 'friend'; race: number; calls: PoolState['calls'] }
export const newLine = (): Line => ({ shots: 0, made: 0, run: 0, best: 0, fouls: 0 });
export const nameOf = (m: Match, seat: Seat): string => (m.net ? (seat === m.net.me ? 'You' : m.net.names[seat]) : m.foe ? (seat ? m.foe.name.split(' ')[0] : 'You') : seat ? 'Player 2' : 'Player 1');
const read = <T,>(k: string, none: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? none; } catch { return none; } }, write = (k: string, v: unknown): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };
const SAVED = 'plajah.pool.match.1', RECORD = 'plajah.pool.record', SETUP = 'plajah.pool.setup';
export const saveMatch = (m: Match | null): void => write(SAVED, m && { s: m.s, foe: m.foe?.id ?? null, lines: m.lines });
export function savedMatch(): Match | null { const v = read<{ s: PoolState; foe: string | null; lines: [Line, Line] } | null>(SAVED, null); return v?.s?.balls?.length && ['break', 'shot', 'ask', 'rack'].includes(v.s.phase) && v.lines?.length === 2 ? { s: v.s, foe: v.foe ? poolPlayer(v.foe) : null, lines: v.lines } : null; }
const record = (): Record<string, [number, number]> => read(RECORD, {});
export function keepRecord(m: Match): void { if (!m.foe || m.s.winner === null) return; const r = record(), k = (r[m.foe.id] ??= [0, 0]); k[m.s.winner]++; write(RECORD, r); }

export const pocketName = (p: number): string => (p === 2 || p === 5 ? 'side' : 'corner');
const an = (id: number): string => (id === 8 ? 'the 8' : `the ${id}`);
/** What just happened, in one or two plain sentences. */
export function tell(m: Match, l: Ruling): string {
  const s = m.s, who = nameOf(m, l.shooter), other = nameOf(m, l.shooter ? 0 : 1), you = who === 'You', next = nameOf(m, s.turn), does = (n: string, one: string, many: string): string => `${n} ${n === 'You' ? many : one}`;
  if (l.stale) return 'Nothing has dropped for 40 shots. The balls are racked again.';
  if (l.foul) {
    const why = { scratch: `${who} pocketed the cue ball.`, cueOff: `${who} knocked the cue ball off the table.`, noTouch: `${who} missed ${s.game === 'nine' ? 'the lowest ball' : 'every ball'}.`, wrongBall: `${who} hit the wrong ball first.`, noRail: 'Nothing reached a cushion after the touch.', ballOff: `${who} knocked a ball off the table.`, badBreak: 'The break was too soft: four balls must reach a cushion.', kitchen: `${who} had to play out past the head line first.` }[l.foul];
    const back = s.phase !== 'shot' ? '' : s.hand === 'any' ? ` ${does(next, 'places', 'place')} the cue ball anywhere.` : s.hand === 'kitchen' ? ` ${does(next, 'plays', 'play')} from behind the head line.` : ''; return `Foul. ${why}${back}${l.warned ? ` That is two in a row for ${you ? 'you' : who}: one more loses the rack.` : ''}`;
  }
  if (l.push) return `${who} pushed out.`;
  const down = l.down.length === 1 ? an(l.down[0]) : l.down.length ? `${l.down.slice(0, -1).map(an).join(', ')} and ${an(l.down.at(-1)!)}` : '';
  if (l.group) { const mine = l.group === 'solid' ? 'solids' : 'stripes', theirs = l.group === 'solid' ? 'stripes' : 'solids'; return `${who} made ${down}. ${does(who, 'has', 'have')} the ${mine}, ${does(other, 'has', 'have').replace('You', 'you')} the ${theirs}.`; }
  if (l.missedCall) return `${who} made ${down}, but not as called. ${does(next, 'is', 'are')} up.`;
  if (l.again) return l.breakShot ? `${who} made ${down} on the break${s.game === 'eight' ? '. The table is open' : ''}.` : `${who} made ${down}.`;
  if (l.breakShot) return `Nothing dropped on the break. ${does(next, 'is', 'are')} up.`; return l.safe && !you ? `${who} played safe. ${does(next, 'is', 'are')} up.` : `${does(next, 'is', 'are')} up.`;
}
const HOW = { eight: 'made the 8', nine: 'made the 9', nineBreak: 'made the 9 on the break' } as Record<string, string>, LOST = { earlyEight: 'pocketed the 8 too early', wrongPocket: 'pocketed the 8 in a pocket that was not called', eightFoul: 'pocketed the 8 and fouled on the same shot', eightOff: 'knocked the 8 off the table', threeFouls: 'fouled three times in a row' } as Record<string, string>;
export const ending = (m: Match): string => { const l = m.s.last!, how = l.how!; return how in HOW ? `${nameOf(m, l.won!)} ${HOW[how]}.` : `${nameOf(m, l.won ? 0 : 1)} ${LOST[how]}.`; };

const dot = (id: number, gone = false): string => `<span class="b${gone ? ' gone' : ''}" style="background:${id > 8 ? `linear-gradient(#f6f1e2 22%, ${colourOf(id)} 22% 78%, #f6f1e2 78%)` : colourOf(id)}"><em>${id}</em></span>`;
export const btn = (label: string, k: string, main = false, more = ''): string => `<button class="pill${main ? ' main' : ''}" data-k="${k}"${more}>${label}</button>`;

export class MatchUi {
  readonly bar = document.createElement('div'); private card = document.createElement('div'); private pick: Setup; private act: (k: string) => void = () => 0;
  constructor(private host: HTMLElement) {
    this.bar.className = 'score'; this.bar.hidden = true; this.card.className = 'cardwrap'; this.card.hidden = true; host.append(this.bar, this.card);
    const v = read<Partial<Setup>>(SETUP, {}); this.pick = { game: v.game === 'nine' ? 'nine' : 'eight', foe: v.foe === 'friend' || POOL_PLAYERS.some((p) => p.id === v.foe) ? v.foe! : 'junie', race: (RACES as readonly number[]).includes(v.race!) ? v.race! : 3, calls: v.calls === 'every' ? 'every' : 'house' };
    this.card.addEventListener('click', (e) => { const k = (e.target as HTMLElement).closest<HTMLElement>('[data-k]')?.dataset.k; if (k) this.act(k); });
    this.card.addEventListener('keydown', (e) => { if (!/^Arrow/.test(e.key)) return; e.preventDefault(); e.stopPropagation(); this.step(e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1); });
  }
  get open(): boolean { return !this.card.hidden; }
  step(by: number): void { const all = [...this.card.querySelectorAll<HTMLElement>('button')], i = all.indexOf(document.activeElement as HTMLElement); all[(i + by + all.length) % all.length]?.focus(); }
  press(): void { const a = document.activeElement as HTMLElement; (this.card.contains(a) && a.matches('button') ? a : this.card.querySelector<HTMLElement>('.main'))?.click(); }
  close(): void { this.card.hidden = true; this.host.classList.remove('asking'); }
  show(html: string, act: (k: string) => void, cls = ''): void { this.card.innerHTML = `<div class="card ${cls}" role="dialog" aria-modal="true" aria-labelledby="cardT">${html}</div>`; this.act = act; this.card.hidden = false; this.host.classList.add('asking'); this.card.querySelector<HTMLElement>('.main')?.focus({ preventScroll: true }); }

  /** Choose a match. */
  setup(done: (s: Setup) => void, practice: () => void, resume: Match | null, carry: () => void, cancel?: () => void, online?: () => void, more?: { learn: string; locker: string; go: (k: 'learn' | 'locker') => void }): void {
    const p = this.pick, rec = record(), on = (v: boolean): string => `aria-pressed="${v}"`, seg = (k: string, list: Array<[string | number, string]>, now: string | number): string => `<div class="row">${list.map(([v, n]) => `<button class="pill" data-k="${k}:${v}" ${on(v === now)}>${n}</button>`).join('')}</div>`;
    const draw = (focus?: string): void => {
      const top = this.card.querySelector('.card')?.scrollTop ?? 0;
      this.show(`<header><h2 id="cardT">Play pool</h2>${cancel ? btn('Close', 'cancel') : ''}</header>${resume ? `<button class="resume" data-k="resume"><b>Carry on</b><span>${resume.s.game === 'eight' ? '8-ball' : '9-ball'} against ${resume.foe?.name ?? 'a friend'}, ${resume.s.score[0]}–${resume.s.score[1]}</span></button>` : ''}
      ${online ? `<button class="resume online" data-k="online"><b>Play online</b><span>Ranked, or invite a friend</span></button>` : ''}${more ? `<div class="pair"><button class="resume" data-k="learn"><b>Lessons</b><span>${more.learn}</span></button><button class="resume" data-k="locker"><b>Locker</b><span>${more.locker}</span></button></div>` : ''}<h3>Game</h3>${seg('game', [['eight', '8-ball'], ['nine', '9-ball']], p.game)}
      <h3>Opponent</h3><div class="foes">${POOL_PLAYERS.map((f) => `<button data-k="foe:${f.id}" ${on(p.foe === f.id)}><img src="/games/pool/faces/${f.id}.webp" alt="" width="64" height="64"><span><b>${f.name}</b><i>${f.level}${rec[f.id] ? ` · you ${rec[f.id][0]}, ${f.name.split(' ')[0]} ${rec[f.id][1]}` : ''}</i><small>${f.about}</small></span></button>`).join('')}<button class="friend" data-k="foe:friend" ${on(p.foe === 'friend')}><span><b>Two players</b><small>Take turns on this screen.</small></span></button></div>
      <h3>First to</h3>${seg('race', RACES.map((n) => [n, n === 1 ? '1 rack' : `${n} racks`]), p.race)}
      ${p.game === 'eight' ? `<h3>Calling</h3>${seg('calls', [['house', 'Call only the 8'], ['every', 'Call every shot']], p.calls)}` : ''}
      <footer>${btn('Free practice', 'practice')}${btn('Start', 'start', true)}</footer>`, (k) => {
        const [what, v] = k.split(':'); if (k === 'start') { write(SETUP, p); this.close(); done({ ...p }); return; } if (k === 'practice') { this.close(); practice(); return; } if (k === 'resume') { this.close(); carry(); return; } if (k === 'cancel') { this.close(); cancel?.(); return; } if (k === 'online') { online?.(); return; } if (k === 'learn' || k === 'locker') { more?.go(k); return; }
        if (what === 'game') p.game = v as PoolGame; else if (what === 'foe') p.foe = v as Setup['foe']; else if (what === 'race') p.race = Number(v); else if (what === 'calls') p.calls = v as Setup['calls']; draw(k);
      }, 'big'); const c = this.card.querySelector<HTMLElement>('.card')!; c.scrollTop = top; if (focus) c.querySelector<HTMLElement>(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
    }; draw();
  }
  /** A choice the rules give to the player at the table. */
  ask(m: Match, done: (p: Pick) => void): void {
    const o = nameOf(m, m.s.turn ? 0 : 1), foe = o === 'You' ? 'you' : o, words: Record<Pick, string> = { play: m.s.ask === 'pushed' ? 'I will play it' : 'Play it as it lies', rebreak: m.s.ask === 'eightBreak' ? 'Break again' : 'I will break', youBreak: `${o} breaks again`, spot: 'Put the 8 back and play', pass: `${o} plays it` };
    const text = m.s.ask === 'badBreak' ? `${o}’s break was too soft. Four balls have to reach a cushion.` : m.s.ask === 'pushed' ? `${o} pushed out. Play from here, or make ${foe} play it.` : 'The 8 dropped on the break. Nobody loses for that.';
    this.show(`<h2 id="cardT">${m.foe || m.net ? 'Your choice' : `${nameOf(m, m.s.turn)}, your choice`}</h2><p>${text}</p><footer>${picks(m.s).map((p, i) => btn(words[p], p, !i)).join('')}</footer>`, (k) => { this.close(); done(k as Pick); });
  }
  /** The rack, or the match, is over. */
  over(m: Match, next: () => void, again: () => void, change: () => void, extra = ''): void {
    const s = m.s, w = s.last!.won!, done = s.phase === 'over', n = nameOf(m, w), line = (a: string, f: (l: Line) => string | number): string => `<tr><td>${f(m.lines[0])}</td><th>${a}</th><td>${f(m.lines[1])}</td></tr>`;
    this.show(`<h2 id="cardT">${done ? (n === 'You' ? 'You win the match' : `${n} wins the match`) : n === 'You' ? 'Your rack' : `${n}’s rack`}</h2><p>${ending(m)}</p><div class="big2"><span>${nameOf(m, 0)}</span><b>${s.score[0]}</b><i>–</i><b>${s.score[1]}</b><span>${nameOf(m, 1)}</span></div>
      ${done ? `<table>${line('Shots', (l) => l.shots)}${line('Scoring shots', (l) => (l.shots ? `${Math.round((100 * l.made) / l.shots)}%` : '0%'))}${line('Best run', (l) => l.best)}${line('Fouls', (l) => l.fouls)}</table>` : `<p class="small">First to ${s.race}. ${nameOf(m, s.breaker ? 0 : 1)} break${nameOf(m, s.breaker ? 0 : 1) === 'You' ? '' : 's'} next.</p>`}${extra}
      <footer>${done ? btn('Change match', 'change') + btn('Play again', 'again', true) : btn('Next rack', 'next', true)}</footer>`, (k) => { this.close(); (k === 'next' ? next : k === 'again' ? again : change)(); });
  }

  /** A rack of an online match is over: the next one is racked for both, so there is nothing to press. */
  between(m: Match): void { const s = m.s, w = s.last!.won!, n = nameOf(m, w), first = m.net!.me, next = nameOf(m, s.breaker ? 0 : 1); this.show(`<h2 id="cardT">${n === 'You' ? 'Your rack' : `${n}’s rack`}</h2><p>${ending(m)}</p><div class="big2"><span>${nameOf(m, first)}</span><b>${s.score[first]}</b><i>–</i><b>${s.score[first ? 0 : 1]}</b><span>${nameOf(m, first ? 0 : 1)}</span></div><p class="small">First to ${s.race}. ${next} break${next === 'You' ? '' : 's'} next.</p>`, () => 0); }
  /** An online match is over. */
  done(m: Match, o: { rating: string; vote: string; again: boolean; extra?: string }, act: (k: string) => void): void {
    const N = m.net!, d = N.view.match, me = N.me, foe = me ? 0 : 1, s = m.s, won = d.winnerSeat === me, other = nameOf(m, foe), why = d.endReason === 'resign' ? (won ? `${other} left the match.` : 'You left the match.') : d.endReason === 'timeout' ? (won ? `${other} ran out of time.` : 'You ran out of time twice.') : d.endReason === 'line' && s.last?.how ? ending(m) : '', row = (a: string, f: (l: Line) => string | number): string => `<tr><td>${f(m.lines[me])}</td><th>${a}</th><td>${f(m.lines[foe])}</td></tr>`;
    this.show(`<h2 id="cardT">${won ? 'You win the match' : `${other} wins the match`}</h2>${why ? `<p>${why}</p>` : ''}<div class="big2"><span>You</span><b>${s.score[me]}</b><i>–</i><b>${s.score[foe]}</b><span>${other}</span></div>${o.rating ? `<p class="rate">${o.rating}</p>` : ''}${o.extra ?? ''}
      ${N.whole ? '<table>' : '<table hidden>'}${row('Shots', (l) => l.shots)}${row('Scoring shots', (l) => (l.shots ? `${Math.round((100 * l.made) / l.shots)}%` : '0%'))}${row('Best run', (l) => l.best)}${row('Fouls', (l) => l.fouls)}</table>${o.vote ? `<p class="small" role="status">${o.vote}</p>` : ''}<footer>${btn(N.tourney ? 'Back to the tournament' : 'Play someone else', 'online', !o.again)}${o.again ? btn('Play again', 'again', true) : ''}</footer>`, act);
  }
  /** Leaving an online match costs it. */
  leave(m: Match, stay: () => void, go: () => void): void { this.show(`<h2 id="cardT">Leave the match?</h2><p>It counts as a loss${m.net!.rated ? ' and lowers your rating' : ''}.</p><footer>${btn('Leave', 'go')}${btn('Stay', 'stay', true)}</footer>`, (k) => { this.close(); (k === 'go' ? go : stay)(); }); }
  private shownClock = ''; /** Seconds left for whoever is up; null hides the clock. */
  clock(ms: number | null, whole: number): void { const n = ms === null ? '' : String(Math.ceil(ms / 1000)), el = this.bar.querySelector<HTMLElement>('.side.on .clock'); if (n === this.shownClock && (!n || el?.textContent === n)) return; this.shownClock = n; for (const c of this.bar.querySelectorAll<HTMLElement>('.clock')) if (c !== el) c.hidden = true; if (!el) return; el.hidden = !n; el.textContent = n; el.style.setProperty('--k', String((ms ?? 0) / whole)); el.classList.toggle('soon', !!n && ms! < 10_500); }
  /** One of the set phrases, over the name of whoever said it. */
  bubble(seat: Seat, text: string): void { const at = this.bar.querySelector<HTMLElement>(`.side.s${seat}`); if (!at) return; at.querySelector('.says')?.remove(); const b = document.createElement('span'); b.className = 'says'; b.textContent = text; at.append(b); this.said = { seat, text, until: performance.now() + 3600 }; window.setTimeout(() => { if (this.said && performance.now() >= this.said.until - 60) { this.said = null; this.bar.querySelector('.says')?.remove(); } }, 3650); }
  private said: { seat: Seat; text: string; until: number } | null = null;

  /** The score along the top. */
  update(m: Match | null, busy = false): void {
    this.bar.hidden = !m; if (!m) return; const s = m.s, side = (seat: Seat): string => {
      const g = seatGroup(s, seat), set = s.game === 'eight' && g ? [...(g === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15]), 8] : [], up = (id: number): boolean => onTable(s.balls.find((b) => b.id === id)!), left = set.filter((id) => id !== 8 && up(id));
      const balls = set.length ? (left.length ? set.filter((id) => id !== 8).map((id) => dot(id, !up(id))).join('') : dot(8)) : s.game === 'eight' ? '<small>Open table</small>' : s.fouls[seat] ? `<small>${s.fouls[seat]} foul${s.fouls[seat] > 1 ? 's' : ''} in a row</small>` : '';
      return `<div class="side s${seat}${seat === z ? ' r' : ''}${s.turn === seat && s.phase !== 'over' && s.phase !== 'rack' ? ' on' : ''}">${m.net?.photos[seat] ? `<img src="${m.net.photos[seat]}" alt="" referrerpolicy="no-referrer">` : ''}<b>${nameOf(m, seat)}</b>${m.net ? '<span class="clock" hidden></span>' : ''}<div class="balls">${away(seat) ? `<small class="away">${away(seat)}</small>` : balls}</div>${this.said?.seat === seat ? `<span class="says">${this.said.text}</span>` : ''}</div>`; };
    const away = (seat: Seat): string => (!m.net?.active ? '' : seat === m.net.me ? (m.net.offline ? 'Connection lost, trying again' : '') : m.net.foeHere === false && m.net.live ? 'Not connected' : ''), a: Seat = m.net ? m.net.me : 0, z: Seat = a ? 0 : 1; this.shownClock = '';
    const mid = s.game === 'nine' && s.phase !== 'rack' && s.phase !== 'over' ? `<div class="line">${s.balls.filter((b) => b.id && onTable(b)).map((b) => b.id).sort((a, b) => a - b).map((id) => dot(id)).join('')}</div>` : '';
    this.bar.innerHTML = `${side(a)}<div class="pts"><b>${s.score[a]}</b><i>${s.race > 1 ? `first to ${s.race}` : 'one rack'}</i><b>${s.score[z]}</b></div>${side(z)}${mid}`; this.bar.classList.toggle('busy', busy); this.bar.setAttribute('aria-label', `${nameOf(m, 0)} ${s.score[0]}, ${nameOf(m, 1)} ${s.score[1]}. ${nameOf(m, s.turn)} to play.`);
  }
}
export const callText = (c: Call | null): string => (c ? `${c.ball} in the ${pocketName(c.pocket)}` : 'Call a pocket'); export { groupOf, targets };
