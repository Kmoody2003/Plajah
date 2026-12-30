// The working behind an exact answer: its decimal value, notes and steps.
import React from 'react';
import type { Worked } from '../../../services/compute/run';
import { Typeset } from './Typeset';

export const Working: React.FC<{ w: Omit<Worked, 'latex'>; open?: boolean }> = ({ w, open }) => <>
  {w.near && <p className="cx-near">Also as a number: <b>{w.near}</b></p>}
  {w.notes?.map((n, i) => <p key={i} className="cx-near">{n}</p>)}
  {!!w.steps?.length && <details className="cx-steps" open={open}><summary>Steps</summary><ol>{w.steps.map((s, i) => <li key={i}><p>{s.say}</p>{s.latex && <Typeset latex={s.latex} />}</li>)}</ol></details>}
</>;
