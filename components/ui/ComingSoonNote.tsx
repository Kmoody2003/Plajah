import React from 'react';

/** For new work that is not finished: says so, and that people can already try it. */
export const ComingSoonNote: React.FC<{ children?: React.ReactNode; className?: string; ink?: string }> = ({ children, className = '', ink = 'inherit' }) => (
  <p role="note" className={className} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: 0, fontSize: 13, lineHeight: 1.45, color: ink }}>
    <span style={{ padding: '3px 10px', borderRadius: 999, background: '#6B0099', color: '#fff', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>Coming soon: explore it now</span>
    {children && <span>{children}</span>}
  </p>
);
export default ComingSoonNote;
