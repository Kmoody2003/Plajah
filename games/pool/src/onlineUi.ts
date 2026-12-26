// The cards for playing other people: find someone, invite a friend, join with a code, tournaments; and the strip that shows you are still waiting while you practise.
import { isPhone, canNativeShare, copyInvite, nativeShare, smsHref, inviteMessage } from '../../../services/gamerNet/gameInvite';
import { POOL_IDS, RANKED, type PoolOptions } from '../../../services/gamerNet/games/poolOnline';
import type { PoolGame } from '../../../services/gamerNet/games/pool';
import { POOL_PLAYERS } from '../../../services/gamerNet/games/poolBot';
import { plain, server, whoAmI, type Cup, type MyCup, type Stats, type View, type Wait } from './net';
import { btn, type MatchUi } from './match';

export interface DeskPick { game: PoolGame; race: number; calls: PoolOptions['calls']; look: string }
export interface DeskHooks { queue(g: PoolGame): Promise<string>; invite(g: PoolGame, o: PoolOptions): Promise<string>; join(code: string): Promise<string>; match(id: string): Promise<string>; stop(): void; back(): void; close(): void; /** The one already waiting, if any. */ wait(): Wait | null; name(): string }
const KEY = 'plajah.pool.desk';
export const looks = POOL_PLAYERS.map((p) => p.id as string);
export const deskPick: DeskPick = ((): DeskPick => { let v: Partial<DeskPick> = {}; try { v = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* first visit */ } return { game: v.game === 'nine' ? 'nine' : 'eight', race: [1, 2, 3, 5, 7].includes(v.race!) ? v.race! : 3, calls: v.calls === 'every' ? 'every' : 'house', look: looks.includes(v.look!) ? v.look! : looks[Math.floor(Math.random() * looks.length)] }; })();
const keep = (): void => { try { localStorage.setItem(KEY, JSON.stringify(deskPick)); } catch { /* private window */ } }; keep();
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, on = (v: boolean): string => `aria-pressed="${v}"`, ballName = (g: PoolGame): string => (g === 'eight' ? '8-ball' : '9-ball');

