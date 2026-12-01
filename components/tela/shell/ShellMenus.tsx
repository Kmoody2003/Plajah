// ShellMenus — small merged entry points for Tela's chrome:
//  • PdfOpenChoice: one Open button; a PDF asks once how it should open.
//  • GenerateMenu: one Generate entry: Make with Aria (Plajah Make), the local studio, and past results.
//  • ShareMenu: one Share button for links and people, embedding, and publishing a version.

import React, { useEffect } from 'react';
import { BookOpenCheck, Code2, Sparkles, Cpu, FileText, Images, Layers, Link2, Lock, Users, X } from 'lucide-react';

const panel: React.CSSProperties = { background: 'rgba(20,13,30,.985)', border: '1px solid rgba(255,255,255,.13)', boxShadow: '0 18px 55px rgba(0,0,0,.55)' };

function useEscape(onClose: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
}

const Choice: React.FC<{ icon: React.ReactNode; title: string; detail: string; onClick: () => void; testId?: string }> = ({ icon, title, detail, onClick, testId }) => (
  <button onClick={onClick} data-testid={testId} className="flex items-center gap-3 px-3 py-2.5 rounded-[10px] text-left hover:bg-white/[.07] transition-colors w-full">
    <span className="grid place-items-center w-8 h-8 rounded-[8px] text-[#D0BCFF] shrink-0" style={{ background: 'rgba(208,188,255,.1)' }}>{icon}</span>
    <span className="min-w-0">
      <span className="block text-[.8rem] font-bold text-white">{title}</span>
      <span className="block text-[.68rem] text-white/50">{detail}</span>
    </span>
  </button>
);

export const PdfOpenChoice: React.FC<{ fileName: string; onRead: () => void; onPages: () => void; onText: () => void; onClose: () => void }> = ({ fileName, onRead, onPages, onText, onClose }) => {
  useEscape(onClose);
  return (
    <div role="dialog" aria-modal="true" aria-label="Open PDF" className="fixed inset-0 z-[300] flex items-center justify-center" style={{ background: 'rgba(2,2,2,.6)' }} onMouseDown={onClose}>
      <div className="w-[min(440px,94vw)] rounded-[16px] p-4" style={panel} onMouseDown={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 mb-1">
          <h2 className="text-[1rem] font-bold text-white flex-1">How should this PDF open?</h2>
          <button onClick={onClose} aria-label="Close" className="grid place-items-center w-8 h-8 rounded-[8px] text-white/60 hover:text-white hover:bg-white/10"><X size={16} /></button>
        </div>
        <p className="text-[.72rem] text-white/50 mb-3 truncate">{fileName}</p>
        <Choice testId="pdf-open-read" icon={<BookOpenCheck size={15} />} title="Read and sign" detail="Open it like a PDF reader: read, fill in forms, sign." onClick={onRead} />
        <Choice testId="pdf-open-pages" icon={<Layers size={15} />} title="Editable pages" detail="Each page exactly as it looks, ready to write and mark up on." onClick={onPages} />
        <Choice testId="pdf-open-text" icon={<FileText size={15} />} title="Text only" detail="Just the words, as a document you can edit." onClick={onText} />
      </div>
    </div>
  );
};

export const GenerateMenu: React.FC<{ onLocal: () => void; onMake: () => void; onCreations: () => void; onClose: () => void; style?: React.CSSProperties }> = ({ onLocal, onMake, onCreations, onClose, style }) => {
  useEscape(onClose);
  return (
    <div role="menu" aria-label="Generate" className="absolute z-[95] w-[300px] p-1.5 rounded-[12px]" style={{ ...panel, ...style }} onMouseLeave={onClose}>
      <div className="px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[.12em] text-white/30">Generate</div>
      <Choice testId="generate-make" icon={<Sparkles size={15} />} title="Make with Aria" detail="Say what you want. Free on this PC when it can; asks before using credits." onClick={() => { onMake(); onClose(); }} />
      <Choice testId="generate-local" icon={<Cpu size={15} />} title="Studio on this computer" detail="Full controls on your graphics card. Private, free, works offline." onClick={() => { onLocal(); onClose(); }} />
      <Choice testId="generate-creations" icon={<Images size={15} />} title="My creations" detail="Everything you've generated, ready to place." onClick={() => { onCreations(); onClose(); }} />
    </div>
  );
};

export const ShareMenu: React.FC<{ onPeople: () => void; onEmbed: () => void; onPublish: () => void; canPublish: boolean; onClose: () => void }> = ({ onPeople, onEmbed, onPublish, canPublish, onClose }) => {
  useEscape(onClose);
  return (
    <div role="menu" aria-label="Share" className="absolute right-0 top-10 z-[95] w-[300px] p-1.5 rounded-[12px]" style={panel} onMouseLeave={onClose}>
      <Choice testId="share-people" icon={<Users size={15} />} title="Invite people or copy a link" detail="Choose who can view or edit." onClick={() => { onPeople(); onClose(); }} />
      <Choice testId="share-embed" icon={<Code2 size={15} />} title="Embed on a website" detail="A live copy of a page inside another site." onClick={() => { onEmbed(); onClose(); }} />
      {canPublish && <Choice testId="share-publish" icon={<Lock size={15} />} title="Publish version" detail="Freeze this version so people see exactly what you approved." onClick={() => { onPublish(); onClose(); }} />}
      <div className="px-3 pt-1 pb-1.5 text-[.62rem] text-white/35 flex items-center gap-1"><Link2 size={11} /> Links stay private until you share them.</div>
    </div>
  );
};
