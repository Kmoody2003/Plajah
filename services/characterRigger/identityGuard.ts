import type {CharacterAccuracyReport} from './accuracyGate';

// Compare against the first render as well as the previous iteration so
// repeated small steps cannot hide cumulative drift.
export function preservesLikeness(base:CharacterAccuracyReport,next:CharacterAccuracyReport){
  if(base.faceIdentityPct!=null&&!(next.faceIdentityPct!=null&&next.faceIdentityPct>=base.faceIdentityPct-.25))return false;
  return base.perView.every(view=>{
    const after=next.perView.find(x=>x.role===view.role);
    if(!after)return false;
    const tolerance=view.role.startsWith('head')?.5:1;
    return after.compositePct>=view.compositePct-tolerance &&
      after.profileAccuracy>=view.profileAccuracy-tolerance &&
      after.silhouetteIoU>=view.silhouetteIoU-tolerance &&
      (view.maskedSsim==null||after.maskedSsim!=null&&after.maskedSsim>=view.maskedSsim-tolerance);
  });
}

export function firstPassLabel(report:CharacterAccuracyReport){
  const roles=report.viewsVerified.filter(role=>report.perView.some(v=>v.role===role));
  const coverage=roles.includes('front')&&roles.includes('profile')&&roles.includes('headFront')&&roles.includes('headProfile');
  if(!coverage)return 'Incomplete evidence. Supply front and profile views of the body and head.';
  if(report.faceIdentityPct==null)return 'Face identity unverified. First-pass likeness remains unconfirmed.';
  const weakest=Math.min(report.faceIdentityPct,report.overallPct,...report.perView.map(x=>x.compositePct));
  return weakest>95?'All measured views and identity exceed 95%.':'At least one first-pass measure is at or below 95%.';
}
