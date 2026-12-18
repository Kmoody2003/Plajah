// services/transcriptGraphics/criteriaEngine.ts
// Criteria-driven graphic extraction engine for Transcript Graphics Studio.
//
// Default rule: SCRIPTURE REFERENCES (enabled out of the box).
//   - Detects spoken & written Bible references via Stage's canonical parser
//     (`services/scriptureRef.ts` + `services/ambo/scriptureListener.ts`).
//   - Resolves authentic verse text (`services/scriptureText.ts`, offline-safe).
//   - Emits paired graphics for every passage:
//       1) Full-Page Scripture Graphic (Stage default templates OR generated imagery)
//       2) Lower-Third Graphic with JUST the Scripture Address (transparent alpha PNG)
//
// Also supports additional built-in rules (Sermon Points, Key Quotes, Speaker Intros,
// Giving/Offering via Stage's speechIntents, Announcements) and unlimited Custom
// Criteria Rules (Keywords, Regex, or AI Prompt via `/api/ai/gemini`).

import { formatRef, refId, expandRef, normalizeSpoken, type ScriptureRef } from '../scriptureRef';
import { getChapter, DEFAULT_TRANSLATION } from '../scriptureText';
import { detectSpoken } from '../ambo/scriptureListener';
import { detectGivingIntent } from '../ambo/speechIntents';
import { DEFAULT_SCRIPTURE_LAYOUT } from '../ambo/scriptureLayouts';
import { DEFAULT_THEME_ID } from '../ambo/slideTemplates/themes';
import { analyzeScriptureVisuals } from './scriptureImagery';
import type {
  CriteriaRule,
  GraphicCueItem,
  TranscriptDocument,
  TranscriptSegment,
} from './types';

