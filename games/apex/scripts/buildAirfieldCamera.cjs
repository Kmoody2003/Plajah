// Builds the Apex teaser (cliff raceway + Meadowbrook liftoff, 45s) and the 10.6s opening into one offline HTML file.
// Run from the repo root: node games/apex/scripts/buildTeaser.cjs [out.html]
const fs=require('fs'),path=require('path'),es=require('esbuild')
const out=process.argv[2]||'Apex-Teaser.html'
const pub='public'
const assets={}
const add=(file,key)=>{assets[key]=fs.readFileSync(file).toString('base64')}
// Sovereign scan car: textures and LOD zones, keyed relative to sovereign_hy/.
const car=pub+'/games/apex/car/sovereign_hy/'
for(const key of fs.readdirSync(car,{recursive:true}))
  if(/\.jpg$|^zones[\\/].*glb$/.test(key)) add(car+key,key.replaceAll('\\','/'))
// Meadowbrook airfield surfaces and the driver avatar, keyed by their served path.
const served=['/games/apex/tex/engines/sc_v8_blower.jpg','/games/apex/avatar/body.glb','/games/apex/avatar/player.json','/games/apex/avatar/kit.json',
  ...['venue_asphalt','concrete','mud','venue_dirt','venue_sand'].map(n=>`/games/apex/tex/${n}.jpg`),
  ...fs.readdirSync(pub+'/games/apex/avatar/skins').filter(f=>/_male\.jpg$/.test(f)&&!f.startsWith('old_')).map(f=>'/games/apex/avatar/skins/'+f)]
for(const url of served) add(pub+url,url)
const logo='data:image/svg+xml;base64,'+fs.readFileSync(pub+'/games/apex/brand/apex-logo.svg').toString('base64')
const type=k=>k.endsWith('.jpg')?'image/jpeg':k.endsWith('.json')?'application/json':'model/gltf-binary'
const code=es.buildSync({stdin:{resolveDir:process.cwd(),contents:`
import {DefaultLoadingManager} from 'three'
import {playFilm} from './games/apex/src/airfieldCamera'
const urls={}
for(const [key,data] of Object.entries(window.assets)){
 const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
 urls[key]=URL.createObjectURL(new Blob([bytes],{type:(${type})(key)}))
}
const local=url=>{const u=String(url);return urls[u.split('sovereign_hy/').pop()]||urls[u.replace(/^https?:\\/\\/[^/]+/,'').split('?')[0]]}
DefaultLoadingManager.setURLModifier(url=>local(url)||url)
const net=window.fetch.bind(window)
window.fetch=(input,init)=>{const hit=typeof input==='string'||input instanceof URL?local(input):null;return net(hit||input,init)}
const menu=document.querySelector('main')
for(const button of document.querySelectorAll('button')) button.onclick=async()=>{
 const ctx=new AudioContext()
 const label=button.innerText
 button.innerText='LOADING...'
 menu.inert=true
 try {await ctx.resume();await playFilm(ctx,active=>menu.hidden=active,button.id==='teaser')}
 catch(e){console.error(e);document.querySelector('small').innerText=String(e)}
 finally {await ctx.close();button.innerText=label;menu.inert=false}
}
`},bundle:true,format:'iife',write:false,minify:true,logLevel:'silent',loader:{'.json':'json'},
  define:{'import.meta.glob':'emptyGlob','import.meta.env.BASE_URL':'"/"','import.meta.env.DEV':'false'}}).outputFiles[0].text
  .replaceAll('/games/apex/brand/apex-logo.svg',logo)
fs.writeFileSync(out,`<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width, initial-scale=1"><title>Plajah Motorsport | Apex</title><style>body{margin:0;display:grid;place-items:center;height:100vh;background:radial-gradient(ellipse at bottom,#50210b,#090909 65%);color:white;text-align:center;font:700 13px Arial;letter-spacing:.42em}h1{font:italic 1000 18vw/.95 Arial;letter-spacing:-.09em;margin:0 0 .18em;transform:skew(-7deg);padding-right:.1em}span{color:#ff6829}button{background:none;color:white;border:1px solid #ffffff66;padding:18px;margin:5px;cursor:pointer;font:bold 14px Arial}#teaser,button:hover{background:#ff6829;color:black}small{display:block;margin:28px;letter-spacing:.16em;color:#ccc}</style><main>PLAJAH MOTORSPORT<h1>AP<span>EX</span></h1><button id="teaser">PLAY TEASER &nbsp; 45s</button><button>ORIGINAL OPENING &nbsp; 10.6s</button><small>ESC TO EXIT</small></main><script>function emptyGlob(){return {}}window.assets=${JSON.stringify(assets)};${code.replaceAll('</script','<\\/script')}</script>`)
console.log(out,(fs.statSync(out).size/1e6).toFixed(1)+' MB')
