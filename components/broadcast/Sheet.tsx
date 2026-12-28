// A sheet from the side, and the small parts the station screens share.
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from '../ui';
import './controlRoom.css';
import './weekPlanner.css';

export const Over: React.FC<{ children: React.ReactNode }> = ({ children }) => createPortal(<div className="cr wk-over">{children}</div>, document.body);
/** A sheet from the side. Escape closes it, and the keyboard stays in it. */
export const Sheet: React.FC<{ title: string; sub?: React.ReactNode; onClose: () => void; foot?: React.ReactNode; children: React.ReactNode }> = ({ title, sub, onClose, foot, children }) => {
  const box = useRef<HTMLDivElement>(null); const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null; box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
      if (e.key === 'Tab' && box.current) { const l = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, summary')]; const a = l[0], z = l[l.length - 1]; if (e.shiftKey && (document.activeElement === a || document.activeElement === box.current)) { e.preventDefault(); z?.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a?.focus(); } }
    };
    addEventListener('keydown', key, true); return () => { removeEventListener('keydown', key, true); was?.focus?.(); };
  }, []);
  return <Over><div className="cr-veil" onClick={onClose} /><div className="cr-sheet wk-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
    <header><div><h2>{title}</h2>{sub && <p className="cr-soft">{sub}</p>}</div><IconButton variant="ghost" aria-label="Close" onClick={onClose}><X /></IconButton></header>
    <div className="wk-body">{children}</div>{foot && <footer>{foot}</footer>}</div></Over>;
};
export const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => <button type="button" className={`pj-chip${on ? ' pj-chip--selected' : ''}`} aria-pressed={on} onClick={onClick}>{children}</button>;
