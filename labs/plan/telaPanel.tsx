// Plan lab: a project's Tela document, side by side with Plan. Renders the real Tela Base from the real Plan→Tela
// mapper (services/plan/telaProject.ts) and sends edits back the way components/plan/planTela.ts does — minus
// Tela's storage, which this lab can't run. The brief is a plain editor over the same Writer blocks.
import React, { useSyncExternalStore } from 'react';
import TelaBase from '../../components/tela/TelaBase';
import type { PlanStore } from '../../services/plan/store';
import { liveTasks } from '../../services/plan/model';
import { briefBlocks, briefFromBlocks, buildPlanTelaDoc, planFieldOf, taskFromRow, taskPatchFromCell } from '../../services/plan/telaProject';
import type { TelaBaseDevice } from '../../types';

export function LabTelaPanel({ store, projectId, onClose }: { store: PlanStore; projectId: string; onClose: () => void }) {
  const state = useSyncExternalStore(fn => store.subscribe(fn), () => store.state);
  const project = state.projects[projectId];
  if (!project || project.deleted) return null;
  const doc = buildPlanTelaDoc(project, liveTasks(state), store.uid, null, 0);
  const base = Object.values(doc.devices).find(d => d.type === 'BASE') as TelaBaseDevice;
  (window as any).__plan.telaDoc = doc;
  const setCell = (rowId: string, fieldId: string, value: string) => {
    const f = planFieldOf(base.fields.find(x => x.id === fieldId)); if (!f) return;
    const t = store.state.tasks[rowId];
    if (!t) { store.putTask(taskFromRow({ id: rowId, values: { [fieldId]: value } }, project, store.uid)); return; }
    const p = taskPatchFromCell(t, f, value); if (p) store.updateTask(rowId, p);
  };
  const blocks = briefBlocks(project);
  return (
    <div id="lab-tela" style={{ position: 'fixed', inset: '40px 40px 40px auto', width: 'min(820px, 70vw)', zIndex: 60, background: '#ECE8F1', borderRadius: 18, boxShadow: '0 30px 80px rgba(0,0,0,.55)', display: 'flex', flexDirection: 'column', overflow: 'hidden', color: '#1B1523' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: '#1B1523', color: '#fff', font: '600 13px Outfit, system-ui' }}>
        <span style={{ opacity: .6 }}>Tela</span> {doc.title} <span style={{ opacity: .5, fontWeight: 400 }}>· {doc.id}</span>
        <button type="button" onClick={onClose} style={{ marginLeft: 'auto', background: 'transparent', color: '#fff', border: '1px solid #ffffff40', borderRadius: 8, padding: '2px 10px', cursor: 'pointer' }}>Close</button>
      </div>
      <div style={{ padding: 14, display: 'grid', gap: 12, overflow: 'auto' }}>
        <div id="lab-tela-brief" style={{ background: '#fff', borderRadius: 6, padding: '18px 22px', boxShadow: '0 1px 3px rgba(0,0,0,.12)' }}>
          <div style={{ font: '700 10px system-ui', letterSpacing: '.08em', textTransform: 'uppercase', color: '#9A8FAC', marginBottom: 6 }}>Brief · Writer</div>
          {blocks.map((b, i) => (
            <div key={b.id} contentEditable suppressContentEditableWarning data-block={b.id}
              onBlur={e => { const next = blocks.map((x, j) => j === i ? { ...x, text: (e.target as HTMLElement).innerHTML } : x); store.updateProject(project.id, { brief: briefFromBlocks(next) }); }}
              style={{ outline: 'none', minHeight: 20, font: b.kind === 'h1' ? '700 22px Outfit, system-ui' : '15px/1.5 system-ui', margin: '4px 0' }}
              dangerouslySetInnerHTML={{ __html: b.text }} />
          ))}
        </div>
        <div style={{ height: 360, borderRadius: 8, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,.12)' }}>
          <TelaBase device={base}
            onAddField={() => {}} onUpdateField={() => {}} onDeleteField={() => {}}
            onAddRow={row => store.putTask(taskFromRow(row, project, store.uid))}
            onSetCell={setCell}
            onDeleteRow={id => store.deleteTask(id)} />
        </div>
      </div>
    </div>
  );
}
