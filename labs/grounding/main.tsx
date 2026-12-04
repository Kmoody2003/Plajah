// Grounding lab: the real chat-with-sources surface over a made-up example pack.
//   npx vite --config grounding-lab.vite.config.mjs -> http://127.0.0.1:3268/grounding-lab.html
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import SourceChat from '../../components/grounding/SourceChat';
import fixtures from '../../tests/fixtures/grounding/packs.json';

const VIEWER = { uid: 'lab-user' };
const STARTER = { name: fixtures.packs[0].name, sources: fixtures.packs[0].sources };

createRoot(document.getElementById('root')!).render(
  <div style={{ height: '100dvh' }}>
    <SourceChat viewer={VIEWER} starter={STARTER} />
  </div>,
);
