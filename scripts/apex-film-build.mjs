// Run from the Plajah root. Keep the dev-only replay/shot controls in this private capture build.
import path from 'node:path';
import {build} from 'vite';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
const root=process.env.APEX_SHOOT||'D:/plajah-tmp/temp/ApexLiftoff';
fs.mkdirSync(root,{recursive:true});
await build({
  configFile:'games/apex/vite.check.config.mjs',
  plugins:[{name:'review-hooks',enforce:'pre',transform(code,id){
    if(id.endsWith('/region.ts'))return code.replaceAll('import.meta.env.DEV','true');
  }}],
  build:{outDir:path.resolve('.apex-film/play'),minify:false,reportCompressedSize:false,emptyOutDir:false}
});
execFileSync(process.execPath,['games/apex/scripts/buildTeaser.cjs',path.join(root,'inserts.html')],{stdio:'inherit'});

