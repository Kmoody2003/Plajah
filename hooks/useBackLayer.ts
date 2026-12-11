import { useEffect, useRef } from 'react';

// In-screen Back layers for the Android hardware / gesture back button.
//
// Some screens keep their own sub-screens in component state instead of app history — the Games
// page opens a game by flipping a useState, a game flips between its gallery, setup and play
// screens the same way. useHardwareBack only knows app history, so a Back press inside a game
// skipped every one of those layers and popped the whole Games view (landing on Front Row).
//
// A screen calls useBackLayer(isOpen, close) for each layer it owns. On a back press the newest
// open layer closes and the press stops there.
//
// "Newest" is decided by when the layer opened during RENDER, not when its effect ran. React runs
// a child's effects before its parent's, so effect order would put the Games page's "close the
// game" layer above the game's own menu layers whenever both open in one commit (a game launched
// a second time, its lazy chunk already cached). Render order is parent → child, which is the
// stacking we want: the game's menus sit above the Games page that hosts the game.

type Layer = { seq: number; close: () => void };
const open = new Set<Layer>();
let nextSeq = 1;
let installed = false;

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('plajah:hardware-back', (e) => {
    if (e.defaultPrevented || open.size === 0) return;
    let top: Layer | null = null;
    for (const l of open) if (!top || l.seq > top.seq) top = l;
    if (!top) return;
    e.preventDefault();
    top.close();
  });
}

export function useBackLayer(active: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  // Stamp the moment this layer opened, in render order.
  const seqRef = useRef(0);
  const wasActive = useRef(false);
  if (active && !wasActive.current) seqRef.current = nextSeq++;
  wasActive.current = active;

  useEffect(() => {
    if (!active) return;
    install();
    const layer: Layer = { seq: seqRef.current, close: () => closeRef.current() };
    open.add(layer);
    return () => { open.delete(layer); };
  }, [active]);
}
