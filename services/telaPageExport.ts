import type { TelaDoc, TelaFrame, TelaImageDevice, TelaVectorDevice } from '../types';
import { deviceToSvg } from './tela/geometry/serialize';
import { layerStyleToCssFilter } from './tela/layerStyleUtils';
import {
  exportImageToAiBytes,
  exportImageToPsdBytes,
  exportVectorToAiBytes,
  exportVectorToPsdBytes,
} from './tela/export/adobeExport';

const safeName = (value: string) => value.trim().replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'tutto';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTelaBoard(doc: TelaDoc) {
  void import('./coedit/audit').then(a => a.logTelaExport(doc, 'Whole board (.tela)'));
  downloadBlob(
    new Blob([JSON.stringify({ format: 'plajah-tela', version: 1, document: doc }, null, 2)], { type: 'application/vnd.plajah.tela+json' }),
    `${safeName(doc.title)}.tela`,
  );
}

export function downloadTelaPage(doc: TelaDoc, frame: TelaFrame) {
  void import('./coedit/audit').then(a => a.logTelaExport(doc, 'Page data (JSON)'));
  const devices = Object.fromEntries(frame.deviceIds.map(id => [id, doc.devices[id]]).filter(([, device]) => !!device));
  downloadBlob(
    new Blob([JSON.stringify({ format: 'plajah-tela-page', version: 1, title: doc.title, frame, devices }, null, 2)], { type: 'application/vnd.plajah.tela-page+json' }),
    `${safeName(frame.label || doc.title)}.tela-page.json`,
  );
}

export type RasterImageFormat = 'png' | 'jpeg' | 'webp';

export interface ImageExportOptions {
  scale?: number;
  transparent?: boolean;
  quality?: number;
}

/**
 * The device as SVG, through the canonical serializer (services/tela/geometry/serialize).
 * Respects `device.backgroundColor` and explicit `opts.transparent` (defaulting to `#fff`
 * when called without options for legacy compatibility, while ExportDialog passes
 * `transparent: true` by default).
 */
export function telaVectorSvg(device: TelaVectorDevice, opts: { transparent?: boolean } = {}): string {
  const explicitBg = device.backgroundColor && device.backgroundColor !== 'transparent' ? device.backgroundColor : undefined;
  const wantTransparent = opts.transparent === true || device.backgroundColor === 'transparent';
  const background = wantTransparent ? explicitBg : (explicitBg ?? '#fff');
  return deviceToSvg(device, { background });
}

export function downloadTelaVectorSvg(device: TelaVectorDevice, name: string, opts: { transparent?: boolean } = {}) {
  downloadBlob(new Blob([telaVectorSvg(device, opts)], { type: 'image/svg+xml' }), `${safeName(name)}.svg`);
}

