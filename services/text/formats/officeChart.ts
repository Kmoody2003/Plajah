// formats/officeChart — Office charts (DrawingML c:chartSpace, used by Word, PowerPoint and
// Excel) and SmartArt drawings (dsp:drawing) → SVG pictures.
//
// A chart part carries its numbers in caches (c:strCache / c:numCache) beside the reference to
// its embedded workbook, so the chart can be drawn without the workbook: column/bar (clustered,
// stacked, 100%), line, area, pie/doughnut and scatter. SmartArt keeps a pre-laid-out drawing
// (shapes with positions, fills and text) that Word itself renders; it is drawn shape by shape.

import { type XmlElement, find, kid, kids, parseXml, textOf, escapeXml } from './xml';
import type { MediaShape } from '../document/types';

export type ThemeColors = Record<string, string>;
const OFFICE: ThemeColors = { accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', tx1: '000000', bg1: 'FFFFFF', tx2: '44546A', bg2: 'E7E6E6', hlink: '0563C1' };

export function readThemeColors(themeXml: string | null): ThemeColors {
  const out: ThemeColors = { ...OFFICE };
  if (!themeXml) return out;
  const scheme = find(parseXml(themeXml), 'a:clrScheme')[0];
  for (const c of kids(scheme)) {
    const name = c.name.replace(/^a:/, '');
    const v = kid(c, 'a:srgbClr')?.attrs.val || kid(c, 'a:sysClr')?.attrs.lastClr;
    if (v) out[name] = v;
  }
  out.tx1 = out.dk1; out.bg1 = out.lt1; out.tx2 = out.dk2; out.bg2 = out.lt2;
  return out;
}

/** a:solidFill / a:srgbClr / a:schemeClr (with lumMod/lumOff/tint/shade) → #rrggbb. */
export function colorOf(el: XmlElement | undefined, theme: ThemeColors): string | undefined {
  if (!el) return undefined;
  const c = kid(el, 'a:srgbClr') || kid(el, 'a:schemeClr') || kid(el, 'a:sysClr') || kid(el, 'a:prstClr') || (/^a:(srgbClr|schemeClr|sysClr|prstClr)$/.test(el.name) ? el : undefined);
  if (!c) return undefined;
  let hex = c.name === 'a:srgbClr' ? c.attrs.val : c.name === 'a:schemeClr' ? theme[c.attrs.val] : c.name === 'a:sysClr' ? c.attrs.lastClr : ({ black: '000000', white: 'FFFFFF', red: 'FF0000', green: '00FF00', blue: '0000FF', gray: '808080' } as Record<string, string>)[c.attrs.val];
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return undefined;
  let [r, g, b] = [0, 2, 4].map(i => parseInt(hex!.slice(i, i + 2), 16) / 255);
  // HSL luminance modifiers, as Office applies them.
  const lumMod = num(kid(c, 'a:lumMod')?.attrs.val), lumOff = num(kid(c, 'a:lumOff')?.attrs.val);
  const tint = num(kid(c, 'a:tint')?.attrs.val), shade = num(kid(c, 'a:shade')?.attrs.val);
  if (lumMod !== undefined || lumOff !== undefined) {
    const [h, s, l] = rgbToHsl(r, g, b);
    const l2 = Math.min(1, Math.max(0, l * ((lumMod ?? 100000) / 100000) + (lumOff ?? 0) / 100000));
    [r, g, b] = hslToRgb(h, s, l2);
  }
  if (tint !== undefined) { const t = tint / 100000; [r, g, b] = [r, g, b].map(v => v * t + (1 - t)); }
  if (shade !== undefined) { const t = shade / 100000; [r, g, b] = [r, g, b].map(v => v * t); }
  return '#' + [r, g, b].map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
}
const num = (s: string | undefined) => (s == null ? undefined : Number.isFinite(+s) ? +s : undefined);
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

const esc = (s: string) => escapeXml(s);
const f1 = (n: number) => Math.round(n * 10) / 10;

// ── Charts ────────────────────────────────────────────────────────────────────────────────────

interface Series { name: string; cats: string[]; vals: number[]; xs?: number[]; color: string }

function cacheStrings(el: XmlElement | undefined): string[] {
  const cache = el && (find(el, 'c:strCache')[0] || find(el, 'c:numCache')[0] || find(el, 'c:multiLvlStrCache')[0]);
  if (!cache) return [];
  const out: string[] = [];
  for (const pt of find(cache, 'c:pt')) out[+(pt.attrs.idx || 0)] = textOf(kid(pt, 'c:v'));
  if (!out.length) for (const v of find(el!, 'c:v')) out.push(textOf(v));
  return Array.from(out, s => s ?? '');
}
function cacheNumbers(el: XmlElement | undefined): number[] {
  return cacheStrings(el).map(s => (s === '' ? NaN : +s));
}

function niceStep(range: number, ticks = 5): number {
  if (!(range > 0)) return 1;
  const raw = range / ticks, mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}
const fmtNum = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : `${Math.round(v * 100) / 100}`);

