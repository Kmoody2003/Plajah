// Channel → Chora Studio hand-off lab: builds the project a FAST channel song hands off
// (services/fast/choraHandoff.ts) and opens it in the Beats room, signed out, from this device's
// local copy — so MEKA Groups, scenes, sections, the Timeline, folders and the Mixer can be checked.
// Served by the Chora Studio lab server: npx vite --config chora-studio-lab.vite.config.mjs
//   -> http://127.0.0.1:3187/chora-handoff-lab.html?i=1            (song index in the 20:00 UTC set)
//   -> http://127.0.0.1:3187/chora-handoff-lab.html?i=1&style=jazz-club
import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import BeatsRoom from './components/melos/beats/BeatsRoom';
import { planSet } from './services/pulse/schedule';
import { generatePulseTrack } from './services/pulse/trackGenerator';
import { pulseTrackToGrooveDoc } from './services/pulse/toGrooveDoc';
import { handoffSummary } from './services/fast/choraHandoff';
import { putLocal } from './services/melos/beats/localDocCache';

const q = new URLSearchParams(location.search);
const hourMs = Number(q.get('hour')) || Date.UTC(2026, 11, 4, 20);
const index = Number(q.get('i') ?? 1);
const style = q.get('style');
const plan = planSet(hourMs).tracks[index];
const track = generatePulseTrack(style ? { ...plan, styleId: style as typeof plan.styleId } : plan, {});
const doc = pulseTrackToGrooveDoc(track, '');
doc.id = `handoff_${hourMs}_${index}_${style ?? track.style.id}`;
doc.updatedAt = Date.now();
(window as unknown as Record<string, unknown>).__handoff = { doc, track, summary: handoffSummary(doc), bass: track.seats.bass };

void putLocal('groove', null, doc).then(() => {
  createRoot(document.getElementById('root')!).render(
    <Suspense fallback={<div style={{ padding: 24 }}>Loading Chora Studio…</div>}>
      <BeatsRoom onClose={() => { /* lab */ }} payload={{ grooveId: doc.id }} />
    </Suspense>,
  );
});
