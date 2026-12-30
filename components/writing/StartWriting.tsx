// "What are you writing?" — one sheet that starts any piece of writing on Plajah. It shows the letter, paper
// and newsletter templates as real pages, so people choose a look before they face a blank one.
// Used by the Newsstand and by Tutto's home. Museion's own papers start from the project (museion/workspace/Write).
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, FileText, LayoutTemplate, Library, Mail, Newspaper, PenLine, X } from 'lucide-react';
import { Button, IconButton } from '../ui';
import { DOC_TEMPLATES, themeById } from '../../services/tela/docTemplates/library';
import { newTemplateDoc } from '../../services/tela/docTemplates/create';
import type { DocTemplate } from '../../services/tela/docTemplates/types';
import type { TelaDoc } from '../../types';
import type { TemplateLike } from '../../services/journalist/articleTela';
import { PublicationPreview } from '../tela/templates/PublicationPreview';
import { Preview } from '../tela/templates/TemplatePreview';
import './startWriting.css';

export type WriteKind = 'article' | 'letter' | 'paper' | 'newsletter' | 'magazine' | 'story' | 'all';
interface Kind { id: WriteKind; label: string; Icon: typeof Mail; line: string; structures: string[]; /** Where a published version of it is made. */ publish?: { title: string; line: string; label: string; go: 'article' | 'newsletter' | 'magazine' | 'journal' | 'museion' }[] }
export const WRITE_KINDS: Kind[] = [
  { id: 'article', label: 'Article', Icon: PenLine, line: 'A story for the Newsstand and your followers.', structures: ['article'], publish: [{ title: 'Publish on the Newsstand', line: 'Opens the article editor. Nobody sees it until you publish.', label: 'Write an article', go: 'article' }] },
  { id: 'letter', label: 'Letter', Icon: Mail, line: 'Letterheads, cover letters and memos, ready to print or send.', structures: ['letter', 'cover-letter', 'memo'] },
  { id: 'paper', label: 'Paper', Icon: FileText, line: 'Essays, reports, grant narratives and study guides.', structures: ['essay', 'report', 'grant-narrative', 'study-guide'], publish: [{ title: 'Already finished a research paper?', line: 'Submit it to Museion, where other researchers review it in the open.', label: 'Submit to Museion', go: 'museion' }] },
  { id: 'newsletter', label: 'Newsletter', Icon: Newspaper, line: 'A single letter to your readers, or one that comes out regularly.', structures: ['newsletter', 'bulletin', 'impact-report'], publish: [{ title: 'Send one regularly', line: 'Numbered issues people can follow on the Newsstand.', label: 'Start a newsletter', go: 'newsletter' }] },
  { id: 'magazine', label: 'Magazine or journal', Icon: Library, line: 'Numbered issues with a staff, a cover and a page plan.', structures: [], publish: [{ title: 'Magazine, newspaper or zine', line: 'A website of its own, numbered issues, a staff and print.', label: 'Start a magazine', go: 'magazine' }, { title: 'Journal', line: 'Volumes, issues, editors and a masthead.', label: 'Start a journal', go: 'journal' }] },
  { id: 'story', label: 'Story or poem', Icon: BookOpen, line: 'Chapters, short stories, poems and journal entries.', structures: ['short-story', 'chapter', 'poem', 'journal'] },
  { id: 'all', label: 'Every template', Icon: LayoutTemplate, line: 'Everything above, plus résumés, lessons, worship and programs.', structures: [] },
];
export const templatesFor = (kind: WriteKind): DocTemplate[] => {
  if (kind === 'all') return DOC_TEMPLATES;
  const want = WRITE_KINDS.find(k => k.id === kind)!.structures;
  return DOC_TEMPLATES.filter(t => want.includes(t.structureId)).sort((a, b) => want.indexOf(a.structureId) - want.indexOf(b.structureId));
};

interface Props {
  kind?: WriteKind;
  uid?: string;
  onClose: () => void;
  onArticle: () => void;
  /** Where "Back" in Tutto returns to. */
  returnTo?: { label: string; view: string };
  /** Inside Tutto: open the document here instead of saving it and asking the app. `null` is a blank page. */
  onDoc?: (doc: TelaDoc | null) => void | Promise<void>;
}
const SAYS: Record<string, string> = { 'pub:news-broadsheet': 'A newspaper front page', 'pub:news-tech-daily': 'Reviews with a verdict', 'pub:news-feature': 'A long read with big pictures', 'pub:news-buyers-guide': 'Ranked picks and a comparison' };
const OUTLET_LAYOUTS = Object.keys(SAYS);
const fire = (name: string, detail: object) => window.dispatchEvent(new CustomEvent(name, { detail }));

