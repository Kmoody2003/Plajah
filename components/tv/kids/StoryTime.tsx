// Plays one Living Book as a programme: each page opens, is read aloud (a recording per page), shows what it can do,
// and turns itself once the reading has finished.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TelaLivePage, { type TelaLivePageHandle } from '../../living/TelaLivePage';
import type { BookAudioApi, LivingBook } from '../../../services/living/contracts';
import { frameObjects, frameSize, livingPageFor, pageText } from '../../../services/living/runtime/objects';
import { loadBookAudio } from '../../../services/living/runtime/audioProvider';
import { buildShowcaseTelaDoc } from '../../../services/showcase/livingDoc';
import { showcaseById } from '../../../data/showcase';
import moonBlanket from '../../../data/showcase/living/moon-blanket';
import beepBlockStreet from '../../../data/showcase/living/beep-block-street';
import orbitParty from '../../../data/showcase/living/orbit-party';
import littleFox from '../../../data/showcase/living/little-fox-big-trees';
import belowTheBlue from '../../../data/showcase/living/below-the-blue';
import goldenThread from '../../../data/showcase/living/golden-thread';
import { readingLimit, TIMING, type StoryBookId } from '../../../services/kids/storyTime';
import { recordedPage, type PageReading } from '../../../services/kids/storyVoice';
import { playReading, type Reading } from './pageVoice';

const LIVING: Record<StoryBookId, LivingBook> = {
  'moon-blanket': moonBlanket, 'beep-block-street': beepBlockStreet, 'orbit-party': orbitParty,
  'little-fox-big-trees': littleFox, 'below-the-blue': belowTheBlue, 'golden-thread': goldenThread,
};

const oneLine = (text: string) => text.split(/\s+/).filter(Boolean).join(' ');

export interface StoryTimeProps {
  book: StoryBookId;
  muted?: boolean;
  /** page to open on (tuning in part-way) */
  startPage?: number;
  onDone?: () => void;
  onPage?: (page: number, of: number) => void;
}

const StoryTime: React.FC<StoryTimeProps> = ({ book, muted = false, startPage = 0, onDone, onPage }) => {
  const doc = useMemo(() => buildShowcaseTelaDoc(book, LIVING[book]), [book]);
  // the back cover is a blurb for grown-ups: not part of the programme
  const frames = useMemo(() => doc.frames.filter((_, i) => showcaseById(book)?.spreads[i]?.beat !== 'back'), [doc, book]);
  const [page, setPage] = useState(() => Math.min(startPage, Math.max(0, frames.length - 1)));
  const [audio, setAudio] = useState<BookAudioApi | null>(null);
  const live = useRef<TelaLivePageHandle>(null);
  const reading = useRef<Promise<void> | null>(null);
  const done = useRef(onDone); done.current = onDone;
  const now = useRef<{ take: PageReading | null; text: string; muted: boolean }>({ take: null, text: '', muted });
  const speaking = useRef<{ element: HTMLAudioElement; reading: Reading } | null>(null);
  const elements = useRef(new Map<string, HTMLAudioElement>());
  const elementFor = useCallback((url: string) => {
    let a = elements.current.get(url);
    if (!a || a.error) { a = new Audio(); a.preload = 'auto'; a.src = url; elements.current.set(url, a); }
    return a;
  }, []);

  useEffect(() => {
    let alive = true;
    void loadBookAudio(doc.living!.scores).then((a) => {
      if (!alive || !a) return;
      // the same engine, but we keep hold of each reading so the page can wait for it to finish
      setAudio(new Proxy(a, {
        get(target, key) {
          if (key === 'speak') return (text: string, o?: Parameters<BookAudioApi['speak']>[1]) => {
            const { take, text: whole, muted: quiet } = now.current;
            // only the whole page is recorded; anything shorter stays silent so a second voice never cuts in
            if (!take || oneLine(text) !== whole) return { cancel() {}, done: Promise.resolve() };
            const element = elementFor(take.url);
            element.muted = quiet;
            target.duck(0.55, take.seconds * 1000);
            const h = playReading(take, element, o?.onWord, () => target.speak(text, o));
            speaking.current = { element, reading: h };
            reading.current = h.done;
            return h;
          };
          const v = Reflect.get(target, key);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      }));
      void a.unlock().catch(() => {});
    });
    return () => { alive = false; };
  }, [doc, elementFor]);
  useEffect(() => () => { speaking.current?.reading.cancel(); audio?.stopAll(); }, [audio]);
  useEffect(() => { if (speaking.current) speaking.current.element.muted = muted; }, [muted]);

  const frame = frames[page];
  const number = doc.frames.indexOf(frame) + 1;
  const living = livingPageFor(doc.living, number)!;
  const objects = useMemo(() => frameObjects(doc, frame), [doc, frame]);
  const size = frameSize(doc, frame);
  now.current = { take: recordedPage(book, number), text: oneLine(living.narration?.text ?? pageText(objects)), muted };
  const turn = useCallback(() => {
    if (page + 1 < frames.length) setPage(page + 1);
    else {
      // the book is over: its music and background sounds must not run on
      audio?.stopAll();
      done.current?.();
    }
  }, [page, frames.length, audio]);

  useEffect(() => {
    onPage?.(page + 1, frames.length);
    let alive = true;
    const timers: number[] = [];
    const wait = (s: number) => new Promise<void>((r) => { timers.push(window.setTimeout(r, s * 1000)); });
    const take = recordedPage(book, number);
    // have this page's reading and the next one's ready before they are wanted
    if (take) elementFor(take.url);
    const following = frames[page + 1] && recordedPage(book, doc.frames.indexOf(frames[page + 1]) + 1);
    if (following) elementFor(following.url);
    const run = async () => {
      await wait(TIMING.settle);
      if (!alive) return;
      const text = living.narration?.text ?? pageText(objects);
      reading.current = null;
      if (take && !muted) live.current?.narrate();
      // the page waits for the reader to finish; the limit only covers a recording that never arrives
      if (reading.current) await Promise.race([reading.current as Promise<void>, wait(take ? take.seconds + 10 : readingLimit(text))]);
      else await wait(take ? take.seconds : text.trim() ? text.split(/\s+/).length / 2.2 : TIMING.wordless);
      if (!alive) return;
      await wait(TIMING.afterReading);
      // "show me": nobody is touching a television, so the page is touched for them
      const engine = live.current?.engine();
      const items = (engine?.interactiveItems() ?? []).filter((i) => i.family !== 'proximity').slice(0, TIMING.maxTouches);
      for (const item of items) {
        if (!alive) return;
        live.current?.engine()?.activateItem(item, 'tap');
        await wait(TIMING.touchGap);
      }
      await wait(TIMING.beforeTurn);
      if (alive) turn();
    };
    void run();
    return () => { alive = false; timers.forEach(clearTimeout); live.current?.stopNarration(); speaking.current?.reading.cancel(); speaking.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, page, !!audio]);

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#140f26', display: 'flex', alignItems: 'center', justifyContent: 'center', containerType: 'size' } as React.CSSProperties}>
      <style>{'@keyframes pj-story-in{from{opacity:0}to{opacity:1}}'}</style>
      <div key={frame.id} style={{ width: `min(100cqw, ${(size.width / size.height) * 100}cqh)`, animation: 'pj-story-in .6s ease' }}>
        <TelaLivePage ref={live} objects={objects} width={size.width} height={size.height} living={living} audio={audio}
          soundEnabled={!muted} reducedMotion={false} hints={false} background="#fffaf2" />
      </div>
    </div>
  );
};

export default StoryTime;
