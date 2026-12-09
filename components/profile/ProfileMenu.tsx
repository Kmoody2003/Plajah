import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Small popover menu used by the profile header ("More" for visitors, "My tools" for the owner).
 * Closes on outside click and Escape. Items stay plain buttons so every action that used to be a
 * pill is still one click away, just not on screen all the time.
 */
export const MENU_ITEM_CLS =
  'flex w-full items-center gap-3 rounded-[14px] px-3 py-2.5 text-left text-[13px] font-bold text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#00DAF3] transition-colors disabled:opacity-50';

export const MenuHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="px-3 pt-3 pb-1 text-[10px] font-black uppercase tracking-[0.25em] text-white/60">{children}</div>
);

export const MenuDivider: React.FC = () => <div className="my-1.5 mx-2 h-px bg-white/10" />;

export const MenuItem: React.FC<{
  onClick: () => void;
  icon?: React.ReactNode;
  title: string;
  sub?: string;
  disabled?: boolean;
}> = ({ onClick, icon, title, sub, disabled }) => (
  <button type="button" role="menuitem" onClick={onClick} disabled={disabled} className={MENU_ITEM_CLS}>
    {icon && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-white/[0.08]">{icon}</span>}
    <span className="min-w-0">
      <span className="block truncate">{title}</span>
      {sub && <span className="block truncate text-[11px] font-medium text-white/60">{sub}</span>}
    </span>
  </button>
);

interface ProfileMenuProps {
  /** Renders the trigger button. Spread `aria` onto it. */
  trigger: (o: { open: boolean; toggle: () => void; aria: Record<string, any> }) => React.ReactNode;
  /** Menu body. Call `close()` after an action that should dismiss the menu. */
  children: (close: () => void) => React.ReactNode;
  align?: 'left' | 'right';
  width?: number;
}

const ProfileMenu: React.FC<ProfileMenuProps> = ({ trigger, children, align = 'left', width = 300 }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);

  // The profile card clips its children, so the menu lives on <body>, is pinned to the trigger,
  // and scrolls when it is taller than the room on screen.
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const gap = 8, edge = 12;
      const w = Math.min(width, window.innerWidth - edge * 2);
      const left = Math.max(edge, Math.min(align === 'right' ? r.right - w : r.left, window.innerWidth - w - edge));
      const below = window.innerHeight - r.bottom - gap - edge;
      const above = r.top - gap - edge;
      setPos(below >= 320 || below >= above
        ? { left, width: w, top: r.bottom + gap, maxHeight: Math.max(160, below) }
        : { left, width: w, bottom: window.innerHeight - r.top + gap, maxHeight: Math.max(160, above) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, align, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div className="relative" ref={ref}>
      {trigger({ open, toggle: () => setOpen(o => !o), aria: { 'aria-haspopup': 'menu', 'aria-expanded': open } })}
      {open && pos && createPortal(
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-[390] overflow-y-auto overscroll-contain custom-scrollbar rounded-[22px] border border-white/15 bg-[#0e0b17] p-2 shadow-[0_24px_60px_rgba(0,0,0,0.6)]"
          style={pos}
        >
          {children(close)}
        </div>,
        document.body,
      )}
    </div>
  );
};

export default ProfileMenu;
