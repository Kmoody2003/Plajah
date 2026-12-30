import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { loginWithGoogle, loginWithTwitter, loginWithFacebook, loginWithMicrosoft, auth } from '../services/backendService';
import { Mail, GraduationCap, User as UserIcon, HeartHandshake, KeyRound, Search, Briefcase, BadgeCheck, Clapperboard, Wand2, X, Microscope, Users } from 'lucide-react';
import { askResearch } from '../services/museion/open';
import { type PortalEntry, PORTALS, beginPortalSignIn, consumePortalSignIn } from '../services/portalEntry';
import { GoogleIcon, FacebookIcon, MicrosoftIcon, XIcon } from './ui/ProviderIcons';
import SignInPrompt from './SignInPrompt';
import AuthExperience from './AuthExperience';
import type { OrgDoor } from './landing/OrgDoors';
import SignInStage, { type StageProvider } from './landing/SignInStage';
import LandingClips from './landing/LandingClips';
// Lazy: the Elevate door pulls org services; only loaded when someone opens it.
const ElevateGateway = lazy(() => import('./elevate/ElevateGateway'));

interface LandingPageProps {
  onEnter: () => void;
  onVisitUser?: (uid: string) => void;
  /** A door (Academia / Elevate / Business & Work / Productions) for someone signed in → its hub. */
  onEnterPortal?: (entry: PortalEntry) => void;
  /** Signed-in visit: show the 5-second door chooser, then onEnter (their regular home). */
  chooser?: boolean;
  onDismissChooser?: () => void;
  /** Where the chooser goes if nothing is picked ("Elevate" for Elevate people). */
  homeLabel?: string;
}

const CHOOSER_SECONDS = 5;

