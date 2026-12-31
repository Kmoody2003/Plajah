// components/productionRooms/RoomBoardTab.tsx — Collaborative Tela Board inside a Production Room.
// Reuses Chat's exact collab_projects + TelaCollaborationWorkspace + CollaboBoard stack, adds
// multi-board switching, lightweight room-asset linking (by assetId so Tela JSON stays compact),
// and server-fanned team alerts whenever a collaborator shares a new checkpoint.

import React, { useEffect, useState } from 'react';
import {
  FileText, PenTool, Plus, Layers, Link2, Loader2, X, Check, ExternalLink,
} from 'lucide-react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import type { CollabProject, ProductionRoom } from '../../types';
import type { OrgAsset } from '../../services/orgAssets';
import {
  createProductionRoomBoard,
  listProductionRoomAssets,
  notifyProductionRoom,
  type ProductionRoomBoardSummary,
} from '../../services/productionRoomClient';
import CollaboBoard from '../CollaboBoard';
import TelaCollaborationWorkspace from '../chat/TelaCollaborationWorkspace';

export interface RoomBoardTabProps {
  room: ProductionRoom;
  boards: ProductionRoomBoardSummary[];
  canCollaborate: boolean;
  initialBoardId?: string | null;
  onBoardsChanged: () => void;
}

