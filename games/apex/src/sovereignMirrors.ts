import * as T from 'three';

// Attach to each door before the LOD merger so a mirror follows its hinge.
// The shell curves back from the rear glass toward the nose.
export function fitSovereignMirrors(parts:Record<string,T.BufferGeometry>,file:string){
  const segments=file==='lod0'?24:file==='lod1'?16:10;
  for(const side of [1,-1]){
    const key=side===1?'doorL':'doorR';
    const at=new T.Vector3(side*0.955,1.001,0.534);
    const yaw=-side*0.22;
    const cap=new T.SphereGeometry(1,segments,segments/2,0,Math.PI);
    cap.scale(0.117,0.054,0.107).rotateY(yaw).translate(at.x,at.y,at.z);
    parts[key+'_paint#cap']=cap;
    const face=new T.SphereGeometry(1,segments,segments/2);
    face.scale(0.109,0.047,0.008).rotateY(yaw).translate(at.x,at.y,at.z-0.002);
    parts[key+'_chrome#mirror']=face;
    const base=new T.Vector3(side*0.788,0.901,0.619);
    const tip=new T.Vector3(side*0.919,0.98,0.565);
    const dir=tip.clone().sub(base),mid=base.clone().lerp(tip,0.5);
    const arm=new T.CylinderGeometry(0.021,0.037,dir.length(),segments);
    arm.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize()));
    arm.translate(mid.x,mid.y,mid.z);
    parts[key+'_paint#arm']=arm;
  }
}
