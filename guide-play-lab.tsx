// Chora Teach Me to Play — Guide Play lab. Plug in a MIDI controller (or use the computer keys).
//   npx vite --config guide-play-lab.vite.config.mjs  ->  http://127.0.0.1:3321/guide-play-lab.html
//   ?ex=bass-root-fifth   opens a lesson directly
import React from 'react';
import { createRoot } from 'react-dom/client';
import GuidePlay from './components/melos/teach/GuidePlay';

const ex = new URLSearchParams(location.search).get('ex') ?? undefined;
createRoot(document.getElementById('root')!).render(<GuidePlay initialExerciseId={ex} />);
