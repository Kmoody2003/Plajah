import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus, Download, Check, ArrowUp, ArrowDown, Archive, RotateCcw, Trash2, Edit3,
  Clock, FileEdit, FolderPlus, ShieldCheck, AlertCircle, ExternalLink, Presentation,
  CheckSquare, Square, ChevronDown, ChevronUp, X, Search,
} from 'lucide-react';
import type { PitchDeck, SanctuaryExclusiveContent, UserProfile } from '../../types';
import type {
  BackstageBenefitFulfillmentMap,
  BackstageCollection,
  BackstageMembership,
  BackstagePayoutStatus,
  BackstagePost,
  BackstageSanctuary,
  BackstageTier,
} from '../../services/sanctuary/backstageTypes';
import {
  archiveSanctuaryTier,
  createOrUpdateSanctuary,
  deleteExclusiveContent,
  deleteSanctuaryPost,
  deleteSanctuaryTier,
  fetchAllCreatorMembers,
  listenToCreatorTiers,
  listenToExclusiveContent,
  listenToSanctuaryPosts,
  publishExclusiveContent,
  reorderSanctuaryTiers,
  saveBackstageCollections,
  saveSanctuaryTier,
  toggleMemberBenefitFulfillment,
  updateSanctuaryPost,
  updateSanctuaryTier,
} from '../../services/sanctuaryService';
import {
  calculateBackstageSplit,
  computeBackstageMetrics,
  formatMembersCsv,
  formatWholeOrExactUsd,
  getSeatAvailability,
} from '../../services/sanctuary/backstagePricing';
import { connectStripe } from '../../services/stripeService';
import { auth } from '../../services/firebase';
import { generateSanctuaryDeck } from '../../services/pitchDeckTemplates';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';
import BackstagePostComposer from './BackstagePostComposer';

type StudioTab = 'OVERVIEW' | 'POSTS' | 'SCHEDULED' | 'COLLECTIONS' | 'MEMBERS' | 'TIERS' | 'SHOP' | 'PAYOUTS';

const TIER_DOT_COLORS = ['#83B2A4', '#D40055', '#FF8C00', '#6B0099', '#3B82F6', '#06D6A0', '#EC4899', '#64748B'];

interface Props {
  creatorId: string;
  creatorProfile?: UserProfile;
  sanctuary: BackstageSanctuary | null;
  payoutStatus: BackstagePayoutStatus;
  onViewAsMember: () => void;
  onCreatePitchDeck?: (deck: PitchDeck) => void;
}

