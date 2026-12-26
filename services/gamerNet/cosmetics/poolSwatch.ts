// A small drawing of each pool look, from its own colours: for the game's locker and the Parlor's. Plain SVG text made only from our own list, never from anything a person typed.
import type { PoolItem } from './pool';

export function swatch(i: PoolItem): string {
  const [a, b = a, c = b] = i.look, svg = (body: string): string => `<svg viewBox="0 0 120 40" aria-hidden="true">${body}</svg>`;
  if (i.kind === 'cue') return svg(`<g transform="rotate(-9 60 20)"><rect x="4" y="18.6" width="60" height="3.4" rx="1.4" fill="${a}"/><rect x="62" y="17.4" width="54" height="5.8" rx="2" fill="${b}"/><path d="M62 18l20 2.3-20 2.3z" fill="${c}"/><rect x="88" y="17.4" width="3" height="5.8" fill="${c}"/><rect x="109" y="17.4" width="3" height="5.8" fill="${c}"/></g>`);
  if (i.kind === 'balls') return svg(i.look.map((x, n) => `<circle cx="${32 + n * 28}" cy="20" r="12.5" fill="${x}"/><circle cx="${32 + n * 28}" cy="20" r="5.4" fill="#f6f1e2"${i.id === 'deco' ? ' stroke="#d9b25a" stroke-width="1.6"' : i.id === 'tour' ? ' stroke="#111" stroke-width="1"' : ''}/><ellipse cx="${28 + n * 28}" cy="14.5" rx="3.6" ry="2.2" fill="#fff" opacity=".55"/>`).join(''));
  if (i.kind === 'table') return svg(`<rect x="6" y="4" width="108" height="32" rx="5" fill="${a}"/><rect x="10" y="7.5" width="100" height="25" rx="3" fill="none" stroke="${b}" stroke-width="1.2"/><rect x="15" y="12" width="90" height="16" rx="2" fill="#25634c"/>`);
  return svg(`<rect x="6" y="4" width="108" height="32" rx="6" fill="${a}"/><circle cx="82" cy="21" r="6" fill="#f3ecd9"/><circle cx="40" cy="18" r="6" fill="#d3281f"/>`);
}
