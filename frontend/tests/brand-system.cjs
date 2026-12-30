'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),postcss=require('postcss');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

const brand='public/brand/';
for(const asset of ['pkr-powerplay-wordmark-badge.svg','pkr-night-logo.svg','pkr-night-icon.svg','pkr-night-cover.svg']){
 const svg=read(brand+asset);
 assert(svg.startsWith('<svg'),'Official SVG missing: '+asset);
 assert(svg.includes('#1046F8')&&svg.includes('#F5F5EF'),'Official blue/paper PKR identity colours missing: '+asset);
 assert(svg.includes('#FF695F'),'Approved coral motion accent missing: '+asset);
}
const approvedBadge=read(brand+'pkr-powerplay-wordmark-badge.svg');
const approvedCompact=read(brand+'pkr-powerplay-wordmark-compact.svg');
const pathsOf=svg=>[...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(m=>m[1]);
// All paths, gradients and the original aspect ratio of the owner-supplied SVG are retained.
const original=fs.readFileSync(path.resolve(root,'../frontend-clean/public/brand.svg'),'utf8');
assert.equal(require('node:crypto').createHash('sha256').update(original).digest('hex'),'6ea2a5fcfb8053da16da28c9f65b84008918f39c3a76b24c4c7dcdd6e0eccbe4');
for(const file of ['public/favicon.svg',brand+'pkr-wordmark-icon-v4.svg',brand+'pkr-wordmark-maskable-v4.svg']){const svg=read(file);assert.deepEqual(pathsOf(svg),pathsOf(original),'Complete original wordmark required: '+file);assert(svg.includes(original.trim().slice(original.indexOf('<defs>'),-6)),'Exact path attributes and gradients required: '+file);assert(svg.includes('viewBox="75 10 1110 385"'),'Preserve original aspect ratio');}
assert.deepEqual(pathsOf(approvedBadge),pathsOf(approvedCompact),'In-app badge must preserve all approved P/K/R artwork exactly');
assert.deepEqual(pathsOf(approvedCompact),pathsOf(read(brand+'pkr-powerplay-logo.svg')),'Compact wordmark must retain the complete original wordmark');
assert.equal(read(brand+'pkr-night-mark.svg'),approvedBadge,'Old emblem URL must serve the corrected full-wordmark badge');
assert(approvedBadge.includes('fill="#0B0D14"'),'Badge must use contrast-safe dark backing');
const scanSource=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(item=>item.isDirectory()?scanSource(path.join(dir,item.name)):[path.join(dir,item.name)]);
for(const file of scanSource(path.join(root,'src')).filter(f=>/\.(tsx?|css|jsx?|mjs)$/.test(f))){
 assert(!fs.readFileSync(file,'utf8').includes('/brand/pkr-night-mark.svg'),'Retired emblem reference in runtime source: '+file);
}
for(const cssFile of ['src/app/pkr-night-is-on.css','src/app/pkr-night-marketing.css','src/app/pkr-night-light.css']){
 assert(read(cssFile).includes('PKR EXCLUSIVE PAINT COMPILED'),'The legacy token mapper must not rewrite exact approved PKR colour values: '+cssFile);
}
const layout=read('src/app/layout.tsx');
assert(layout.includes("import './pkr-night-is-on.css'"),'Official identity CSS is mandatory');
assert(layout.includes("import './pkr-night-marketing.css'"),'Brand must cover public pages');
assert(layout.includes("import './pkr-palette-unified.css'"),'Decorative blue/citron palette must load after legacy styles');
assert(layout.includes("'/brand/pkr-wordmark-icon-v4.svg'"),'Browser icon must reflect Power Play brand');
const manifest=JSON.parse(read('public/manifest.json'));
assert.equal(manifest.name,'PKR — Your Private Game Club');
assert.equal(manifest.theme_color,'#0B0D14');assert.equal(manifest.background_color,'#0B0D14');assert.equal(manifest.id,'/dashboard','Existing installed application identity must not change');
assert(manifest.icons.some(x=>x.src==='/brand/pkr-powerplay-icon-v4-512.png'));
assert(manifest.icons.some(x=>x.src==='/brand/pkr-powerplay-maskable-v4-512.png'&&x.purpose==='maskable'));
for(const [kind,size] of [['icon',192],['icon',180],['icon',512],['maskable',512]])assert(fs.readFileSync(path.join(root,`public/brand/pkr-powerplay-${kind}-v4-${size}.png`)).equals(fs.readFileSync(path.join(root,`public/brand/pkr-powerplay-${kind}-v3-${size}.png`))),'Versioned icon must use exactly the approved PNG bytes');
assert(fs.statSync(path.join(root,'public/brand/pkr-powerplay-icon-v3-512.png')).size>1000);
assert(fs.statSync(path.join(root,'public/brand/pkr-powerplay-maskable-v3-512.png')).size>1000);
assert(read('src/app/opengraph-image.tsx').includes('pkr-night-cover.svg'),'Social image must follow the approved brand');
assert(read('src/app/icon.tsx').includes('pkr-wordmark-icon-v4.svg'),'Android app icon must follow Power Play');
assert(read('src/app/apple-icon.tsx').includes('pkr-wordmark-icon-v4.svg'),'Apple icon must follow Power Play');
assert(read('src/components/PkrBrandMark.tsx').includes('/brand/pkr-powerplay-wordmark-badge.svg'),'In-app uses complete production wordmark');
assert(read('src/components/MarketingBrandHeader.tsx').includes('/brand/pkr-powerplay-logo.svg'),'Public wordmark must use the canonical full asset');
const nav=read('src/components/PersistentNavigation.tsx');
const empty=read('src/components/PrivateClubGamesLobby.tsx');
// Approved V5 uses the compact original paths on both screens.
assert(nav.includes('/brand/pkr-powerplay-wordmark-compact.svg')&&nav.includes('pkr-powerplay-lockup--sidebar')&&nav.includes('pkr-powerplay-lockup--mobile')&&nav.includes('{logo()}')&&nav.includes('{logo(true)}'),'Both rendered shells use the approved compact artwork');
assert(nav.includes('/brand/pkr-powerplay-wordmark-compact-light.svg')&&nav.includes('pkr-powerplay-on-light')&&nav.includes('pkr-powerplay-on-dark'),'Light mode original assets');
assert.deepEqual(pathsOf(read(brand+'pkr-powerplay-wordmark-compact-light.svg')),pathsOf(approvedCompact),'Light logo preserves original geometry');
assert.doesNotThrow(()=>postcss.parse(read('src/app/pkr-v5-reference.css')),'Reference CSS parses');
assert(nav.includes('pkr-persistent-nav')&&nav.includes('pkr-universal-bottom-nav'),'Production shell restored');
assert(empty.includes('data-pkr-empty-state="games"')&&empty.includes('No upcoming games')&&empty.includes('Schedule your next session and invite your players.')&&empty.includes('Your host has not scheduled another game yet.')&&!empty.includes('pkr-powerplay-lockup--empty'),'Functional role-specific V5 empty state without duplicate logo');
const compact=read('public/brand/pkr-powerplay-wordmark-compact.svg');
assert(compact.includes('url(#silver)')&&compact.includes('url(#blue)')&&compact.includes('url(#lime)'),'Mobile letters must keep the three approved colours');
assert(!compact.includes('THE NIGHT IS ON'),'Compact header should not shrink the tagline to unreadable sizes');
const compactLight=read('public/brand/pkr-powerplay-wordmark-compact-light.svg');
assert(compactLight.includes('url(#silver)')&&compactLight.includes('url(#blue)')&&compactLight.includes('url(#lime)'),'Light mode must also keep the approved three colours');
const logoModeCss=read('src/app/pkr-powerplay-identity.css');
assert(logoModeCss.includes('html[data-pkr-personal-style="private-club"][data-pkr-personal-theme="light"]')&&
 logoModeCss.includes('img.pkr-powerplay-on-dark{display:none!important}')&&
 logoModeCss.includes('img.pkr-powerplay-on-light{display:block!important}'),
 'Light appearance must switch to the approved high-contrast logo');
for(const p of ['src/app/games/[id]/rsvp/page.tsx','src/app/phone-invite/[token]/page.tsx','src/app/mobile-login/page.tsx']){
 const src=read(p);
 assert(src.includes('/brand/pkr-powerplay-wordmark-compact.svg'),'PKR entry/RSVP uses original complete compact identity: '+p);
}
assert(read('src/components/NotificationStyleTester.tsx').includes('POWER PLAY · THE NIGHT IS ON'),'Notification lab must not advertise superseded logo branding');
assert(layout.includes("import './pkr-powerplay-identity.css'"),'Approved wordmark overrides must load after legacy navigation themes');
assert(read('src/app/page.tsx').includes('THE NIGHT<br/><em>IS ON.</em>'),'Main landing headline must be approved');
const share=read('src/lib/pkr-results-image.ts');
assert(share.includes('/brand/pkr-powerplay-wordmark-compact.svg'),'Result sharing uses original identity');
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
assert(read('src/app/pkr-personal.css').includes('--pkr-personal-canvas:#F5F3EC')&&flush.includes('--pkr-private-flat-20261129-canvas:var(--pkr-personal-canvas)'),'Warm light canvas must come from canonical palette');
assert(flush.includes('PKR EXCLUSIVE PAINT COMPILED'),'Approved flat canvas must not be recoloured by the legacy PostCSS compiler');
console.log('PASS complete approved PKR wordmark geometry, retired emblem exclusion, versioned device icons, finance-safe colours and responsive branding');
