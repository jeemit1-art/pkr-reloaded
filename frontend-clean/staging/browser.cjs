// Executed against the actual compiled branded Cloudflare Worker. All API
// requests are isolated fictional fixtures. No credentials or writes.
const assert=require('node:assert/strict'),{chromium,webkit}=require('playwright'),fs=require('node:fs');
const {startFixtureTransport}=require('./fixture-https-transport.cjs');
const {trackFixtureRequests,drainFixtureRequests}=require('./fixture-request-drain.cjs');
const origin='http://127.0.0.1:3000',entry=origin+'/pkr-review/index.html',api='https://api-staging.mypkr.app';
const branded='https://staging.mypkr.app';
const headers={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-methods':'GET,OPTIONS,POST','access-control-allow-headers':'authorization,content-type'};
async function checkPalette(page,theme){
 const ratios=await page.locator('.frame[data-design="production-v2"]').evaluate(el=>{
  const css=getComputedStyle(el),v=k=>css.getPropertyValue('--v2-'+k).trim();
  const linear=n=>{const s=n/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4};
  const light=h=>{h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const p=[0,2,4].map(i=>linear(parseInt(h.slice(i,i+2),16)));return .2126*p[0]+.7152*p[1]+.0722*p[2]};
  return [['text','surface'],['muted','surface'],['text','bg'],['muted','bg'],['accent-text','lime'],['good','surface'],['bad','surface'],['warn','surface'],['link','surface']].map(([a,b])=>{const x=light(v(a)),y=light(v(b));return {a,b,ratio:(Math.max(x,y)+.05)/(Math.min(x,y)+.05)}});
 });assert(ratios.every(x=>Number.isFinite(x.ratio)&&x.ratio>=4.5),'Core palette normal-text contrast '+theme+': '+JSON.stringify(ratios));console.log('PASS core V2 palette contrast',theme,JSON.stringify(ratios));
}
async function accountSection(page,name){const b=page.getByRole('button',{name,exact:true});if(!await b.isVisible())await page.getByRole('button',{name:'All account settings',exact:true}).click();await b.click()}
async function openDirectoryFilters(page){const field=page.getByRole('combobox',{name:'Player role filter',exact:true});if(!await field.isVisible())await page.getByRole('button',{name:'Filters',exact:true}).click();await field.waitFor();return field}
(async()=>{
 const proof=await fetch(origin+'/pkr-review/review-proof.json',{redirect:'manual',cache:'no-store'});assert.equal(proof.status,200,'Review proof not served by compiled Worker');assert.deepEqual(await proof.json(),{schema:1,commit:process.env.GITHUB_SHA,environment:'staging',api_origin:api,entry:'/pkr-review/index.html',runtime:'actual-clean-workspace',sharedOrigin:true,gameplay:'existing',serviceWorkerMigration:false,billing:false,defaultDashboard:true,manifestStartUrl:'/dashboard'});
 const html=await fetch(entry,{redirect:'manual',cache:'no-store'});assert.equal(html.status,200,'Static review entry must be served as HTML');assert.match(html.headers.get('content-type')||'',/text\/html/);assert.match(await html.text(),/PKR Power Play — Staging review/);
 const original=await fetch(origin+'/games/launch-live/play',{redirect:'manual'});assert.equal(original.status,200,'Existing gameplay route remains available');
 const manifest=await fetch(origin+'/manifest.json');assert.equal(manifest.status,200);const appIdentity=await manifest.json();assert.equal(appIdentity.id,'/dashboard');assert.equal(appIdentity.start_url,'/dashboard');assert.equal(appIdentity.scope,'/');
 const now=Math.floor(Date.now()/1000);
 const failures=[];
 // Each engine/role/viewport must pass independently. WebKit previously
 // crashed after repeated contexts in one long-lived process. Do not retry
 // failed cases or reuse renderer state between cases.
 for(const engine of [chromium,webkit])for(const role of ['host','member'])for(const width of [390,1440]){
  const label=engine.name()+' '+role+' '+width;
  console.log('START isolated staging browser case '+label);
  let browser,context,page,transport;const crashes=[],fixtureErrors=[];
  const actualOrigin=engine===webkit?branded:origin,actualEntry=actualOrigin+'/pkr-review/index.html';
  try{
   const room={id:'fixture-room',name:'Fixture Poker Club',role,member_count:3,status:'active'},game={id:'fixture-game',event_id:room.id,scheduled_at:now+86400,location:'Fixture session',seats:9,status:'scheduled',player_count:1},saved={...game,id:'settled-game',scheduled_at:now-86400,location:'Saved fixture session',status:'settled'};
   const secondRoom={...room,id:'fixture-room-two',name:'Fixture Second Club'};
   const user={id:'fixture-user',name:'Fixture Host',email:'fixture@example.invalid',avatar_url:null,plan:'trial',is_active:true,trial_active:true};
   const members=[{id:user.id,name:user.name,role},{id:'player-b',name:'Player B',role:'member'},{id:'player-c',name:'Player C',role:'member'}];
   const fixture={'/auth/me':user,'/events':[room,secondRoom],'/events/fixture-room-two':{...secondRoom,members},'/events/fixture-room-two/games':[],'/events/fixture-room-two/history':[],'/events/fixture-room-two/leaderboard':[],'/events/fixture-room-two/join-requests':{requests:[]},'/events/fixture-room-two/dashboard-layout':{event_id:secondRoom.id,layout:'command'},'/events/fixture-room':{...room,members},'/events/fixture-room/games':[game,saved],'/events/fixture-room/history':[saved],'/events/fixture-room/leaderboard':[],'/events/fixture-room/join-requests':{requests:[]},'/events/fixture-room/dashboard-layout':{event_id:room.id,layout:'command'},'/events/fixture-room/settlement-ledger':{games:[saved],transfers:[]},'/games/fixture-game':{...game,format:'cash',players:[],rsvps:[],transfers:[]},'/games/fixture-game/rsvp-board':{game,event:room,guests:[],players:[],planning:{rsvp_deadline_hours:0,reminder_day:true,reminder_soon:false,reminder_deadline:false,deadline_at:null,deadline_closed:false}},'/games/settled-game':{...saved,players:[],rsvps:[],transfers:[]}};
   const calls=[],unexpected=[],sessionWrites=[];let signOutTest=false,handoff=false;
   function resolveFixture(u,method,body){
    if(handoff){
     // The existing verified dashboard may probe device approval. Refuse
     // all writes during this read-only handoff, without mutating the fixture.
     return method==='GET'?(fixture[u.pathname]||{error:'Fixture route unavailable'}):{error:'Fixture writes blocked'};
    }
    if(method==='POST'&&signOutTest&&u.pathname==='/auth/logout'){sessionWrites.push(u.pathname);return {ok:true}}
    if(method==='POST'&&signOutTest&&u.pathname==='/auth/device-session/revoke'){assert.equal(JSON.parse(body||'{}').refresh_token,'fixture-renewal-only');sessionWrites.push(u.pathname);return {ok:true}}
    calls.push(method);assert.equal(method,'GET','Unexpected staging fixture write: '+u.pathname);
    return fixture[u.pathname]||{error:'Fixture route unavailable'};
   }
   // Run WebKit against the exact branded HTTPS pair through the same closed
   // synthetic CONNECT transport as the passing legacy browser suite.
   // This removes Playwright network interception from WebKit entirely.
   // The proxy resolves neither real hostname and has no internet upstream.
   if(engine===webkit)transport=await startFixtureTransport({base:actualOrigin,api,frontendOrigin:origin,resolve:resolveFixture,onFailure:error=>fixtureErrors.push(String(error.message||error))});
   browser=await engine.launch({headless:true,...(transport?{proxy:transport.proxy}:{})});
   context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce',...(transport?{ignoreHTTPSErrors:true}:{})});
   if(!transport)await context.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url());if(u.origin===origin)return r.continue();
    if(u.origin!==api){unexpected.push(u.origin);return r.abort()}
    if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
    try{const data=resolveFixture(u,req.method(),req.postData());return r.fulfill({status:data.error?404:200,contentType:'application/json',headers,body:JSON.stringify(data)})}
    catch(error){fixtureErrors.push(String(error.message||error));return r.abort()}
   });
   page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push({url:page.url(),message:e.message,stack:e.stack}));page.on('crash',()=>{crashes.push('Primary review page crashed');console.error('PAGE CRASH '+label+' '+page.url())});
   const requestFailures=[];
   function observe(target,base){
    trackFixtureRequests(target,{base,api,transport});
    target.on('requestfailed',r=>{if(new URL(r.url()).origin===api)requestFailures.push({path:new URL(r.url()).pathname,method:r.method(),error:r.failure()?.errorText||'unknown'})});
   }
   observe(page,actualOrigin);
   const go=async(target,url)=>{if(transport)await drainFixtureRequests(target);return target.goto(url,{waitUntil:'domcontentloaded'})};
   const reload=async target=>{if(transport)await drainFixtureRequests(target);return target.reload({waitUntil:'domcontentloaded'})};
   await go(page,actualEntry+'?review=1&utm_source=chatgpt.com');await page.getByRole('heading',{name:'Sign in to your club',exact:true}).waitFor();assert.equal(calls.length,0);assert.equal(new URL(page.url()).search,'?review=1');
   assert.equal(await page.getByRole('link',{name:'Sign in or restore access'}).getAttribute('href'),'/mobile-login?help=transfer');
   // The same existing origin storage contract; no cross-origin token handoff.
   await page.evaluate(()=>localStorage.setItem('pkr_token','isolated-stage-fixture'));await go(page,actualEntry+'?review=0');
   await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
   await checkPalette(page,'dark');
   assert.equal(await page.getByTestId('staging-v2-review-notes').count(),0,'Explicit clean staging remains unannotated');
   assert.equal(await page.locator('html').getAttribute('data-pkr-v2-review'),null);
   const artwork=page.getByTestId('reference-table-art').locator('svg');await artwork.waitFor({state:'attached'});assert.equal(await artwork.isVisible(),width>680,'Compact mobile Home hides decorative art while retaining original geometry');assert.equal(await artwork.locator('ellipse').count(),5);
   await page.evaluate(()=>document.fonts.ready);assert(await page.evaluate(()=>document.fonts.check('400 16px PKRReviewInter')));
   assert.equal(await page.locator('.staging-review-banner').count(),0);assert.equal(await page.locator('.stage-tag').count(),2);assert.equal(await page.locator(width<=680?'.stage-mobile':'.legacy-workspace-link').getAttribute('href'),'/dashboard?workspace=legacy');
   const switcher=page.getByRole('button',{name:'Switch club',exact:true});
   const clubDialog=page.getByRole('dialog',{name:'Select club',exact:true});
   const nav=page.locator(width<=680?'.bottom':'.sidebar');
   const navHome=nav.getByRole('button',{name:'Home',exact:true});const originalNavY=(await navHome.boundingBox()).y;
   await switcher.click();await clubDialog.waitFor();assert.equal(await page.locator('#club-switcher').count(),1);assert.equal(await page.locator('.sidebar select, .content select').count(),0);assert.equal((await navHome.boundingBox()).y,originalNavY,'Club selector must not displace navigation');
   await clubDialog.getByRole('button',{name:'Select club Fixture Poker Club',exact:true}).click();await clubDialog.waitFor({state:'hidden'});await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
   await switcher.click();await clubDialog.waitFor();await page.keyboard.press('Escape');await clubDialog.waitFor({state:'hidden'});
   await switcher.click();await clubDialog.getByRole('button',{name:'Select club Fixture Second Club',exact:true}).click();await page.getByRole('heading',{name:'No upcoming game',exact:true}).waitFor();assert.equal(await page.evaluate(()=>localStorage.getItem('pkr-clean-room')),'fixture-room-two');
   await switcher.click();await clubDialog.getByRole('button',{name:'Select club Fixture Poker Club',exact:true}).click();await page.getByRole('heading',{name:'Fixture session',exact:true}).waitFor();
   for(const section of ['Games','Players','Results','Payments']){await nav.getByRole('button',{name:section,exact:true}).click();await page.getByRole('heading',{name:section,exact:true,level:1}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(section==='Games'){const gameTabs=page.getByRole('tablist',{name:'Game views'});const expectedTabs=['Overview','Calendar','RSVPs & sharing','History',...(role==='host'?['Hosting tools']:[])];assert.deepEqual((await gameTabs.getByRole('tab').allTextContents()).map(t=>t.trim()),expectedTabs,'Exact visible role-scoped game navigation, including persistent History');await page.getByRole('button',{name:'View all games',exact:true}).click();await page.getByRole('heading',{name:'Saved game history'}).waitFor();assert.equal(await gameTabs.getByRole('tab',{name:'History',exact:true}).getAttribute('aria-selected'),'true');await gameTabs.getByRole('tab',{name:'Overview',exact:true}).click();assert.equal(await gameTabs.getByRole('tab',{name:'History',exact:true}).count(),1);await gameTabs.getByRole('tab',{name:'History',exact:true}).click();await page.getByRole('heading',{name:'Saved game history'}).waitFor();await gameTabs.getByRole('tab',{name:'Overview',exact:true}).click();const overview=gameTabs.getByRole('tab',{name:'Overview',exact:true});await overview.focus();await page.keyboard.press('ArrowRight');const calendar=gameTabs.getByRole('tab',{name:'Calendar',exact:true});assert.equal(await calendar.getAttribute('aria-selected'),'true');assert(await calendar.evaluate(el=>document.activeElement===el),'Keyboard selection must focus the active tab');await page.keyboard.press('Home');assert.equal(await overview.getAttribute('aria-selected'),'true');}if(section==='Results'){const periods=page.getByRole('group',{name:'Results period',exact:true});await periods.waitFor();assert.equal(await periods.getByRole('button',{name:'All time',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await periods.getByRole('button',{name:'Last 6 calendar months',exact:true}).getAttribute('aria-pressed'),'false');}fs.mkdirSync('artifacts/staging-review',{recursive:true});await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:'artifacts/staging-review/'+engine.name()+'-'+role+'-'+width+'-'+section.toLowerCase()+'-dark.png'});}
   await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();await page.locator('.account-profile-card .v2-account-identity').waitFor();await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
   await accountSection(page,'Notifications');await page.locator('details').filter({has:page.getByText('Additional delivery diagnostics',{exact:true})}).locator('summary').click();await page.getByRole('heading',{name:'Device delivery',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Connect this review device'}).count(),0);assert.equal(await page.getByRole('link',{name:'Existing installation guide'}).getAttribute('href'),'/install');
   await accountSection(page,'Appearance');await page.getByRole('heading',{name:'Personal appearance'}).waitFor();
   await page.getByRole('button',{name:/^Light/}).click();await page.locator('html[data-theme="light"]').waitFor();await checkPalette(page,'light');
   await nav.getByRole('button',{name:'Home',exact:true}).click();await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await page.getByTestId('reference-table-art').locator('svg').waitFor({state:'attached'});
   fs.mkdirSync('artifacts/staging-review',{recursive:true});await page.screenshot({path:'artifacts/staging-review/'+engine.name()+'-'+role+'-'+width+'.png'});
   // The ordinary staged dashboard defaults to annotations. Tracking links
   // canonicalise before account reads; explicit clean mode has identical UI
   // geometry to the original approved design.
   if((role==='host'&&width===390)||(role==='member'&&width===1440)){
    await go(page,actualEntry+'?review=1&utm_source=chatgpt.com&utm_medium=referral');const markers=page.getByTestId('staging-v2-review-notes');
    await markers.waitFor();await page.locator('html[data-pkr-v2-review="on"]').waitFor();assert.equal(new URL(page.url()).search,'?review=1');
    await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();
    const targets={Home:'.hero',Games:'[aria-label="Game views"]',Players:'.player-directory',Results:'.v2-results-toolbar',Payments:'.v2-pay-summary',Account:'.account-profile-card'};
    for(const section of ['Home','Games','Players','Results','Payments','Account']){
     if(section==='Account')await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();
     else await nav.getByRole('button',{name:section,exact:true}).click();
     await page.locator('[data-testid="staging-v2-review-notes"][data-review-section="'+section+'"]').waitFor();
     const target=page.locator('.page[data-section="'+section+'"] '+targets[section]).first();
     await target.waitFor();assert.equal(await target.evaluate(el=>getComputedStyle(el).outlineStyle),'dashed');
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    const identity=await page.locator('.account-profile-card .v2-account-identity').innerText();
    await markers.getByRole('button',{name:'Hide review markers'}).click();
    await markers.waitFor({state:'detached'});assert.equal(await page.locator('html').getAttribute('data-pkr-v2-review'),null);
    assert.equal(new URL(page.url()).searchParams.get('review'),'1','Hiding the display must not rewrite query history');assert.equal(new URL(page.url()).hash,'#Account');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('pkr-staging-review-display-v1')),'hidden');
    assert.equal(await page.locator('.account-profile-card .v2-account-identity').innerText(),identity,'Hiding annotations must not reload or reset account');
    assert.notEqual(await page.locator('.account-profile-card').evaluate(el=>getComputedStyle(el).outlineStyle),'dashed');
    await reload(page);await page.locator('.account-profile-card .v2-account-identity').waitFor();assert.equal(await markers.count(),0);assert.equal(await page.locator('html').getAttribute('data-pkr-v2-review'),null);
    assert.equal(await page.locator('.account-profile-card .v2-account-identity').innerText(),identity);
    console.log('PASS hidden marker preference survives same-page Account reload '+label);
    await go(page,actualEntry);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await markers.waitFor();await page.locator('html[data-pkr-v2-review="on"]').waitFor();
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('pkr-staging-review-display-v1')),'shown');
    // Keep the exact explicit clean Account reload and ordinary reopening,
    // now using a true navigation rather than rewriting the old document.
    await go(page,actualEntry+'?review=0#Account');await page.locator('.account-profile-card .v2-account-identity').waitFor();assert.equal(await markers.count(),0);
    await reload(page);await page.locator('.account-profile-card .v2-account-identity').waitFor();assert.equal(await markers.count(),0);
    await go(page,actualEntry);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();await markers.waitFor();await page.locator('html[data-pkr-v2-review="on"]').waitFor();
    console.log('PASS explicit clean Account reload and normal reopening '+label);
    await go(page,actualEntry+'?review=1&utm_source=chatgpt.com&code=unexpected');await page.getByRole('heading',{name:'Staging review unavailable'}).waitFor();assert.equal(await markers.count(),0);assert.equal(new URL(page.url()).search,'');
    console.log('PASS default staging-only V2 annotations, tracking removal, six sections, clean reload and callback denial',engine.name(),role,width);
   }
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert(calls.length>0&&calls.every(c=>c==='GET'));
   await go(page,actualEntry+'?code=unexpected');await page.getByRole('heading',{name:'Staging review unavailable'}).waitFor();assert.equal(new URL(page.url()).search,'');
   // Test the real compiled same-origin account action using only fictional credentials.
   await go(page,actualEntry);await page.getByRole('heading',{name:'Game night',exact:true}).waitFor();
   await page.locator('.top').getByRole('button',{name:'Account',exact:true}).click();
   await page.getByRole('button',{name:'Sign out',exact:true}).waitFor();
   signOutTest=true;
   await page.evaluate(()=>localStorage.setItem('pkr_approved_device_refresh_v1','fixture-renewal-only'));
   await page.getByRole('button',{name:'Sign out',exact:true}).click();
   const signOut=page.getByRole('dialog',{name:'Confirm sign-out',exact:true});
   assert(await signOut.getByRole('button',{name:'Confirm sign-out',exact:true}).isDisabled());
   await signOut.getByRole('button',{name:'Cancel',exact:true}).click();await signOut.waitFor({state:'hidden'});assert.deepEqual(sessionWrites,[]);
   await page.getByRole('button',{name:'Sign out',exact:true}).click();
   await signOut.getByRole('checkbox',{name:'Confirm synchronised changes'}).check();
   // The original sign-in page starts its public release-version check on
   // mount. Verify its actual response before navigating away again, so a
   // cancelled in-flight request cannot masquerade as a runtime defect.
   const versionResponse=page.waitForResponse(r=>r.url()===actualOrigin+'/app-version.json'&&r.request().method()==='GET',{timeout:15000});
   await signOut.getByRole('button',{name:'Confirm sign-out',exact:true}).click();
   await page.waitForURL(actualOrigin+'/mobile-login');
   await page.getByRole('heading',{name:'Sign in or restore access',exact:true}).waitFor();
   const version=await versionResponse;assert.equal(version.status(),200);assert.match(version.headers()['content-type']||'',/application\/json/);
   const release=await version.json();assert.equal(release.schema,1);assert.match(release.version,/^[a-f0-9]{64}$/);
   assert.equal(await version.finished(),null);
   assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_token')),null);
   assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_approved_device_refresh_v1')),null);
   assert.equal(sessionWrites.filter(x=>x==='/auth/logout').length,1);
   await go(page,actualEntry);await page.getByRole('heading',{name:'Sign in to your club',exact:true}).waitFor();
   if(transport)await drainFixtureRequests(page);
   await context.close();console.log('PASS same-origin staged review, single club chooser and verified current-session sign-out',engine.name(),role,width);
   if(role==='host'&&width===390){
    handoff=true;
    const virtual=branded,v=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',...(transport?{ignoreHTTPSErrors:true}:{})});
    try{
     await v.addInitScript(()=>{localStorage.setItem('pkr_token','fixture-only');localStorage.setItem('pkr_approved_device_refresh_v1','fixture-approved-device')});
     if(!transport)await v.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());
      if(u.origin===virtual){const response=await route.fetch({url:origin+u.pathname+u.search,maxRedirects:0});return route.fulfill({response});}
      if(u.origin!==api)return route.abort();
      const cors={...headers,'access-control-allow-origin':virtual};
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
      if(req.method()!=='GET')return route.fulfill({status:403,headers:cors,contentType:'application/json',body:'{"error":"Fixture writes blocked"}'});
      return route.fulfill({status:u.pathname in fixture?200:404,headers:cors,contentType:'application/json',body:JSON.stringify(fixture[u.pathname]||{error:'Fixture route unavailable'})});
     });
     const vp=await v.newPage();observe(vp,virtual);vp.on('pageerror',e=>errors.push({url:vp.url(),message:e.message,stack:e.stack}));vp.on('crash',()=>{crashes.push('Exact-origin handoff page crashed');console.error('PAGE CRASH exact origin '+label+' '+vp.url())});await go(vp,virtual+'/dashboard');await vp.waitForURL(virtual+'/pkr-review/index.html');await vp.getByRole('heading',{name:'Game night',exact:true}).waitFor();
     assert.equal(await vp.locator('.stage-mobile').getAttribute('href'),'/dashboard?workspace=legacy');
     await vp.getByTestId('staging-v2-review-notes').waitFor();
     await vp.locator('html[data-pkr-v2-review="on"]').waitFor();
     await go(vp,virtual+'/pkr-review/index.html?review=1&utm_source=chatgpt.com');
     await vp.getByRole('heading',{name:'Game night',exact:true}).waitFor();await vp.getByTestId('staging-v2-review-notes').waitFor();
     assert.equal(new URL(vp.url()).search,'?review=1');
     await vp.getByTestId('staging-v2-review-notes').getByRole('button',{name:'Hide review markers'}).click();
     await vp.getByTestId('staging-v2-review-notes').waitFor({state:'detached'});assert.equal(new URL(vp.url()).search,'?review=1');assert.equal(await vp.evaluate(()=>sessionStorage.getItem('pkr-staging-review-display-v1')),'hidden');
     console.log('PASS exact staged dashboard/PWA start URL hands off after original verified sign-in',engine.name());
     await vp.locator('.bottom').getByRole('button',{name:'Players',exact:true}).click();
     const roleFilter=await openDirectoryFilters(vp);await roleFilter.selectOption('admins');
     await vp.getByRole('button',{name:'Clear player filters',exact:true}).click();
     await vp.locator('.bottom').getByRole('button',{name:'Games',exact:true}).click();
     await vp.getByRole('tab',{name:'Calendar',exact:true}).click();
     await vp.getByRole('region',{name:'Scrollable club calendar',exact:true}).waitFor();
     assert(await vp.locator('.calendar .day').evaluateAll(c=>c.length>0&&c.every(d=>d.getBoundingClientRect().width>=43.5)));
     assert(await vp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
     await vp.locator('.top').getByRole('button',{name:'Account',exact:true}).click();
     await accountSection(vp,'Club settings');
     await vp.getByRole('button',{name:/Live Poker/}).click();
     await vp.getByRole('heading',{name:'Unsaved preview: Live Poker',exact:true}).waitFor();
     assert.equal(await vp.getByTestId('v5-saved-layout').innerText(),'Saved layout: Command Centre');
     await vp.getByRole('button',{name:'Cancel preview',exact:true}).click();
     console.log('PASS actual V5 dashboard Batch 3 controls, calendar geometry and no-write layout preview',engine.name());
     fixture['/events']=[];
     await go(vp,virtual+'/dashboard');await vp.waitForURL(virtual+'/pkr-review/index.html');await vp.getByRole('heading',{name:'No available clubs',exact:true}).waitFor();
     await vp.getByRole('button',{name:/Create a private club/}).waitFor();
     await vp.getByRole('button',{name:/Join an existing club/}).click();
     await vp.getByRole('heading',{name:'Your private invitation',exact:true}).waitFor();
     console.log('PASS exact staged dashboard/PWA start URL opens guided first-use workspace for verified empty membership',engine.name());
     if(transport)await drainFixtureRequests(vp);
    }finally{await v.close()}
   }
   assert.deepEqual(crashes,[],label+' renderer must remain healthy');
   assert.deepEqual(errors,[],label+' no client runtime errors');
   assert.deepEqual(fixtureErrors,[],label+' no fixture errors or unexpected writes');
   assert.deepEqual(unexpected,[],label+' no unexpected origins');
   if(transport){const counts=transport.counts();assert(counts.served>0&&counts.preflights>0,label+' exact HTTPS API exercised');console.log('PASS paired HTTPS fixture transport '+label+' '+JSON.stringify(counts));}
   console.log('Fixture request failure evidence '+label+' '+JSON.stringify(requestFailures));
   console.log('PASS isolated staging browser case '+label);
  }catch(error){
   failures.push(label+': '+String(error.stack||error));
   console.error('FAIL isolated staging browser case '+label,error);
   if(page)await page.screenshot({path:'artifacts/staging-review/'+engine.name()+'-'+role+'-'+width+'-failure.png'}).catch(()=>{});
  }finally{
   try{await context?.close()}catch(error){failures.push(label+' context teardown: '+String(error))}
   try{await browser?.close()}catch(error){failures.push(label+' browser teardown: '+String(error))}
   try{await transport?.close()}catch(error){failures.push(label+' transport teardown: '+String(error))}
  }
 }
 assert.deepEqual(failures,[],'All eight isolated staging browser cases must pass');
})().catch(e=>{console.error(e);process.exitCode=1});
