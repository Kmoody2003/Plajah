// Cast lab: two fake Plajah TVs on the account; sends are recorded on window.__castLab.
export type TvTarget =
  | { kind: 'own'; deviceId: string; name: string; online: boolean; duty?: any }
  | { kind: 'paired'; code: string; deviceId: string; name: string; online: boolean; duty?: any };
const log: any[] = ((window as any).__castLab = (window as any).__castLab || { sends: [] }).sends;
let targets: TvTarget[] = [
  { kind: 'own', deviceId: 'tv-living', name: 'Living Room Samsung (Plajah)', online: true },
  { kind: 'own', deviceId: 'tv-bed', name: 'Bedroom Fire TV', online: false },
];
const subs = new Set<(t: TvTarget[]) => void>();
export const STANDBY_DUTY = { dutyType: 'STANDBY', title: 'Standby' };
export function listenToMyTvTargets(cb: (t: TvTarget[]) => void) { subs.add(cb); cb(targets); return () => subs.delete(cb); }
export async function sendDutyToTv(t: TvTarget, duty: any) { await new Promise(r => setTimeout(r, 300)); log.push({ to: t.name, duty }); }
export async function claimTvPairing(code: string) {
  if (code !== 'ABC123') throw new Error('No TV is showing that code.');
  targets = [...targets, { kind: 'paired', code, deviceId: 'tv-friend', name: "Friend's LG TV", online: true }];
  subs.forEach(s => s(targets));
}
