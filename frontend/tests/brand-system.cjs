'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),postcss=require('postcss');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

const brand='public/brand/';
for(const asset of ['pkr-night-mark.svg','pkr-night-logo.svg','pkr-night-icon.svg','pkr-night-cover.svg']){
 const svg=read(brand+asset);
 assert(svg.startsWith('<svg'),'Official SVG missing: '+asset);
 assert(svg.includes('#1046F8')&&svg.includes('#F5F5EF'),'Official blue/paper PKR identity colours missing: '+asset);
 assert(!svg.includes('#FF5A4D'),'Decorative red remains in PKR branding: '+asset);
}
assert(read(brand+'pkr-night-mark.svg').includes('PKR stacked-card spade symbol'),'Option C emblem should be named');
for(const cssFile of ['src/app/pkr-night-is-on.css','src/app/pkr-night-marketing.css','src/app/pkr-night-light.css']){
 assert(read(cssFile).includes('PKR EXCLUSIVE PAINT COMPILED'),'The legacy token mapper must not rewrite exact approved PKR colour values: '+cssFile);
}
const layout=read('src/app/layout.tsx');
assert(layout.includes("import './pkr-night-is-on.css'"),'Official identity CSS is mandatory');
assert(layout.includes("import './pkr-night-marketing.css'"),'Brand must cover public pages');
assert(layout.includes("import './pkr-palette-unified.css'"),'Decorative blue/citron palette must load after legacy styles');
assert(layout.includes("'/brand/pkr-option-c-icon-v2.svg'"),'Browser icon must reflect Option C brand');
const manifest=JSON.parse(read('public/manifest.json'));
assert.equal(manifest.name,'PKR — Your Private Game Club');
assert.equal(manifest.theme_color,'#0B0D14');
assert(manifest.icons.some(x=>x.src==='/brand/pkr-option-c-icon-v2-512.png'));
assert(manifest.icons.some(x=>x.src==='/brand/pkr-option-c-maskable-v2-512.png'&&x.purpose==='maskable'));
assert(fs.statSync(path.join(root,'public/brand/pkr-option-c-icon-v2-512.png')).size>1000);
assert(fs.statSync(path.join(root,'public/brand/pkr-option-c-maskable-v2-512.png')).size>1000);
assert(read('src/app/opengraph-image.tsx').includes('pkr-night-cover.svg'),'Social image must follow the approved brand');
assert(read('src/app/icon.tsx').includes('pkr-option-c-icon-v2.svg'),'Android app icon must follow Option C');
assert(read('src/app/apple-icon.tsx').includes('pkr-option-c-icon-v2.svg'),'Apple icon must follow Option C');
assert(read('src/components/PkrBrandMark.tsx').includes('/brand/pkr-night-mark.svg'),'Every app logo must be approved');
assert(read('src/components/MarketingBrandHeader.tsx').includes('/brand/pkr-night-logo.svg'),'Public wordmark must be approved');
assert(read('src/app/page.tsx').includes('THE NIGHT<br/><em>IS ON.</em>'),'Main landing headline must be approved');
const share=read('src/lib/pkr-results-image.ts');
assert(share.includes('/brand/pkr-night-mark.svg'),'Result sharing must show approved emblem');
assert(share.includes("'#2ACB91'")&&share.includes("'#FF7468'"),'Profit and loss colours must remain meaningful');
for(const p of ['src/app/pricing/page.tsx','src/app/home-poker-settlement/page.tsx','src/app/home-poker-game-tracker/page.tsx','src/app/poker-tournament-manager/page.tsx']){
 assert(read(p).includes('<MarketingBrandHeader/>'),'Official logo not used on '+p);
}
assert(!read('src/app/pkr-night-is-on.css').includes('background:url('),'No scenic or abstract background images in canonical app skin');
for(const file of ['src/app/pkr-night-is-on.css','src/app/pkr-night-light.css','src/app/pkr-night-marketing.css','src/app/pkr-palette-unified.css'])assert(!read(file).includes('#FF5A4D'),'Decorative coral remains in active app stylesheet: '+file);
console.log('PASS Option C blue/lime/paper logos, versioned PWA icons, finance-safe colours and responsive branding');
