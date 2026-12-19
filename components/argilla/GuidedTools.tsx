import React,{useState} from 'react';
import {describeForm,sampleFinish,traceOutline,type Finish,type Outline} from '../../services/argilla/poly/guidedModeling';
import type {FormStep} from '../../services/argilla/poly/formStack';

type Props={
 finish:Finish; paint:(s:Finish)=>void; add:(s:FormStep[])=>void;
 guide:Outline|null; setGuide:(o:Outline|null)=>void;
 axis:0|2; setAxis:(a:0|2)=>void; strength:number; setStrength:(n:number)=>void;
 refine:()=>void; variants:()=>Promise<void>; disabled:boolean;
};
const btn='rounded bg-white/10 hover:bg-white/20 disabled:opacity-40 px-2 py-1.5';
export function GuidedTools(p:Props){
 const [command,text]=useState(''),[error,report]=useState(''),[busy,working]=useState(false);
 const run=async(fn:()=>void|Promise<void>)=>{
   report('');working(true);
   try{await fn();}catch(e){report(e instanceof Error?e.message:String(e));}finally{working(false);}
 };
 const sample=async(file:File,outline:boolean)=>{
   const img=await createImageBitmap(file);
   try{
     const c=document.createElement('canvas'),s=Math.min(1,512/Math.max(img.width,img.height));
     c.width=Math.max(1,Math.round(img.width*s));c.height=Math.max(1,Math.round(img.height*s));
     const ctx=c.getContext('2d')!;
     ctx.drawImage(img,0,0,c.width,c.height);
     if(outline){
       const {extractCleanForegroundMask}=await import('../../services/characterRigger/sheetAnalyzer');
       const pixels=ctx.getImageData(0,0,c.width,c.height);
       p.setGuide(traceOutline(extractCleanForegroundMask(pixels),c.width,c.height));
     }else{
       const w=Math.max(1,c.width>>1),h=Math.max(1,c.height>>1);
       p.paint(sampleFinish(ctx.getImageData(c.width>>2,c.height>>2,w,h).data));
     }
   }finally{img.close();}
 };
 const upload=(outline:boolean)=><label className={btn}>{outline?'Fit from image':'Sample finish'}
   <input className="sr-only" type="file" accept="image/*" disabled={busy} onChange={e=>{
     const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>sample(f,outline));
   }}/></label>;
 return <details className="bg-black/25 p-2 rounded-lg">
   <summary className="cursor-pointer font-semibold">Guided tools</summary>
   <div className="grid gap-2 mt-2">
    <span>Describe a shape</span>
    <input className="bg-black/50 p-1 w-full" aria-label="Shape command" value={command} placeholder="Twist 90 Y, ring of 6" onChange={e=>text(e.target.value)}/>
    <small>Bend, twist, taper, row or ring. Separate steps with commas.</small>
    <button className={btn} disabled={!command.trim()||busy} onClick={()=>run(()=>{p.add(describeForm(command));text('');})}>Add editable steps</button>
    <hr className="border-white/15"/>
    {upload(true)}
    <small>One clear outline, Y up. Add smoothing for more rows.</small>
    {p.guide&&<>
      <select className="bg-black" aria-label="Reference direction" value={p.axis} onChange={e=>p.setAxis(+e.target.value as 0|2)}>
       <option value="0">Front · width</option><option value="2">Side · depth</option>
      </select>
      <label>Fit {Math.round(p.strength*100)}%<input className="w-full" type="range" min="0" max="1" step="0.01" value={p.strength} onChange={e=>p.setStrength(+e.target.value)}/></label>
      <button className={btn} onClick={()=>p.setGuide(null)}>Remove guide</button>
    </>}
    <button className={btn} disabled={p.disabled} onClick={()=>run(p.refine)}>Refine visible outline</button>
    <small>Applies the preview and adds edges along the current view for sculpting.</small>
    <hr className="border-white/15"/>
    {upload(false)}
    <small>Samples center color and estimates roughness from contrast.</small>
    <label>Color <input type="color" value={p.finish.color} onChange={e=>p.paint({...p.finish,color:e.target.value})}/></label>
    {(['roughness','metalness'] as const).map(k=><label key={k}>{k} {p.finish[k].toFixed(2)}
      <input className="w-full" type="range" min="0" max="1" step="0.01" value={p.finish[k]} onChange={e=>p.paint({...p.finish,[k]:+e.target.value})}/>
    </label>)}
    <button className={btn} disabled={busy||p.disabled} onClick={()=>run(p.variants)}>Export three versions</button>
    <small>Full detail, console and mobile GLBs with triangle counts.</small>
    {busy&&<span role="status">Processing locally…</span>}
    {error&&<span role="alert" className="text-amber-200">{error}</span>}
   </div>
 </details>;
}
