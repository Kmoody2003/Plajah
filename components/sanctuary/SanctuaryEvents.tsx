import React, { useEffect, useState } from 'react';
import { CalendarPlus, Calendar, Radio, Mic, Clock, Check, Trash2, Users } from 'lucide-react';
import { SanctuaryEvent, SanctuaryMembership } from '../../types';
import {
  listenToSanctuaryEvents, createSanctuaryEvent, rsvpSanctuaryEvent, deleteSanctuaryEvent, hasAccess,
} from '../../services/sanctuaryService';
import { auth } from '../../services/firebase';
import { BACKSTAGE_TOKENS, SanctuaryLockChip } from './SanctuaryIdentity';

const TYPE_ICON: Record<SanctuaryEvent['type'], React.ReactNode> = {
  LIVESTREAM: <Radio size={15} />, AMA: <Mic size={15} />, WATCH_PARTY: <Users size={15} />,
  LISTENING: <Radio size={15} />, CALL: <Mic size={15} />,
};

const SanctuaryEvents: React.FC<{
  sanctuaryId: string; isOwner?: boolean; membership?: SanctuaryMembership | null; purchasedIds: Set<string>;
}> = ({ sanctuaryId, isOwner, membership, purchasedIds }) => {
  const [events, setEvents] = useState<SanctuaryEvent[]>([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', type: 'LIVESTREAM' as SanctuaryEvent['type'], when: '' });
  const uid = auth.currentUser?.uid;

  useEffect(() => listenToSanctuaryEvents(sanctuaryId, setEvents), [sanctuaryId]);

  const ctx = { isOwner, membership, purchasedItemIds: purchasedIds };

  const save = async () => {
    if (!form.title.trim() || !form.when) return;
    await createSanctuaryEvent({
      sanctuaryId,
      title: form.title.trim(),
      description: form.description.trim(),
      type: form.type,
      scheduledAt: new Date(form.when).getTime(),
      accessType: 'TIER',
      requiredTierIds: [],
    });
    setForm({ title: '', description: '', type: 'LIVESTREAM', when: '' });
    setCreating(false);
  };

  return (
    <div className="space-y-4">
      {isOwner && (
        creating ? (
          <div
            className="rounded-[24px] p-5 space-y-3"
            style={{ background: BACKSTAGE_TOKENS.surface, border: `1px solid ${BACKSTAGE_TOKENS.border}`, boxShadow: BACKSTAGE_TOKENS.elev2 }}
          >
            <input
              value={form.title}
              onChange={e => setForm({ ...form, title: e.target.value })}
              placeholder="Event title (e.g. Livestream: album tracklist)"
              className="w-full min-h-[44px] rounded-xl px-3.5 text-sm outline-none"
              style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
            />
            <textarea
              value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
              placeholder="Details (optional)"
              rows={2}
              className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none resize-none"
              style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={form.type}
                onChange={e => setForm({ ...form, type: e.target.value as SanctuaryEvent['type'] })}
                className="min-h-[44px] rounded-xl px-3 text-sm outline-none"
                style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
              >
                <option value="LIVESTREAM">Livestream</option>
                <option value="AMA">AMA</option>
                <option value="WATCH_PARTY">Watch party</option>
                <option value="LISTENING">Listening session</option>
                <option value="CALL">Group call</option>
              </select>
              <input
                type="datetime-local"
                value={form.when}
                onChange={e => setForm({ ...form, when: e.target.value })}
                className="flex-1 min-h-[44px] rounded-xl px-3 text-sm outline-none"
                style={{ background: BACKSTAGE_TOKENS.glass1, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="min-h-[44px] px-4 rounded-full text-sm font-semibold"
                style={{ border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.muted }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={!form.title.trim() || !form.when}
                className="flex-1 min-h-[44px] rounded-full text-sm font-bold disabled:opacity-35"
                style={{ background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }}
              >
                Schedule event
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-full text-sm font-semibold"
            style={{
              color: BACKSTAGE_TOKENS.text,
              background: BACKSTAGE_TOKENS.surface,
              border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}`,
            }}
          >
            <CalendarPlus size={16} style={{ color: BACKSTAGE_TOKENS.eyebrow }} /> Schedule an event
          </button>
        )
      )}

      {events.length === 0 ? (
        <div
          className="py-14 text-center rounded-[24px]"
          style={{ background: BACKSTAGE_TOKENS.surface, border: `1px dashed ${BACKSTAGE_TOKENS.borderStrong}` }}
        >
          <Calendar size={28} className="mx-auto mb-2.5" style={{ color: BACKSTAGE_TOKENS.faint }} />
          <p className="font-[family-name:var(--font-display)] font-semibold text-base" style={{ color: BACKSTAGE_TOKENS.text }}>
            No events scheduled yet
          </p>
        </div>
      ) : (
        events.map(ev => {
          const open = hasAccess({ accessType: ev.accessType, requiredTierIds: ev.requiredTierIds }, ev.id, ctx);
          const going = Boolean(uid && ev.attendeeIds?.includes(uid));
          const upcoming = ev.scheduledAt > Date.now();
          return (
            <div
              key={ev.id}
              className="rounded-[24px] p-5 flex items-start gap-4"
              style={{
                background: BACKSTAGE_TOKENS.surface,
                border: `1px solid ${BACKSTAGE_TOKENS.border}`,
                boxShadow: BACKSTAGE_TOKENS.elev2,
              }}
            >
              <div
                className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                style={{ background: BACKSTAGE_TOKENS.glass2, color: BACKSTAGE_TOKENS.eyebrow }}
              >
                {ev.isLive ? <Radio size={16} /> : TYPE_ICON[ev.type]}
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-[family-name:var(--font-display)] font-semibold text-base truncate" style={{ color: BACKSTAGE_TOKENS.text }}>
                    {ev.title}
                  </h4>
                  {ev.isLive && (
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full" style={{ background: 'var(--pj-danger-soft)', color: BACKSTAGE_TOKENS.danger }}>
                      Live
                    </span>
                  )}
                  {ev.accessType !== 'FREE' && <SanctuaryLockChip text="Members" />}
                </div>
                <p className="flex items-center gap-1.5 text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>
                  <Clock size={12} /> {new Date(ev.scheduledAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
                {ev.description && (
                  <p className="text-sm leading-relaxed" style={{ color: BACKSTAGE_TOKENS.muted }}>
                    {ev.description}
                  </p>
                )}
                <div className="flex items-center gap-3 pt-1">
                  <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: BACKSTAGE_TOKENS.faint }}>
                    <Users size={12} /> {ev.attendeeIds?.length || 0} going
                  </span>
                  {!isOwner && open && upcoming && (
                    <button
                      type="button"
                      onClick={() => rsvpSanctuaryEvent(ev.id, !going)}
                      className="min-h-[38px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-all"
                      style={
                        going
                          ? { background: 'var(--pj-success-soft)', color: BACKSTAGE_TOKENS.success }
                          : { border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}`, color: BACKSTAGE_TOKENS.text }
                      }
                    >
                      {going ? <><Check size={13} /> Going</> : "I'm going"}
                    </button>
                  )}
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => deleteSanctuaryEvent(ev.id)}
                      aria-label="Delete event"
                      className="ml-auto min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-full"
                      style={{ color: BACKSTAGE_TOKENS.faint }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
};

export default SanctuaryEvents;
