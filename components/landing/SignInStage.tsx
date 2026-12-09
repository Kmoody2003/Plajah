import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, Loader2, Mail, User } from 'lucide-react';
import Logo from '../Logo';
import type { OrgDoor } from './OrgDoors';
import '../../styles/landing-signin.css';

/**
 * The landing page's sign-in: one tagline, one Sign in, and a frosted-glass menu with the entry
 * points as circles with their names: For Me first, then Academia, Elevate, Business, Productions.
 * Desktop — the Sign in pill grows into a glass dock. Phone — a glass sheet rises out of the
 * bottom button. Tapping a circle turns the same glass into that door's choices.
 * For Me opens the personal providers + email. "Enter without signing in" stays on both.
 */

export const TAGLINE = 'Think it. Make it real.';
/** Every visit opens on TAGLINE; after that one of these (any, TAGLINE included) is picked at random every 20 s. */
export const TAGLINES = [
  TAGLINE,
  'The world’s next stage',
  'Where dreams come to manifest',
  'Imagination lives here',
  'Where your brilliance is allowed to shine',
  'Express yourself fearlessly',
  'The platform that believes you can change the world',
  'What you create deserves a space',
];
export const TAGLINE_ROTATE_MS = 20000;

/** The line on show: starts on TAGLINE, then a random different one each interval (not while the tab is hidden). */
const useRotatingTagline = () => {
  const [text, setText] = useState(TAGLINE);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setText((cur) => {
        const pool = TAGLINES.filter((t) => t !== cur);
        return pool[Math.floor(Math.random() * pool.length)];
      });
    }, TAGLINE_ROTATE_MS);
    return () => window.clearInterval(id);
  }, []);
  return text;
};

/** Two beats ("Think it. Make it real."): on a phone each gets its own line, so it never breaks mid-phrase. */
const TaglineText: React.FC<{ text: string }> = ({ text }) => {
  const i = text.indexOf('. ');
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i + 1)} <span className="pj-ld-beat">{text.slice(i + 2)}</span></>;
};

const Tagline = () => {
  const text = useRotatingTagline();
  const reduce = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={text}
        className={text.length > 30 ? 'pj-ld-line pj-ld-long' : 'pj-ld-line'}
        initial={{ opacity: 0, y: reduce ? 0 : 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: reduce ? 0 : -8 }}
        transition={{ duration: reduce ? 0.01 : 0.5 }}
      >
        <TaglineText text={text} />
      </motion.span>
    </AnimatePresence>
  );
};

export interface StageProvider {
  id: string;
  label: string;
  Icon: React.ComponentType<{ size?: number; className?: string }>;
  /** Circle background (CSS colour). */
  bg: string;
  fg?: string;
  busy: boolean;
  current: boolean;
  onPick: () => void;
}

interface Props {
  tone: 'light' | 'dark';
  doors: OrgDoor[];
  providers: StageProvider[];
  anyBusy: boolean;
  onEmail: () => void;
  onEnterWithout: () => void;
  signedIn: { name: string; photo: string } | null;
  onContinue: () => void;
  error?: string;
  /** The background layer (video, photo…); the vignette is drawn here on top of it. */
  background: React.ReactNode;
}

const usePhone = () => {
  const q = '(max-width: 639px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
};

const SPRING = { type: 'spring', damping: 30, stiffness: 320, mass: 0.9 } as const;

/** The individual's way in. It leads the list, ahead of the organisation doors. */
const ME = { key: 'me', brand: 'For Me', who: 'Just you, no organization needed', color: 'linear-gradient(135deg, #6B0099 0%, #D40055 55%, #FF8C00 100%)', Icon: User };

const DoorRow: React.FC<{ door: Pick<OrgDoor, 'key' | 'brand' | 'who' | 'color' | 'Icon'>; i: number; onOpen: () => void }> = ({ door, i, onOpen }) => (
  <motion.button
    type="button"
    className="pj-ld-row"
    onClick={onOpen}
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ ...SPRING, delay: 0.06 + i * 0.06 }}
    aria-label={`${door.brand} — ${door.who}`}
    title={door.who}
  >
    <span className="pj-ld-dot" style={{ background: door.color }}><door.Icon size={20} /></span>
    <span className="pj-ld-row-label">{door.brand}</span>
  </motion.button>
);

