// Plans simulation lab: the example house, or ?bare for missing documents and ?plan for a plan with no survey.
import React from 'react';
import { createRoot } from 'react-dom/client';
import BuildingStage from '../../components/plans/sim/BuildingStage';
import { exampleFacts } from '../../services/plans/site/example';
import type { ProjectFacts } from '../../services/plans/types';
const q = new URLSearchParams(location.search), x = exampleFacts(), facts: ProjectFacts = q.has('bare') ? { climate: x.climate } : q.has('plan') ? { ...x, site: undefined } : q.has('land') ? { climate: x.climate, site: { ...x.site!, building: undefined } } : x;
createRoot(document.getElementById('root')!).render(<main style={{ maxWidth: 1120, margin: '0 auto', padding: '20px clamp(16px, 4vw, 32px) 60px' }}><BuildingStage facts={facts} start={(q.get('start') as 'rain') ?? 'rain'} onPick={id => console.log('picked', id)} /></main>);
