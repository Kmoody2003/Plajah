// components/make/MakeDock.tsx — lives once in App. Rooms call openMake(); Alt+Space opens the Spark Bar
// over whatever room registered the latest context. The bar's expand button opens the full Thread.
import React, { useEffect, useRef, useState } from 'react';
import { MAKE_OPEN_EVENT, MAKE_ROOM_EVENT, makeDockReady, currentMakeRoom, type MakeOpenRequest } from '../../services/make/open';
import ForgeEmbeddedDock from '../forge/ForgeEmbeddedDock';
import SparkBar from './SparkBar';

let n = 0; // remount key per open

export default function MakeDock({ fallback = { context: { source: 'app' } } }: { fallback?: MakeOpenRequest }) {
  const [req, setReq] = useState<(MakeOpenRequest & { n: number }) | null>(null);
  // The room the user is in (latest openMake / registerMakeRoom). A ref, so Alt+Space never sees a stale room.
  const last = useRef<MakeOpenRequest>(currentMakeRoom() ?? fallback);

  useEffect(() => {
    const open = (e: Event) => { const d = (e as CustomEvent<MakeOpenRequest>).detail; last.current = d; setReq({ ...d, n: ++n }); };
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'Space') {
        e.preventDefault();
        const room = last.current;
        setReq(r => (r ? null : { ...room, surface: 'bar', n: ++n }));
      }
    };
    const room = (e: Event) => { last.current = (e as CustomEvent<MakeOpenRequest>).detail; };
    window.addEventListener(MAKE_OPEN_EVENT, open);
    window.addEventListener(MAKE_ROOM_EVENT, room);
    window.addEventListener('keydown', key);
    const early = makeDockReady();
    if (early) { last.current = early; setReq({ ...early, n: ++n }); }
    return () => { window.removeEventListener(MAKE_OPEN_EVENT, open); window.removeEventListener(MAKE_ROOM_EVENT, room); window.removeEventListener('keydown', key); };
  }, []);

  if (!req) return null;
  const close = () => setReq(null);
  if ((req.surface ?? 'thread') === 'bar') {
    return <SparkBar key={req.n} ctx={req.context} onUse={req.onUse} useLabel={req.useLabel} onClose={close}
      onExpand={text => setReq({ ...req, surface: 'thread', text, n: req.n + 1000 })} />;
  }
  return (
    <div role="dialog" aria-modal="true" aria-label="Plajah Forge" className="fixed inset-0 z-[10060] bg-black/70 backdrop-blur-sm p-0 sm:p-6">
      <div className="h-full w-full sm:rounded-3xl overflow-hidden border border-white/[0.1]">
        <ForgeEmbeddedDock key={req.n} ctx={req.context} onUse={req.onUse} useLabel={req.useLabel} onClose={close} initialText={req.text} />
      </div>
    </div>
  );
}
