import React,{useEffect,useState,useRef} from 'react';
import {createPortal} from 'react-dom';
import {broadcastSpec,library,looks,layouts,scenes,preset,renderAir} from '../../services/motion/broadcast';
import type {TelaMotionTemplateSpec as Spec} from '../../types';
export function AirPicker({useSpec,value}:{useSpec:(s:Spec)=>void;value?:Spec}){
 const [open,set]=useState(false),[id,pick]=useState(library[0].id),[fields,edit]=useState<Record<string,string>>({});
 const canvas=useRef<HTMLCanvasElement>(null), p=library.find(a=>a.id===id)!;
 const audio=useRef<AudioContext|null>(null),clock=useRef<number|null>(null);
 const [status,report]=useState('');
 function stop(){
   const old=audio.current;
   audio.current=null;clock.current=null;
   if(old)void old.close();
 }
 async function listen(save=false){
   if(audio.current){stop();report('');return}
   const ctx=audio.current=new AudioContext();
   report('Rendering Chora cue...');
   try{
     await ctx.resume();
     const {bounceAir}=await import('../../services/motion/airScore');
     const buffer=await bounceAir(p,broadcastSpec(id).timing!.enterSec!,5.8,()=>save&&audio.current===ctx);
     if(audio.current!==ctx)return;
     if(save){stop();report('');return}
     const src=ctx.createBufferSource(),gain=ctx.createGain();
     src.buffer=buffer;src.connect(gain).connect(ctx.destination);
     const start=ctx.currentTime+.05;
     gain.gain.setValueAtTime(.8,start+5.1);
     gain.gain.linearRampToValueAtTime(0,start+5.8);
     clock.current=start;
     src.onended=()=>{if(audio.current===ctx){stop();report('')}};
     src.start(start,0,5.8);report('Stop cue');
   }catch{if(audio.current===ctx){stop();report('Cue unavailable. Retry')}}
 }
 useEffect(()=>{
 report('');
 if(!open)return;
 const c=canvas.current!.getContext('2d')!,s=broadcastSpec(id,fields);
 let raf=0,start=performance.now();
 const frame=(now:number)=>{
 const t=clock.current!==null&&audio.current?Math.max(0,audio.current.currentTime-clock.current):((now-start)/1000)%6;
 c.clearRect(0,0,960,540);
 renderAir(c,s,960,540,t,Math.min(1,t/s.timing!.enterSec!),Math.min(1,Math.max(0,(t-5.1)/.7)));
 raf=requestAnimationFrame(frame);
 };
 raf=requestAnimationFrame(frame);return ()=>{cancelAnimationFrame(raf);stop()};
 },[open,id,fields]);
 const input={background:'#242736',color:'white',padding:9,borderRadius:6,minWidth:0};
 return <><button type="button" style={{...input,fontSize:12}} onClick={()=>{pick(value&&preset(value)?.id||library[0].id);edit(value?.fields||{});set(true)}}>3D titles</button>
 {open&&createPortal(<div role="dialog" aria-label="Broadcast titles" style={{position:'fixed',inset:0,zIndex:99999,background:'#04060bd9',display:'grid',placeItems:'center'}} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape')set(false)}}>
 <div style={{background:'#10131d',color:'white',width:'min(760px,95vw)',maxHeight:'94vh',overflow:'auto',padding:20,borderRadius:16,font:'14px Arial'}}>
 <button style={{...input,float:'right'}} onClick={()=>set(false)}>Close</button>
 <h2 style={{fontSize:20}}>Broadcast studio</h2><p>400 combinations · {p.name}</p>
 <canvas ref={canvas} width={960} height={540} style={{width:'100%',background:'radial-gradient(ellipse at center,#253046,#060811)',margin:'12px 0'}}/>
 <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:8}}>
 {[scenes,layouts,looks].map((list,j)=><select key={j} style={input} aria-label={['Scene','Layout','Finish'][j]} value={[p.i,p.j,p.k][j]} onChange={e=>{const a=[p.i,p.j,p.k];a[j]=Number(e.target.value);pick('air-'+a.join('-'))}}>{list.map((v,i)=><option key={i} value={i}>{v}</option>)}</select>)}
 {['title','subtitle'].map(k=><input key={k} aria-label={k} style={input} value={fields[k]??(k==='title'?'AFTERLIGHT':'A PLAJAH ORIGINAL')} onChange={e=>edit({...fields,[k]:e.target.value})}/>)}
 {Object.entries({quality:['Balanced','Speed','Detail'],speed:['Normal','Slow','Fast'],grade:['Natural','Contrast']}).map(([key,opts])=><select key={key} aria-label={key} style={input} value={fields[key]||opts[0]} onChange={e=>edit({...fields,[key]:e.target.value})}>{opts.map(x=><option key={x} value={x}>{key} · {x}</option>)}</select>)}
 <button type="button" style={input} onClick={()=>listen()}>{status||'Preview Chora cue'}</button>
 <button type="button" style={input} disabled={!!audio.current} onClick={()=>listen(true)}>Save WAV with tail</button>
 <button style={{...input,background:'#e9bf80',color:'#10131d'}} onClick={()=>{useSpec(broadcastSpec(id,fields));set(false)}}>Use title</button>
 </div></div></div>,document.body)}</>;
}