export class Desk {
  private stats: Record<string, Stats> = {}; private cups: Array<Cup & { my?: MyCup }> = []; private signed: boolean | null = null; private note = ''; private busy = false; private shown = false; private code = ''; private fetched = 0;
  readonly strip = document.createElement('div');
  constructor(private ui: MatchUi, host: HTMLElement, private h: DeskHooks) {
    this.strip.className = 'waiting'; this.strip.hidden = true; host.append(this.strip); this.strip.addEventListener('click', (e) => { const k = (e.target as HTMLElement).closest<HTMLElement>('[data-w]')?.dataset.w; if (k === 'stop') h.stop(); else if (k === 'open') this.open(); });
    window.setInterval(() => this.tick(), 1000);
  }
  /** The waiting strip and the clock on the waiting card. */
  tick(): void {
    const w = this.h.wait(), card = document.getElementById('waitT'); if (card && w) card.textContent = clock(w.seconds); const seen = !!w && !this.ui.open; if (this.strip.hidden === seen) this.strip.hidden = !seen; if (!seen) return;
    const text = `${w.kind === 'queue' ? `Finding a player for ${ballName(w.game)}` : `Waiting for your friend (${w.code})`} ${clock(w.seconds)}`; if (!this.strip.firstChild) this.strip.innerHTML = '<button class="pill" data-w="open"></button><button class="pill" data-w="stop">Stop</button>'; this.strip.firstChild!.textContent = text;
  }
  open(note = ''): void { this.note = note; this.shown = true; this.busy = false; if (this.h.wait()) { this.waiting(); return; } this.draw(); if (Date.now() - this.fetched > 4000) void this.fetch(); }
  private close(): void { this.shown = false; this.ui.close(); }
  private async fetch(): Promise<void> {
    this.fetched = Date.now(); this.signed = !!(await whoAmI()); if (!this.signed) { if (this.shown) this.draw(); return; } const [me, cups] = await Promise.all([server.me(), server.cups(deskPick.game)]); if (me.ok) this.stats = me.profile.games ?? {}; else this.note = me.http === 0 ? 'No connection to the game server.' : me.error;
    this.cups = cups.ok ? cups.tourneys.filter((c) => ['open', 'scheduled', 'running', 'active'].includes(c.status)).slice(0, 4) : []; if (this.shown && !this.h.wait()) this.draw();
    await Promise.all(this.cups.map(async (c) => { const m = await server.myCup(c.id); if (m.ok) c.my = m; })); if (this.shown && this.cups.length && !this.h.wait()) this.draw();
  }
  private async run(f: () => Promise<string>): Promise<void> { if (this.busy) return; this.busy = true; this.note = ''; this.draw(); const why = await f(); this.busy = false; if (!this.shown) return; if (why) { this.note = why; this.draw(); } else if (this.h.wait()) this.waiting(); }
  private draw(): void {
    const typed = document.querySelector<HTMLInputElement>('#codeIn'); if (typed) this.code = typed.value; const typing = document.activeElement === typed && !!typed, top = document.querySelector('.card')?.scrollTop ?? 0, held = (document.activeElement as HTMLElement | null)?.dataset?.k;
    const p = deskPick, g = this.stats[POOL_IDS[p.game]], seg = (k: string, list: Array<[string | number, string]>, now: string | number): string => `<div class="row">${list.map(([v, n]) => `<button class="pill" data-k="${k}:${v}" ${on(v === now)}>${n}</button>`).join('')}</div>`, off = this.busy || this.signed === false ? ' disabled' : '';
    const cup = (c: Cup & { my?: MyCup }): string => { const m = c.my, going = c.status === 'running' || c.status === 'active', when = going ? `Round ${c.round} of ${c.rounds}` : new Date(c.startsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); return `<li><span><b>${String(c.name).replace(/[<>&"]/g, '')}</b><small>${when} · ${c.players} entered${m?.opponent && going ? ` · you play ${plain(m.opponent.name)}` : ''}</small></span>${m?.matchId && !m.result ? btn('Play', `cup:${c.id}:${m.matchId}`) : going ? '' : btn(m?.registered ? 'Withdraw' : 'Enter', `${m?.registered ? 'out' : 'in'}:${c.id}`)}</li>`; };
    this.ui.show(`<header><h2 id="cardT">Play online</h2>${btn('Back', 'back')}</header>${this.signed === false ? '<p class="warn">Sign in to Plajah to play other people. Open pool from Plajah Games and it signs you in here too.</p>' : ''}${this.note ? `<p class="warn" role="alert">${this.note.replace(/[<>&]/g, '')}</p>` : ''}
      <h3>Game</h3>${seg('game', [['eight', '8-ball'], ['nine', '9-ball']], p.game)}
      <h3>Ranked</h3><div class="line2"><p>${this.signed ? `Your ${ballName(p.game)} rating is <b>${g?.rating ?? 1200}</b>${g ? `, ${g.wins} won and ${g.losses} lost` : ''}. ` : ''}First to ${RANKED.race} racks${p.game === 'eight' ? ', calling only the 8' : ''}, short aim line for both.</p>${btn(this.busy ? 'One moment' : 'Find a player', 'queue', true, off)}</div>
      <h3>With a friend</h3>${seg('race', [1, 2, 3, 5, 7].map((n) => [n, n === 1 ? '1 rack' : `First to ${n}`]), p.race)}${p.game === 'eight' ? seg('calls', [['house', 'Call only the 8'], ['every', 'Call every shot']], p.calls) : ''}
      <div class="line2"><form class="code"><input id="codeIn" aria-label="Code from your friend" placeholder="Friend’s code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="pill" data-k="join"${off}>Join</button></form>${btn('Invite a friend', 'invite', false, off)}</div>
      ${this.cups.length ? `<h3>Tournaments</h3><ul class="cups">${this.cups.map(cup).join('')}</ul>` : ''}
      <h3>How they see you</h3><div class="faces">${POOL_PLAYERS.map((f, i) => `<button data-k="look:${f.id}" aria-label="Look ${i + 1}" ${on(p.look === f.id)}><img src="/games/pool/faces/${f.id}.webp" alt="" width="64" height="64"></button>`).join('')}</div>`, (k) => {
      const [what, v, w] = k.split(':'); if (what === 'back') { this.shown = false; this.h.back(); return; }
      if (what === 'game') { p.game = v as PoolGame; this.cups = []; keep(); this.draw(); void this.fetch(); return; } if (what === 'race') p.race = Number(v); if (what === 'calls') p.calls = v as DeskPick['calls']; if (what === 'look') p.look = v; keep();
      if (what === 'queue') { void this.run(() => this.h.queue(p.game)); return; } if (what === 'invite') { void this.run(() => this.h.invite(p.game, { race: p.race, calls: p.calls })); return; }
      if (what === 'join') { const c = (document.querySelector<HTMLInputElement>('#codeIn')?.value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 6) { this.note = 'Codes are 6 letters and numbers.'; this.draw(); return; } void this.run(() => this.h.join(c)); return; }
      if (what === 'cup') { void this.run(() => this.h.match(w)); return; } if (what === 'in' || what === 'out') { void this.run(async () => { const r = await server.enter(v, what === 'in'); await this.fetch(); return r.ok ? '' : r.error; }).then(() => { if (this.shown) this.draw(); }); return; } this.draw();
    }, 'big');
    const c = document.querySelector('.card')!, box = c.querySelector<HTMLInputElement>('#codeIn')!; c.scrollTop = top; box.value = this.code; if (typing) box.focus(); else if (held) c.querySelector<HTMLElement>(`[data-k="${held}"]`)?.focus({ preventScroll: true }); c.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); c.querySelector<HTMLElement>('[data-k="join"]')!.click(); });
  }
  /** Someone is being waited for. */
  private waiting(): void {
    const w = this.h.wait(); if (!w) { this.draw(); return; } const inv = { code: w.code, game: POOL_IDS[w.game], host: this.h.name() }, friend = w.kind === 'friend';
    this.ui.show(`<h2 id="cardT">${friend ? 'Your table is open' : 'Finding a player'}</h2><p>${friend ? 'Send the link to your friend. The match starts when they open it.' : 'Someone close to your rating first, then anyone. The match starts by itself.'}</p>${friend ? `<div class="bigcode" aria-label="Code ${[...w.code].join(' ')}">${w.code}</div><div class="row share">${canNativeShare() ? btn('Share', 'share', true) : ''}${btn('Copy link', 'copy', !canNativeShare())}${isPhone() ? btn('Text message', 'sms') : ''}</div>` : ''}<p class="small">Waiting <span id="waitT">${clock(w.seconds)}</span></p><footer>${btn('Stop', 'stop')}${btn('Practise while I wait', 'practise', !friend)}</footer>`, (k) => {
      if (k === 'stop') { this.h.stop(); this.open(); } else if (k === 'practise') { this.close(); this.h.close(); this.tick(); } else if (k === 'share') void nativeShare(inv); else if (k === 'sms') location.href = smsHref(inviteMessage(inv)); else if (k === 'copy') void copyInvite(inv).then((ok) => { const b = document.querySelector('[data-k="copy"]'); if (b) b.textContent = ok ? 'Copied' : 'Copy did not work: read out the code'; });
    });
  }
  /** A match has begun, or the card was put away by something else. */
  done(): void { this.shown = false; this.tick(); }
}
export type { View };
