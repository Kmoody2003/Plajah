// A signature or initials value drawn back from its stored mark (services/tela/share/shareModes).

import React from 'react';
import { decodeSignature } from '../../../services/tela/share/shareModes';

export const SignatureMarkView: React.FC<{ value: string; height?: number; color?: string }> = ({ value, height = 34, color = '#1b1638' }) => {
  const sig = decodeSignature(value);
  if (!sig) return null;
  if (sig.method === 'typed') {
    return <span title={`Signed by ${sig.name || sig.data}`} style={{ fontFamily: '"Gochi Hand", "Segoe Script", cursive', fontSize: height * 0.7, lineHeight: `${height}px`, color, whiteSpace: 'nowrap' }}>{sig.data}</span>;
  }
  return (
    <svg viewBox="0 0 400 120" style={{ height, width: 'auto', maxWidth: '100%' }} role="img" aria-label={`Signature of ${sig.name || 'the signer'}`}>
      <path d={sig.data} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export default SignatureMarkView;
