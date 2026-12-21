import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
const root=process.env.APEX_SHOOT||'D:/plajah-tmp/temp/ApexLiftoff';
const browser=await chromium.launch({args:process.env.APEX_CPU?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist','--force_high_performance_gpu']});
try{
const page=await browser.newPage({viewport:{width:1280,height:536}});
page.on('pageerror',e=>console.log(e.message));
page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,170))});
await page.goto(pathToFileURL(root+'/inserts.html').href+'?filmqa');
await page.click('#teaser',{timeout:120000});
await page.waitForFunction(()=>!!window.filmSeek,null,{timeout:150000});
await page.waitForTimeout(1200);
for(const [name,from,to] of [['runway',23,25.1],['apron',26.46,27.59],['takeoff',38.26,40.94],['dew',0,6.34],['wheel',13.74,15.7],['drift',18.4,21.4],['pilot',25.15,26.43],['details',27.6,29.07],['boot',29.47,29.95],['driver',30,31.79],['walk',31.83,34.89],['rotor',35.5,36.57],['cabin',36.65,38.2],['card',41.1,44.96]]){
if(process.argv.length>2&&!process.argv.slice(2).includes(name))continue;
const d=root+'/inserts/'+name;fs.mkdirSync(d,{recursive:true});
console.log(name);
for(let i=0;i<Math.floor((to-from)*24);i++){
const t=from+i/24;
const jpg=await page.evaluate(t=>window.filmSeek(t),t);
if(i===0)await page.waitForTimeout(600);const bytes=jpg?Buffer.from(jpg,"base64"):await page.screenshot({type:'jpeg',quality:96});
if(bytes.length<10000)throw Error('Blank insert: '+name+' '+i);
fs.writeFileSync(d+'/'+String(i).padStart(4,'0')+'.jpg',bytes);
}
}
}finally{await browser.close()}
