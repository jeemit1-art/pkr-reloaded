const assert=require('node:assert/strict'),fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const git=(...a)=>cp.execFileSync('git',a,{cwd:root,encoding:'utf8'}).trim();
// Frozen upstream release that was incorporated before V2 acceptance.
const upstream='a79fea304c314145ff36e5233dc88829b22229f3';
const changed=git('diff','--name-only',upstream,'HEAD').split('\n').filter(Boolean);
for(const p of changed){
 assert(!/^(worker\/|frontend\/public\/|frontend\/src\/lib\/|frontend\/scripts\/|native\/src\/HostWorkspace\.tsx|native\/src\/host-records\.ts|native\/src\/theme-tokens\.ts)/.test(p),'Protected runtime changed: '+p);
 if(p.startsWith('.github/'))assert.equal(p,'.github/workflows/pkr-design-v2-check.yml','No release workflow change');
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
assert(app.includes("{manager&&featured&&schedule}"),'Schedule stays accessible even with existing games');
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
