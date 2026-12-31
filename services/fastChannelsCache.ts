/**
 * Shared, once-per-session FAST channel list (the stories row on Social and the Watch tab both use it).
 * Channels change rarely; a failed fetch clears the cache so the next caller retries.
 */
import { fetchAllFastChannels, type FastChannelListing } from './backendService';

let cache: Promise<FastChannelListing[]> | null = null;

export function loadFastChannels(): Promise<FastChannelListing[]> {
  return (cache ??= fetchAllFastChannels(60).catch(() => { cache = null; return []; }));
}

/** Tune the Live Hub to a FAST channel (App's NAVIGATE listener handles it). */
export function tuneFastChannel(ch: Pick<FastChannelListing, 'ownerId'>): void {
  window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'LIVE_HUB', params: { focus: { ownerId: ch.ownerId } } } }));
}
