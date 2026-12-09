// AmboDropdownPortal — renders Stage toolbar / bar dropdown menus in a body portal
// above every stacking context (backdrop-blur toolbars, slide grids, multiview,
// inspectors, and sticky banners), clamped cleanly to the viewport.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface AmboDropdownPortalProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  align?: 'left' | 'right';
  offsetY?: number;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export const AmboDropdownPortal: React.FC<AmboDropdownPortalProps> = ({
  open,
  anchorRef,
  onClose,
  align = 'left',
  offsetY = 6,
  className = '',
  style,
  children,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number; ready: boolean }>({
    left: 12,
    top: 60,
    maxHeight: 560,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!open) {
      setPos(p => (p.ready ? { ...p, ready: false } : p));
      return;
    }
    const update = () => {
      const anchor = anchorRef.current;
      const panel = panelRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pad = 10;
      const ar = anchor?.getBoundingClientRect();
      const pw = panel?.offsetWidth || 280;
      const ph = panel?.offsetHeight || 260;

      let left = ar ? (align === 'right' ? ar.right - pw : ar.left) : pad;
      left = Math.max(pad, Math.min(left, vw - pw - pad));

      const belowTop = (ar ? ar.bottom : 56) + offsetY;
      const spaceBelow = vh - belowTop - pad;
      const spaceAbove = (ar ? ar.top : 56) - offsetY - pad;
      const openAbove = spaceBelow < Math.min(ph, 220) && spaceAbove > spaceBelow;

      const maxHeight = Math.max(160, Math.min(vh - pad * 2, openAbove ? spaceAbove : spaceBelow));
      const top = openAbove
        ? Math.max(pad, (ar ? ar.top : 56) - offsetY - Math.min(ph, maxHeight))
        : Math.max(pad, belowTop);

      setPos({ left, top, maxHeight, ready: true });
    };

    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, anchorRef, align, offsetY]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (panelRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, anchorRef]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={panelRef}
      className={`fixed z-[9990] ${className}`}
      style={{
        left: pos.left,
        top: pos.top,
        maxHeight: pos.maxHeight,
        visibility: pos.ready ? 'visible' : 'hidden',
        ...style,
      }}
    >
      {children}
    </div>,
    document.body,
  );
};

export default AmboDropdownPortal;