/** Render a vector page to a PNG, JPEG, or WebP blob with configurable scale and transparency. */
export async function telaVectorRasterBlob(
  device: TelaVectorDevice,
  format: RasterImageFormat = 'png',
  opts: ImageExportOptions = {},
): Promise<Blob> {
  const scale = Math.max(1, Math.min(4, opts.scale ?? 2));
  const transparent = format === 'jpeg' ? false : (opts.transparent ?? (!device.backgroundColor || device.backgroundColor === 'transparent'));
  const svg = telaVectorSvg(device, { transparent });
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = reject;
      element.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(device.width * scale));
    canvas.height = Math.max(1, Math.round(device.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas export is unavailable.');
    if (!transparent) {
      context.fillStyle = (device.backgroundColor && device.backgroundColor !== 'transparent') ? device.backgroundColor : '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
    const quality = opts.quality ?? 0.94;
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => (value ? resolve(value) : reject(new Error(`${format.toUpperCase()} encoding failed.`))), mime, quality),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Render a vector page to a PNG blob (shared by Export and Save-as-theme). */
export async function telaVectorPngBlob(device: TelaVectorDevice, opts: ImageExportOptions = {}): Promise<Blob> {
  return telaVectorRasterBlob(device, 'png', { scale: opts.scale ?? 1, transparent: opts.transparent });
}

export async function downloadTelaVectorPng(device: TelaVectorDevice, name: string, opts: ImageExportOptions = {}) {
  downloadBlob(await telaVectorRasterBlob(device, 'png', opts), `${safeName(name)}.png`);
}

export async function downloadTelaVectorImage(
  device: TelaVectorDevice,
  name: string,
  format: RasterImageFormat,
  opts: ImageExportOptions = {},
) {
  const ext = format === 'jpeg' ? 'jpg' : format;
  downloadBlob(await telaVectorRasterBlob(device, format, opts), `${safeName(name)}.${ext}`);
}

/** Composite and export a raster Image canvas (TelaImageDevice) to PNG, JPEG, or WebP. */
export async function telaImageRasterBlob(
  device: TelaImageDevice,
  format: RasterImageFormat = 'png',
  opts: ImageExportOptions = {},
): Promise<Blob> {
  const scale = Math.max(1, Math.min(4, opts.scale ?? 1));
  const transparent = format === 'jpeg' ? false : (opts.transparent ?? true);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(device.width * scale));
  canvas.height = Math.max(1, Math.round(device.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas export is unavailable.');
  if (!transparent) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.scale(scale, scale);

  for (const l of device.layers) {
    if (!l.visible) continue;
    const img = await new Promise<HTMLImageElement | null>(resolve => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = l.src;
    });
    if (!img) continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity ?? 1));
    ctx.globalCompositeOperation = (l.blend === 'normal' ? 'source-over' : l.blend) as GlobalCompositeOperation;
    const adj = l.adjust;
    const filterParts: string[] = [];
    if (adj) {
      const br = (adj.brightness ?? 1) * Math.pow(2, adj.exposure ?? 0);
      if (Math.abs(br - 1) > 0.005) filterParts.push(`brightness(${br})`);
      if (Math.abs((adj.contrast ?? 1) - 1) > 0.005) filterParts.push(`contrast(${adj.contrast})`);
      if (Math.abs((adj.saturate ?? 1) - 1) > 0.005) filterParts.push(`saturate(${adj.saturate})`);
      if ((adj.blur ?? 0) > 0) filterParts.push(`blur(${adj.blur}px)`);
    }
    const fx = layerStyleToCssFilter(l.styles);
    if (fx) filterParts.push(fx);
    if (filterParts.length) ctx.filter = filterParts.join(' ');
    ctx.translate(l.x, l.y);
    if (l.rotation) ctx.rotate((l.rotation * Math.PI) / 180);
    ctx.scale(l.scale, l.scale);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }

  const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const quality = opts.quality ?? 0.94;
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => (value ? resolve(value) : reject(new Error(`${format.toUpperCase()} encoding failed.`))), mime, quality),
  );
}

export async function downloadTelaImageRaster(
  device: TelaImageDevice,
  name: string,
  format: RasterImageFormat,
  opts: ImageExportOptions = {},
) {
  const ext = format === 'jpeg' ? 'jpg' : format;
  downloadBlob(await telaImageRasterBlob(device, format, opts), `${safeName(name)}.${ext}`);
}

/** Save a Vector or Image page back to a layered Adobe Photoshop (.psd) file. */
export async function downloadTelaPsd(
  device: TelaVectorDevice | TelaImageDevice,
  name: string,
  opts: { transparent?: boolean } = {},
) {
  const bytes =
    device.type === 'VECTOR'
      ? await exportVectorToPsdBytes(device, { transparent: opts.transparent })
      : await exportImageToPsdBytes(device);
  downloadBlob(new Blob([bytes], { type: 'image/vnd.adobe.photoshop' }), `${safeName(name)}.psd`);
}

/** Save a Vector or Image page back to a PDF-compatible Adobe Illustrator (.ai) file. */
export async function downloadTelaAi(
  device: TelaVectorDevice | TelaImageDevice,
  name: string,
  opts: { transparent?: boolean } = {},
) {
  const bytes =
    device.type === 'VECTOR'
      ? await exportVectorToAiBytes(device, { title: name, transparent: opts.transparent })
      : await exportImageToAiBytes(device, { title: name });
  downloadBlob(new Blob([bytes], { type: 'application/postscript' }), `${safeName(name)}.ai`);
}
