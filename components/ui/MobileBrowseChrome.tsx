import React, { useState } from 'react';
import { Search, X } from 'lucide-react';

/**
 * Shared mobile-polish chrome primitives for Plajah browse/watch apps
 * (Reello, Cinema, Lorea, Elevate).
 *
 * Uses Plajah DS tokens (--pj-glass-*, --pj-border, --pj-text-muted,
 * --pj-grad-brand) so dark and light themes stay consistent and WCAG-legible.
 */

export interface MobileBrowseShellProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

/** Root wrapper that prevents horizontal overflow and reserves safe bottom dock clearance. */
export const MobileBrowseShell: React.FC<MobileBrowseShellProps> = ({
  children,
  className = '',
  ...rest
}) => (
  <div
    className={`min-w-0 w-full overflow-x-hidden pb-28 sm:pb-24 ${className}`}
    {...rest}
  >
    {children}
  </div>
);

export interface MobileCollapsibleSearchProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** Keep input always expanded on desktop (`sm+`), toggleable on narrow phones (`< sm`). */
  defaultExpandedOnPhone?: boolean;
}

/**
 * Sticky-header search field that collapses into a 44px touch trigger on `< sm`
 * viewports (preventing crowded headers on 390px phones) while staying inline on `sm+`.
 */
export const MobileCollapsibleSearch: React.FC<MobileCollapsibleSearchProps> = ({
  value,
  onChange,
  placeholder = 'Search…',
  className = '',
  defaultExpandedOnPhone = false,
}) => {
  const [phoneOpen, setPhoneOpen] = useState(defaultExpandedOnPhone);
  const expanded = phoneOpen || value.length > 0;

  return (
    <div className={`min-w-0 flex items-center ${className}`}>
      {!expanded && (
        <button
          type="button"
          onClick={() => setPhoneOpen(true)}
          aria-label={placeholder}
          className="sm:hidden tap min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center transition-colors shrink-0"
          style={{
            backgroundColor: 'var(--pj-glass-2, rgba(255,255,255,0.06))',
            borderColor: 'var(--pj-border, rgba(255,255,255,0.12))',
            color: 'var(--pj-text-2, rgba(255,255,255,0.82))',
          }}
        >
          <Search size={18} />
        </button>
      )}
      <div className={`${expanded ? 'flex' : 'hidden sm:flex'} items-center relative w-full min-w-0`}>
        <Search
          size={16}
          className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none shrink-0"
          style={{ color: 'var(--pj-text-muted, rgba(255,255,255,0.62))' }}
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full min-h-[44px] rounded-full border pl-10 pr-11 text-xs sm:text-sm font-semibold outline-none transition-all"
          style={{
            backgroundColor: 'var(--pj-glass-2, rgba(255,255,255,0.06))',
            borderColor: 'var(--pj-border, rgba(255,255,255,0.12))',
            color: 'var(--pj-text, #ffffff)',
          }}
        />
        {(value || phoneOpen) && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setPhoneOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-0.5 top-1/2 -translate-y-1/2 tap min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors"
            style={{ color: 'var(--pj-text-muted, rgba(255,255,255,0.62))' }}
          >
            <X size={15} />
          </button>
        )}
      </div>
    </div>
  );
};

export interface MobileTouchPillProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  children: React.ReactNode;
}

/** 44px-tall touch-safe pill control using Plajah's brand gradient for active state. */
export const MobileTouchPill: React.FC<MobileTouchPillProps> = ({
  active = false,
  children,
  className = '',
  style,
  ...rest
}) => (
  <button
    type="button"
    className={`shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-full font-bold text-[11px] uppercase tracking-[0.1em] transition-all border touch-manipulation ${
      active ? 'text-white border-transparent shadow-[0_6px_22px_rgba(212,0,85,0.34)]' : 'hover:opacity-100'
    } ${className}`}
    style={{
      ...(active
        ? { backgroundImage: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' }
        : {
            backgroundColor: 'var(--pj-glass-2, rgba(255,255,255,0.06))',
            borderColor: 'var(--pj-border, rgba(255,255,255,0.12))',
            color: 'var(--pj-text-muted, rgba(255,255,255,0.70))',
          }),
      ...style,
    }}
    {...rest}
  >
    {children}
  </button>
);
