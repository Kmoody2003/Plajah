// pdf.js side files: image decoders (WebAssembly), the 14 standard fonts, CMaps and ICC profiles.
//
// Without these, pdf.js 5 cannot decode JPEG 2000 pictures — the format most scanners write — so a scanned PDF
// opened, "imported", and drew as blank white pages. Text in non-embedded fonts and CJK text failed the same way.
// They are served by the app itself (copied into dist/pdfjs at build, see vite.config.ts), never a CDN, so PDFs
// read the same offline and in the desktop app's bundled site.

const base = (): string => {
  const env = (import.meta as any).env || {};
  if (env.DEV) return '/node_modules/pdfjs-dist/';
  const root = String(env.BASE_URL || '/');
  return `${root.endsWith('/') ? root : `${root}/`}pdfjs/`;
};

/** Spread into every pdf.js getDocument({...}) call. */
export interface PdfAssetOptions { cMapUrl?: string; cMapPacked?: boolean; standardFontDataUrl?: string; wasmUrl?: string; iccUrl?: string }
export function pdfAssetOptions(): PdfAssetOptions {
  // Server-side (Node) readers keep pdf.js defaults: these are web paths.
  // Pages and Web Workers both have self.location; Node has neither.
  if (typeof self === 'undefined' || !(self as any).location) return {};
  const b = base();
  return {
    cMapUrl: `${b}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${b}standard_fonts/`,
    wasmUrl: `${b}wasm/`,
    iccUrl: `${b}iccs/`,
  };
}
