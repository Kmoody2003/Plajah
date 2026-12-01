// LayerTreePanel — the Layers panel for a vector page or graphics layer, with folders like
// Photoshop and Illustrator: nested groups that collapse, rename, hide and lock as one; drag
// layers into and out of folders (and folders into folders); clipping masks; linked layers
// (move together, stay separate); linked copies (edit one, all update).
//
// Storage and rules: services/tela/studio/structure.ts (groups, clip masks, layer tree) and
// services/tela/studio/linking.ts (links, linked copies, commands). Every change goes out as one
// EDIT_VECTOR_DEVICE op, so it is one undo step and co-edits replay it.

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Crop, Eye, EyeOff, Folder, FolderOpen, Group, Link2, Lock, Minus, Plus, Trash2, Type, Ungroup, Unlink, Unlock } from 'lucide-react';
import type { TelaVectorDevice, TelaVectorObject } from '../../../types';
import { type LayerNode, groupMembers, layerTree, moveTo } from '../../../services/tela/studio/structure';
import { type LayerCommand, type VectorEdit, layerCommand, moveToFolder, nestFolder } from '../../../services/tela/studio/linking';

interface Props {
  device: TelaVectorDevice;
  selectedIds: string[];
  primaryId: string | null;
  onSelect: (ids: string[]) => void;
  onEdit: (edit: VectorEdit) => void;
  onUpdate: (id: string, patch: Partial<TelaVectorObject>) => void;
  onDelete: (id: string) => void;
  onReorder: (id: string, toIndex: number) => void;
  bindContextMenu?: (o: TelaVectorObject) => Record<string, unknown>;
}

type Drag = { kind: 'object' | 'folder'; id: string };
const DND = 'application/x-tela-layer';

const COMMANDS: { cmd: LayerCommand; label: string; key?: string; icon: React.ReactNode; needs: number }[] = [
  { cmd: 'group', label: 'Group into a folder', key: 'Ctrl+G', icon: <Group size={12} />, needs: 1 },
  { cmd: 'ungroup', label: 'Ungroup', key: 'Ctrl+Shift+G', icon: <Ungroup size={12} />, needs: 1 },
  { cmd: 'clip', label: 'Clipping mask: the top layer clips the rest', key: 'Ctrl+7', icon: <Crop size={12} />, needs: 2 },
  { cmd: 'link', label: 'Link layers: move together, stay separate', icon: <Link2 size={12} />, needs: 2 },
  { cmd: 'unlink', label: 'Unlink layers', icon: <Unlink size={12} />, needs: 1 },
  { cmd: 'copy', label: 'Make a linked copy: edit one, every copy updates', key: 'Ctrl+Alt+D', icon: <Copy size={12} />, needs: 1 },
];

