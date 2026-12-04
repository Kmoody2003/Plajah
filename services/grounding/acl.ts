// Read access for sources, checked at query time. Account wall: an org source is never readable from
// outside its org, and being an org admin grants nothing on its own — the ACL has to name you.
import type { Pack, Source, SourceDoc, Viewer } from './types';

export function canRead(source: Source, viewer: Viewer): boolean {
  if (source.orgId && source.orgId !== viewer.orgId) return false;
  if (source.ownerUid === viewer.uid) return true;
  const acl = source.acl;
  if (!acl) return false;
  if (acl.uids?.includes(viewer.uid)) return true;
  if (!source.orgId) return false;
  if (acl.orgWide) return true;
  return !!acl.departmentIds?.some(d => viewer.departmentIds?.includes(d));
}

/** The sources of a pack this viewer may search. */
export function readableSources(pack: Pack, docs: SourceDoc[], viewer: Viewer): SourceDoc[] {
  const inPack = new Set(pack.sourceIds);
  return docs.filter(d => inPack.has(d.source.id) && d.source.packId === pack.id && canRead(d.source, viewer));
}
