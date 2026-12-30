import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Trash2, ShieldCheck, AlertTriangle, ChevronDown, ChevronUp, Mail, ExternalLink } from 'lucide-react';
import { auth, logout } from '../services/backendService';
import { listSocialAccounts, disconnectSocialAccount } from '../services/managerSuite/socialAccountsService';
import { deleteUser, onAuthStateChanged, type User } from 'firebase/auth';
import DeleteAccountFlow, { deletionApi, type DeletionState } from './DeleteAccountFlow';

interface Props {
  onBack?: () => void;
}

export default function DeleteAccountPage({ onBack }: Props) {
  const [step, setStep] = useState<'INFO' | 'CONFIRM' | 'DONE'>('INFO');
  const [understood, setUnderstood] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);

  const [currentUser, setCurrentUser] = useState<User | null>(auth.currentUser);
  // Null until the server has answered. The old button never shows on a guess: it cannot be undone.
  const [server, setServer] = useState<DeletionState | 'UNREACHABLE' | null>(null);

  useEffect(() => onAuthStateChanged(auth, u => { if (u) setCurrentUser(u); }), []);
  useEffect(() => {
    let on = true;
    const who = currentUser && !currentUser.isAnonymous ? currentUser : null;
    if (who) setServer(null);
    deletionApi(who, who ? '' : '/on').then(r => { if (on) setServer(r.status === 200 ? r.body : 'UNREACHABLE'); }).catch(() => { if (on) setServer('UNREACHABLE'); });
    return () => { on = false; };
  }, [currentUser]);
  const member = !!currentUser && !currentUser.isAnonymous;
  const serverFlow = server && server !== 'UNREACHABLE' && (server.enabled || server.request) ? server : null;

  const handleDelete = async () => {
    if (!currentUser) return;
    setDeleting(true);
    setError(null);
    try {
      // Remove stored Facebook/Instagram/X/LinkedIn tokens first (best-effort) — the account
      // doc's subcollections are not deleted by deleteUser, and the privacy policy promises they go.
      try { for (const a of await listSocialAccounts()) await disconnectSocialAccount(a.id); } catch { /* none connected / offline */ }
      await deleteUser(currentUser);
      setStep('DONE');
    } catch (err: any) {
      if (err.code === 'auth/requires-recent-login') {
        setError('For security, please sign out and sign back in, then return to this page.');
      } else {
        setError(err.message || 'Something went wrong. Please try again or contact support.');
      }
    } finally {
      setDeleting(false);
    }
  };

  // Shown while the server has deletion switched off.
  // This wording describes what handleDelete does today: it removes the sign-in and the connected
  // social accounts, nothing else. Change it only together with docs/ACCOUNT_DELETION_PLAN.md.
  const faqs = [
    {
      q: 'What does the button remove?',
      a: 'Your Plajah sign-in, and the Facebook, Instagram, X and LinkedIn accounts you connected for posting. Nothing else is removed automatically.',
    },
    {
      q: 'What stays on Plajah?',
      a: 'Everything else: your profile, posts, comments, messages, uploads, playlists, worlds, club memberships and points. Anything public stays public. Delete what you do not want to leave behind before you remove your sign-in.',
    },
    {
      q: 'How do I ask for the rest to be deleted?',
      a: 'Email privacy@plajah.com from the address on your account and say what you want deleted. Do this before you remove your sign-in, so we can check the account is yours. Some records may have to be kept by law, such as payments.',
    },
    {
      q: 'Can I undo it?',
      a: 'No. Once your sign-in is removed you cannot get back into this account, even though its content is still here.',
    },
    {
      q: 'Will my subscriptions stop?',
      a: 'No. Removing your sign-in does not cancel paid plans, and you could keep being charged. Cancel them first. Plans bought through Apple or Google must be cancelled with Apple or Google.',
    },
    {
      q: 'What about Gmail and other connections?',
      a: 'Gmail, Bluesky, Threads and other connections are not removed by this button. Disconnect them in Plajah first. If you sign in with Google, Facebook or Microsoft, that link to Plajah ends, and your account with them is not affected.',
    },
    {
      q: 'Can I just stop using my account?',
      a: 'Yes. You can stop at any time. Your account and content stay as they are.',
    },
  ];

  if (step === 'DONE') {
    return (
      <div className="min-h-screen bg-[#0a0a12] flex items-center justify-center p-6 text-white">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-md w-full text-center"
        >
          <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-5">
            <ShieldCheck size={32} className="text-green-400" />
          </div>
          <h1 className="text-2xl font-black mb-3">Your sign-in is removed</h1>
          <p className="text-white/60 text-sm leading-relaxed mb-6">
            You can no longer sign in to this account. Your profile, posts, messages and uploads have not been deleted. To ask for that, email us from the address that was on your account.
          </p>
          <p className="text-white/40 text-xs">
            <a href="mailto:privacy@plajah.com" className="text-violet-400 underline">privacy@plajah.com</a>
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a12] text-white">
      {/* Header */}
      <div className="border-b border-white/[0.06] bg-black/40 backdrop-blur-md">
        <div className="max-w-2xl mx-auto px-6 py-5 flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-red-500/15 flex items-center justify-center shrink-0">
            <Trash2 size={18} className="text-red-400" />
          </div>
          <div>
            <h1 className="font-black text-base leading-tight">Delete Your Account</h1>
            <p className="text-xs text-white/40">{serverFlow ? 'Plajah' : 'Plajah · Remove your sign-in'}</p>
          </div>
          {onBack && (
            <button
              onClick={onBack}
              className="ml-auto text-xs text-white/40 hover:text-white/70 transition-colors px-3 py-1.5 hover:bg-white/5 rounded-lg"
            >
              ← Back to Help
            </button>
          )}
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-6 py-10 space-y-8">

        {member && !serverFlow && (server === null || server === 'UNREACHABLE') && (
          <p role="status" className="text-sm text-white/50">{server === null ? 'Checking your account…' : 'We could not reach Plajah. Check your connection and reload the page, or email privacy@plajah.com.'}</p>
        )}
        {serverFlow && <DeleteAccountFlow user={member ? currentUser : null} state={serverFlow} onState={setServer} />}

        {!serverFlow && (!member || (server !== null && server !== 'UNREACHABLE')) && step === 'INFO' && (
          <>
            {/* Intro */}
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
              <h2 className="text-xl font-bold mb-3">What this page does</h2>
              <p className="text-white/60 text-sm leading-relaxed">
                The button on this page permanently removes your sign-in and the social accounts you connected for posting. <span className="text-white font-semibold">It does not delete your profile, posts, messages or uploads.</span> To have those deleted, email{' '}
                <a href="mailto:privacy@plajah.com" className="text-violet-400 underline">privacy@plajah.com</a> before you remove your sign-in.
              </p>
            </motion.div>

            {/* Steps */}
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
              <h3 className="text-sm font-bold uppercase tracking-widest text-white/40 mb-4">Before you go</h3>
              <div className="space-y-3">
                {[
                  { n: '1', title: 'Cancel paid plans', body: 'Removing your sign-in does not stop payments.' },
                  { n: '2', title: 'Save and delete your content', body: 'Download what you want to keep, then delete what you do not want to leave on Plajah. You cannot do either after your sign-in is gone.' },
                  { n: '3', title: 'Ask us to delete the rest', body: 'Email privacy@plajah.com from the address on your account and say what you want deleted.' },
                  { n: '4', title: 'Remove your sign-in', body: 'Sign in, open this page, read the warning, check the box and press "Remove my sign-in".' },
                ].map(step => (
                  <div key={step.n} className="flex gap-4 p-4 bg-white/[0.03] border border-white/[0.06] rounded-xl">
                    <div className="w-7 h-7 rounded-full bg-violet-500/20 flex items-center justify-center shrink-0 text-violet-300 text-xs font-black">
                      {step.n}
                    </div>
                    <div>
                      <div className="font-semibold text-sm">{step.title}</div>
                      <div className="text-xs text-white/50 mt-0.5 leading-relaxed">{step.body}</div>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>

            {/* Alternative: delete from this page if logged in */}
            {currentUser ? (
              <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
                <div className="p-5 bg-red-500/5 border border-red-500/20 rounded-2xl">
                  <div className="flex items-center gap-3 mb-3">
                    <AlertTriangle size={18} className="text-red-400 shrink-0" />
                    <span className="font-bold text-sm text-red-300">Remove your sign-in now</span>
                  </div>
                  <p className="text-xs text-white/50 leading-relaxed mb-4">
                    You are signed in as <span className="text-white font-medium">{currentUser.email || currentUser.displayName || currentUser.uid}</span>. The button below takes you to a last check. Your content stays on Plajah.
                  </p>
                  <button
                    onClick={() => setStep('CONFIRM')}
                    className="w-full py-3 bg-red-600/80 hover:bg-red-600 border border-red-500/40 rounded-xl font-bold text-sm transition-colors text-white"
                  >
                    Continue
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
                <div className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-2xl flex items-center gap-4">
                  <Mail size={20} className="text-violet-400 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm mb-0.5">Need help? Contact us</div>
                    <a href="mailto:support@plajah.com" className="text-xs text-violet-400 hover:underline flex items-center gap-1">
                      support@plajah.com <ExternalLink size={11} />
                    </a>
                  </div>
                </div>
              </motion.div>
            )}

            {/* FAQ */}
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
              <h3 className="text-sm font-bold uppercase tracking-widest text-white/40 mb-4">Frequently asked questions</h3>
              <div className="space-y-2">
                {faqs.map((faq, i) => (
                  <div key={i} className="border border-white/[0.06] rounded-xl overflow-hidden">
                    <button
                      onClick={() => setExpandedFaq(expandedFaq === i ? null : i)}
                      className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-white/[0.03] transition-colors"
                    >
                      <span className="font-semibold text-sm">{faq.q}</span>
                      {expandedFaq === i ? <ChevronUp size={15} className="text-white/40 shrink-0" /> : <ChevronDown size={15} className="text-white/40 shrink-0" />}
                    </button>
                    {expandedFaq === i && (
                      <div className="px-4 pb-4 text-sm text-white/55 leading-relaxed border-t border-white/[0.06] pt-3">
                        {faq.a}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>

            {/* Legal notice */}
            <p className="text-[11px] text-white/25 leading-relaxed border-t border-white/[0.06] pt-6">
              To see, correct or delete your personal data, contact <a href="mailto:privacy@plajah.com" className="underline">privacy@plajah.com</a>.
            </p>
          </>
        )}

        {!serverFlow && step === 'CONFIRM' && currentUser && (
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="max-w-md mx-auto">
            <div className="text-center mb-8">
              <div className="w-16 h-16 rounded-full bg-red-500/15 flex items-center justify-center mx-auto mb-4">
                <Trash2 size={28} className="text-red-400" />
              </div>
              <h2 className="text-xl font-black mb-2">Are you absolutely sure?</h2>
              <p className="text-white/50 text-sm leading-relaxed">
                This permanently removes the sign-in for<br />
                <span className="text-white font-semibold">{currentUser.email || currentUser.displayName || currentUser.uid}</span>
              </p>
            </div>

            <div className="space-y-3 mb-6">
              {[
                'You will not be able to sign in to this account again',
                'Your posts, comments, messages and uploads stay on Plajah',
                'Your public profile stays public',
                'Paid plans keep charging until you cancel them',
              ].map(item => (
                <div key={item} className="flex items-center gap-3 text-sm text-white/60">
                  <div className="w-1.5 h-1.5 rounded-full bg-red-400 shrink-0" />
                  {item}
                </div>
              ))}
            </div>

            <label className="flex items-start gap-3 p-4 bg-white/[0.03] border border-white/[0.08] rounded-xl cursor-pointer mb-5 hover:border-white/20 transition-colors">
              <input
                type="checkbox"
                checked={understood}
                onChange={e => setUnderstood(e.target.checked)}
                className="mt-0.5 accent-red-500 w-4 h-4 shrink-0"
              />
              <span className="text-sm text-white/70 leading-relaxed">
                I understand I cannot undo this, and that my content and paid plans are not deleted or cancelled.
              </span>
            </label>

            {error && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-300 mb-4">
                {error}
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => { setStep('INFO'); setError(null); setUnderstood(false); }}
                className="flex-1 py-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl font-semibold text-sm transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={!understood || deleting}
                className="flex-1 py-3 bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl font-bold text-sm transition-colors"
              >
                {deleting ? 'Removing…' : 'Remove my sign-in'}
              </button>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
