// Trainers on a made-up account and server.  health-lab server -> /health-trainers-lab.html  (?out = signed out)
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { TrainersPanel } from '../../components/health/trainers/TrainersPanel';
import type { MyTrainer, TrainerApi } from '../../services/trainers/client';
import { TERMS_VERSION, emptyDraft, missingToPublish, parseDraft, toPublic, type TrainerProfile } from '../../services/trainers/profile';

const person = (uid: string, over: Partial<TrainerProfile>): TrainerProfile => ({
  ...emptyDraft(), uid, published: true, termsVersion: TERMS_VERSION, createdAt: 0, updatedAt: 0,
  identity: { status: 'verified', checkedName: 'Sample P.' }, languages: ['English'], ...over,
});

const others = [
  person('a', { displayName: 'Sample trainer A', headline: 'Strength for people starting late', bio: 'A made-up profile for the lab. Slow, careful strength work for adults who have never lifted before.', specialties: ['Strength', 'Older adults'], certificates: [{ issuer: 'ACE', title: 'Personal Trainer', number: '1' }] }),
  person('b', { displayName: 'Sample trainer B', headline: 'Walking groups and mobility', bio: 'A made-up profile for the lab. Gentle walking and mobility, with an optional prayer at the start.', specialties: ['Walking and running', 'Mobility and flexibility'], faithTracks: ['catholic', 'orthodox'], inPerson: true, city: 'Detroit' }),
];

let me: TrainerProfile = person('me', { published: false, identity: { status: 'none' }, termsVersion: undefined, languages: [] });
const answer = (): MyTrainer => ({ profile: structuredClone(me), missing: missingToPublish(me) });

const api: TrainerApi = {
  watchSignedIn: cb => { cb(!location.search.includes('out')); return () => {}; },
  list: async () => [...others, me].map(toPublic).filter(Boolean) as any,
  mine: async () => {
    // "Stripe" passes as soon as the trainer asks for news.
    if (me.identity.status === 'started') me = { ...me, identity: { status: 'verified', checkedName: 'Jordan R.' } };
    return answer();
  },
  save: async ({ draft, agree, publish }) => {
    me = { ...me, ...parseDraft(draft), ...(agree ? { termsVersion: TERMS_VERSION } : {}) };
    me.published = (publish ?? me.published) && missingToPublish(me).length === 0;
    return answer();
  },
  startCheck: async () => { me = { ...me, identity: { status: 'started' } }; return { url: 'about:blank' }; },
  erase: async () => { me = person('me', { published: false, identity: { status: 'none' }, termsVersion: undefined, languages: [] }); },
  report: async () => ({ duplicate: false }),
};

createRoot(document.getElementById('root')!).render(
  <div className="min-h-screen bg-[#020202] text-white px-4 py-6">
    <div className="max-w-[900px] mx-auto"><TrainersPanel api={api} /></div>
  </div>,
);
