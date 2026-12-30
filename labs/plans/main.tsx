import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import ProjectReview from '../../components/plans/ProjectReview';
(window as any).__files = () => import('./files');
createRoot(document.getElementById('root')!).render(<ProjectReview start={location.hash === '#example' ? 'example' : location.hash === '#learn' ? 'learn' : undefined} onClose={() => console.info('[lab] close')} />);
