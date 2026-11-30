// App entry for Plajah Plan: picks the signed-in person's cloud-synced plan (or a device-only guest plan)
// and wires @-mention search to Plajah people.
import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../../services/firebase';
import { createPlanApi, PlanStore } from '../../services/plan/store';
import type { PlanPerson } from '../../services/plan/model';
import { searchUserProfilesSafe } from '../../services/searchUsersSafe';
import PlanWorkspace from './PlanWorkspace';
import { PlanAvatarContext, type AvatarRenderer } from './PersonAvatar';
import { UserAvatar } from '../avatar/UserAvatar';

const renderAvatar: AvatarRenderer = ({ uid, src, alt, fallback }) => <UserAvatar uid={uid} src={src} alt={alt} fallback={fallback} />;

async function searchPeople(q: string): Promise<PlanPerson[]> {
  const found = await searchUserProfilesSafe(q, 6, { excludeRestricted: true });
  return found
    .map((u: any) => ({ name: String(u.displayName || u.name || u.handle || '').trim(), uid: u.uid || u.id, ...(u.photoURL ? { photoURL: u.photoURL } : {}) }))
    .filter(p => p.name);
}

export default function PlanView({ onBack, apiBase = '' }: { onBack?: () => void; apiBase?: string }) {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  const signedIn = !!user && !user.isAnonymous;
  const store = useMemo(
    () => new PlanStore(
      signedIn ? user!.uid : 'guest',
      signedIn ? createPlanApi({ apiBase, getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null) }) : null,
    ),
    [signedIn ? user!.uid : 'guest', apiBase],
  );
  const first = user?.displayName?.split(/\s+/)[0] ?? null;
  return (
    <PlanAvatarContext.Provider value={renderAvatar}>
      <PlanWorkspace key={store.uid} store={store} firstName={first} searchPeople={signedIn ? searchPeople : undefined} onBack={onBack} />
    </PlanAvatarContext.Provider>
  );
}
