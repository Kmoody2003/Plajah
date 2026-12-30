// What DXF has no words for. A DXF is lines and letters, so walls, doors, room tags, floors and the scanned sheet
// underneath would come back as plain linework. Our writer keeps them in DXF comment lines (code 999), which every
// other program skips. If the drawing was changed elsewhere, the geometry in the file wins and only the sheets and
// the notes are taken from here.
import type { CadBlock, CadEntity2D, CadLayer, CadModel } from './model';
import type { CadLevel, CadRoof } from './levels';
import type { Issue } from './bcf';
import { cleanUnderlay, type Underlay } from './underlay';

const TAG = 'PLAJAH1 ', PIECE = 230;
interface Kept { v: 1; sum: string; units: CadModel['units']; layers: CadLayer[]; entities: CadEntity2D[]; blocks: CadBlock[]; levels?: CadLevel[]; roof?: CadRoof; issues?: Issue[]; underlays?: Underlay[]; meta?: Record<string, string> }

/** FNV-1a over the drawn part of the file, blind to line endings. */
export function checksum(s: string): string { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 13) continue; h = Math.imul(h ^ c, 0x01000193) >>> 0; } return h.toString(36); }
const drawn = (dxf: string) => { const i = dxf.search(/(^|\n)\s*2\r?\nENTITIES/); return i < 0 ? '' : dxf.slice(i).trim(); };

/** Does this model hold anything a DXF would lose? */
export const needsNative = (m: CadModel) => !!m.underlays?.length || (m.levels?.length ?? 0) > 1 || !!m.roof || !!m.issues?.length || m.entities.some(e => ['wall', 'room', 'dimension', 'insert', 'hatch', 'ellipse', 'spline'].includes(e.type));
/** Put the comment lines in front of a finished DXF. */
export function withNative(dxf: string, m: CadModel): string {
  const kept: Kept = { v: 1, sum: checksum(drawn(dxf)), units: m.units, layers: m.layers, entities: m.entities, blocks: m.blocks, levels: m.levels, roof: m.roof, issues: m.issues?.map(({ picture: _p, ...i }) => i), underlays: m.underlays?.map(({ full, image, ...u }) => (u.own ? u : { ...u, full, image })), meta: Object.fromEntries(Object.entries(m.meta).filter(([k]) => k.startsWith('guide') || k.startsWith('sheet'))) };
  // Plain ASCII with no spaces, so no program can trim or re-encode a piece.
  const text = encodeURIComponent(JSON.stringify(kept)), out: string[] = [];
  for (let i = 0; i < text.length; i += PIECE) out.push('999', TAG + text.slice(i, i + PIECE));
  return `${out.join('\r\n')}\r\n${dxf}`;
}
const TYPES = new Set(['line', 'polyline', 'circle', 'arc', 'ellipse', 'spline', 'text', 'point', 'face', 'hatch', 'insert', 'dimension', 'wall', 'room']);
/** Every number finite, every colour a colour, every type one we draw. */
function sound(x: any, key = ''): boolean {
  if (x === null) return false; if (typeof x === 'number') return Number.isFinite(x);
  if (typeof x === 'string') return key !== 'color' || /^#[0-9a-f]{3,8}$/i.test(x);
  return typeof x !== 'object' || (Array.isArray(x) ? x.every(v => sound(v)) : Object.entries(x).every(([k, v]) => sound(v, k)));
}
const good = (list: any[]) => list.every(e => e && TYPES.has(e.type) && typeof e.layer === 'string' && sound(e));

/** Read the comment lines back. `comments` are the values of every 999 group, in order. */
export function readNative(comments: string[], dxf: string): { whole: boolean; kept: Kept } | null {
  const text = comments.filter(c => c.startsWith(TAG)).map(c => c.slice(TAG.length)).join(''); if (!text || text.length > 80_000_000) return null;
  try {
    const k = JSON.parse(decodeURIComponent(text)) as Kept; if (k.v !== 1 || !Array.isArray(k.entities) || !Array.isArray(k.blocks) || !Array.isArray(k.layers) || !good(k.entities) || !sound(k.layers) || !k.blocks.every(b => typeof b?.name === 'string' && Array.isArray(b.entities) && good(b.entities))) return null;
    if (!Array.isArray(k.levels) || !sound(k.levels)) k.levels = undefined; if (!k.roof || !sound(k.roof)) k.roof = undefined;
    k.issues = (Array.isArray(k.issues) ? k.issues : []).filter(i => i && sound(i) && [i.id, i.title, i.text, i.by, i.at, i.kind].every(t => typeof t === 'string') && (i.status === 'Open' || i.status === 'Closed') && Array.isArray(i.parts) && i.parts.every(t => typeof t === 'string') && Array.isArray(i.replies) && i.replies.every(r => r && [r.id, r.by, r.at, r.text].every(t => typeof t === 'string')));
    k.underlays = (Array.isArray(k.underlays) ? k.underlays : []).map(cleanUnderlay).filter((u): u is Underlay => !!u);
    return { whole: k.sum === checksum(drawn(dxf)), kept: k };
  } catch { return null; }
}