/** Signed-in visit to plajah.com: pick a door within five seconds, or go to your regular home. */
const DoorChooser: React.FC<{ name: string; homeLabel: string; onPick: (entry: PortalEntry) => void; onHome: () => void; onStay: () => void }> = ({ name, homeLabel, onPick, onHome, onStay }) => {
  const [left, setLeft] = useState(CHOOSER_SECONDS);
  const homeRef = useRef(onHome);
  homeRef.current = onHome;
  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => {
      const remaining = CHOOSER_SECONDS - Math.floor((Date.now() - started) / 1000);
      if (remaining <= 0) { clearInterval(id); homeRef.current(); return; }
      setLeft(remaining);
    }, 200);
    return () => clearInterval(id);
  }, []);
  const icons = { personal: UserIcon, academia: GraduationCap, research: Microscope, elevate: HeartHandshake, business: Briefcase, productions: Clapperboard } as const;
  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      className="fixed inset-x-0 bottom-0 z-[120] px-3 pb-[max(12px,env(safe-area-inset-bottom))] pointer-events-none"
      role="dialog"
      aria-label="Where to?"
    >
      <div className="pointer-events-auto mx-auto w-full max-w-xl rounded-[28px] border border-white/15 bg-[#0d0612]/95 backdrop-blur-xl shadow-[0_-20px_60px_rgba(0,0,0,0.7)] p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-left">
            <p className="text-[12px] font-semibold text-white/55">Welcome back</p>
            <h2 className="text-lg font-black text-white truncate">Where to, {name.split(' ')[0]}?</h2>
          </div>
          <button onClick={onStay} className="shrink-0 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 grid place-items-center text-white" aria-label="Stay on this page"><X size={16} /></button>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 sm:gap-2 mt-3">
          {PORTALS.map(d => {
            const Icon = icons[d.key];
            return (
              <button
                key={d.key}
                onClick={() => (d.key === 'personal' ? onPick({ portal: 'personal' }) : onPick({ portal: d.key, intent: 'hub' }))}
                className="flex flex-col items-center gap-1.5 rounded-2xl border p-2 sm:p-2.5 min-h-[76px] active:scale-95 transition-all hover:bg-white/[0.06]"
                style={{ borderColor: `${d.color}55`, background: `${d.color}14` }}
              >
                <span className="w-9 h-9 rounded-xl grid place-items-center" style={{ background: `${d.color}2a`, color: d.color }}><Icon size={18} /></span>
                <span className="text-[11px] font-bold leading-tight text-white text-center">{d.label}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <motion.div className="h-full bg-gradient-to-r from-[#6B0099] via-[#D40055] to-[#FF8C00]" initial={{ width: '0%' }} animate={{ width: '100%' }} transition={{ duration: CHOOSER_SECONDS, ease: 'linear' }} />
          </div>
          <button onClick={onHome} className="shrink-0 text-[12px] font-semibold text-white/75 hover:text-white">
            {homeLabel === 'Elevate' ? 'Elevate' : 'Home'} in {left}s →
          </button>
        </div>
      </div>
    </motion.div>
  );
};

/** Light or dark, from the theme class App puts on <body> (light is the default under Auto). */
const useLandingTone = (): 'light' | 'dark' => {
  const read = () => (typeof document !== 'undefined' && /\btheme-(light|pastel)\b/.test(document.body.className) ? 'light' : 'dark');
  const [tone, setTone] = useState<'light' | 'dark'>(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setTone(read()));
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return tone;
};

// ── Identity providers ────────────────────────────────────────────────────────
// Keyed by Firebase providerId so a button can tell whether the CURRENT session already
// belongs to it — that's what turns "sign in with Google" into "you're in, come on through".

const PROVIDERS = [
  { id: 'google.com',    label: 'Google',      Icon: GoogleIcon,    circle: '#ffffff', fg: '#000000' },
  { id: 'facebook.com',  label: 'Facebook',    Icon: FacebookIcon,  circle: '#1877F2', fg: '#ffffff' },
  { id: 'microsoft.com', label: 'Microsoft',   Icon: MicrosoftIcon, circle: '#2f2f2f', fg: '#ffffff' },
  { id: 'twitter.com',   label: 'X (Twitter)', Icon: XIcon,         circle: '#000000', fg: '#ffffff' },
] as const;

const PROVIDER_FN: Record<string, () => Promise<any>> = {
  'google.com': () => loginWithGoogle(),
  'facebook.com': loginWithFacebook,
  'microsoft.com': loginWithMicrosoft,
  'twitter.com': loginWithTwitter,
};

// ── Landing Page ────────────────────────────────────────────────────────────────

const LandingPage: React.FC<LandingPageProps> = ({ onEnter, onEnterPortal, chooser, onDismissChooser, homeLabel = 'your home' }) => {
  const tone = useLandingTone();
  const [showStudent, setShowStudent] = useState(false);
  // Plajah Elevate door: claim a pre-provisioned church/ministry account, find & join one, or set one up.
  // A join link / QR (?elevateJoin=<org>[&claim=1&member=ID]) opens the door straight away, targeted at that org.
  const [elevateLink] = useState(() => {
    if (typeof window === 'undefined') return null;
    const q = new URLSearchParams(window.location.search);
    const key = q.get('elevateJoin');
    return key ? { orgKey: key, mode: (q.get('claim') ? 'claim' : 'join') as 'claim' | 'join', memberNumber: q.get('member') || undefined } : null;
  });
  const [elevate, setElevate] = useState<null | 'home' | 'claim' | 'join' | 'create'>(() => elevateLink?.mode || null);
  // App.tsx also parsed the link; tell it the landing page handled it so it does not open a second door after Enter.
  const settleElevate = () => { setElevate(null); try { window.dispatchEvent(new CustomEvent('plajah:elevate-gateway-handled')); const u = new URL(window.location.href); ['elevateJoin', 'claim', 'member'].forEach(k => u.searchParams.delete(k)); window.history.replaceState({}, '', u.toString()); } catch { /* */ } };
  const openElevateOrg = (orgId: string) => { settleElevate(); onEnter(); setTimeout(() => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'ORG_HUB', params: { orgId, fromElevate: true } } })), 400); };
  const createElevateOrg = () => { settleElevate(); onEnter(); setTimeout(() => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'ORG_HUB', params: { create: true, fromElevate: true } } })), 400); };
  const [authMode, setAuthMode] = useState<'REGISTER' | 'SIGN_IN' | null>(null);
  // The door whose sign-in is open, so a successful sign-in lands in that door's hub.
  const [authPortal, setAuthPortal] = useState<PortalEntry | null>(null);
  // Someone can legitimately be looking at this page while already signed in — the Back
  // button walks history down to the first entry, which is LANDING. Signing in AGAIN as the
  // same account is a no-op for Firebase's auth listener, so the old page just sat there.
  // Knowing about the live session lets us offer "Continue as …" and enter directly.
  const [signedIn, setSignedIn] = useState<{ name: string; photo: string; providers: string[] } | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  // Phone clips are a portrait crop; chosen once (same rule index.html uses to preload the poster).
  const [clipTier] = useState<'d' | 'm'>(() => (typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches ? 'm' : 'd'));

  // auth.onAuthStateChanged, not the app's onAuthUpdate wrapper: the wrapper re-syncs the
  // user's Firestore profile on every subscription, and this component only wants to LOOK.
  useEffect(() => auth.onAuthStateChanged(u => setSignedIn(u && !u.isAnonymous ? {
    name: u.displayName || u.email || 'your account',
    photo: u.photoURL || '',
    providers: (u.providerData || []).map(p => p?.providerId).filter(Boolean) as string[],
  } : null)), []);

  // Every provider button routes through here. Two things it guarantees that the raw
  // login helpers do not:
  //   1. If a session already exists, we never open a popup at all — clicking Google when
  //      you're already signed in with Google just takes you back in.
  //   2. After a successful popup we call onEnter() ourselves. Firebase only fires
  //      onAuthStateChanged when the USER changes, so re-authenticating the account you're
  //      already in resolves silently — which is exactly why the page used to sit there.
  const runProvider = (id: string, fn: () => Promise<any>) => async () => {
    setAuthError('');
    onDismissChooser?.();
    consumePortalSignIn(); // a provider button is the general way in, not a door
    if (signedIn) {
      // Already signed in with this exact provider → there is nothing to do but go in.
      if (signedIn.providers.includes(id)) { onEnter(); return; }
      // A different provider means "switch account", which is a real sign-in — fall through.
    }
    setBusyProvider(id);
    try {
      await fn();
      if (auth.currentUser) onEnter();
    } catch (e: any) {
      setAuthError(e?.message || 'Sign-in failed. Please try again.');
    } finally {
      setBusyProvider(null);
    }
  };

  // A door tap: already signed in → that hub now; otherwise sign in first, then the hub.
  const openDoor = (entry: PortalEntry, mode: 'SIGN_IN' | 'REGISTER' = 'SIGN_IN') => {
    onDismissChooser?.();
    if (signedIn && onEnterPortal) { onEnterPortal(entry); return; }
    beginPortalSignIn(entry);
    setAuthPortal(entry);
    setAuthMode(mode);
  };
  // Elevate's claim / join / set-up flows run in the gateway (it signs people in along the way).
  const openElevateFlow = (mode: 'home' | 'claim' | 'join' | 'create') => {
    onDismissChooser?.();
    if (signedIn && onEnterPortal && mode !== 'home') { onEnterPortal({ portal: 'elevate', intent: mode }); return; }
    if (!signedIn && mode !== 'home') beginPortalSignIn({ portal: 'elevate', intent: mode, orgKey: elevateLink?.orgKey, memberNumber: elevateLink?.memberNumber });
    setElevate(mode);
  };

  // The five entry points. Each opens its room of choices inside the sign-in glass.
  const doors: OrgDoor[] = [
    {
      key: 'academia', brand: 'Academia', noun: 'School', who: 'Students, teachers & families',
      color: '#3FB98E', tint: '#86EFAC', Icon: GraduationCap, welcome: 'Welcome to class',
      choices: [
        { label: 'I’m a student', hint: 'Sign in with the code or account your teacher gave you', Icon: UserIcon,
          onPick: () => { if (signedIn && onEnterPortal) { onDismissChooser?.(); onEnterPortal({ portal: 'academia', intent: 'student' }); return; } beginPortalSignIn({ portal: 'academia', intent: 'student' }); setShowStudent(true); } },
        { label: 'I’m a teacher or school staff', hint: 'Classes, lessons, grades and family updates', Icon: Mail,
          onPick: () => openDoor({ portal: 'academia', intent: 'teacher' }) },
      ],
      extras: [{ label: 'Take a tour — no sign-up', onPick: () => { onEnter(); setTimeout(() => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'ACADEMIA_DEMOS' } })), 500); } }],
    },
    {
      key: 'research', brand: 'Research', noun: 'Lab', who: 'Researchers, scientists & engineers',
      color: '#D97706', tint: '#FCD34D', Icon: Microscope, welcome: 'Welcome to the lab',
      choices: [
        { label: signedIn ? 'Open my research' : 'Start or open my research', hint: 'Plan it, run it, write it up, and keep the credit', Icon: Microscope, onPick: () => openDoor({ portal: 'research', intent: 'hub' }) },
        { label: 'A colleague gave me a code', hint: 'Join their project and work on it together', Icon: Users, onPick: () => openDoor({ portal: 'research', intent: 'join' }) },
      ],
      extras: [{ label: 'Try the tools, no sign-up', onPick: () => { onEnter(); setTimeout(() => { askResearch(); window.dispatchEvent(new CustomEvent('plajah:open-experience', { detail: { slug: 'museion' } })); }, 500); } }],
    },
    {
      key: 'elevate', brand: 'Elevate', noun: 'Faith, Causes & Nonprofit', who: 'Members, staff & volunteers',
      color: '#8B5CF6', tint: '#C4B5FD', Icon: HeartHandshake, welcome: 'Welcome to your community',
      choices: [
        { label: 'My organization added me', hint: 'Claim your account with your member ID or email', Icon: KeyRound, onPick: () => openElevateFlow('claim') },
        { label: 'Find & join my organization', hint: 'Churches, charities, cultural groups & nonprofits', Icon: Search, onPick: () => openElevateFlow('join') },
      ],
      extras: [
        { label: signedIn ? 'Open my Elevate hub' : 'Already a member? Sign in', onPick: () => openDoor({ portal: 'elevate', intent: 'hub' }) },
        { label: 'Set up an organization', onPick: () => openElevateFlow('create') },
      ],
    },
    {
      key: 'business', brand: 'Business', noun: 'Work', who: 'Owners & employees',
      color: '#0EA5C6', tint: '#A5F3FC', Icon: Briefcase, welcome: 'Welcome to work',
      choices: [
        { label: signedIn ? 'Open my business' : 'I own or run a business', hint: 'Storefront, staff, sales and payroll', Icon: Briefcase, onPick: () => openDoor({ portal: 'business', intent: 'owner' }) },
        { label: signedIn ? 'Open my workplace' : 'I work for a business', hint: 'Use the seat your employer set up — clock in, shifts, pay', Icon: BadgeCheck, onPick: () => openDoor({ portal: 'business', intent: 'employee' }) },
      ],
    },
    {
      key: 'productions', brand: 'Productions', noun: 'Studio', who: 'Creators, crews & film',
      color: '#E11D8F', tint: '#F9A8D4', Icon: Clapperboard, welcome: 'Welcome to the studio',
      choices: [
        { label: 'Creators hub', hint: 'Music, video, books and live — make it and release it', Icon: Wand2, onPick: () => openDoor({ portal: 'productions', intent: 'creators' }) },
        { label: 'Film production', hint: 'Take a film from script to screen with your crew', Icon: Clapperboard, onPick: () => openDoor({ portal: 'productions', intent: 'film' }) },
      ],
    },
  ];

  const providers: StageProvider[] = PROVIDERS.map(({ id, label, Icon, circle, fg }) => ({
    id, label, Icon, bg: circle, fg,
    busy: busyProvider === id,
    current: !!signedIn?.providers.includes(id),
    onPick: runProvider(id, () => PROVIDER_FN[id]()),
  }));

  return (
    <div className="relative min-h-screen w-full overflow-hidden">
      <SignInStage
        tone={tone}
        doors={doors}
        providers={providers}
        anyBusy={!!busyProvider}
        onEmail={() => { setAuthPortal(null); consumePortalSignIn(); setAuthMode('SIGN_IN'); }}
        onEnterWithout={onEnter}
        signedIn={signedIn}
        onContinue={onEnter}
        error={authError}
        background={<LandingClips tier={clipTier} />}
      />

      <AnimatePresence>
        {chooser && signedIn && !authMode && !elevate && (
          <DoorChooser
            name={signedIn.name}
            homeLabel={homeLabel}
            onPick={(entry) => openDoor(entry)}
            onHome={onEnter}
            onStay={() => onDismissChooser?.()}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showStudent && <SignInPrompt action="learn" initialMode="STUDENT" onClose={() => { setShowStudent(false); if (!auth.currentUser) consumePortalSignIn(); }} />}
      </AnimatePresence>

      {elevate && (
        <Suspense fallback={null}>
          <ElevateGateway initialMode={elevate} orgKey={elevateLink?.orgKey} initialMemberNumber={elevateLink?.memberNumber} signedIn={!!signedIn} onClose={settleElevate} onOpenOrg={openElevateOrg} onCreate={createElevateOrg} />
        </Suspense>
      )}

      <AnimatePresence>
        {authMode && <AuthExperience initialMode={authMode} onClose={() => { setAuthMode(null); setAuthPortal(null); consumePortalSignIn(); }} onAuthenticated={() => { if (authPortal && onEnterPortal) onEnterPortal(authPortal); else onEnter(); }} />}
      </AnimatePresence>

    </div>
  );
};

export default LandingPage;
