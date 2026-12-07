// The way back to the main street. After launch() walks the user from Social into Chora, Reello, Cinema
// or Lorea, this pill floats over the app until they go back, close it, or 30 minutes pass.
// Social restores the reader's place itself (FeedView saves it just before leaving).
import React, { useEffect, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { clearSocialReturn, readSocialReturn, type SocialReturn } from '../../services/social/launch';
import '../../styles/back-to-social.css';

interface Props {
  /** True while the Social feed itself is on screen. */
  onSocial: boolean;
  onBack: () => void;
}

const BackToSocial: React.FC<Props> = ({ onSocial, onBack }) => {
  const [ret, setRet] = useState<SocialReturn | null>(() => readSocialReturn());
  useEffect(() => {
    const sync = () => setRet(readSocialReturn());
    window.addEventListener('plajah:social-return-changed', sync);
    return () => window.removeEventListener('plajah:social-return-changed', sync);
  }, []);
  // Arriving back on Social by any route (pill, hardware Back, sidebar) ends the trip.
  // Only once the feed has been left: launch() marks the trip while Social is still on screen.
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (!ret) { setLeft(false); return; }
    if (!onSocial) setLeft(true);
    else if (left) clearSocialReturn();
  }, [onSocial, ret, left]);

  if (!ret || onSocial) return null;
  return (
    <div className="pj-back-to-social" role="navigation" aria-label="Back to Social">
      {/* No clear here: Social reads the trip as it reopens (to land on the tab you left from); the effect above ends it. */}
      <button type="button" onClick={onBack}>
        <ArrowLeft size={15} /> Back to Social
      </button>
      <button type="button" className="pj-back-to-social-x" aria-label="Hide" onClick={clearSocialReturn}><X size={14} /></button>
    </div>
  );
};

export default BackToSocial;
