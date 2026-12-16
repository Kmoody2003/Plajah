// The Game Studio room with no app around it (docs/game-studio-unified-plan.md Phase 0).
//   npx vite --config gamestudio-lab.vite.config.mjs  ->  http://127.0.0.1:3262/
//   ?game=<origin> points at the Rift Realm dev server (default http://127.0.0.1:4335).
//   ?built serves the compiled public/games/rift-realm/play bundle directly from this origin.
//   ?vibe opens Vibe Mode, ?pro opens Pro, ?arena starts a player-created Rift MP Arena, ?kith opens Kith Kart.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import GameStudioRoom from '../../components/gamestudio/GameStudioRoom';
import * as ops from '../../services/gamestudio/ops';
import * as runtime from '../../services/gamestudio/runtime';
import { findVibeStarter } from '../../services/gamestudio/vibeStarters';
import { validateProject } from '../../services/gamestudio/validate';

const q = new URLSearchParams(location.search);
const builtRift = `${location.origin}/games/rift-realm/play`;
// one dev server per runtime: ?game= overrides Rift Realm's, ?lexicon= Lexicon's, ?kith= Kith Kart's, ?built uses /games/rift-realm/play
const riftOrigin = q.get('game') || (q.has('built') ? builtRift : 'http://127.0.0.1:4335');
const origin = {
  'rift-realm': riftOrigin,
  'rift-mp-arena': q.get('game') || (q.has('built') ? builtRift : 'http://127.0.0.1:4332'),
  lexicon: q.get('lexicon') || 'http://127.0.0.1:4392',
  'kith-circuit': q.get('kith') || 'http://127.0.0.1:3188',
};
const starterDef = q.get('starter') ? findVibeStarter(q.get('starter')!) : undefined;
const initialProject = starterDef
  ? starterDef.make()
  : q.has('arena')
    ? runtime.newProjectFor('rift-mp-arena', 'My Rift Multiplayer Arena')
    : q.has('kith')
      ? runtime.newProjectFor('kith-circuit', 'My Kith Kart Course')
      : undefined;
(window as any).gameStudio = { ops, runtime, validateProject };

function Lab() {
  const [level, setLevel] = useState<'vibe' | 'simple' | 'pro'>(q.has('vibe') ? 'vibe' : q.has('pro') ? 'pro' : 'simple');
  return <GameStudioRoom level={level} onLevel={setLevel} initialProject={initialProject} runtimeOrigin={origin} admin/>;
}
createRoot(document.getElementById('root')!).render(<Lab/>);
