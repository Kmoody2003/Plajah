// Channel 8.9 Blue Lantern: Art Deco surface pictures for the club, painted once with the canvas 2D
// API (native drawing, a few ms each) instead of per-pixel noise in JS. The jazz band renders on
// the same CPU, so nothing here loops over pixels: plank lines, sunburst rays, chevrons, fan
// etchings and soft glow sprites are all paths and gradients.

import * as THREE from 'three';

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function memo(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Dark herringbone-free plank floor: 8 boards across the tile, staggered butt joints, soft grain. */
export function plankFloorTexture(): THREE.Texture {
  return memo('planks', () => {
    const [c, g] = canvas(512, 512);
    const r = rand(7);
    const boards = 8;
    const bw = 512 / boards;
    for (let b = 0; b < boards; b++) {
      let y = -r() * 300;
      while (y < 512) {
        const len = 180 + r() * 260;
        const tone = 0.72 + r() * 0.28;
        const grad = g.createLinearGradient(b * bw, 0, (b + 1) * bw, 0);
        grad.addColorStop(0, `rgb(${Math.round(150 * tone)},${Math.round(104 * tone)},${Math.round(66 * tone)})`);
        grad.addColorStop(0.5, `rgb(${Math.round(170 * tone)},${Math.round(120 * tone)},${Math.round(76 * tone)})`);
        grad.addColorStop(1, `rgb(${Math.round(140 * tone)},${Math.round(96 * tone)},${Math.round(60 * tone)})`);
        g.fillStyle = grad;
        g.fillRect(b * bw, y, bw, len);
        // grain streaks
        g.strokeStyle = 'rgba(60,34,18,0.18)';
        g.lineWidth = 1;
        for (let k = 0; k < 7; k++) {
          const gx = b * bw + 4 + r() * (bw - 8);
          g.beginPath();
          g.moveTo(gx, y);
          g.bezierCurveTo(gx + (r() - 0.5) * 8, y + len * 0.33, gx + (r() - 0.5) * 8, y + len * 0.66, gx + (r() - 0.5) * 6, y + len);
          g.stroke();
        }
        g.fillStyle = 'rgba(10,6,4,0.85)';
        g.fillRect(b * bw, y + len - 1.5, bw, 1.5);
        y += len;
      }
      g.fillStyle = 'rgba(10,6,4,0.9)';
      g.fillRect(b * bw, 0, 1.5, 512);
    }
    return toTexture(c, true, true);
  });
}

/** Parquet dance floor: squares of alternating grain with a brass-inlaid border pattern. */
export function parquetTexture(): THREE.Texture {
  return memo('parquet', () => {
    const [c, g] = canvas(512, 512);
    const n = 8;
    const s = 512 / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const odd = (i + j) % 2;
        g.fillStyle = odd ? '#a87a4c' : '#8a5f38';
        g.fillRect(i * s, j * s, s, s);
        g.strokeStyle = odd ? 'rgba(70,40,20,0.25)' : 'rgba(60,34,16,0.25)';
        for (let k = 1; k < 6; k++) {
          g.beginPath();
          if (odd) { g.moveTo(i * s + (k * s) / 6, j * s); g.lineTo(i * s + (k * s) / 6, j * s + s); }
          else { g.moveTo(i * s, j * s + (k * s) / 6); g.lineTo(i * s + s, j * s + (k * s) / 6); }
          g.stroke();
        }
        g.strokeStyle = 'rgba(20,12,6,0.8)';
        g.strokeRect(i * s + 0.5, j * s + 0.5, s - 1, s - 1);
      }
    }
    return toTexture(c, true, true);
  });
}

/**
 * The bandshell picture: gold sunburst rays fanning from the bottom centre, framed by stepped
 * arcs, on deep lacquer blue. Mapped across the curved shell (u around, v up).
 */
