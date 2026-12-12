import fs from 'node:fs';
const [manifestPath,sourcePath]=process.argv.slice(2);
if(!manifestPath||!sourcePath)throw Error('Usage: node prepare.mjs manifest.json source-map.json');
const m=JSON.parse(fs.readFileSync(manifestPath,'utf8')),s=JSON.parse(fs.readFileSync(sourcePath,'utf8')),out={};
for(const [path,changes] of Object.entries(m.replace)){
 let code=s[path];if(typeof code!=='string')throw Error('Missing source '+path);
 for(const [a,b] of changes){if(!a||code.split(a).length!==2)throw Error('Missing/ambiguous replacement in '+path+': '+a.slice(0,70));code=code.replace(a,b)}
 out[path]=code
}
Object.assign(out,m.addOrReplace);
const patch='*** Begin Patch\n'+Object.entries(out).map(([path,code])=>'*** Add File: '+path+'\n'+code.split('\n').map(l=>'+'+l).join('\n')).join('\n')+'\n*** End Patch';
process.stdout.write(JSON.stringify({expected_version:m.expectedFlootVersion,patch}));
