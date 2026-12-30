// Issues on a model, and BCF 2.1, the open file that carries them between BIM programs (buildingSMART). An issue
// names the parts it is about by their IFC GlobalId, so it opens on the same wall in another tool.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { escapeXml as x, kid, kids, readXml, textOf } from './xml';

export type IssueStatus = 'Open' | 'Closed';
export interface IssueCamera { /** Metres, z up. */ eye: [number, number, number]; dir: [number, number, number]; up: [number, number, number]; fov: number }
export interface Issue { id: string; title: string; text: string; status: IssueStatus; kind: string; by: string; at: string; /** GlobalIds. */ parts: string[]; replies: Array<{ id: string; by: string; at: string; text: string }>; camera?: IssueCamera; picture?: Uint8Array }

export const newId = () => (globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)));
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n', v3 = (tag: string, p: number[]) => `<${tag}><X>${p[0]}</X><Y>${p[1]}</Y><Z>${p[2]}</Z></${tag}>`;
const when = (s: string) => { const d = new Date(s); return Number.isFinite(+d) ? d.toISOString() : new Date(0).toISOString(); };
export function writeBcf(issues: Issue[], project: string): Uint8Array {
  const f: Record<string, Uint8Array> = { 'bcf.version': strToU8(`${HEAD}<Version VersionId="2.1"><DetailedVersion>2.1</DetailedVersion></Version>`), 'project.bcfp': strToU8(`${HEAD}<ProjectExtension><Project ProjectId="${newId()}"><Name>${x(project)}</Name></Project><ExtensionSchema></ExtensionSchema></ProjectExtension>`) };
  for (const i of issues) {
    const look = i.parts.length || i.camera ? newId() : '', notes = [...(i.text ? [{ id: newId(), by: i.by, at: i.at, text: i.text }] : []), ...i.replies];
    f[`${i.id}/markup.bcf`] = strToU8(`${HEAD}<Markup><Topic Guid="${x(i.id)}" TopicType="${x(i.kind)}" TopicStatus="${i.status}"><Title>${x(i.title)}</Title><CreationDate>${when(i.at)}</CreationDate><CreationAuthor>${x(i.by || 'Unknown')}</CreationAuthor>${i.text ? `<Description>${x(i.text)}</Description>` : ''}</Topic>${notes.slice(i.text ? 1 : 0).map(c => `<Comment Guid="${x(c.id)}"><Date>${when(c.at)}</Date><Author>${x(c.by || 'Unknown')}</Author><Comment>${x(c.text)}</Comment></Comment>`).join('')}${look ? `<Viewpoints Guid="${look}"><Viewpoint>viewpoint.bcfv</Viewpoint>${i.picture ? '<Snapshot>snapshot.png</Snapshot>' : ''}</Viewpoints>` : ''}</Markup>`);
    if (look) f[`${i.id}/viewpoint.bcfv`] = strToU8(`${HEAD}<VisualizationInfo Guid="${look}"><Components>${i.parts.length ? `<Selection>${i.parts.map(g => `<Component IfcGuid="${x(g)}"/>`).join('')}</Selection>` : ''}<Visibility DefaultVisibility="true"/></Components>${i.camera ? `<PerspectiveCamera>${v3('CameraViewPoint', i.camera.eye)}${v3('CameraDirection', i.camera.dir)}${v3('CameraUpVector', i.camera.up)}<FieldOfView>${i.camera.fov}</FieldOfView></PerspectiveCamera>` : ''}</VisualizationInfo>`);
    if (look && i.picture) f[`${i.id}/snapshot.png`] = i.picture;
  }
  return zipSync(f, { level: 6 });
}
/** Reads BCF 2.0, 2.1 and 3.0 topics. Pictures are left out. */
export function readBcf(bytes: Uint8Array): Issue[] {
  let total = 0; const files = unzipSync(bytes, { filter: f => { if (!/(^|\/)(markup\.bcf|[^/]+\.bcfv)$/i.test(f.name)) return false; total += f.originalSize; if (f.originalSize > 20_000_000 || total > 200_000_000) throw new Error('This BCF file is too large to open safely.'); return true; } }), out: Issue[] = [];
  for (const name of Object.keys(files).filter(k => /markup\.bcf$/i.test(k)).sort()) {
    const root = readXml(strFromU8(files[name]).replace(/^\uFEFF/, '')), t = kid(root, 'Topic'); if (!t) continue; const dir = name.slice(0, name.lastIndexOf('/') + 1), v = Object.keys(files).find(k => k.startsWith(dir) && /\.bcfv$/i.test(k)), view = v ? readXml(strFromU8(files[v]).replace(/^\uFEFF/, '')) : undefined, cam = kid(view, 'PerspectiveCamera');
    const p3 = (tag: string) => { const e = kid(cam, tag), p = ['X', 'Y', 'Z'].map(k => Number(textOf(e, k) || NaN)); return p.every(Number.isFinite) ? p as [number, number, number] : null; }, eye = p3('CameraViewPoint'), d = p3('CameraDirection'), up = p3('CameraUpVector');
    const comments = [...kids(root, 'Comment'), ...kids(kid(t, 'Comments'), 'Comment')];
    out.push({ id: t.attrs.Guid || newId(), title: textOf(t, 'Title').slice(0, 300) || 'Untitled', text: textOf(t, 'Description'), status: /closed|resolved|done/i.test(t.attrs.TopicStatus ?? '') ? 'Closed' : 'Open', kind: t.attrs.TopicType || 'Issue', by: textOf(t, 'CreationAuthor'), at: when(textOf(t, 'CreationDate')), parts: [...new Set(kids(kid(kid(view, 'Components'), 'Selection'), 'Component').map(c => c.attrs.IfcGuid).filter(Boolean))], replies: comments.map(c => ({ id: c.attrs.Guid || newId(), by: textOf(c, 'Author'), at: when(textOf(c, 'Date')), text: textOf(c, 'Comment') })), ...(eye && d && up ? { camera: { eye, dir: d, up, fov: Number(textOf(cam, 'FieldOfView')) || 60 } } : {}) });
  }
  if (!out.length) throw new Error('There are no issues in this BCF file.'); return out;
}