export function sunburstTexture(): THREE.Texture {
  return memo('sunburst', () => {
    const [c, g] = canvas(1024, 512);
    const bg = g.createLinearGradient(0, 0, 0, 512);
    bg.addColorStop(0, '#0a1024');
    bg.addColorStop(1, '#141c38');
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, 512);
    const cx = 512, cy = 540;
    const rays = 30;
    for (let i = 0; i < rays; i++) {
      const a0 = Math.PI + (i / rays) * Math.PI;
      const a1 = a0 + (Math.PI / rays) * 0.5;
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, 900, a0, a1);
      g.closePath();
      const grd = g.createRadialGradient(cx, cy, 40, cx, cy, 700);
      grd.addColorStop(0, 'rgba(232,190,110,0.85)');
      grd.addColorStop(1, 'rgba(160,120,60,0.25)');
      g.fillStyle = grd;
      g.fill();
    }
    // stepped arcs
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(cx, cy, 150 + k * 34, Math.PI, 2 * Math.PI);
      g.strokeStyle = k % 2 ? 'rgba(240,206,130,0.9)' : 'rgba(12,16,34,0.95)';
      g.lineWidth = k % 2 ? 6 : 14;
      g.stroke();
    }
    g.beginPath();
    g.arc(cx, cy, 140, Math.PI, 2 * Math.PI);
    g.fillStyle = '#0b1128';
    g.fill();
    return toTexture(c, true, false);
  });
}

/** Chevron frieze: brass zigzags and stepped triangles on black lacquer, tiling horizontally. */
export function chevronTexture(): THREE.Texture {
  return memo('chevron', () => {
    const [c, g] = canvas(512, 128);
    g.fillStyle = '#08080b';
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#e0b866';
    g.lineWidth = 5;
    for (const yo of [36, 92]) {
      g.beginPath();
      for (let i = 0; i <= 16; i++) {
        const x = i * 32;
        const y = yo + (i % 2 ? -16 : 16);
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    g.fillStyle = '#c99a48';
    for (let i = 0; i < 8; i++) {
      const x = i * 64 + 32;
      g.beginPath();
      g.moveTo(x - 10, 64); g.lineTo(x, 50); g.lineTo(x + 10, 64); g.lineTo(x, 78);
      g.closePath();
      g.fill();
    }
    g.fillStyle = '#e0b866';
    g.fillRect(0, 0, 512, 4);
    g.fillRect(0, 124, 512, 4);
    return toTexture(c, true, true);
  });
}

/** Antique mirror: faint silvering blooms and an etched deco fan, for the back bar (roughness map). */
export function mirrorEtchTexture(): THREE.Texture {
  return memo('mirror', () => {
    const [c, g] = canvas(512, 256);
    g.fillStyle = '#101010';
    g.fillRect(0, 0, 512, 256);
    const r = rand(31);
    for (let i = 0; i < 26; i++) {
      const x = r() * 512, y = r() * 256, rad = 10 + r() * 40;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, 'rgba(120,120,120,0.5)');
      grd.addColorStop(1, 'rgba(120,120,120,0)');
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // etched fan in each panel third
    g.strokeStyle = 'rgba(200,200,200,0.85)';
    g.lineWidth = 2;
    for (const cx of [85, 256, 427]) {
      for (let k = 0; k < 9; k++) {
        const a = Math.PI + (k / 8) * Math.PI;
        g.beginPath();
        g.moveTo(cx, 200);
        g.lineTo(cx + Math.cos(a) * 70, 200 + Math.sin(a) * 70);
        g.stroke();
      }
      g.beginPath();
      g.arc(cx, 200, 70, Math.PI, 2 * Math.PI);
      g.stroke();
    }
    // panel seams
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(170, 0, 2, 256);
    g.fillRect(340, 0, 2, 256);
    return toTexture(c, false, false);
  });
}

/** A soft round glow (additive sprite / light pool). White; tint through the material colour. */
export function glowTexture(): THREE.Texture {
  return memo('glow', () => {
    const [c, g] = canvas(128, 128);
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.1)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return toTexture(c, false, false);
  });
}

/** Spot beam falloff along a cone (v: 0 at the lamp, 1 at the floor) with soft sides (u around). */
export function beamTexture(): THREE.Texture {
  return memo('beam', () => {
    const [c, g] = canvas(64, 256);
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, 'rgba(255,255,255,0.0)');
    grd.addColorStop(0.06, 'rgba(255,255,255,0.9)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    grd.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 256);
    return toTexture(c, false, false);
  });
}

/** Slow drifting smoke: a few soft blobs, for haze billboards. */
export function smokeTexture(): THREE.Texture {
  return memo('smoke', () => {
    const [c, g] = canvas(256, 256);
    const r = rand(77);
    for (let i = 0; i < 22; i++) {
      const x = 50 + r() * 156, y = 50 + r() * 156, rad = 30 + r() * 60;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, 'rgba(255,255,255,0.16)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
    }
    // fade to the edge so the quad never shows
    const edge = g.createRadialGradient(128, 128, 60, 128, 128, 128);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = edge;
    g.fillRect(0, 0, 256, 256);
    return toTexture(c, false, false);
  });
}

/** Velvet curtain folds: vertical light/dark bands (theatre curtain, banquettes). */
export function curtainTexture(): THREE.Texture {
  return memo('curtain', () => {
    const [c, g] = canvas(256, 64);
    for (let x = 0; x < 256; x++) {
      const k = 0.55 + 0.45 * Math.pow(Math.sin((x / 256) * Math.PI * 8), 2);
      const v = Math.round(255 * k);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, 0, 1, 64);
    }
    return toTexture(c, true, true);
  });
}

