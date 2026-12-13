// The small panel heading MEKA uses: a lavender step number, then a heavy uppercase title.
// The numbers read as the order of work: 1 Sounds → 2 Play → 3 Edit → 4 Arrange.

import React from 'react';
import { ACCENT_DEFAULT } from '../theme';

export const PanelTitle: React.FC<{ n?: number; children: React.ReactNode }> = ({ n, children }) => (
  <h2 className="m-0 text-[11px] font-black uppercase tracking-[0.14em] text-white whitespace-nowrap">
    {n != null && <span className="font-mono mr-1.5" style={{ color: ACCENT_DEFAULT }}>{n}</span>}
    {children}
  </h2>
);
