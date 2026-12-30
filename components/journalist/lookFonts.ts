import { LOOKS, type OutletLook } from '../../services/journalist/outletSite';
/** An outlet's own typefaces, asked for once and only when that look is on screen. */
export function loadLookFonts(look: OutletLook): void {
  const href = `https://fonts.googleapis.com/css2?${LOOKS[look].fonts}&display=swap`;
  if ([...document.styleSheets].some(s => s.href === href) || document.querySelector(`link[href="${CSS.escape(href)}"]`)) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
}
