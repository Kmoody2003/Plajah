/**
 * PlajahForgeView — Plajah Forge as its own destination (side pillar › Creator Tools). Forge is the brand
 * for Plajah's generative work; Photos › Made shows the same workspace and the same history.
 */
import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { PhotosMade } from '../make/appMake';

export default function PlajahForgeView({ onBack }: { onBack: () => void }) {
  return (
    <div className="w-full min-h-full px-2 sm:px-4 pt-3 pb-28 flex flex-col gap-2">
      <button
        type="button"
        onClick={onBack}
        className="self-start h-8 px-3 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5"
        style={{ borderColor: 'var(--pj-border)', color: 'var(--pj-text-2)', background: 'var(--pj-glass-2)' }}
      >
        <ArrowLeft size={14} /> Back
      </button>
      <PhotosMade />
    </div>
  );
}
