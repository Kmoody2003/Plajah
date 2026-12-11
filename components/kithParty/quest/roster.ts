/**
 * Kith Quest roster — the ten party Kith plus Tutto, the crimson phoenix kaiju from Plajah TV.
 * Tutto lives here (not in the party catalog) so the other Kith Party games are unchanged.
 */
import {CHARACTERS, portrait, type Character} from '../catalog';

export const TUTTO: Character = {
 id: 'tutto', name: 'Tutto', title: 'The phoenix maker',
 bio: 'Flame-feather frill, phoenix wings and a tablet full of plans. Falls down, rises brighter.',
 color: '#d51f55', accent: '#ffc23f', fin: '#ff6a2a', mark: '✹', shape: 10,
};

export const QUEST_KITH: Character[] = [...CHARACTERS, TUTTO];
export const questCharacter = (id: string): Character => QUEST_KITH.find(c => c.id === id) || CHARACTERS[0];

/** Tutto drawn in the same 300×360 sticker style as the species portraits. */
export function tuttoSvg(): string {
 const flame = (d: string, fill: string) => `<path d="${d}" fill="${fill}"/>`;
 const e = (x: number, y: number, rx: number, ry: number, fill: string) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
 const wings =
  // phoenix wings: layered flame feathers
  flame('M110 220Q40 170 14 110Q52 128 66 120Q44 96 46 70Q78 104 96 108Q86 84 92 60Q118 110 132 196Z', 'url(#wg)') +
  flame('M190 220Q260 170 286 110Q248 128 234 120Q256 96 254 70Q222 104 204 108Q214 84 208 60Q182 110 168 196Z', 'url(#wg)') +
  flame('M112 214Q70 180 52 140Q80 150 96 146Q84 128 86 110Q108 140 126 196Z', '#ffc23f88') +
  flame('M188 214Q230 180 248 140Q220 150 204 146Q216 128 214 110Q192 140 174 196Z', '#ffc23f88');
 const tail = flame('M196 288Q250 300 268 268Q262 300 282 306Q254 330 214 318Q196 312 186 300Z', 'url(#wg)');
 const body =
  e(150, 262, 64, 62, 'url(#sk)') +
  // black turtleneck
  `<path d="M94 236Q150 212 206 236Q214 280 196 312Q150 330 104 312Q86 280 94 236Z" fill="#17121c"/>` +
  `<path d="M108 230Q150 214 192 230Q192 244 150 246Q108 244 108 230Z" fill="#241c2c"/>` +
  // feet
  e(118, 318, 24, 14, '#97104a') + e(182, 318, 24, 14, '#97104a') +
  // tablet held in front
  `<rect x="160" y="258" width="50" height="38" rx="6" fill="#2a2a36" transform="rotate(-10 185 277)"/>` +
  `<rect x="165" y="262" width="40" height="28" rx="3" fill="#7fe8ff" opacity=".85" transform="rotate(-10 185 277)"/>` +
  e(176, 288, 13, 11, '#d51f55');
 const head =
  // flame-feather frill behind the head
  flame('M84 150Q60 110 80 70Q90 100 104 104Q98 70 122 40Q124 80 140 86Q142 52 166 34Q164 74 178 86Q190 56 218 52Q204 86 214 102Q234 88 236 64Q246 112 214 156Z', 'url(#fr)') +
  e(150, 160, 72, 66, 'url(#sk)') +
  // face mask
  `<path d="M92 156Q120 146 150 168Q182 146 208 156Q212 214 150 222Q90 214 92 156Z" fill="#fbe4c4"/>` +
  // eyes
  `<path d="M104 150Q126 160 142 164Q140 190 120 189Q102 184 104 150Z M158 164Q174 160 196 150Q198 184 180 189Q160 190 158 164Z" fill="#ffc23f"/>` +
  e(124, 172, 7, 12, '#18172b') + e(176, 172, 7, 12, '#18172b') + e(122, 168, 2, 4, '#fff') + e(174, 168, 2, 4, '#fff') +
  `<path d="M144 194Q150 190 156 194L150 199Z" fill="#29233c"/>` +
  `<path d="M138 206Q150 214 162 206" fill="none" stroke="#29233c" stroke-width="3" stroke-linecap="round"/>` +
  // gold gem on the brow
  `<path d="M150 118L160 132L150 146L140 132Z" fill="#ffd34a" stroke="#fff3b0" stroke-width="2"/>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="360" viewBox="0 0 300 360"><defs>` +
  `<radialGradient id="sk" cx=".3" cy=".22" r=".85"><stop stop-color="#ff6a8a"/><stop offset=".45" stop-color="#d51f55"/><stop offset="1" stop-color="#860f52"/></radialGradient>` +
  `<linearGradient id="wg" x2=".4" y2="1"><stop stop-color="#ffc23f"/><stop offset=".5" stop-color="#f4623a"/><stop offset="1" stop-color="#c71b5c"/></linearGradient>` +
  `<linearGradient id="fr" x1="0" y1="1" x2="0" y2="0"><stop stop-color="#b5145a"/><stop offset=".6" stop-color="#e0204f"/><stop offset="1" stop-color="#ffc23f"/></linearGradient>` +
  `</defs>${e(150, 335, 89, 11, '#09061133')}${wings}${tail}${body}${head}</svg>`;
}

export const questPortrait = (c: Character): string =>
 c.id === 'tutto' ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(tuttoSvg())}` : portrait(c);
