const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const layout=fs.readFileSync(path.join(root,'app/layout.tsx'),'utf8'),css=fs.readFileSync(path.join(root,'app/workspace.css'),'utf8'),workspace=fs.readFileSync(path.join(root,'app/workspace.tsx'),'utf8');
assert.deepEqual([...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map(m=>m[1]),['./workspace.css']);
require('node:child_process').execFileSync(process.execPath,[path.join(root,'scripts/reference-css.cjs'),'--check'],{stdio:'inherit'});
assert(!/@import\b/.test(css));
for(const value of ['--bg:#0b0f17','--panel:#141d2a','--bg:#f4f6f8','grid-template-columns:222px minmax(0,1fr)','grid-template-rows:64px minmax(0,1fr)','max-width:1240px','min-height:266px','min-height:236px','@container pkr (max-width:820px)'])assert(css.includes(value),value);
const cleanFiles=fs.readdirSync(path.join(root,'app'),{recursive:true}).filter(p=>/\.tsx?$/.test(p));
// Batch 3 uses these five reviewed shared helpers: domain validation and
// selection, saved preference/attendance readback, and local DOM geometry.
// No React component, legacy style, or gameplay presentation import is allowed.
const allowed=['@domain/api','@domain/game-status','@domain/room-payment-schedule','@domain/payment-overview','@domain/game-hub','@domain/smart-host','@domain/invitation-api','@domain/invitation-qr','@domain/historical-review','@domain/whatsapp-sharing','@domain/billing-journey','@domain/push','@domain/payment-state','@domain/payment-history-contract','@domain/payment-filters','@domain/payment-review','@domain/saved-reconciliation','@domain/approval-queue-contract','@domain/invitation-lifecycle','@domain/invitation-identity','@domain/notification-link','@domain/push-test-retry','@domain/device-delivery','@domain/notification-policy','@domain/notification-diagnostics-contract','@domain/club-refresh','@domain/cross-club-balances','@domain/payment-age','@domain/payment-reminder-contract','@domain/home-payment-amounts','@domain/home-attention-contract','@domain/dashboard-insights','@domain/dashboard-insights-web','@domain/player-financial-view','@domain/notification-visit','@domain/dialog-focus-visibility','@domain/invited-game-readback','@domain/payment-selection-view','@domain/section-strip-geometry','@domain/shared-layout-choice','@domain/batch4-schedule','@domain/batch4-reporting','@domain/batch4-series','@domain/batch4-report-pages','@domain/batch4-cross-club','@domain/batch4-notices','@domain/batch4-share-review','@domain/batch4-membership-contract','@domain/batch4-attendance-contract','@domain/batch4-identity','@domain/batch4-readiness','@domain/batch4-avatar','@domain/batch4-payment-draft','@domain/batch5-update-safety','@domain/batch5-notification-rooms','@domain/membership-access','@domain/player-admin-display','@domain/batch6-account-safety','@domain/batch6-support'];
for(const name of cleanFiles){const source=fs.readFileSync(path.join(root,'app',name),'utf8');for(const importPath of [...source.matchAll(/from ['"](@domain\/[^'"]+)['"]/g)].map(m=>m[1]))assert(allowed.includes(importPath),importPath);assert(!/from ['"].*(components\/|pkr-v5|legacy|@\/)/.test(source),name);if(name!=='layout.tsx')assert(!/import\s+['"][^'"]+\.css['"]/.test(source),name)}
for(const value of ['.payment-summary{display:grid;grid-template-columns:1fr 1fr','.segment{display:inline-flex','.payment-row{gap:9px}','.account-grid{display:grid;grid-template-columns:220px minmax(0,1fr)','.tool-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))','.calendar{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))'])assert(css.includes(value),value);
// React-bearing modules resolve React from this application, not the sibling build.
// Their reviewed implementations must remain identical apart from domain import paths.
for(const name of ["PaymentHistoryPanel.tsx","InviteHistoryPanel.tsx","notification-delivery-panels.tsx","use-push-test-retry.ts","use-web-delivery.ts","use-home-attention.ts","use-dashboard-insights.ts","use-notification-visit.ts"]){
 const original=fs.readFileSync(path.resolve(root,'../frontend/src/lib',name),'utf8');
 const clean=fs.readFileSync(path.join(root,'app',name),'utf8');
 assert.equal(clean,original.replace(/from '\.\/([^']+)'/g,"from '@domain/$1'"),'Shared behaviour parity: '+name);
}
assert.equal(fs.readFileSync(path.join(root,'app/home-attention-web.ts'),'utf8'),fs.readFileSync(path.resolve(root,'../frontend/src/lib/home-attention-web.ts'),'utf8').replace(/from '\.\/([^']+)'/g,"from '@domain/$1'").replace("from '@domain/use-home-attention'","from './use-home-attention'"),'Home attention web adapter parity');
console.log('PASS clean design boundary, exact reference dimensions, shared domain allowlist and local React module parity');

// The hashes are of the actual approved HTML SVG functions with only generated
// IDs and embedded role/label/class attributes normalised for standalone files.
const sha=name=>require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'public',name))).digest('hex');
assert.equal(sha('brand.svg'),'6ea2a5fcfb8053da16da28c9f65b84008918f39c3a76b24c4c7dcdd6e0eccbe4');
assert.equal(sha('reference-table.svg'),'5f2cfa1e33db27dd94fbbaffd7d17b6ed39d50a480456800e3c8fa2317e8f393');
assert(workspace.includes("import {referenceTableSvg} from './reference-table-svg'"));
assert(workspace.includes('dangerouslySetInnerHTML={{__html:referenceTableSvg}}'));
assert(!workspace.includes('src="/reference-table.svg"'));
const svgSource=fs.readFileSync(path.join(root,'public/reference-table.svg'),'utf8');
const artModule=fs.readFileSync(path.join(root,'app/reference-table-svg.ts'),'utf8');
assert.equal(artModule,'// Generated only from the SHA-256 verified approved artwork.\nexport const referenceTableSvg = '+JSON.stringify(svgSource)+';\n');
for(const rule of ['.bottom .nav-btn[aria-current=page]{background:transparent}','.segment[aria-label="Payment scope"],.segment[aria-label="Results period"]{justify-self:stretch;width:100%}','.hero .table-art>svg{display:block;width:100%;height:100%}'])assert(css.includes(rule),rule);
const avatar=fs.readFileSync(path.join(root,'app/workspace-avatar.tsx'),'utf8');assert(avatar.includes('key={src}')&&avatar.includes("visibility:loaded?'hidden':'visible'")&&avatar.includes("visibility:loaded?'visible':'hidden'")&&avatar.includes('onLoad={()=>setLoaded(true)}')&&avatar.includes('onError={()=>{setLoaded(false);setIndex(i=>i+1)}}')&&avatar.includes('key={JSON.stringify(sources)}'));
console.log('PASS approved standalone artwork and avatar fallback contract');

assert(css.includes('html[data-theme=light] .bottom .nav-btn[aria-current=page]{background:transparent;color:#496a16}'),'Light mobile selection must override desktop specificity');

// Exact reference acceptance corrections; no legacy CSS imports or new data paths.
const gameViewContract="values={['Overview','Calendar','RSVPs & sharing','History',...(manager?['Hosting tools']:[])]}";
assert(workspace.includes(gameViewContract),'V2 Games navigation retains all destinations and manager-only Hosting tools in the approved order');
assert(!workspace.includes('className="staging-review-banner"'));
assert(css.includes('.field>input[type=file]::file-selector-button'));
assert(css.includes('.reference-tabs[data-count="4"]{grid-template-columns:repeat(4,minmax(0,1fr))}'));
const payments=fs.readFileSync(path.join(root,'app/payments.tsx'),'utf8');assert(payments.indexOf('className="ledger-tools"')<payments.indexOf('data-testid="clean-payment-rows"'),'V2 ledger tools precede records');
const results=fs.readFileSync(path.join(root,'app/performance.tsx'),'utf8');assert(results.includes("period:'All time'")&&results.includes('data-report-state="empty"')&&results.includes('data-report-state="offline"'),'V2 verified report states and default period');
console.log('PASS consolidated reference form, navigation and ledger hierarchy contracts');

// Owner-reported acceptance defects: no two selectors in layout, no same-club
// record reset and a directly accessible, acknowledged local sign-out.
assert.equal((workspace.match(/\{clubOpen&&<ClubSwitcher/g)||[]).length,1);
assert(!workspace.includes('clubOpen&&<label')&&!workspace.includes('clubOpen&&<section'));
assert(workspace.includes('setClubOpen(false);if(id===roomId)return;'));
const account=fs.readFileSync(path.join(root,'app/account-controls.tsx'),'utf8');
const signout=account.slice(account.indexOf('async function signOutCurrentAccount'),account.indexOf('export function SessionSignOut'));
assert(signout.includes("ack?.ok!==true")&&signout.includes("window.location.replace(switchAccount?'/mobile-login?help=recover':'/mobile-login')"));
assert(signout.indexOf("verifyWork();")<signout.indexOf("api.auth.logout()")&&signout.indexOf("ack?.ok!==true")<signout.indexOf("clearToken();")&&signout.indexOf("clearToken();")<signout.indexOf("window.location.replace("));
assert(signout.includes("localStorage.removeItem('pkr-clean-room')")&&signout.includes("assertAccountExitSafe"));
assert(account.includes('if(!sameOriginReview)await releaseReviewPushBeforeLogout(memberId)'));
assert(fs.readFileSync(path.join(root,'app/reference-pages.tsx'),'utf8').includes('<SessionSignOut memberId={user.id} retainedWork={retainedWork}/>'));
console.log('PASS single club chooser and visible verified session sign-out');

const experience=fs.readFileSync(path.join(root,'app/club-experience.tsx'),'utf8');
assert(workspace.includes('<ExperienceDialog key={user.id+')&&workspace.includes(gameViewContract));
assert(experience.includes('await access(scope,review.manager)')&&experience.includes('if(!check(after))'));
assert(experience.includes('personalLedger(room.id,memberId')&&experience.includes('after.id!==memberId'));
assert(experience.includes('No gameplay controls, financial amounts, player names, guest links or public access'));
console.log('PASS club planning, account-scoped summaries and read-only companion boundary');

const installedManifest=JSON.parse(fs.readFileSync(path.join(root,'public/pkr-clean.webmanifest'),'utf8'));
assert.equal(installedManifest.id,'/pkr-clean-workspace');assert.equal(installedManifest.start_url,'/');assert.equal(installedManifest.scope,'/');
assert(installedManifest.icons.every(i=>i.src.includes('v4')));
for(const [old,current] of [['pkr-icon-192.png','pkr-icon-v4-192.png'],['pkr-icon-512.png','pkr-icon-v4-512.png'],['pkr-apple-touch.png','pkr-apple-touch-v4.png']])assert(fs.readFileSync(path.join(root,'public',old)).equals(fs.readFileSync(path.join(root,'public',current))),'Legacy workspace icon must match approved current artwork');
for(const profile of ['production','staging']){
 const html=fs.readFileSync(path.join(root,profile,'index.html'),'utf8'),build=fs.readFileSync(path.join(root,profile,'build.mjs'),'utf8');
 assert(html.includes('icon-v4.png')&&html.includes('href="/manifest.json"'));
 assert(build.includes("public/brand/pkr-powerplay-icon-v4-192.png")&&!build.includes("public/pkr-icon-192.png"));
}
console.log('PASS shared approved installed-app identity and fresh workspace icon URLs');

const ownerLogo=fs.readFileSync(path.join(root,'public/brand.svg'),'utf8').trim();
const ownerGeometry=ownerLogo.slice(ownerLogo.indexOf('<defs>'),-6);
for(const asset of ['pkr-wordmark-icon-v4.svg','pkr-wordmark-maskable-v4.svg']){
 const svg=fs.readFileSync(path.resolve(root,'../frontend/public/brand',asset),'utf8');
 assert(svg.includes(ownerGeometry),'Owner-supplied complete wordmark geometry and gradients must be embedded exactly');
 assert(svg.includes('viewBox="75 10 1110 385"'),'Wordmark must not be stretched or cropped');
}

assert.equal(fs.readFileSync(path.resolve(root,'../frontend/src/lib/player-admin-display.ts'),'utf8'),fs.readFileSync(path.resolve(root,'../native/src/player-admin-display.ts'),'utf8'),'Admin identity display parity');
