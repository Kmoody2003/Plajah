import {readdirSync,writeFileSync} from 'node:fs';
import {sep} from 'node:path';
// Index deployable maps in place. Never duplicate GPU assets or include review art.
const roles={base:'base',basecolor:'base',diff:'base',diffuse:'base',color:'base',albedo:'base',normal:'normal',nrm:'normal',nor_gl:'normal',rough:'roughness',roughness:'roughness',rgh:'roughness',mr:'metalRough',arm:'orm',orm:'orm',ard:'ard',metallic:'metalness',metalness:'metalness',ao:'ao',mask:'mask',hgt:'height',height:'height',disp:'height',emissive:'emissive',opacity:'opacity'};
const pattern=new RegExp('(?:^|[_.-])('+Object.keys(roles).join('|')+')(?:[_-](\\d+k?))?$','i');
const sets=new Map();
for(const root of ['games','kith-party','academia-games','textures','playkit/materials']){
 for(const rel of readdirSync('public/'+root,{recursive:true}).sort()){
  const path=root+'/'+rel.split(sep).join('/');
  if(!/\.(?:png|webp|jpe?g|ktx2|avif|hdr|exr|dds)$/i.test(path))continue;
  const dir=path.slice(0,path.lastIndexOf('/')),stem=path.slice(dir.length+1,path.lastIndexOf('.'));
  if(/\/(?:screenshots|review|refs|portraits|loading|commercials|menu|play|art)(?:\/|$)/i.test(dir)||/before_|debug/i.test(stem))continue;
  const m=stem.match(pattern);
  if(!m&&!/(^textures|^playkit|\/(?:textures?(-v\d+)?|tex|pbr|trees|car|avatar|terrain|sprites|flora|vehicles|cyberforest|elderwood|rock)(?:\/|$))/i.test(dir))continue;
  const id=m?dir+(m.index?'/'+stem.slice(0,m.index):''):dir+'/'+stem.replace(/_(512|1024|2048|4096)$/,'');
  const usage=/\/(models|car|avatar|vehicles|sprites|trees|flora|hero-facades|characters|creatures|weapons)\//.test(path)?'asset':m||root==='textures'||dir.includes('/tex')?'surface':'unclassified';
  if(!sets.has(id))sets.set(id,{id,usage,maps:{}});
  const role=m?roles[m[1].toLowerCase()]:'base';
  (sets.get(id).maps[role]??=[]).push('/'+path);
 }
}
const items=[...sets.values()];
writeFileSync('public/playkit/materials/catalog.json',JSON.stringify({version:1,items})+'\n');
console.log(items.length,items.flatMap(i=>Object.values(i.maps).flat()).length);