/** chartN.xml → an SVG picture of the chart at width × height px. Null if it has no data. */
export function chartToSvg(chartXml: string, width: number, height: number, theme: ThemeColors = OFFICE): string | null {
  const root = parseXml(chartXml);
  const chart = find(root, 'c:chart')[0];
  const plot = kid(chart, 'c:plotArea');
  if (!plot) return null;
  const titleEl = kid(chart, 'c:title');
  let title = titleEl ? find(titleEl, 'a:t').map(textOf).join('') : '';
  const autoDeleted = kid(chart, 'c:autoTitleDeleted')?.attrs.val === '1';
  const W = Math.max(120, width), H = Math.max(80, height);
  const font = 'Calibri, Arial, sans-serif';
  const types = kids(plot).filter(k => /Chart$/.test(k.name) && k.name !== 'c:plotVisOnly');
  if (!types.length) return null;
  const palette = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map(k => '#' + (theme[k] || OFFICE[k]));
  let si = 0;
  const groups = types.map(t => {
    const series: Series[] = kids(t, 'c:ser').map(s => {
      const name = cacheStrings(kid(s, 'c:tx'))[0] || textOf(find(kid(s, 'c:tx') || s, 'c:v')[0]) || `Series ${si + 1}`;
      const color = colorOf(kid(kid(s, 'c:spPr'), 'a:solidFill'), theme) || colorOf(kid(kid(kid(s, 'c:spPr'), 'a:ln'), 'a:solidFill'), theme) || palette[si % palette.length];
      si++;
      const cats = cacheStrings(kid(s, 'c:cat') || kid(s, 'c:xVal'));
      const vals = cacheNumbers(kid(s, 'c:val') || kid(s, 'c:yVal'));
      const xs = kid(s, 'c:xVal') ? cacheNumbers(kid(s, 'c:xVal')) : undefined;
      return { name, cats, vals, xs, color };
    });
    return { type: t.name.replace(/^c:/, ''), el: t, series };
  });
  const all = groups.flatMap(g => g.series);
  if (!all.length || all.every(s => !s.vals.some(Number.isFinite))) return null;
  if (!title && !autoDeleted && all.length === 1) title = all[0].name;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(W)} ${f1(H)}" width="${f1(W)}" height="${f1(H)}" font-family="${font}"><rect width="100%" height="100%" fill="#ffffff"/>`];
  const titleH = title ? 26 : 6;
  if (title) out.push(`<text x="${f1(W / 2)}" y="18" text-anchor="middle" font-size="14" fill="#404040">${esc(title)}</text>`);
  const first = groups[0];
  const legendItems = first.type.startsWith('pie') || first.type.startsWith('doughnut')
    ? (first.series[0]?.cats || []).map((c, i) => ({ name: c, color: colorOf(kid(kid(find(first.el, 'c:dPt').find(d => +(kid(d, 'c:idx')?.attrs.val || -1) === i) || first.el, 'c:spPr'), 'a:solidFill'), theme) || palette[i % palette.length] }))
    : all.map(s => ({ name: s.name, color: s.color }));
  const showLegend = !!kid(chart, 'c:legend') && legendItems.length > 0;
  const legendH = showLegend ? 22 : 0;
  if (showLegend) {
    let x = 0;
    const items = legendItems.map(l => { const w = 18 + Math.min(140, l.name.length * 6.2) + 14; const it = { ...l, x, w }; x += w; return it; });
    let lx = Math.max(6, (W - x) / 2);
    for (const it of items) {
      out.push(`<rect x="${f1(lx)}" y="${f1(H - 15)}" width="9" height="9" fill="${it.color}"/><text x="${f1(lx + 13)}" y="${f1(H - 7)}" font-size="10.5" fill="#595959">${esc(it.name.slice(0, 24))}</text>`);
      lx += it.w;
    }
  }
  const area = { x: 44, y: titleH + 4, w: W - 56, h: H - titleH - legendH - 30 };

  if (first.type === 'pieChart' || first.type === 'pie3DChart' || first.type === 'doughnutChart') {
    const s = first.series[0];
    const vals = s.vals.map(v => (Number.isFinite(v) && v > 0 ? v : 0));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const r = Math.min(area.w, area.h + 20) / 2 - 4, cx = W / 2, cy = area.y + (area.h + 20) / 2;
    const hole = first.type === 'doughnutChart' ? r * ((num(kid(first.el, 'c:holeSize')?.attrs.val) ?? 50) / 100) : 0;
    let a0 = -Math.PI / 2 + ((num(kid(first.el, 'c:firstSliceAng')?.attrs.val) ?? 0) * Math.PI) / 180;
    vals.forEach((v, i) => {
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a: number, rr: number) => `${f1(cx + rr * Math.cos(a))},${f1(cy + rr * Math.sin(a))}`;
      const color = legendItems[i]?.color || palette[i % 6];
      const d = v >= total ? `M${f1(cx - r)},${f1(cy)}a${f1(r)},${f1(r)} 0 1,0 ${f1(2 * r)},0a${f1(r)},${f1(r)} 0 1,0 ${f1(-2 * r)},0Z`
        : hole ? `M${p(a0, r)}A${f1(r)},${f1(r)} 0 ${large} 1 ${p(a1, r)}L${p(a1, hole)}A${f1(hole)},${f1(hole)} 0 ${large} 0 ${p(a0, hole)}Z`
          : `M${f1(cx)},${f1(cy)}L${p(a0, r)}A${f1(r)},${f1(r)} 0 ${large} 1 ${p(a1, r)}Z`;
      out.push(`<path d="${d}" fill="${color}" stroke="#ffffff" stroke-width="1.2"/>`);
      if (v / total > 0.04) {
        const am = (a0 + a1) / 2, lr = hole ? (r + hole) / 2 : r * 0.62;
        out.push(`<text x="${f1(cx + lr * Math.cos(am))}" y="${f1(cy + lr * Math.sin(am) + 4)}" text-anchor="middle" font-size="10.5" fill="#ffffff">${Math.round((v / total) * 100)}%</text>`);
      }
      a0 = a1;
    });
    out.push('</svg>');
    return out.join('');
  }

  // Cartesian charts.
  const horizontal = first.type.startsWith('bar') && kid(first.el, 'c:barDir')?.attrs.val === 'bar';
  const grouping = kid(first.el, 'c:grouping')?.attrs.val || 'clustered';
  const stacked = grouping === 'stacked' || grouping === 'percentStacked';
  const percent = grouping === 'percentStacked';
  const cats = (all.find(s => s.cats.length)?.cats || []).slice();
  const n = Math.max(cats.length, ...all.map(s => s.vals.length));
  while (cats.length < n) cats.push(String(cats.length + 1));
  let min = 0, max = 0;
  if (stacked && first.type.startsWith('bar') || first.type.startsWith('area') && stacked) {
    for (let i = 0; i < n; i++) {
      let pos = 0, neg = 0;
      for (const s of first.series) { const v = s.vals[i]; if (Number.isFinite(v)) { if (v >= 0) pos += v; else neg += v; } }
      if (percent) { max = 100; min = 0; } else { max = Math.max(max, pos); min = Math.min(min, neg); }
    }
  }
  for (const g of groups) if (!(stacked && (g.type.startsWith('bar') || g.type.startsWith('area')))) for (const s of g.series) for (const v of s.vals) if (Number.isFinite(v)) { max = Math.max(max, v); min = Math.min(min, v); }
  const xsAll = all.flatMap(s => s.xs || []).filter(Number.isFinite);
  const scatter = first.type === 'scatterChart' && xsAll.length > 0;
  const step = niceStep(max - min);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step || step;
  const valAxisLen = horizontal ? area.w : area.h;
  const vpos = (v: number) => ((v - lo) / (hi - lo || 1)) * valAxisLen;
  // Grid and value labels.
  for (let v = lo; v <= hi + step / 2; v += step) {
    const p = vpos(v);
    if (horizontal) out.push(`<line x1="${f1(area.x + p)}" y1="${f1(area.y)}" x2="${f1(area.x + p)}" y2="${f1(area.y + area.h)}" stroke="#d9d9d9" stroke-width="0.75"/><text x="${f1(area.x + p)}" y="${f1(area.y + area.h + 13)}" text-anchor="middle" font-size="10" fill="#595959">${esc(fmtNum(v))}${percent ? '%' : ''}</text>`);
    else out.push(`<line x1="${f1(area.x)}" y1="${f1(area.y + area.h - p)}" x2="${f1(area.x + area.w)}" y2="${f1(area.y + area.h - p)}" stroke="#d9d9d9" stroke-width="0.75"/><text x="${f1(area.x - 5)}" y="${f1(area.y + area.h - p + 3.5)}" text-anchor="end" font-size="10" fill="#595959">${esc(fmtNum(v))}${percent ? '%' : ''}</text>`);
  }
  const catLen = horizontal ? area.h : area.w;
  const band = catLen / Math.max(1, n);
  const catCenter = (i: number) => band * i + band / 2;
  for (let i = 0; i < n; i++) {
    const label = esc(String(cats[i]).slice(0, 18));
    if (horizontal) out.push(`<text x="${f1(area.x - 5)}" y="${f1(area.y + catCenter(i) + 3.5)}" text-anchor="end" font-size="10" fill="#595959">${label}</text>`);
    else if (!scatter && (n <= 16 || i % Math.ceil(n / 16) === 0)) out.push(`<text x="${f1(area.x + catCenter(i))}" y="${f1(area.y + area.h + 13)}" text-anchor="middle" font-size="10" fill="#595959">${label}</text>`);
  }
  const zero = vpos(Math.max(lo, Math.min(hi, 0)));
  for (const g of groups) {
    if (g.type.startsWith('bar')) {
      const ser = g.series;
      const gap = (num(kid(g.el, 'c:gapWidth')?.attrs.val) ?? 150) / 100;
      const slots = stacked ? 1 : ser.length;
      const bw = band / (slots + gap);
      const base: number[] = Array(n).fill(0), baseNeg: number[] = Array(n).fill(0);
      ser.forEach((s, k) => {
        for (let i = 0; i < n; i++) {
          let v = s.vals[i];
          if (!Number.isFinite(v)) continue;
          if (percent) { const tot = ser.reduce((a, x) => a + Math.abs(x.vals[i] || 0), 0) || 1; v = (v / tot) * 100; }
          const start = stacked ? (v >= 0 ? base[i] : baseNeg[i]) : 0;
          if (stacked) { if (v >= 0) base[i] += v; else baseNeg[i] += v; }
          const a = vpos(start), b = vpos(start + v);
          const off = band * i + (band - bw * slots) / 2 + (stacked ? 0 : k * bw);
          const len = Math.abs(b - a), from = Math.min(a, b);
          if (horizontal) out.push(`<rect x="${f1(area.x + from)}" y="${f1(area.y + off)}" width="${f1(len)}" height="${f1(bw * 0.98)}" fill="${s.color}"/>`);
          else out.push(`<rect x="${f1(area.x + off)}" y="${f1(area.y + area.h - from - len)}" width="${f1(bw * 0.98)}" height="${f1(len)}" fill="${s.color}"/>`);
        }
      });
    } else if (g.type.startsWith('line') || g.type.startsWith('area') || g.type === 'scatterChart' || g.type === 'radarChart') {
      const isArea = g.type.startsWith('area');
      const xmin = scatter ? Math.min(...xsAll) : 0, xmax = scatter ? Math.max(...xsAll) : 1;
      const base: number[] = Array(n).fill(0);
      for (const s of g.series) {
        const pts: string[] = [];
        for (let i = 0; i < n; i++) {
          let v = s.vals[i];
          if (!Number.isFinite(v)) continue;
          if (isArea && stacked) { v += base[i]; base[i] = v; }
          const x = scatter && s.xs ? area.x + ((s.xs[i] - xmin) / (xmax - xmin || 1)) * area.w : area.x + catCenter(i);
          pts.push(`${f1(x)},${f1(area.y + area.h - vpos(v))}`);
        }
        if (!pts.length) continue;
        if (isArea) out.push(`<polygon points="${f1(area.x + catCenter(0))},${f1(area.y + area.h - zero)} ${pts.join(' ')} ${f1(area.x + catCenter(n - 1))},${f1(area.y + area.h - zero)}" fill="${s.color}" fill-opacity="0.75"/>`);
        else {
          const markersOnly = g.type === 'scatterChart' && kid(g.el, 'c:scatterStyle')?.attrs.val === 'marker';
          if (!markersOnly) out.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.25" stroke-linejoin="round"/>`);
          if (markersOnly || pts.length <= 24) for (const p of pts) { const [x, y] = p.split(','); out.push(`<circle cx="${x}" cy="${y}" r="2.6" fill="${s.color}"/>`); }
        }
      }
    }
  }
  // Axis line at zero.
  if (horizontal) out.push(`<line x1="${f1(area.x + zero)}" y1="${f1(area.y)}" x2="${f1(area.x + zero)}" y2="${f1(area.y + area.h)}" stroke="#bfbfbf"/>`);
  else out.push(`<line x1="${f1(area.x)}" y1="${f1(area.y + area.h - zero)}" x2="${f1(area.x + area.w)}" y2="${f1(area.y + area.h - zero)}" stroke="#bfbfbf"/>`);
  out.push('</svg>');
  return out.join('');
}