const Room: React.FC<{ door: OrgDoor; onBack: () => void; onDone: () => void }> = ({ door, onBack, onDone }) => (
  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
    <div className="pj-ld-room-head">
      <button type="button" className="pj-ld-back" onClick={onBack} aria-label="Back to all ways in"><ArrowLeft size={16} /></button>
      <span className="pj-ld-dot" style={{ background: door.color, width: 34, height: 34 }}><door.Icon size={16} /></span>
      <span className="pj-ld-room-title">{door.brand}</span>
    </div>
    {door.choices.map((c, i) => (
      <motion.button
        key={c.label}
        type="button"
        className="pj-ld-row"
        title={c.hint}
        onClick={() => { onDone(); c.onPick(); }}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...SPRING, delay: 0.05 + i * 0.05 }}
      >
        <span className="pj-ld-dot" style={{ background: `${door.color}${i === 0 ? '' : 'b3'}` }}><c.Icon size={19} /></span>
        <span className="pj-ld-row-label">{c.label}</span>
        <ArrowRight size={16} className="pj-ld-row-arrow" />
      </motion.button>
    ))}
    {!!door.extras?.length && (
      <div className="pj-ld-extras">
        {door.extras.map(x => (
          <button key={x.label} type="button" className="pj-ld-extra" onClick={() => { onDone(); x.onPick(); }}>{x.label} →</button>
        ))}
      </div>
    )}
  </motion.div>
);

const ForMe: React.FC<{ providers: StageProvider[]; anyBusy: boolean; onEmail: () => void; onBack: () => void }> = ({ providers, anyBusy, onEmail, onBack }) => (
  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
    <div className="pj-ld-room-head">
      <button type="button" className="pj-ld-back" onClick={onBack} aria-label="Back to all ways in"><ArrowLeft size={16} /></button>
      <span className="pj-ld-dot" style={{ background: ME.color, width: 34, height: 34 }}><ME.Icon size={16} /></span>
      <span className="pj-ld-room-title">{ME.brand}</span>
    </div>
    <p className="pj-ld-voice">Your voice is waiting to be heard.</p>
    <div className="pj-ld-minis">
      {providers.map(p => (
        <button
          key={p.id}
          type="button"
          className={`pj-ld-mini${p.current ? ' is-current' : ''}`}
          style={{ background: p.bg, color: p.fg }}
          onClick={p.onPick}
          disabled={anyBusy}
          title={p.current ? `Continue with ${p.label} — you’re already signed in` : `Sign in with ${p.label}`}
          aria-label={p.current ? `Continue with ${p.label}` : `Sign in with ${p.label}`}
        >
          {p.busy ? <Loader2 size={19} className="animate-spin" /> : <p.Icon size={19} />}
        </button>
      ))}
      <button type="button" className="pj-ld-mini pj-ld-mini--email" onClick={onEmail} disabled={anyBusy} title="Sign in or join with email" aria-label="Sign in or join with email">
        <Mail size={19} />
      </button>
    </div>
  </motion.div>
);

