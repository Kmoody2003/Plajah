import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen, FileText, Image as ImageIcon, Film, Music, File as FileIcon, Upload,
  Trash2, RotateCcw, Search, Loader2, HardDrive, Library, ArrowLeft, Lock, ShieldAlert,
  Sparkles, Eye, Layers, KeyRound, ExternalLink, LayoutTemplate, BookOpen, Send,
  MoreHorizontal, ShoppingBag, PackagePlus, Newspaper, Download,
} from 'lucide-react';
import { CreativeProjectsPanel } from './creative/CreativeProjectsPanel';
import { HqThumb, HqActionMenu, HqAddToProductSheet, resolveHqSeller, hqPhotoToProductUrl, hqAssetFile, isHqImage, type HqMenuItem, type HqSeller } from './hq/HqAssetActions';
import type { StoreProduct } from '../types';
const ProductEditor = React.lazy(() => import('./inventory/ProductEditor'));
import { auth } from '../services/firebase';
import HqTemplatesTab from './templates/HqTemplatesTab';
import ContentAssetManager from './ContentAssetManager';
import GenGallery from './gallery/GenGallery';
import { getGalleryStore, hqGalleryBackend, isGeneratedFolder } from '../services/generatedGallery';
import { Album } from '../types';
import { useIdentityFollowsScope } from '../contexts/ActiveIdentityContext';
import {
  listHqAssets, listHqAssetsDetailed, listHqSharedWithMe, listHqSharedWithOrg, fetchHqScopeCapGb, addHqAsset, deleteHqAsset, getHqAssetText, humanFileSize,
  getOrgDepartmentFolders, getOrgEducationFolderName, isOrgEducationFolderName,
  TEACHER_DOCUMENT_CLASS_FOLDERS, resolveDocumentClassFolder, isStandaloneTeacherScopeId, findDuplicateImportCopies,
  type HqListStatus, type OrgAsset, type OwnerScope,
} from '../services/orgAssets';
import { listIngestedUnits, courseLinkUrls, currentLessonAssetIds, mergeSharedUnits, type IngestedCurriculumUnit } from '../services/curriculumIngestionService';
import { fetchLibraryUnits } from '../services/lessonLibraryStore';
import { restoreHqAsset, trashHqAsset } from '../services/hqCollaboration';
import HqReviewPanel from './HqReviewPanel';
import HqSecurityAlerts from './HqSecurityAlerts';
import { fetchHqAlerts } from '../services/hqSecurityClient';
import { fetchMySubscription } from '../services/subscriptionService';
import { resolveContentHqEntitlements } from '../services/contentHqEntitlements';
import type { ContentHqEntitlements } from '../services/contentHqEntitlements';
import { TelaDocumentPreviewModal } from './church/TelaDocumentPreviewModal';
import { openLessonLibrary } from '../services/lessonLibraryNav';
import SendToClassSheet, { type SendItem } from './church/library/SendToClassSheet';
import { ED_CSS } from './church/christianEd/edStyles';
import { CANVAS_BRAND } from '../services/tela/telaBrand';

// ─────────────────────────────────────────────────────────────────────────
// Content HQ — an admin surface for an org OR a single account: a private
// Digital Asset Manager (arbitrary files / brand specs / documents, powered by
// services/orgAssets) plus the owner's published media library (the existing
// ContentAssetManager). Convert files in place via the Crossover engine.
// ─────────────────────────────────────────────────────────────────────────

interface Props {
  scope: OwnerScope;
  canEdit: boolean;
  /** Strictly true ONLY for Course Teachers/Instructors, Department Heads, and Department Admins. Defaults to `canEdit`. */
  canViewAnswerKey?: boolean;
  /** uid whose published albums/videos populate the Media Library tab. */
  mediaOwnerUid: string;
  onEditAlbum?: (album: Album) => void;
  onClose?: () => void;
}

const ORANGE = '#FF8C00';
const TEAL = '#34e0d0';
const SHARED_WITH_ME = '__shared_with_me__';

// Deep-link bridge: a `content-hq:<assetId>` notification (see hqCollaboration.requestHqReview)
// navigates to the right Content HQ surface, then calls openHqAsset() to focus that asset's
// review panel. The module-level latch covers the race where the target tab mounts *after*
// the event fires; the CustomEvent covers the case where it is already mounted.
let pendingHqAssetId: string | null = null;
export function openHqAsset(assetId: string): void {
  pendingHqAssetId = assetId;
  window.dispatchEvent(new CustomEvent('plajah:openHqAsset', { detail: { assetId } }));
}

function assetIcon(kind: OrgAsset['kind'], cls = 'w-5 h-5') {
  if (kind === 'image') return <ImageIcon className={cls} />;
  if (kind === 'video') return <Film className={cls} />;
  if (kind === 'audio') return <Music className={cls} />;
  if (kind === 'pdf' || kind === 'doc') return <FileText className={cls} />;
  return <FileIcon className={cls} />;
}

