import React from 'react';
import {step,type FormKind,type FormStep} from '../../services/argilla/poly/formStack';
const names:Record<FormKind,string>={bend:'Bend',twist:'Twist',taper:'Taper',row:'Row',ring:'Ring'};
const btn='bg-white/10 hover:bg-white/20 disabled:opacity-40 rounded px-2 py-1';
export function FormPanel({steps,set,compare,toggle,apply,problem,faces,smooth}:{
  steps:FormStep[];set:(v:FormStep[])=>void;compare:boolean;toggle:()=>void;apply:()=>void;problem:string;faces:number;smooth:number;
}){
  return <details className="rounded-lg bg-black/25 p-2" open={steps.length>0 || undefined}>
    <summary className="cursor-pointer font-semibold">Shape & repeat</summary>
    <p className="my-2 text-white/60">Stack effects, then apply once. Add smooth preview for curved shapes.</p>
    <div className="grid grid-cols-2 gap-1">{(Object.keys(names) as FormKind[]).map(kind=>
      <button className={btn} key={kind} disabled={steps.length>=8} onClick={()=>set([...steps,step(kind)])}>{names[kind]}</button>)}</div>
    {steps.map((s,i)=>{
      const patch=(p:Partial<FormStep>)=>set(steps.map((v,j)=>j===i?{...v,...p}:v));
      const repeat=s.kind==='row'||s.kind==='ring';
      const move=(d:number)=>{const v=steps.slice(); [v[i],v[i+d]]=[v[i+d],v[i]];set(v);};
      return <div key={i} className="mt-2 border-t border-white/15 pt-2">
        <label><input type="checkbox" checked={s.enabled} onChange={e=>patch({enabled:e.target.checked})}/> {names[s.kind]}</label>
        <select className="float-right bg-black" aria-label="Effect axis" value={s.axis} onChange={e=>patch({axis:+e.target.value as FormStep['axis']})}>
          {['X','Y','Z'].map((v,k)=><option key={k} value={k}>{v}</option>)}</select>
        <label className="block mt-1">{repeat?s.kind==='ring'?'Radius':'Spacing':'Amount'} {s.amount}{repeat||s.kind==='taper'?'%':'°'}
          <input type="range" className="w-full" min={repeat?1:s.kind==='taper'?-100:s.kind==='twist'?-360:-180} max={repeat?500:s.kind==='taper'?98:s.kind==='twist'?360:180} value={s.amount} onChange={e=>patch({amount:+e.target.value})}/></label>
        {repeat&&<label>Copies {s.copies}<input type="range" className="w-full" min="2" max="32" value={s.copies} onChange={e=>patch({copies:+e.target.value})}/></label>}
        <div className="flex gap-1"><button className={btn} disabled={!i} onClick={()=>move(-1)}>Up</button><button className={btn} disabled={i===steps.length-1} onClick={()=>move(1)}>Down</button>
        <button title="Remove effect" className={btn} onClick={()=>set(steps.filter((_,j)=>i!==j))}>×</button></div>
      </div>;
    })}
    {(steps.length>0||smooth>0)&&<div className="grid gap-1 mt-2">
      <p>{faces.toLocaleString()} faces</p>
      <button className={btn} onClick={toggle}>{compare?'Show result':'Show original'}</button>
      <button className={btn} disabled={!!problem||compare} onClick={apply}>Apply to mesh</button>
      <button className={btn} onClick={()=>set([])}>Clear effects</button>
    </div>}
  </details>;
}
