import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Resvg} from '@resvg/resvg-js';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),assets=path.join(root,'assets');
const source=fs.readFileSync(path.join(assets,'pkr-powerplay.svg'),'utf8');
const transparent=source.replace('<rect width="1024" height="1024" fill="#0B0D14"/>','');
if(source===transparent)throw Error('Approved icon background not recognised.');
const adaptive=transparent.replace('viewBox="0 0 1024 1024"','viewBox="-260 -260 1544 1544"');
for(const [name,content] of [['pkr-icon.png',source],['pkr-splash.png',transparent],['pkr-adaptive.png',adaptive]]){
 const result=new Resvg(content,{fitTo:{mode:'width',value:1024}}).render();
 if(result.width!==1024||result.height!==1024)throw Error('Invalid branded image dimensions.');
 fs.writeFileSync(path.join(assets,name),result.asPng());
}
console.log('Prepared approved PKR icon, splash mark and Android adaptive foreground.');
for(const mode of ['dark','light']){
 const name='pkr-wordmark-'+mode;
 const art=new Resvg(fs.readFileSync(path.join(assets,name+'.svg'),'utf8'),{fitTo:{mode:'width',value:1110}}).render();
 fs.writeFileSync(path.join(assets,name+'.png'),art.asPng());
}

// Native Clubhouse marks are generated from the same vector geometry as the web wordmark.
for(const mode of ['dark','light']){
 const name='pkr-clubhouse-mark-'+mode;
 const mark=new Resvg(fs.readFileSync(path.join(assets,name+'.svg'),'utf8'),{fitTo:{mode:'width',value:88}}).render();
 if(mark.width!==88||mark.height!==92)throw Error('Clubhouse mark dimensions changed');
 fs.writeFileSync(path.join(assets,name+'.png'),mark.asPng());
}

// Render original V5 artwork with the existing reviewed asset tool.
await import('./prepare-v5-assets.mjs');

// Separate reference-only images. Never overwrite the original game art.
const reference=path.resolve(root,'../frontend-clean/public');
for(const [name,input,width,height] of [['reference-wordmark','brand.svg',1110,385],['reference-table-art','reference-table.svg',1320,990],['reference-hero-background','reference-hero.svg',1500,750]]){
 const svg=fs.readFileSync(path.join(reference,input),'utf8');
 const art=new Resvg(svg,{fitTo:{mode:'width',value:width}}).render();
 if(art.width!==width||art.height!==height)throw Error('Reference artwork dimensions changed: '+name);
 fs.writeFileSync(path.join(assets,name+'.png'),art.asPng());
}
console.log('Prepared canonical reference-only wordmark, table and hero artwork.');

// Generate and checksum the exact tested reference fonts; no runtime download.
await import('./prepare-reference-fonts.mjs');
