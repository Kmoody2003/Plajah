import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Target, Users, Clock, Check, Heart, Zap } from 'lucide-react';
import { Sanctuary, SanctuaryCampaignKind } from '../../types';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;

const KIND_COPY: Record<SanctuaryCampaignKind, {
  eyebrow: string; verb: string; backers: string; icon: typeof Heart;
}> = {
  DONATION: { eyebrow: 'Fundraiser · paid out as you give', verb: 'Donate', backers: 'supporters', icon: Heart },
  PROJECT: { eyebrow: 'Project · paid out as you back it', verb: 'Back', backers: 'backers', icon: Zap },
};

const SanctuaryCampaignBanner: React.FC<{
  sanctuary: Sanctuary;
  isOwner?: boolean;
  onContribute: (amount: number) => Promise<void>;
  onSave: (patch: Partial<Sanctuary>) => Promise<void>;
}> = ({ sanctuary, isOwner, onContribute, onSave }) => {
  const c = sanctuary.campaign;
  const [busy, setBusy] = useState(false);
  const [thanked, setThanked] = useState(false);
  const [editing, setEditing] = useState(false);
  const [expandedPledge, setExpandedPledge] = useState(false);
  const [form, setForm] = useState<{ title: string; goalAmount: number; story: string; kind: SanctuaryCampaignKind }>({
    title: '',
    goalAmount: 1000,
    story: '',
    kind: 'PROJECT',
  });

  const contribute = async (amount: number) => {
    setBusy(true);
    try {
      await onContribute(amount);
      setThanked(true);
      setTimeout(() => setThanked(false), 3000);
    } finally {
      setBusy(false);
    }
  };

  if (!c?.isActive) {
    if (!isOwner) return null;
    if (!editing) {
      return (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="w-full min-h-[48px] flex items-center justify-center gap-2 px-5 rounded-full text-sm font-semibold transition-all"
          style={{
            color: BACKSTAGE_TOKENS.text,
            background: BACKSTAGE_TOKENS.surface,
            border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}`,
          }}
        >
          <Target size={15} style={{ color: BACKSTAGE_TOKENS.eyebrow }} /> Start a fundraiser or project
        </button>
      );
    }
    const kinds: Array<{ k: SanctuaryCampaignKind; label: string; hint: string }> = [
      { k: 'PROJECT', label: 'Back a project', hint: 'Fund a specific release or milestone' },
      { k: 'DONATION', label: 'Personal cause', hint: 'Direct gifts & support' },
    ];
    return (
      <div
        className="rounded-[24px] p-6 space-y-4"
        style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
      >
        <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
          New campaign
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {kinds.map(({ k, label, hint }) => {
            const active = form.kind === k;
            const Icon = KIND_COPY[k].icon;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setForm({ ...form, kind: k })}
                className="flex flex-col items-start gap-1 px-4 py-3 rounded-2xl text-left transition-all"
                style={{
                  background: active ? BACKSTAGE_TOKENS.glass2 : 'transparent',
                  border: active ? `1.5px solid ${BACKSTAGE_TOKENS.magenta}` : `1px solid ${BACKSTAGE_TOKENS.border}`,
                }}
              >
                <span className="flex items-center gap-1.5 text-sm font-semibold" style={{ color: BACKSTAGE_TOKENS.text }}>
                  <Icon size={14} style={{ color: active ? BACKSTAGE_TOKENS.eyebrow : BACKSTAGE_TOKENS.faint }} /> {label}
                </span>
                <span className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>{hint}</span>
              </button>
            );
          })}
        </div>

        <input
          value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })}
          placeholder={form.kind === 'DONATION' ? 'Fundraiser title' : 'Project title (e.g. Fund the debut album)'}
          className="w-full min-h-[44px] rounded-xl px-3.5 text-sm outline-none"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
        />
        <textarea
          value={form.story}
          onChange={e => setForm({ ...form, story: e.target.value })}
          placeholder="What are you raising for?"
          rows={2}
          className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none resize-none"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
        />
        <div
          className="flex items-center gap-2 min-h-[44px] rounded-xl px-3.5"
          style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
        >
          <span className="text-sm" style={{ color: BACKSTAGE_TOKENS.faint }}>$</span>
          <input
            type="number"
            min={1}
            value={form.goalAmount}
            onChange={e => setForm({ ...form, goalAmount: Number(e.target.value) })}
            className="w-full bg-transparent text-sm outline-none tabular-nums"
            style={{ color: BACKSTAGE_TOKENS.text }}
          />
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: BACKSTAGE_TOKENS.faint }}>goal</span>
        </div>

        <p className="text-xs leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
          Money settles directly to your Stripe account immediately as people back you — never held in escrow.
        </p>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="min-h-[44px] px-5 rounded-full text-sm font-semibold"
            style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!form.title.trim() || form.goalAmount < 1}
            onClick={async () => {
              await onSave({
                campaign: {
                  isActive: true,
                  kind: form.kind,
                  title: form.title.trim(),
                  story: form.story.trim(),
                  goalAmount: form.goalAmount,
                  raisedAmount: 0,
                  backerCount: 0,
                },
              });
              setEditing(false);
            }}
            className="flex-1 min-h-[44px] rounded-full text-sm font-bold disabled:opacity-40"
            style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
          >
            Launch campaign
          </button>
        </div>
      </div>
    );
  }

  const kind: SanctuaryCampaignKind = c.kind ?? 'PROJECT';
  const copy = KIND_COPY[kind];
  const pct = Math.min(100, c.goalAmount > 0 ? (c.raisedAmount / c.goalAmount) * 100 : 0);
  const daysLeft = c.deadline ? Math.max(0, Math.ceil((c.deadline - Date.now()) / 86400000)) : null;

  return (
    <section
      className="rounded-[28px] p-6 sm:p-7 flex flex-col md:flex-row md:items-center gap-6"
      style={{
        background: BACKSTAGE_TOKENS.surface,
        border: `1px solid ${BACKSTAGE_TOKENS.border}`,
        boxShadow: BACKSTAGE_TOKENS.elev2,
      }}
    >
      <div className="flex-1 min-w-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-[0.16em] inline-flex items-center gap-1.5" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
            <copy.icon size={12} /> {copy.eyebrow}
          </span>
          {daysLeft != null && (
            <span className="text-xs inline-flex items-center gap-1" style={{ color: BACKSTAGE_TOKENS.faint }}>
              <Clock size={12} /> {daysLeft} days left
            </span>
          )}
        </div>

        <h3 className="font-[family-name:var(--font-display)] font-semibold text-2xl leading-snug" style={{ color: BACKSTAGE_TOKENS.text }}>
          {c.title}
        </h3>

        {c.story && (
          <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
            {c.story}
          </p>
        )}

        <div className="h-2 rounded-full overflow-hidden" style={{ background: BACKSTAGE_TOKENS.glass2 }}>
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="h-full rounded-full"
            style={{ background: BACKSTAGE_TOKENS.orange }}
          />
        </div>

        <p className="text-sm flex flex-wrap items-center gap-2" style={{ color: BACKSTAGE_TOKENS.muted }}>
          <strong className="tabular-nums" style={{ color: BACKSTAGE_TOKENS.text }}>{money(c.raisedAmount)}</strong>
          <span>of {money(c.goalAmount)}</span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <Users size={13} /> {c.backerCount.toLocaleString()} {copy.backers}
          </span>
        </p>
      </div>

      {!isOwner && (
        <div className="shrink-0 space-y-2">
          {thanked ? (
            <div
              className="min-h-[44px] px-5 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2"
              style={{ background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }}
            >
              <Check size={15} /> Thank you!
            </div>
          ) : expandedPledge ? (
            <div className="flex flex-wrap gap-2">
              {[5, 25, 100].map(a => (
                <button
                  key={a}
                  type="button"
                  disabled={busy}
                  onClick={() => contribute(a)}
                  className="min-h-[44px] px-4 rounded-full text-sm font-semibold transition-all disabled:opacity-45"
                  style={{
                    background: BACKSTAGE_TOKENS.glass2,
                    border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                    color: BACKSTAGE_TOKENS.text,
                  }}
                >
                  {copy.verb} {money(a)}
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setExpandedPledge(true)}
              className="w-full md:w-auto min-h-[44px] px-6 rounded-full text-sm font-semibold transition-all"
              style={{
                background: 'transparent',
                border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`,
                color: BACKSTAGE_TOKENS.text,
              }}
            >
              {kind === 'DONATION' ? 'Support this cause' : 'Back this project'}
            </button>
          )}
        </div>
      )}
    </section>
  );
};

export default SanctuaryCampaignBanner;
