// Cited answer: numbered inline citations (hover = quote, click = open the passage), the confidence
// chip, what was removed, and the "what I did" trail.
import React from 'react';
import type { Answer, Cite, GroundingLane } from '../../services/grounding/types';

const CONFIDENCE = {
  high: { label: 'High confidence', color: 'var(--pj-success)' },
  medium: { label: 'Medium confidence', color: 'var(--pj-warning)' },
  low: { label: 'Low confidence', color: 'var(--pj-danger)' },
} as const;

const LANE_LABEL: Record<GroundingLane, string> = {
  desktop: 'This PC’s graphics card',
  browser: 'This browser',
  'plus-cloud': 'Plajah+ cloud',
  'no-model': 'Search only, no AI writing',
};

export function ConfidenceChip({ level }: { level: Answer['confidence'] }) {
  const c = CONFIDENCE[level];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-white/80">
      <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: c.color }} />
      {c.label}
    </span>
  );
}

export function ReceiptTrail({ answer }: { answer: Answer }) {
  return (
    <details className="mt-3 text-xs text-white/60">
      <summary className="cursor-pointer select-none py-1 hover:text-white/90">
        What I did · {LANE_LABEL[answer.lane]} · {(answer.ms / 1000).toFixed(1)} s · {answer.costUsd ? `$${answer.costUsd.toFixed(4)}` : 'no cost'}
      </summary>
      <ol className="mt-1 space-y-1 border-l border-white/10 pl-3">
        {answer.receipt.map((s, i) => (
          <li key={i}>
            <span className={s.kind === 'reject' ? 'text-white/45' : 'text-white/75'}>{s.label}</span>
            {s.detail ? <span className="text-white/40"> — {s.detail}</span> : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

export interface CitedAnswerProps {
  answer: Answer;
  titleOf: (sourceId: string) => string;
  onOpen: (cite: Cite) => void;
}

export default function CitedAnswer({ answer, titleOf, onOpen }: CitedAnswerProps) {
  // One number per distinct passage, in reading order.
  const numbers = new Map<string, number>();
  const numberOf = (c: Cite) => {
    const key = `${c.sourceId}:${c.start}:${c.end}`;
    if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
    return numbers.get(key)!;
  };

  if (!answer.claims.length) {
    return (
      <div data-testid="not-found">
        <p className="text-base font-semibold text-white">Not found in your sources.</p>
        <p className="mt-1 text-sm text-white/55">Nothing here answers that. Add a source that does, or ask it another way.</p>
        {answer.removed.length > 0 && <Removed answer={answer} />}
        <ReceiptTrail answer={answer} />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ConfidenceChip level={answer.confidence} />
        {answer.lane === 'no-model' && <span className="text-[11px] text-white/45">Quoted from your sources, word for word</span>}
      </div>

      {answer.conflicts?.length ? (
        <div role="note" className="mb-3 rounded-2xl border border-[color:var(--pj-warning)]/40 bg-[color:var(--pj-warning)]/10 p-3 text-sm text-white/85">
          <p className="font-semibold">Your sources disagree.</p>
          {answer.conflicts.map(c => <p key={c} className="mt-1 text-white/70">{c}</p>)}
        </div>
      ) : null}

      <ul className="space-y-3">
        {answer.claims.map((claim, i) => (
          <li key={i} className="text-[15px] leading-relaxed text-white/90">
            {claim.text}
            {claim.cites.map(c => {
              const n = numberOf(c);
              return (
                <button
                  key={n} type="button" onClick={() => onOpen(c)}
                  title={`${titleOf(c.sourceId)}\n“${c.quote}”`}
                  aria-label={`Open source ${n}: ${titleOf(c.sourceId)}`}
                  className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[image:var(--pj-grad-brand)] px-1.5 align-text-top text-[11px] font-bold text-white hover:brightness-125 focus-visible:outline-2 focus-visible:outline-white"
                >{n}</button>
              );
            })}
            {claim.verdict === 'partial' && (
              <span className="mt-0.5 block text-xs text-[color:var(--pj-warning)]">Check this one. {claim.reasons?.join(' ')}</span>
            )}
          </li>
        ))}
      </ul>

      {answer.notFound?.length ? (
        <p className="mt-3 text-sm text-white/55">Not found in your sources: {answer.notFound.join('; ')}</p>
      ) : null}
      {answer.removed.length > 0 && <Removed answer={answer} />}
      <ReceiptTrail answer={answer} />
    </div>
  );
}

function Removed({ answer }: { answer: Answer }) {
  return (
    <details className="mt-3 text-xs text-white/55">
      <summary className="cursor-pointer select-none py-1 hover:text-white/90">Unsupported removed ({answer.removed.length})</summary>
      <ul className="mt-1 space-y-1.5 border-l border-white/10 pl-3">
        {answer.removed.map((c, i) => (
          <li key={i}><span className="line-through decoration-white/30">{c.text}</span> <span className="text-white/40">{c.reasons?.join(' ')}</span></li>
        ))}
      </ul>
    </details>
  );
}
