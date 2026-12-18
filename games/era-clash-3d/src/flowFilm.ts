// flowFilm.ts — the opening as a film cut from Kenne's Google Flow clips (?intro=film), to set beside the in-engine
// opening. Each of the 13 beats (docs/era-clash-3d-flow-performance.md I01–I13) is one 8 s mp4: Sayo speaking her
// line on camera for 2.5 s, then the action shot under her voice, the action clip's own sound mixed beneath.
// The beats are cut offline (scripts/eraclash3d/flowFilm.sh) into public/games/era-clash/3d/assets/film/.

import { LINES, SAYO_INTRO_IDS } from './narration';

const BASE = '/games/era-clash/3d/assets/film/';

/** Sayo's lines, shown as captions; the voice is in the clips. */
export const FILM_LINES = SAYO_INTRO_IDS.map((id) => LINES[id].text);

export function filmWanted(params: URLSearchParams): boolean {
  return params.get('intro') === 'film';
}

/**
 * Plays the 13 beats back to back over the page; resolves when the last one ends or the player skips (Esc, Enter,
 * Space, the pad's B, or the button). Two video elements alternate so the next beat is already buffered at each cut.
 */
export function playFlowFilm(): Promise<void> {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.id = 'flowFilm';
    root.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#000;display:flex;align-items:center;justify-content:center';
    const mk = () => {
      const v = document.createElement('video');
      v.playsInline = true; v.preload = 'auto';
      v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0';
      root.appendChild(v);
      return v;
    };
    const vids = [mk(), mk()];
    const cap = document.createElement('div');
    cap.style.cssText = 'position:absolute;left:8vw;right:8vw;bottom:7vh;text-align:center;color:#f6ecd8;font:500 clamp(16px,2.1vw,28px)/1.35 Georgia,serif;text-shadow:0 2px 6px #000,0 0 18px #000;transition:opacity .3s';
    root.appendChild(cap);
    const skipBtn = document.createElement('button');
    skipBtn.textContent = 'Skip ›';
    skipBtn.style.cssText = 'position:absolute;right:3vw;top:3vh;min-height:44px;padding:10px 20px;border:1px solid #f0c46aaa;border-radius:6px;background:#000a;color:#f6ecd8;font:600 15px system-ui,sans-serif;cursor:pointer';
    root.appendChild(skipBtn);
    document.body.appendChild(root);

    let idx = -1, ended = false, padRaf = 0;
    const src = (i: number) => `${BASE}I${String(i + 1).padStart(2, '0')}.mp4`;
    const end = () => {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(padRaf);
      removeEventListener('keydown', onKey, true);
      for (const v of vids) { v.pause(); v.removeAttribute('src'); v.load(); }
      root.remove();
      resolve();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); end(); }
    };
    addEventListener('keydown', onKey, true);
    skipBtn.addEventListener('click', end);
    const padPoll = () => {
      for (const p of navigator.getGamepads?.() ?? []) if (p?.buttons[1]?.pressed) { end(); return; }
      padRaf = requestAnimationFrame(padPoll);
    };
    padRaf = requestAnimationFrame(padPoll);

    const next = () => {
      if (ended) return;
      idx++;
      if (idx >= FILM_LINES.length) { end(); return; }
      const cur = vids[idx % 2], other = vids[(idx + 1) % 2];
      if (!cur.src) cur.src = src(idx);
      cur.style.opacity = '1'; other.style.opacity = '0';
      other.pause();
      cap.textContent = FILM_LINES[idx];
      // advance once per beat: on 'ended', or at the last frame (a clip whose audio runs past its picture can sit at
      // its end without ever firing 'ended')
      const beat = idx;
      const advance = () => { if (beat === idx) next(); };
      cur.onended = advance;
      cur.onerror = advance;   // a missing beat is skipped, never a stall
      cur.ontimeupdate = () => { if (cur.duration && cur.currentTime >= cur.duration - 0.08) advance(); };
      void cur.play().catch(() => {
        // autoplay with sound refused (no gesture yet): play muted rather than stop the film
        cur.muted = true; void cur.play().catch(next);
      });
      // buffer the following beat in the hidden element
      if (idx + 1 < FILM_LINES.length) { other.src = src(idx + 1); other.load(); }
    };
    next();
  });
}