// ── SmartArt (the drawing Word saved for it) ──────────────────────────────────────────────────

function shapePath(prst: string, x: number, y: number, w: number, h: number): string {
  const r = Math.min(w, h);
  switch (prst) {
    case 'ellipse': case 'circle': case 'donut': return `<ellipse cx="${f1(x + w / 2)}" cy="${f1(y + h / 2)}" rx="${f1(w / 2)}" ry="${f1(h / 2)}"`;
    case 'roundRect': case 'snipRoundRect': case 'round2SameRect': return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(r * 0.16)}"`;
    case 'rightArrow': { const hh = h * 0.25, head = Math.min(w * 0.4, h * 0.5); return `<polygon points="${f1(x)},${f1(y + hh)} ${f1(x + w - head)},${f1(y + hh)} ${f1(x + w - head)},${f1(y)} ${f1(x + w)},${f1(y + h / 2)} ${f1(x + w - head)},${f1(y + h)} ${f1(x + w - head)},${f1(y + h - hh)} ${f1(x)},${f1(y + h - hh)}"`; }
    case 'leftArrow': { const hh = h * 0.25, head = Math.min(w * 0.4, h * 0.5); return `<polygon points="${f1(x + w)},${f1(y + hh)} ${f1(x + head)},${f1(y + hh)} ${f1(x + head)},${f1(y)} ${f1(x)},${f1(y + h / 2)} ${f1(x + head)},${f1(y + h)} ${f1(x + head)},${f1(y + h - hh)} ${f1(x + w)},${f1(y + h - hh)}"`; }
    case 'downArrow': { const ww = w * 0.25, head = Math.min(h * 0.4, w * 0.5); return `<polygon points="${f1(x + ww)},${f1(y)} ${f1(x + w - ww)},${f1(y)} ${f1(x + w - ww)},${f1(y + h - head)} ${f1(x + w)},${f1(y + h - head)} ${f1(x + w / 2)},${f1(y + h)} ${f1(x)},${f1(y + h - head)} ${f1(x + ww)},${f1(y + h - head)}"`; }
    case 'chevron': case 'homePlate': { const t = Math.min(w * 0.35, h * 0.5); return prst === 'chevron'
      ? `<polygon points="${f1(x)},${f1(y)} ${f1(x + w - t)},${f1(y)} ${f1(x + w)},${f1(y + h / 2)} ${f1(x + w - t)},${f1(y + h)} ${f1(x)},${f1(y + h)} ${f1(x + t)},${f1(y + h / 2)}"`
      : `<polygon points="${f1(x)},${f1(y)} ${f1(x + w - t)},${f1(y)} ${f1(x + w)},${f1(y + h / 2)} ${f1(x + w - t)},${f1(y + h)} ${f1(x)},${f1(y + h)}"`; }
    case 'triangle': return `<polygon points="${f1(x + w / 2)},${f1(y)} ${f1(x + w)},${f1(y + h)} ${f1(x)},${f1(y + h)}"`;
    case 'diamond': return `<polygon points="${f1(x + w / 2)},${f1(y)} ${f1(x + w)},${f1(y + h / 2)} ${f1(x + w / 2)},${f1(y + h)} ${f1(x)},${f1(y + h / 2)}"`;
    case 'hexagon': { const t = w * 0.25; return `<polygon points="${f1(x + t)},${f1(y)} ${f1(x + w - t)},${f1(y)} ${f1(x + w)},${f1(y + h / 2)} ${f1(x + w - t)},${f1(y + h)} ${f1(x + t)},${f1(y + h)} ${f1(x)},${f1(y + h / 2)}"`; }
    case 'line': case 'straightConnector1': return `<line x1="${f1(x)}" y1="${f1(y)}" x2="${f1(x + w)}" y2="${f1(y + h)}"`;
    default: return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}"`;
  }
}

