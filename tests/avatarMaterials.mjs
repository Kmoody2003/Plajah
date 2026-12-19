import {build} from 'esbuild';
import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
const result=await build({bundle:true,write:false,plugins:[{name:'skin',setup(b){
 b.onLoad({filter:/skinMaterial\.ts$/},({path})=>({loader:'ts',contents:readFileSync(path,'utf8')+'\nexport {drawTeeth};'}))
}}],stdin:{resolveDir:process.cwd(),contents:`
import * as T from 'three';
import {applyEyeLook} from './playkit/avatar/eyeMaterial';
import {drawTeeth} from './playkit/avatar/skinMaterial';
import {createAaaHairMaterial} from './playkit/avatar/wardrobe/hairEngine';
import {segmentBend} from './playkit/avatar/poseMuscleFlex';
const axis=new T.Vector3(1,0,0),q=new T.Quaternion();
if(segmentBend(q,new T.Quaternion().setFromAxisAngle(axis,1),axis)>1e-6 ||
 Math.abs(segmentBend(q,new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),1),axis)-1)>1e-6)throw Error('joint swing');
const r=new T.WebGLRenderer(),scene=new T.Scene(),cam=new T.PerspectiveCamera(40,3,.1,30);
r.setSize(384,128);cam.position.z=4;
const skin=new T.MeshPhysicalMaterial();drawTeeth(skin);
const geo=new T.SphereGeometry(.8,32,24);
const eye=new T.Mesh(geo.clone());applyEyeLook([eye],{iris:'#387c64'});
const hair=new T.Mesh(geo,createAaaHairMaterial({color:'#654024'}));hair.position.x=2;
const face=new T.Mesh(geo,skin);face.position.x=-2;
scene.add(face,eye,hair);
const errors=[];
r.debug.onShaderError=(gl,p,v,f)=>errors.push(gl.getShaderInfoLog(v)+gl.getShaderInfoLog(f));
r.render(scene,cam);
const light=new T.DirectionalLight(0xffffff,2);light.position.set(2,3,4);scene.add(light);
r.render(scene,cam);
window.check={errors,draws:r.info.render.calls,gl:r.getContext().getError()};
`}});
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage();
 page.on('pageerror',e=>console.error(e.message));
 await page.addScriptTag({content:result.outputFiles[0].text});
 const check=await page.evaluate(()=>window.check);
 console.log(check);
 if(!check||check.errors.length||check.gl||check.draws<3)process.exitCode=1;
}finally{await browser.close()}
