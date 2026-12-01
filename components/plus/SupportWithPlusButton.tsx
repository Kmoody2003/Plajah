// components/plus/SupportWithPlusButton.tsx — "Support with Plajah+" on creator pages and creator shops.
// Shows only when the creator can be backed right now (server check), never on your own page.
import React, { useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { auth } from '../../services/firebase';
import { supportable, openPlusSupport } from '../../services/payments/plusSupport';

export interface SupportWithPlusButtonProps {
  creatorUid?: string | null;
  /** 'full' = wide pill (profile action column), 'compact' = small pill (shop top bar). */
  variant?: 'full' | 'compact';
  className?: string;
}

export default function SupportWithPlusButton({ creatorUid, variant = 'full', className = '' }: SupportWithPlusButtonProps) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    setOk(false);
    if (!creatorUid || creatorUid === auth.currentUser?.uid) return;
    let live = true;
    supportable(creatorUid).then(r => { if (live) setOk(r.ok); });
    return () => { live = false; };
  }, [creatorUid]);
  if (!ok || !creatorUid) return null;
  const base = 'inline-flex items-center justify-center gap-2 rounded-full text-white font-black uppercase tracking-widest shadow-lg hover:brightness-110 transition-all';
  const size = variant === 'compact' ? 'h-[42px] px-4 text-[9px] shrink-0' : 'w-full px-4 py-2 text-[9px]';
  return (
    <button type="button" onClick={() => openPlusSupport(creatorUid)} title="Back this creator with your Plajah+ plan"
      className={`${base} ${size} ${className}`}
      style={{ background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))', boxShadow: 'var(--pj-glow-brand)' }}>
      <Heart size={13} /> {variant === 'compact' ? 'Support' : 'Support with Plajah+'}
    </button>
  );
}
