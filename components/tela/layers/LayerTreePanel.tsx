// LayerTreePanel — the Layers panel for a vector page or graphics layer, with folders like
// Photoshop and Illustrator: nested groups that collapse, rename, hide and lock as one;
// crisp insertion-line drag-and-drop (never looks like replacing a layer); file-cabinet
// folder peek animation when nesting into a group + auto-cascading nested contents;
// and inline cascading Layer Effects (fx) dropdown controls on every layer.
//
// Storage and rules: services/tela/studio/structure.ts (groups, clip masks, layer tree) and
// services/tela/studio/linking.ts (links, linked copies, commands). Every change goes out as one
// EDIT_VECTOR_DEVICE op, so it is one undo step and co-edits replay it.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown, ChevronRight, Copy, Crop, Eye, EyeOff, Folder, FolderOpen, Group, Link2,
  Lock, Minus, Plus, Sparkles, Trash2, Type, Ungroup, Unlink, Unlock, ClipboardCopy, ClipboardPaste,
} from 'lucide-react';
import type { TelaImageDevice, TelaImageLayer, TelaImageLayerGroup, TelaVectorDevice, TelaVectorObject } from '../../../types';
import { type LayerNode, groupMembers, layerTree, moveRelative, moveRelativeToGroup, moveTo } from '../../../services/tela/studio/structure';
import { type LayerCommand, type VectorEdit, layerCommand, nestFolder } from '../../../services/tela/studio/linking';
import {
  countVectorEffects,
  getVectorLayerStyle,
  patchVectorLayerStyle,
  type LayerStyleClipboard,
} from '../../../services/tela/layerStyleUtils';
import LayerEffectsDrawer from './LayerEffectsDrawer';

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
  /** Controlled fx drawer open layer id (e.g. triggered from right-click menu or text toolbar). */
  openFxId?: string | null;
  onOpenFxId?: (id: string | null) => void;
  /** Shared Layer Style clipboard (Photoshop Copy/Paste Layer Style). */
  styleClipboard?: LayerStyleClipboard | null;
  onCopyLayerStyle?: (o: TelaVectorObject) => void;
  onPasteLayerStyle?: (ids: string[]) => void;
  onClearLayerStyle?: (ids: string[]) => void;
}

type Drag = { kind: 'object' | 'folder'; id: string };
type DropPos = 'above' | 'below' | 'inside';
type DropIndicator = { kind: 'object' | 'folder' | 'root'; id?: string; pos: DropPos };
const DND = 'application/x-tela-layer';

const COMMANDS: { cmd: LayerCommand; label: string; key?: string; icon: React.ReactNode; needs: number }[] = [
  { cmd: 'group', label: 'Group into a folder', key: 'Ctrl+G', icon: <Group size={12} />, needs: 1 },
  { cmd: 'ungroup', label: 'Ungroup', key: 'Ctrl+Shift+G', icon: <Ungroup size={12} />, needs: 1 },
  { cmd: 'clip', label: 'Clipping mask: the top layer clips the rest', key: 'Ctrl+7', icon: <Crop size={12} />, needs: 2 },
  { cmd: 'link', label: 'Link layers: move together, stay separate', icon: <Link2 size={12} />, needs: 2 },
  { cmd: 'unlink', label: 'Unlink layers', icon: <Unlink size={12} />, needs: 1 },
  { cmd: 'copy', label: 'Make a linked copy: edit one, every copy updates', key: 'Ctrl+Alt+D', icon: <Copy size={12} />, needs: 1 },
];

/** Glowing horizontal insertion line showing exact drop destination above or below a layer row. */
const InsertionLine: React.FC<{ depth?: number }> = ({ depth = 0 }) => (
  <div
    className="relative pointer-events-none my-0.5 flex items-center"
    style={{ paddingLeft: 6 + depth * 14, paddingRight: 4 }}
  >
    <span
      className="w-2 h-2 rounded-full shrink-0"
      style={{
        background: '#00DAF3',
        boxShadow: '0 0 8px rgba(0, 218, 243, 0.9)',
      }}
    />
    <span
      className="flex-1 h-[2.5px] rounded-full"
      style={{
        background: 'linear-gradient(90deg, #00DAF3 0%, #D40055 100%)',
        boxShadow: '0 0 8px rgba(0, 218, 243, 0.65)',
      }}
    />
  </div>
);

