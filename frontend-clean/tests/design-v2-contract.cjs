const assert=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const git=(...a)=>cp.execFileSync('git',a,{cwd:root,encoding:'utf8'}).trim();
// Frozen upstream release that was incorporated before V2 acceptance.
const upstream='a79fea304c314145ff36e5233dc88829b22229f3';
const changed=git('diff','--name-only',upstream,'HEAD').split('\n').filter(Boolean);
for(const p of changed){
 assert(p==='frontend/scripts/build-cloudflare-candidate.sh'||!/^(worker\/|frontend\/src\/lib\/|frontend\/scripts\/|native\/src\/HostWorkspace\.tsx|native\/src\/host-records\.ts|native\/src\/theme-tokens\.ts)/.test(p),'Protected runtime changed: '+p);
 if(p.startsWith('frontend/public/'))assert(/^frontend\/public\/demo\/production-v2\/(manifest\.json|(desktop-home|mobile-home|desktop-live-table|mobile-live-table|mobile-rsvp|mobile-tournament|mobile-players|mobile-results|mobile-payments|mobile-records|mobile-account|mobile-appearance|desktop-command-centre|desktop-live-dashboard)\.webp)$/.test(p),'Only dedicated, reviewed V2 gallery assets may be added: '+p);
 if(p.startsWith('.github/'))assert(['.github/workflows/pkr-design-v2-check.yml','.github/workflows/pkr-v2-staging-preflight.yml'].includes(p),'No protected release workflow change');
}
const css=read('frontend-clean/reference/runtime-adaptations.css'),app=read('frontend-clean/app/workspace.tsx'),native=read('native/src/reference-presentation.ts');
const colours=['#0d1627','#141f32','#1a2940','#2b3b51','#f0f4fb','#a9b7cd','#d5f96a','#17220a','#f0f4f9','#e7edf6','#172238','#396417'];
for(const c of colours){assert(css.includes(c),'Missing V2 web colour '+c);assert(native.includes(c),'Missing native colour '+c);}
assert(app.includes('data-design="production-v2"'));
assert(css.includes('@media(max-width:680px)'));
assert(css.includes('grid-template-columns:208px minmax(0,1fr)'));
assert(css.includes('grid-template-columns:172px minmax(0,1fr)'));
assert(native.includes('return lost||screen==='));
const w=read('.github/workflows/pkr-design-v2-check.yml');
assert(w.includes("branches: ['design/pkr-production-v2-20270102']"));
assert(w.includes('contents: read')&&!/secrets\.|wrangler deploy|deployments: write|environment:\s*production/.test(w));
console.log('PASS V2 source contract and protected path comparison. This is not runtime or device acceptance.');

const nativeAccount=read('native/src/NativeAccount.tsx'),nativeHome=read('native/src/V5Home.tsx'),refPages=read('frontend-clean/app/reference-pages.tsx');
assert(nativeAccount.includes('{children}</View>}'),'Mobile native account conditional is closed');
assert(nativeHome.indexOf('{command&&summary}')>nativeHome.indexOf('testID="shared-layout-game"'));
assert(nativeHome.indexOf('{command&&summary}')<nativeHome.indexOf('testID="shared-layout-records"'));
assert(nativeHome.indexOf('{!command&&summary}')>nativeHome.indexOf('testID="shared-layout-records"'));
assert(app.includes("action={manager&&(tab!=='Overview'||featured)?schedule:undefined}"),'Schedule stays accessible beside the Games heading even with existing games');
assert(app.includes("{data.layout!=='live'&&overview}")&&app.includes("{data.layout==='live'&&overview}"),'Preserve both shared web dashboard choices');
assert(refPages.includes("setRecordedFilter('all');setShowFilters(false)"),'Reset collapses mobile filters');
console.log('PASS repair-specific source guards; actual compilation and browser tests remain mandatory.');