export const RoomBoardTab: React.FC<RoomBoardTabProps> = ({
  room,
  boards,
  canCollaborate,
  initialBoardId,
  onBoardsChanged,
}) => {
  const defaultId = room.defaultBoardId;
  const [activeBoardId, setActiveBoardId] = useState<string>(
    initialBoardId && boards.some(b => b.id === initialBoardId) ? initialBoardId : defaultId,
  );
  const [project, setProject] = useState<CollabProject | null>(null);
  const [editorMode, setEditorMode] = useState<'TELA' | 'SKETCH'>('TELA');

  // New board prompt
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [newBoardName, setNewBoardName] = useState('');
  const [busyCreate, setBusyCreate] = useState(false);

  // Room asset pin drawer (links by assetId instead of base64 embedding)
  const [showAssetDrawer, setShowAssetDrawer] = useState(false);
  const [roomAssets, setRoomAssets] = useState<OrgAsset[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (initialBoardId && boards.some(b => b.id === initialBoardId)) {
      setActiveBoardId(initialBoardId);
    }
  }, [initialBoardId, boards]);

  useEffect(() => {
    if (!activeBoardId) return;
    return onSnapshot(
      doc(db, 'collab_projects', activeBoardId),
      snap => {
        if (snap.exists()) setProject({ ...(snap.data() as any), id: snap.id } as CollabProject);
      },
      () => {},
    );
  }, [activeBoardId]);

  const openAssetDrawer = async () => {
    setShowAssetDrawer(true);
    setLoadingAssets(true);
    try {
      const res = await listProductionRoomAssets(room.id);
      setRoomAssets([...(res.assets || []), ...(res.linkedAssets || [])]);
    } catch {
      setRoomAssets([]);
    } finally {
      setLoadingAssets(false);
    }
  };

  const toggleAssetOnBoard = async (asset: OrgAsset) => {
    if (!project || !canCollaborate) return;
    const current = project.linkedAssets || [];
    const exists = current.some(a => a.assetId === asset.id);
    const next = exists
      ? current.filter(a => a.assetId !== asset.id)
      : [...current, { assetId: asset.id, name: asset.name, kind: asset.kind, mimeType: asset.mimeType }];
    try {
      await updateDoc(doc(db, 'collab_projects', project.id), {
        linkedAssets: next,
        updatedAt: Date.now(),
      });
      setToast(exists ? `Unpinned "${asset.name}" from board.` : `Pinned "${asset.name}" to board by reference.`);
      window.setTimeout(() => setToast(''), 3000);
    } catch { /* ignore */ }
  };

  const handleCreateBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBoardName.trim() || !canCollaborate) return;
    setBusyCreate(true);
    try {
      const res = await createProductionRoomBoard(room.id, newBoardName.trim());
      setNewBoardName('');
      setCreatingBoard(false);
      setActiveBoardId(res.board.id);
      onBoardsChanged();
    } finally {
      setBusyCreate(false);
    }
  };

  const handleCheckpointShared = (rev: number, title: string) => {
    setToast(`Checkpoint v${rev} shared — notifying team members...`);
    window.setTimeout(() => setToast(''), 3500);
    void notifyProductionRoom(room.id, {
      kind: 'BOARD_CHECKPOINT',
      itemTitle: title,
      itemId: activeBoardId,
    }).catch(() => {});
  };

  const boardList = boards.length ? boards : [{ id: defaultId, name: `${room.title} Board`, telaRevision: 0, updatedAt: room.updatedAt }];

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0a0a10] text-white">
      {/* Board Switcher & Mode Toolbar */}
      <div className="shrink-0 px-4 py-2.5 border-b border-white/10 bg-[#11111a] flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
          {boardList.map(b => (
            <button
              key={b.id}
              type="button"
              onClick={() => setActiveBoardId(b.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                activeBoardId === b.id
                  ? 'bg-small-orange/20 text-small-orange border border-small-orange/40'
                  : 'bg-white/[0.05] text-white/65 border border-transparent hover:bg-white/10 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{b.name}</span>
              {b.telaRevision > 0 && <span className="text-[10px] opacity-65">r{b.telaRevision}</span>}
            </button>
          ))}
          {canCollaborate && (
            <button
              type="button"
              onClick={() => setCreatingBoard(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/12 text-[11px] font-bold text-white/80"
            >
              <Plus className="w-3.5 h-3.5" /> New Tutto Board
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openAssetDrawer()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-xs font-semibold text-white/85"
            title="Pin Production Room assets to this board without bloating Tutto JSON"
          >
            <Link2 className="w-3.5 h-3.5 text-small-orange" />
            Room Assets ({project?.linkedAssets?.length || 0})
          </button>

          <div className="inline-flex p-0.5 rounded-xl bg-black/50 border border-white/10 text-[11px]">
            <button
              type="button"
              onClick={() => setEditorMode('TELA')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold ${
                editorMode === 'TELA' ? 'bg-small-orange text-black' : 'text-white/65 hover:text-white'
              }`}
            >
              <Layers className="w-3 h-3" /> Tutto Document
            </button>
            <button
              type="button"
              onClick={() => setEditorMode('SKETCH')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold ${
                editorMode === 'SKETCH' ? 'bg-small-orange text-black' : 'text-white/65 hover:text-white'
              }`}
            >
              <PenTool className="w-3 h-3" /> Quick Sketch
            </button>
          </div>
        </div>
      </div>

      {/* Pinned Room Asset Reference Strip */}
      {project?.linkedAssets && project.linkedAssets.length > 0 && (
        <div className="shrink-0 px-4 py-1.5 border-b border-white/[0.07] bg-white/[0.02] flex items-center gap-2 overflow-x-auto text-[11px]">
          <span className="text-white/40 font-bold uppercase text-[10px] shrink-0">Pinned on board:</span>
          {project.linkedAssets.map(a => (
            <span key={a.assetId} className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-white/80 shrink-0">
              <ExternalLink className="w-2.5 h-2.5 text-small-orange" />
              <span className="max-w-[160px] truncate">{a.name}</span>
            </span>
          ))}
        </div>
      )}

      {toast && (
        <div className="shrink-0 px-4 py-1.5 bg-emerald-500/15 border-b border-emerald-500/30 text-xs text-emerald-200">
          {toast}
        </div>
      )}

      {/* Workspace Body */}
      <div className="flex-1 min-h-0 overflow-hidden relative">
        {!project ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-white/50">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading Tutto collaborative board...
          </div>
        ) : editorMode === 'TELA' ? (
          <TelaCollaborationWorkspace
            project={project}
            embedded
            onCheckpointShared={handleCheckpointShared}
          />
        ) : (
          <CollaboBoard projectId={project.id} />
        )}
      </div>

      {/* Create New Board Modal */}
      {creatingBoard && (
        <div className="fixed inset-0 z-[470] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreateBoard} className="w-full max-w-sm rounded-3xl bg-[#12121b] border border-white/15 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black">New Tutto Collaborative Board</h4>
              <button type="button" onClick={() => setCreatingBoard(false)} className="p-1.5 rounded-xl hover:bg-white/10 text-white/70">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              required
              autoFocus
              value={newBoardName}
              onChange={e => setNewBoardName(e.target.value)}
              placeholder="e.g. Run of Show, Shot List, Storyboard, Script Draft"
              className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white outline-none focus:border-small-orange/60"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreatingBoard(false)} className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold">
                Cancel
              </button>
              <button type="submit" disabled={busyCreate || !newBoardName.trim()} className="px-4 py-2 rounded-xl bg-small-orange text-black text-xs font-black disabled:opacity-50">
                {busyCreate ? 'Creating...' : 'Create Board'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Room Assets Reference Picker */}
      {showAssetDrawer && (
        <div className="fixed inset-0 z-[470] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#12121b] border border-white/15 p-5 flex flex-col gap-3 max-h-[75vh]">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-black">Pin Room Assets to Board</h4>
                <p className="text-[11px] text-white/50">References assets by ID so your Tutto document stays fast and under quota.</p>
              </div>
              <button type="button" onClick={() => setShowAssetDrawer(false)} className="p-1.5 rounded-xl hover:bg-white/10 text-white/70">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[140px]">
              {loadingAssets ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-white/50"><Loader2 className="w-4 h-4 animate-spin" /> Loading assets...</div>
              ) : roomAssets.length === 0 ? (
                <p className="text-xs text-white/45 text-center py-10">Upload graphics, scripts, or takes in Assets &amp; Review first.</p>
              ) : (
                roomAssets.map(a => {
                  const pinned = (project?.linkedAssets || []).some(x => x.assetId === a.id);
                  return (
                    <div key={a.id} className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/5">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{a.name}</p>
                        <p className="text-[10px] text-white/45 uppercase">{a.kind}</p>
                      </div>
                      {canCollaborate && (
                        <button
                          type="button"
                          onClick={() => void toggleAssetOnBoard(a)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                            pinned ? 'bg-emerald-500/20 text-emerald-300' : 'bg-small-orange text-black'
                          }`}
                        >
                          {pinned ? <><Check className="w-3 h-3" /> Pinned</> : 'Pin'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoomBoardTab;
