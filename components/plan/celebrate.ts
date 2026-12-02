// Plajah Plan — the "finish" moment: a soft chime and a small burst in brand colours.
// Both respect the person's settings; the burst also respects prefers-reduced-motion.

let ctx: AudioContext | null = null;

export function chime(kind: 'small' | 'big' = 'small'): void {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = ctx || new AC();
    const now = ctx!.currentTime;
    const notes = kind === 'big' ? [659.25, 783.99, 987.77, 1318.5] : [783.99, 1174.66];
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator(), g = ctx!.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t = now + i * 0.07;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(ctx!.destination);
      o.start(t); o.stop(t + 0.55);
    });
  } catch { /* audio blocked: the visual still plays */ }
}

const BRAND = ['#FF8C00', '#D40055', '#00DAF3', '#D0BCFF', '#6B0099'];

export function burst(x: number, y: number, count = 14, color?: string): void {
  if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const cols = color ? [color, ...BRAND] : BRAND;
  for (let i = 0; i < count; i++) {
    const b = document.createElement('span');
    b.className = 'pl-bit';
    b.style.background = cols[i % cols.length];
    b.style.left = `${x}px`; b.style.top = `${y}px`;
    document.body.appendChild(b);
    const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * (count > 20 ? 170 : 75);
    const anim = b.animate(
      [{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * v}px, ${Math.sin(a) * v + 40}px) rotate(${Math.random() * 540}deg)`, opacity: 0 }],
      { duration: 700 + Math.random() * 500, easing: 'cubic-bezier(.2,.8,.3,1)' },
    );
    anim.onfinish = () => b.remove();
  }
}

export const CHEERS = ['Nice work.', 'One less thing.', "That's momentum.", 'Crossed off.', 'Good one.', 'Done and done.'];
export const pickCheer = () => CHEERS[Math.floor(Math.random() * CHEERS.length)];
