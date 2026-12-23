// The clubs' posters: eight prints drawn here as vector art (nothing from outside; every name is invented).   node tools/club/art.mjs <out dir>
// art.py then ages them a little and writes the sheet the rooms hang (4 across, 2 down, POSTER() in services/jazz/club/clubKit.ts).
import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const sharp = createRequire(fileURLToPath(new URL('../../package.json', import.meta.url)))('sharp');
const out = process.argv[2]; mkdirSync(out, { recursive: true });
let s = 5; const R = (a = 1, b = 0) => { s = (s * 16807) % 2147483647; return b + (a - b) * (s / 2147483647); };
const W = 1024, H = 1488, rect = (x, y, w, h, f, e = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" ${e}/>`, circ = (x, y, r, f, e = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${e}/>`, path = (d, f, e = '') => `<path d="${d}" fill="${f}" ${e}/>`;
const poly = (p, f, e = '') => `<polygon points="${p.map((q) => q.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="${f}" ${e}/>`;
const T = (t, y, size, f, o = {}) => `<text x="${o.x ?? W / 2}" y="${y}" font-family="${o.font ?? 'Futura, Century Gothic, Trebuchet MS, Arial'}" font-weight="${o.w ?? 700}" font-size="${size}" letter-spacing="${o.ls ?? 6}" fill="${f}" text-anchor="${o.a ?? 'middle'}" ${o.fit ? `textLength="${o.fit}" lengthAdjust="spacingAndGlyphs"` : ''}>${t}</text>`;
const rays = (cx, cy, n, a, b, r) => { let o = ''; for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; o += poly([[cx, cy], [cx + Math.cos(t) * r, cy + Math.sin(t) * r], [cx + Math.cos(t + Math.PI / n) * r, cy + Math.sin(t + Math.PI / n) * r]], i % 2 ? a : b); } return o; };
const frame = (body, paper = '#efe5cf') => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${rect(0, 0, W, H, paper)}<svg x="40" y="40" width="${W - 80}" height="${H - 80}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${body}</svg></svg>`;
const trumpet = (c, k = '#1a1208') => path('M120 0 h560 q70 -8 150 -92 v216 q-80 -84 -150 -92 h-560z', c) + rect(84, -8, 44, 48, c, 'rx="8"') + `<rect x="250" y="20" width="250" height="110" rx="54" fill="none" stroke="${c}" stroke-width="26"/>` + [0, 1, 2].map((i) => rect(300 + i * 62, -52, 36, 150, k, 'rx="8"') + rect(296 + i * 62, -80, 44, 22, c, 'rx="6"')).join('');
const bass = (c, k) => path('M0 -260 q-120 20 -110 140 q6 64 48 92 q-78 44 -72 164 q6 140 134 146 q128 -6 134 -146 q6 -120 -72 -164 q42 -28 48 -92 q10 -120 -110 -140z', c) + rect(-15, -620, 30, 400, k) + rect(-30, -670, 60, 64, k) + [-10, -3, 4, 11].map((x) => rect(x - 1, -610, 2, 800, '#f3e2b8')).join('') + path('M-74 30 q-28 44 0 92 M74 30 q28 44 0 92', 'none', `stroke="${k}" stroke-width="8"`) + rect(-4, 280, 8, 90, k);
const keys = (x, y, w, h, n) => rect(x, y, w, h, '#f4ecd8') + Array.from({ length: n }, (_, i) => rect(x + (i * w) / n, y, 2, h, '#1a1410') + ([0, 1, 3, 4, 5].includes(i % 7) ? rect(x + ((i + 0.68) * w) / n, y, (w / n) * 0.62, h * 0.6, '#14100c') : '')).join('');
const P = {
  // the cellar: a blue lantern over a stair down
  cellar: (() => { let b = rect(0, 0, W, H, '#0b1736') + rays(512, 470, 26, '#0b1736', '#12285a', 1500) + circ(512, 470, 270, '#1b4590') + circ(512, 470, 200, '#3c80d2') + circ(512, 470, 120, '#c4e4ff');
    b += path('M428 330 h168 l28 42 v190 l-28 46 h-168 l-28 -46 v-190z', 'none', 'stroke="#e6b04a" stroke-width="17"') + rect(468, 290, 88, 36, '#e6b04a') + `<path d="M468 290 q44 -84 88 0" fill="none" stroke="#e6b04a" stroke-width="13"/>` + rect(505, 330, 14, 278, '#e6b04a');
    for (let i = 0; i < 7; i++) b += poly([[250 + i * 30, 1180 - i * 52], [774 - i * 30, 1180 - i * 52], [774 - i * 30 - 22, 1128 - i * 52], [250 + i * 30 + 22, 1128 - i * 52]], i % 2 ? '#15306a' : '#0e2150');
    return b + rect(0, 1200, W, 288, '#081026') + T('THE BLUE CELLAR', 1318, 104, '#c4e4ff', { fit: 880 }) + T('AFTER HOURS · DOWN THE STAIR', 1402, 44, '#e6b04a', { w: 600, ls: 8 }); })(),
  // the dance hall: a horn over the river and a crescent moon
  crescent: (() => { let b = rect(0, 0, W, H, '#e8d9b4') + circ(700, 380, 250, '#c2482b') + circ(790, 330, 230, '#e8d9b4'); for (let i = 0; i < 9; i++) b += rect(0, 760 + i * 46, W, 24, i % 2 ? '#1d4a5c' : '#2c6c7c');
    b += rect(0, 1140, W, 80, '#1d4a5c') + `<g transform="translate(90 620) rotate(-14)">${trumpet('#b8862c')}</g>`; s = 4; for (let i = 0; i < 16; i++) b += circ(R(940, 60), R(560, 80), R(9, 3), '#1d4a5c');
    return b + rect(0, 1200, W, 288, '#1d4a5c') + T('CRESCENT', 1318, 150, '#e8d9b4', { fit: 880 }) + T('DANCE HALL · STOMP NIGHT SATURDAYS', 1402, 40, '#f0b45a', { w: 600, ls: 6 }); })(),
  // the ballroom: a night of stars over a stepped bandshell
  starlight: (() => { let b = rect(0, 0, W, H, '#10173a'); s = 11; for (let i = 0; i < 90; i++) { const x = R(W), y = R(900), r = R(5, 1.2); b += circ(x, y, r, i % 5 ? '#f3e7c0' : '#e6b04a'); }
    for (const [x, y, q] of [[250, 250, 44], [760, 180, 60], [600, 520, 34]]) b += poly([[x, y - q], [x + q * 0.22, y - q * 0.22], [x + q, y], [x + q * 0.22, y + q * 0.22], [x, y + q], [x - q * 0.22, y + q * 0.22], [x - q, y], [x - q * 0.22, y - q * 0.22]], '#fbf1cf');
    for (let i = 0; i < 6; i++) b += `<path d="M${512 - 470 + i * 62} 1200 A${470 - i * 62} ${520 - i * 70} 0 0 1 ${512 + 470 - i * 62} 1200" fill="${i % 2 ? '#10173a' : '#d9a441'}"/>`;
    return b + rect(0, 1200, W, 288, '#d9a441') + T('STARLIGHT', 1316, 144, '#10173a', { fit: 880 }) + T('BALLROOM · SIXTEEN PIECE ORCHESTRA', 1402, 40, '#10173a', { w: 700, ls: 5 }); })(),
  // the theatre: a curtain, a marquee of bulbs
  marquee: (() => { let b = rect(0, 0, W, H, '#5a0f1e'); for (let i = 0; i < 16; i++) b += rect(i * 64, 0, 34, 1200, i % 2 ? '#6e1526' : '#47091a') + path(`M${i * 64} 0 q32 90 64 0z`, '#e6bf62');
    b += rect(150, 300, 724, 560, '#120a10', 'rx="18"'); for (let i = 0; i < 20; i++) b += circ(176 + i * 35.4, 326, 11, '#ffe9ad') + circ(176 + i * 35.4, 834, 11, '#ffe9ad'); for (let i = 1; i < 14; i++) b += circ(176, 326 + i * 36.3, 11, '#ffe9ad') + circ(848, 326 + i * 36.3, 11, '#ffe9ad');
    b += T('MIDNIGHT', 560, 118, '#ffe9ad', { fit: 560 }) + T('REVUE', 700, 150, '#e6bf62', { fit: 520 }) + T('A NEW SHOW NIGHTLY', 790, 38, '#ffe9ad', { w: 500, ls: 8 });
    return b + rect(0, 1200, W, 288, '#120a10') + T('THE MARQUEE', 1316, 118, '#e6bf62', { fit: 880 }) + T('THEATRE · LAFAYETTE AT NINTH', 1402, 42, '#ffe9ad', { w: 600, ls: 8 }); })(),
  // the bass player
  bassman: (() => { let b = rect(0, 0, W, H, '#d8732e') + rays(512, 700, 18, '#d8732e', '#e08a3e', 1600) + circ(512, 640, 330, '#f1c868') + `<g transform="translate(512 760) rotate(8) scale(1.12)">${bass('#3a1712', '#1b0b09')}</g>`;
    return b + rect(0, 1200, W, 288, '#1b0b09') + T('WALKING', 1312, 132, '#f1c868', { fit: 860 }) + T('THE HOUSE TRIO · NO COVER MONDAYS', 1402, 40, '#efe5cf', { w: 600, ls: 6 }); })(),
  // the piano
  ivories: (() => { let b = rect(0, 0, W, H, '#17263d'); for (let i = 0; i < 12; i++) b += poly([[-300, 1050 - i * 88], [1400, 380 - i * 110], [1400, 440 - i * 110], [-300, 1098 - i * 88]], ['#e6a02e', '#17263d', '#c2482b', '#17263d', '#efe5cf', '#17263d'][i % 6]);
    b += `<g transform="rotate(-20 512 800)">${keys(-200, 700, 1500, 260, 21)}${rect(-200, 660, 1500, 44, '#0c0f16')}</g>`;
    return b + rect(0, 1200, W, 288, '#efe5cf') + T('EIGHTY EIGHT', 1312, 112, '#17263d', { fit: 880 }) + T('STRIDE · BOOGIE · BLUES · NIGHTLY AT TEN', 1402, 36, '#c2482b', { w: 700, ls: 4 }); })(),
  // the singer's microphone
  torch: (() => { let b = rect(0, 0, W, H, '#1c1030') + poly([[512, -60], [60, 1200], [964, 1200]], '#3a2462') + poly([[512, -60], [260, 1200], [764, 1200]], '#5a3a8c') + `<ellipse cx="512" cy="1190" rx="330" ry="46" fill="#7a57b0"/>`;
    b += rect(498, 720, 28, 480, '#d9c9a0') + rect(430, 1170, 164, 26, '#d9c9a0', 'rx="12"') + `<circle cx="512" cy="560" r="150" fill="none" stroke="#d9c9a0" stroke-width="16"/>` + rect(440, 440, 144, 240, '#e8dcba', 'rx="40"') + [0, 1, 2, 3, 4, 5, 6].map((i) => rect(452, 462 + i * 30, 120, 10, '#1c1030')).join('') + [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => `<path d="M${512 + x * 106} ${560 + y * 106} L${512 + x * 62} ${560 + y * 86}" stroke="#d9c9a0" stroke-width="6"/>`).join('');
    return b + rect(0, 1200, W, 288, '#e8dcba') + T('TORCH SONGS', 1312, 116, '#1c1030', { fit: 880 }) + T('LATE SET · THE BLUE LANTERN ROOMS', 1402, 40, '#5a3a8c', { w: 700, ls: 6 }); })(),
  // the four rooms: one lantern, the city behind
  lantern: (() => { let b = rect(0, 0, W, H, '#efe5cf') + circ(512, 520, 360, '#1d4a94'); s = 77; for (let i = 0; i < 12; i++) { const x = i * 86 - 6, w = R(92, 60), t = R(900, 560); b += rect(x, t, w, 1200 - t, i % 2 ? '#0c1a38' : '#132a57'); for (let q = t + 24; q < 1170; q += 36) for (let k = 10; k < w - 16; k += 24) if (R() > 0.5) b += rect(x + k, q, 10, 18, '#f7d27a'); }
    b += path('M412 250 h200 l34 50 v230 l-34 56 h-200 l-34 -56 v-230z', '#bfe2ff', 'stroke="#e6b04a" stroke-width="20"') + rect(462, 204, 100, 42, '#e6b04a') + `<path d="M462 204 q50 -96 100 0" fill="none" stroke="#e6b04a" stroke-width="15"/>` + rect(503, 250, 18, 336, '#e6b04a') + rect(378, 408, 268, 16, '#e6b04a');
    return b + rect(0, 1200, W, 288, '#0c1a38') + T('BLUE LANTERN', 1316, 116, '#bfe2ff', { fit: 880 }) + T('JAZZ EVERY NIGHT · FOUR ROOMS', 1402, 44, '#e6b04a', { w: 600, ls: 6 }); })(),
};
const names = Object.keys(P);
await Promise.all(names.map((n) => sharp(Buffer.from(frame(P[n]))).png().toFile(`${out}/${n}.png`)));
await sharp({ create: { width: 2048, height: 1488, channels: 3, background: '#444' } }).composite(await Promise.all(names.map(async (n, i) => ({ input: await sharp(`${out}/${n}.png`).resize(512, 744).toBuffer(), left: (i % 4) * 512, top: (i >> 2) * 744 })))).png().toFile(out + '/sheet.png');
console.log(names.join(' '));
