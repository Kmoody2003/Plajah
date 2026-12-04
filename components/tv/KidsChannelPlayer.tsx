// A kids channel on air: joins what the clock says is playing, then carries on through the running order.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { block, onAir } from '../../services/kids/channel';
import { SEGMENTS } from '../../services/kids/segments';
import { beatSeconds, type Age, type Segment } from '../../services/kids/types';
import { remoteAction } from '../../services/kids/remote';
import { SegmentPlayer } from './kids/segmentPlayer';
import StoryTime from './kids/StoryTime';

const SegmentView: React.FC<{ segment: Segment; offset: number; muted: boolean; onDone: () => void }> = ({ segment, offset, muted, onDone }) => {
  const view = useRef<HTMLCanvasElement>(null);
  const player = useRef<SegmentPlayer | null>(null);
  const done = useRef(onDone); done.current = onDone;

  useEffect(() => {
    const p = new SegmentPlayer(view.current!, segment);
    player.current = p;
    p.setMuted(muted);
    // on a broadcast, tuning in lands at the start of whatever line is being said
    let at = 0, left = offset;
    while (at < segment.beats.length - 1 && left >= beatSeconds(segment.beats[at])) left -= beatSeconds(segment.beats[at++]);
    if (at > 0) p.seek(at);
    p.onEvent = (e) => { if (e.type === 'finished') done.current(); };
    p.play();
    const key = (e: KeyboardEvent) => { if (remoteAction(e.key) && p.handleKey(e.key)) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); p.dispose(); player.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segment]);
  useEffect(() => { player.current?.setMuted(muted); }, [muted]);

  return <canvas ref={view} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#140f26' }} />;
};

const KidsChannelPlayer: React.FC<{ age: Age; muted?: boolean }> = ({ age, muted = false }) => {
  const [at, setAt] = useState(() => { const now = onAir(age, Date.now()); return { age, block: now.block, index: now.index, offset: now.offset }; });
  // changing channel re-reads the clock
  useEffect(() => {
    if (at.age !== age) { const now = onAir(age, Date.now()); setAt({ age, block: now.block, index: now.index, offset: now.offset }); }
  }, [age, at.age]);
  const list = useMemo(() => block(at.age, at.block), [at.age, at.block]);
  const programme = list[at.index];
  const segment = useMemo(() => (programme.kind === 'segment' ? SEGMENTS[programme.id](programme.seed) : null), [programme]);
  const next = () => setAt((a) => (a.index + 1 < list.length ? { ...a, index: a.index + 1, offset: 0 } : { ...a, block: a.block + 1, index: 0, offset: 0 }));
  const key = `${at.age}:${at.block}:${at.index}`;

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#140f26' }}>
      {programme.kind === 'story'
        ? <StoryTime key={key} book={programme.book} muted={muted} onDone={next} />
        : <SegmentView key={key} segment={segment!} offset={at.offset} muted={muted} onDone={next} />}
    </div>
  );
};

export default KidsChannelPlayer;
