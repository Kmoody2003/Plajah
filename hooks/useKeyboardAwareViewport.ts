import { useEffect } from 'react';

/**
 * Phones: keep what you're typing in view when the on-screen keyboard opens.
 *
 * - Publishes the visible height (above the keyboard) as `--pj-vvh` on <html>.
 * - Adds `pj-kb-open` to <html> while the keyboard is up, so fixed bottom chrome marked
 *   `data-hide-on-keyboard` (tab bar, mini player) steps aside instead of eating the space.
 * - When a text field gets focus, waits for the keyboard to finish opening and, if the field is
 *   hidden behind the keyboard or under a top bar, scrolls it into the middle of the visible area.
 */
export function useKeyboardAwareViewport(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const root = document.documentElement;
    const vv = window.visualViewport;
    const isEditable = (el: Element | null): el is HTMLElement => {
      if (!el || !(el instanceof HTMLElement)) return false;
      if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
      if (el.tagName !== 'INPUT') return false;
      const t = (el as HTMLInputElement).type;
      return ['text', 'search', 'email', 'url', 'tel', 'password', 'number', ''].includes(t);
    };
    let baseline = window.innerHeight;

    const update = () => {
      const h = vv ? vv.height : window.innerHeight;
      baseline = Math.max(baseline, window.innerHeight, h);
      root.style.setProperty('--pj-vvh', `${Math.round(h)}px`);
      // Either the visual viewport shrank (iOS / overlay keyboards) or the layout did (Android resize).
      const shrunk = baseline - h > 140;
      const open = shrunk && isEditable(document.activeElement);
      root.classList.toggle('pj-kb-open', open);
    };

    const reveal = (el: HTMLElement) => {
      const h = vv ? vv.height : window.innerHeight;
      const top = vv ? vv.offsetTop : 0;
      const r = el.getBoundingClientRect();
      const margin = 72; // room for a sticky header
      if (r.top < top + margin || r.bottom > top + h - 16) {
        el.scrollIntoView({ block: r.height > h * 0.6 ? 'start' : 'center', behavior: 'smooth' });
      }
    };

    let timer = 0;
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as Element | null;
      if (!isEditable(el)) return;
      window.clearTimeout(timer);
      // Give the keyboard time to animate up before measuring.
      timer = window.setTimeout(() => { update(); reveal(el); }, 320);
    };
    const onFocusOut = () => { window.setTimeout(update, 60); };

    update();
    vv?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.clearTimeout(timer);
      vv?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      root.classList.remove('pj-kb-open');
      root.style.removeProperty('--pj-vvh');
    };
  }, [enabled]);
}
