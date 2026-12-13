import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

const validPath=p=>/^(components|endpoints|helpers|pages|static\/__dev)\/[A-Za-z0-9_./-]+$/.test(p)&&!p.split('/').includes('..')&&!p.split('/').includes('.');
export function prepareRelease(manifest,source,version){
 if(!Number.isSafeInteger(version)||version<=0)throw Error('Use the actual current Floot source version.');
 if(!manifest?.replace||!manifest?.addOrReplace||!source||typeof source!=='object')throw Error('Invalid release input.');
 const out={};const original={...source};
 for(const [path,changes] of Object.entries(manifest.replace)){
  if(!validPath(path)||typeof source[path]!=='string')throw Error('Missing or invalid current source: '+path);
  let code=source[path];
  for(const [a,b] of changes){
   if(typeof a!=='string'||!a||typeof b!=='string'||code.split(a).length!==2)throw Error('Source anchor missing or ambiguous: '+path+' / '+String(a).slice(0,90));
   code=code.replace(a,b)
  }
  out[path]=code
 }
 for(const [path,code] of Object.entries(manifest.addOrReplace)){
  if(!validPath(path)||typeof code!=='string'||!code.trim()||Object.hasOwn(out,path))throw Error('Invalid or conflicting replacement: '+path);
  out[path]=code
 }
 const live=out['endpoints/pkr-live_POST.schema.ts']??source['endpoints/pkr-live_POST.schema.ts'];
 if(typeof live==='string'&&(/pkr-staging_POST\.schema/.test(live)||/existingSchema\s*\.\s*refine/.test(live)))throw Error('The reported endpoint schema import cycle is still present.');
 const changed=Object.entries(out).filter(([p,c])=>original[p]!==c);
 if(!changed.length)throw Error('No actual source changes.');
 const patch='*** Begin Patch\n'+changed.map(([p,c])=>'*** Add File: '+p+'\n'+c.split('\n').map(l=>'+'+l).join('\n')).join('\n')+'\n*** End Patch';
 return {files:out,request:{expected_version:version,patch},summary:{fileCount:changed.length,paths:changed.map(([p])=>p),version}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [manifestPath,sourceMapPath,versionArg]=process.argv.slice(2);
 if(!manifestPath||!sourceMapPath||!versionArg)throw Error('Usage: node prepare-release.mjs manifest.json source-map.json ACTUAL_FLOOT_VERSION');
 const result=prepareRelease(JSON.parse(fs.readFileSync(manifestPath,'utf8')),JSON.parse(fs.readFileSync(sourceMapPath,'utf8')),Number(versionArg));
 process.stdout.write(JSON.stringify(result.request));
 console.error(JSON.stringify(result.summary));
}
