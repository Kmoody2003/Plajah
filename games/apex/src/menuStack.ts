// The map-screen menu as one vertical column of stacks (Free roam, Circuits, Venues, Modes, Online, World),
// with the vehicle picker pinned on top and the Garage pinned at the bottom. Replaces the long sideways card strip.
// Cards keep their own look (built by region.ts); this file only places them, opens and closes stacks,
// drives keyboard navigation, and reports which card has focus so the map can pan to it.

import { PlajahAndroidRuntimeBridge } from '../../../playkit/platform/mobileStandard';

export type StackId = 'top' | 'free' | 'circuits' | 'venues' | 'modes' | 'online' | 'world' | 'bottom';
export interface MapPoint { x: number; z: number }
/** a map point, or a function that finds it when the card gets focus (circuits load after the menu is built) */
export type MapAt = MapPoint | (() => MapPoint | null) | null;

interface StackDef { id: StackId; tag: string; name: string; sub: string; color: string }
const STACKS: StackDef[] = [
  { id: 'circuits', tag: 'RACE', name: 'Circuits', sub: 'City · road · rally · mountain · street', color: '#FF8C00' },
  { id: 'venues', tag: 'MOTORSPORT', name: 'Venues', sub: 'Oval · derby · supercross · motocross · truck pull', color: '#ffb000' },
  { id: 'modes', tag: 'GAME MODES', name: 'Cops & Robbers · Delivery', sub: 'Pursuit and courier shifts', color: '#4d8dff' },
  { id: 'online', tag: 'ONLINE', name: 'Play online', sub: 'Open world · race lobbies', color: '#00DAF3' },
  { id: 'world', tag: 'THE REGION', name: 'World', sub: 'Airfield · trails · festival · map', color: '#9be26b' },
];

/** which stack a card belongs in, from its tag */
export function stackForTag(tag: string): StackId {
  const t = tag.toUpperCase();
  if (t === 'FREE ROAM') return 'free';
  if (t === 'VEHICLE TYPE') return 'top';
  if (t === 'GARAGE') return 'bottom';
  if (/CIRCUIT|ROAD COURSE|RALLY|STREET COURSE/.test(t)) return 'circuits';
  if (/PURSUIT|COURIER|CAREER/.test(t)) return 'modes';
  if (/ONLINE/.test(t)) return 'online';
  if (/AIRFIELD|RAILWAY|BLUE LANTERN|TRAILS|CHORA|WORLD MAP/.test(t)) return 'world';
  return 'venues';                                       // oval, derby, laser tag, supercross, motocross, truck pull, anything new
}

export interface MenuStack {
  /** the column element; keeps id mapCardsWrap so the attract-mode fade still finds it */
  el: HTMLElement;
  add(stack: StackId, card: HTMLElement, at?: MapAt): void;
  /** arrow keys / Enter; returns true when it used the key */
  key(e: KeyboardEvent): boolean;
  /** controller navigation; returns true when it used the action (false lets the caller handle it, e.g. B with nothing to close) */
  nav(a: MenuNavAction): boolean;
  /** put out what the keys or a stick lit: a pointer has taken over */
  unlight(): void;
}
export type MenuNavAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'prevStack' | 'nextStack';

const GLASS = 'border-radius:24px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(155deg,rgba(32,6,48,.88),rgba(14,4,24,.90));box-shadow:0 10px 30px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.07)';