function wrapLines(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if ((line + ' ' + word).trim().length > maxChars && line) { out.push(line); line = word; }
      else line = (line + ' ' + word).trim();
    }
    out.push(line);
  }
  return out;
}

const EMU = 9525;

/** dsp:drawing (SmartArt's saved layout) → shapes in a width × height px box. */
export function smartArtShapes(drawingXml: string, width: number, height: number, theme: ThemeColors = OFFICE): MediaShape[] {
  const root = parseXml(drawingXml);
  const sps = find(root, 'dsp:sp');
  if (!sps.length) return [];
  // Coordinates are EMU in the drawing's own space; fit them to the picture box.
  const boxes = sps.map(sp => {
    const xfrm = find(kid(sp, 'dsp:spPr') || sp, 'a:xfrm')[0];
    const off = kid(xfrm, 'a:off'), ext = kid(xfrm, 'a:ext');
    return { sp, x: (+(off?.attrs.x || 0)) / EMU, y: (+(off?.attrs.y || 0)) / EMU, w: (+(ext?.attrs.cx || 0)) / EMU, h: (+(ext?.attrs.cy || 0)) / EMU, rot: (+(xfrm?.attrs.rot || 0)) / 60000 };
  });
  const maxX = Math.max(...boxes.map(b => b.x + b.w), 1), maxY = Math.max(...boxes.map(b => b.y + b.h), 1);
  const s = Math.min(width / maxX, height / maxY);
  const out: MediaShape[] = [];
  for (const b of boxes) {
    const spPr = kid(b.sp, 'dsp:spPr');
    const prst = kid(spPr, 'a:prstGeom')?.attrs.prst || 'rect';
    const style = kid(b.sp, 'dsp:style');
    const fill = kid(spPr, 'a:noFill') ? 'none' : colorOf(kid(spPr, 'a:solidFill'), theme) || colorOf(kid(style, 'a:fillRef'), theme) || 'none';
    const ln = kid(spPr, 'a:ln');
    const stroke = ln && kid(ln, 'a:noFill') ? 'none' : colorOf(kid(ln, 'a:solidFill'), theme) || colorOf(kid(style, 'a:lnRef'), theme) || 'none';
    const tx = kid(b.sp, 'dsp:txBody');
    const text = tx ? kids(tx, 'a:p').map(p => find(p, 'a:t').map(textOf).join('')).filter(t => t.trim()).join('\n') : '';
    const firstRun = tx ? find(tx, 'a:rPr')[0] : undefined;
    // Font size is in the drawing's own space (1/100 pt), scaled with the shapes.
    const fontSize = Math.max(7, Math.min(28, (((+(firstRun?.attrs.sz || 0) / 100) * 96) / 72 || 14) * s));
    const color = colorOf(kid(firstRun, 'a:solidFill'), theme) || colorOf(kid(style, 'a:fontRef'), theme) || (fill !== 'none' ? '#ffffff' : '#262626');
    out.push({ prst, x: f1(b.x * s), y: f1(b.y * s), w: f1(b.w * s), h: f1(b.h * s), fill, stroke, ...(b.rot ? { rot: f1(b.rot) } : {}), ...(text ? { text, fontSize: f1(fontSize), color } : {}) });
  }
  return out;
}

