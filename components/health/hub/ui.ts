// Shared looks for the Health & Fitness screens (Plajah design language: glass on #020202, purple to magenta).
export const card = 'rounded-3xl border border-white/10 bg-white/[0.045]';
export const grad = 'bg-gradient-to-br from-[#6B0099] to-[#D40055]';
export const muted = 'text-[#A9A7B8]';
export const pillBase = 'inline-flex shrink-0 items-center justify-center gap-2 h-11 px-5 rounded-full text-sm font-semibold transition-colors disabled:opacity-40';
export const ghost = `${pillBase} border border-white/20 bg-white/[0.06] text-white hover:bg-white/[0.12]`;
export const primary = `${pillBase} ${grad} text-white hover:brightness-110`;
export const chip = (on: boolean) =>
  `shrink-0 h-10 px-4 rounded-full border text-sm font-medium transition-colors ${on
    ? 'bg-white border-white text-[#0B0B10]'
    : 'border-white/15 text-[#DAD8E6] hover:border-white/40'}`;
export const searchBox = 'w-full h-12 pl-12 pr-11 rounded-full border border-white/15 bg-white/[0.05] text-base text-white placeholder:text-[#8E8C9E] focus:outline-none focus:border-[#D40055]';
