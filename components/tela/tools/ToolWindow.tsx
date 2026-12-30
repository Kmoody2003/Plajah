// The window a tool opens in: beside the page for things that go into the text, large for things that need room.
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './tools.css';

class Guard extends React.Component<{ children: React.ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? <p className="bad" role="alert">This tool could not open. Check your connection, close this and try again. Your document is safe.</p> : this.props.children; } }
export const ToolWindow: React.FC<{ title: string; wide?: boolean; onClose: () => void; children: React.ReactNode }> = ({ title, wide, onClose, children }) => {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => { const el = box.current!, was = document.activeElement as HTMLElement | null; if (!el.contains(was)) (el.querySelector<HTMLElement>('[data-first]') ?? el).focus({ preventScroll: true }); const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); close.current(); } }; el.addEventListener('keydown', key); return () => { el.removeEventListener('keydown', key); if (el.contains(document.activeElement)) was?.focus?.({ preventScroll: true }); }; }, []);
  const win = <div ref={box} className={`tt-win ${wide ? 'tt-wide' : 'tt-side'}`} role="dialog" aria-modal={wide || undefined} aria-label={title} tabIndex={-1} data-testid="tool-window"><header><h2>{title}</h2><button type="button" aria-label={`Close ${title}`} onClick={onClose}><X size={18} /></button></header><div className="tt-body"><Guard><React.Suspense fallback={<p>Opening…</p>}>{children}</React.Suspense></Guard></div></div>;
  return createPortal(wide ? <div className="tt-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>{win}</div> : win, document.body);
};
