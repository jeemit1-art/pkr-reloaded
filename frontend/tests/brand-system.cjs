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
 assert(svg.includes('#FF695F'),'Approved coral motion accent missing: '+asset);
}
assert(read(brand+'pkr-night-mark.svg').includes('PKR Power Play spade P symbol'),'Power Play emblem must be named');
for(const cssFile of ['src/app/pkr-night-is-on.css','src/app/pkr-night-marketing.css','src/app/pkr-night-light.css']){
 assert(read(cssFile).includes('PKR EXCLUSIVE PAINT COMPILED'),'The legacy token mapper must not rewrite exact approved PKR colour values: '+cssFile);
}
const layout=read('src/app/layout.tsx');
assert(layout.includes("import './pkr-night-is-on.css'"),'Official identity CSS is mandatory');
assert(layout.includes("import './pkr-night-marketing.css'"),'Brand must cover public pages');
assert(layout.includes("import './pkr-palette-unified.css'"),'Decorative blue/citron palette must load after legacy styles');
assert(layout.includes("'/brand/pkr-powerplay-icon-v3.svg'"),'Browser icon must reflect Power Play brand');
const manifest=JSON.parse(read('public/manifest.json'));
assert.equal(manifest.name,'PKR — Your Private Game Club');
assert.equal(manifest.theme_color,'#0B0D14');
assert(manifest.icons.some(x=>x.src==='/brand/pkr-powerplay-icon-v3-512.png'));
assert(manifest.icons.some(x=>x.src==='/brand/pkr-powerplay-maskable-v3-512.png'&&x.purpose==='maskable'));
assert(fs.statSync(path.join(root,'public/brand/pkr-powerplay-icon-v3-512.png')).size>1000);
assert(fs.statSync(path.join(root,'public/brand/pkr-powerplay-maskable-v3-512.png')).size>1000);
assert(read('src/app/opengraph-image.tsx').includes('pkr-night-cover.svg'),'Social image must follow the approved brand');
assert(read('src/app/icon.tsx').includes('pkr-powerplay-icon-v3.svg'),'Android app icon must follow Power Play');
assert(read('src/app/apple-icon.tsx').includes('pkr-powerplay-icon-v3.svg'),'Apple icon must follow Power Play');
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
const flush=read('src/app/pkr-flush-canvas.css');
const reviewDesign=read('src/app/design-review/flush-review.css');
assert.doesNotThrow(()=>postcss.parse(flush),'Flush composition CSS must parse');
assert.doesNotThrow(()=>postcss.parse(reviewDesign),'Fictional walkthrough CSS must parse');
assert(layout.includes("import './pkr-flush-canvas.css'"),'Flush canvas needs to load after the palette');
assert(read('src/app/design-review/page.tsx').includes("import './flush-review.css'"),'The interactive preview must mirror live design');
assert(flush.includes(':not(:has(#gameScreen))'),'The poker canvas must be excluded');
assert(!flush.includes('#FF5A4D'),'Decorative red must stay retired');
for(const anchor of ['.pkr-no-stats','.pkr-cf-game-ticket','.pkr-member-roster','.pkr-results-ledger-row','.pkr-gn-payment-card','.pkr-rsvp-card','.pkr-primary-panel']){
 assert(flush.includes(anchor),'Missing flush treatment: '+anchor);
}
for(const anchor of ['.no-demo-kpis','.no-demo-game','.no-demo-person','.no-demo-podium','.no-demo-payment-row','.no-demo-app.mode-light']){
 assert(reviewDesign.includes(anchor),'Missing preview treatment: '+anchor);
}
assert(flush.includes('#F5F3EC'),'Warm light canvas colour must be consistent');
assert(flush.includes('PKR EXCLUSIVE PAINT COMPILED'),'Approved flat canvas must not be recoloured by the legacy PostCSS compiler');
console.log('PASS Power Play citron/silver/blue logos, versioned PWA icons, finance-safe colours and responsive branding');
