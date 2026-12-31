// Floor Plan Builder lab (no app shell, no sign-in): npm run lab:floorplan → http://127.0.0.1:3162/floor-plan-lab.html
// ?guests=180&template=ballroom_grand&right=MATERIALS&left=CAPTURE&view=3D
import { createRoot } from 'react-dom/client';
import './index.css';
import FloorPlanBuilder from './components/floorPlan/FloorPlanBuilder';

const q = new URLSearchParams(location.search);
try { if (q.has('fresh')) localStorage.removeItem('plajah.floorPlans.v1'); } catch { /* storage blocked */ }
createRoot(document.getElementById('root')!).render(
  <div style={{ height: '100vh' }}>
    <FloorPlanBuilder
      templateKey={q.get('template') || 'ballroom_mid'}
      initialBrief={{ title: q.get('title') || 'Harper & Lee Wedding', guestCount: Number(q.get('guests')) || 150, theme: 'Garden romance, blush and gold' }}
      startLeft={(q.get('left') as any) || 'EVENT'}
      startRight={(q.get('right') as any) || 'CHECK'}
    />
  </div>,
);
