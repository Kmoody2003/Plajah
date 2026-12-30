// Letters, papers, newsletters and stories as finished pages, on Tutto's home. Picking one opens the full set for that kind.
import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '../ui';
import { templateById } from '../../services/tela/docTemplates/library';
import { Preview } from '../tela/templates/TemplatePreview';
import type { WriteKind } from './StartWriting';
import './startWriting.css';

export const PICKS: [string, WriteKind, string][] = [['letter--gratiot-ledger', 'letter', 'Letter'], ['essay--dutch-interior', 'paper', 'Paper'], ['newsletter--field-report-gazette', 'newsletter', 'Newsletter'], ['article--chiaroscuro-gazette', 'article', 'Article'], ['short-story--quiet-copy-press', 'story', 'Story']];
export const TemplateShelf: React.FC<{ onPick: (k: WriteKind) => void }> = ({ onPick }) => (
  <section className="sh"><div className="sh-head"><h2>Start with a finished page</h2><Button iconRight={<ArrowRight />} onClick={() => onPick('all')}>Every template</Button></div>
    <div className="sh-row">{PICKS.map(([id, kind, label]) => { const t = templateById(id); return t && <button key={id} type="button" onClick={() => onPick(kind)}><Preview t={t} /><b>{label}</b></button>; })}</div></section>
);
export default TemplateShelf;
