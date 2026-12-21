export type TextureUsage='asset'|'surface'|'unclassified';
export interface PlatformTextureSet {
  id:string;
  usage:TextureUsage;
  /** Original public URLs including alternate resolutions and compressed variants. */
  maps:Partial<Record<string,string[]>>;
}
let catalog:Promise<PlatformTextureSet[]>|undefined;

/** Metadata only. No images or renderer dependencies until a consumer picks a map. */
export function platformTextures():Promise<PlatformTextureSet[]> {
  return catalog??=fetch('/playkit/materials/catalog.json').then(async response=>{
    if(!response.ok)throw new Error('Texture catalog HTTP '+response.status);
    const data=await response.json();
    if(data.version!==1||!Array.isArray(data.items))throw new Error('Unsupported texture catalog');
    return data.items;
  }).catch(error=>{catalog=undefined;throw error});
}

export async function findPlatformTextures(query:string,usage?:TextureUsage){
  const words=query.toLowerCase().split(/\s+/);
  return (await platformTextures()).filter(set=>(!usage||set.usage===usage)&&words.every(word=>set.id.toLowerCase().includes(word)));
}

export function industrialMaps(id:'board-concrete'|'red-brick'|'corrugated-steel'){
  const root='/playkit/materials/industrial/'+id;
  return {base:root+'-base.webp',normal:root+'-normal.webp',roughness:root+'-roughness.webp'};
}

/** Prefer the requested size, then the nearest smaller image. KTX2 requires an explicit decoder. */
export function selectTextureUrl(set:PlatformTextureSet,role:string,maxSize=2048,ktx2=false){
  const choices=(set.maps[role]??[]).flatMap(url=>{
    const compressed=/\.ktx2$/i.test(url);
    if((compressed&&!ktx2)||/\.(dds|hdr|exr)$/i.test(url))return [];
    const match=url.match(/[_-](\d+)(k?)\.[^.]+$/i);
    const size=match ? Number(match[1])*(match[2]?1024:1) : 0;
    if(size>maxSize)return [];
    return [{url,size,compressed}];
  });
  return choices.sort((a,b)=>b.size-a.size||Number(b.compressed)-Number(a.compressed))[0]?.url;
}