export const DEFAULT_CRITERIA_RULES: CriteriaRule[] = [
  {
    id: 'rule_scripture',
    name: 'Scripture References (Default)',
    kind: 'scripture',
    enabled: true,
    outputMode: 'both',
    description:
      'Detects spoken and written Bible references, resolves full verse text, creates a Full-Page Scripture graphic using Stage templates (or scripture imagery), plus a transparent Lower Third showing ONLY the scripture address.',
    fullPageRenderer: 'stage-scripture',
    fullPageLayoutId: DEFAULT_SCRIPTURE_LAYOUT, // 'sanctuary'
    fullPageThemeId: DEFAULT_THEME_ID,
    lowerThirdRenderer: 'stage-address-lt',
    lowerThirdStyleId: 'stage-gold-bar',
    lowerThirdCgId: 'sanctuary.lt-strap',
    lowerThirdAddressOnly: true,
    showTranslationInLowerThird: false,
    accent: '#D4AF37',
    translation: DEFAULT_TRANSLATION,
    versesPerGraphic: 3,
    defaultImageMode: 'template',
    cooldownSec: 25,
  },
  {
    id: 'rule_points',
    name: 'Numbered Points & Takeaways',
    kind: 'point',
    enabled: false,
    outputMode: 'both',
    description: 'Detects numbered teaching points ("point one", "firstly", "number two", "key takeaway") and formats them with Stage’s Sermon Point template.',
    fullPageRenderer: 'stage-slide',
    fullPageLayoutId: 'sermon-point',
    fullPageThemeId: DEFAULT_THEME_ID,
    lowerThirdRenderer: 'stage-address-lt',
    lowerThirdStyleId: 'stage-sanctuary-card',
    lowerThirdAddressOnly: false,
    showTranslationInLowerThird: false,
    accent: '#D4AF37',
    translation: DEFAULT_TRANSLATION,
    versesPerGraphic: 1,
    defaultImageMode: 'template',
    cooldownSec: 15,
  },
  {
    id: 'rule_quotes',
    name: 'Key Quotes & Statements',
    kind: 'quote',
    enabled: false,
    outputMode: 'both',
    description: 'Captures emphatic quotable lines ("remember this", "write this down", "here is the truth") into Stage’s Big Quote full-page slide and lower third.',
    fullPageRenderer: 'stage-slide',
    fullPageLayoutId: 'big-quote',
    fullPageThemeId: DEFAULT_THEME_ID,
    lowerThirdRenderer: 'stage-address-lt',
    lowerThirdStyleId: 'stage-glass-pill',
    lowerThirdAddressOnly: false,
    showTranslationInLowerThird: false,
    accent: '#D4AF37',
    translation: DEFAULT_TRANSLATION,
    versesPerGraphic: 1,
    defaultImageMode: 'template',
    cooldownSec: 20,
  },
  {
    id: 'rule_speakers',
    name: 'Speaker & Guest Introductions',
    kind: 'speaker',
    enabled: false,
    outputMode: 'lower-third',
    description: 'Detects speaker introductions ("welcome Pastor…", "joining us is Dr.…") and builds broadcast lower thirds.',
    fullPageRenderer: 'stage-slide',
    fullPageLayoutId: 'speaker',
    fullPageThemeId: DEFAULT_THEME_ID,
    lowerThirdRenderer: 'stage-address-lt',
    lowerThirdStyleId: 'stage-gold-bar',
    lowerThirdCgId: 'sanctuary.lt-strap',
    lowerThirdAddressOnly: false,
    showTranslationInLowerThird: false,
    accent: '#D4AF37',
    translation: DEFAULT_TRANSLATION,
    versesPerGraphic: 1,
    defaultImageMode: 'template',
    cooldownSec: 60,
  },
  {
    id: 'rule_giving',
    name: 'Giving & Offering Moments',
    kind: 'giving',
    enabled: false,
    outputMode: 'both',
    description: 'Uses Stage’s giving-intent detector ("tithes and offerings", "text to give", "give online") to cue Stage’s Giving slide and lower third.',
    fullPageRenderer: 'stage-slide',
    fullPageLayoutId: 'giving',
    fullPageThemeId: DEFAULT_THEME_ID,
    lowerThirdRenderer: 'stage-address-lt',
    lowerThirdStyleId: 'stage-caption-pill',
    lowerThirdAddressOnly: false,
    showTranslationInLowerThird: false,
    accent: '#D4AF37',
    translation: DEFAULT_TRANSLATION,
    versesPerGraphic: 1,
    defaultImageMode: 'template',
    cooldownSec: 120,
  },
  {
    id: 'rule_announcements',
    name: 'Announcements & Events',
    kind: 'announcement',
    enabled: false,
    outputMode: 'both',
    description: 'Catches upcoming event mentions ("this Sunday", "next Friday", "sign up at", "join us at") using Stage’s Announcement template.',
    fullPageRenderer: 'stage-slide',
    fullPageLayoutId: 'announcement',
    fullPageThemeId: DEFAULT_THEME_ID,
    lowerThirdRenderer: 'stage-address-lt',
    lowerThirdStyleId: 'stage-minimal-rule',
    lowerThirdAddressOnly: false,
    showTranslationInLowerThird: false,
    accent: '#00DAF3',
    translation: DEFAULT_TRANSLATION,
    versesPerGraphic: 1,
    defaultImageMode: 'template',
    cooldownSec: 45,
  },
];

