// Tela share lab — the Viewer-mode reader on a seeded document (a volunteer agreement with signature, initials and
// date fields, and a worksheet whose answer boxes sit on the page), plus the Viewer/Editor share panel.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { lab } from './firebaseStub';
import { TelaShareReader } from '../../components/tela/share/TelaSharedViewer';
import { CollabPeople } from '../../components/collab/CollabPeople';
import type { TelaDoc, TelaField } from '../../types';
import type { CoProject } from '../../services/coedit/project';

const now = Date.now();
const field = (id: string, name: string, type: TelaField['type'], extra: Partial<TelaField> = {}): TelaField => ({ id, name, type, ...extra });
const block = (id: string, kind: 'h1' | 'h2' | 'p', text: string) => ({ id, kind, text });

const doc: TelaDoc = {
  id: 'tela_lab_share', ownerId: 'owner1', title: 'Volunteer agreement + worksheet', createdAt: now, updatedAt: now,
  frames: [
    { id: 'fr1', kind: 'PAPER', preset: 'LETTER' as any, x: 0, y: 0, w: 816, h: 520, deviceIds: ['w1'], label: 'Agreement' },
    { id: 'fr2', kind: 'PAPER', preset: 'LETTER' as any, x: 0, y: 600, w: 816, h: 720, deviceIds: ['form1'], label: 'Sign' },
    { id: 'fr3', kind: 'PAPER', preset: 'LETTER' as any, x: 0, y: 1400, w: 816, h: 560, deviceIds: ['v1', 'form2'], label: 'Worksheet' },
  ],
  devices: {
    w1: { id: 'w1', type: 'WRITER', blocks: [
      block('b1', 'h1', 'Volunteer agreement'),
      block('b2', 'p', 'Thank you for serving with the Greater Grace youth program. Please read the terms below, then sign on the next page.'),
      block('b3', 'h2', 'Terms'),
      block('b4', 'p', '1. Volunteers complete a background check before working with minors.'),
      block('b5', 'p', '2. Two adults are present in every room. 3. Photos of children are never posted without written consent.'),
    ] },
    base1: { id: 'base1', type: 'BASE', name: 'Signatures', rows: [], fields: [
      field('f_name', 'Full name', 'TEXT'),
      field('f_role', 'Serving as', 'SELECT', { options: ['Classroom helper', 'Teacher', 'Driver'] }),
      field('f_agree', 'I agree to the terms', 'CHECKBOX'),
      field('f_init', 'Initials (terms 1–3)', 'INITIALS'),
      field('f_sig', 'Signature', 'SIGNATURE'),
      field('f_date', 'Date signed', 'DATE'),
    ] },
    form1: { id: 'form1', type: 'FORM', baseDeviceId: 'base1', title: 'Sign the agreement' },
    v1: { id: 'v1', type: 'VECTOR', width: 816, height: 560, objects: [
      { id: 't1', kind: 'TEXT', x: 48, y: 40, w: 700, h: 40, text: 'Worksheet · Fractions', fontSize: 28, fontWeight: 800, fill: '#1B1523', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1 },
      { id: 't2', kind: 'TEXT', x: 48, y: 120, w: 520, h: 30, text: '1. What is 1/2 + 1/4 ?', fontSize: 20, fill: '#1B1523', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1 },
      { id: 't3', kind: 'TEXT', x: 48, y: 220, w: 520, h: 30, text: '2. Write 3/4 as a decimal.', fontSize: 20, fill: '#1B1523', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1 },
      { id: 't4', kind: 'TEXT', x: 48, y: 330, w: 520, h: 30, text: 'Student signature', fontSize: 16, fill: '#6E6480', stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1 },
    ] } as any,
    base2: { id: 'base2', type: 'BASE', name: 'Worksheet answers', rows: [], fields: [
      field('q1', 'Question 1', 'TEXT', { layout: { x: 60, y: 20, w: 30, h: 6 }, validation: { mode: 'EXACT', expected: '3/4' } }),
      field('q2', 'Question 2', 'TEXT', { layout: { x: 60, y: 38, w: 30, h: 6 }, validation: { mode: 'NUMERIC_TOLERANCE', expected: '0.75', tolerance: 0.001 } }),
      field('q_sig', 'Student signature', 'SIGNATURE', { layout: { x: 30, y: 57, w: 40, h: 9 } }),
    ] },
    form2: { id: 'form2', type: 'FORM', baseDeviceId: 'base2', presentation: 'POSITIONED', pageDeviceId: 'v1', assignment: { enabled: true, createdAt: now, maxRecordedVideoSeconds: 60, longerVideoPolicy: 'LINK_ONLY', externalVideoProviders: [] } },
  },
  bindings: [],
};

const project: CoProject = {
  id: 'tela__tela_lab_share', kind: 'tela', localId: 'tela_lab_share', title: doc.title, ownerId: 'owner1',
  members: { owner1: 'owner', viewer1: 'viewer', ed1: 'editor' }, memberIds: ['owner1', 'viewer1', 'ed1'],
  names: { owner1: 'Kenne Moody', viewer1: 'Jordan Rivers', ed1: 'Sam Lee' }, createdAt: now, updatedAt: now,
};

function Lab() {
  const [who, setWho] = useState<'viewer1' | 'owner1'>('viewer1');
  const [tab, setTab] = useState<'reader' | 'share'>(() => (new URLSearchParams(location.search).get('tab') === 'share' ? 'share' : 'reader'));
  const pick = (u: 'viewer1' | 'owner1') => { lab.uid = u; lab.role = u === 'owner1' ? 'owner' : 'viewer'; setWho(u); };
  const pill = (on: boolean) => `px-3 h-7 rounded-full text-[12px] font-bold ${on ? 'bg-white text-black' : 'bg-white/10 text-white/70'}`;
  return (
    <div className="fixed inset-0 flex flex-col">
      <div className="h-10 shrink-0 flex items-center gap-2 px-3 bg-black text-white text-[12px]" data-testid="lab-bar">
        <b className="mr-2">Tela share lab</b>
        <button className={pill(tab === 'reader')} onClick={() => setTab('reader')}>Viewer mode</button>
        <button className={pill(tab === 'share')} onClick={() => setTab('share')}>Share panel</button>
        <span className="ml-4 text-white/50">Signed in as</span>
        <button className={pill(who === 'viewer1')} onClick={() => pick('viewer1')}>Jordan (viewer)</button>
        <button className={pill(who === 'owner1')} onClick={() => pick('owner1')}>Kenne (owner)</button>
      </div>
      <div className="flex-1 relative">
        {tab === 'reader' ? (
          <div className="absolute inset-0 [&>div]:!absolute">
            <TelaShareReader key={who} project={project} doc={doc} role={lab.role} onOpenEditor={who === 'owner1' ? () => alert('Opens full Tela (TelaView) for owners and editors.') : undefined} />
          </div>
        ) : (
          <div className="absolute inset-0 bg-[#0e0d14] flex justify-center p-6">
            <div className="w-[340px] h-full rounded-xl border border-white/10 bg-[#15131d] flex flex-col overflow-hidden" key={who}>
              <CollabPeople project={project} presence={[]} me={null} onShare={async () => project} signedIn inCall={new Set()} shareModes />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