const pay=read('frontend-clean/app/payments.tsx'),account=read('frontend-clean/app/account-controls.tsx'),scheduleTest=read('frontend-clean/tests/browser-schedule.cjs'),browser=read('frontend-clean/tests/browser.cjs');
assert(app.includes('sessionControls={false}')&&account.includes('sessionControls=true')&&account.includes('{sessionControls&&<Panel title="Account security"'),'One session control set in no-club Account');
assert(pay.includes('className="panel v2-payment-ledger"'));
assert(css.includes('.rows>.payment-row{grid-template-columns:minmax(0,1fr) auto 14px'));
assert(scheduleTest.includes("width<=680?'.bottom':'.sidebar'"));
assert(browser.includes('firstPayment.y<=(width<=680?720:550)')&&browser.includes('firstPlayer.y<=(width<=680?400:350)')&&browser.includes("assert.deepEqual(failed,[]"));
assert(pay.includes('className="heading v2-payment-heading"')&&pay.includes('className="v2-payment-scope"')&&pay.includes('className="btn link v2-payment-advanced"'));
assert(refPages.includes('className="v2-directory-meta"')&&refPages.includes('aria-label="Club administration and historical records"'));
assert(browser.includes('const geometry=(ok,message)')&&browser.includes("failed.push(role+':'+width+':geometry:'"));
console.log('PASS prototype header/toolbar repair and unchanged visual thresholds.');
console.log('PASS focused payment/account/scheduling repair contract; all viewport failures remain release blocking.');

const playerAdmin=read('frontend-clean/tests/browser-player-admin.cjs');
assert(playerAdmin.includes('.player-directory .rows > button[data-player-id="player-b"]')&&playerAdmin.includes('await directoryPlayer.count(),1')&&playerAdmin.includes("await audit.getByRole('button',{name:/Player B/}).isVisible()"),'Membership test selects the exact roster identity without losing the separate audit entry');

const homeAttention=read('frontend-clean/app/home-attention.tsx'),homePayment=read('frontend-clean/app/home-payment-summary.tsx'),report=read('frontend-clean/app/performance.tsx');
assert(app.includes('v2-game-plan')&&app.includes('className="v2-game-tools"')&&app.indexOf('className="v2-game-tools"')>app.indexOf("list(history.slice(0,5)"),'Games planning and recent records precede secondary tools');
assert(homeAttention.includes('className="v2-attention-tasks"')&&homeAttention.includes("data-testid={'home-task-'+t.kind}"));
assert(pay.includes('tone="loss" title="You owe"')&&pay.includes('tone="gain" title="You\'re owed"')&&homePayment.includes("m.cents===null?'neutral'"),'Direction colours remain neutral when figures are withheld');
assert(report.includes('v2-results-stack')&&report.includes('const crossClub=')&&report.includes('{crossClub}'),'Selected-club error/empty state does not remove independent cross-club access');
assert(nativeHome.includes("homeGridWide:{flexDirection:'column'"),'Native Home follows the full-width pre-game hero');

const populated=read('frontend-clean/tests/capture-design-v2.cjs'),protectedCapture=read('frontend-clean/tests/capture-v2-gameplay.cjs'),galleryPack=read('frontend-clean/tests/pack-design-v2-gallery.cjs'),tour=read('frontend/src/components/ProductShowcase.tsx');
assert(populated.includes('length:49')&&populated.includes('assert.equal(roster.length,13)')&&populated.includes('geometry.full>=(width<=680?4:8)'));
assert(populated.includes('if(u.origin!==api)return route.abort()')&&protectedCapture.includes('if(u.origin!==api)return route.abort()'));
assert(galleryPack.includes("assert(source.fixture&&source.sourceCommit===sha")&&galleryPack.includes("assert.equal(hash(fs.readFileSync(path.join(dir,x.name))),x.sha256)"));
assert(tour.includes("productGalleryReady?'/demo/production-v2/':'/demo/launch-20261127/'")&&tour.includes('Earlier product screenshots'));
assert(w.includes('pkr-v2-reviewed-tour-assets')&&!/contents:\s*write/.test(w),'Review capture remains read-only; asset promotion is separate');
console.log('PASS isolated actual-app gallery contract and old-asset fallback; runtime capture and validation are mandatory.');

