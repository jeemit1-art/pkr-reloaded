'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),postcss=require('postcss');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');

/* Brand parity is now canonical. Archived palettes remain in source for rollback,
   but no longer control the shipped product or replace the approved experience. */
const css=read('src/app/pkr-night-is-on.css');
assert.doesNotThrow(()=>postcss.parse(css),'The approved design must parse');
for(const token of ['--pkr-no-ink:var(--pkr-brand-ink)','--pkr-no-blue:var(--pkr-slate-hero,#18243A)','--pkr-no-coral:var(--pkr-personal-accent)','--pkr-no-citron:var(--pkr-brand-lime)']){
 assert(css.includes(token),'Approved PKR token missing: '+token);
}
const settings=read('src/components/PersonalAppearance.tsx');
const boot=read('public/pkr-appearance-init.js');
const lib=read('src/lib/personal-appearance.ts');
const nav=read('src/components/PersistentNavigation.tsx');
assert(settings.includes('<h2>Appearance</h2>')&&settings.includes('PKR Power Play'),'Account must describe the official identity and colour preferences');
assert(!/<img\b|pkr-no-brand-identity/.test(settings),'Account preferences must not render a second brand logo');
assert(nav.includes('/brand/pkr-powerplay-wordmark-compact.svg')&&nav.includes('/brand/pkr-powerplay-wordmark-compact-light.svg')&&nav.includes('{logo()}')&&nav.includes('{logo(true)}'),'The official wordmark remains in both responsive shells');
assert(!read('src/app/layout.tsx').includes("import './pkr-clubhouse.css'"),'Rejected theme must not ship');
assert(!settings.includes('chooseStyle(option.id)'),'Casino picker must not be presented as a brand');
assert(boot.includes("setAttribute('data-pkr-personal-style','private-club')"),'Before hydration use canonical composition');
assert(boot.includes("setAttribute('data-pkr-personal-theme',resolved)"),'Before hydration honour approved Dark/Light/Device appearance');
assert(settings.includes("setAttribute('data-pkr-personal-style','private-club')"),'React must preserve the same brand');
assert(settings.includes("resolvedAppearance(current.current,media.matches)"),'The real app must honour each selected colour mode');
assert(settings.includes('Follow device')&&settings.includes('aria-pressed'),'Account must show interactive colour preferences');
assert(read('src/components/PersistentNavigation.tsx').includes('pkr-primary-colour-mode'),'Colour mode must remain discoverable on mobile and desktop');
assert(read('src/app/pkr-night-light.css').includes('data-pkr-personal-theme="light"'),'Light mode must have a distinct official surface palette');
assert(lib.includes("DEFAULT_VISUAL_STYLE:VisualStyle='private-club'"),'Support fallback for older installs');
assert(lib.includes("!/^\\/games\\/[^/]+\\/(play|tv)"),'Exclude protected gameplay');
assert(css.includes(':not(:has(#gameScreen))'),'Design cannot paint the live table');
for(const cls of ['pkr-no-hero','pkr-no-next-ticket','pkr-no-player-pass','pkr-no-stats','pkr-no-games-hero','pkr-no-results','pkr-no-payments-hero']){
 assert(css.includes('.'+cls),'Product design missing '+cls);
}
assert(read('src/app/layout.tsx').includes("import './pkr-night-is-on.css'"),'The approved brand must be loaded');
assert(read('src/components/RoomDashboardDual.tsx').includes('PrivateClubHostHome'),'Host view stays connected');
assert(read('src/components/PlayerRoomDashboard.tsx').includes('PrivateClubPlayerHome'),'Player view stays connected');
assert(read('src/app/account/page.tsx').includes('PersonalAppearanceSettings'),'Account settings remain available');
assert(read('src/app/account/page.tsx').includes('Preview the player experience'),'Host role preview remains available');
console.log('PASS canonical PKR brand: one identity, protected gameplay, preserved host/player features');
