// Drawing reader lab. The home screen by default; #aria opens a sheet with a stand-in for Aria, #big opens a very large sheet,
// #picture gives it a picture of the sheet, and #broken a picture that cannot load.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { paintSheet } from '../../components/plans/reader/SheetTable';
import DrawingReader, { LearnToRead } from '../../components/plans/reader/DrawingReader';
import { cabin } from '../../services/plans/learn/samples';
import type { PlanSheet, Stroke } from '../../services/plans/types';
const big = (): PlanSheet => { const s = cabin(), more: Stroke[] = Array.from({ length: 80_000 }, (_, i) => [600 + (i * 37) % 420, 30 + (i * 53) % 720, 604 + (i * 37) % 420, 30 + (i * 53) % 720 + i % 5, 0.2]); return { ...s, id: 'big', strokes: [...s.strokes!, ...more] }; };
const stand = async (_b: unknown, q: string) => { await new Promise(r => setTimeout(r, 600)); if (/fail/.test(q)) throw new Error('no'); return 'This looks like a window drawn in a wall.'; };
const photo = () => { const s = cabin(), c = document.createElement('canvas'); c.width = 2448; c.height = 1584; const g = c.getContext('2d')!; g.fillStyle = '#dfeaf5'; g.fillRect(0, 0, 2448, 1584); g.scale(2, 2); paintSheet(g, s, 2); return c; };
const at = location.hash, sheet = at === '#big' ? big() : at ? cabin() : null, picture = at === '#picture' ? photo() : at === '#broken' ? '/nothing-here.png' : undefined;
createRoot(document.getElementById('root')!).render(<div style={{ height: '100dvh', overflowY: 'auto' }}>{sheet ? <DrawingReader sheet={sheet} picture={picture} onAskAria={stand} onClose={() => { location.hash = ''; location.reload(); }} /> : <LearnToRead />}</div>);