const StartWriting: React.FC<Props> = ({ kind: first = 'article', uid, onClose, onArticle, returnTo, onDoc }) => {
  const [kind, setKind] = useState<WriteKind>(first), [busy, setBusy] = useState(''), [err, setErr] = useState('');
  const box = useRef<HTMLDialogElement>(null), k = WRITE_KINDS.find(x => x.id === kind)!, list = templatesFor(kind);
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);

  const [layouts, setLayouts] = useState<TemplateLike[]>([]);
  useEffect(() => { if (kind !== 'article' || layouts.length) return; let on = true; import('../../services/journalist/articleService').then(m => m.loadArticleTemplates()).then(c => on && setLayouts([...[...c.ARTICLE, ...c.MAGAZINE, ...c.CATALOG].filter(t => OUTLET_LAYOUTS.includes(t.id)), ...c.ARTICLE.filter(t => !OUTLET_LAYOUTS.includes(t.id))]), () => {}); return () => { on = false; }; }, [kind, layouts.length]);
  const publish = async (go: NonNullable<Kind['publish']>[number]['go']) => {
    onClose();
    if (go === 'article') onArticle();
    else if (go === 'museion') (await import('../../services/museion/open')).openPaperInMuseion('submit');
    else fire('plajah:openPublicationStudio', { tier: 'pro', start: { kind: go, name: '' } });
  };
  const start = async (t: DocTemplate | null) => {
    if (busy) return;
    setErr(''); setBusy(t?.id ?? 'blank');
    try {
      const store = await import('../../services/telaStore'), doc = t && newTemplateDoc(t.id, uid || 'local', store.newTelaId());
      if (onDoc) await onDoc(doc);
      else if (doc) {
        if (!(await store.saveTelaDoc(doc)).ok) throw new Error('This device could not save the document. Free some space and try again.');
        fire('plajah:openTela', { docId: doc.id, returnTo });
      } else fire('plajah:openTela', { newDoc: true, returnTo });
      onClose();
    } catch (e: any) { setErr(e?.message || 'That did not work. Try again.'); setBusy(''); }
  };

  return (
    <dialog ref={box} className="sw" aria-labelledby="sw-title" onClose={onClose} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sw-in">
        <header><h2 id="sw-title">What are you writing?</h2><IconButton variant="ghost" aria-label="Close" onClick={onClose}><X /></IconButton></header>
        <div className="sw-kinds" role="group" aria-label="Kind of writing">
          {WRITE_KINDS.map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}><Icon size={18} aria-hidden />{label}</button>)}
        </div>
        <div className="sw-body" key={kind}>
          <p className="sw-line">{k.line}</p>
          {k.publish?.map((p, i) => <div className="sw-publish" key={p.go}><div><b>{p.title}</b><p>{p.line}</p></div><Button variant={i === 0 && p.go !== 'museion' ? 'primary' : 'secondary'} iconRight={<ArrowRight />} onClick={() => void publish(p.go)}>{p.label}</Button></div>)}
          {err && <p role="alert" className="sw-err">{err}</p>}
          {kind === 'article' && layouts.length > 0 && <>
            <div className="sw-head"><h3>Or start with a layout</h3></div>
            <ul className="sw-grid">{layouts.map(t => <li key={t.id}><button type="button" onClick={() => { onClose(); fire('plajah:openArticleEditor', { article: { tela: { templateId: t.id } } }); }}><PublicationPreview t={t} /><b>{t.name}</b><span>{SAYS[t.id]}</span></button></li>)}</ul>
          </>}
          {list.length > 0 && <>
            <div className="sw-head"><h3>{kind === 'article' ? 'Or lay one out for print or PDF' : 'Pick a template'}</h3><Button variant="ghost" loading={busy === 'blank'} onClick={() => void start(null)}>Blank page</Button></div>
            <ul className="sw-grid">
              {list.map(t => <li key={t.id}><button type="button" data-template={t.id} aria-busy={busy === t.id} disabled={!!busy} onClick={() => void start(t)}>
                <Preview t={t} /><b>{busy === t.id ? 'Opening…' : t.name}</b><span>{themeById(t.themeId)!.name}</span>
              </button></li>)}
            </ul>
            <p className="sw-foot">Templates open in Tutto. You can change the look later without losing your words.</p>
          </>}
        </div>
      </div>
    </dialog>
  );
};
export default StartWriting;
