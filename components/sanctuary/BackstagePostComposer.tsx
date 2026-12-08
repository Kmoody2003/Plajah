import React, { useRef, useState } from 'react';
import {
  FileText, ImagePlus, Video, Music, BarChart3, Link2, Globe, Lock, DollarSign,
  Send, Clock, Save, Plus, X, FolderPlus,
} from 'lucide-react';
import type { SanctuaryAccessType } from '../../types';
import type {
  BackstageCollection,
  BackstagePost,
  BackstagePostMediaKind,
  BackstageTier,
} from '../../services/sanctuary/backstageTypes';
import {
  createSanctuaryPost,
  saveBackstageCollections,
  uploadGatedSanctuaryFile,
} from '../../services/sanctuaryService';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

interface Props {
  sanctuaryId: string;
  tiers: BackstageTier[];
  collections: BackstageCollection[];
  onCollectionsChanged?: (next: BackstageCollection[]) => void;
  onPostCreated?: (post: BackstagePost) => void;
}

const KINDS: Array<{ id: BackstagePostMediaKind; label: string; icon: React.FC<{ size?: number }> }> = [
  { id: 'TEXT', label: 'Post', icon: FileText },
  { id: 'IMAGE', label: 'Image', icon: ImagePlus },
  { id: 'VIDEO', label: 'Video', icon: Video },
  { id: 'AUDIO', label: 'Audio', icon: Music },
  { id: 'POLL', label: 'Poll', icon: BarChart3 },
  { id: 'LINK', label: 'Link', icon: Link2 },
];