const BackstageCreatorDashboard: React.FC<Props> = ({
  creatorId,
  creatorProfile,
  sanctuary,
  payoutStatus,
  onViewAsMember,
  onCreatePitchDeck,
}) => {
  const [tab, setTab] = useState<StudioTab>('OVERVIEW');
  const [tiers, setTiers] = useState<BackstageTier[]>([]);
  const [members, setMembers] = useState<BackstageMembership[]>([]);
  const [posts, setPosts] = useState<BackstagePost[]>([]);
  const [content, setContent] = useState<SanctuaryExclusiveContent[]>([]);
  const [fulfillments, setFulfillments] = useState<BackstageBenefitFulfillmentMap>(
    sanctuary?.benefitFulfillments || {},
  );
  const [collections, setCollections] = useState<BackstageCollection[]>(sanctuary?.collections || []);
  const [busyConnect, setBusyConnect] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');

  // Members filters
  const [memberSearch, setMemberSearch] = useState('');
  const [memberTierFilter, setMemberTierFilter] = useState('ALL');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ANNUAL' | 'CANCELLING' | 'PAUSED'>('ALL');
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);

  // Tier editor state
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [tierForm, setTierForm] = useState({
    name: '',
    description: '',
    price: 15,
    annualPrice: '' as string,
    limitedSeats: '' as string,
    welcomeNote: '',
    freeTrialDays: 0,
    color: '#D40055',
    iconEmoji: '✨',
    benefits: [''],
    hasPrivateChat: true,
    hasMemberBadge: true,
  });
  const [savingTier, setSavingTier] = useState(false);

  // Free tier editor
  const [freeTierEnabled, setFreeTierEnabled] = useState(sanctuary?.freeTierEnabled !== false);
  const [freePerksText, setFreePerksText] = useState(
    (sanctuary?.freeTierPerks || ['Public posts', 'Vote in open polls', 'Event announcements']).join('\n'),
  );
  const [freeWelcomeNote, setFreeWelcomeNote] = useState(sanctuary?.freeTierWelcomeNote || '');

  // Collection form
  const [newColTitle, setNewColTitle] = useState('');
  const [newColDesc, setNewColDesc] = useState('');

  // Shop / Vault item form
  const [shopDiscount, setShopDiscount] = useState(sanctuary?.memberShopDiscountPct || 0);
  const [showDropForm, setShowDropForm] = useState(false);
  const [dropForm, setDropForm] = useState({
    title: '',
    description: '',
    type: 'AUDIO' as SanctuaryExclusiveContent['type'],
    contentUrl: '',
    thumbnailUrl: '',
    accessType: 'TIER' as 'FREE' | 'TIER' | 'ONE_TIME',
    oneTimePrice: 5,
    requiredTierIds: [] as string[],
  });

  useEffect(() => listenToCreatorTiers(creatorId, setTiers), [creatorId]);
  useEffect(() => listenToSanctuaryPosts(creatorId, setPosts), [creatorId]);
  useEffect(() => listenToExclusiveContent(creatorId, setContent), [creatorId]);
  useEffect(() => {
    fetchAllCreatorMembers(creatorId).then(setMembers).catch(() => {});
  }, [creatorId]);
  useEffect(() => {
    setFulfillments(sanctuary?.benefitFulfillments || {});
    setCollections(sanctuary?.collections || []);
    setFreeTierEnabled(sanctuary?.freeTierEnabled !== false);
    setShopDiscount(sanctuary?.memberShopDiscountPct || 0);
  }, [sanctuary]);

  // Seed quick-edit form with first active tier when available and not creating new
  useEffect(() => {
    if (editingTierId === null && tiers.length > 0 && !tierForm.name) {
      loadTierIntoForm(tiers[0]);
    }
  }, [tiers.length]);

  const loadTierIntoForm = (t: BackstageTier) => {
    setEditingTierId(t.id);
    setTierForm({
      name: t.name || '',
      description: t.description || '',
      price: Number(t.price) || 0,
      annualPrice: t.annualPrice ? String(t.annualPrice) : '',
      limitedSeats: t.limitedSeats ? String(t.limitedSeats) : '',
      welcomeNote: t.welcomeNote || '',
      freeTrialDays: Number(t.freeTrialDays) || 0,
      color: t.color || '#D40055',
      iconEmoji: t.iconEmoji || '✨',
      benefits: t.benefits?.length ? [...t.benefits] : [''],
      hasPrivateChat: Boolean(t.hasPrivateChat),
      hasMemberBadge: Boolean(t.hasMemberBadge),
    });
  };

  const resetTierFormForCreate = () => {
    setEditingTierId('__new__');
    setTierForm({
      name: '',
      description: '',
      price: 15,
      annualPrice: '',
      limitedSeats: '',
      welcomeNote: '',
      freeTrialDays: 0,
      color: TIER_DOT_COLORS[tiers.length % TIER_DOT_COLORS.length],
      iconEmoji: '✨',
      benefits: ['Members-only feed', 'Early drops'],
      hasPrivateChat: true,
      hasMemberBadge: true,
    });
  };

  const metrics = useMemo(
    () => computeBackstageMetrics(tiers, members, payoutStatus.hasPlajahPlus),
    [tiers, members, payoutStatus.hasPlajahPlus],
  );

  const scheduledPosts = useMemo(
    () => posts.filter(p => p.status === 'SCHEDULED' && (p.scheduledAt || 0) > Date.now()).sort((a, b) => (a.scheduledAt || 0) - (b.scheduledAt || 0)),
    [posts],
  );
  const draftPosts = useMemo(() => posts.filter(p => p.status === 'DRAFT'), [posts]);
  const publishedPosts = useMemo(() => posts.filter(p => !p.status || p.status === 'PUBLISHED'), [posts]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter(m => {
      if (memberTierFilter !== 'ALL' && m.tierId !== memberTierFilter) return false;
      if (memberStatusFilter === 'ACTIVE' && m.status !== 'ACTIVE') return false;
      if (memberStatusFilter === 'ANNUAL' && m.billingCycle !== 'ANNUAL') return false;
      if (memberStatusFilter === 'CANCELLING' && !m.cancelAtPeriodEnd) return false;
      if (memberStatusFilter === 'PAUSED' && m.status !== 'PAUSED') return false;
      if (q && !(m.memberName || '').toLowerCase().includes(q) && !(m.tierName || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [members, memberSearch, memberTierFilter, memberStatusFilter]);

  const handleSaveTier = async () => {
    if (!tierForm.name.trim()) return;
    setSavingTier(true);
    setStatusNotice('');
    try {
      const parsedAnnual = tierForm.annualPrice.trim() ? Number(tierForm.annualPrice) : undefined;
      const parsedSeats = tierForm.limitedSeats.trim() ? Math.max(0, Math.floor(Number(tierForm.limitedSeats))) : undefined;
      const cleanBenefits = tierForm.benefits.map(b => b.trim()).filter(Boolean);
      const payload = {
        name: tierForm.name.trim(),
        description: tierForm.description.trim(),
        price: Math.max(0, Number(tierForm.price) || 0),
        annualPrice: parsedAnnual && parsedAnnual > 0 ? parsedAnnual : undefined,
        limitedSeats: parsedSeats && parsedSeats > 0 ? parsedSeats : undefined,
        welcomeNote: tierForm.welcomeNote.trim() || undefined,
        freeTrialDays: tierForm.freeTrialDays > 0 ? tierForm.freeTrialDays : undefined,
        color: tierForm.color,
        iconEmoji: tierForm.iconEmoji || '✨',
        benefits: cleanBenefits,
        hasPrivateChat: tierForm.hasPrivateChat,
        hasMemberBadge: tierForm.hasMemberBadge,
        isFreeTier: (Number(tierForm.price) || 0) === 0,
      };
      if (editingTierId && editingTierId !== '__new__') {
        await updateSanctuaryTier(editingTierId, payload);
        setStatusNotice(`Saved "${payload.name}".`);
      } else {
        const newId = await saveSanctuaryTier({
          ...payload,
          creatorId,
          isActive: true,
          sortOrder: tiers.length,
        });
        setEditingTierId(newId);
        setStatusNotice(`Created tier "${payload.name}".`);
      }
    } catch (err: any) {
      setStatusNotice(err?.message || 'Could not save tier.');
    } finally {
      setSavingTier(false);
    }
  };

  const handleMoveTier = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= tiers.length) return;
    const next = [...tiers];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setTiers(next);
    await reorderSanctuaryTiers(next.map(t => t.id)).catch(() => {});
  };

  const handleSaveFreeTierSettings = async () => {
    const perks = freePerksText.split('\n').map(s => s.trim()).filter(Boolean);
    await createOrUpdateSanctuary({
      ownerId: creatorId,
      freeTierEnabled,
      freeTierPerks: perks,
      freeTierWelcomeNote: freeWelcomeNote.trim() || undefined,
    });
    setStatusNotice('Saved free tier settings.');
  };

  const handleExportCsv = () => {
    const csv = formatMembersCsv(filteredMembers, tiers, fulfillments);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backstage-members-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleFulfillment = async (memberId: string, benefit: string) => {
    const current = Boolean(fulfillments[memberId]?.[benefit]);
    const next = await toggleMemberBenefitFulfillment(creatorId, memberId, benefit, !current, fulfillments);
    setFulfillments(next);
  };

  const handleAddCollection = async () => {
    if (!newColTitle.trim()) return;
    const next: BackstageCollection[] = [
      ...collections,
      { id: `col_${Date.now()}`, title: newColTitle.trim(), description: newColDesc.trim() || undefined, createdAt: Date.now() },
    ];
    await saveBackstageCollections(creatorId, next);
    setCollections(next);
    setNewColTitle('');
    setNewColDesc('');
    setStatusNotice('Collection created.');
  };

  const handleDeleteCollection = async (colId: string) => {
    const next = collections.filter(c => c.id !== colId);
    await saveBackstageCollections(creatorId, next);
    setCollections(next);
  };

  const handleConnectStripe = async () => {
    setBusyConnect(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Sign in required');
      await connectStripe({ userIdToken: token });
    } catch (err: any) {
      setStatusNotice(err?.message || 'Could not start Stripe Connect onboarding.');
      setBusyConnect(false);
    }
  };

  const handlePublishDrop = async () => {
    if (!dropForm.title.trim()) return;
    await publishExclusiveContent({
      creatorId,
      sanctuaryId: creatorId,
      title: dropForm.title.trim(),
      description: dropForm.description.trim() || undefined,
      type: dropForm.type,
      contentUrl: dropForm.contentUrl.trim() || undefined,
      thumbnailUrl: dropForm.thumbnailUrl.trim() || undefined,
      accessType: dropForm.accessType,
      oneTimePrice: dropForm.accessType === 'ONE_TIME' ? Math.max(1, Number(dropForm.oneTimePrice) || 5) : undefined,
      requiredTierIds: dropForm.requiredTierIds,
      isPublicPreview: dropForm.accessType === 'FREE',
    });
    setDropForm({
      title: '', description: '', type: 'AUDIO', contentUrl: '', thumbnailUrl: '',
      accessType: 'TIER', oneTimePrice: 5, requiredTierIds: [],
    });
    setShowDropForm(false);
    setStatusNotice('Published to Shop & Vault.');
  };

  const navList: Array<{ id: StudioTab; label: string; count?: string }> = [
    { id: 'OVERVIEW', label: 'Overview' },
    { id: 'POSTS', label: 'Posts', count: String(publishedPosts.length) },
    { id: 'SCHEDULED', label: 'Scheduled', count: String(scheduledPosts.length + draftPosts.length) },
    { id: 'COLLECTIONS', label: 'Collections', count: String(collections.length) },
    { id: 'MEMBERS', label: 'Members', count: String(metrics.totalActiveMembers) },
    { id: 'TIERS', label: 'Tiers', count: String(tiers.filter(t => !t.archived).length) },
    { id: 'SHOP', label: 'Shop & Vault', count: String(content.length) },
    { id: 'PAYOUTS', label: 'Payouts' },
  ];

  const maxBarGross = Math.max(1, ...metrics.monthlySeries.map(b => b.grossDollars));
  const formSplit = tierForm.price > 0
    ? calculateBackstageSplit(tierForm.price, payoutStatus.hasPlajahPlus, 'You')
    : null;

  const renderTierEditorCard = (compact = false) => (
    <section
      aria-label="Edit tier"
      className={`rounded-[24px] p-5 sm:p-6 space-y-4 ${compact ? 'w-full lg:w-[340px] shrink-0' : 'w-full'}`}
      style={{
        background: BACKSTAGE_TOKENS.surface,
        border: `1px solid ${BACKSTAGE_TOKENS.border}`,
        boxShadow: BACKSTAGE_TOKENS.elev2,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg">
          {editingTierId === '__new__' ? 'New tier' : 'Edit tier'}
        </h3>
        <button
          type="button"
          onClick={resetTierFormForCreate}
          className="text-xs font-semibold px-3 py-1.5 rounded-full inline-flex items-center gap-1"
          style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.text }}
        >
          <Plus size={12} /> New
        </button>
      </div>

      {/* Color dot presets */}
      <div className="flex items-center gap-2 flex-wrap">
        {TIER_DOT_COLORS.map(col => (
          <button
            key={col}
            type="button"
            onClick={() => setTierForm(f => ({ ...f, color: col }))}
            aria-label={`Color ${col}`}
            className="w-6 h-6 rounded-full transition-transform"
            style={{
              background: col,
              transform: tierForm.color === col ? 'scale(1.2)' : 'scale(1)',
              boxShadow: tierForm.color === col ? `0 0 0 2px ${BACKSTAGE_TOKENS.bg}, 0 0 0 4px ${col}` : 'none',
            }}
          />
        ))}
      </div>

      <label className="block space-y-1.5 text-xs font-semibold" style={{ color: BACKSTAGE_TOKENS.faint }}>
        <span>Name</span>
        <input
          value={tierForm.name}
          onChange={e => setTierForm(f => ({ ...f, name: e.target.value }))}
          placeholder="Studio Pass"
          className="w-full min-h-[42px] px-3.5 rounded-xl text-sm font-medium outline-none"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
        />
      </label>

      <label className="block space-y-1.5 text-xs font-semibold" style={{ color: BACKSTAGE_TOKENS.faint }}>
        <span>Description</span>
        <input
          value={tierForm.description}
          onChange={e => setTierForm(f => ({ ...f, description: e.target.value }))}
          placeholder="Everything in Inner Circle plus BTS video…"
          className="w-full min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5 text-xs font-semibold" style={{ color: BACKSTAGE_TOKENS.faint }}>
          <span>Monthly ($)</span>
          <input
            type="number"
            min={0}
            value={tierForm.price}
            onChange={e => setTierForm(f => ({ ...f, price: Math.max(0, Number(e.target.value)) }))}
            className="w-full min-h-[42px] px-3.5 rounded-xl text-sm font-medium outline-none tabular-nums"
            style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
          />
        </label>
        <label className="block space-y-1.5 text-xs font-semibold" style={{ color: BACKSTAGE_TOKENS.faint }}>
          <span>Yearly ($ exact, optional)</span>
          <input
            type="number"
            min={0}
            value={tierForm.annualPrice}
            onChange={e => setTierForm(f => ({ ...f, annualPrice: e.target.value }))}
            placeholder="None"
            className="w-full min-h-[42px] px-3.5 rounded-xl text-sm font-medium outline-none tabular-nums"
            style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
          />
        </label>
      </div>

      {/* Benefits */}
      <div className="space-y-2">
        <span className="text-xs font-semibold block" style={{ color: BACKSTAGE_TOKENS.faint }}>Benefits</span>
        {tierForm.benefits.map((b, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <input
              value={b}
              onChange={e => setTierForm(f => ({ ...f, benefits: f.benefits.map((v, idx) => (idx === i ? e.target.value : v)) }))}
              placeholder={`Benefit ${i + 1}`}
              className="flex-1 min-h-[38px] px-3 rounded-xl text-xs outline-none"
              style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
            />
            <button
              type="button"
              onClick={() => setTierForm(f => ({ ...f, benefits: f.benefits.filter((_, idx) => idx !== i) }))}
              className="min-w-[34px] min-h-[34px] rounded-full inline-flex items-center justify-center"
              style={{ color: BACKSTAGE_TOKENS.faint }}
            >
              <X size={13} />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setTierForm(f => ({ ...f, benefits: [...f.benefits, ''] }))}
          className="text-xs font-semibold px-3 py-1.5 rounded-full border border-dashed inline-flex items-center gap-1"
          style={{ borderColor: BACKSTAGE_TOKENS.borderStrong, color: BACKSTAGE_TOKENS.muted }}
        >
          <Plus size={12} /> Add benefit
        </button>
      </div>

      {/* Welcome note */}
      <label className="block space-y-1.5 text-xs font-semibold" style={{ color: BACKSTAGE_TOKENS.faint }}>
        <span>Per-tier welcome note (supports {'{first name}'})</span>
        <textarea
          rows={3}
          value={tierForm.welcomeNote}
          onChange={e => setTierForm(f => ({ ...f, welcomeNote: e.target.value }))}
          placeholder="{first name}, you're in the room now. Start with the Golden Hour sessions…"
          className="w-full p-3 rounded-xl text-xs leading-relaxed outline-none resize-none"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
        />
      </label>

      {/* Seat limit + 7-day trial + Private chat */}
      <div className="space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span style={{ color: BACKSTAGE_TOKENS.muted }}>Seat limit (empty = unlimited)</span>
          <input
            type="number"
            min={0}
            value={tierForm.limitedSeats}
            onChange={e => setTierForm(f => ({ ...f, limitedSeats: e.target.value }))}
            placeholder="None"
            className="w-24 min-h-[36px] px-3 rounded-xl text-right text-xs font-semibold outline-none tabular-nums"
            style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
          />
        </div>

        <label className="flex items-center justify-between cursor-pointer">
          <span style={{ color: BACKSTAGE_TOKENS.muted }}>7-day free trial for new members</span>
          <input
            type="checkbox"
            checked={tierForm.freeTrialDays === 7}
            onChange={e => setTierForm(f => ({ ...f, freeTrialDays: e.target.checked ? 7 : 0 }))}
            className="accent-[#D40055] w-4 h-4"
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer">
          <span style={{ color: BACKSTAGE_TOKENS.muted }}>Private tier chat room</span>
          <input
            type="checkbox"
            checked={tierForm.hasPrivateChat}
            onChange={e => setTierForm(f => ({ ...f, hasPrivateChat: e.target.checked }))}
            className="accent-[#D40055] w-4 h-4"
          />
        </label>
      </div>

      {formSplit && (
        <p className="text-xs leading-relaxed p-3 rounded-xl" style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.muted }}>
          {formSplit.summaryLine}
        </p>
      )}

      <button
        type="button"
        disabled={savingTier || !tierForm.name.trim()}
        onClick={handleSaveTier}
        className="w-full min-h-[44px] rounded-full text-sm font-bold disabled:opacity-40"
        style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
      >
        {savingTier ? 'Saving…' : editingTierId === '__new__' ? 'Create tier' : 'Save tier'}
      </button>

      <p className="text-[11px] leading-relaxed m-0" style={{ color: BACKSTAGE_TOKENS.faint }}>
        Price changes apply to new members. Yearly billing only appears when you set an exact annual price.
      </p>
    </section>
  );

  return (
    <div className="flex flex-col lg:flex-row gap-0 min-h-[75vh]" style={{ color: BACKSTAGE_TOKENS.text }}>
      {/* Desktop sidebar + mobile horizontal pill rail */}
      <nav
        aria-label="Creator studio"
        className="lg:w-[232px] shrink-0 lg:border-r p-4 lg:p-5 flex lg:flex-col gap-1.5 overflow-x-auto scrollbar-hide border-b lg:border-b-0"
        style={{ borderColor: BACKSTAGE_TOKENS.border }}
      >
        <div className="hidden lg:block px-3 pb-4">
          <div className="font-[family-name:var(--font-display)] font-extrabold text-lg">Plajah</div>
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] mt-0.5" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
            Backstage studio
          </div>
        </div>
        {navList.map(item => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="shrink-0 min-h-[42px] px-4 rounded-full text-sm flex items-center justify-between gap-2 transition-all"
              style={{
                fontWeight: active ? 600 : 500,
                background: active ? BACKSTAGE_TOKENS.glass3 : 'transparent',
                color: active ? BACKSTAGE_TOKENS.text : BACKSTAGE_TOKENS.muted,
              }}
            >
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="text-xs tabular-nums" style={{ color: BACKSTAGE_TOKENS.faint }}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Main studio body */}
      <div className="flex-1 min-w-0 p-4 sm:p-7 lg:p-8 space-y-6">
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-[family-name:var(--font-display)] font-bold text-2xl sm:text-3xl tracking-tight">
              {navList.find(n => n.id === tab)?.label || 'Overview'}
            </h1>
            <p className="text-sm mt-0.5" style={{ color: BACKSTAGE_TOKENS.faint }}>
              {payoutStatus.payoutsEnabled
                ? `Direct-to-creator Stripe Connect active · ${payoutStatus.feePct}% Plajah fee`
                : 'Finish Stripe Connect onboarding to accept paid tiers'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onCreatePitchDeck && (
              <button
                type="button"
                onClick={() => {
                  const profile = creatorProfile ?? ({
                    uid: creatorId, displayName: sanctuary?.ownerName || 'Creator', photoURL: '', email: '',
                    followerCount: 0, followingCount: 0, storageLimit: 0,
                    storageUsage: { total: 0, audio: 0, video: 0, photos: 0 },
                  } as UserProfile);
                  onCreatePitchDeck(generateSanctuaryDeck(profile, tiers));
                }}
                className="min-h-[44px] px-4 rounded-full text-sm font-semibold inline-flex items-center gap-1.5"
                style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
              >
                <Presentation size={15} /> Pitch deck
              </button>
            )}
            <button
              type="button"
              onClick={onViewAsMember}
              className="min-h-[44px] px-4 rounded-full text-sm font-semibold"
              style={{ border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
            >
              View as member
            </button>
            <button
              type="button"
              data-keep-dark="true"
              onClick={() => setTab('POSTS')}
              className="min-h-[44px] px-5 rounded-full text-sm font-bold text-white"
              style={{ background: BACKSTAGE_TOKENS.gradBrand, boxShadow: BACKSTAGE_TOKENS.glowBrand }}
            >
              New post
            </button>
          </div>
        </div>

        {statusNotice && (
          <div
            className="px-4 py-3 rounded-2xl text-sm flex items-center justify-between gap-2"
            style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}` }}
          >
            <span>{statusNotice}</span>
            <button type="button" onClick={() => setStatusNotice('')} className="text-xs font-semibold">Dismiss</button>
          </div>
        )}

        {/* ── OVERVIEW TAB ───────────────────────────────────────────────────── */}
        {tab === 'OVERVIEW' && (
          <div className="space-y-6">
            {/* 4 KPI cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[
                {
                  label: 'Paying members',
                  value: metrics.payingMembers.toLocaleString(),
                  note: `+${metrics.newThisMonth} this month${metrics.freeMembers ? ` · ${metrics.freeMembers} free` : ''}`,
                  noteColor: BACKSTAGE_TOKENS.success,
                },
                {
                  label: 'Monthly gross',
                  value: formatWholeOrExactUsd(metrics.monthlyGrossDollars),
                  note: `from ${tiers.filter(t => !t.archived && t.price > 0).length} paid tiers`,
                  noteColor: BACKSTAGE_TOKENS.faint,
                },
                {
                  label: 'You keep',
                  value: formatWholeOrExactUsd(metrics.monthlyCreatorKeepDollars),
                  note: payoutStatus.hasPlajahPlus ? '0% Plajah fee (Plajah+) + est. card' : 'after 5% fee + est. card costs',
                  noteColor: BACKSTAGE_TOKENS.faint,
                },
                {
                  label: 'Cancelling',
                  value: String(metrics.cancellingCount),
                  note: `end of period · ${metrics.churnRatePct}%`,
                  noteColor: metrics.cancellingCount > 0 ? BACKSTAGE_TOKENS.warning : BACKSTAGE_TOKENS.faint,
                },
              ].map(k => (
                <section
                  key={k.label}
                  className="p-4 sm:p-5 rounded-[20px] flex flex-col gap-1.5"
                  style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
                >
                  <span className="text-xs font-medium" style={{ color: BACKSTAGE_TOKENS.faint }}>{k.label}</span>
                  <span className="font-[family-name:var(--font-display)] font-bold text-2xl sm:text-[28px] tabular-nums">
                    {k.value}
                  </span>
                  <span className="text-xs" style={{ color: k.noteColor }}>{k.note}</span>
                </section>
              ))}
            </div>

            {/* Income chart + Tier breakdown */}
            <div className="flex flex-col lg:flex-row gap-4 items-stretch">
              <section
                className="flex-1 min-w-0 p-5 sm:p-6 rounded-[24px] flex flex-col gap-4"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-[family-name:var(--font-display)] font-semibold text-lg">Monthly income</h2>
                  <div className="flex items-center gap-4 text-xs" style={{ color: BACKSTAGE_TOKENS.muted }}>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: BACKSTAGE_TOKENS.magenta }} /> You keep
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: BACKSTAGE_TOKENS.borderStrong }} /> Fees
                    </span>
                  </div>
                </div>
                <div className="flex items-end gap-3 sm:gap-5 h-44 border-b pb-0.5" style={{ borderColor: BACKSTAGE_TOKENS.border }}>
                  {metrics.monthlySeries.map(b => {
                    const keepH = Math.max(b.creatorKeepDollars > 0 ? 12 : 4, Math.round((b.creatorKeepDollars / maxBarGross) * 145));
                    const feeH = b.feesDollars > 0 ? Math.max(4, Math.round((b.feesDollars / maxBarGross) * 145)) : 0;
                    return (
                      <div key={b.monthLabel} className="flex-1 flex flex-col justify-end h-full" title={`${b.monthLabel}: $${b.grossDollars.toFixed(2)} gross`}>
                        {feeH > 0 && (
                          <div className="rounded-t-md" style={{ height: `${feeH}px`, background: BACKSTAGE_TOKENS.borderStrong }} />
                        )}
                        <div
                          className={feeH === 0 ? 'rounded-t-md' : ''}
                          style={{ height: `${keepH}px`, background: b.grossDollars > 0 ? BACKSTAGE_TOKENS.magenta : BACKSTAGE_TOKENS.glass2 }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-3 sm:gap-5 text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                  {metrics.monthlySeries.map(b => (
                    <span key={b.monthLabel} className="flex-1 text-center">{b.monthLabel}</span>
                  ))}
                </div>
              </section>

              <section
                className="w-full lg:w-[320px] shrink-0 p-5 sm:p-6 rounded-[24px] flex flex-col gap-4"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
              >
                <h2 className="font-[family-name:var(--font-display)] font-semibold text-lg">By tier</h2>
                {metrics.tierBreakdown.length === 0 ? (
                  <p className="text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>Create paid tiers to see revenue breakdown.</p>
                ) : (
                  metrics.tierBreakdown.map(tb => (
                    <div key={tb.tierId} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2 truncate">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: tb.color }} />
                          <span className="truncate">{tb.name}</span>
                        </span>
                        <span className="font-semibold tabular-nums">{formatWholeOrExactUsd(tb.monthlyGrossDollars)}</span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: BACKSTAGE_TOKENS.glass2 }}>
                        <div className="h-full rounded-full" style={{ width: `${Math.max(tb.sharePct, tb.activeCount > 0 ? 6 : 0)}%`, background: tb.color }} />
                      </div>
                      <span className="text-xs block" style={{ color: BACKSTAGE_TOKENS.faint }}>
                        {tb.limitedSeats ? `${tb.activeCount} of ${tb.limitedSeats} seats` : `${tb.activeCount} members`} · {formatWholeOrExactUsd(tb.price)}
                      </span>
                    </div>
                  ))
                )}

                <div
                  className="mt-auto p-3.5 rounded-2xl text-xs leading-relaxed space-y-2"
                  style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.muted }}
                >
                  {payoutStatus.payoutsEnabled ? (
                    <div className="flex items-start gap-2">
                      <ShieldCheck size={16} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.success }} />
                      <span>Every charge settles directly in your Stripe account. Plajah never holds your money.</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start gap-2">
                        <AlertCircle size={16} className="shrink-0 mt-0.5" style={{ color: BACKSTAGE_TOKENS.warning }} />
                        <span>Connect Stripe to enable direct-to-creator paid subscriptions.</span>
                      </div>
                      <button
                        type="button"
                        disabled={busyConnect}
                        onClick={handleConnectStripe}
                        className="w-full min-h-[38px] rounded-full text-xs font-bold"
                        style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
                      >
                        {busyConnect ? 'Opening Stripe…' : 'Set up Stripe Connect'}
                      </button>
                    </>
                  )}
                </div>
              </section>
            </div>

            {/* Members preview + Quick Edit Tier */}
            <div className="flex flex-col lg:flex-row gap-4 items-start">
              <section
                className="flex-1 min-w-0 w-full rounded-[24px] overflow-hidden"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
                  <h2 className="font-[family-name:var(--font-display)] font-semibold text-lg">Recent members</h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTab('MEMBERS')}
                      className="min-h-[34px] px-3.5 rounded-full text-xs font-semibold"
                      style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
                    >
                      All members
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="min-h-[34px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
                      style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
                    >
                      <Download size={12} /> Export CSV
                    </button>
                  </div>
                </div>
                {members.length === 0 ? (
                  <div className="p-10 text-center border-t text-sm" style={{ borderColor: BACKSTAGE_TOKENS.border, color: BACKSTAGE_TOKENS.faint }}>
                    No members yet. Share your Backstage link to welcome your first supporters.
                  </div>
                ) : (
                  <div className="divide-y" style={{ borderColor: BACKSTAGE_TOKENS.border }}>
                    {members.slice(0, 6).map(m => (
                      <div key={m.id} className="grid grid-cols-12 items-center gap-2 px-5 py-3 text-sm">
                        <div className="col-span-5 flex items-center gap-2.5 min-w-0">
                          <img
                            src={m.memberPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.memberId}`}
                            alt=""
                            className="w-8 h-8 rounded-full object-cover shrink-0"
                          />
                          <span className="truncate font-medium">{m.memberName || 'Member'}</span>
                        </div>
                        <div className="col-span-3 truncate text-xs" style={{ color: BACKSTAGE_TOKENS.muted }}>
                          {m.tierName}
                        </div>
                        <div className="col-span-4 text-right text-xs font-semibold">
                          <span
                            style={{
                              color:
                                m.status === 'PAUSED'
                                  ? BACKSTAGE_TOKENS.danger
                                  : m.cancelAtPeriodEnd
                                    ? BACKSTAGE_TOKENS.warning
                                    : BACKSTAGE_TOKENS.success,
                            }}
                          >
                            {m.status === 'PAUSED'
                              ? 'Retrying card'
                              : m.cancelAtPeriodEnd
                                ? 'Cancelling'
                                : m.billingCycle === 'ANNUAL'
                                  ? 'Active · yearly'
                                  : 'Active'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {renderTierEditorCard(true)}
            </div>

            {/* Scheduled posts strip */}
            {scheduledPosts.length > 0 && (
              <section
                className="p-4 sm:px-6 rounded-[20px] flex flex-wrap items-center gap-3"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
              >
                <span className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                  Scheduled
                </span>
                <span className="flex-1 text-sm" style={{ color: BACKSTAGE_TOKENS.muted }}>
                  {scheduledPosts.slice(0, 2).map((p, idx) => (
                    <React.Fragment key={p.id}>
                      {idx > 0 && ' — '}
                      <strong style={{ color: BACKSTAGE_TOKENS.text }}>{p.title || 'Untitled post'}</strong>
                      {' · '}
                      {new Date(p.scheduledAt!).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </React.Fragment>
                  ))}
                </span>
                <button type="button" onClick={() => setTab('SCHEDULED')} className="text-sm font-semibold underline">
                  Manage queue
                </button>
              </section>
            )}
          </div>
        )}

        {/* ── MEMBERS TAB (Filters + CSV + Benefit Fulfillment Checklist) ──── */}
        {tab === 'MEMBERS' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className="flex items-center gap-2 px-3.5 min-h-[42px] rounded-full flex-1 min-w-[200px]"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
              >
                <Search size={15} style={{ color: BACKSTAGE_TOKENS.faint }} />
                <input
                  value={memberSearch}
                  onChange={e => setMemberSearch(e.target.value)}
                  placeholder="Search members by name or tier…"
                  className="bg-transparent text-sm outline-none flex-1"
                  style={{ color: BACKSTAGE_TOKENS.text }}
                />
              </div>

              <select
                value={memberTierFilter}
                onChange={e => setMemberTierFilter(e.target.value)}
                aria-label="Filter by tier"
                className="min-h-[42px] px-4 rounded-full text-xs font-semibold outline-none"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
              >
                <option value="ALL">All tiers</option>
                {tiers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>

              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[42px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
                style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
              >
                <Download size={14} /> Export CSV ({filteredMembers.length})
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {([
                { id: 'ALL', label: 'All' },
                { id: 'ACTIVE', label: 'Active' },
                { id: 'ANNUAL', label: 'Yearly' },
                { id: 'CANCELLING', label: 'Cancelling' },
                { id: 'PAUSED', label: 'Past due' },
              ] as const).map(st => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setMemberStatusFilter(st.id)}
                  className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold"
                  style={
                    memberStatusFilter === st.id
                      ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                      : { border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
                  }
                >
                  {st.label}
                </button>
              ))}
            </div>

            <section
              className="rounded-[24px] overflow-hidden"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
            >
              {filteredMembers.length === 0 ? (
                <div className="p-12 text-center text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>
                  No members match the selected filter.
                </div>
              ) : (
                <div className="divide-y" style={{ borderColor: BACKSTAGE_TOKENS.border }}>
                  {filteredMembers.map(m => {
                    const tier = tiers.find(t => t.id === m.tierId);
                    const benefits = (tier?.benefits || []).filter(b => b.trim());
                    const memberChecks = fulfillments[m.memberId] || {};
                    const doneCount = benefits.filter(b => memberChecks[b]).length;
                    const expanded = expandedMemberId === m.id;
                    return (
                      <div key={m.id} className="p-4 sm:px-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={m.memberPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.memberId}`}
                              alt=""
                              className="w-10 h-10 rounded-full object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold truncate">{m.memberName || 'Member'}</div>
                              <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                                {m.tierName} · {m.billingCycle === 'ANNUAL' ? 'Yearly' : 'Monthly'} · Since{' '}
                                {m.startedAt ? new Date(m.startedAt).toLocaleDateString() : '—'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3">
                            <span
                              className="text-xs font-semibold px-2.5 py-1 rounded-full"
                              style={{
                                background:
                                  m.status === 'PAUSED'
                                    ? 'var(--pj-danger-soft)'
                                    : m.cancelAtPeriodEnd
                                      ? 'var(--pj-warning-soft)'
                                      : 'var(--pj-success-soft)',
                                color:
                                  m.status === 'PAUSED'
                                    ? BACKSTAGE_TOKENS.danger
                                    : m.cancelAtPeriodEnd
                                      ? BACKSTAGE_TOKENS.warning
                                      : BACKSTAGE_TOKENS.success,
                              }}
                            >
                              {m.status === 'PAUSED'
                                ? 'Payment retrying'
                                : m.cancelAtPeriodEnd
                                  ? `Cancels ${m.renewsAt ? new Date(m.renewsAt).toLocaleDateString() : 'soon'}`
                                  : m.status}
                            </span>

                            {benefits.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedMemberId(expanded ? null : m.id)}
                                className="min-h-[36px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
                                style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.text }}
                              >
                                <span>Perks {doneCount}/{benefits.length}</span>
                                {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                              </button>
                            )}
                          </div>
                        </div>

                        {expanded && benefits.length > 0 && (
                          <div
                            className="p-3.5 rounded-2xl space-y-2"
                            style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                          >
                            <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                              Benefit fulfillment checklist
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {benefits.map(b => {
                                const checked = Boolean(memberChecks[b]);
                                return (
                                  <button
                                    key={b}
                                    type="button"
                                    onClick={() => handleToggleFulfillment(m.memberId, b)}
                                    className="text-left flex items-center gap-2.5 p-2 rounded-xl text-xs transition-colors"
                                    style={{ background: BACKSTAGE_TOKENS.surface, color: BACKSTAGE_TOKENS.text }}
                                  >
                                    {checked ? (
                                      <CheckSquare size={16} style={{ color: BACKSTAGE_TOKENS.success }} className="shrink-0" />
                                    ) : (
                                      <Square size={16} style={{ color: BACKSTAGE_TOKENS.faint }} className="shrink-0" />
                                    )}
                                    <span className={checked ? 'line-through opacity-70' : ''}>{b}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ── TIERS TAB (Reorder, Archive vs Delete, Free Tier, Full Editor) ── */}
        {tab === 'TIERS' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
              {/* First-class Free Tier card */}
              <section
                className="p-5 rounded-[24px] space-y-3"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-[0.14em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
                      Free tier ($0)
                    </span>
                    <h3 className="font-[family-name:var(--font-display)] font-semibold text-base mt-0.5">
                      Let visitors join free before upgrading
                    </h3>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={freeTierEnabled}
                      onChange={e => setFreeTierEnabled(e.target.checked)}
                      className="accent-[#D40055] w-4 h-4"
                    />
                    {freeTierEnabled ? 'Enabled' : 'Off'}
                  </label>
                </div>

                {freeTierEnabled && (
                  <div className="space-y-2.5 pt-1">
                    <textarea
                      rows={3}
                      value={freePerksText}
                      onChange={e => setFreePerksText(e.target.value)}
                      placeholder="One perk per line"
                      className="w-full p-3 rounded-xl text-xs outline-none resize-none"
                      style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                    />
                    <input
                      value={freeWelcomeNote}
                      onChange={e => setFreeWelcomeNote(e.target.value)}
                      placeholder="Free tier welcome note (optional, supports {first name})"
                      className="w-full min-h-[40px] px-3 rounded-xl text-xs outline-none"
                      style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveFreeTierSettings}
                  className="min-h-[38px] px-4 rounded-full text-xs font-semibold"
                  style={{ border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
                >
                  Save free tier
                </button>
              </section>

              {/* Tier list with reorder, edit, archive, delete */}
              <div className="flex items-center justify-between">
                <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg">Your tiers</h3>
                <button
                  type="button"
                  onClick={resetTierFormForCreate}
                  className="min-h-[38px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
                  style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
                >
                  <Plus size={14} /> Add tier
                </button>
              </div>

              {tiers.length === 0 ? (
                <div
                  className="p-10 text-center rounded-[24px] text-sm"
                  style={{ background: BACKSTAGE_TOKENS.surface, border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.faint }}
                >
                  No paid tiers yet. Create your first tier on the right.
                </div>
              ) : (
                tiers.map((t, idx) => {
                  const seats = getSeatAvailability(t);
                  const active = editingTierId === t.id;
                  return (
                    <div
                      key={t.id}
                      className="p-4 rounded-[20px] flex flex-wrap items-center justify-between gap-3"
                      style={{
                        background: BACKSTAGE_TOKENS.surface,
                        border: active ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}` : `1px solid ${BACKSTAGE_TOKENS.border}`,
                        opacity: t.archived ? 0.6 : 1,
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ background: t.color || BACKSTAGE_TOKENS.magenta }} />
                        <div className="min-w-0">
                          <div className="font-semibold text-sm flex items-center gap-2">
                            <span className="truncate">{t.name}</span>
                            {t.archived && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ background: BACKSTAGE_TOKENS.glass3, color: BACKSTAGE_TOKENS.faint }}>
                                Archived
                              </span>
                            )}
                          </div>
                          <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                            {t.price > 0 ? `$${t.price}/mo` : 'Free'}
                            {t.annualPrice ? ` · $${t.annualPrice}/yr` : ''}
                            {' · '}
                            {seats.limited ? `${t.memberCount}/${t.limitedSeats} seats` : `${t.memberCount} members`}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveTier(idx, -1)}
                          aria-label="Move tier up"
                          className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center disabled:opacity-30"
                          style={{ color: BACKSTAGE_TOKENS.muted }}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === tiers.length - 1}
                          onClick={() => handleMoveTier(idx, 1)}
                          aria-label="Move tier down"
                          className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center disabled:opacity-30"
                          style={{ color: BACKSTAGE_TOKENS.muted }}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => loadTierIntoForm(t)}
                          aria-label="Edit tier"
                          className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                          style={{ color: BACKSTAGE_TOKENS.text }}
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => archiveSanctuaryTier(t.id, !t.archived)}
                          title={t.archived ? 'Restore tier' : 'Archive tier (keeps existing members)'}
                          className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                          style={{ color: BACKSTAGE_TOKENS.warning }}
                        >
                          {t.archived ? <RotateCcw size={14} /> : <Archive size={14} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (t.memberCount > 0 && !window.confirm('This tier has members. Archive instead, or delete anyway?')) return;
                            deleteSanctuaryTier(t.id);
                          }}
                          aria-label="Delete tier"
                          className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                          style={{ color: BACKSTAGE_TOKENS.danger }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="lg:col-span-5">{renderTierEditorCard(false)}</div>
          </div>
        )}

        {/* ── POSTS TAB ──────────────────────────────────────────────────────── */}
        {tab === 'POSTS' && (
          <div className="space-y-5">
            <BackstagePostComposer
              sanctuaryId={creatorId}
              tiers={tiers}
              collections={collections}
              onCollectionsChanged={setCollections}
            />

            <div className="space-y-3">
              <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg">Published posts ({publishedPosts.length})</h3>
              {publishedPosts.map(p => (
                <div
                  key={p.id}
                  className="p-4 rounded-2xl flex items-center justify-between gap-3"
                  style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{p.title || p.content.slice(0, 60) || 'Untitled post'}</div>
                    <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                      {p.accessType} · {new Date(p.timestamp).toLocaleDateString()} · {p.likes?.length || 0} likes · {p.commentCount || 0} comments
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSanctuaryPost(p.id)}
                    className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                    style={{ color: BACKSTAGE_TOKENS.faint }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── SCHEDULED & DRAFTS TAB ─────────────────────────────────────────── */}
        {tab === 'SCHEDULED' && (
          <div className="space-y-6">
            <section className="space-y-3">
              <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg flex items-center gap-2">
                <Clock size={16} style={{ color: BACKSTAGE_TOKENS.eyebrow }} /> Scheduled ({scheduledPosts.length})
              </h3>
              {scheduledPosts.length === 0 ? (
                <p className="text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>No scheduled posts in the queue.</p>
              ) : (
                scheduledPosts.map(p => (
                  <div
                    key={p.id}
                    className="p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3"
                    style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                  >
                    <div>
                      <div className="font-semibold text-sm">{p.title || p.content.slice(0, 60) || 'Untitled'}</div>
                      <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                        Goes live {new Date(p.scheduledAt!).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateSanctuaryPost(p.id, { status: 'PUBLISHED', scheduledAt: undefined, timestamp: Date.now() })}
                        className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold"
                        style={{ background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }}
                      >
                        Publish now
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSanctuaryPost(p.id)}
                        className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                        style={{ color: BACKSTAGE_TOKENS.faint }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="space-y-3">
              <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg flex items-center gap-2">
                <FileEdit size={16} style={{ color: BACKSTAGE_TOKENS.warning }} /> Drafts ({draftPosts.length})
              </h3>
              {draftPosts.length === 0 ? (
                <p className="text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>No saved drafts.</p>
              ) : (
                draftPosts.map(p => (
                  <div
                    key={p.id}
                    className="p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3"
                    style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                  >
                    <div>
                      <div className="font-semibold text-sm">{p.title || p.content.slice(0, 60) || 'Untitled draft'}</div>
                      <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                        Saved {new Date(p.timestamp).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateSanctuaryPost(p.id, { status: 'PUBLISHED', timestamp: Date.now() })}
                        className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold"
                        style={{ background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }}
                      >
                        Publish
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSanctuaryPost(p.id)}
                        className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                        style={{ color: BACKSTAGE_TOKENS.faint }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {/* ── COLLECTIONS TAB ────────────────────────────────────────────────── */}
        {tab === 'COLLECTIONS' && (
          <div className="space-y-5">
            <div
              className="p-5 rounded-[24px] space-y-3"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
            >
              <h3 className="font-[family-name:var(--font-display)] font-semibold text-base flex items-center gap-2">
                <FolderPlus size={16} style={{ color: BACKSTAGE_TOKENS.eyebrow }} /> Create collection
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  value={newColTitle}
                  onChange={e => setNewColTitle(e.target.value)}
                  placeholder="Collection title (e.g. The Golden Hour sessions)"
                  className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
                  style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                />
                <input
                  value={newColDesc}
                  onChange={e => setNewColDesc(e.target.value)}
                  placeholder="Short description (optional)"
                  className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
                  style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                />
              </div>
              <button
                type="button"
                disabled={!newColTitle.trim()}
                onClick={handleAddCollection}
                className="min-h-[42px] px-5 rounded-full text-sm font-bold disabled:opacity-40"
                style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
              >
                Add collection
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {collections.map(c => {
                const count = posts.filter(p => p.collectionId === c.id).length;
                return (
                  <div
                    key={c.id}
                    className="p-5 rounded-[20px] flex items-start justify-between gap-3"
                    style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                  >
                    <div>
                      <div className="font-[family-name:var(--font-display)] font-semibold text-base">{c.title}</div>
                      {c.description && <p className="text-xs mt-1" style={{ color: BACKSTAGE_TOKENS.muted }}>{c.description}</p>}
                      <p className="text-xs mt-2" style={{ color: BACKSTAGE_TOKENS.faint }}>{count} {count === 1 ? 'post' : 'posts'}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteCollection(c.id)}
                      className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                      style={{ color: BACKSTAGE_TOKENS.faint }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── SHOP & VAULT TAB ───────────────────────────────────────────────── */}
        {tab === 'SHOP' && (
          <div className="space-y-5">
            <div
              className="p-5 rounded-[24px] flex flex-wrap items-center justify-between gap-3"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
            >
              <div>
                <h3 className="font-[family-name:var(--font-display)] font-semibold text-base">Member Shop Discount</h3>
                <p className="text-xs mt-0.5" style={{ color: BACKSTAGE_TOKENS.muted }}>
                  Reward active members with an automatic discount on digital drops & unlocks.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={shopDiscount}
                  onChange={e => setShopDiscount(Math.max(0, Math.min(50, Number(e.target.value))))}
                  className="w-20 min-h-[40px] px-3 rounded-xl text-sm font-semibold text-center outline-none tabular-nums"
                  style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                />
                <span className="text-sm font-semibold">%</span>
                <button
                  type="button"
                  onClick={async () => {
                    await createOrUpdateSanctuary({ ownerId: creatorId, memberShopDiscountPct: shopDiscount });
                    setStatusNotice('Saved member shop discount.');
                  }}
                  className="min-h-[40px] px-4 rounded-full text-xs font-semibold"
                  style={{ border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
                >
                  Save
                </button>
              </div>
            </div>

            {showDropForm ? (
              <div
                className="p-5 rounded-[24px] space-y-3"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
              >
                <h3 className="font-[family-name:var(--font-display)] font-semibold text-base">Add digital download / drop</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={dropForm.title}
                    onChange={e => setDropForm(f => ({ ...f, title: e.target.value }))}
                    placeholder="Item title"
                    className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
                    style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                  />
                  <select
                    value={dropForm.type}
                    onChange={e => setDropForm(f => ({ ...f, type: e.target.value as SanctuaryExclusiveContent['type'] }))}
                    className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
                    style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                  >
                    {(['AUDIO', 'VIDEO', 'DOWNLOAD', 'BTS', 'REMIX', 'BOOK', 'POST'] as const).map(k => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                </div>
                <input
                  value={dropForm.description}
                  onChange={e => setDropForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="Description"
                  className="w-full min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
                  style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={dropForm.contentUrl}
                    onChange={e => setDropForm(f => ({ ...f, contentUrl: e.target.value }))}
                    placeholder="File / stream URL"
                    className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
                    style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                  />
                  <input
                    value={dropForm.thumbnailUrl}
                    onChange={e => setDropForm(f => ({ ...f, thumbnailUrl: e.target.value }))}
                    placeholder="Cover image URL (optional)"
                    className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
                    style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(['TIER', 'ONE_TIME', 'FREE'] as const).map(a => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setDropForm(f => ({ ...f, accessType: a }))}
                      className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold"
                      style={
                        dropForm.accessType === a
                          ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                          : { border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
                      }
                    >
                      {a === 'TIER' ? 'Included in membership' : a === 'ONE_TIME' ? 'Sell à la carte ($)' : 'Free preview'}
                    </button>
                  ))}
                  {dropForm.accessType === 'ONE_TIME' && (
                    <input
                      type="number"
                      min={1}
                      value={dropForm.oneTimePrice}
                      onChange={e => setDropForm(f => ({ ...f, oneTimePrice: Math.max(1, Number(e.target.value)) }))}
                      className="w-20 min-h-[36px] px-3 rounded-full text-xs font-semibold outline-none tabular-nums"
                      style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
                    />
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDropForm(false)}
                    className="min-h-[42px] px-4 rounded-full text-sm font-semibold"
                    style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handlePublishDrop}
                    disabled={!dropForm.title.trim()}
                    className="min-h-[42px] px-6 rounded-full text-sm font-bold disabled:opacity-40"
                    style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
                  >
                    Publish item
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowDropForm(true)}
                className="w-full min-h-[48px] rounded-full border-2 border-dashed text-sm font-semibold inline-flex items-center justify-center gap-2"
                style={{ borderColor: BACKSTAGE_TOKENS.borderStrong, color: BACKSTAGE_TOKENS.text }}
              >
                <Plus size={16} /> Add digital drop to Shop & Vault
              </button>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {content.map(item => (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl flex items-center justify-between gap-3"
                  style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{item.title}</div>
                    <div className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                      {item.type} · {item.accessType === 'ONE_TIME' ? `$${item.oneTimePrice} once` : item.accessType || 'TIER'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteExclusiveContent(item.id)}
                    className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                    style={{ color: BACKSTAGE_TOKENS.faint }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── PAYOUTS TAB ────────────────────────────────────────────────────── */}
        {tab === 'PAYOUTS' && (
          <div className="space-y-5">
            <section
              className="p-6 rounded-[24px] space-y-4"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {payoutStatus.payoutsEnabled ? (
                    <ShieldCheck size={28} style={{ color: BACKSTAGE_TOKENS.success }} />
                  ) : (
                    <AlertCircle size={28} style={{ color: BACKSTAGE_TOKENS.warning }} />
                  )}
                  <div>
                    <h3 className="font-[family-name:var(--font-display)] font-semibold text-xl">
                      {payoutStatus.payoutsEnabled ? 'Stripe Connect Active' : 'Stripe Connect Needed'}
                    </h3>
                    <p className="text-sm" style={{ color: BACKSTAGE_TOKENS.muted }}>
                      {payoutStatus.payoutsEnabled
                        ? 'Subscriptions settle straight to your connected Stripe account. Plajah never holds your revenue.'
                        : 'Complete Stripe Connect setup so paid memberships settle directly into your bank account.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyConnect}
                  onClick={handleConnectStripe}
                  className="min-h-[44px] px-5 rounded-full text-sm font-semibold inline-flex items-center gap-2"
                  style={{ border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }}
                >
                  <span>{busyConnect ? 'Opening Stripe…' : payoutStatus.payoutsEnabled ? 'Manage Stripe account' : 'Connect Stripe'}</span>
                  <ExternalLink size={14} />
                </button>
              </div>

              <div className="p-4 rounded-2xl text-sm" style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.text2 }}>
                <Check size={15} className="inline mr-1.5" style={{ color: BACKSTAGE_TOKENS.success }} />
                {payoutStatus.hasPlajahPlus
                  ? 'Plajah+ active: 0% Plajah fee on all Backstage subscriptions (only Stripe card processing applies).'
                  : 'Standard Backstage fee: 5% Plajah fee + Stripe card processing (~2.9% + $0.30). Upgrade to Plajah+ for 0% Plajah fee.'}
              </div>
            </section>

            {/* Transparent per-tier split breakdown */}
            <section
              className="p-6 rounded-[24px] space-y-3"
              style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
            >
              <h3 className="font-[family-name:var(--font-display)] font-semibold text-lg">Per-tier direct payout math</h3>
              <div className="space-y-2">
                {tiers.filter(t => !t.archived && t.price > 0).map(t => {
                  const sp = calculateBackstageSplit(t.price, payoutStatus.hasPlajahPlus, 'You');
                  return (
                    <div
                      key={t.id}
                      className="p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-sm"
                      style={{ background: BACKSTAGE_TOKENS.glass1 }}
                    >
                      <span className="font-semibold">{t.name}</span>
                      <span className="text-xs" style={{ color: BACKSTAGE_TOKENS.muted }}>{sp.summaryLine}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export default BackstageCreatorDashboard;
