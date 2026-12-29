// Reads a pioneer's own work without leaving Plajah: Gutenberg books in the Lorea reader, scans as the original pages.
import React, { Suspense, lazy, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { Button, IconButton } from '../../ui';
import { freeEpubAlbum } from '../../../services/freeEpub';
import { writingsOf, type Writing } from '../../../data/museion/pioneerWritings';
import './museion.css';

const BookReader = lazy(() => import('../../BookReader'));
export const describe = (w: Writing) => [w.year, w.language && `in ${w.language}`, w.from === 'archive' && 'original pages'].filter(Boolean).join(' · ');

export const PioneerReader: React.FC<{ work: Writing; author: string; currentUser?: any; onClose: () => void }> = ({ work, author, currentUser, onClose }) => {
  // The id avoids the word "gutenberg": the reader dresses unknown Gutenberg books as Jane Austen, quotes included.
  const book = useMemo(() => (work.from === 'gutenberg' ? freeEpubAlbum({ id: `museion-${work.id}`, title: work.title, authors: [author], year: work.year, url: `https://www.gutenberg.org/ebooks/${work.id}`, free: true }) : null), [work, author]);
  useEffect(() => {
    const was = document.body.style.overflow, back = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = was; back?.focus?.(); };
  }, []);
  useEffect(() => { if (book) return; const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, [book, onClose]);
  return createPortal(
    <div className="mu-reader" role="dialog" aria-modal="true" aria-label={`${work.title}, by ${author}`}>
      {book
        ? <Suspense fallback={<p style={{ margin: 'auto' }}>Opening the book…</p>}><div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}><BookReader book={book} onBack={onClose} currentUser={currentUser} /></div></Suspense>
        : <>
          <header>
            <IconButton aria-label="Close" variant="ghost" onClick={onClose} autoFocus><ArrowLeft /></IconButton>
            <div style={{ minWidth: 0 }}><b>{work.title}</b><div style={{ opacity: 0.75, fontSize: 14 }}>{author} · {describe(work)}{work.note ? `. ${work.note}.` : ''}</div></div>
          </header>
          <iframe title={work.title} src={`https://archive.org/embed/${work.id}${work.page ? `/page/${work.page}/mode/1up` : ''}`} allowFullScreen style={{ flex: 1, border: 0, width: '100%' }} />
          <p style={{ padding: '8px 16px max(8px, env(safe-area-inset-bottom))', fontSize: 13, opacity: 0.75, margin: 0 }}>Scan from the Internet Archive</p>
        </>}
    </div>, document.body);
};

/** The list on a pioneer's page. Renders nothing for people whose works we can't show in full. */
export const WritingsList: React.FC<{ wikiSlug: string; author: string; currentUser?: any }> = ({ wikiSlug, author, currentUser }) => {
  const works = writingsOf(wikiSlug), [open, setOpen] = React.useState<Writing | null>(null);
  if (!works.length) return null;
  return <div className="mu">
    <ul className="mu-list">{works.map(w => <li key={w.id} className="mu-line">
      <div><b>{w.title}</b><p className="mu-dim">{[describe(w), w.note].filter(Boolean).join('. ')}</p></div>
      <Button icon={<BookOpen />} onClick={() => setOpen(w)} aria-label={`Read ${w.title}`}>Read</Button>
    </li>)}</ul>
    <p className="mu-dim" style={{ fontSize: 13, marginTop: 10 }}>Free of copyright in the United States. Rules in other countries can differ.</p>
    {open && <PioneerReader work={open} author={author} currentUser={currentUser} onClose={() => setOpen(null)} />}
  </div>;
};