const ownership=read('frontend-clean/tests/ownership.cjs');
assert(ownership.includes("const gameViewContract=\"values={['Overview','Calendar','RSVPs & sharing','History',...(manager?['Hosting tools']:[])]}\"")&&ownership.includes('workspace.includes(gameViewContract)'),'Both navigation ownership checks use the approved V2 order');
assert(!/VERCEL_ENV:\s*preview|NEXT_PUBLIC_PKR_ENV:\s*staging/.test(w)&&w.includes("t.environment!=='local'"),'Loopback screenshot build is local, never a hosted staging release');
assert(w.includes("steps.populated-capture.outcome == 'success' && steps.gameplay-capture.outcome == 'success'")&&w.includes('if: success()'),'Incomplete screenshots cannot become a reviewed asset pack');
assert(populated.includes("assert.deepEqual(failures,[],'Every populated capture combination must pass')"));

assert(populated.includes("'Results retains the selected record view on return and theme change'")&&populated.includes("await overviewTab.click();assert.equal(await overviewTab.getAttribute('aria-selected'),'true')")&&populated.includes('Cumulative saved net result.*49 sessions'),'Preserve Results navigation state and explicitly select the required capture view; still verify the full 49-session chart');
assert(galleryPack.includes("assert.deepEqual(source.failures,[],'Do not package an incomplete or failed capture')"));

const accountTest=read('frontend-clean/tests/browser-account.cjs');
assert(refPages.includes('className="v2-account-identity"')&&app.includes('className="v2-account-identity"')&&refPages.includes('aria-label="Account actions"')&&app.includes('aria-label="Account actions"'),'Club and no-club identity have distinct session action containers');
assert(accountTest.includes('for(const testWidth of [320,390,430,768,1440])')&&accountTest.includes('geometry.width>=100&&geometry.lines<=2.1')&&accountTest.includes('a.height>=44'));
assert(populated.includes('Public tour must not capture a crushed identity'));

const stageBrowser=read('frontend-clean/staging/browser.cjs'),stagePreflight=read('.github/workflows/pkr-v2-staging-preflight.yml'),adopt=read('frontend-clean/tests/adopt-v2-gallery.py');
assert(stageBrowser.includes("['Overview','Calendar','RSVPs & sharing','History',...(role==='host'?['Hosting tools']:[])]")&&stageBrowser.includes('checkPalette')&&stageBrowser.includes('openDirectoryFilters')&&stageBrowser.includes('Additional delivery diagnostics'),'Hosted staging tests use actual V2 destinations and controls');
assert(stagePreflight.includes("branches: ['design/pkr-production-v2-20270102']")&&stagePreflight.includes('pkr-v2-nonpublishable-staging-preflight-package')&&!/secrets\.|environment:\s*pkr-|deployments:\s*write/.test(stagePreflight),'Only isolated credential-free staging preflight is permitted');
assert(adopt.includes('DIGEST = "1403671093a979888df0c3089cf9eee0cdde4acd9f0d9bcfe333364f974dfbf6"')&&adopt.includes('Only the fifteen gallery paths may be committed')&&adopt.includes('Design branch moved; refuse concurrent write')&&adopt.includes('["git","push","origin","HEAD:"+REF]'),'Gallery adoption is exact-source, exact-artifact, non-force and path-restricted');

