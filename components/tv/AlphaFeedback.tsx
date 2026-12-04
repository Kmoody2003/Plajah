// The "alpha test" label on a generated channel, with a QR code to its feedback thread.
import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ALPHA_SCOPE, feedbackUrl } from '../../services/tv/alphaFeedback';

/** the code is up briefly on tuning in and now and then afterwards, so it never sits over the programme */
const SHOW_MS = 20_000;
const EVERY_MS = 10 * 60_000;

const AlphaFeedback: React.FC<{ channelNumber: string; channelName: string; forGrownups?: boolean }> = ({ channelNumber, channelName, forGrownups }) => {
  const [open, setOpen] = useState(true);
  const [code, setCode] = useState('');
  const url = feedbackUrl(channelNumber);

  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(url, { margin: 1, width: 320 }).then((d) => { if (alive) setCode(d); });
    return () => { alive = false; };
  }, [url]);
  useEffect(() => {
    const again = window.setInterval(() => setOpen(true), EVERY_MS);
    return () => clearInterval(again);
  }, []);
  useEffect(() => {
    if (!open) return;
    const hide = window.setTimeout(() => setOpen(false), SHOW_MS);
    return () => clearTimeout(hide);
  }, [open]);

  // the code sits in the top corner, where the sets are empty sky; the characters and captions live lower down
  return (
    <>
      {open && code ? (
        <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={{ display: 'block', position: 'absolute', left: 8, top: 8, zIndex: 30, width: 'clamp(76px, 10%, 180px)', background: '#fff', color: '#1b1030', borderRadius: 10, padding: 4, textAlign: 'center', boxShadow: '0 6px 20px rgba(0,0,0,.35)', textDecoration: 'none', fontFamily: 'Outfit, system-ui, sans-serif' }}>
          <img src={code} alt={`QR code: feedback for ${channelName}`} style={{ width: '100%', display: 'block' }} />
          <div style={{ fontSize: 'clamp(9px, 0.8vw, 14px)', fontWeight: 800, lineHeight: 1.2 }}>{forGrownups ? 'Grown-ups: feedback' : 'Scan for feedback'}</div>
        </a>
      ) : null}
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        title={`${ALPHA_SCOPE} alpha test`}
        aria-label={`${ALPHA_SCOPE} alpha test. ${open ? 'Hide' : 'Show'} the feedback code for ${channelName}`}
        style={{ position: 'absolute', right: 8, bottom: 8, zIndex: 30, cursor: 'pointer', background: 'rgba(2,2,2,.66)', color: '#fff', border: '1px solid rgba(214,37,143,.8)', borderRadius: 999, padding: '4px 9px', font: '800 10px Outfit, system-ui, sans-serif', letterSpacing: '.06em' }}>
        ALPHA TEST
      </button>
    </>
  );
};

export default AlphaFeedback;
