import React, { useEffect, useState } from 'react';
import { CornerDownRight, Send, Trash2, MessageSquare } from 'lucide-react';
import type { BackstageComment } from '../../services/sanctuary/backstageTypes';
import {
  addSanctuaryPostComment,
  deleteSanctuaryPostComment,
  fetchSanctuaryPostComments,
} from '../../services/sanctuaryService';
import { auth } from '../../services/firebase';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

interface Props {
  postId: string;
  sanctuaryId: string;
  isOwner?: boolean;
  canComment: boolean;
  onCountChange?: (count: number) => void;
}

const BackstagePostComments: React.FC<Props> = ({
  postId,
  sanctuaryId,
  isOwner,
  canComment,
  onCountChange,
}) => {
  const [comments, setComments] = useState<BackstageComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<BackstageComment | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const uid = auth.currentUser?.uid;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchSanctuaryPostComments(postId)
      .then(list => {
        if (!alive) return;
        setComments(list);
        onCountChange?.(list.length);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [postId]);

  const submit = async () => {
    const text = draft.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const created = await addSanctuaryPostComment(postId, text, replyTo?.id);
      const next = [...comments, created];
      setComments(next);
      onCountChange?.(next.length);
      setDraft('');
      setReplyTo(null);
    } catch (err: any) {
      setError(err?.message || 'Could not post comment.');
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async (commentId: string) => {
    try {
      await deleteSanctuaryPostComment(postId, commentId);
      const next = comments.filter(c => c.id !== commentId && c.parentId !== commentId);
      setComments(next);
      onCountChange?.(next.length);
    } catch (err: any) {
      setError(err?.message || 'Could not delete comment.');
    }
  };

  const topLevel = comments.filter(c => !c.parentId);
  const repliesByParent = new Map<string, BackstageComment[]>();
  for (const c of comments) {
    if (c.parentId) {
      const arr = repliesByParent.get(c.parentId) || [];
      arr.push(c);
      repliesByParent.set(c.parentId, arr);
    }
  }

  const renderComment = (c: BackstageComment, isReply = false) => {
    const canDelete = Boolean(isOwner || (uid && c.authorId === uid));
    return (
      <div
        key={c.id}
        className={`flex items-start gap-3 ${isReply ? 'ml-8 pl-3 border-l' : ''}`}
        style={isReply ? { borderColor: BACKSTAGE_TOKENS.border } : undefined}
      >
        <img
          src={c.authorPhoto || `https://api.dicebear.com/7.x/avataaars/svg?seed=${c.authorId}`}
          alt={c.authorName}
          className="w-8 h-8 rounded-full object-cover shrink-0 mt-0.5"
          style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold" style={{ color: BACKSTAGE_TOKENS.text }}>
              {c.authorName}
            </span>
            {c.isCreator && (
              <span
                className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                style={{ background: 'var(--pj-magenta-soft)', color: BACKSTAGE_TOKENS.magenta }}
              >
                Creator
              </span>
            )}
            {!c.isCreator && c.tierName && (
              <span
                className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.muted }}
              >
                {c.tierName}
              </span>
            )}
            <span className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
              {new Date(c.timestamp).toLocaleDateString()}
            </span>
          </div>
          <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: BACKSTAGE_TOKENS.text2 }}>
            {c.content}
          </p>
          <div className="flex items-center gap-4 pt-0.5">
            {canComment && !isReply && (
              <button
                type="button"
                onClick={() => setReplyTo(c)}
                className="text-xs font-semibold inline-flex items-center gap-1 min-h-[32px]"
                style={{ color: BACKSTAGE_TOKENS.muted }}
              >
                <CornerDownRight size={12} /> Reply
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => remove(c.id)}
                className="text-xs font-medium inline-flex items-center gap-1 min-h-[32px]"
                style={{ color: BACKSTAGE_TOKENS.faint }}
              >
                <Trash2 size={12} /> Delete
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="pt-4 mt-4 border-t space-y-4" style={{ borderColor: BACKSTAGE_TOKENS.border }}>
      {loading ? (
        <p className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>Loading comments…</p>
      ) : topLevel.length === 0 ? (
        <div className="flex items-center gap-2 text-xs py-2" style={{ color: BACKSTAGE_TOKENS.faint }}>
          <MessageSquare size={14} />
          <span>No comments yet. Start the conversation.</span>
        </div>
      ) : (
        <div className="space-y-4">
          {topLevel.map(c => (
            <div key={c.id} className="space-y-3">
              {renderComment(c, false)}
              {(repliesByParent.get(c.id) || []).map(r => renderComment(r, true))}
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="text-xs font-medium" style={{ color: BACKSTAGE_TOKENS.danger }}>
          {error}
        </p>
      )}

      {canComment ? (
        <div className="space-y-2">
          {replyTo && (
            <div className="flex items-center justify-between text-xs px-3 py-1.5 rounded-full" style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.muted }}>
              <span>Replying to <strong>{replyTo.authorName}</strong></span>
              <button type="button" onClick={() => setReplyTo(null)} className="font-semibold underline">
                Cancel
              </button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={replyTo ? `Reply to ${replyTo.authorName}…` : 'Add a comment…'}
              className="flex-1 min-h-[44px] rounded-full px-4 text-sm outline-none"
              style={{
                background: BACKSTAGE_TOKENS.glass2,
                border: `1px solid ${BACKSTAGE_TOKENS.border}`,
                color: BACKSTAGE_TOKENS.text,
              }}
            />
            <button
              type="button"
              onClick={submit}
              disabled={!draft.trim() || submitting}
              aria-label="Send comment"
              className="min-w-[44px] min-h-[44px] rounded-full inline-flex items-center justify-center transition-opacity disabled:opacity-40"
              style={{
                background: BACKSTAGE_TOKENS.text,
                color: BACKSTAGE_TOKENS.bg,
              }}
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
          Join this Backstage to read and reply to comments.
        </p>
      )}
    </div>
  );
};

export default BackstagePostComments;
