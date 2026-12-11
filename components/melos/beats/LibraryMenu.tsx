// One Library. Everything that used to be its own toolbar button (genres, hand drums, drummers,
// basslines, the Sound Gallery, the Universal Library, scores from Chora, showcase templates) is
// one list, grouped by what it gives you. The toolbar shows it as a single menu; MEKA's left
// panel shows the same list as its "More" tab.

import React, { useState } from 'react';
import { ChevronDown, Library } from 'lucide-react';

export type LibraryGroup = 'Grooves' | 'Sounds' | 'Songs and templates';

export interface LibraryAction {
  id: string;
  group: LibraryGroup;
  label: string;
  hint: string;
  color: string;
  onOpen: () => void;
}

const GROUPS: LibraryGroup[] = ['Grooves', 'Sounds', 'Songs and templates'];

/** The grouped list itself — used inside the menu and in MEKA's left panel. */
export const LibraryActionList: React.FC<{ actions: LibraryAction[]; onPicked?: () => void }> = ({ actions, onPicked }) => (
  <div className="flex flex-col gap-2">
    {GROUPS.map((g) => {
      const items = actions.filter((a) => a.group === g);
      if (!items.length) return null;
      return (
        <div key={g}>
          <div className="px-2 pb-1 text-[9px] font-black uppercase tracking-[0.16em] text-white/35">{g}</div>
          {items.map((a) => (
            <button
              key={a.id}
              onClick={() => { a.onOpen(); onPicked?.(); }}
              className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/[0.07] flex items-start gap-2"
            >
              <span className="w-2 h-2 rounded-[3px] mt-[5px] shrink-0" style={{ background: a.color }} />
              <span className="min-w-0">
                <span className="block text-[12px] text-white">{a.label}</span>
                <span className="block text-[10.5px] text-white/45 leading-snug">{a.hint}</span>
              </span>
            </button>
          ))}
        </div>
      );
    })}
  </div>
);

/** The toolbar's one Library button. */
export const LibraryMenu: React.FC<{ actions: LibraryAction[] }> = ({ actions }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Library: grooves, drummers, sounds, instruments, songs and templates"
        className={`h-6 px-2.5 rounded-lg text-[10px] border flex items-center gap-1 shrink-0 whitespace-nowrap font-semibold ${open ? 'border-white/40 text-white bg-white/10' : 'border-white/20 text-white/80 hover:bg-white/10'}`}
      ><Library size={11} /> Library <ChevronDown size={10} /></button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute z-50 top-7 right-0 w-72 max-h-[70vh] overflow-y-auto rounded-xl border border-white/12 bg-[#0c0d12] shadow-2xl p-1.5">
            <LibraryActionList actions={actions} onPicked={() => setOpen(false)} />
          </div>
        </>
      )}
    </div>
  );
};
