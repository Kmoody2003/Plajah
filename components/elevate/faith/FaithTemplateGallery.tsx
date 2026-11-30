// FaithTemplateGallery — pick a faith tradition; each card is a live phone-frame preview of that template's page
// (palette, abstract pattern, gathering line, give buttons, page sections). Used by the setup wizard and by
// Faith Tools › Tradition for existing orgs. Patterns are abstract geometry only: Plajah draws no sacred imagery.
import React from 'react';
import { Check } from 'lucide-react';
import { FAITH_TRADITIONS, isChristianFamily, type FaithDesign, type FaithTradition, type FaithTraditionKey, type FaithPageSection } from '../../../services/faithTraditions';

export const FaithPattern: React.FC<{ d: FaithDesign; id: string; opacity?: number }> = ({ d, id, opacity = 0.22 }) => {
  const c = d.accent2;
  const tile = (() => {
    switch (d.pattern) {
      case 'girih': return <><path d="M10 0 L13 7 L20 10 L13 13 L10 20 L7 13 L0 10 L7 7 Z" fill="none" stroke={c} strokeWidth="0.8" /><circle cx="10" cy="10" r="2.2" fill="none" stroke={c} strokeWidth="0.6" /></>;
      case 'star9': return <><path d="M10 2 L12 8 L18 8 L13 12 L15 18 L10 14 L5 18 L7 12 L2 8 L8 8 Z" fill="none" stroke={c} strokeWidth="0.7" /></>;
      case 'arches': return <path d="M2 20 V9 a8 8 0 0 1 16 0 V20" fill="none" stroke={c} strokeWidth="0.8" />;
      case 'lotus': return <><path d="M10 15 C6 12 6 7 10 4 C14 7 14 12 10 15 Z" fill="none" stroke={c} strokeWidth="0.7" /><path d="M10 15 C5 15 2 12 2 9 C6 9 9 11 10 15 Z M10 15 C15 15 18 12 18 9 C14 9 11 11 10 15 Z" fill="none" stroke={c} strokeWidth="0.6" /></>;
      case 'waves': return <path d="M0 12 Q5 7 10 12 T20 12" fill="none" stroke={c} strokeWidth="0.8" />;
      case 'rays': return <path d="M10 10 L10 0 M10 10 L20 4 M10 10 L0 4" stroke={c} strokeWidth="0.6" />;
      case 'dots': return <circle cx="10" cy="10" r="1.6" fill={c} />;
      default: return <path d="M0 20 L20 0" stroke={c} strokeWidth="0.6" />;
    }
  })();
  return (
    <svg className="absolute inset-0 w-full h-full" aria-hidden style={{ opacity }}>
      <defs><pattern id={id} width="20" height="20" patternUnits="userSpaceOnUse">{tile}</pattern></defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
};

const SECTION_LABEL = (t: FaithTradition): Record<FaithPageSection, string> => ({
  hero: '', prayerTimes: 'Prayer times today', gatherings: t.vocab.gathering, give: t.vocab.giveCta, school: t.vocab.school,
  calendar: t.key === 'jewish' ? 'Shabbat & holidays' : t.key === 'muslim' ? 'Hijri calendar' : 'Calendar', memorial: 'Yahrzeit & memorials', feed: 'News', leaders: t.vocab.leaderPlural, visit: 'Plan a visit',
});

/** Phone-frame preview of a tradition's page. `name` replaces the sample name when given. */
export const FaithTemplatePreview: React.FC<{ t: FaithTradition; name?: string; compact?: boolean }> = ({ t, name, compact }) => {
  const d = t.design; const L = SECTION_LABEL(t);
  const sections = t.page.filter(s => s !== 'hero').slice(0, compact ? 4 : 6);
  return (
    <div className="mx-auto rounded-[28px] p-[6px] bg-gradient-to-b from-white/25 to-white/5 shadow-2xl" style={{ width: compact ? 168 : 220 }}>
      <div className="rounded-[23px] overflow-hidden" style={{ background: d.bg, color: d.ink }}>
        <div className="relative px-3 pt-5 pb-4" style={{ background: `linear-gradient(160deg, ${d.surface}, ${d.bg})` }}>
          <FaithPattern d={d} id={`fp-${t.key}-${compact ? 'c' : 'f'}`} />
          <div className="relative">
            <div className="w-8 h-8 rounded-full mb-2" style={{ background: `linear-gradient(135deg, ${d.accent}, ${d.accent2})` }} />
            <p className="font-black leading-tight" style={{ fontSize: compact ? 12 : 14, fontFamily: 'Outfit, sans-serif' }}>{name || `${t.short} name`}</p>
            <p className="opacity-70 mt-0.5" style={{ fontSize: 9 }}>{d.heroLine}</p>
            <div className="flex gap-1 mt-2 flex-wrap">
              <span className="px-2 py-1 rounded-full font-black" style={{ fontSize: 8, background: d.accent, color: '#000' }}>{t.vocab.giveCta}</span>
              {t.giveButtons.slice(0, compact ? 1 : 2).map(b => <span key={b.label} className="px-2 py-1 rounded-full font-bold" style={{ fontSize: 8, border: `1px solid ${d.accent2}`, color: d.accent2 }}>{b.label}</span>)}
            </div>
          </div>
        </div>
        <div className="px-3 py-2 space-y-1.5">
          {sections.map(s => (
            <div key={s} className="rounded-lg px-2 py-1.5 flex items-center justify-between" style={{ background: d.surface }}>
              <span className="font-bold" style={{ fontSize: 9 }}>{L[s]}</span>
              {s === 'prayerTimes' ? <span style={{ fontSize: 8, color: d.accent2 }}>Asr 2:42</span> : <span className="w-6 h-1 rounded-full" style={{ background: d.accent, opacity: 0.6 }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const FaithTemplateGallery: React.FC<{ value?: FaithTraditionKey; onPick: (k: FaithTraditionKey) => void; name?: string; include?: 'all' | 'nonChristian' | 'christianFamily' }> = ({ value, onPick, name, include = 'all' }) => {
  const list = FAITH_TRADITIONS.filter(t => include === 'all' || (include === 'christianFamily' ? isChristianFamily(t.key) : !isChristianFamily(t.key)));
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {list.map(t => {
        const on = value === t.key;
        return (
          <button key={t.key} onClick={() => onPick(t.key)} className={`group relative text-left rounded-3xl p-4 border transition-all ${on ? 'border-white bg-white/[0.08]' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06] hover:border-white/20'}`}>
            {on && <span className="absolute top-3 right-3 w-6 h-6 rounded-full bg-white text-black grid place-items-center"><Check size={14} /></span>}
            <FaithTemplatePreview t={t} name={name} compact />
            <p className="mt-3 text-sm font-black text-white">{t.label}</p>
            <p className="text-[11px] text-white/45 mt-0.5 leading-snug">{t.blurb}</p>
          </button>
        );
      })}
    </div>
  );
};

export default FaithTemplateGallery;
