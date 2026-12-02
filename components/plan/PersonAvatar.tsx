import React, { createContext, useContext } from 'react';
import type { PlanPerson } from '../../services/plan/model';

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';
const GRADS = [
  'linear-gradient(135deg,#6B0099,#D40055)', 'linear-gradient(135deg,#D40055,#FF8C00)',
  'linear-gradient(135deg,#6B0099,#00DAF3)', 'linear-gradient(135deg,#4B0070,#8A3FD1)', 'linear-gradient(135deg,#007E92,#00B4CC)',
];
const gradFor = (n: string) => GRADS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % GRADS.length];

/** The app passes Plajah's UserAvatar here (components/plan/PlanView.tsx); without it, photo or initials. */
export type AvatarRenderer = (p: { uid?: string; src?: string; alt: string; fallback: React.ReactNode }) => React.ReactNode;
export const PlanAvatarContext = createContext<AvatarRenderer | null>(null);

/** A face for a person on a task: their Plajah avatar when known, otherwise initials on a brand gradient. */
export function PersonAvatar({ person, size = 28 }: { person: PlanPerson; size?: number }) {
  const render = useContext(PlanAvatarContext);
  const fb = <span>{initials(person.name)}</span>;
  let inner: React.ReactNode = fb;
  if (render && (person.uid || person.photoURL)) inner = render({ uid: person.uid, src: person.photoURL, alt: person.name, fallback: fb });
  else if (person.photoURL) inner = <img src={person.photoURL} alt={person.name} />;
  return (
    <span className="pl-av" title={person.name} style={{ width: size, height: size, background: gradFor(person.name), fontSize: Math.round(size * 0.38) }}>
      {inner}
    </span>
  );
}
