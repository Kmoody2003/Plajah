// The whole Health & Fitness page, signed out.  health-lab server -> /health-hub-lab.html
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PlajahHealthFitnessView from '../../components/PlajahHealthFitnessView';

createRoot(document.getElementById('root')!).render(
  <div className="min-h-screen bg-[#020202] text-white">
    <PlajahHealthFitnessView onOpenVigor={() => { document.title = 'Vigor opened'; }} />
  </div>,
);
