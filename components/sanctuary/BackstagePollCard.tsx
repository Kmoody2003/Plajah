import React, { useState } from 'react';
import { BarChart3, Check } from 'lucide-react';
import type { BackstagePoll } from '../../services/sanctuary/backstageTypes';
import { applyPollVote, tallyPollResults } from '../../services/sanctuary/backstagePricing';
import { voteOnBackstagePoll } from '../../services/sanctuaryService';
import { auth } from '../../services/firebase';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

interface Props {
  postId: string;
  poll: BackstagePoll;
  canVote: boolean;
  isDemo?: boolean;
  onPollUpdated?: (updated: BackstagePoll) => void;
  onLockedVoteClick?: () => void;
}

const BackstagePollCard: React.FC<Props> = ({
  postId,
  poll,
  canVote,
  isDemo,
  onPollUpdated,
  onLockedVoteClick,
}) => {
  const [localPoll, setLocalPoll] = useState<BackstagePoll>(poll);
  const [voting, setVoting] = useState(false);
  const [error, setError] = useState('');
  const uid = auth.currentUser?.uid || (isDemo ? 'demo-viewer' : '');

  // Keep synced when upstream Firestore snapshot updates
  const currentPoll =
    Object.keys(poll.voterChoices || {}).length >= Object.keys(localPoll.voterChoices || {}).length
      ? poll
      : localPoll;

  const tally = tallyPollResults(currentPoll, uid);
  const showResults = Boolean(tally.viewerOptionId || tally.isClosed || tally.totalVotes > 0);

  const handleVote = async (optionId: string) => {
    if (tally.isClosed || voting) return;
    if (!canVote && !currentPoll.allowPublicVote) {
      onLockedVoteClick?.();
      return;
    }
    if (!uid) {
      setError('Sign in to vote in this poll.');
      return;
    }
    setError('');
    const optimistic = applyPollVote(currentPoll, uid, optionId);
    setLocalPoll(optimistic);
    onPollUpdated?.(optimistic);

    if (isDemo) return;
    setVoting(true);
    try {
      const serverPoll = await voteOnBackstagePoll(postId, optionId);
      setLocalPoll(serverPoll);
      onPollUpdated?.(serverPoll);
    } catch (err: any) {
      setLocalPoll(poll);
      setError(err?.message || 'Could not record vote.');
    } finally {
      setVoting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <BarChart3 size={13} style={{ color: BACKSTAGE_TOKENS.eyebrow }} />
          Poll · {currentPoll.allowPublicVote ? 'Open to everyone' : 'Members'}
          {tally.viewerOptionId ? ' · you voted' : ''}
          {tally.isClosed ? ' · closed' : ''}
        </span>
        <span className="tabular-nums">{tally.totalVotes.toLocaleString()} {tally.totalVotes === 1 ? 'vote' : 'votes'}</span>
      </div>

      {currentPoll.question && (
        <h4
          className="font-[family-name:var(--font-display)] font-semibold text-lg leading-snug"
          style={{ color: BACKSTAGE_TOKENS.text }}
        >
          {currentPoll.question}
        </h4>
      )}

      <div className="space-y-2">
        {tally.options.map(opt => (
          <button
            key={opt.id}
            type="button"
            disabled={voting || tally.isClosed}
            onClick={() => handleVote(opt.id)}
            className="w-full relative min-h-[44px] rounded-xl overflow-hidden text-left transition-all active:scale-[0.99] disabled:cursor-default"
            style={{
              background: BACKSTAGE_TOKENS.glass2,
              border: opt.isViewerChoice
                ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}`
                : `1px solid ${BACKSTAGE_TOKENS.border}`,
            }}
          >
            {showResults && (
              <div
                className="absolute inset-y-0 left-0 transition-all duration-500"
                style={{
                  width: `${opt.pct}%`,
                  background: opt.isViewerChoice
                    ? 'rgba(212, 0, 85, 0.28)'
                    : 'rgba(212, 0, 85, 0.14)',
                }}
              />
            )}
            <div className="relative min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 font-medium" style={{ color: BACKSTAGE_TOKENS.text }}>
                {opt.isViewerChoice && <Check size={14} style={{ color: BACKSTAGE_TOKENS.magenta }} />}
                <span>{opt.label}</span>
              </span>
              {showResults && (
                <span className="font-semibold tabular-nums shrink-0" style={{ color: BACKSTAGE_TOKENS.text }}>
                  {opt.pct}%
                </span>
              )}
            </div>
          </button>
        ))}
      </div>

      {error && (
        <p className="text-xs font-medium" style={{ color: BACKSTAGE_TOKENS.danger }}>
          {error}
        </p>
      )}
    </div>
  );
};

export default BackstagePollCard;