export const LayerTreePanel: React.FC<Props> = ({ device, selectedIds, primaryId, onSelect, onEdit, onUpdate, onDelete, onReorder, bindContextMenu }) => {
  const objects = device.objects;
  const groups = device.studio?.groups ?? {};
  const tree = useMemo(() => layerTree(objects, groups), [objects, groups]);
  const byId = useMemo(() => new Map(objects.map((o, i) => [o.id, { o, i }])), [objects]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const edit = (objs: TelaVectorObject[], groupsNext: typeof groups, label: string, select?: string[]) =>
    onEdit({ objects: objs, studio: { ...(device.studio ?? { v: 1 }), groups: groupsNext }, label, select });
  const run = (cmd: LayerCommand) => { const r = layerCommand(cmd, objects, device.studio, selectedIds); if (r) onEdit(r); };

  const setFolder = (id: string, patch: Partial<(typeof groups)[string]>) => edit(objects, { ...groups, [id]: { ...(groups[id] ?? { id }), ...patch } }, 'Folder');
  const draggedIds = (d: Drag) => (d.kind === 'object' ? (selectedIds.includes(d.id) ? selectedIds : [d.id]) : groupMembers(objects, d.id, groups));

  const onDrop = (e: React.DragEvent, target: { kind: 'folder' | 'object' | 'root'; id?: string }) => {
    e.preventDefault(); e.stopPropagation(); setDropTarget(null);
    let d: Drag;
    try { d = JSON.parse(e.dataTransfer.getData(DND)); } catch { return; }
    if (target.kind === 'folder' && target.id) {
      if (d.kind === 'folder') { if (d.id !== target.id) edit(objects, nestFolder(groups, d.id, target.id), 'Move folder'); return; }
      edit(moveToFolder(objects, groups, draggedIds(d), target.id), groups, 'Move into folder');
      return;
    }
    if (target.kind === 'object' && target.id) {
      const t = byId.get(target.id)?.o;
      if (!t) return;
      if (d.kind === 'folder') { edit(objects, nestFolder(groups, d.id, t.groupId ?? null), 'Move folder'); return; }
      const ids = draggedIds(d).filter(id => id !== t.id);
      edit(moveTo(objects, ids, t.id, t.groupId ?? null), groups, 'Move layer');
      return;
    }
    if (d.kind === 'folder') edit(objects, nestFolder(groups, d.id, null), 'Move folder');
    else edit(moveTo(objects, draggedIds(d), null, null), groups, 'Move out of folder');
  };

  const dragProps = (d: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData(DND, JSON.stringify(d)); e.dataTransfer.effectAllowed = 'move'; },
  });
  const dropProps = (key: string, target: { kind: 'folder' | 'object' | 'root'; id?: string }) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(DND)) { e.preventDefault(); setDropTarget(key); } },
    onDragLeave: () => setDropTarget(t => (t === key ? null : t)),
    onDrop: (e: React.DragEvent) => onDrop(e, target),
  });

  const iconBtn = 'grid place-items-center w-4 h-5 text-white/45 hover:text-white';

  const renderNode = (n: LayerNode): React.ReactNode => {
    if (n.type === 'group') {
      const members = n.members;
      const allSelected = members.length > 0 && members.every(id => selectedIds.includes(id));
      const hidden = members.length > 0 && members.every(id => byId.get(id)?.o.hidden);
      const locked = members.length > 0 && members.every(id => byId.get(id)?.o.locked);
      const key = `g:${n.id}`;
      return (
        <div key={key}>
          <div {...dragProps({ kind: 'folder', id: n.id })} {...dropProps(key, { kind: 'folder', id: n.id })}
            data-layer-folder={n.id}
            onClick={e => onSelect((e.shiftKey || e.ctrlKey || e.metaKey) ? [...new Set([...selectedIds, ...members])] : members)}
            className="flex items-center gap-1.5 py-1.5 pr-2 rounded-[8px] cursor-pointer"
            style={{ paddingLeft: 6 + n.depth * 14, background: dropTarget === key ? 'rgba(0,218,243,.16)' : allSelected ? 'rgba(255,255,255,0.09)' : 'transparent', border: allSelected ? '1px solid rgba(0,218,243,.28)' : '1px solid transparent', opacity: hidden ? 0.45 : 1 }}>
            <button title={n.collapsed ? 'Expand folder' : 'Collapse folder'} onClick={e => { e.stopPropagation(); setFolder(n.id, { collapsed: !n.collapsed }); }} className={iconBtn}>
              {n.collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
            </button>
            {n.collapsed ? <Folder size={13} className="shrink-0 text-[#00DAF3]" /> : <FolderOpen size={13} className="shrink-0 text-[#00DAF3]" />}
            {renaming === n.id ? (
              <input autoFocus defaultValue={n.name} onClick={e => e.stopPropagation()}
                onBlur={e => { setRenaming(null); const v = e.target.value.trim(); if (v && v !== n.name) setFolder(n.id, { name: v }); }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                className="flex-1 min-w-0 h-5 px-1 rounded text-[.72rem] text-white bg-black/40 border border-white/20 outline-none" />
            ) : (
              <span onDoubleClick={e => { e.stopPropagation(); setRenaming(n.id); }} title="Double-click to rename" className="flex-1 min-w-0 text-[.73rem] font-semibold text-white/90 truncate">{n.name}</span>
            )}
            {n.clip && <span title="Clipping mask" className="shrink-0 text-[8px] font-bold uppercase px-1 py-0.5 rounded bg-white/[0.06] text-white/50">Clip</span>}
            <span className="shrink-0 text-[8px] font-bold text-white/35">{members.length}</span>
            <button title={hidden ? 'Show folder' : 'Hide folder'} onClick={e => { e.stopPropagation(); onEdit({ objects: objects.map(o => (members.includes(o.id) ? { ...o, hidden: !hidden } : o)), studio: device.studio ?? { v: 1 }, label: hidden ? 'Show folder' : 'Hide folder' }); }} className={iconBtn}>
              {hidden ? <EyeOff size={11} /> : <Eye size={11} />}
            </button>
            <button title={locked ? 'Unlock folder' : 'Lock folder'} onClick={e => { e.stopPropagation(); onEdit({ objects: objects.map(o => (members.includes(o.id) ? { ...o, locked: !locked } : o)), studio: device.studio ?? { v: 1 }, label: locked ? 'Unlock folder' : 'Lock folder' }); }} className={iconBtn}>
              {locked ? <Lock size={11} /> : <Unlock size={11} />}
            </button>
          </div>
          {!n.collapsed && n.children.map(renderNode)}
        </div>
      );
    }
    const hit = byId.get(n.id);
    if (!hit) return null;
    const { o, i: idx } = hit;
    const isText = o.kind === 'TEXT';
    const sw = o.fill !== 'none' ? o.fill : (o.stroke !== 'none' ? o.stroke : '#888');
    const label = isText ? (o.objectLabel || o.text || 'Text Box') : (o.objectLabel || o.kind[0] + o.kind.slice(1).toLowerCase());
    const selected = selectedIds.includes(o.id);
    const key = `o:${o.id}`;
    return (
      <div key={key} {...(bindContextMenu ? bindContextMenu(o) : {})} {...dragProps({ kind: 'object', id: o.id })} {...dropProps(key, { kind: 'object', id: o.id })}
        data-layer-object={o.id}
        onClick={e => onSelect((e.shiftKey || e.ctrlKey || e.metaKey) ? (selected ? selectedIds.filter(id => id !== o.id) : [...selectedIds, o.id]) : [o.id])}
        className="flex items-center gap-1.5 py-1.5 pr-2 rounded-[8px] cursor-pointer transition-colors"
        style={{ paddingLeft: 6 + n.depth * 14 + (n.depth ? 4 : 0), background: dropTarget === key ? 'rgba(0,218,243,.16)' : selected ? 'rgba(255,255,255,0.09)' : 'transparent', border: selected ? `1px solid ${o.id === primaryId ? 'rgba(212,0,85,.55)' : 'rgba(0,218,243,.28)'}` : '1px solid transparent', opacity: o.hidden ? 0.45 : 1 }}>
        {isText
          ? <span className="w-4 h-4 rounded-[4px] shrink-0 grid place-items-center bg-[#FF8C00]/20 border border-[#FF8C00]/45"><Type size={10} className="text-[#FF8C00]" /></span>
          : <span className="w-4 h-4 rounded-[4px] shrink-0" style={{ background: sw, border: '1px solid rgba(255,255,255,0.2)' }} />}
        <span className="flex-1 min-w-0 text-[.73rem] text-white/90 truncate font-medium">{label}</span>
        {isText && <span className="shrink-0 text-[8px] font-bold uppercase px-1 py-0.5 rounded bg-white/[0.06] text-white/45">Text</span>}
        {o.reconstructionLayer && <span className="shrink-0 text-[7px] font-extrabold tracking-[.08em] text-white/32">{o.reconstructionLayer}</span>}
        {isText && o.boundWriterDeviceId && <span title="Bound to a document page"><Link2 size={11} className="shrink-0 text-white/40" /></span>}
        {o.studio?.clipMask && <span title="This layer clips its folder" className="shrink-0 text-[8px] font-bold uppercase px-1 py-0.5 rounded bg-white/[0.06] text-white/45">Mask</span>}
        {o.linkId && <span title="Linked layer: moves with its partners"><Link2 size={11} className="shrink-0 text-[var(--pj-cyan,#00DAF3)]" /></span>}
        {o.studio?.symbol && <span title="Linked copy: edits update every copy"><Copy size={11} className="shrink-0 text-[#D9A6FF]" /></span>}
        <button title={o.hidden ? 'Show layer' : 'Hide layer'} onClick={e => { e.stopPropagation(); onUpdate(o.id, { hidden: !o.hidden }); }} className={iconBtn}>{o.hidden ? <EyeOff size={11} /> : <Eye size={11} />}</button>
        <button title={o.locked ? 'Unlock layer' : 'Lock layer'} onClick={e => { e.stopPropagation(); onUpdate(o.id, { locked: !o.locked }); }} className={iconBtn}>{o.locked ? <Lock size={11} /> : <Unlock size={11} />}</button>
        <button title="Bring forward" onClick={e => { e.stopPropagation(); onReorder(o.id, idx + 1); }} className={iconBtn}><Plus size={11} /></button>
        <button title="Send backward" onClick={e => { e.stopPropagation(); onReorder(o.id, Math.max(0, idx - 1)); }} className={iconBtn}><Minus size={11} /></button>
        <button title="Delete layer" onClick={e => { e.stopPropagation(); onDelete(o.id); }} className="grid place-items-center w-4 h-5 text-white/35 hover:text-[var(--pj-danger,#EF4444)]"><Trash2 size={11} /></button>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-1" data-testid="layer-tree">
      <div className="flex items-center gap-1 pb-1.5 mb-0.5" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        {COMMANDS.map(c => {
          const enabled = selectedIds.length >= c.needs && !!layerCommand(c.cmd, objects, device.studio, selectedIds);
          return (
            <button key={c.cmd} title={`${c.label}${c.key ? ` (${c.key})` : ''}`} aria-label={c.label} disabled={!enabled} onClick={() => run(c.cmd)}
              className="grid place-items-center h-6 w-7 rounded-[6px] text-white/75 bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30 disabled:hover:bg-white/[0.05]">
              {c.icon}
            </button>
          );
        })}
      </div>
      {tree.map(renderNode)}
      <div {...dropProps('root', { kind: 'root' })} className="h-6 rounded-[8px] text-center text-[.6rem] text-white/30 leading-6"
        style={{ border: dropTarget === 'root' ? '1px dashed rgba(0,218,243,.6)' : '1px dashed transparent' }}>
        {dropTarget === 'root' ? 'Drop to move out of folders' : ''}
      </div>
    </div>
  );
};

export default LayerTreePanel;

// ── Image canvases: nested layer folders ─────────────────────────────────────────────────────

interface ImageTreeProps {
  img: import('../../../types').TelaImageDevice;
  selectedIds: string[];
  renderLayer: (layer: import('../../../types').TelaImageLayer, index: number) => React.ReactNode;
  onLayerToFolder: (layerId: string, groupId: string | null) => void;
  onFolderPatch: (groupId: string, patch: Partial<import('../../../types').TelaImageLayerGroup>) => void;
  onNewFolder: (layerIds: string[]) => void;
}

/** Image layers grouped into nested folders (TelaImageLayerGroup.parentGroupId), front to back. */
export const ImageLayerTree: React.FC<ImageTreeProps> = ({ img, selectedIds, renderLayer, onLayerToFolder, onFolderPatch, onNewFolder }) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const groups = img.groups ?? [];
  const byId = new Map(groups.map(g => [g.id, g]));
  const ordered = img.layers.map((l, i) => ({ l, i })).reverse();
  // A folder whose parent is missing shows at the top level.
  const childFolders = (parent: string | null) => groups.filter(g => (g.parentGroupId && byId.has(g.parentGroupId) ? g.parentGroupId : null) === parent);
  const layersIn = (gid: string | null) => ordered.filter(({ l }) => (l.groupId && byId.has(l.groupId) ? l.groupId : null) === gid);
  const isInside = (child: string, parent: string) => { for (let g: string | undefined = parent, k = 0; g && k < 32; g = byId.get(g)?.parentGroupId, k++) if (g === child) return true; return false; };
  const drop = (e: React.DragEvent, target: string | null) => {
    e.preventDefault(); e.stopPropagation(); setOver(null);
    let d: Drag; try { d = JSON.parse(e.dataTransfer.getData(DND)); } catch { return; }
    if (d.kind === 'folder') { if (d.id !== target && !(target && isInside(d.id, target))) onFolderPatch(d.id, { parentGroupId: target ?? undefined }); return; }
    const ids = selectedIds.includes(d.id) ? selectedIds : [d.id];
    ids.forEach(id => onLayerToFolder(id, target));
  };
  const dz = (key: string, target: string | null) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(DND)) { e.preventDefault(); setOver(key); } },
    onDragLeave: () => setOver(o => (o === key ? null : o)),
    onDrop: (e: React.DragEvent) => drop(e, target),
  });
  const folder = (g: import('../../../types').TelaImageLayerGroup, depth: number): React.ReactNode => {
    const open = !collapsed[g.id];
    return (
      <div key={`ig:${g.id}`}>
        <div draggable onDragStart={e => { e.dataTransfer.setData(DND, JSON.stringify({ kind: 'folder', id: g.id })); }} {...dz(`ig:${g.id}`, g.id)}
          data-image-folder={g.id}
          className="flex items-center gap-1.5 py-1.5 pr-2 rounded-[8px]"
          style={{ paddingLeft: 6 + depth * 14, background: over === `ig:${g.id}` ? 'rgba(0,218,243,.16)' : 'transparent', opacity: g.visible ? 1 : 0.45 }}>
          <button onClick={() => setCollapsed(c => ({ ...c, [g.id]: open }))} className="grid place-items-center w-4 h-5 text-white/45 hover:text-white" title={open ? 'Collapse folder' : 'Expand folder'}>{open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}</button>
          {open ? <FolderOpen size={13} className="shrink-0 text-[#00DAF3]" /> : <Folder size={13} className="shrink-0 text-[#00DAF3]" />}
          {renaming === g.id
            ? <input autoFocus defaultValue={g.name} onBlur={e => { setRenaming(null); const v = e.target.value.trim(); if (v && v !== g.name) onFolderPatch(g.id, { name: v }); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }} className="flex-1 min-w-0 h-5 px-1 rounded text-[.72rem] text-white bg-black/40 border border-white/20 outline-none" />
            : <span onDoubleClick={() => setRenaming(g.id)} title="Double-click to rename" className="flex-1 min-w-0 text-[.73rem] font-semibold text-white/90 truncate">{g.name}</span>}
          <span title="Folder opacity" className="shrink-0 text-[8px] font-bold text-white/35">{Math.round((g.opacity ?? 1) * 100)}%</span>
          <button title={g.visible ? 'Hide folder' : 'Show folder'} onClick={() => onFolderPatch(g.id, { visible: !g.visible })} className="grid place-items-center w-4 h-5 text-white/45 hover:text-white">{g.visible ? <Eye size={11} /> : <EyeOff size={11} />}</button>
        </div>
        {open && (
          <div style={{ paddingLeft: 10 }}>
            {childFolders(g.id).map(c => folder(c, depth + 1))}
            {layersIn(g.id).map(({ l, i }) => <div key={l.id} draggable onDragStart={e => e.dataTransfer.setData(DND, JSON.stringify({ kind: 'object', id: l.id }))}>{renderLayer(l, i)}</div>)}
          </div>
        )}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-1" data-testid="image-layer-tree">
      <div className="flex items-center gap-1 pb-1.5" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <button title="New folder from the selected layers" disabled={!selectedIds.some(id => img.layers.some(l => l.id === id))} onClick={() => onNewFolder(selectedIds.filter(id => img.layers.some(l => l.id === id)))}
          className="flex items-center gap-1 h-6 px-2 rounded-[6px] text-[.62rem] font-bold text-white/75 bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30"><Folder size={12} /> New folder</button>
      </div>
      {childFolders(null).map(g => folder(g, 0))}
      {layersIn(null).map(({ l, i }) => <div key={l.id} draggable onDragStart={e => e.dataTransfer.setData(DND, JSON.stringify({ kind: 'object', id: l.id }))}>{renderLayer(l, i)}</div>)}
      <div {...dz('iroot', null)} className="h-6 rounded-[8px] text-center text-[.6rem] text-white/30 leading-6" style={{ border: over === 'iroot' ? '1px dashed rgba(0,218,243,.6)' : '1px dashed transparent' }}>{over === 'iroot' ? 'Drop to move out of folders' : ''}</div>
    </div>
  );
};
