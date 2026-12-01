import React from 'react';
import { FlaskConical } from 'lucide-react';

// The one Early Access / Beta warning. Shown where people decide to join or sign in
// (landing page + sign-in/sign-up form) and in Settings → Early access & previews —
// never pinned over the live app.

const COPY = 'Plajah is in early access. Some features are still being built, things may change or break, and we fix issues as you report them.';

const EarlyAccessNotice: React.FC<{ variant?: 'inline' | 'card'; className?: string }> = ({ variant = 'inline', className = '' }) => {
  if (variant === 'card') {
    return (
      <div className={`rounded-3xl border border-[#FF8C00]/25 bg-[#FF8C00]/[0.06] p-4 flex items-start gap-3 ${className}`} role="note">
        <span className="w-9 h-9 rounded-xl bg-[#FF8C00]/15 text-[#FF8C00] flex items-center justify-center shrink-0"><FlaskConical size={17} /></span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-white">
            Early access
            <span className="text-[9px] font-black uppercase tracking-[0.12em] text-[#FF8C00] bg-[#FF8C00]/15 px-1.5 py-0.5 rounded-full">Beta</span>
          </p>
          <p className="text-xs text-white/60 leading-relaxed mt-1">{COPY}</p>
        </div>
      </div>
    );
  }
  return (
    <div className={`w-full max-w-md flex items-start gap-2 rounded-xl border border-[#FF8C00]/30 bg-black/55 backdrop-blur-md px-3 py-2.5 text-left ${className}`} role="note">
      <FlaskConical size={14} className="text-[#FF8C00] shrink-0 mt-0.5" />
      <p className="text-[11px] text-white/80 leading-snug">
        <span className="font-black text-[#FF8C00] uppercase tracking-wider mr-1">Early access · Beta</span>
        {COPY}
      </p>
    </div>
  );
};

export default EarlyAccessNotice;
