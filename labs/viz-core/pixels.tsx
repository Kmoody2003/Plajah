// The real Plajah Pixels studio, on its own page.
import React from 'react'; import { createRoot } from 'react-dom/client';
import '../../index.css';
import Studio from '../../components/plajahPixels/PlajahPixelsStudio';
createRoot(document.getElementById('root')!).render(<div style={{ height: '100vh' }}><Studio {...({} as any)} /></div>); (window as any).ready = true;
