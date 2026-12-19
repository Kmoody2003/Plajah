import React, {useState} from 'react';
import type { CadMesh, CadModel } from '../../services/cad/model';
import { suggestMate, checkPair, mateParts, mates, type Mate } from '../../services/cad/assembly';

export function PairCheck({a,b}:{a:CadMesh;b:CadMesh}) {
  const [result,set]=useState<{a:CadMesh;b:CadMesh;label:string}>();
  return result?.a===a && result.b===b ? <p>{result.label}</p> :
    <button className="cad-btn" onClick={()=>{
      try {set({a,b,label:checkPair(a,b)});} catch {set({a,b,label:'Unable to verify geometry'});}
    }}>Check triangles</button>;
}

export function AssemblyTools({model,moving,commit,undo,redo}:{model:CadModel;moving:string|null;commit:(m:CadModel)=>void;undo:()=>void;redo:()=>void}) {
  const [fixed,target]=useState(''), [axis,axisTo]=useState<Mate['axis']>(0);
  const [mode,modeTo]=useState<Mate['mode']>('after'), [gap,gapTo]=useState('0'), [error,report]=useState('');
  const parts=model.elements.filter(e=>e.meshIds.length);
  const apply=(r:Mate,remove=false)=>{
    try {commit(mateParts(model,r,remove)); report('');} catch(err){report(String(err));}
  };
  let rules:Mate[]=[];
  try { rules=mates(model); } catch { return <p>Invalid assembly metadata</p>; }
  return <div className="grid gap-1">
    <div><button className="cad-btn" onClick={undo}>Undo</button> <button className="cad-btn" onClick={redo}>Redo</button></div>
    <p>{parts.find(p=>p.id===moving)?.name || 'Select a moving part in the tree'}</p>
    <button className="cad-btn" disabled={!moving} onClick={()=>{
      if(!moving)return;
      const candidate=suggestMate(model,moving);
      if(!candidate){report('No free axis with overlapping footprints. Choose a part manually.');return;}
      target(candidate.fixed);axisTo(candidate.axis);modeTo(candidate.mode);gapTo('0');
      report('Nearest bounding faces selected. Review the axis and fixed part before applying.');
    }}>Suggest nearest fit</button>
    <select aria-label="Fixed part" className="bg-black" value={fixed} onChange={e=>target(e.target.value)}><option value="">Fixed part</option>
      {parts.filter(p=>p.id!==moving).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
    <select aria-label="Axis" className="bg-black" value={axis} onChange={e=>axisTo(+e.target.value as Mate['axis'])}>{['X','Y','Z'].map((n,i)=><option key={n} value={i}>{n}</option>)}</select>
    <select aria-label="Mate" className="bg-black" value={mode} onChange={e=>modeTo(e.target.value as Mate['mode'])}>
      <option value="after">After fixed part</option><option value="before">Before fixed part</option><option value="center">Align centers</option><option value="flush">Align starts</option></select>
    <label>Offset ({model.units}) <input className="w-20 bg-black" type="number" value={gap} step="any" onChange={e=>gapTo(e.target.value)}/></label>
    <button className="cad-btn" disabled={!moving || !fixed || moving===fixed || !gap} onClick={()=>apply({moving:moving!,fixed,axis,mode,gap:+gap})}>Apply axis constraint</button>
    {rules.map(r=><button key={r.moving+r.axis} className="cad-btn" onClick={()=>apply(r,true)}>Release {parts.find(p=>p.id===r.moving)?.name} {'XYZ'[r.axis]} ({r.gap})</button>)}
    <p>{error || 'Uses part bounds. STL saves the resulting geometry only.'}</p>
  </div>;
}
