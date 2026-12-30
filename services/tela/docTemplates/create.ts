// docTemplates/create — a brand-new Tutto document from a template, for doors outside Tutto
// (the Newsstand, Museion). Inside an open document, use apply.ts instead.
import type { TelaDevice, TelaDoc, TelaFrame } from '../../../types';
import { templateDevice } from './apply';
import { structureById, templateById, themeById } from './library';

export function newTemplateDoc(templateId: string, ownerId: string, id: string, now = Date.now()): TelaDoc | null {
  const t = templateById(templateId), st = t && structureById(t.structureId), th = t && themeById(t.themeId);
  if (!t || !st || !th) return null;
  const devices: Record<string, TelaDevice> = {}, frames: TelaFrame[] = [];
  st.pages.forEach((page, i) => {
    const d = templateDevice(`dev_${id}_${i}`, page, th);
    devices[d.id] = d;
    frames.push({ id: `frame_${id}_${i}`, kind: 'PAPER', preset: 'LETTER', x: 0, y: i * (1056 + 54), w: 816, h: 1056, deviceIds: [d.id], label: page.label });
  });
  return { id, ownerId, title: `Untitled ${st.name.toLowerCase()}`, frames, devices, bindings: [], createdAt: now, updatedAt: now } as TelaDoc;
}