const buildPath='frontend/scripts/build-cloudflare-candidate.sh',originalBuild=cp.execFileSync('git',['show',upstream+':'+buildPath],{cwd:root,encoding:'utf8'}),currentBuild=read(buildPath);
const beforeBrowser='# Reuse the prepared browser image; the compiled Worker stays on host loopback.';
const afterBrowser='node -e \'const fs=require("node:fs");const crypto=require("node:crypto");const branded=';
for(const source of [originalBuild,currentBuild])assert(source.includes(beforeBrowser)&&source.includes(afterBrowser));
const outsideBrowser=s=>s.slice(0,s.indexOf(beforeBrowser))+s.slice(s.indexOf(afterBrowser));
assert.equal(outsideBrowser(currentBuild),outsideBrowser(originalBuild),'Do not change compilation, credential guards, candidate proof, dry run or restore');
assert(currentBuild.includes('browser_failures+=("$suite")')&&currentBuild.includes('browser_failures+=("pkr-staging-review")')&&currentBuild.indexOf('FAILED browser suite:')<currentBuild.indexOf(afterBrowser)&&currentBuild.indexOf('exit 1\nfi',currentBuild.indexOf('FAILED browser suite:'))<currentBuild.indexOf(afterBrowser),'Every independent suite remains mandatory before packaging');
assert(!/contents:\s*write|git push|secrets\./.test(stagePreflight),'Verified gallery already committed; repeat preflight read-only');
const transport=read('frontend/tests/fixture-https-transport.cjs'),journey=read('frontend/tests/app-experience.cjs');
assert(transport.includes("assert.equal(front.hostname,'127.0.0.1')")&&transport.includes('allowedTunnels.has(req.url)')&&transport.includes("net.connect(tls.address().port,'127.0.0.1')")&&transport.includes('http.request(new URL(front.origin+req.url)'));
assert(journey.includes("BASE=engine==='webkit'?STAGE_FRONTEND:LOCAL")&&journey.includes('frontendOrigin:LOCAL')&&journey.includes('assert.deepEqual([...unexpected,...fixtureErrors],[])'),'Real stage origins, closed loopback transport and fatal browser error assertion');

const drainHarness=read('frontend/tests/fixture-request-drain.cjs');
assert(drainHarness.includes('TLS_QUIET_MS=400,ROUTED_QUIET_MS=650')&&drainHarness.includes('state.browserPending.length===0&&state.serverPending.length===0')&&drainHarness.includes('Math.max(state.browserChanged,state.serverChanged)')&&drainHarness.includes('Must finish in the genuine idle gap')&&drainHarness.includes('Both trackers must finish')&&currentBuild.includes('node tests/fixture-request-drain.cjs'),'Periodic reads must settle before navigation without ignoring pending work; retain mandatory drain regression');

const legacyHost=read('frontend/src/components/RoomDashboardDual.tsx'),legacyPlayer=read('frontend/src/components/PlayerRoomDashboard.tsx');
const countdownPart=legacyHost.slice(legacyHost.indexOf('function GameStartCountdown'),legacyHost.indexOf('export default function RoomDashboardDual'));
const hostPart=legacyHost.slice(legacyHost.indexOf('export default function RoomDashboardDual'));
assert(countdownPart.includes('window.setInterval(update,1000)')&&countdownPart.includes('clearInterval(timer)')&&countdownPart.includes('aria-live="off"')&&!hostPart.includes('setClock(')&&hostPart.includes('<GameStartCountdown scheduledAt={featured.scheduled_at}/>'),'Countdown display owns its own one-second render, retaining the existing countdown appearance');
assert(legacyHost.includes("key={'insights:'+paymentScope}")&&legacyHost.includes("key={'attention:'+paymentScope}")&&legacyPlayer.includes("key={'insights:'+ledgerKey}")&&legacyPlayer.includes("key={'attention:'+ledgerKey}"),'Independent data panels must have distinct scoped identities');
assert(journey.includes('A countdown tick must not restart account or membership reads')&&journey.includes('Countdown ticks must preserve account-scoped panel identity')&&journey.includes('The local countdown must still advance'),'Compiled legacy regression verifies display, panel identity and no unnecessary API calls');