let seq = 0;
const mkId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(++seq).toString(36)}`;

async function fetchChapterSafe(translation: string, book: number, chapter: number) {
  let verses = await getChapter(translation, book, chapter).catch(() => []);
  if (!verses.length && translation.toLowerCase() !== DEFAULT_TRANSLATION) {
    verses = await getChapter(DEFAULT_TRANSLATION, book, chapter).catch(() => []);
  }
  return verses;
}

/** Resolve a ScriptureRef into one or more verse chunks (splitting long passages cleanly). */
export async function resolveScriptureChunks(
  ref: ScriptureRef,
  translation: string,
  versesPerGraphic = 3,
): Promise<Array<{ reference: string; translation: string; text: string; ref: ScriptureRef }>> {
  const verses = await fetchChapterSafe(translation, ref.book, ref.chapter);
  const transLabel = (translation || DEFAULT_TRANSLATION).toUpperCase();
  if (!verses.length) {
    return [{
      reference: formatRef(ref, 'display'),
      translation: transLabel,
      text: '',
      ref,
    }];
  }
  const per = Math.max(1, Math.min(8, versesPerGraphic || 3));
  const wanted = ref.verse === undefined
    ? verses.map((v) => v.verse).slice(0, per)
    : expandRef(ref).filter((c) => c.chapter === ref.chapter).map((c) => c.verse);
  const picked = verses.filter((v) => wanted.includes(v.verse));
  if (!picked.length) {
    return [{
      reference: formatRef(ref, 'display'),
      translation: transLabel,
      text: verses[0]?.text || '',
      ref,
    }];
  }

  const out: Array<{ reference: string; translation: string; text: string; ref: ScriptureRef }> = [];
  for (let i = 0; i < picked.length; i += per) {
    const group = picked.slice(i, i + per);
    const sub: ScriptureRef = {
      ...ref,
      verse: group[0].verse,
      endVerse: group.length > 1 ? group[group.length - 1].verse : undefined,
      endChapter: undefined,
    };
    const text = group
      .map((v) => (group.length > 1 ? `${v.verse} ${v.text}` : v.text))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    out.push({
      reference: formatRef(sub, 'display'),
      translation: transLabel,
      text,
      ref: sub,
    });
  }
  return out;
}

/** Build a paired Full Page and/or Lower Third GraphicCueItem from a scripture chunk. */
export function buildScriptureCueItems(
  params: {
    rule: CriteriaRule;
    startSec: number;
    endSec: number;
    matchedSnippet: string;
    reference: string;
    translation: string;
    verseText: string;
    groupId?: string;
  },
): GraphicCueItem[] {
  const { rule, startSec, endSec, matchedSnippet, reference, translation, verseText } = params;
  const groupId = params.groupId || mkId('grp');
  const visual = analyzeScriptureVisuals(reference, verseText, 'painterly-sacred');
  const items: GraphicCueItem[] = [];

  if (rule.outputMode === 'both' || rule.outputMode === 'full-page') {
    const useImg = rule.defaultImageMode !== 'template';
    items.push({
      id: mkId('fp'),
      groupId,
      ruleId: rule.id,
      ruleKind: 'scripture',
      kind: 'full-page',
      startSec,
      endSec: Math.max(startSec + 6, endSec),
      matchedSnippet,
      headline: reference,
      body: verseText || `Scripture passage: ${reference}`,
      reference,
      translation,
      kicker: 'SCRIPTURE',
      subtitle: translation,
      addressOnly: false,
      showTranslationInLowerThird: false,
      position: 'bottom-center',
      renderer: rule.fullPageRenderer === 'stage-slide' ? 'stage-slide' : 'stage-scripture',
      layoutId: useImg ? 'story-verse' : (rule.fullPageLayoutId || DEFAULT_SCRIPTURE_LAYOUT),
      themeId: rule.fullPageThemeId || DEFAULT_THEME_ID,
      accent: rule.accent || '#D4AF37',
      refScale: 1.35,
      transparentBackground: ['clean-center', 'story-verse', 'lower-third', 'glass-lower', 'caption', 'left-panel', 'right-panel', 'center-band', 'vignette-overlay'].includes(rule.fullPageLayoutId) && !useImg,
      trimToBounds: false,
      imageMode: rule.defaultImageMode,
      imagePrompt: visual.prompt,
      imageMood: visual.mood,
      imageStyle: 'painterly-sacred',
      imageScrimOpacity: 0.46,
      imageStatus: 'idle',
      selected: true,
    });
  }

  if (rule.outputMode === 'both' || rule.outputMode === 'lower-third') {
    items.push({
      id: mkId('lt'),
      groupId,
      ruleId: rule.id,
      ruleKind: 'scripture',
      kind: 'lower-third',
      startSec,
      endSec: Math.max(startSec + 5, endSec),
      matchedSnippet,
      headline: reference,
      body: verseText,
      reference,
      translation,
      kicker: 'SCRIPTURE',
      subtitle: rule.showTranslationInLowerThird ? translation : '',
      addressOnly: rule.lowerThirdAddressOnly !== false,
      showTranslationInLowerThird: !!rule.showTranslationInLowerThird,
      position: 'bottom-left',
      renderer: rule.lowerThirdRenderer || 'stage-address-lt',
      layoutId: rule.lowerThirdStyleId || 'stage-gold-bar',
      themeId: rule.fullPageThemeId || DEFAULT_THEME_ID,
      cgGraphicId: rule.lowerThirdCgId || 'sanctuary.lt-strap',
      accent: rule.accent || '#D4AF37',
      refScale: 1.2,
      transparentBackground: true,
      trimToBounds: false,
      imageMode: 'template',
      imagePrompt: visual.prompt,
      imageMood: visual.mood,
      imageStyle: 'painterly-sacred',
      imageScrimOpacity: 0.35,
      imageStatus: 'idle',
      selected: true,
    });
  }

  return items;
}

/** Build a paired Full Page and/or Lower Third GraphicCueItem from a non-scripture rule hit. */
function buildGeneralCueItems(params: {
  rule: CriteriaRule;
  startSec: number;
  endSec: number;
  matchedSnippet: string;
  headline: string;
  body: string;
  kicker: string;
  subtitle: string;
  reference?: string;
}): GraphicCueItem[] {
  const { rule, startSec, endSec, matchedSnippet, headline, body, kicker, subtitle, reference = '' } = params;
  const groupId = mkId('grp');
  const visual = analyzeScriptureVisuals(headline, body || matchedSnippet, 'cinematic-landscape');
  const items: GraphicCueItem[] = [];

  if (rule.outputMode === 'both' || rule.outputMode === 'full-page') {
    items.push({
      id: mkId('fp'),
      groupId,
      ruleId: rule.id,
      ruleKind: rule.kind,
      kind: 'full-page',
      startSec,
      endSec: Math.max(startSec + 6, endSec),
      matchedSnippet,
      headline,
      body,
      reference,
      translation: '',
      kicker,
      subtitle,
      addressOnly: false,
      showTranslationInLowerThird: false,
      position: 'bottom-center',
      renderer: rule.fullPageRenderer === 'stage-scripture' ? 'stage-scripture' : 'stage-slide',
      layoutId: rule.fullPageLayoutId || 'big-quote',
      themeId: rule.fullPageThemeId || DEFAULT_THEME_ID,
      accent: rule.accent || '#D4AF37',
      refScale: 1.2,
      transparentBackground: false,
      trimToBounds: false,
      imageMode: 'template',
      imagePrompt: visual.prompt,
      imageMood: visual.mood,
      imageStyle: 'cinematic-landscape',
      imageScrimOpacity: 0.45,
      imageStatus: 'idle',
      selected: true,
    });
  }

  if (rule.outputMode === 'both' || rule.outputMode === 'lower-third') {
    items.push({
      id: mkId('lt'),
      groupId,
      ruleId: rule.id,
      ruleKind: rule.kind,
      kind: 'lower-third',
      startSec,
      endSec: Math.max(startSec + 5, endSec),
      matchedSnippet,
      headline,
      body,
      reference: reference || headline,
      translation: '',
      kicker,
      subtitle,
      addressOnly: true,
      showTranslationInLowerThird: false,
      position: 'bottom-left',
      renderer: rule.lowerThirdRenderer || 'stage-address-lt',
      layoutId: rule.lowerThirdStyleId || 'stage-gold-bar',
      themeId: rule.fullPageThemeId || DEFAULT_THEME_ID,
      cgGraphicId: rule.lowerThirdCgId || 'sanctuary.lt-strap',
      accent: rule.accent || '#D4AF37',
      refScale: 1.2,
      transparentBackground: true,
      trimToBounds: false,
      imageMode: 'template',
      imagePrompt: visual.prompt,
      imageMood: visual.mood,
      imageStyle: 'cinematic-landscape',
      imageScrimOpacity: 0.35,
      imageStatus: 'idle',
      selected: true,
    });
  }

  return items;
}

// ── Pattern Matchers for Built-In Rules ───────────────────────────────────────

const POINT_RE = /\b(?:(?:point|step|lesson|principle|takeaway)\s+(?:number\s+)?(\d+|one|two|three|four|five|six|seven|first|second|third|fourth|fifth)|number\s+(one|two|three|four|five|six|seven|\d+)|^(firstly|secondly|thirdly|fourthly))\b[:.,–—-]?\s*(.+)?/i;
const QUOTE_CUE_RE = /\b(?:remember this|write this down|hear me on this|here'?s? the truth|the truth is|never forget|let me say that again|as [A-Z][a-z]+(?: [A-Z][a-z]+)? said)\b[:.,–—-]?\s*(.+)/i;
const SPEAKER_RE = /\b(?:welcome|introducing|please welcome|joining us(?: today)?(?: is)?|our (?:speaker|guest|pastor|host)(?: today)?(?: is)?)\s+((?:Pastor|Dr\.?|Rev\.?|Reverend|Bishop|Elder|Minister|Professor|Sister|Brother|Apostle|Evangelist)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/;
const ANNOUNCE_RE = /\b(?:this\s+(?:sunday|saturday|wednesday|friday|week|evening)|next\s+(?:sunday|saturday|wednesday|friday|week|month)|join us (?:at|on|for)|sign up (?:at|for)|register (?:at|today|now)|mark your calendars?|don'?t miss)\b/i;

const WORD_NUM: Record<string, string> = {
  one: '1', first: '1', firstly: '1',
  two: '2', second: '2', secondly: '2',
  three: '3', third: '3', thirdly: '3',
  four: '4', fourth: '4', fourthly: '4',
  five: '5', fifth: '5',
  six: '6', seven: '7',
};

function detectContextualVerse(text: string, lastRef: ScriptureRef | null): ScriptureRef | null {
  if (!lastRef) return null;
  const spoken = normalizeSpoken(text);
  const rel = /\b(next|previous)\s+verse\b/i.exec(spoken);
  if (rel) {
    const base = lastRef.endVerse ?? lastRef.verse ?? 1;
    const verse = rel[1].toLowerCase() === 'next' ? base + 1 : Math.max(1, (lastRef.verse ?? 1) - 1);
    if (verse >= 1 && verse <= 176) return { ...lastRef, verse, endVerse: undefined, endChapter: undefined };
  }
  const abs = /\b(?:verses?|vs\.?)\s+(\d{1,3})(?:\s*(?:[-–—]|through|thru|to)\s*(\d{1,3}))?\b(?!\s*:)/i.exec(spoken);
  if (abs) {
    const v = parseInt(abs[1], 10);
    const ev = abs[2] ? parseInt(abs[2], 10) : undefined;
    if (v >= 1 && v <= 176) {
      return { ...lastRef, verse: v, endVerse: ev && ev > v ? ev : undefined, endChapter: undefined };
    }
  }
  return null;
}

/**
 * Evaluate all enabled criteria rules across a timecoded transcript and produce
 * ordered Lower Third + Full Page `GraphicCueItem[]`.
 * AI-prompt rules are only invoked when `opts.runAiRules === true` (explicit user consent).
 */
export async function extractGraphicsFromTranscript(
  segments: TranscriptSegment[],
  rules: CriteriaRule[],
  opts: {
    translationOverride?: string;
    runAiRules?: boolean;
  } = {},
): Promise<GraphicCueItem[]> {
  const enabledRules = rules.filter((r) => r.enabled);
  if (!segments.length || !enabledRules.length) return [];

  const results: GraphicCueItem[] = [];

  for (const rule of enabledRules) {
    const cooldown = rule.cooldownSec ?? 25;

    if (rule.kind === 'scripture') {
      const seenAt = new Map<string, number>();
      let lastRef: ScriptureRef | null = null;
      const translation = opts.translationOverride || rule.translation || DEFAULT_TRANSLATION;

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        // Pair with the trailing few words of the previous segment so a reference split across
        // two caption lines ("turn to John 3" / "verse 16") still matches cleanly.
        const prevTail = i > 0 ? segments[i - 1].text.split(/\s+/).slice(-6).join(' ') : '';
        const windowText = prevTail ? `${prevTail} ${seg.text}` : seg.text;

        const segHits = detectSpoken(seg.text, 0.7, true);
        const rawHits = segHits.length ? segHits : detectSpoken(windowText, 0.7, true);
        let matchedRefs: Array<{ ref: ScriptureRef; heard: string }> = rawHits
          .map((h) => ({ ref: h.ref, heard: h.heard }))
          .filter((h) => {
            const prevSec = seenAt.get(refId(h.ref));
            return prevSec === undefined || Math.abs(seg.startSec - prevSec) >= cooldown;
          });

        if (!matchedRefs.length && lastRef) {
          const ctxRef = detectContextualVerse(seg.text, lastRef);
          if (ctxRef) matchedRefs = [{ ref: ctxRef, heard: seg.text }];
        }

        for (const h of matchedRefs) {
          const id = refId(h.ref);
          const prevSec = seenAt.get(id);
          if (prevSec !== undefined && Math.abs(seg.startSec - prevSec) < cooldown) continue;
          seenAt.set(id, seg.startSec);
          lastRef = h.ref;

          const chunks = await resolveScriptureChunks(h.ref, translation, rule.versesPerGraphic);
          const chunkSpan = Math.max(5, (seg.endSec - seg.startSec) / Math.max(1, chunks.length));
          chunks.forEach((ch, idx) => {
            const cStart = Math.round((seg.startSec + idx * chunkSpan) * 10) / 10;
            const cEnd = Math.round((cStart + Math.max(6, chunkSpan)) * 10) / 10;
            results.push(
              ...buildScriptureCueItems({
                rule,
                startSec: cStart,
                endSec: cEnd,
                matchedSnippet: seg.text,
                reference: ch.reference,
                translation: ch.translation,
                verseText: ch.text,
              }),
            );
          });
        }
      }
      continue;
    }

    if (rule.kind === 'point') {
      let lastHit = -Infinity;
      let autoNum = 1;
      for (const seg of segments) {
        if (seg.startSec - lastHit < cooldown) continue;
        const m = POINT_RE.exec(seg.text);
        if (!m) continue;
        const rawNum = (m[1] || m[2] || m[3] || '').toLowerCase();
        const num = WORD_NUM[rawNum] || (/^\d+$/.test(rawNum) ? rawNum : String(autoNum));
        autoNum = Math.max(autoNum + 1, (parseInt(num, 10) || autoNum) + 1);
        const body = (m[4] || seg.text).replace(/^[:.,–—-\s]+/, '').trim();
        if (body.length < 10) continue;
        lastHit = seg.startSec;
        results.push(
          ...buildGeneralCueItems({
            rule,
            startSec: seg.startSec,
            endSec: Math.max(seg.endSec, seg.startSec + 7),
            matchedSnippet: seg.text,
            headline: `Point ${num}`,
            body,
            kicker: `POINT ${num}`,
            subtitle: body.slice(0, 72),
            reference: num,
          }),
        );
      }
      continue;
    }

    if (rule.kind === 'quote') {
      let lastHit = -Infinity;
      for (const seg of segments) {
        if (seg.startSec - lastHit < cooldown) continue;
        const m = QUOTE_CUE_RE.exec(seg.text);
        const quoted = /["“]([^"”]{18,180})["”]/.exec(seg.text);
        const text = (quoted?.[1] || m?.[1] || '').trim();
        if (text.length < 18) continue;
        lastHit = seg.startSec;
        results.push(
          ...buildGeneralCueItems({
            rule,
            startSec: seg.startSec,
            endSec: Math.max(seg.endSec, seg.startSec + 7),
            matchedSnippet: seg.text,
            headline: text.length > 74 ? `${text.slice(0, 71)}…` : text,
            body: text,
            kicker: 'KEY QUOTE',
            subtitle: seg.speaker || 'Key Takeaway',
          }),
        );
      }
      continue;
    }

    if (rule.kind === 'speaker') {
      const seenSpeakers = new Set<string>();
      for (const seg of segments) {
        const m = SPEAKER_RE.exec(seg.text);
        if (!m) continue;
        const name = m[1].trim();
        if (seenSpeakers.has(name.toLowerCase())) continue;
        seenSpeakers.add(name.toLowerCase());
        results.push(
          ...buildGeneralCueItems({
            rule,
            startSec: seg.startSec,
            endSec: Math.max(seg.endSec, seg.startSec + 6),
            matchedSnippet: seg.text,
            headline: name,
            body: seg.text,
            kicker: 'SPEAKER',
            subtitle: 'Guest Speaker',
          }),
        );
      }
      continue;
    }

    if (rule.kind === 'giving') {
      let lastHit = -Infinity;
      for (const seg of segments) {
        if (seg.startSec - lastHit < cooldown) continue;
        const hit = detectGivingIntent(seg.text);
        if (!hit) continue;
        lastHit = seg.startSec;
        results.push(
          ...buildGeneralCueItems({
            rule,
            startSec: seg.startSec,
            endSec: Math.max(seg.endSec, seg.startSec + 10),
            matchedSnippet: seg.text,
            headline: 'Tithes & Offerings',
            body: 'Thank you for your generosity and support.',
            kicker: 'GENEROSITY',
            subtitle: 'Give Online or In Person',
          }),
        );
      }
      continue;
    }

    if (rule.kind === 'announcement') {
      let lastHit = -Infinity;
      for (const seg of segments) {
        if (seg.startSec - lastHit < cooldown) continue;
        if (!ANNOUNCE_RE.test(seg.text)) continue;
        lastHit = seg.startSec;
        results.push(
          ...buildGeneralCueItems({
            rule,
            startSec: seg.startSec,
            endSec: Math.max(seg.endSec, seg.startSec + 8),
            matchedSnippet: seg.text,
            headline: 'Upcoming Announcement',
            body: seg.text,
            kicker: 'ANNOUNCEMENT',
            subtitle: seg.text.slice(0, 68),
          }),
        );
      }
      continue;
    }

    if (rule.kind === 'keyword') {
      const kws = (rule.keywords || []).map((k) => k.trim().toLowerCase()).filter(Boolean);
      if (!kws.length) continue;
      let lastHit = -Infinity;
      for (const seg of segments) {
        if (seg.startSec - lastHit < cooldown) continue;
        const low = seg.text.toLowerCase();
        const found = kws.find((k) => low.includes(k));
        if (!found) continue;
        lastHit = seg.startSec;
        results.push(
          ...buildGeneralCueItems({
            rule,
            startSec: seg.startSec,
            endSec: Math.max(seg.endSec, seg.startSec + 6),
            matchedSnippet: seg.text,
            headline: rule.name,
            body: seg.text,
            kicker: rule.name.toUpperCase(),
            subtitle: found,
          }),
        );
      }
      continue;
    }

    if (rule.kind === 'regex' && rule.regex?.trim()) {
      let re: RegExp;
      try {
        re = new RegExp(rule.regex, 'i');
      } catch {
        continue;
      }
      let lastHit = -Infinity;
      for (const seg of segments) {
        if (seg.startSec - lastHit < cooldown) continue;
        const m = re.exec(seg.text);
        if (!m) continue;
        lastHit = seg.startSec;
        results.push(
          ...buildGeneralCueItems({
            rule,
            startSec: seg.startSec,
            endSec: Math.max(seg.endSec, seg.startSec + 6),
            matchedSnippet: seg.text,
            headline: m[1] || m[0] || rule.name,
            body: seg.text,
            kicker: rule.name.toUpperCase(),
            subtitle: seg.text.slice(0, 64),
          }),
        );
      }
      continue;
    }

    if (rule.kind === 'ai-prompt' && rule.aiPrompt?.trim() && opts.runAiRules) {
      try {
        const { callGemini } = await import('../geminiService');
        const numbered = segments
          .slice(0, 260)
          .map((s) => `[${s.startSec.toFixed(1)}s] ${s.text}`)
          .join('\n')
          .slice(0, 24_000);
        const prompt = [
          'You are a broadcast graphics producer extracting on-screen graphics from a timecoded transcript.',
          `Criteria rule "${rule.name}": ${rule.aiPrompt}`,
          'Return JSON ONLY as an array: [{"startSec": number, "headline": string, "body": string, "subtitle": string, "kicker": string}].',
          'Use only timestamps and facts present in the transcript. Maximum 12 items.',
          '',
          'TRANSCRIPT:',
          numbered,
        ].join('\n');
        const raw = await callGemini(prompt, { responseMimeType: 'application/json' }, 'gemini-flash-latest');
        if (raw) {
          const clean = raw.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/i, '').trim();
          const parsed = JSON.parse(clean);
          if (Array.isArray(parsed)) {
            for (const row of parsed.slice(0, 20)) {
              const startSec = Math.max(0, Number(row?.startSec) || 0);
              const headline = String(row?.headline || rule.name).trim();
              const body = String(row?.body || headline).trim();
              if (!headline) continue;
              results.push(
                ...buildGeneralCueItems({
                  rule,
                  startSec,
                  endSec: startSec + 7,
                  matchedSnippet: body,
                  headline,
                  body,
                  kicker: String(row?.kicker || rule.name).toUpperCase(),
                  subtitle: String(row?.subtitle || '').trim(),
                }),
              );
            }
          }
        }
      } catch (e) {
        console.warn('[transcriptGraphics] AI criteria rule failed:', e);
      }
    }
  }

  // Sort chronologically; when paired at identical timestamp, Full Page first then Lower Third.
  results.sort((a, b) => a.startSec - b.startSec || (a.kind === 'full-page' ? -1 : 1));
  return results;
}

/** Built-in sample sermon transcript so users can explore the entire studio in 1 click. */
export const SAMPLE_SERMON_TRANSCRIPT: TranscriptDocument = {
  sourceName: 'Sunday_Message_Sample.mp4',
  sourceKind: 'video',
  durationSec: 215,
  engine: 'Demo Sample',
  segments: [
    {
      id: 'seg_1',
      startSec: 4.0,
      endSec: 16.5,
      text: 'Good morning church! Please welcome Pastor Maya Ellison as we begin our series on peace and renewal.',
    },
    {
      id: 'seg_2',
      startSec: 18.0,
      endSec: 34.0,
      text: 'Turn with me in your Bibles to Psalm 23:1-3. The Lord is my shepherd; I shall not want. He maketh me to lie down in green pastures beside the still waters.',
    },
    {
      id: 'seg_3',
      startSec: 46.0,
      endSec: 60.0,
      text: 'Point one: Roots grow deep in stillness long before fruit appears in the light.',
    },
    {
      id: 'seg_4',
      startSec: 72.0,
      endSec: 91.0,
      text: 'Now let us read together from Isaiah chapter forty verse thirty-one. They that wait upon the Lord shall renew their strength and mount up with wings as eagles.',
    },
    {
      id: 'seg_5',
      startSec: 108.0,
      endSec: 121.0,
      text: 'Remember this: Peace is not the absence of the storm, it is the steady presence of the Shepherd inside it.',
    },
    {
      id: 'seg_6',
      startSec: 132.0,
      endSec: 150.0,
      text: 'Look at John 3:16 with me today. For God so loved the world that he gave his only begotten Son, that whosoever believeth in him should not perish.',
    },
    {
      id: 'seg_7',
      startSec: 165.0,
      endSec: 182.0,
      text: 'And we hold onto Romans 8:28 knowing that all things work together for good to them that love God.',
    },
    {
      id: 'seg_8',
      startSec: 192.0,
      endSec: 208.0,
      text: 'Before we close, let us receive today’s tithes and offerings, and join us this Sunday evening at 6 PM for community worship night.',
    },
  ],
  fullText: '',
};
SAMPLE_SERMON_TRANSCRIPT.fullText = SAMPLE_SERMON_TRANSCRIPT.segments.map((s) => s.text).join(' ');
