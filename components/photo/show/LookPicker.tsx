// Grade + lens for a Themed Show, as two dropdown menus. Hovering (or arrowing through) an item
// tries it on the running show at once (services/slideshow/finish.ts setLookPreview via
// onPreview); leaving the menu puts the chosen look back; clicking keeps it. For the whole show
// or one photo. Looks always render under the show's text.

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { CINEMATIC_LUTS } from '../../../services/color/cinematicLutLibrary';
import { LENSES, type LensId } from '../../../services/lenses/lensEngine';
import type { ShowLook } from '../../../services/slideshow/types';
import { AnchoredPopover, Button } from '../../ui';

interface Props {
  look: ShowLook | undefined;
  onChange: (look: ShowLook | undefined) => void;
  /** Try a look on without keeping it (null = back to the chosen look). */
  onPreview?: (look: ShowLook | undefined | null) => void;
  /** Per-photo: offer "Same as the show". */
  inherits?: boolean;
}

const tidy = (l: ShowLook): ShowLook | undefined => (!l.lut && (!l.lens || l.lens === 'none') ? undefined : l);

export default function LookPicker({ look, onChange, onPreview, inherits }: Props) {
  const lut = look?.lut;
  const lens = (look?.lens || 'none') as LensId;
  const withPatch = (patch: Partial<ShowLook>) => tidy({ ...(look || {}), ...patch });
  const set = (patch: Partial<ShowLook>) => onChange(withPatch(patch));
  const tryOn = (patch: Partial<ShowLook> | null) => onPreview?.(patch ? withPatch(patch) : null);
  // never leave a preview behind when this picker goes away
  useEffect(() => () => onPreview?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const none = inherits ? 'Same as the show' : 'No grade';
  const lutItems: MenuItem[] = [
    { id: '', label: none },
    ...CINEMATIC_LUTS.map((l) => ({ id: l.id, label: l.name, group: l.categoryLabel, hint: l.description, swatch: l.accentColor })),
  ];
  const lensItems: MenuItem[] = LENSES.map((l) => ({ id: l.id, label: l.label, hint: l.blurb, icon: l.icon }));

  return (
    <div className="pj-stack-2">
      <LookMenu label="Cinematic LUT" items={lutItems} value={lut || ''}
        onPick={(id) => set({ lut: id || undefined })} onHover={(id) => tryOn(id == null ? null : { lut: id || undefined })} />
      {lut && (
        <label className="flex items-center gap-2 type-label-md" style={{ color: 'var(--on-surface-variant)' }}>
          Strength {Math.round((look?.lutStrength ?? 1) * 100)}%
          <input type="range" min={0} max={100} value={Math.round((look?.lutStrength ?? 1) * 100)} onChange={(e) => set({ lutStrength: +e.target.value / 100 })} className="flex-1 accent-[var(--pj-orange)]" />
        </label>
      )}
      <LookMenu label="Lens" items={lensItems} value={lens}
        onPick={(id) => set({ lens: id as LensId })} onHover={(id) => tryOn(id == null ? null : { lens: id as LensId })} />
      {(lut || lens !== 'none') && (
        <Button size="xs" variant="ghost" className="self-start" onClick={() => { onPreview?.(null); onChange(undefined); }}>{inherits ? 'Use the show look' : 'Clear the look'}</Button>
      )}
    </div>
  );
}

interface MenuItem { id: string; label: string; group?: string; hint?: string; swatch?: string; icon?: string }

/** A themed dropdown whose items preview on hover / arrow keys. */
function LookMenu({ label, items, value, onPick, onHover }: {
  label: string; items: MenuItem[]; value: string;
  onPick: (id: string) => void; onHover: (id: string | null) => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);
  const current = items.find((i) => i.id === value) || items[0];

  const open = () => { setAnchor(btn.current); setActive(Math.max(0, items.findIndex((i) => i.id === value))); };
  const close = () => { setAnchor(null); onHover(null); };
  const hover = (i: number) => { setActive(i); onHover(items[i].id); };
  const pick = (i: number) => { onPick(items[i].id); setAnchor(null); onHover(null); btn.current?.focus({ preventScroll: true }); };

  useEffect(() => {
    if (!anchor || active < 0) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [anchor, active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!anchor) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); hover(Math.min(items.length - 1, active + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hover(Math.max(0, active - 1)); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (active >= 0) pick(active); }
    else if (e.key === 'Tab') close();
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="pj-eyebrow">{label}</span>
      <button ref={btn} type="button" aria-haspopup="listbox" aria-expanded={!!anchor}
        onClick={() => (anchor ? close() : open())} onKeyDown={onKey}
        className="pj-input flex items-center gap-2 text-left !py-1.5 w-full" style={{ color: 'var(--text-primary)' }}>
        <ItemMark item={current} />
        <span className="flex-1 min-w-0 truncate type-body-sm">{current.label}</span>
        <ChevronDown size={14} style={{ color: 'var(--on-surface-variant)' }} />
      </button>
      {anchor && (
        <AnchoredPopover anchor={anchor} onClose={close} role="listbox" className="pj-surface pj-surface--3 p-1.5"
          style={{ width: anchor.offsetWidth, maxHeight: 340, background: 'var(--bg-color)', color: 'var(--text-primary)' }}>
          <div ref={listRef} onMouseLeave={() => { setActive(-1); onHover(null); }} onKeyDown={onKey}>
            {items.map((it, i) => (
              <React.Fragment key={it.id || 'none'}>
                {it.group && it.group !== items[i - 1]?.group && <div className="pj-eyebrow px-2 pt-2 pb-1">{it.group}</div>}
                <button type="button" role="option" aria-selected={it.id === value} data-i={i} title={it.hint}
                  onMouseEnter={() => hover(i)} onFocus={() => hover(i)} onClick={() => pick(i)}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[var(--pj-radius-sm)] text-left type-body-sm"
                  style={{ background: i === active ? 'var(--pj-glass-3)' : undefined }}>
                  <ItemMark item={it} />
                  <span className="flex-1 min-w-0 truncate">{it.label}</span>
                  {it.id === value && <Check size={13} className="text-brand-orange shrink-0" />}
                </button>
              </React.Fragment>
            ))}
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}

function ItemMark({ item }: { item: MenuItem }) {
  if (item.icon) return <span className="w-4 text-center shrink-0" aria-hidden>{item.icon}</span>;
  return <span aria-hidden className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-[var(--pj-border)]" style={{ background: item.swatch || 'transparent' }} />;
}