const SignInStage: React.FC<Props> = ({ tone, doors, providers, anyBusy, onEmail, onEnterWithout, signedIn, onContinue, error, background }) => {
  const phone = usePhone();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [roomKey, setRoomKey] = useState<string | null>(null);
  const room = doors.find(d => d.key === roomKey) || null;
  const mine = roomKey === ME.key;
  const forMe = <ForMe providers={providers} anyBusy={anyBusy} onEmail={onEmail} onBack={() => setRoomKey(null)} />;
  const rows = [ME, ...doors].map((d, i) => <DoorRow key={d.key} door={d} i={i} onOpen={() => setRoomKey(d.key)} />);
  const close = () => { setOpen(false); setRoomKey(null); };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (roomKey) setRoomKey(null); else closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, roomKey]);

  const first = signedIn?.name.split(' ')[0];
  const trigger = (cls: string) => signedIn ? (
    <button type="button" className={`pj-ld-pill ${cls}`} onClick={onContinue}>
      {signedIn.photo ? <img src={signedIn.photo} alt="" className="pj-ld-avatar" /> : null}
      Continue as {first}
    </button>
  ) : (
    <button type="button" className={`pj-ld-pill ${cls}`} onClick={() => setOpen(o => !o)} aria-expanded={open}>
      Sign in
    </button>
  );
  // Signed in, the main pill is "Continue as …" — the doors are one tap away under it instead of "Enter".
  const secondary = signedIn
    ? <button type="button" className="pj-ld-link" onClick={() => setOpen(true)}>More ways in<span className="pj-ld-link-arrow" aria-hidden>→</span></button>
    : <button type="button" className="pj-ld-link" onClick={onEnterWithout}>Enter without signing in<span className="pj-ld-link-arrow" aria-hidden>→</span></button>;

  const menuIn = reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : { initial: { opacity: 0, y: 16, scale: 0.97, filter: 'blur(6px)' }, animate: { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }, exit: { opacity: 0, y: 12, scale: 0.98, filter: 'blur(4px)' } };

  return (
    // pj-own-theme: this page inks itself for light and dark, so the contrast guard leaves it alone.
    <div className={`pj-ld-root pj-own-theme ${phone ? 'pj-ld-phone' : 'pj-ld-desk'}`} data-tone={tone}>
      <div className="pj-ld-bg">
        {background}
        <div className="pj-ld-vignette" />
      </div>
      {open && <div className="pj-ld-catcher" onClick={close} aria-hidden />}

      {phone ? (
        <>
          <div className="pj-ld-brand"><span className="pj-ld-wordmark">Plajah</span><Logo size={40} /></div>
          <motion.h1 className="pj-ld-tagline" animate={{ opacity: open ? 0 : 1, y: open ? -10 : 0 }} transition={{ duration: 0.35 }}>
            <Tagline />
          </motion.h1>
          <div className="pj-ld-bottom">
            <AnimatePresence>
              {open && (
                <motion.div
                  key="sheet"
                  className="pj-ld-sheet pj-ld-glass"
                  role="dialog"
                  aria-label="Ways in"
                  {...menuIn}
                  transition={SPRING}
                  style={{ transformOrigin: 'bottom center' }}
                  drag={reduce ? false : 'y'}
                  dragConstraints={{ top: 0, bottom: 0 }}
                  dragElastic={{ top: 0, bottom: 0.6 }}
                  onDragEnd={(_e, info) => { if (info.offset.y > 80 || info.velocity.y > 600) close(); }}
                >
                  <div className="pj-ld-grip" />
                  <AnimatePresence mode="wait" initial={false}>
                    {mine ? (
                      <React.Fragment key="me">{forMe}</React.Fragment>
                    ) : room ? (
                      <Room key={room.key} door={room} onBack={() => setRoomKey(null)} onDone={close} />
                    ) : (
                      <motion.div key="doors" exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                        {rows}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}
            </AnimatePresence>
            {error && <div className="pj-ld-error" role="alert">{error}</div>}
            {trigger('pj-ld-pill--glass pj-ld-glass')}
            {secondary}
          </div>
        </>
      ) : (
        <>
          <motion.div className="pj-ld-hero" initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: 'easeOut' }}>
            <div className="pj-ld-lockup"><span className="pj-ld-wordmark">Plajah</span><Logo size={84} /></div>
            <h1 className="pj-ld-tagline"><Tagline /></h1>
          </motion.div>
          <div className="pj-ld-bottom">
            <motion.div
              layout
              transition={SPRING}
              className={`pj-ld-dock pj-ld-glass${open ? '' : ' is-closed'}`}
              style={{ borderRadius: open && (room || mine) ? 28 : 999 }}
              role={open ? 'dialog' : undefined}
              aria-label={open ? 'Ways in' : undefined}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                {!open ? (
                  <motion.div key="pill" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                    {trigger('pj-ld-pill--grad')}
                  </motion.div>
                ) : mine ? (
                  <motion.div key="room-me" layout="position" className="pj-ld-room">{forMe}</motion.div>
                ) : room ? (
                  <motion.div key={`room-${room.key}`} layout="position" className="pj-ld-room">
                    <Room door={room} onBack={() => setRoomKey(null)} onDone={close} />
                  </motion.div>
                ) : (
                  <motion.div key="doors" layout="position" className="pj-ld-doors-row" exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                    {rows}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
            {error && <div className="pj-ld-error" role="alert">{error}</div>}
            {!open && secondary}
            {open && !signedIn && <button type="button" className="pj-ld-link" onClick={onEnterWithout}>Enter without signing in<span className="pj-ld-link-arrow" aria-hidden>→</span></button>}
          </div>
        </>
      )}
    </div>
  );
};

export default SignInStage;