/** The shapes as one SVG picture. */
export function shapesToSvg(shapes: MediaShape[], width: number, height: number): string {
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(width)} ${f1(height)}" width="${f1(width)}" height="${f1(height)}" font-family="Calibri, Arial, sans-serif">`];
  for (const sh of shapes) {
    const rot = sh.rot ? ` transform="rotate(${sh.rot} ${f1(sh.x + sh.w / 2)} ${f1(sh.y + sh.h / 2)})"` : '';
    if (sh.w > 0 && sh.h > 0 || sh.prst === 'line') out.push(`${shapePath(sh.prst, sh.x, sh.y, sh.w, sh.h)} fill="${sh.fill}" stroke="${sh.stroke}" stroke-width="${sh.stroke === 'none' ? 0 : 1}"${rot}/>`);
    if (!sh.text) continue;
    const size = sh.fontSize || 12;
    const lines = wrapLines(sh.text, Math.max(4, Math.floor(sh.w / (size * 0.52))));
    const lh = size * 1.15;
    let ty = sh.y + sh.h / 2 - (lines.length * lh) / 2 + size * 0.85;
    for (const l of lines) { out.push(`<text x="${f1(sh.x + sh.w / 2)}" y="${f1(ty)}" text-anchor="middle" font-size="${f1(size)}" fill="${sh.color || '#262626'}">${esc(l)}</text>`); ty += lh; }
  }
  out.push('</svg>');
  return out.join('');
}

/** dsp:drawing (SmartArt's saved layout) → SVG at width × height px. Null if it has no shapes. */
export function smartArtToSvg(drawingXml: string, width: number, height: number, theme: ThemeColors = OFFICE): string | null {
  const shapes = smartArtShapes(drawingXml, width, height, theme);
  return shapes.length ? shapesToSvg(shapes, width, height) : null;
}

/** Polygon points (box-relative px) for the preset shapes that aren't rectangles or ellipses. */
export function shapePolygon(prst: string, w: number, h: number): number[] | null {
  const m = shapePath(prst, 0, 0, w, h).match(/points="([^"]+)"/);
  return m ? m[1].trim().split(/[\s,]+/).map(Number) : null;
}

/** SmartArt with no saved drawing: its text points as an indented outline (data model). */
export function smartArtText(dataXml: string): string[] {
  const root = parseXml(dataXml);
  return find(root, 'dgm:pt').filter(pt => !pt.attrs.type || pt.attrs.type === 'node').map(pt => find(pt, 'a:t').map(textOf).join('').trim()).filter(Boolean);
}
