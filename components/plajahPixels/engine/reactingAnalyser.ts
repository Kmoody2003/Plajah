// The "Reacts to music" slider: the same analyser with its readings turned up or down, for every kind of look alike.
import { useMemo, useRef } from 'react';

/** 0-100, where 50 is as made, 0 hears nothing and 100 hears twice as much. */
export function useReactingAnalyser(real: AnalyserNode, amount = 50): AnalyserNode {
  const gain = useRef(1); gain.current = amount / 50;
  return useMemo(() => {
    const freq = (a: Uint8Array<ArrayBuffer>) => { real.getByteFrequencyData(a); const g = gain.current; if (g !== 1) for (let i = 0; i < a.length; i++) a[i] = Math.min(255, a[i] * g); };
    const wave = (a: Uint8Array<ArrayBuffer>) => { real.getByteTimeDomainData(a); const g = gain.current; if (g !== 1) for (let i = 0; i < a.length; i++) a[i] = Math.max(0, Math.min(255, 128 + (a[i] - 128) * g)); };
    return new Proxy(real, {
      get(t, p) { if (p === 'getByteFrequencyData') return freq; if (p === 'getByteTimeDomainData') return wave; const v = (t as any)[p]; return typeof v === 'function' ? v.bind(t) : v; },
      set(t, p, v) { (t as any)[p] = v; return true; },
    });
  }, [real]);
}
