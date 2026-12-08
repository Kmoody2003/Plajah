// The player's hand, built for any screen. Cards overlap just enough to fit the width (13 cards fit a 360 px
// phone), fan into a gentle arc, and on phones the hand docks to the bottom of the screen, within thumb reach.
// Each table still renders its own cards (so it keeps its own clicks, dimming and badges); this only places them.
import React from 'react';

export default function HandFan({ children, testId = 'hand', className = '', dock = true }: {
  children: React.ReactNode[]; testId?: string; className?: string;
  /** Stick to the bottom of the screen on phones (default). Off for a second hand row, e.g. a split. */
  dock?: boolean;
}) {
  const items = React.Children.toArray(children);
  const n = items.length;
  const mid = (n - 1) / 2;
  return (<>
    <div className={`hand-dock${dock ? ' hand-dock-sticky' : ''} ${className}`}>
      <div className="hand-fan" style={{ '--n': Math.max(n, 1) } as React.CSSProperties} data-testid={testId}>
        {items.map((child, i) => {
          const off = n > 1 ? (i - mid) / Math.max(mid, 1) : 0; // -1 … 1 across the hand
          return (
            <div key={(child as React.ReactElement).key ?? i} className="hf-slot"
              style={{ '--i': i, '--rot': `${(off * Math.min(n, 13) * 0.32).toFixed(2)}deg`, '--dy': `${(off * off * Math.min(n, 13) * 0.5).toFixed(1)}px`, zIndex: i + 1 } as React.CSSProperties}>
              {child}
            </div>
          );
        })}
      </div>
    </div>
    {dock && <div className="hand-spacer" aria-hidden="true" />}
  </>);
}
