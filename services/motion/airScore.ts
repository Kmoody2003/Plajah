import {buildKithQuestGrooveDoc} from '../melos/kithQuestChoraProjects';

type Title = {id:string; name:string; i:number; j:number; k:number};
// Borrow the Chora orchestra and sends only. Replace every clip, lane and note.
let palette: ReturnType<typeof buildKithQuestGrooveDoc> | undefined;
export function airScore(p:Title, enter:number, duration:number) {
  const {i,j,k}=p;
  const doc=palette??=buildKithQuestGrooveDoc('title','broadcast');
  const bpm=84+(i%5)*8+j*3+k;
  const beat=bpm/60, hit=enter*beat, end=duration*beat;
  const root=[50,53,48,45][k]+Math.floor(i/5);
  const third=k===0||k===2?4:3;
  const motif=[[0,7,12,14],[7,3,0,7],[12,7,14,12],[0,2,7,12],[14,12,7,0]][i%5];
  const parts=[
    ['harpA','kora','ob','fl'][k], 'vcA','vln2A',
    ['horn','cl','tpt','vlnmel'][k],'timp'
  ].slice(0,[5,3,2,4,4][j]);
  const arrangement=parts.map((part,index)=>{
    const original=doc.arrangement.find(t=>t.id.endsWith('_trk_'+part))!;
    const id=p.id+'-'+part;
    const notes:{id:string;startBeats:number;lengthBeats:number;key:number;vel:number}[]=[];
    function add(at:number,len:number,key:number,vel:number){
      if(at>=end-.35)return;
      notes.push({id:id+'-'+notes.length,startBeats:at,lengthBeats:Math.min(len,end-.25-at),key,vel});
    }
    if(index===0){
      add(0,hit*.4,root+19,54);
      motif.forEach((m,n)=>add(hit+n*[.5,.75,.25,.5,1][j],n===3?1:.38,root+12+(m===3?third:m),n===0?90:68));
    }
    if(index===1)add(hit,Math.min(3,end-hit),root-12,68);
    if(index===2)for(const m of [third,7])add(hit+.04,3.5,root+12+m,52);
    if(index===3){add(hit,1.45,root+7,76);add(hit+1.5,1.8,root+12,62)}
    if(index===4)add(hit,.7,root-12,72);
    return {...original,id,automationLanes:[],gainDb:original.gainDb-4,
      clips:[{id:id+'-clip',name:p.name,color:original.color,startBeats:0,lengthBeats:end,notes}]};
  });
  return {...doc,id:p.id,name:p.name,bpm,key:{...doc.key,tonic:root%12,scale:third===4?'major' as const:'minor' as const},modulators:[],arrangement};
}
export async function bounceAir(p:Title,enter:number,duration:number,save?:()=>boolean){
  const {renderGroove,downloadBlob}=await import('../melos/beats/render');
  const result=await renderGroove(airScore(p,enter,duration),[],{range:'song',bitDepth:24});
  if(!result)throw Error('Chora returned no audio');
  if(result.skippedInstruments>0)throw Error('Incomplete Chora instrumentation');
  if(save?.())downloadBlob(result.blob,p.id+'.wav');
  return result.buffer;
}
