/**
 * React Hook: useUnifiedCasting
 *
 * Unified casting state + actions: Google Cast, AirPlay, nearby devices (Remote Playback) and
 * Plajah on your TV, and Matter TVs (Android app). See services/casting/unifiedCastingService.
 */

import { useState, useEffect } from 'react';
import { unifiedCastingService, UnifiedCastingState } from '../services/casting/unifiedCastingService';

const svc = unifiedCastingService;
const actions = {
  prepare: () => svc.prepare(),
  castWithGoogle: svc.castWithGoogle.bind(svc),
  openAirPlay: svc.openAirPlay.bind(svc),
  openRemotePlayback: svc.openRemotePlayback.bind(svc),
  sendToPlajahTv: svc.sendToPlajahTv.bind(svc),
  castToMatter: svc.castToMatter.bind(svc),
  castToNativeCast: svc.castToNativeCast.bind(svc),
  stopCasting: () => svc.stopCasting(),
  setVolume: (v: number) => svc.setVolume(v),
  toggleMute: () => svc.toggleMute(),
  togglePlayPause: () => svc.togglePlayPause(),
  clearError: () => svc.clearError(),
};

export function useUnifiedCasting() {
  const [state, setState] = useState<UnifiedCastingState>(svc.getState());
  useEffect(() => svc.subscribe(setState), []);
  return { ...state, ...actions };
}
