import {createServer} from 'vite';
import {chromium} from 'playwright';
const server=await createServer({configFile:false,server:{watch:null,host:'127.0.0.1',port:38765},optimizeDeps:{noDiscovery:true,include:['three']}});
await server.listen();
let browser;
try{
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error(e.message));
  await page.goto(server.resolvedUrls.local[0]+'services/motion/airTiming.json');
  console.log(await page.evaluate(async()=>{
    const {bounceAir}=await import('/services/motion/airScore.ts');
    const {library,broadcastSpec}=await import('/services/motion/broadcast.ts');
    const results=[];
    for(const n of [0,29,399]){
      const p=library[n], b=await bounceAir(p,broadcastSpec(p.id).timing.enterSec,5.8);
      const peak=b.getChannelData(0).reduce((a,x)=>Math.max(a,Math.abs(x)),0);
      if(!(peak>.0001&&peak<=1&&b.duration>=5.79))throw Error(JSON.stringify([p.id,peak,b.duration]));
      results.push([p.id,peak,b.duration]);
    }
    return results;
  }));
}finally{await browser?.close();await server.close()}
