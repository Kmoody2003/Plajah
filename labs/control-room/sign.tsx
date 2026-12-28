// The page a signer opens from their link, against labs/control-room/ads-server.ts.
import '../../index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import TelaSignPage from '../../components/tela/sign/TelaSignPage';
createRoot(document.getElementById('root')!).render(<TelaSignPage />);