export function createMenuStack(onFocus: (at: MapPoint | null) => void): MenuStack {
  const el = document.createElement('div');
  el.id = 'mapCardsWrap';
  el.style.cssText = 'flex:1 1 auto;min-height:0;margin-top:14px;width:min(340px,100%);display:flex;flex-direction:column;gap:10px;pointer-events:auto;transition:opacity .9s';
  const scroller = document.createElement('div');
  scroller.id = 'mapCards';
  scroller.style.cssText = 'flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:10px 14px 18px 2px;margin-left:-2px;scrollbar-width:none;scroll-behavior:smooth;-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 12px,#000 calc(100% - 26px),transparent 100%);mask-image:linear-gradient(180deg,transparent 0,#000 12px,#000 calc(100% - 26px),transparent 100%)';
  const css = document.createElement('style'); css.textContent = '#mapCards::-webkit-scrollbar{display:none}'; document.head.appendChild(css);
  const top = document.createElement('div'), bottom = document.createElement('div');
  top.style.cssText = bottom.style.cssText = 'display:flex;flex-direction:column;gap:10px;padding-right:14px';
  const free = document.createElement('div'); free.style.cssText = 'display:flex;flex-direction:column;gap:10px';
  scroller.appendChild(free);
  el.append(top, scroller, bottom);
  const hint = document.createElement('div'); hint.dataset.xr = 'skip';
  hint.style.cssText = 'font:600 10px Outfit,sans-serif;opacity:.55;letter-spacing:.22em;text-transform:uppercase;padding-left:4px';
  hint.innerHTML =
    '<span class="plajah-touch-only">TAP A CATEGORY &nbsp;&middot;&nbsp; SWIPE TO BROWSE &nbsp;&middot;&nbsp; DRAG MAP</span>' +
    '<span class="plajah-kbm-only">&uarr; &darr; CHOOSE &nbsp;&middot;&nbsp; ENTER OPEN &nbsp;&middot;&nbsp; DRAG THE MAP TO ORBIT</span>' +
    '<span class="plajah-pad-only">D-PAD / LS CHOOSE &nbsp;&middot;&nbsp; A OPEN &nbsp;&middot;&nbsp; RS ORBIT MAP</span>';
  el.appendChild(hint);

  const at = new Map<HTMLElement, MapAt>();
  const parentOf = new Map<HTMLElement, StackId>();
  interface Stack { def: StackDef; root: HTMLElement; head: HTMLElement; count: HTMLElement; body: HTMLElement; items: HTMLElement[]; open: boolean }
  const stacks = new Map<StackId, Stack>();
  let focused: HTMLElement | null = null, keyLit: HTMLElement | null = null, focusTimer = 0;

  function setFocus(c: HTMLElement | null, fromKey = false): void {
    if (focused === c) return;
    if (keyLit && keyLit !== c) { const k = keyLit; keyLit = null; k.dispatchEvent(new MouseEvent('mouseleave')); }   // drop the highlight the keys put on
    focused = c;
    if (!c) return;
    if (fromKey) { keyLit = c; c.dispatchEvent(new MouseEvent('mouseenter')); c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    clearTimeout(focusTimer);
    focusTimer = window.setTimeout(() => { const a = at.get(c) ?? null; onFocus(typeof a === 'function' ? a() : a); }, 220);     // a short settle, so sweeping the mouse down the list doesn't whip the camera
  }

  function toggle(s: Stack, open = !s.open): void {
    if (open) for (const o of stacks.values()) if (o !== s && o.open) toggle(o, false);    // one stack open at a time
    s.open = open;
    s.body.style.display = open ? 'flex' : 'none';
    (s.head.querySelector('[data-chev]') as HTMLElement).style.transform = open ? 'rotate(90deg)' : '';
    s.head.style.borderColor = open ? s.def.color + '99' : 'rgba(255,255,255,.10)';
    if (open) requestAnimationFrame(() => s.root.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  for (const def of STACKS) {
    const root = document.createElement('div');
    root.style.cssText = 'display:none;flex-direction:column;gap:8px';
    const head = document.createElement('div');
    head.tabIndex = -1;
    head.style.cssText = `${GLASS};padding:13px 18px;min-height:54px;touch-action:manipulation;cursor:pointer;transition:transform .2s cubic-bezier(.2,0,0,1),border-color .2s,box-shadow .2s`;
    head.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><span style="width:8px;height:8px;border-radius:50%;background:${def.color};box-shadow:0 0 10px ${def.color}"></span><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:${def.color}">${def.tag}</span><span data-count style="margin-left:auto;font:600 11px 'JetBrains Mono',monospace;color:#D0BCFF"></span><span data-chev style="font:700 16px Outfit,sans-serif;color:rgba(255,255,255,.7);transition:transform .2s">&rsaquo;</span></div><div style="font:600 19px Outfit,sans-serif;margin:5px 0 3px">${def.name}</div><div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.62)">${def.sub}</div>`;
    const body = document.createElement('div');
    body.style.cssText = 'display:none;flex-direction:column;gap:8px;padding-left:16px;border-left:2px solid ' + def.color + '55;margin-left:12px';
    root.append(head, body);
    scroller.appendChild(root);
    const s: Stack = { def, root, head, body, count: head.querySelector('[data-count]') as HTMLElement, items: [], open: false };
    stacks.set(def.id, s);
    at.set(head, null);
    const canHover = typeof matchMedia !== 'function' || matchMedia('(hover: hover)').matches;
    if (canHover) {
      head.onmouseenter = () => { head.style.transform = 'translateX(6px)'; head.style.boxShadow = `0 10px 34px rgba(0,0,0,.45),0 0 22px ${def.color}55`; setFocus(head); };
      head.onmouseleave = () => { head.style.transform = ''; head.style.boxShadow = '0 10px 30px rgba(0,0,0,.35)'; };
    }
    head.onclick = () => { PlajahAndroidRuntimeBridge.hapticPulse('light'); setFocus(head); toggle(s); };
  }
  toggle(stacks.get('circuits')!, true);

  function add(stack: StackId, card: HTMLElement, p?: MapAt): void {
    card.style.flex = 'none'; card.style.width = 'auto'; card.style.scrollSnapAlign = '';
    at.set(card, p ?? null);
    card.addEventListener('mouseenter', () => setFocus(card));
    if (stack === 'top' || stack === 'bottom') {
      card.style.padding = '10px 16px';
      const t = card.children[1] as HTMLElement | undefined;                     // pinned rows stay slim
      if (t && stack === 'top') t.style.display = 'none';                        // the vehicle row: its tag and the live 'Free roam in: …' line say it all
      else if (t) { t.style.fontSize = '15px'; t.style.margin = '3px 0 1px'; }
      (stack === 'top' ? top : bottom).appendChild(card);
      return;
    }
    if (stack === 'free') { free.appendChild(card); return; }
    const s = stacks.get(stack)!;
    card.style.borderRadius = '20px'; card.style.padding = '11px 16px';
    const title = card.children[1] as HTMLElement | undefined;                 // tag row, name, sub: a touch smaller inside a stack
    if (title) title.style.fontSize = '17px';
    const forecast = card.children[3] as HTMLElement | undefined;              // circuits: the forecast line; the tag row keeps the weather icon and temperature
    if (forecast) forecast.style.display = 'none';
    s.items.push(card); parentOf.set(card, stack);
    s.body.appendChild(card);
    s.root.style.display = 'flex';
    s.count.textContent = String(s.items.length);
  }

  /** the cards the keys can reach, top to bottom, as they show now */
  function reachable(): HTMLElement[] {
    const out: HTMLElement[] = [...(Array.from(top.children) as HTMLElement[]), ...(Array.from(free.children) as HTMLElement[])];
    for (const s of stacks.values()) { if (s.root.style.display === 'none') continue; out.push(s.head); if (s.open) out.push(...s.items); }
    out.push(...(Array.from(bottom.children) as HTMLElement[]));
    return out;
  }

  function key(e: KeyboardEvent): boolean {
    const list = reachable();
    if (!list.length) return false;
    const i = focused ? list.indexOf(focused) : -1;
    const headStack = [...stacks.values()].find((s) => s.head === focused);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setFocus(list[i < 0 ? 0 : (i + d + list.length) % list.length], true);
      return true;
    }
    if (!focused || i < 0) return false;
    if (e.key === 'ArrowRight' && headStack) { if (!headStack.open) toggle(headStack, true); return true; }
    if (e.key === 'ArrowLeft') {
      const s = headStack ?? stacks.get(parentOf.get(focused)!);
      if (s?.open) { toggle(s, false); setFocus(s.head, true); }
      return !!s;
    }
    if (e.key === 'Enter' || e.key === ' ') { focused.click(); return true; }
    return false;
  }

  function openInto(s: Stack): void {
    if (!s.open) toggle(s, true);
    setFocus(s.items[0] ?? s.head, true);
  }
  function nav(a: MenuNavAction): boolean {
    const list = reachable();
    if (!list.length) return false;
    const i = focused ? list.indexOf(focused) : -1;
    const headStack = [...stacks.values()].find((s) => s.head === focused);
    const inStack = focused && i >= 0 ? stacks.get(parentOf.get(focused)!) : undefined;
    switch (a) {
      case 'up': case 'down': {
        const d = a === 'down' ? 1 : -1;
        setFocus(list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + d))], true);     // stops at the ends: a held stick doesn't wrap and lose the player
        return true;
      }
      case 'right': if (headStack) { openInto(headStack); return true; } return false;
      case 'confirm':
        if (!focused || i < 0) { setFocus(list[0], true); return true; }
        if (headStack) { if (headStack.open && headStack.items.length) setFocus(headStack.items[0], true); else openInto(headStack); return true; }
        focused.click();
        return true;
      case 'left': case 'back': {
        const s = headStack ?? inStack;
        if (!s) return false;
        if (inStack) { setFocus(s.head, true); if (a === 'left') toggle(s, false); return true; }       // B from a card: up to its header, stack stays open
        if (s.open) { toggle(s, false); return true; }
        return false;
      }
      case 'prevStack': case 'nextStack': {
        const vis = [...stacks.values()].filter((s) => s.root.style.display !== 'none');
        if (!vis.length) return false;
        const cur = headStack ?? inStack;
        const k = cur ? vis.indexOf(cur) : -1;
        const nxt = vis[(k + (a === 'nextStack' ? 1 : -1) + vis.length) % vis.length];
        openInto(nxt);
        return true;
      }
    }
    return false;
  }

  const unlight = (): void => { const k = keyLit; keyLit = null; if (k) { if (focused === k) focused = null; k.dispatchEvent(new MouseEvent('mouseleave')); } };
  return { el, add, key, nav, unlight };
}
