// The two health surfaces bound to the signed-in account. Hosts load this lazily and only when healthEnabled().
import React, { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../services/firebase';
import { healthStoreFor } from '../../services/health/healthFirestore';
import HealthRecordsPanel from './HealthRecordsPanel';
import HeartRateDock, { type ClassInfo } from './HeartRateDock';

function useUid() {
  const [uid, setUid] = useState<string | null>(null);
  useEffect(() => onAuthStateChanged(auth, (u) => setUid(u && !u.isAnonymous ? u.uid : null)), []);
  return uid;
}

export const SignedInDock: React.FC<{ info: ClassInfo; over?: boolean }> = (props) => {
  const uid = useUid();
  return uid ? <HeartRateDock key={uid} store={healthStoreFor(uid)} {...props} /> : null;
};

/** The fitness section: live heart rate for your own workout, then your records. */
export const FitnessHealth: React.FC = () => {
  const uid = useUid();
  if (!uid) return null;
  const store = healthStoreFor(uid);
  return (
    <div className="space-y-3">
      <HeartRateDock key={uid} store={store} info={{ source: 'fitness', title: 'Workout' }} />
      <HealthRecordsPanel key={`records-${uid}`} store={store} uid={uid} />
    </div>
  );
};
