/**
 * hairSheetPicker.ts — Interactive Reference Sheet Style Picker modal for Avatar Lab's Hair tab.
 *
 * Clicking ANY thumbnail in "Built from · reference sheets" (or uploading a custom hairstyle sheet/photo)
 * opens this modal, detects the grid cells automatically, lets the creator click a cell OR drag a custom
 * crop box over ANY hairstyle on the sheet, previews the extracted style + metrics live, and applies it
 * directly onto the 3D character through Plajah's universal AAA Hair Grooming Engine.
 */

import { HAIR_STYLES } from '../../../playkit/avatar/wardrobe/hair';
import { defaultProfileForStyle } from '../../../playkit/avatar/wardrobe/hairEngine';
import {
  detectHairSheetGrid,
  extractHairFromReferenceCrop,
  type ExtractedHairStyleResult,
  type HairSheetCell,
  type HairSheetGrid,
} from '../../../services/characterRigger/hairSheetExtractor';
import type { RgbaBuffer } from '../../../services/characterRigger/pipelineClient';

export interface HairSheetPickerOptions {
  imageUrl: string;
  title: string;
  sheetName: string;
  onApply: (result: ExtractedHairStyleResult, applyColor: boolean) => void;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Open the interactive Hair Reference Sheet Picker modal. */
export function openHairSheetPicker(opts: HairSheetPickerOptions): void {
  document.getElementById('ad-hair-sheet-modal')?.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'ad-hair-sheet-modal';
  backdrop.className = 'ad-modal-backdrop';
  backdrop.innerHTML = `
    <div class="ad-sheet-modal" role="dialog" aria-modal="true" aria-label="Pick hairstyle from sheet">
      <div class="ad-sheet-modal-head">
        <div>
          <small>HAIR REFERENCE PICKER</small>
          <h3>${esc(opts.title)}</h3>
        </div>
        <div class="ad-sheet-modal-meta" id="ad-hsp-meta">Analyzing sheet grid…</div>
        <button type="button" class="ad-modal-close" id="ad-hsp-close" aria-label="Close">✕</button>
      </div>
      <div class="ad-hsp-rows" id="ad-hsp-rows" aria-label="Detected hairstyle rows"></div>
      <div class="ad-sheet-canvas-wrap" id="ad-hsp-wrap">
        <canvas id="ad-hsp-canvas"></canvas>
      </div>
      <div class="ad-sheet-modal-foot">
        <div class="ad-hsp-preview" id="ad-hsp-preview">
          <i class="ad-dot" id="ad-hsp-swatch" style="background:#2d2520"></i>
          <span id="ad-hsp-summary">Click any hairstyle cell on the sheet or drag a custom box.</span>
        </div>
        <select class="ad-hsp-select" id="ad-hsp-style" aria-label="Matched base hairstyle">
          ${HAIR_STYLES.map((h) => `<option value="${h.id}">${esc(h.name)}</option>`).join('')}
        </select>
        <label class="ad-hsp-check">
          <input type="checkbox" id="ad-hsp-color" />
          <span>Match colour</span>
        </label>
        <button type="button" class="ad-chip" id="ad-hsp-full">Full image</button>
        <button type="button" class="ad-btn ad-btn--brand" id="ad-hsp-apply" disabled>Apply Style</button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const canvas = backdrop.querySelector('#ad-hsp-canvas') as HTMLCanvasElement;
  const metaEl = backdrop.querySelector('#ad-hsp-meta') as HTMLElement;
  const rowsEl = backdrop.querySelector('#ad-hsp-rows') as HTMLElement;
  const summaryEl = backdrop.querySelector('#ad-hsp-summary') as HTMLElement;
  const swatchEl = backdrop.querySelector('#ad-hsp-swatch') as HTMLElement;
  const styleSelect = backdrop.querySelector('#ad-hsp-style') as HTMLSelectElement;
  const colorCheck = backdrop.querySelector('#ad-hsp-color') as HTMLInputElement;
  const applyBtn = backdrop.querySelector('#ad-hsp-apply') as HTMLButtonElement;
  const fullBtn = backdrop.querySelector('#ad-hsp-full') as HTMLButtonElement;
  const closeBtn = backdrop.querySelector('#ad-hsp-close') as HTMLButtonElement;

  let img: HTMLImageElement | null = null;
  let srcCanvas: HTMLCanvasElement | null = null;
  let grid: HairSheetGrid | null = null;
  let selectedRect: [number, number, number, number] | null = null; // normalized [x, y, w, h]
  let selectedRow = -1;
  let hoveredCell = -1;
  let dragStart: [number, number] | null = null;
  let dragRect: [number, number, number, number] | null = null;
  let currentResult: ExtractedHairStyleResult | null = null;

  const syncRowPills = () => {
    rowsEl.querySelectorAll<HTMLButtonElement>('[data-row-idx]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.rowIdx) === selectedRow));
    });
  };

  const renderRowPills = () => {
    if (!grid || !grid.cells.length) { rowsEl.innerHTML = ''; return; }
    const seen = new Map<number, HairSheetCell>();
    for (const c of grid.cells) {
      if (!seen.has(c.row)) seen.set(c.row, c);
    }
    rowsEl.innerHTML = [...seen.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([rowIdx, cell]) => {
        const label = cell.label || `Style Row ${rowIdx + 1}`;
        return `<button type="button" class="ad-chip ad-hsp-row-pill" data-row-idx="${rowIdx}" aria-pressed="${rowIdx === selectedRow}">${esc(label)}</button>`;
      })
      .join('');
    rowsEl.querySelectorAll<HTMLButtonElement>('[data-row-idx]').forEach((btn) => {
      const rIdx = Number(btn.dataset.rowIdx);
      btn.addEventListener('click', () => {
        const cell = grid?.cells.find((c) => c.row === rIdx);
        if (cell) extractRect(cell.rectNorm, cell);
      });
      btn.addEventListener('dblclick', () => {
        const cell = grid?.cells.find((c) => c.row === rIdx);
        if (cell) extractRect(cell.rectNorm, cell);
        if (currentResult) {
          opts.onApply(currentResult, colorCheck.checked);
          cleanup();
        }
      });
    });
  };

  const cleanup = () => {
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
  };
  const onKeyDown = (ev: KeyboardEvent) => { if (ev.key === 'Escape') cleanup(); };
  window.addEventListener('keydown', onKeyDown);
  closeBtn.addEventListener('click', cleanup);
  backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) cleanup(); });

  const extractRect = (rectNorm: [number, number, number, number], cell?: HairSheetCell) => {
    if (!srcCanvas) return;
    selectedRect = rectNorm;
    selectedRow = cell ? cell.row : -1;
    const sw = srcCanvas.width, sh = srcCanvas.height;
    const x = Math.max(0, Math.floor(rectNorm[0] * sw));
    const y = Math.max(0, Math.floor(rectNorm[1] * sh));
    const w = Math.max(12, Math.min(sw - x, Math.round(rectNorm[2] * sw)));
    const h = Math.max(12, Math.min(sh - y, Math.round(rectNorm[3] * sh)));
    const g = srcCanvas.getContext('2d', { willReadFrequently: true })!;
    const raw = g.getImageData(x, y, w, h);
    const buf: RgbaBuffer = { width: w, height: h, data: raw.data };
    const res = extractHairFromReferenceCrop(buf, {
      sheetName: opts.sheetName,
      curatedStyleId: cell?.curatedStyleId,
      curatedLabel: cell?.label,
      curatedOverrides: cell?.curatedOverrides,
    });
    currentResult = res;
    styleSelect.value = res.hairStyleId;
    swatchEl.style.background = res.hairColor;
    summaryEl.textContent = `Detected: ${res.summary}`;
    applyBtn.disabled = false;
    syncRowPills();
    draw();
  };

  styleSelect.addEventListener('change', () => {
    if (!currentResult) return;
    const chosen = HAIR_STYLES.find((h) => h.id === styleSelect.value);
    if (!chosen) return;
    // Rebuild HairSheetProfile cleanly for the manually chosen archetype so length/wave/part never stick to the previous style!
    const freshProf = defaultProfileForStyle(chosen, currentResult.hairColor);
    currentResult = {
      ...currentResult,
      hairStyleId: chosen.id,
      styleName: chosen.name,
      hairProfile: freshProf,
      summary: `${chosen.name} (length ${Math.round(freshProf.backLengthRatio * 100)}%, wave ${Math.round(freshProf.waveAmplitude * 100)}%, bangs ${Math.round(freshProf.bangsCoverage * 100)}%)`,
    };
    summaryEl.textContent = `Selected: ${currentResult.summary}`;
  });

  const draw = () => {
    if (!img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cw = canvas.width, ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);

    // Draw clean non-obstructive grid outlines (style labels live in the dedicated pill bar above the sheet!)
    if (grid) {
      grid.cells.forEach((cell, idx) => {
        const [rx, ry, rw, rh] = cell.rectNorm;
        const x = rx * cw, y = ry * ch, w = rw * cw, h = rh * ch;
        const isHover = idx === hoveredCell;
        const inActiveRow = selectedRow >= 0 && cell.row === selectedRow;
        ctx.strokeStyle = isHover
          ? 'rgba(0, 218, 243, 0.92)'
          : inActiveRow
            ? 'rgba(255, 42, 133, 0.42)'
            : 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = isHover ? 2.5 : 1;
        ctx.setLineDash(isHover || inActiveRow ? [] : [5, 4]);
        ctx.strokeRect(x + 1, y + 1, Math.max(2, w - 2), Math.max(2, h - 2));
        ctx.setLineDash([]);
        if (isHover) {
          ctx.fillStyle = 'rgba(0, 218, 243, 0.10)';
          ctx.fillRect(x, y, w, h);
        }
      });
    }

    // Highlight active selected cell or custom drag crop
    const active = dragRect ?? selectedRect;
    if (active) {
      const [rx, ry, rw, rh] = active;
      const x = rx * cw, y = ry * ch, w = rw * cw, h = rh * ch;
      ctx.fillStyle = 'rgba(212, 0, 85, 0.14)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#ff2a85';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y + 1.5, Math.max(2, w - 3), Math.max(2, h - 3));
    }
  };

  const normPt = (ev: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width))),
      Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height))),
    ];
  };

  const cellAt = (nx: number, ny: number): number => {
    if (!grid) return -1;
    const exact = grid.cells.findIndex((c) => {
      const [x, y, w, h] = c.rectNorm;
      return nx >= x && nx <= x + w && ny >= y && ny <= y + h;
    });
    if (exact >= 0) return exact;
    // Clicking a row's title margin (left/right of the headshot columns) snaps cleanly to that row's front cell!
    return grid.cells.findIndex((c) => {
      const [, y, , h] = c.rectNorm;
      return ny >= y && ny <= y + h;
    });
  };

  canvas.addEventListener('pointermove', (ev) => {
    const [nx, ny] = normPt(ev);
    if (dragStart) {
      const x0 = Math.min(dragStart[0], nx), y0 = Math.min(dragStart[1], ny);
      const w = Math.abs(nx - dragStart[0]), h = Math.abs(ny - dragStart[1]);
      if (w > 0.03 && h > 0.03) dragRect = [x0, y0, w, h];
      draw();
      return;
    }
    const nextHover = cellAt(nx, ny);
    if (nextHover !== hoveredCell) {
      hoveredCell = nextHover;
      draw();
    }
  });

  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    dragStart = normPt(ev);
    dragRect = null;
  });

  canvas.addEventListener('pointerup', (ev) => {
    if (!dragStart) return;
    const [nx, ny] = normPt(ev);
    const dx = Math.abs(nx - dragStart[0]);
    const dy = Math.abs(ny - dragStart[1]);
    dragStart = null;
    if (dragRect && dx > 0.035 && dy > 0.035) {
      const r = dragRect;
      dragRect = null;
      extractRect(r);
      return;
    }
    dragRect = null;
    const idx = cellAt(nx, ny);
    if (idx >= 0 && grid) {
      const cell = grid.cells[idx];
      extractRect(cell.rectNorm, cell);
    } else {
      extractRect([0, 0, 1, 1]);
    }
  });

  canvas.addEventListener('dblclick', (ev) => {
    const [nx, ny] = normPt(ev as unknown as PointerEvent);
    const idx = cellAt(nx, ny);
    if (idx >= 0 && grid) {
      const cell = grid.cells[idx];
      extractRect(cell.rectNorm, cell);
    }
    if (currentResult) {
      opts.onApply(currentResult, colorCheck.checked);
      cleanup();
    }
  });

  fullBtn.addEventListener('click', () => extractRect([0, 0, 1, 1]));
  applyBtn.addEventListener('click', () => {
    if (!currentResult) return;
    opts.onApply(currentResult, colorCheck.checked);
    cleanup();
  });

  // Load sheet image and auto-detect hairstyle cells
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => {
    img = im;
    const maxW = Math.min(820, window.innerWidth - 96);
    const maxH = Math.min(540, window.innerHeight - 230);
    const sc = Math.min(1, maxW / im.naturalWidth, maxH / im.naturalHeight);
    canvas.width = Math.max(120, Math.round(im.naturalWidth * sc));
    canvas.height = Math.max(120, Math.round(im.naturalHeight * sc));

    // Downsample working buffer to max 768px for <25ms instant crop extraction
    const workSc = Math.min(1, 768 / Math.max(im.naturalWidth, im.naturalHeight));
    const wc = document.createElement('canvas');
    wc.width = Math.max(64, Math.round(im.naturalWidth * workSc));
    wc.height = Math.max(64, Math.round(im.naturalHeight * workSc));
    const wg = wc.getContext('2d', { willReadFrequently: true })!;
    wg.drawImage(im, 0, 0, wc.width, wc.height);
    srcCanvas = wc;

    const fullRaw = wg.getImageData(0, 0, wc.width, wc.height);
    grid = detectHairSheetGrid({ width: wc.width, height: wc.height, data: fullRaw.data }, opts.sheetName);
    const uniqueRows = grid.curatedSheetId ? `${grid.rows} style row${grid.rows > 1 ? 's' : ''} (${grid.cols} angles)` : `${grid.cols} × ${grid.rows} cells detected`;
    metaEl.textContent = `${uniqueRows} · click a style pill, click any cell, or drag a box (double-click to apply)`;
    renderRowPills();
    // Auto-select the first cell so Apply is ready immediately
    if (grid.cells.length) extractRect(grid.cells[0].rectNorm, grid.cells[0]);
    else extractRect([0, 0, 1, 1]);
  };
  im.onerror = () => {
    metaEl.textContent = 'Could not load sheet image.';
  };
  im.src = opts.imageUrl;
}