export const LayerTreePanel: React.FC<Props> = ({
  device,
  selectedIds,
  primaryId,
  onSelect,
  onEdit,
  onUpdate,
  onDelete,
  onReorder,
  bindContextMenu,
  openFxId: controlledFxId,
  onOpenFxId,
  styleClipboard,
  onCopyLayerStyle,
  onPasteLayerStyle,
  onClearLayerStyle,
}) => {
  const objects = device.objects;
  const groups = device.studio?.groups ?? {};
  const tree = useMemo(() => layerTree(objects, groups), [objects, groups]);
  const byId = useMemo(() => new Map(objects.map((o, i) => [o.id, { o, i }])), [objects]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropInd, setDropInd] = useState<DropIndicator | null>(null);
  const [localFxId, setLocalFxId] = useState<string | null>(null);
  const [justNestedFolder, setJustNestedFolder] = useState<string | null>(null);
  const [peekOpenFolder, setPeekOpenFolder] = useState<string | null>(null);
  const peekTimer = useRef<number | null>(null);

  const openFxId = controlledFxId !== undefined ? controlledFxId : localFxId;
  const setOpenFxId = (id: string | null) => {
    setLocalFxId(id);
    onOpenFxId?.(id);
  };

  useEffect(() => {
    return () => {
      if (peekTimer.current) window.clearTimeout(peekTimer.current);
    };
  }, []);

  const clearDragState = () => {
    setDropInd(null);
    setPeekOpenFolder(null);
    if (peekTimer.current) {
      window.clearTimeout(peekTimer.current);
      peekTimer.current = null;
    }
  };

  const edit = (objs: TelaVectorObject[], groupsNext: typeof groups, label: string, select?: string[]) =>
    onEdit({ objects: objs, studio: { ...(device.studio ?? { v: 1 }), groups: groupsNext }, label, select });
  const run = (cmd: LayerCommand) => {
    const r = layerCommand(cmd, objects, device.studio, selectedIds);
    if (r) onEdit(r);
  };

  const setFolder = (id: string, patch: Partial<(typeof groups)[string]>) =>
    edit(objects, { ...groups, [id]: { ...(groups[id] ?? { id }), ...patch } }, 'Folder');
  const draggedIds = (d: Drag) =>
    d.kind === 'object' ? (selectedIds.includes(d.id) ? selectedIds : [d.id]) : groupMembers(objects, d.id, groups);

  const triggerNestedCascade = (folderId: string) => {
    setJustNestedFolder(folderId);
    window.setTimeout(() => setJustNestedFolder(cur => (cur === folderId ? null : cur)), 950);
  };

  const handleDrop = (e: React.DragEvent, target: { kind: 'folder' | 'object' | 'root'; id?: string }, pos: DropPos) => {
    e.preventDefault();
    e.stopPropagation();
    clearDragState();
    let d: Drag;
    try {
      d = JSON.parse(e.dataTransfer.getData(DND));
    } catch {
      return;
    }

    if (target.kind === 'folder' && target.id) {
      if (d.kind === 'folder' && d.id === target.id) return;
      const ids = draggedIds(d);
      const res = moveRelativeToGroup(
        objects,
        groups,
        ids,
        target.id,
        pos,
        d.kind === 'folder' ? d.id : null,
      );
      edit(
        res.objects,
        res.groups,
        pos === 'inside' ? 'Nest into folder' : 'Reorder layer',
      );
      if (pos === 'inside') triggerNestedCascade(target.id);
      return;
    }

    if (target.kind === 'object' && target.id) {
      const t = byId.get(target.id)?.o;
      if (!t) return;
      if (d.kind === 'folder') {
        const ids = draggedIds(d);
        const nextGroups = nestFolder(groups, d.id, t.groupId ?? null);
        const moved = moveRelative(objects, ids, t.id, pos === 'below' ? 'below' : 'above', undefined);
        edit(moved, nextGroups, 'Move folder');
        return;
      }
      const ids = draggedIds(d).filter(id => id !== t.id);
      if (!ids.length) return;
      const moved = moveRelative(objects, ids, t.id, pos === 'below' ? 'below' : 'above', t.groupId ?? null);
      edit(moved, groups, 'Reorder layer');
      return;
    }

    // Root drop zone: move out of all folders to bottom/top
    if (d.kind === 'folder') {
      edit(objects, nestFolder(groups, d.id, null), 'Move folder to root');
    } else {
      edit(moveTo(objects, draggedIds(d), null, null), groups, 'Move out of folder');
    }
  };

  const dragProps = (d: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DND, JSON.stringify(d));
      e.dataTransfer.effectAllowed = 'move';
    },
    onDragEnd: () => clearDragState(),
  });

  const scheduleFolderPeek = (folderId: string) => {
    if (peekOpenFolder === folderId) return;
    if (peekTimer.current) window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => {
      setPeekOpenFolder(folderId);
    }, 420);
  };

  const iconBtn = 'grid place-items-center w-5 h-5 rounded text-white/65 hover:text-white hover:bg-white/[0.1] transition-colors';

  const renderNode = (n: LayerNode, siblingIndex = 0): React.ReactNode => {
    if (n.type === 'group') {
      const members = n.members;
      const allSelected = members.length > 0 && members.every(id => selectedIds.includes(id));
      const hidden = members.length > 0 && members.every(id => byId.get(id)?.o.hidden);
      const locked = members.length > 0 && members.every(id => byId.get(id)?.o.locked);
      const isOverFolder = dropInd?.kind === 'folder' && dropInd.id === n.id;
      const isPeekingIntoFolder = isOverFolder && dropInd.pos === 'inside';
      const isVisuallyOpen = !n.collapsed || peekOpenFolder === n.id;
      const isCascading = justNestedFolder === n.id;

      return (
        <motion.div
          key={`g:${n.id}`}
          layout="position"
          initial={isCascading ? { opacity: 0, y: -6 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: Math.min(0.24, siblingIndex * 0.03) }}
        >
          {isOverFolder && dropInd.pos === 'above' && <InsertionLine depth={n.depth} />}

          <motion.div
            animate={
              isPeekingIntoFolder
                ? { y: -1, scale: 1.01 }
                : { y: 0, scale: 1 }
            }
            transition={{ type: 'spring', stiffness: 460, damping: 28 }}
          >
            <div
              {...dragProps({ kind: 'folder', id: n.id })}
              data-layer-folder={n.id}
              onDragOver={e => {
                if (!e.dataTransfer.types.includes(DND)) return;
                e.preventDefault();
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
                const pos: DropPos = ratio < 0.24 ? 'above' : ratio > 0.76 ? 'below' : 'inside';
                setDropInd({ kind: 'folder', id: n.id, pos });
                if (pos === 'inside') scheduleFolderPeek(n.id);
                else if (peekTimer.current) {
                  window.clearTimeout(peekTimer.current);
                  peekTimer.current = null;
                }
              }}
              onDragLeave={e => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDropInd(cur => (cur?.kind === 'folder' && cur.id === n.id ? null : cur));
                }
              }}
              onDrop={e => {
                const pos = isOverFolder ? dropInd.pos : 'inside';
                handleDrop(e, { kind: 'folder', id: n.id }, pos);
              }}
              onClick={e =>
                onSelect(
                  e.shiftKey || e.ctrlKey || e.metaKey
                    ? [...new Set([...selectedIds, ...members])]
                    : members,
                )
              }
              className="flex items-center gap-1.5 py-1.5 pr-1.5 rounded-[8px] cursor-pointer transition-colors"
              style={{
                paddingLeft: 6 + n.depth * 14,
                background: isPeekingIntoFolder
                  ? 'linear-gradient(90deg, rgba(0,218,243,0.18), rgba(107,0,153,0.18))'
                  : allSelected
                  ? 'rgba(255,255,255,0.11)'
                  : 'rgba(255,255,255,0.025)',
                border: isPeekingIntoFolder
                  ? '1.5px solid rgba(0,218,243,0.8)'
                  : allSelected
                  ? '1px solid rgba(0,218,243,0.38)'
                  : '1px solid rgba(255,255,255,0.06)',
                boxShadow: isPeekingIntoFolder ? '0 4px 16px rgba(0,218,243,0.22)' : undefined,
                opacity: hidden ? 0.48 : 1,
              }}
            >
            <button
              title={n.collapsed ? 'Expand folder' : 'Collapse folder'}
              onClick={e => {
                e.stopPropagation();
                setFolder(n.id, { collapsed: !n.collapsed });
              }}
              className={iconBtn}
            >
              {isVisuallyOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            </button>

            {/* File-cabinet folder icon opens slightly with spring tilt on drag hover */}
            <motion.span
              className="shrink-0 inline-flex items-center justify-center"
              animate={
                isPeekingIntoFolder
                  ? { rotate: -9, scale: 1.16, y: -1 }
                  : { rotate: 0, scale: 1, y: 0 }
              }
              transition={{ type: 'spring', stiffness: 420, damping: 20 }}
            >
              {isVisuallyOpen || isPeekingIntoFolder ? (
                <FolderOpen size={14} className="text-[#00DAF3]" />
              ) : (
                <Folder size={14} className="text-[#D0BCFF]" />
              )}
            </motion.span>

            {renaming === n.id ? (
              <input
                autoFocus
                defaultValue={n.name}
                onClick={e => e.stopPropagation()}
                onBlur={e => {
                  setRenaming(null);
                  const v = e.target.value.trim();
                  if (v && v !== n.name) setFolder(n.id, { name: v });
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
                className="flex-1 min-w-0 h-5 px-1.5 rounded text-[.74rem] text-white bg-black/50 border border-[#00DAF3]/50 outline-none"
              />
            ) : (
              <span
                onDoubleClick={e => {
                  e.stopPropagation();
                  setRenaming(n.id);
                }}
                title="Double-click to rename folder"
                className="flex-1 min-w-0 text-[.74rem] font-semibold text-white/95 truncate"
              >
                {n.name}
              </span>
            )}

            {n.clip && (
              <span title="Clipping mask" className="shrink-0 text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#D40055]/25 text-[#FF9BC2]">
                Clip
              </span>
            )}
            <span className="shrink-0 text-[9.5px] font-mono font-bold px-1 rounded bg-white/[0.08] text-white/75">
              {members.length}
            </span>
            <button
              title={hidden ? 'Show folder' : 'Hide folder'}
              onClick={e => {
                e.stopPropagation();
                onEdit({
                  objects: objects.map(o => (members.includes(o.id) ? { ...o, hidden: !hidden } : o)),
                  studio: device.studio ?? { v: 1 },
                  label: hidden ? 'Show folder' : 'Hide folder',
                });
              }}
              className={iconBtn}
            >
              {hidden ? <EyeOff size={11} /> : <Eye size={11} />}
            </button>
            <button
              title={locked ? 'Unlock folder' : 'Lock folder'}
              onClick={e => {
                e.stopPropagation();
                onEdit({
                  objects: objects.map(o => (members.includes(o.id) ? { ...o, locked: !locked } : o)),
                  studio: device.studio ?? { v: 1 },
                  label: locked ? 'Unlock folder' : 'Lock folder',
                });
              }}
              className={iconBtn}
            >
              {locked ? <Lock size={11} /> : <Unlock size={11} />}
            </button>
            </div>
          </motion.div>

          {/* Animated file-cabinet pocket preview when hovering a layer to drop INSIDE this folder */}
          <AnimatePresence initial={false}>
            {isPeekingIntoFolder && (
              <motion.div
                initial={{ opacity: 0, height: 0, y: -4 }}
                animate={{ opacity: 1, height: 26, y: 0 }}
                exit={{ opacity: 0, height: 0, y: -4 }}
                transition={{ type: 'spring', stiffness: 450, damping: 30 }}
                style={{ overflow: 'hidden', paddingLeft: 18 + n.depth * 14, paddingRight: 4 }}
              >
                <div
                  className="h-[22px] mt-0.5 rounded-[7px] px-2 flex items-center gap-1.5 text-[10px] font-bold text-[#9FF3FF]"
                  style={{
                    background: 'linear-gradient(90deg, rgba(0,218,243,0.16), rgba(107,0,153,0.14))',
                    border: '1px dashed rgba(0,218,243,0.75)',
                  }}
                >
                  <FolderOpen size={11} className="shrink-0" />
                  <span className="truncate">Drop into {n.name}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Nested folder contents auto-cascade down smoothly */}
          <AnimatePresence initial={false}>
            {isVisuallyOpen && n.children.length > 0 && (
              <motion.div
                key={`gc:${n.id}`}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  overflow: 'hidden',
                  borderLeft: '1.5px solid rgba(0, 218, 243, 0.22)',
                  marginLeft: 13 + n.depth * 14,
                  paddingLeft: 4,
                }}
                className="flex flex-col gap-0.5 mt-0.5"
              >
                {n.children.map((child, childIdx) => (
                  <motion.div
                    key={child.type === 'group' ? `wg:${child.id}` : `wo:${child.id}`}
                    initial={{ opacity: 0, y: -7 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.2,
                      delay: Math.min(0.28, childIdx * 0.035),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                  >
                    {renderNode(child, childIdx)}
                  </motion.div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          {isOverFolder && dropInd.pos === 'below' && <InsertionLine depth={n.depth} />}
        </motion.div>
      );
    }

    const hit = byId.get(n.id);
    if (!hit) return null;
    const { o, i: idx } = hit;
    const isText = o.kind === 'TEXT';
    const sw = o.fill !== 'none' ? o.fill : (o.stroke !== 'none' ? o.stroke : '#888');
    const label = isText
      ? (o.objectLabel || o.text?.split('\n')[0] || 'Text Box')
      : (o.objectLabel || o.kind[0] + o.kind.slice(1).toLowerCase());
    const selected = selectedIds.includes(o.id);
    const fxCount = countVectorEffects(o);
    const isFxOpen = openFxId === o.id;
    const isOverObj = dropInd?.kind === 'object' && dropInd.id === o.id;

    return (
      <div key={`o:${o.id}`}>
        {isOverObj && dropInd.pos === 'above' && <InsertionLine depth={n.depth} />}

        <div
          {...(bindContextMenu ? bindContextMenu(o) : {})}
          {...dragProps({ kind: 'object', id: o.id })}
          data-layer-object={o.id}
          onDragOver={e => {
            if (!e.dataTransfer.types.includes(DND)) return;
            e.preventDefault();
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            const pos: DropPos = e.clientY - rect.top < rect.height / 2 ? 'above' : 'below';
            setDropInd({ kind: 'object', id: o.id, pos });
          }}
          onDragLeave={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDropInd(cur => (cur?.kind === 'object' && cur.id === o.id ? null : cur));
            }
          }}
          onDrop={e => {
            const pos = isOverObj ? dropInd.pos : 'above';
            handleDrop(e, { kind: 'object', id: o.id }, pos);
          }}
          onClick={e =>
            onSelect(
              e.shiftKey || e.ctrlKey || e.metaKey
                ? (selected ? selectedIds.filter(id => id !== o.id) : [...selectedIds, o.id])
                : [o.id],
            )
          }
          className="group flex items-center gap-1.5 py-1.5 pr-1.5 rounded-[8px] cursor-pointer transition-colors"
          style={{
            paddingLeft: n.depth ? 6 : 6,
            background: selected
              ? 'linear-gradient(90deg, rgba(107,0,153,0.22), rgba(0,218,243,0.12))'
              : 'transparent',
            border: selected
              ? `1px solid ${o.id === primaryId ? 'rgba(212,0,85,0.65)' : 'rgba(0,218,243,0.42)'}`
              : '1px solid transparent',
            opacity: o.hidden ? 0.48 : 1,
          }}
        >
          {isText ? (
            <span className="w-4 h-4 rounded-[4px] shrink-0 grid place-items-center bg-[#FF8C00]/20 border border-[#FF8C00]/55">
              <Type size={10} className="text-[#FFA940]" />
            </span>
          ) : (
            <span
              className="w-4 h-4 rounded-[4px] shrink-0"
              style={{ background: sw, border: '1px solid rgba(255,255,255,0.28)' }}
            />
          )}

          <span className="flex-1 min-w-0 text-[.74rem] text-white/95 truncate font-medium">
            {label}
          </span>

          {isText && o.boundWriterDeviceId && (
            <span title="Bound to a document page"><Link2 size={11} className="shrink-0 text-white/60" /></span>
          )}
          {o.studio?.clipMask && (
            <span title="This layer clips its folder" className="shrink-0 text-[8.5px] font-bold uppercase px-1 py-0.5 rounded bg-white/[0.1] text-white/75">
              Mask
            </span>
          )}
          {o.linkId && (
            <span title="Linked layer: moves with its partners"><Link2 size={11} className="shrink-0 text-[#00DAF3]" /></span>
          )}
          {o.studio?.symbol && (
            <span title="Linked copy: edits update every copy"><Copy size={11} className="shrink-0 text-[#D9A6FF]" /></span>
          )}

          {/* Intuitive inline Layer Effects (fx) cascading toggle pill */}
          <button
            type="button"
            title={fxCount > 0 ? `Layer Effects (${fxCount} active) — click to adjust` : 'Add Layer Effects (Drop Shadow, Glow, Stroke, Bevel…)'}
            onClick={e => {
              e.stopPropagation();
              onSelect([o.id]);
              setOpenFxId(isFxOpen ? null : o.id);
            }}
            className={`shrink-0 h-5 px-1.5 rounded-[5px] inline-flex items-center gap-0.5 text-[9.5px] font-extrabold tracking-tight border transition ${
              isFxOpen || fxCount > 0
                ? 'bg-[#00DAF3]/20 border-[#00DAF3]/55 text-[#9FF3FF]'
                : 'bg-white/[0.06] border-white/12 text-white/65 hover:text-white hover:bg-white/[0.14]'
            }`}
          >
            <span>fx</span>
            {fxCount > 0 && <span className="font-mono text-[8.5px]">{fxCount}</span>}
          </button>

          <button
            title={o.hidden ? 'Show layer' : 'Hide layer'}
            onClick={e => { e.stopPropagation(); onUpdate(o.id, { hidden: !o.hidden }); }}
            className={iconBtn}
          >
            {o.hidden ? <EyeOff size={11} /> : <Eye size={11} />}
          </button>
          <button
            title={o.locked ? 'Unlock layer' : 'Lock layer'}
            onClick={e => { e.stopPropagation(); onUpdate(o.id, { locked: !o.locked }); }}
            className={iconBtn}
          >
            {o.locked ? <Lock size={11} /> : <Unlock size={11} />}
          </button>
          <button
            title="Bring forward"
            onClick={e => { e.stopPropagation(); onReorder(o.id, idx + 1); }}
            className={`${iconBtn} hidden group-hover:grid`}
          >
            <Plus size={11} />
          </button>
          <button
            title="Send backward"
            onClick={e => { e.stopPropagation(); onReorder(o.id, Math.max(0, idx - 1)); }}
            className={`${iconBtn} hidden group-hover:grid`}
          >
            <Minus size={11} />
          </button>
          <button
            title="Delete layer"
            onClick={e => { e.stopPropagation(); onDelete(o.id); }}
            className="grid place-items-center w-5 h-5 rounded text-white/55 hover:text-[#FF6B81] hover:bg-red-500/15 transition-colors"
          >
            <Trash2 size={11} />
          </button>
        </div>

        {/* Cascading Layer Effects dropdown drawer right below the layer */}
        <AnimatePresence initial={false}>
          {isFxOpen && (
            <LayerEffectsDrawer
              layerName={label}
              style={getVectorLayerStyle(o)}
              opacity={o.opacity ?? 1}
              blendMode={o.blendMode ?? 'normal'}
              blur={o.blur ?? 0}
              onChangeStyle={nextStyle => onUpdate(o.id, patchVectorLayerStyle(o, nextStyle))}
              onChangeOpacity={v => onUpdate(o.id, { opacity: v })}
              onChangeBlendMode={blendMode => onUpdate(o.id, { blendMode })}
              onChangeBlur={blur => onUpdate(o.id, { blur })}
              onCopyStyle={onCopyLayerStyle ? () => onCopyLayerStyle(o) : undefined}
              onPasteStyle={onPasteLayerStyle ? () => onPasteLayerStyle(selectedIds.includes(o.id) ? selectedIds : [o.id]) : undefined}
              canPasteStyle={!!styleClipboard}
              onClearStyle={onClearLayerStyle ? () => onClearLayerStyle([o.id]) : undefined}
            />
          )}
        </AnimatePresence>

        {isOverObj && dropInd.pos === 'below' && <InsertionLine depth={n.depth} />}
      </div>
    );
  };

  const primaryObj = primaryId ? byId.get(primaryId)?.o : undefined;

  return (
    <div className="flex flex-col gap-1 min-w-0" data-testid="layer-tree">
      <div
        className="flex items-center flex-wrap gap-1 pb-1.5 mb-0.5"
        style={{ borderBottom: '1px solid rgba(255,255,255,0.10)' }}
      >
        {COMMANDS.map(c => {
          const enabled = selectedIds.length >= c.needs && !!layerCommand(c.cmd, objects, device.studio, selectedIds);
          return (
            <button
              key={c.cmd}
              title={`${c.label}${c.key ? ` (${c.key})` : ''}`}
              aria-label={c.label}
              disabled={!enabled}
              onClick={() => run(c.cmd)}
              className="grid place-items-center h-6 w-7 rounded-[6px] text-white/85 bg-white/[0.08] border border-white/[0.12] hover:bg-white/[0.16] hover:border-white/25 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
            >
              {c.icon}
            </button>
          );
        })}

        {/* Quick Layer Style Copy / Paste & fx triggers in layer bar */}
        <div className="flex items-center gap-1 ml-auto">
          {primaryObj && (
            <button
              type="button"
              title="Toggle Layer Effects (fx) on selected layer"
              onClick={() => setOpenFxId(openFxId === primaryObj.id ? null : primaryObj.id)}
              className={`h-6 px-1.5 rounded-[6px] inline-flex items-center gap-1 text-[10px] font-bold border transition ${
                openFxId === primaryObj.id
                  ? 'bg-[#00DAF3]/20 border-[#00DAF3]/55 text-[#9FF3FF]'
                  : 'bg-white/[0.08] border-white/[0.14] text-white/85 hover:bg-white/[0.16]'
              }`}
            >
              <Sparkles size={11} />
              <span>fx</span>
            </button>
          )}
          {primaryObj && onCopyLayerStyle && (
            <button
              type="button"
              title="Copy Layer Style (Ctrl+Alt+C)"
              onClick={() => onCopyLayerStyle(primaryObj)}
              className="grid place-items-center h-6 w-6 rounded-[6px] text-white/80 bg-white/[0.08] border border-white/[0.12] hover:bg-white/[0.16]"
            >
              <ClipboardCopy size={11} />
            </button>
          )}
          {selectedIds.length > 0 && onPasteLayerStyle && (
            <button
              type="button"
              disabled={!styleClipboard}
              title={styleClipboard ? 'Paste Layer Style (Ctrl+Alt+V)' : 'Copy a layer style first'}
              onClick={() => onPasteLayerStyle(selectedIds)}
              className="grid place-items-center h-6 w-6 rounded-[6px] text-[#9FF3FF] bg-[#00DAF3]/15 border border-[#00DAF3]/35 hover:bg-[#00DAF3]/25 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ClipboardPaste size={11} />
            </button>
          )}
        </div>
      </div>

      {tree.map((node, i) => renderNode(node, i))}

      <div
        onDragOver={e => {
          if (e.dataTransfer.types.includes(DND)) {
            e.preventDefault();
            setDropInd({ kind: 'root', pos: 'below' });
          }
        }}
        onDragLeave={() => setDropInd(cur => (cur?.kind === 'root' ? null : cur))}
        onDrop={e => handleDrop(e, { kind: 'root' }, 'below')}
        className="h-7 rounded-[8px] text-center text-[10px] font-semibold leading-7 transition-colors"
        style={{
          color: dropInd?.kind === 'root' ? '#9FF3FF' : 'rgba(255,255,255,0.45)',
          background: dropInd?.kind === 'root' ? 'rgba(0,218,243,0.12)' : 'transparent',
          border: dropInd?.kind === 'root' ? '1.5px dashed rgba(0,218,243,0.75)' : '1px dashed transparent',
        }}
      >
        {dropInd?.kind === 'root' ? 'Drop here to move out of folders' : ''}
      </div>
    </div>
  );
};

export default LayerTreePanel;

// ── Image canvases: nested layer folders with file-cabinet peek & cascade ────────────────────

interface ImageTreeProps {
  img: TelaImageDevice;
  selectedIds: string[];
  renderLayer: (layer: TelaImageLayer, index: number) => React.ReactNode;
  onLayerToFolder: (layerId: string, groupId: string | null) => void;
  onFolderPatch: (groupId: string, patch: Partial<TelaImageLayerGroup>) => void;
  onNewFolder: (layerIds: string[]) => void;
  onReorderLayer?: (layerId: string, toIndex: number) => void;
}

/** Image layers grouped into nested folders (TelaImageLayerGroup.parentGroupId), front to back. */
export const ImageLayerTree: React.FC<ImageTreeProps> = ({
  img,
  selectedIds,
  renderLayer,
  onLayerToFolder,
  onFolderPatch,
  onNewFolder,
  onReorderLayer,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropInd, setDropInd] = useState<DropIndicator | null>(null);
  const groups = img.groups ?? [];
  const byId = new Map(groups.map(g => [g.id, g]));
  const ordered = img.layers.map((l, i) => ({ l, i })).reverse();

  const childFolders = (parent: string | null) =>
    groups.filter(g => (g.parentGroupId && byId.has(g.parentGroupId) ? g.parentGroupId : null) === parent);
  const layersIn = (gid: string | null) =>
    ordered.filter(({ l }) => (l.groupId && byId.has(l.groupId) ? l.groupId : null) === gid);
  const isInside = (child: string, parent: string) => {
    for (let g: string | undefined = parent, k = 0; g && k < 32; g = byId.get(g)?.parentGroupId, k++)
      if (g === child) return true;
    return false;
  };

  const dropIntoFolder = (e: React.DragEvent, target: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDropInd(null);
    let d: Drag;
    try {
      d = JSON.parse(e.dataTransfer.getData(DND));
    } catch {
      return;
    }
    if (d.kind === 'folder') {
      if (d.id !== target && !(target && isInside(d.id, target))) {
        onFolderPatch(d.id, { parentGroupId: target ?? undefined });
        if (target) setCollapsed(c => ({ ...c, [target]: false }));
      }
      return;
    }
    const ids = selectedIds.includes(d.id) ? selectedIds : [d.id];
    ids.forEach(id => onLayerToFolder(id, target));
    if (target) setCollapsed(c => ({ ...c, [target]: false }));
  };

  const dropRelativeLayer = (e: React.DragEvent, targetLayer: TelaImageLayer, targetIdx: number, pos: 'above' | 'below') => {
    e.preventDefault();
    e.stopPropagation();
    setDropInd(null);
    let d: Drag;
    try {
      d = JSON.parse(e.dataTransfer.getData(DND));
    } catch {
      return;
    }
    if (d.kind !== 'object' || d.id === targetLayer.id) return;
    if ((targetLayer.groupId ?? null) !== (img.layers.find(x => x.id === d.id)?.groupId ?? null)) {
      onLayerToFolder(d.id, targetLayer.groupId ?? null);
    }
    if (onReorderLayer) {
      const toIndex = pos === 'above' ? Math.min(img.layers.length - 1, targetIdx + 1) : Math.max(0, targetIdx);
      onReorderLayer(d.id, toIndex);
    }
  };

  const renderDraggableLayer = (l: TelaImageLayer, i: number, depth: number) => {
    const isOver = dropInd?.kind === 'object' && dropInd.id === l.id;
    return (
      <div
        key={l.id}
        draggable
        onDragStart={e => {
          e.dataTransfer.setData(DND, JSON.stringify({ kind: 'object', id: l.id }));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => setDropInd(null)}
        onDragOver={e => {
          if (!e.dataTransfer.types.includes(DND)) return;
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const pos: DropPos = e.clientY - rect.top < rect.height / 2 ? 'above' : 'below';
          setDropInd({ kind: 'object', id: l.id, pos });
        }}
        onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDropInd(cur => (cur?.kind === 'object' && cur.id === l.id ? null : cur));
          }
        }}
        onDrop={e => dropRelativeLayer(e, l, i, isOver && dropInd.pos === 'below' ? 'below' : 'above')}
      >
        {isOver && dropInd.pos === 'above' && <InsertionLine depth={depth} />}
        {renderLayer(l, i)}
        {isOver && dropInd.pos === 'below' && <InsertionLine depth={depth} />}
      </div>
    );
  };

  const folder = (g: TelaImageLayerGroup, depth: number): React.ReactNode => {
    const open = !collapsed[g.id];
    const isPeeking = dropInd?.kind === 'folder' && dropInd.id === g.id && dropInd.pos === 'inside';
    const subFolders = childFolders(g.id);
    const subLayers = layersIn(g.id);

    return (
      <div key={`ig:${g.id}`}>
        <motion.div
          animate={isPeeking ? { y: -1, scale: 1.01 } : { y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 450, damping: 28 }}
        >
          <div
            draggable
            onDragStart={e => {
              e.dataTransfer.setData(DND, JSON.stringify({ kind: 'folder', id: g.id }));
            }}
            onDragEnd={() => setDropInd(null)}
            onDragOver={e => {
              if (!e.dataTransfer.types.includes(DND)) return;
              e.preventDefault();
              e.stopPropagation();
              setDropInd({ kind: 'folder', id: g.id, pos: 'inside' });
            }}
            onDragLeave={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDropInd(cur => (cur?.kind === 'folder' && cur.id === g.id ? null : cur));
              }
            }}
            onDrop={e => dropIntoFolder(e, g.id)}
            data-image-folder={g.id}
            className="flex items-center gap-1.5 py-1.5 pr-2 rounded-[8px] transition-colors"
            style={{
              paddingLeft: 6 + depth * 14,
              background: isPeeking
                ? 'linear-gradient(90deg, rgba(0,218,243,0.18), rgba(107,0,153,0.18))'
                : 'rgba(255,255,255,0.03)',
              border: isPeeking ? '1.5px solid rgba(0,218,243,0.8)' : '1px solid rgba(255,255,255,0.07)',
              opacity: g.visible ? 1 : 0.48,
            }}
          >
          <button
            onClick={() => setCollapsed(c => ({ ...c, [g.id]: open }))}
            className="grid place-items-center w-5 h-5 text-white/65 hover:text-white"
            title={open ? 'Collapse folder' : 'Expand folder'}
          >
            {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
          <motion.span animate={isPeeking ? { rotate: -9, scale: 1.15 } : { rotate: 0, scale: 1 }}>
            {open || isPeeking ? <FolderOpen size={14} className="shrink-0 text-[#00DAF3]" /> : <Folder size={14} className="shrink-0 text-[#D0BCFF]" />}
          </motion.span>
          {renaming === g.id ? (
            <input
              autoFocus
              defaultValue={g.name}
              onBlur={e => {
                setRenaming(null);
                const v = e.target.value.trim();
                if (v && v !== g.name) onFolderPatch(g.id, { name: v });
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setRenaming(null);
              }}
              className="flex-1 min-w-0 h-5 px-1.5 rounded text-[.73rem] text-white bg-black/50 border border-[#00DAF3]/50 outline-none"
            />
          ) : (
            <span
              onDoubleClick={() => setRenaming(g.id)}
              title="Double-click to rename"
              className="flex-1 min-w-0 text-[.74rem] font-semibold text-white/95 truncate"
            >
              {g.name}
            </span>
          )}
          <span title="Folder opacity" className="shrink-0 text-[9.5px] font-mono text-white/70">
            {Math.round((g.opacity ?? 1) * 100)}%
          </span>
          <button
            title={g.visible ? 'Hide folder' : 'Show folder'}
            onClick={() => onFolderPatch(g.id, { visible: !g.visible })}
            className="grid place-items-center w-5 h-5 text-white/65 hover:text-white"
          >
            {g.visible ? <Eye size={11} /> : <EyeOff size={11} />}
          </button>
          </div>
        </motion.div>

        <AnimatePresence initial={false}>
          {isPeeking && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 24 }}
              exit={{ opacity: 0, height: 0 }}
              style={{ overflow: 'hidden', paddingLeft: 18 + depth * 14, paddingRight: 4 }}
            >
              <div className="h-[20px] mt-0.5 rounded-[6px] px-2 flex items-center gap-1 text-[10px] font-bold text-[#9FF3FF] border border-dashed border-[#00DAF3]/75 bg-[#00DAF3]/10">
                <FolderOpen size={11} /> Drop into {g.name}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
          {open && (subFolders.length > 0 || subLayers.length > 0) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              style={{
                overflow: 'hidden',
                borderLeft: '1.5px solid rgba(0,218,243,0.22)',
                marginLeft: 13 + depth * 14,
                paddingLeft: 6,
              }}
              className="flex flex-col gap-0.5 mt-0.5"
            >
              {subFolders.map(c => folder(c, depth + 1))}
              {subLayers.map(({ l, i }, childIdx) => (
                <motion.div
                  key={l.id}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(0.24, childIdx * 0.03) }}
                >
                  {renderDraggableLayer(l, i, depth + 1)}
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-1 min-w-0" data-testid="image-layer-tree">
      <div className="flex items-center gap-1 pb-1.5" style={{ borderBottom: '1px solid rgba(255,255,255,0.10)' }}>
        <button
          title="New folder from the selected layers"
          disabled={!selectedIds.some(id => img.layers.some(l => l.id === id))}
          onClick={() => onNewFolder(selectedIds.filter(id => img.layers.some(l => l.id === id)))}
          className="flex items-center gap-1.5 h-6 px-2 rounded-[6px] text-[.66rem] font-bold text-white/90 bg-white/[0.08] border border-white/[0.14] hover:bg-white/[0.16] disabled:opacity-35"
        >
          <Folder size={12} /> New folder
        </button>
      </div>
      {childFolders(null).map(g => folder(g, 0))}
      {layersIn(null).map(({ l, i }) => renderDraggableLayer(l, i, 0))}
      <div
        onDragOver={e => {
          if (e.dataTransfer.types.includes(DND)) {
            e.preventDefault();
            setDropInd({ kind: 'root', pos: 'below' });
          }
        }}
        onDragLeave={() => setDropInd(cur => (cur?.kind === 'root' ? null : cur))}
        onDrop={e => dropIntoFolder(e, null)}
        className="h-7 rounded-[8px] text-center text-[10px] font-semibold leading-7"
        style={{
          color: dropInd?.kind === 'root' ? '#9FF3FF' : 'rgba(255,255,255,0.45)',
          background: dropInd?.kind === 'root' ? 'rgba(0,218,243,0.12)' : 'transparent',
          border: dropInd?.kind === 'root' ? '1.5px dashed rgba(0,218,243,0.75)' : '1px dashed transparent',
        }}
      >
        {dropInd?.kind === 'root' ? 'Drop here to move out of folders' : ''}
      </div>
    </div>
  );
};
