import {meshToGlb} from '../document';
import {atlasMesh,reduceMesh} from './production';
import {toTriangles,type PolyMesh} from './polyMesh';
import type {Finish} from './guidedModeling';

export async function variantArchive(source:PolyMesh,finish:Finish,flat:boolean,atlas:boolean,padding:number) {
 const {zipSync,strToU8}=await import('fflate');
 const entries:Record<string,Uint8Array>={};
 const counts:Record<string,number>={};
 for(const [name,ratio] of [['full',1],['console',0.55],['mobile',0.22]] as const){
   const mesh=ratio===1?source:await reduceMesh(source,ratio);
   const tris=atlas?atlasMesh(mesh,flat,padding):toTriangles(mesh,flat);
   if(!tris.indices.length)throw Error('No triangles to export.');
   counts[name]=tris.indices.length/3;
   entries[name+'.glb']=new Uint8Array(await (await meshToGlb(tris,name,finish)).arrayBuffer());
 }
 entries['manifest.json']=strToU8(JSON.stringify({triangles:counts,finish,atlas,targets:{console:0.55,mobile:0.22}},null,2));
 return new Blob([new Uint8Array(zipSync(entries,{level:0}))],{type:'application/zip'});
}