/** A band front: lacquer panel with a brass deco monogram fan, for the big-band music stands. */
export function bandFrontTexture(): THREE.Texture {
  return memo('bandfront', () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = '#0a0c18';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#e2bb68';
    g.lineWidth = 6;
    g.strokeRect(12, 12, 232, 232);
    g.lineWidth = 3;
    for (let k = 0; k < 7; k++) {
      const a = Math.PI + (k / 6) * Math.PI;
      g.beginPath();
      g.moveTo(128, 190);
      g.lineTo(128 + Math.cos(a) * 90, 190 + Math.sin(a) * 90);
      g.stroke();
    }
    g.beginPath();
    g.arc(128, 190, 90, Math.PI, 2 * Math.PI);
    g.stroke();
    g.fillStyle = '#e2bb68';
    g.font = 'bold 40px Georgia, serif';
    g.textAlign = 'center';
    g.fillText('BL', 128, 232);
    return toTexture(c, true, false);
  });
}

/** The kick drum's front head: a cream calfskin head carrying the Plajah chevron in its brand sweep (purple, magenta,
 *  orange; the same mark as components/elevate/vellum.tsx EvPlajahMark), drawn here so it needs no image file. */
export function kickLogoTexture(): THREE.Texture {
  return memo('kicklogo', () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    // the head: warm cream, a touch darker toward the hoop, with a thin black printed ring
    const head = g.createRadialGradient(S / 2, S / 2, S * 0.05, S / 2, S / 2, S / 2);
    head.addColorStop(0, '#f3ead6');
    head.addColorStop(0.8, '#e9dcc0');
    head.addColorStop(1, '#cdbb98');
    g.fillStyle = head;
    g.fillRect(0, 0, S, S);
    g.strokeStyle = '#141018';
    g.lineWidth = S * 0.018;
    g.beginPath();
    g.arc(S / 2, S / 2, S * 0.43, 0, Math.PI * 2);
    g.stroke();
    // the chevron: path M30 20 L70 50 L30 80 in a 100-unit box, stroke 18, round caps and join
    const box = S * 0.5, ox = S / 2 - box * 0.5, oy = S * 0.4 - box * 0.5;
    const sweep = g.createLinearGradient(ox, oy, ox + box, oy + box);
    sweep.addColorStop(0, '#6B0099');
    sweep.addColorStop(0.5, '#D40055');
    sweep.addColorStop(1, '#FF8C00');
    g.strokeStyle = sweep;
    g.lineWidth = box * 0.18;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(ox + box * 0.3, oy + box * 0.2);
    g.lineTo(ox + box * 0.7, oy + box * 0.5);
    g.lineTo(ox + box * 0.3, oy + box * 0.8);
    g.stroke();
    // the wordmark under it
    g.fillStyle = '#141018';
    g.font = `800 ${Math.round(S * 0.085)}px "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if ('letterSpacing' in g) (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${Math.round(S * 0.012)}px`;
    g.fillText('PLAJAH', S / 2, S * 0.74);
    return toTexture(c, true, false);
  });
}

export function disposeClubTextures(): void {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}
