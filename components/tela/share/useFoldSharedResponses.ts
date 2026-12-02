// While the owner or an editor has a shared document open in Tela, what viewers sent back from the shared viewer
// (signatures, form values, assignment answers) is written into the document as rows of the form's Base.
// Row ids are derived from the response, so two editors folding at once add each response once.

import { useEffect, useRef } from 'react';
import type { TelaDoc, TelaRow } from '../../../types';
import type { TelaOp } from '../telaOps';
import type { CoProject, CoRole } from '../../../services/coedit/project';
import { canOpenEditor, pendingResponses } from '../../../services/tela/share/shareModes';
import { listResponses, markResponsesFolded } from '../../../services/tela/share/responsesClient';
import { gradeTelaAssignment } from '../../../services/telaAssignmentEngine';

const EVERY_MS = 45_000;

export const responseRowId = (uid: string, responseId: string) => `shr_${uid.slice(0, 40)}_${responseId}`.slice(0, 160);

export function useFoldSharedResponses(project: CoProject | null, role: CoRole | null, docRef: { current: TelaDoc | null }, dispatchOp: (op: TelaOp) => void) {
  const busy = useRef(false);
  const dispatch = useRef(dispatchOp);
  dispatch.current = dispatchOp;
  const pid = project?.id;
  const allowed = canOpenEditor(role);

  useEffect(() => {
    if (!pid || !allowed) return;
    let alive = true;
    const fold = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const { sheets } = await listResponses(pid);
        const doc = docRef.current;
        if (!alive || !doc) return;
        const done = new Map<string, string[]>();
        for (const r of pendingResponses(sheets)) {
          const base = doc.devices[r.baseDeviceId];
          const form = doc.devices[r.formDeviceId];
          if (base?.type !== 'BASE') continue;
          const id = responseRowId(r.uid, r.id);
          if (!base.rows.some((row) => row.id === id)) {
            const known = new Set(base.fields.map((f) => f.id));
            const values = Object.fromEntries(Object.entries(r.values).filter(([k]) => known.has(k)));
            const assignment = form?.type === 'FORM' && form.assignment?.enabled;
            const row: TelaRow = {
              id,
              values,
              ...(assignment ? { grading: gradeTelaAssignment(base, values) } : {}),
              submissionAudit: {
                studentId: r.uid, studentName: r.name, status: 'TURNED_IN', openedAt: r.openedAt ?? r.submittedAt,
                submittedAt: r.submittedAt, turnedInAt: r.submittedAt, durationMs: r.openedAt ? Math.max(0, r.submittedAt - r.openedAt) : undefined,
              },
            };
            dispatch.current({ type: 'ADD_BASE_ROW', deviceId: base.id, row });
          }
          done.set(r.uid, [...(done.get(r.uid) || []), r.id]);
        }
        if (done.size) await markResponsesFolded(pid, [...done].map(([uid, ids]) => ({ uid, ids })));
      } catch {
        /* offline or access changed: the next pass tries again */
      } finally {
        busy.current = false;
      }
    };
    void fold();
    const timer = setInterval(() => void fold(), EVERY_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [pid, allowed, docRef]);
}
