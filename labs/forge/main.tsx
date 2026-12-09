// Plajah Forge lab: the real Forge workspace on the real /api/gen-cloud router with fake providers
// (forge-lab.vite.config.mjs). ?as=member shows a Free account; the default is Plajah staff.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { PhotosMade } from '../../components/make/appMake';

createRoot(document.getElementById('root')!).render(<div style={{ padding: 12 }}><PhotosMade /></div>);
