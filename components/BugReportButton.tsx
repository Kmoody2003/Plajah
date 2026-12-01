import React, { useEffect, useState } from 'react';
import { reportBug } from '../services/errorReporting';
import { auth } from '../services/backendService';

const AriaSupportChat = React.lazy(() => import('./support/AriaSupportChat'));

interface BugReportButtonProps {
  /** Current app view, attached to the ticket for context. */
  currentView?: string;
}

/**
 * Platform-wide "Help & report a problem". Opens the Aria Support chat (components/support/AriaSupportChat),
 * which files a ticket with the user's recent session activity attached (routes/support.ts).
 *
 * Opened by the OPEN_BUG_REPORT event from the "More" drawer, feature "Give feedback" pills
 * (detail.context, e.g. 'chora-next') and support notifications (detail.ticketId).
 * If the support service can't be reached (an older server), the message is filed as a plain bug report.
 */
const BugReportButton: React.FC<BugReportButtonProps> = ({ currentView }) => {
  const [open, setOpen] = useState(false);
  const [feature, setFeature] = useState<string | undefined>(undefined);
  const [ticketId, setTicketId] = useState<string | undefined>(undefined);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      setFeature(d.context || undefined);
      setTicketId(d.ticketId || undefined);
      setSignedIn(!!auth?.currentUser);
      setOpen(true);
    };
    window.addEventListener('OPEN_BUG_REPORT', h);
    return () => window.removeEventListener('OPEN_BUG_REPORT', h);
  }, []);

  if (!open) return null;
  return (
    <React.Suspense fallback={null}>
      <AriaSupportChat
        signedIn={signedIn}
        currentView={currentView}
        feature={feature}
        ticketId={ticketId}
        onClose={() => setOpen(false)}
        fallbackReport={text => reportBug({ message: text, currentView, severity: 'warning', context: feature })}
      />
    </React.Suspense>
  );
};

export default BugReportButton;
