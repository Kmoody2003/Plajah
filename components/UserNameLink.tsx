import React from 'react';

/**
 * Open a user's profile from anywhere — no prop threading. App.tsx listens for
 * `plajah:visit-user` and runs handleVisitUser (Audius ids route to the artist page).
 */
export function visitUser(uid?: string | null) {
  if (!uid || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('plajah:visit-user', { detail: { uid } }));
}

interface UserNameLinkProps {
  uid?: string | null;
  children: React.ReactNode;
  className?: string;
  title?: string;
}

/**
 * A name that opens that person's profile. Renders plain text when there is no uid
 * (anonymous posts, system messages). Stops propagation so it works inside clickable cards.
 */
const UserNameLink: React.FC<UserNameLinkProps> = ({ uid, children, className = '', title }) => {
  if (!uid) return <span className={className}>{children}</span>;
  return (
    <button
      type="button"
      title={title || 'View profile'}
      onClick={e => { e.stopPropagation(); e.preventDefault(); visitUser(uid); }}
      className={`${className} cursor-pointer hover:underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF8C00] rounded-sm text-left`}
    >
      {children}
    </button>
  );
};

export default UserNameLink;