const BackstagePostComposer: React.FC<Props> = ({
  sanctuaryId,
  tiers,
  collections,
  onCollectionsChanged,
  onPostCreated,
}) => {
  const [kind, setKind] = useState<BackstagePostMediaKind>('TEXT');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [teaserText, setTeaserText] = useState('');
  const [accessType, setAccessType] = useState<SanctuaryAccessType>('TIER');
  const [requiredTierIds, setRequiredTierIds] = useState<string[]>([]);
  const [oneTimePrice, setOneTimePrice] = useState(3);
  const [collectionId, setCollectionId] = useState('');
  const [addingCollection, setAddingCollection] = useState(false);
  const [newCollectionTitle, setNewCollectionTitle] = useState('');

  // Media attachment
  const [media, setMedia] = useState<{ url: string; preview: string; type: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Poll fields
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [allowPublicVote, setAllowPublicVote] = useState(false);

  // Link fields
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');

  // Schedule
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduledLocal, setScheduledLocal] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');

  const paidTiers = tiers.filter(t => t.isActive !== false && !t.archived && (Number(t.price) || 0) > 0);

  const acceptForKind =
    kind === 'AUDIO' ? 'audio/*' : kind === 'VIDEO' ? 'video/*' : kind === 'IMAGE' ? 'image/*' : 'image/*,video/*,audio/*';

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setFeedback('');
    try {
      let uploadPayload = file;
      if (file.type.startsWith('image')) {
        try {
          const { compressSocialImage } = await import('../../services/socialImageOptimizer');
          const opt = await compressSocialImage(file);
          if (opt.file) uploadPayload = opt.file;
        } catch {
          /* keep original */
        }
      }
      const url = await uploadGatedSanctuaryFile(sanctuaryId, 'posts', uploadPayload, uploadPayload.name);
      const mediaType = file.type.startsWith('video')
        ? 'VIDEO'
        : file.type.startsWith('audio')
          ? 'AUDIO'
          : 'PHOTO';
      setMedia({ url, preview: URL.createObjectURL(uploadPayload), type: mediaType, name: file.name });
    } catch (err: any) {
      setFeedback(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleAddCollection = async () => {
    const clean = newCollectionTitle.trim();
    if (!clean) return;
    const item: BackstageCollection = {
      id: `col_${Date.now()}`,
      title: clean,
      createdAt: Date.now(),
    };
    const next = [...collections, item];
    try {
      await saveBackstageCollections(sanctuaryId, next);
      onCollectionsChanged?.(next);
      setCollectionId(item.id);
      setNewCollectionTitle('');
      setAddingCollection(false);
    } catch (err: any) {
      setFeedback(err?.message || 'Could not create collection.');
    }
  };

  const toggleTier = (tierId: string) => {
    setRequiredTierIds(prev => (prev.includes(tierId) ? prev.filter(id => id !== tierId) : [...prev, tierId]));
  };

  const submitPost = async (mode: 'PUBLISHED' | 'DRAFT' | 'SCHEDULED') => {
    const validPollOpts = pollOptions.map(s => s.trim()).filter(Boolean);
    const hasPoll = kind === 'POLL' && validPollOpts.length >= 2;
    const hasLink = kind === 'LINK' && linkUrl.trim().length > 0;
    if (!title.trim() && !body.trim() && !media && !hasPoll && !hasLink) {
      setFeedback('Add a title, message, media, poll, or link before saving.');
      return;
    }
    if (mode === 'SCHEDULED' && !scheduledLocal) {
      setShowSchedule(true);
      setFeedback('Choose a date and time to schedule this post.');
      return;
    }
    const scheduledAt = mode === 'SCHEDULED' ? new Date(scheduledLocal).getTime() : undefined;
    if (mode === 'SCHEDULED' && (!scheduledAt || Number.isNaN(scheduledAt))) {
      setFeedback('Enter a valid schedule date and time.');
      return;
    }

    setSubmitting(true);
    setFeedback('');
    try {
      const created = await createSanctuaryPost({
        sanctuaryId,
        title: title.trim() || undefined,
        content: body.trim(),
        teaserText: teaserText.trim() || undefined,
        mediaKind: kind,
        accessType,
        ...(accessType === 'TIER' ? { requiredTierIds } : {}),
        ...(accessType === 'ONE_TIME' ? { oneTimePrice: Math.max(1, Number(oneTimePrice) || 3) } : {}),
        ...(collectionId ? { collectionId } : {}),
        ...(media ? { attachments: [{ type: media.type, url: media.url, title: media.name }] } : {}),
        ...(hasPoll
          ? {
              poll: {
                question: pollQuestion.trim() || title.trim() || 'Vote below',
                options: validPollOpts.map((label, idx) => ({ id: `opt_${idx + 1}`, label, votes: 0 })),
                voterChoices: {},
                allowPublicVote,
              },
            }
          : {}),
        ...(hasLink ? { linkUrl: linkUrl.trim(), linkTitle: linkTitle.trim() || linkUrl.trim() } : {}),
        status: mode,
        ...(scheduledAt ? { scheduledAt } : {}),
      });
      if (created) onPostCreated?.(created);
      setTitle('');
      setBody('');
      setTeaserText('');
      setMedia(null);
      setPollQuestion('');
      setPollOptions(['', '']);
      setLinkUrl('');
      setLinkTitle('');
      setShowSchedule(false);
      setScheduledLocal('');
      setFeedback(
        mode === 'DRAFT'
          ? 'Saved to drafts.'
          : mode === 'SCHEDULED'
            ? 'Post scheduled.'
            : 'Published to Backstage.',
      );
    } catch (err: any) {
      setFeedback(err?.message || 'Could not save post.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="rounded-[24px] p-5 space-y-4"
      style={{
        background: BACKSTAGE_TOKENS.surface,
        border: `1px solid ${BACKSTAGE_TOKENS.border}`,
        boxShadow: BACKSTAGE_TOKENS.elev2,
      }}
    >
      {/* Kind switcher */}
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-1">
        {KINDS.map(({ id, label, icon: Icon }) => {
          const active = kind === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setKind(id)}
              className="min-h-[38px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all"
              style={
                active
                  ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                  : { background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.muted, border: `1px solid ${BACKSTAGE_TOKENS.border}` }
              }
            >
              <Icon size={14} /> {label}
            </button>
          );
        })}
      </div>

      {/* Title + body */}
      <div className="space-y-2.5">
        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Post title (e.g. Tracking strings for Northbound)"
          className="w-full min-h-[44px] px-4 rounded-xl text-base font-[family-name:var(--font-display)] font-semibold outline-none"
          style={{
            background: BACKSTAGE_TOKENS.glass1,
            border: `1px solid ${BACKSTAGE_TOKENS.border}`,
            color: BACKSTAGE_TOKENS.text,
          }}
        />
        <textarea
          value={body}
          onChange={e => setBody(e.target.value)}
          rows={3}
          placeholder="Write for your members — behind-the-scenes notes, story behind the track, or a direct update…"
          className="w-full p-3.5 rounded-xl text-sm leading-relaxed outline-none resize-y"
          style={{
            background: BACKSTAGE_TOKENS.glass1,
            border: `1px solid ${BACKSTAGE_TOKENS.border}`,
            color: BACKSTAGE_TOKENS.text,
          }}
        />
      </div>

      {/* Media upload area */}
      {(kind === 'IMAGE' || kind === 'VIDEO' || kind === 'AUDIO' || media) && (
        <div className="space-y-2">
          <input ref={fileRef} type="file" accept={acceptForKind} onChange={onFileSelected} className="hidden" />
          {media ? (
            <div
              className="relative rounded-2xl overflow-hidden p-3 flex items-center gap-3"
              style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
            >
              {media.type === 'PHOTO' && (
                <img src={media.preview} alt="" className="w-20 h-16 rounded-xl object-cover shrink-0" />
              )}
              {media.type === 'VIDEO' && (
                <video src={media.preview} className="w-24 h-16 rounded-xl object-cover shrink-0" muted />
              )}
              {media.type === 'AUDIO' && (
                <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0" style={{ background: BACKSTAGE_TOKENS.glass3 }}>
                  <Music size={18} style={{ color: BACKSTAGE_TOKENS.eyebrow }} />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate" style={{ color: BACKSTAGE_TOKENS.text }}>{media.name}</p>
                <p className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>Uploaded to gated storage</p>
              </div>
              <button
                type="button"
                onClick={() => setMedia(null)}
                aria-label="Remove attachment"
                className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                style={{ background: BACKSTAGE_TOKENS.glass3, color: BACKSTAGE_TOKENS.text }}
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="w-full min-h-[48px] rounded-2xl border-2 border-dashed text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              style={{ borderColor: BACKSTAGE_TOKENS.borderStrong, color: BACKSTAGE_TOKENS.muted }}
            >
              <ImagePlus size={16} />
              {uploading ? 'Uploading to gated vault…' : `Attach ${kind.toLowerCase()} file`}
            </button>
          )}
        </div>
      )}

      {/* Poll builder */}
      {kind === 'POLL' && (
        <div
          className="p-4 rounded-2xl space-y-2.5"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
        >
          <input
            value={pollQuestion}
            onChange={e => setPollQuestion(e.target.value)}
            placeholder="Poll question (e.g. Vinyl colour for the first pressing?)"
            className="w-full min-h-[42px] px-3.5 rounded-xl text-sm font-semibold outline-none"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
          />
          {pollOptions.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                value={opt}
                onChange={e => setPollOptions(prev => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                placeholder={`Option ${idx + 1}`}
                className="flex-1 min-h-[40px] px-3.5 rounded-xl text-sm outline-none"
                style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
              />
              {pollOptions.length > 2 && (
                <button
                  type="button"
                  onClick={() => setPollOptions(prev => prev.filter((_, i) => i !== idx))}
                  className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                  style={{ color: BACKSTAGE_TOKENS.faint }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {pollOptions.length < 6 && (
              <button
                type="button"
                onClick={() => setPollOptions(prev => [...prev, ''])}
                className="text-xs font-semibold inline-flex items-center gap-1 min-h-[34px] px-3 rounded-full"
                style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.text }}
              >
                <Plus size={13} /> Add option
              </button>
            )}
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: BACKSTAGE_TOKENS.muted }}>
              <input
                type="checkbox"
                checked={allowPublicVote}
                onChange={e => setAllowPublicVote(e.target.checked)}
                className="accent-[#D40055] w-4 h-4"
              />
              Open poll to non-members too
            </label>
          </div>
        </div>
      )}

      {/* Link builder */}
      {kind === 'LINK' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            value={linkUrl}
            onChange={e => setLinkUrl(e.target.value)}
            placeholder="https://… (stream, stems, tickets)"
            className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
            style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
          />
          <input
            value={linkTitle}
            onChange={e => setLinkTitle(e.target.value)}
            placeholder="Link button label (optional)"
            className="min-h-[42px] px-3.5 rounded-xl text-sm outline-none"
            style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
          />
        </div>
      )}

      {/* Non-member teaser line (for gated posts) */}
      {accessType !== 'FREE' && (
        <input
          value={teaserText}
          onChange={e => setTeaserText(e.target.value)}
          placeholder="Public teaser line for non-members (shown on the locked card)"
          className="w-full min-h-[40px] px-3.5 rounded-xl text-xs outline-none"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text2 }}
        />
      )}

      {/* Access + tier picker + collection row */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t" style={{ borderColor: BACKSTAGE_TOKENS.border }}>
        {([
          { id: 'FREE', label: 'Everyone', icon: Globe },
          { id: 'TIER', label: 'Members', icon: Lock },
          { id: 'ONE_TIME', label: 'À la carte', icon: DollarSign },
        ] as const).map(({ id, label, icon: Icon }) => {
          const active = accessType === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setAccessType(id)}
              className="min-h-[36px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
              style={
                active
                  ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                  : { background: 'transparent', border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
              }
            >
              <Icon size={12} /> {label}
            </button>
          );
        })}

        {accessType === 'ONE_TIME' && (
          <label
            className="inline-flex items-center gap-1 px-3 min-h-[36px] rounded-full text-xs"
            style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
          >
            <span>$</span>
            <input
              type="number"
              min={1}
              value={oneTimePrice}
              onChange={e => setOneTimePrice(Math.max(1, Number(e.target.value)))}
              className="w-12 bg-transparent outline-none font-semibold tabular-nums"
            />
          </label>
        )}

        {/* Collection picker */}
        <div className="ml-auto flex items-center gap-1.5">
          {addingCollection ? (
            <div className="flex items-center gap-1.5">
              <input
                value={newCollectionTitle}
                onChange={e => setNewCollectionTitle(e.target.value)}
                placeholder="Collection name"
                className="min-h-[36px] px-3 rounded-full text-xs outline-none w-36"
                style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
              />
              <button
                type="button"
                onClick={handleAddCollection}
                className="min-h-[36px] px-3 rounded-full text-xs font-semibold"
                style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => setAddingCollection(false)}
                className="min-h-[36px] px-2 text-xs"
                style={{ color: BACKSTAGE_TOKENS.faint }}
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <>
              <select
                value={collectionId}
                onChange={e => setCollectionId(e.target.value)}
                aria-label="Collection"
                className="min-h-[36px] px-3 rounded-full text-xs font-medium outline-none"
                style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
              >
                <option value="">No collection</option>
                {collections.map(c => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setAddingCollection(true)}
                title="New collection"
                className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center"
                style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
              >
                <FolderPlus size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tier subset selector when Members access chosen */}
      {accessType === 'TIER' && paidTiers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium mr-1" style={{ color: BACKSTAGE_TOKENS.faint }}>
            Who can see this:
          </span>
          <button
            type="button"
            onClick={() => setRequiredTierIds([])}
            className="min-h-[32px] px-3 rounded-full text-xs font-semibold"
            style={
              requiredTierIds.length === 0
                ? { background: BACKSTAGE_TOKENS.glass3, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }
                : { border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.faint }
            }
          >
            All members
          </button>
          {paidTiers.map(t => {
            const active = requiredTierIds.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTier(t.id)}
                className="min-h-[32px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5"
                style={
                  active
                    ? { background: BACKSTAGE_TOKENS.glass3, border: `1.5px solid ${t.color || BACKSTAGE_TOKENS.magenta}`, color: BACKSTAGE_TOKENS.text }
                    : { border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }
                }
              >
                <span className="w-2 h-2 rounded-full" style={{ background: t.color || BACKSTAGE_TOKENS.magenta }} />
                {t.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Optional schedule picker */}
      {showSchedule && (
        <div
          className="flex flex-wrap items-center gap-2 p-3 rounded-2xl"
          style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
        >
          <Clock size={15} style={{ color: BACKSTAGE_TOKENS.eyebrow }} />
          <span className="text-xs font-semibold" style={{ color: BACKSTAGE_TOKENS.text }}>Schedule release:</span>
          <input
            type="datetime-local"
            value={scheduledLocal}
            onChange={e => setScheduledLocal(e.target.value)}
            className="min-h-[38px] px-3 rounded-xl text-xs outline-none flex-1 min-w-[190px]"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
          />
        </div>
      )}

      {/* Action footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitPost('DRAFT')}
            className="min-h-[42px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
            style={{ background: 'transparent', border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
          >
            <Save size={13} /> Save draft
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => (showSchedule && scheduledLocal ? submitPost('SCHEDULED') : setShowSchedule(v => !v))}
            className="min-h-[42px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
            style={{
              background: showSchedule ? BACKSTAGE_TOKENS.glass3 : 'transparent',
              border: `1px solid ${showSchedule ? BACKSTAGE_TOKENS.borderStrong : BACKSTAGE_TOKENS.border}`,
              color: BACKSTAGE_TOKENS.text,
            }}
          >
            <Clock size={13} /> {showSchedule && scheduledLocal ? 'Confirm schedule' : 'Schedule'}
          </button>
        </div>

        <button
          type="button"
          data-keep-dark="true"
          disabled={submitting}
          onClick={() => submitPost('PUBLISHED')}
          className="min-h-[44px] px-6 rounded-full text-sm font-bold inline-flex items-center gap-2 disabled:opacity-45"
          style={{
            background: BACKSTAGE_TOKENS.gradBrand,
            color: '#FFFFFF',
            boxShadow: BACKSTAGE_TOKENS.glowBrand,
          }}
        >
          <Send size={14} /> {submitting ? 'Saving…' : 'Publish post'}
        </button>
      </div>

      {feedback && (
        <p className="text-xs font-medium" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
          {feedback}
        </p>
      )}
    </section>
  );
};

export default BackstagePostComposer;