const ContentHQ: React.FC<Props> = ({ scope, canEdit, canViewAnswerKey, mediaOwnerUid, onEditAlbum, onClose }) => {
  const [tab, setTab] = useState<'FILES' | 'PROJECTS' | 'MEDIA' | 'TEMPLATES' | 'SECURITY'>('FILES');
  const allowAnswerKeys = canViewAnswerKey ?? canEdit;
  // The server decides who this tab is for. Everyone else never sees it, and a badge means something is new.
  const [securityAccess, setSecurityAccess] = useState(false);
  const [newAlerts, setNewAlerts] = useState(0);
  useEffect(() => {
    let live = true;
    setSecurityAccess(false); setNewAlerts(0);
    if (scope.kind === 'user') return;
    fetchHqAlerts(scope).then(r => { if (live && r) { setSecurityAccess(true); setNewAlerts(r.newCount); } });
    return () => { live = false; };
  }, [scope.kind, scope.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // That tab is one person's own library, drafts and private items included. It never appears in an org's HQ.
  const showPersonalMedia = scope.kind === 'user' && mediaOwnerUid === auth.currentUser?.uid;
  const isBusiness = scope.kind === 'business';

  return (
    <div className="flex flex-col h-full min-h-0 text-white">
      <div className="flex items-center gap-3 px-6 lg:px-8 py-4">
        {onClose && (
          <button onClick={onClose} className="p-2 rounded-full hover:bg-white/10"><ArrowLeft className="w-5 h-5" /></button>
        )}
        <div className="w-8 h-8 rounded-xl grid place-items-center" style={{ background: `${ORANGE}22`, color: ORANGE }}>
          <HardDrive className="w-4 h-4" />
        </div>
        <div>
          <div className="text-lg font-black tracking-tight leading-none">Content HQ</div>
          <div className="text-[11px] text-white/40 mt-0.5">{scope.label || (scope.kind === 'org' ? 'Organization' : 'My account')} · private</div>
        </div>
        {!canEdit && <span className="ml-2 flex items-center gap-1 text-[10px] text-white/40"><Lock className="w-3 h-3" /> Read-only</span>}
        <div className="ml-auto flex gap-1.5 flex-wrap justify-end">
          {!isBusiness && <button
            type="button"
            onClick={() => openLessonLibrary(scope.kind === 'org' && !isStandaloneTeacherScopeId(scope.id) ? { orgId: scope.id, orgName: scope.label } : { mine: true })}
            className="flex items-center gap-2 px-4 py-2 rounded-full text-xs font-black uppercase tracking-widest bg-[#34e0d0]/15 text-[#34e0d0] border border-[#34e0d0]/40 hover:bg-[#34e0d0]/25"
            title={`Lessons, assignments and exams as ${CANVAS_BRAND} pages: preview, copy, assign and schedule`}
          >
            <BookOpen className="w-3.5 h-3.5" /> Lesson Library
          </button>}
          {([['FILES', 'Files & Docs', FolderOpen], ...(showPersonalMedia ? [['PROJECTS', 'Projects', Sparkles], ['MEDIA', 'Media Library', Library]] as const : []), ...(isBusiness ? [] : [['TEMPLATES', 'Templates', LayoutTemplate]] as const)] as const).map(([id, label, Icon]) => (
            <button key={id} onClick={() => setTab(id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-black uppercase tracking-widest transition-colors ${
                tab === id ? 'bg-white text-black' : 'bg-white/5 text-white/50 hover:text-white'
              }`}>
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
          {securityAccess && (
            <button onClick={() => setTab('SECURITY')}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-black uppercase tracking-widest transition-colors ${
                tab === 'SECURITY' ? 'bg-white text-black' : 'bg-white/5 text-white/50 hover:text-white'
              }`}>
              <ShieldAlert className="w-3.5 h-3.5" /> Security
              {newAlerts > 0 && <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-red-500 text-white">{newAlerts}</span>}
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden px-6 lg:px-8 pb-6">
        {tab === 'SECURITY'
          ? <HqSecurityAlerts scope={scope} onSeen={() => setNewAlerts(0)} onOpenFile={id => { setTab('FILES'); openHqAsset(id); }} />
          : tab === 'PROJECTS' && showPersonalMedia
          ? <div className="h-full overflow-y-auto custom-scrollbar pr-1"><CreativeProjectsPanel title="Your projects" /></div>
          : tab === 'FILES'
          ? <HqFilesTab scope={scope} canEdit={canEdit} canViewAnswerKey={allowAnswerKeys} />
          : tab === 'TEMPLATES'
            ? <HqTemplatesTab scope={{ kind: scope.kind === 'org' && !isStandaloneTeacherScopeId(scope.id) ? 'org' : 'user', id: scope.id, label: scope.label }} canEdit={canEdit} viewer={{ uid: auth.currentUser?.uid || 'local', name: auth.currentUser?.displayName || 'You' }} />
            : showPersonalMedia ? <ContentAssetManager uid={mediaOwnerUid} onEditAlbum={onEditAlbum || (() => {})} /> : null}
      </div>
    </div>
  );
};

// ── Files & Docs — the private DAM (exported so per-account dashboards can embed it) ──
export const HqFilesTab: React.FC<{
  scope: OwnerScope;
  canEdit: boolean;
  canViewAnswerKey?: boolean;
  defaultFolder?: string;
}> = ({ scope, canEdit, canViewAnswerKey, defaultFolder }) => {
  const allowAnswerKeyAccess = canViewAnswerKey ?? canEdit;
  const isUserScope = scope.kind === 'user' || isStandaloneTeacherScopeId(scope.id);
  const isTeacherScope = isStandaloneTeacherScopeId(scope.id);
  const isOrgScope = scope.kind === 'org' && !isTeacherScope;
  // A business isn't an org account. Its files open from its own dashboard, which is the identity that matters there.
  useIdentityFollowsScope(isOrgScope ? scope.id : null);
  const resolvedOrgName = scope.label || (isUserScope ? 'My files' : 'Organization');
  const orgEducationFolderName = getOrgEducationFolderName(resolvedOrgName);

  const normalizedInitialFolder = useMemo(() => {
    if (!defaultFolder || defaultFolder === 'ALL') return 'ALL';
    if (!isUserScope && isOrgEducationFolderName(defaultFolder, resolvedOrgName)) {
      return orgEducationFolderName;
    }
    return defaultFolder;
  }, [defaultFolder, isUserScope, resolvedOrgName, orgEducationFolderName]);

  const [assets, setAssets] = useState<OrgAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState<string>(normalizedInitialFolder);
  const [docClassFilter, setDocClassFilter] = useState<string>('ALL');
  const [variantFilter, setVariantFilter] = useState<'ALL' | 'ORIGINAL_SOURCE' | 'TELA_DOCUMENT' | 'ANSWER_KEY'>('ALL');
  const [uploading, setUploading] = useState<{ name: string; pct: number }[]>([]);
  const [detail, setDetail] = useState<OrgAsset | null>(null);
  const [telaPreviewAsset, setTelaPreviewAsset] = useState<OrgAsset | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [trashed, setTrashed] = useState<OrgAsset[]>([]);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [proEnabled, setProEnabled] = useState(scope.kind === 'org');
  const [entitlements, setEntitlements] = useState<ContentHqEntitlements>(() =>
    resolveContentHqEntitlements(scope.kind === 'org' ? { organization: { id: scope.id } as any } : {}));
  const [notice, setNotice] = useState('');
  const [listStatus, setListStatus] = useState<HqListStatus>('ok');
  const [sharedWithMe, setSharedWithMe] = useState<OrgAsset[]>([]);
  const viewingShared = folder === SHARED_WITH_ME;
  // Extra copies an older course importer left behind (each re-import added another set of files).
  const duplicateCopies = useMemo(
    () => (isOrgScope && canEdit ? findDuplicateImportCopies(assets, courseLinkUrls(scope.id), currentLessonAssetIds(scope.id, resolvedOrgName)) : []),
    [assets, isOrgScope, canEdit, scope.id, resolvedOrgName],
  );
  const [reviewDupes, setReviewDupes] = useState(false);
  const [removingDupes, setRemovingDupes] = useState(false);
  const removeDuplicateCopies = async () => {
    setRemovingDupes(true);
    let moved = 0;
    for (const a of duplicateCopies) {
      try { await trashHqAsset(a); moved++; } catch { /* left in place; shown again next time */ }
    }
    setRemovingDupes(false);
    setReviewDupes(false);
    setNotice(`Moved ${moved} duplicate cop${moved === 1 ? 'y' : 'ies'} to Trash${moved < duplicateCopies.length ? ` (${duplicateCopies.length - moved} couldn’t be moved)` : ''}. They can be restored from Trash for 30 days.`);
    await load();
  };
  const fileInput = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    try {
      // Content HQ only lists the uploaded files; opening it never imports anything.
      // The org's saved lessons (from the shared library) say which copy of each course file is in use.
      if (isOrgScope && scope.id && canEdit) mergeSharedUnits(scope.id, await fetchLibraryUnits('org', scope.id));
      const { assets: rows, status } = await listHqAssetsDetailed(scope);
      setAssets(rows);
      setListStatus(status);
      // A person's list and an org's list never mix: a file shared with an org doesn't reach anyone's personal account.
      if (isUserScope) setSharedWithMe(await listHqSharedWithMe());
      else if (isOrgScope) setSharedWithMe(await listHqSharedWithOrg(scope.id));
    } catch { setListStatus('offline'); }
    setLoading(false);
  };
  const loadTrash = async () => {
    try { setTrashed((await listHqAssets(scope, true)).filter(a => a.deletedAt)); } catch { /* rules / offline */ }
  };
  useEffect(() => { load(); }, [scope.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Refresh when curriculum ingestion copies new Original + Tela Document pairs into orgAssets
  useEffect(() => {
    const onAssetsUpdated = () => { load(); };
    window.addEventListener('plajah:orgAssetsUpdated', onAssetsUpdated);
    return () => window.removeEventListener('plajah:orgAssetsUpdated', onAssetsUpdated);
  }, [scope.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Deep-link: focus a specific asset's review panel once it is loaded into this scope.
  useEffect(() => {
    const onOpen = (e: Event) => setPendingId((e as CustomEvent).detail?.assetId || null);
    window.addEventListener('plajah:openHqAsset', onOpen);
    if (pendingHqAssetId) { setPendingId(pendingHqAssetId); pendingHqAssetId = null; }
    return () => window.removeEventListener('plajah:openHqAsset', onOpen);
  }, []);
  // Keep the open panel on the latest copy, so a finished scan or a new status shows without reopening.
  useEffect(() => {
    setDetail(d => (d ? [...assets, ...sharedWithMe].find(a => a.id === d.id) || d : d));
  }, [assets, sharedWithMe]);
  useEffect(() => {
    if (!pendingId) return;
    const found = [...assets, ...sharedWithMe].find(a => a.id === pendingId);
    if (found) { setShowTrash(false); setDetail(found); setPendingId(null); }
  }, [pendingId, assets, sharedWithMe]);
  useEffect(() => {
    if (scope.kind === 'org') {
      const next = resolveContentHqEntitlements({ organization: { id: scope.id } as any });
      setEntitlements(next); setProEnabled(true); return;
    }
    if (scope.kind === 'business') {
      // Storage comes from the owner's plan, which only the server can read for a staff member.
      setProEnabled(true);
      fetchHqScopeCapGb(scope).then(gb => setEntitlements(e => ({ ...e, storageLimitGb: gb }))).catch(() => {});
      return;
    }
    fetchMySubscription().then(subscription => {
      const next = resolveContentHqEntitlements({ subscription });
      setEntitlements(next); setProEnabled(next.collaboration);
    }).catch(() => setProEnabled(false));
  }, [scope.kind, scope.id]);

  // A teacher's library is filed by document class, an org's by its own departments.
  // A personal account starts with no folders at all.
  const departmentFolders = useMemo(() => {
    if (isTeacherScope) {
      return TEACHER_DOCUMENT_CLASS_FOLDERS
        .filter((f) => allowAnswerKeyAccess || !f.isAnswerKeyFolder)
        .map((f) => ({
          id: f.id,
          folderName: f.folderName,
          iconEmoji: f.iconEmoji,
          isChristianEd: true,
        }));
    }
    if (scope.kind !== 'org') return [];
    return getOrgDepartmentFolders(scope.departments, scope.label);
  }, [isTeacherScope, allowAnswerKeyAccess, scope]);

  const folders = useMemo(() => {
    const set = new Set<string>();
    departmentFolders.forEach((d) => set.add(d.folderName));
    assets.forEach((a) => { if (a.folder) set.add(a.folder); });
    const ordered = [
      ...departmentFolders.map((d) => d.folderName),
      ...Array.from(set).filter((f) => !departmentFolders.some((d) => d.folderName === f)).sort(),
    ];
    return ['ALL', ...ordered];
  }, [assets, departmentFolders]);

  // Its department folders, then any other folder its files are in.
  const folderChips = useMemo(() => [
    ...departmentFolders,
    ...folders
      .filter((f) => f !== 'ALL' && !departmentFolders.some((d) => d.folderName === f))
      .map((f) => ({ id: f, folderName: f, iconEmoji: '📁', isChristianEd: false })),
  ], [departmentFolders, folders]);
  const folderLabel = (f: string) => (f === SHARED_WITH_ME ? 'Shared with me' : f);
  const hasEducationDocs = useMemo(() => assets.some((a) => a.assetVariant), [assets]);

  const visibleAssets = useMemo(
    () => (allowAnswerKeyAccess ? assets : assets.filter((a) => a.assetVariant !== 'ANSWER_KEY' && a.folder !== 'Answer Keys & Rubrics')),
    [assets, allowAnswerKeyAccess]
  );

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: visibleAssets.length };
    visibleAssets.forEach((a) => {
      const f = a.folder || 'Uncategorized';
      counts[f] = (counts[f] || 0) + 1;
    });
    return counts;
  }, [visibleAssets]);

  const docClassCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: 0 };
    visibleAssets.forEach((a) => {
      if (folder !== 'ALL' && a.folder !== folder) return;
      counts.ALL += 1;
      const dc =
        a.documentClassFolder ||
        resolveDocumentClassFolder({
          unitTitle: a.name,
          isAnswerKey: a.assetVariant === 'ANSWER_KEY',
        });
      counts[dc] = (counts[dc] || 0) + 1;
    });
    return counts;
  }, [visibleAssets, folder]);

  const shown = useMemo(() => (viewingShared ? sharedWithMe : visibleAssets).filter((a) => {
    if (viewingShared) return !search || a.name.toLowerCase().includes(search.toLowerCase());
    const matchesFolder = folder === 'ALL' || a.folder === folder;
    if (!matchesFolder) return false;
    if (!isUserScope && docClassFilter !== 'ALL') {
      const dc =
        a.documentClassFolder ||
        resolveDocumentClassFolder({
          unitTitle: a.name,
          isAnswerKey: a.assetVariant === 'ANSWER_KEY',
        });
      if (dc !== docClassFilter) return false;
    }
    if (variantFilter !== 'ALL' && a.assetVariant !== variantFilter) return false;
    if (search && !a.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }), [viewingShared, sharedWithMe, visibleAssets, folder, isUserScope, docClassFilter, variantFilter, search]);

  // The library lesson an asset belongs to (its Original, Tela document or key), for "Assign to class".
  const lessonUnits = useMemo(() => (scope.kind === 'business' ? [] : listIngestedUnits(scope.id, undefined, scope.label)), [scope.kind, scope.id, scope.label, assets]);
  const lessonFor = (a: OrgAsset): IngestedCurriculumUnit | undefined => {
    if (a.assetVariant === 'ANSWER_KEY') return undefined;
    return lessonUnits.find(u => u.originalAssetId === a.id || u.telaAssetId === a.id || (!!a.telaDocId && u.telaDocId === a.telaDocId));
  };

  const [sendItems, setSendItems] = useState<SendItem[] | null>(null);

  // ⋯ / right-click actions. Photos can go to the store (an existing listing or a new one) or an article.
  const [menu, setMenu] = useState<{ asset: OrgAsset; x: number; y: number } | null>(null);
  const [seller, setSeller] = useState<HqSeller | null>(null);
  useEffect(() => {
    let live = true; setSeller(null);
    if (canEdit) resolveHqSeller(scope).then(s => { if (live) setSeller(s); }).catch(() => {});
    return () => { live = false; };
  }, [scope.kind, scope.id, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps
  const [addToProduct, setAddToProduct] = useState<OrgAsset | null>(null);
  const [newListing, setNewListing] = useState<StoreProduct | null>(null);
  const [working, setWorking] = useState('');
  const openMenu = (a: OrgAsset, e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); setMenu({ asset: a, x: e.clientX, y: e.clientY }); };
  const baseName = (a: OrgAsset) => a.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').replace(/\s+\d+$/, '').trim();

  async function createListingFrom(a: OrgAsset) {
    setWorking('Copying the photo into your shop…'); setNotice('');
    try {
      const url = await hqPhotoToProductUrl(a);
      const title = baseName(a);
      setNewListing({ id: '', title: title.charAt(0).toUpperCase() + title.slice(1), description: '', price: 0, images: [url], category: 'OTHER',
        ...(a.departmentId ? { ministryId: a.departmentId } : {}) } as unknown as StoreProduct);
    } catch (e: any) { setNotice(e?.message || 'Could not copy that photo.'); } finally { setWorking(''); }
  }

  async function startArticleWith(a: OrgAsset) {
    setWorking('Preparing the article…'); setNotice('');
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error('Sign in to write an article.');
      const { uploadImageWithDerivatives } = await import('../services/backendService');
      const up = await uploadImageWithDerivatives(`users/${uid}/articles/${Date.now()}`, await hqAssetFile(a));
      window.dispatchEvent(new CustomEvent('plajah:openArticleEditor', { detail: { article: {
        id: '', title: '', coverImage: up.display, status: 'DRAFT', isPublic: false,
        blocks: [{ id: 'cover', type: 'IMAGE', content: up.display, layout: 'FULL', caption: '' }, { id: 'initial', type: 'TEXT', content: '', layout: 'FULL' }],
      } } }));
    } catch (e: any) { setNotice(e?.message || 'Could not start the article.'); } finally { setWorking(''); }
  }

  async function downloadAsset(a: OrgAsset) {
    try {
      const f = await hqAssetFile(a);
      const u = URL.createObjectURL(f); const el = document.createElement('a'); el.href = u; el.download = a.name; el.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
    } catch (e: any) { setNotice(e?.message || 'Download failed.'); }
  }

  const menuItemsFor = (a: OrgAsset): HqMenuItem[] => {
    const editable = canEdit && !viewingShared;
    const photo = isHqImage(a) && a.scanStatus !== 'QUARANTINED';
    const items: HqMenuItem[] = [{ id: 'open', label: 'Open', icon: <Eye className="w-3.5 h-3.5" />, onClick: () => setDetail(a), group: 'open' }];
    if (a.scanStatus !== 'QUARANTINED' && a.scanStatus !== 'PENDING') items.push({ id: 'dl', label: 'Download', icon: <Download className="w-3.5 h-3.5" />, onClick: () => downloadAsset(a), group: 'open' });
    if (editable && photo && seller) {
      items.push({ id: 'to-product', label: 'Add to a product listing…', icon: <ShoppingBag className="w-3.5 h-3.5" />, onClick: () => setAddToProduct(a), group: 'use', hint: `Adds this photo to a product in the ${seller.sellerName} shop` });
      items.push({ id: 'new-product', label: 'Create a product listing', icon: <PackagePlus className="w-3.5 h-3.5" />, onClick: () => createListingFrom(a), group: 'use', hint: 'Starts a new hidden draft with this photo' });
    }
    if (editable && photo) items.push({ id: 'article', label: 'Start an article with it', icon: <Newspaper className="w-3.5 h-3.5" />, onClick: () => startArticleWith(a), group: 'use' });
    if (editable && isOrgScope && a.assetVariant !== 'ANSWER_KEY' && !(lessonFor(a) && lessonFor(a)!.questions.length > 0)) {
      items.push({ id: 'class', label: 'Send to a class…', icon: <Send className="w-3.5 h-3.5" />, onClick: () => setSendItems([sendItemFor(a)]), group: 'share', hint: "Post it in a class's Discussion or Media Gallery" });
    }
    if (editable) items.push({ id: 'trash', label: 'Move to Trash', icon: <Trash2 className="w-3.5 h-3.5" />, danger: true, group: 'trash',
      onClick: async () => { if (confirm('Move this file to Trash? It stays recoverable for 30 days, then is permanently deleted.')) { await trashHqAsset(a); await load(); } } });
    return items;
  };
  const sendItemFor = (a: OrgAsset): SendItem => {
    const u = lessonFor(a);
    if (u) return { title: u.title, unit: u };
    const kind = a.kind === 'image' ? 'photo' : a.kind === 'video' ? 'video' : a.kind === 'audio' ? 'audio' : 'document';
    return { title: a.name.replace(/\.[a-z0-9]+$/i, ''), url: a.url, kind };
  };

  // Resolve paired asset when previewing a curriculum item as a Tela Document
  const [previewText, setPreviewText] = useState<{ original?: string; key?: string }>({});
  useEffect(() => {
    if (!telaPreviewAsset) { setPreviewText({}); return; }
    let live = true;
    const { originalAsset, answerKeyAsset } = telaPreviewSources(telaPreviewAsset);
    Promise.all([getHqAssetText(originalAsset), answerKeyAsset ? getHqAssetText(answerKeyAsset) : Promise.resolve('')])
      .then(([original, key]) => { if (live) setPreviewText({ original, key }); });
    return () => { live = false; };
  }, [telaPreviewAsset?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const telaPreviewSources = (asset: OrgAsset) => {
    const paired = asset.pairedAssetId ? assets.find((x) => x.id === asset.pairedAssetId) : undefined;
    const telaDocId = asset.telaDocId || paired?.telaDocId;
    const originalAsset = asset.assetVariant === 'ORIGINAL_SOURCE' ? asset : (paired?.assetVariant === 'ORIGINAL_SOURCE' ? paired : asset);
    const answerKeyAsset = allowAnswerKeyAccess
      ? assets.find((x) => x.assetVariant === 'ANSWER_KEY' && (x.telaDocId === telaDocId || x.pairedAssetId === asset.id))
      : undefined;
    return { telaDocId, originalAsset, answerKeyAsset };
  };

  const resolveTelaPreviewProps = (asset: OrgAsset) => {
    const { telaDocId, originalAsset } = telaPreviewSources(asset);
    return {
      title: asset.name.replace(/\s*\((Original Source|Original Document|Interactive \w+ Document|Teacher Answer Key)\)\s*$/i, ''),
      telaDocId,
      originalUrl: originalAsset?.sourceUrl || asset.sourceUrl || (asset as any).downloadUrl,
      originalText: previewText.original || undefined,
      answerKeyText: allowAnswerKeyAccess ? previewText.key || undefined : undefined,
      canViewAnswerKey: allowAnswerKeyAccess,
      orgName: resolvedOrgName,
      departmentFolder: asset.folder || (isUserScope ? 'Lessons & Course Resources' : orgEducationFolderName),
    };
  };

  async function onFiles(list: FileList | null) {
    if (!list || !canEdit) return;
    const files = Array.from(list);
    const used = assets.reduce((sum, a) => sum + (a.deletedAt ? 0 : Number(a.sizeBytes || 0)), 0);
    const incoming = files.reduce((sum, f) => sum + f.size, 0);
    const cap = entitlements.storageLimitGb * 1024 ** 3;
    if (cap > 0 && used + incoming > cap) {
      setNotice(`These files exceed your ${entitlements.storageLimitGb} GB Content HQ storage allowance.`);
      return;
    }
    setNotice('');
    setUploading(files.map((f) => ({ name: f.name, pct: 0 })));
    const failed: string[] = [];
    let capMessage = '';
    for (const f of files) {
      const targetFolder =
        folder !== 'ALL'
          ? folder
          : isTeacherScope
            ? resolveDocumentClassFolder({ unitTitle: f.name })
            : undefined;
      try {
        await addHqAsset(scope, f, targetFolder, (pct) =>
          setUploading((prev) => prev.map((u) => (u.name === f.name ? { ...u, pct } : u))));
      } catch (e: any) {
        failed.push(f.name);
        setUploading((prev) => prev.map((u) => (u.name === f.name ? { ...u, pct: -1 } : u)));
        if (String(e?.message || '').startsWith('STORAGE_CAP_EXCEEDED')) {
          const cap = String(e.message).split(':')[1] || `${entitlements.storageLimitGb} GB`;
          capMessage = `Upload rejected: your Content HQ storage allowance (${cap}) is full.`;
        }
      }
    }
    setUploading([]);
    if (capMessage) setNotice(capMessage);
    else if (failed.length) setNotice(`Couldn't upload ${failed.join(', ')}. Nothing was saved for ${failed.length === 1 ? 'that file' : 'those files'}, so please try again.`);
    load();
  }

  return (
    <div className="h-full min-h-0 flex flex-col">
      {(folderChips.length > 0 || hasEducationDocs || sharedWithMe.length > 0) && (
        <div className="mb-3 p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
          {hasEducationDocs && (
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ['ALL', 'All'],
                  ['ORIGINAL_SOURCE', 'Original Docs'],
                  ['TELA_DOCUMENT', `${CANVAS_BRAND} Documents`],
                  ...(allowAnswerKeyAccess ? ([['ANSWER_KEY', 'Answer Keys']] as const) : []),
                ] as const
              ).map(([vId, vLabel]) => (
                <button
                  key={vId}
                  onClick={() => setVariantFilter(vId)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                    variantFilter === vId
                      ? 'bg-[#34e0d0]/20 text-[#34e0d0] border border-[#34e0d0]/40'
                      : 'bg-white/5 text-white/50 hover:text-white'
                  }`}
                >
                  {vLabel}
                </button>
              ))}
            </div>
          )}
          {(folderChips.length > 0 || sharedWithMe.length > 0) && <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              onClick={() => {
                setFolder('ALL');
                setDocClassFilter('ALL');
              }}
              className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                folder === 'ALL'
                  ? 'bg-white text-black'
                  : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
              }`}
            >
              <span>All files</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/20">
                {folderCounts.ALL || 0}
              </span>
            </button>
            {sharedWithMe.length > 0 && (
              <button
                onClick={() => setFolder(SHARED_WITH_ME)}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors border ${
                  viewingShared
                    ? 'bg-white/20 text-white border-white/30'
                    : 'bg-white/5 text-white/55 border-transparent hover:text-white hover:bg-white/10'
                }`}
              >
                <span>🤝</span>
                <span>Shared with me</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/30 text-white font-black">{sharedWithMe.length}</span>
              </button>
            )}
            {folderChips.map((dept) => {
              const count = folderCounts[dept.folderName] || 0;
              const active = folder === dept.folderName;
              return (
                <button
                  key={dept.id}
                  onClick={() => {
                    setFolder(dept.folderName);
                    setDocClassFilter('ALL');
                  }}
                  className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors border ${
                    active
                      ? 'bg-white/20 text-white border-white/30'
                      : 'bg-white/5 text-white/55 border-transparent hover:text-white hover:bg-white/10'
                  }`}
                >
                  <span>{dept.iconEmoji}</span>
                  <span>{dept.folderName}</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/30 text-white font-black">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>}

          {isOrgScope && folder === orgEducationFolderName && (
            <div className="pt-2 border-t border-white/10 flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => setDocClassFilter('ALL')}
                className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-bold transition ${
                  docClassFilter === 'ALL'
                    ? 'bg-emerald-400 text-black'
                    : 'bg-white/5 text-white/60 hover:text-white'
                }`}
              >
                All ({docClassCounts.ALL || 0})
              </button>
              {TEACHER_DOCUMENT_CLASS_FOLDERS.filter(
                (f) => allowAnswerKeyAccess || !f.isAnswerKeyFolder
              ).map((dc) => (
                <button
                  key={dc.id}
                  type="button"
                  onClick={() => setDocClassFilter(dc.folderName)}
                  className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition ${
                    docClassFilter === dc.folderName
                      ? 'bg-emerald-400 text-black'
                      : 'bg-white/5 text-white/65 hover:text-white'
                  }`}
                >
                  <span>{dc.iconEmoji}</span>
                  <span>{dc.shortLabel}</span>
                  <span className="opacity-75">({docClassCounts[dc.folderName] || 0})</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {duplicateCopies.length > 0 && !viewingShared && (
        <div className="mb-4 p-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 text-xs text-amber-100">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex-1 min-w-[200px]">
              <strong>{duplicateCopies.length} duplicate copies</strong> of imported course files. Each time the course was imported again, an older version added another set instead of replacing it. The copy each lesson uses is kept.
            </span>
            <button type="button" onClick={() => setReviewDupes(v => !v)} className="px-3 py-1.5 rounded-lg bg-white/10 font-bold hover:bg-white/15">
              {reviewDupes ? 'Hide list' : 'Review'}
            </button>
            <button type="button" disabled={removingDupes} onClick={removeDuplicateCopies}
              className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-black disabled:opacity-50 inline-flex items-center gap-1.5">
              {removingDupes ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />} Move {duplicateCopies.length} to Trash
            </button>
          </div>
          {reviewDupes && (
            <ul className="mt-3 max-h-60 overflow-y-auto space-y-1 text-[11px] text-amber-50/80">
              {duplicateCopies.map(a => (
                <li key={a.id} className="flex justify-between gap-3"><span className="truncate">{a.name}</span><span className="shrink-0 opacity-60">{a.uploadedAt ? new Date(a.uploadedAt).toLocaleDateString() : ''}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* toolbar */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-white/40" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={folder === 'ALL' ? 'Search by file name...' : `Search file names in ${folderLabel(folder)}...`}
            className="bg-transparent text-sm outline-none flex-1 text-white placeholder:text-white/30" />
        </div>
        {canEdit && !viewingShared && (
          <button onClick={() => fileInput.current?.click()}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FF8C00] text-black text-xs font-black uppercase tracking-widest">
            <Upload className="w-4 h-4" /> Upload{folder !== 'ALL' ? ` to ${folderLabel(folder)}` : ''}
          </button>
        )}
        <button onClick={() => { const next = !showTrash; setShowTrash(next); if (next) loadTrash(); }}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-colors ${
            showTrash ? 'bg-white/15 text-white' : 'bg-white/5 text-white/50 hover:text-white'
          }`}>
          <Trash2 className="w-4 h-4" /> Trash
        </button>
        <input ref={fileInput} type="file" multiple className="hidden"
          onChange={(e) => { onFiles(e.target.files); e.currentTarget.value = ''; }} />
      </div>
      <div className="flex items-center justify-end text-[10px] text-white/35 mb-3 px-1">
        <span>{humanFileSize(assets.reduce((n, a) => n + Number(a.sizeBytes || 0), 0))} / {entitlements.storageLimitGb} GB</span>
      </div>
      {listStatus === 'offline' && (
        <div className="mb-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200 flex items-center gap-3">
          <span className="flex-1">Couldn't reach Content HQ, so this may be out of date. Showing what this device last saved for you.</span>
          <button onClick={load} className="font-black uppercase tracking-widest text-[10px]">Retry</button>
        </div>
      )}
      {listStatus === 'denied' && (
        <div className="mb-3 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-200">You don't have access to these files.</div>
      )}
      {notice && <div className="mb-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200">{notice}</div>}

      {/* upload progress */}
      {/* Generated work is filed here like any other file; inside a Generated folder it is also shown
          as the gallery — the same records the Generate panel in Fabula shows, with share actions. */}
      {isGeneratedFolder(folder) && (
        <div className="mb-3 p-3 rounded-2xl bg-white/[0.03] border border-white/10">
          <GenGallery
            store={getGalleryStore(`${scope.kind}:${scope.id}`, () => hqGalleryBackend(scope))}
            scopes={[{ id: folder, label: folder, filter: { folder } }]}
            emptyHint="Nothing generated in this folder yet."
          />
        </div>
      )}

      {uploading.length > 0 && (
        <div className="mb-3 space-y-1.5">
          {uploading.map((u) => (
            <div key={u.name} className="flex items-center gap-3 text-[11px] text-white/60">
              <span className="truncate max-w-[220px]">{u.name}</span>
              <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full" style={{ width: `${Math.max(0, u.pct)}%`, background: u.pct < 0 ? '#ff6b6b' : TEAL }} />
              </div>
              <span>{u.pct < 0 ? 'failed' : `${Math.round(u.pct)}%`}</span>
            </div>
          ))}
        </div>
      )}

      {/* grid / trash */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {showTrash ? (
          trashed.length === 0 ? (
            <div className="grid place-items-center h-48 text-center text-white/30 text-sm px-8">Trash is empty. Deleted files are recoverable here for 30 days.</div>
          ) : (
            <div className="space-y-2">
              {trashed.map((a) => {
                const days = a.retentionDeleteAt ? Math.max(0, Math.ceil((a.retentionDeleteAt - Date.now()) / 86400000)) : 30;
                return (
                  <div key={a.id} className="flex items-center gap-3 p-3 rounded-2xl bg-white/[0.03] border border-white/8">
                    <div className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: `${TEAL}12`, color: `${TEAL}99` }}>{assetIcon(a.kind)}</div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold truncate">{a.name}</div>
                      <div className="text-[11px] text-red-300/70 mt-0.5">Deletes in {days} day{days === 1 ? '' : 's'} · {humanFileSize(a.sizeBytes)}</div>
                    </div>
                    {canEdit && (
                      <div className="flex gap-1.5 shrink-0">
                        <button onClick={async () => { await restoreHqAsset(a); await loadTrash(); await load(); }}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 text-white/70 hover:text-white text-[10px] font-black uppercase tracking-widest">
                          <RotateCcw className="w-3.5 h-3.5" /> Restore
                        </button>
                        <button onClick={async () => { if (confirm('Permanently delete this file? This cannot be undone.')) { await deleteHqAsset(a); await loadTrash(); } }}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 text-red-300 hover:text-red-200 text-[10px] font-black uppercase tracking-widest">
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : loading ? (
          <div className="grid place-items-center h-40 text-white/40"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : shown.length === 0 ? (
          <div className="grid place-items-center h-48 text-center text-white/30 text-sm px-8">
            {canEdit
              ? `No files${folder === 'ALL' ? '' : ` in ${folder}`} yet. Upload to get started.`
              : 'No files.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {shown.map((a) => {
              const isTelaVariant = a.assetVariant === 'TELA_DOCUMENT';
              const isOriginalVariant = a.assetVariant === 'ORIGINAL_SOURCE';
              const isAnswerKeyVariant = a.assetVariant === 'ANSWER_KEY';
              const canPreviewAsTela = Boolean(
                a.telaDocId || a.assetVariant || a.rawContentText || a.hasText || isOrgEducationFolderName(a.folder, resolvedOrgName)
              );
              return (
                <div key={a.id} onClick={() => setDetail(a)} onContextMenu={(e) => openMenu(a, e)}
                  className="relative text-left p-4 rounded-2xl bg-white/[0.03] border border-white/8 hover:bg-white/[0.06] transition-colors cursor-pointer flex flex-col justify-between overflow-hidden">
                  <div>
                    <HqThumb asset={a} fallback={assetIcon(a.kind, 'w-8 h-8')} />
                    {a.scanStatus === 'QUARANTINED' && (
                      <span className="absolute z-10 top-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 text-[9px] font-black uppercase tracking-wider"><ShieldAlert className="w-3 h-3" /> Blocked</span>
                    )}
                    {a.scanStatus === 'PENDING' && (
                      <span className="absolute z-10 top-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 text-[9px] font-black uppercase tracking-wider"><Loader2 className="w-3 h-3 animate-spin" /> Scanning</span>
                    )}
                    {!(isHqImage(a) && a.scanStatus !== 'QUARANTINED' && a.scanStatus !== 'PENDING') && <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{
                        background: isTelaVariant ? 'rgba(16,185,129,0.16)' : isOriginalVariant ? 'rgba(56,189,248,0.16)' : `${TEAL}18`,
                        color: isTelaVariant ? '#34d399' : isOriginalVariant ? '#38bdf8' : TEAL,
                      }}>
                        {isTelaVariant ? <Layers className="w-5 h-5" /> : isAnswerKeyVariant ? <KeyRound className="w-5 h-5" /> : assetIcon(a.kind)}
                      </div>
                      {a.assetVariant && (
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                          isTelaVariant
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : isOriginalVariant
                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                            : 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                        }`}>
                          {isTelaVariant ? `Interactive ${CANVAS_BRAND} document` : isOriginalVariant ? 'Original Document' : 'Answer Key'}
                        </span>
                      )}
                    </div>}
                    <div className="text-[13px] font-semibold line-clamp-2 leading-snug">{a.name}</div>
                    <div className="text-[11px] text-white/40 mt-1">{a.kind} · {humanFileSize(a.sizeBytes)}</div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-2">
                      {a.folder && (
                        <span className="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-[10px] text-white/70 font-semibold">
                          {isOrgEducationFolderName(a.folder, resolvedOrgName)
                            ? `🎓 ${orgEducationFolderName}`
                            : a.folder}
                        </span>
                      )}
                      {!isUserScope && a.documentClassFolder && (
                        <span className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/20 text-[9px] text-sky-200 font-semibold">
                          {a.documentClassFolder}
                        </span>
                      )}
                      {a.pairedAssetId && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-[9px] text-emerald-300 font-semibold">
                          ↔ Paired Copy
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Action bar for Tela Document Preview + Source Link + Trash */}
                  <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between gap-1.5">
                    {canEdit && !viewingShared && scope.kind !== 'business' && lessonFor(a) && (lessonFor(a)!.questions.length > 0 || isUserScope) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const u = lessonFor(a)!;
                          openLessonLibrary(isUserScope ? { mine: true, assignUnitIds: [u.id] } : { orgId: scope.id, orgName: scope.label, assignUnitIds: [u.id] });
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#34e0d0]/15 hover:bg-[#34e0d0]/25 border border-[#34e0d0]/35 text-[#34e0d0] text-[10px] font-black uppercase tracking-wider transition-colors"
                        title="Assign this lesson to a class and schedule it"
                      >
                        <BookOpen className="w-3.5 h-3.5" /> Assign to class
                      </button>
                    )}
                    {/* Send to a class, add to a product, start an article, download, trash: the ⋯ menu (also right-click). */}
                    {canPreviewAsTela && !isHqImage(a) ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTelaPreviewAsset(a);
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[10px] font-black uppercase tracking-wider transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" /> Preview as {CANVAS_BRAND} document
                      </button>
                    ) : <span />}
                    {a.sourceUrl && (
                      <a
                        href={a.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="p-1.5 rounded-lg bg-white/5 text-white/50 hover:text-white hover:bg-white/10 transition-colors"
                        title="Open Original Source Link"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button type="button" onClick={(e) => openMenu(a, e)}
                      className="p-1.5 rounded-lg bg-white/5 text-white/55 hover:text-white hover:bg-white/10 transition-colors"
                      title="More actions (or right-click the file)" aria-label={`More actions for ${a.name}`} aria-haspopup="menu">
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {detail && (
        <HqReviewPanel asset={detail} canEdit={canEdit && detail.scopeId !== undefined && !sharedWithMe.some(s => s.id === detail.id)} orgCopy={isOrgScope && sharedWithMe.some(s => s.id === detail.id)} proEnabled={proEnabled}
          onClose={() => setDetail(null)} onChanged={() => { load(); loadTrash(); }} />
      )}

      {menu && <HqActionMenu at={{ x: menu.x, y: menu.y }} title={menu.asset.name} items={menuItemsFor(menu.asset)} onClose={() => setMenu(null)} />}
      {addToProduct && seller && (
        <HqAddToProductSheet asset={addToProduct} seller={seller} onClose={() => setAddToProduct(null)} onDone={msg => { setAddToProduct(null); setNotice(msg); }} />
      )}
      {newListing && seller && (
        <React.Suspense fallback={null}>
          <ProductEditor who={{ sellerId: seller.sellerId, sellerName: seller.sellerName, sellerType: seller.sellerType, departments: seller.departments, defaultMinistryId: newListing.ministryId }}
            product={newListing} onClose={() => setNewListing(null)}
            onSaved={() => { setNewListing(null); setNotice('Product listing saved. Find it in the shop manager to set price and stock.'); }} />
        </React.Suspense>
      )}
      {working && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[395] flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#17141f] border border-white/12 text-xs text-white/80 shadow-xl">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF8C00]" /> {working}
        </div>
      )}
      {sendItems && (
        <div className="ce" style={{ display: 'contents' }}>
          <style>{ED_CSS}</style>
          <SendToClassSheet items={sendItems} orgId={scope.id} onClose={() => setSendItems(null)} onDone={msg => { setSendItems(null); setNotice(msg); }} />
        </div>
      )}
      {telaPreviewAsset && (
        <TelaDocumentPreviewModal
          isOpen={Boolean(telaPreviewAsset)}
          onClose={() => setTelaPreviewAsset(null)}
          {...resolveTelaPreviewProps(telaPreviewAsset)}
        />
      )}
    </div>
  );
};

export default ContentHQ;
