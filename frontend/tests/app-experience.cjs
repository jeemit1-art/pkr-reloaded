/* Browser regression tests. Synthetic responses only; all external API writes are blocked. */
'use strict';
const {chromium,webkit}=require('playwright');
const {trackFixtureRequests,drainFixtureRequests}=require('./fixture-request-drain.cjs');
const {waitForInvitationDesk}=require('./invitation-desk-readiness.cjs');
const {reviewAndSaveLayout}=require('./shared-layout-browser-journey.cjs');
const {startFixtureTransport}=require('./fixture-https-transport.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const LOCAL='http://127.0.0.1:3000',API=process.env.PKR_BRANDED_STAGE_BUILD==='1'?'https://api-staging.mypkr.app':'https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const STAGE_FRONTEND=process.env.PKR_BRANDED_STAGE_BUILD==='1'?'https://staging.mypkr.app':'https://pkr-reloaded-frontend-staging.jeemit1.workers.dev';
let BASE=LOCAL;
const output=path.resolve(__dirname,'../../artifacts/app-experience');fs.mkdirSync(output,{recursive:true});
const now=Math.floor(Date.now()/1000);
const room={id:'test-room',name:'Friday Night Poker',role:'host',host_id:'test-user',status:'active',member_count:2,game_count:3,buy_in:5000,created_at:now-86400,description:'Synthetic test room'};
const user={id:'test-user',name:'Alex Morgan',email:'test@invalid.example',plan:'pro',is_active:true,trial_active:false,trial_days_left:0,avatar_url:null};
const members=[{id:'test-user',name:'Alex Morgan',role:'host',joined_at:now-86400},{id:'member-2',name:'Jordan Lee',role:'member',joined_at:now-86400}];
const upcoming={id:'test-game',event_id:room.id,status:'scheduled',scheduled_at:now+86400,location:'Test venue',notes:'',seats:8,buy_in:5000,created_at:now,player_count:2,live_token:'synthetic-live',results_token:null};
const finished={...upcoming,id:'test-finished',status:'settled',scheduled_at:now-86400,results_token:'synthetic-results',variance:0};
const old={...finished,id:'test-old',scheduled_at:now-120*86400,results_token:'synthetic-old-results'};
const players=[{game_id:finished.id,user_id:'test-user',display_name:'Alex Morgan',buy_ins:1,buy_in_total:5000,cashout:12500,net:7500,seat_number:1,settled_at:now-86400,whatsapp:null},{game_id:finished.id,user_id:'member-2',display_name:'Jordan Lee',buy_ins:2,buy_in_total:10000,cashout:2500,net:-7500,seat_number:2,settled_at:now-86400,whatsapp:null}];
const leaders=players.map(p=>({...p,games_played:2,games_won:p.net>0?2:0,total_net:p.net*2,biggest_win:Math.max(0,p.net),biggest_loss:Math.min(0,p.net),last_played:now-86400}));
const transfers=[{id:'pending',from:'member-2',from_name:'Jordan Lee',to:'test-user',to_name:'Alex Morgan',amount:7500,status:'owed'},{id:'paid',from:'member-2',from_name:'Jordan Lee',to:'test-user',to_name:'Alex Morgan',amount:12500,status:'paid'}];
let simulateMissingSettledGames=false;
let selectedLayout='command',layoutWrites=0,simulateMember=false;
function fixture(url,method,body){
 if(method==='OPTIONS')return {};
 if(method==='PUT'&&url.pathname==='/events/test-room/dashboard-layout'){
  assert.equal(simulateMember,false,'A member must never write the shared layout');
  const data=JSON.parse(body||'{}');
  assert(['command','live'].includes(data.layout));
  assert.deepEqual(Object.keys(data),['layout']);
  layoutWrites++;selectedLayout=data.layout;
  return {event_id:'test-room',layout:selectedLayout,updated_at:now};
 }
 if(method==='POST'&&url.pathname==='/auth/device-session/start')
   return {refresh_token:'a'.repeat(64),expires_in:45*86400}; // synthetic old-member enrolment
 if(method!=='GET')throw new Error('Unexpected API write: '+method+' '+url.pathname);
 const p=url.pathname;
 if(p==='/invitations/v1/capabilities'||p==='/invitations/v1/my-invitations'||p==='/invitations/v1/clubs/'+room.id+'/home-attendance')return {error:'Unified invitations are not enabled yet.',code:'INVITATIONS_NOT_READY'};
 if(/^\/games\/(test-finished|test-old)\/settlement-control$/.test(p))return {game_id:p.split('/')[2],enabled:true};
 if(p==='/notifications')return {available:false,items:[],unread:0};
 if(p==='/notifications/preferences')return {available:false,preferences:[]};
 if(p==='/notifications/quiet-hours')return {available:false,quiet:null};
 if(p==='/auth/me')return user;
 if(p==='/events')return [simulateMember?{...room,role:'member'}:room];
 if(p==='/events/test-room')return {...room,members:simulateMember
  ?members.map(m=>m.id===user.id?{...m,role:'member'}:m):members};
 if(p==='/events/test-room/profiles')return {profiles:[]};
 if(p==='/events/test-room/players')return [];
 if(p==='/events/test-room/games')return [upcoming,finished,old];
 if(p==='/events/test-room/dashboard-layout')return {event_id:'test-room',layout:selectedLayout,updated_at:now};
 if(p==='/events/test-room/settlement-ledger'){
  if(simulateMissingSettledGames)return {error:'Synthetic legacy Worker has no room-ledger route'};
  return {games:[finished,old],transfers:[
    {...transfers[0],game_id:finished.id},
    {...transfers[1],game_id:finished.id},
    {...transfers[0],id:'old-pending',amount:2500,game_id:old.id},
  ]};
 }
 if(p==='/events/test-room/history')return [finished,old];
 if(p==='/events/test-room/leaderboard')return leaders;
 if(p==='/events/test-room/join-requests')return {requests:[]};
 if(p==='/events/test-room/push-registrations')return {members:[],definition:'registered_devices_not_delivery_confirmation'};
 if(p==='/events/test-room/phone-contacts')return {contacts:[]};
 if(p==='/games/results/synthetic-results'){
  if(simulateMissingSettledGames)return {error:'Synthetic historical results link inaccessible'};
  return {game:finished,event:room,players,transfers};
 }
 if(p==='/games/results/synthetic-old-results'){
  if(simulateMissingSettledGames)return {error:'Synthetic older results inaccessible'};
  return {game:old,event:room,players,transfers:[{...transfers[0],id:'old-pending',amount:2500}]};
 }
 if(p==='/games/live/synthetic-live')return {game:upcoming,event:room,players,totalIn:15000,totalOut:15000,bank:0};
 if(p==='/games/test-game')return {...upcoming,players,rsvps:[{id:'r1',game_id:upcoming.id,display_name:'Jordan Lee',status:'yes',created_at:now}]};
 if(p==='/games/test-finished')return simulateMissingSettledGames?{error:'Synthetic details unavailable'}:{...finished,players,rsvps:[],transfers};
 if(p==='/games/test-old')return {error:'Synthetic old game details unavailable'};
 if(p==='/games/test-game/rsvp-board')return {game:upcoming,event:room,players:[],guests:[],options:['19:00','20:00']};
 if(p==='/push/vapid-key')return {key:'synthetic-not-a-real-key'};
 return {error:'No synthetic fixture for '+p};
}
const sizes=[['small-phone',320,700],['phone',390,844],['short-phone',390,400],['landscape',844,390],['tablet',768,1024],['desktop',1440,900]];
async function hitVisible(locator){
 await locator.scrollIntoViewIfNeeded();
 const result=await locator.evaluate(el=>{
   const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
   const top=document.elementFromPoint(x,y);
   return {visible:b.width>0&&b.height>0&&b.top>=-1&&b.bottom<=innerHeight+1&&b.left>=-1&&b.right<=innerWidth+1,hit:!!top&&(el===top||el.contains(top)),box:{x:b.x,y:b.y,w:b.width,h:b.height}};
 });
 assert(result.visible&&result.hit,'Control is obscured or out of viewport: '+JSON.stringify(result));
}
async function loaded(page){await page.locator('.pkr-record-dialog .pkr-record-body[aria-busy="false"]').waitFor();assert.equal(await page.locator('.pkr-record-error').count(),0);}
async function closeSheet(page){await hitVisible(page.locator('.pkr-record-footer').getByRole('button',{name:'Done',exact:true}));await page.locator('.pkr-record-footer').getByRole('button',{name:'Done',exact:true}).click();await page.locator('.pkr-record-dialog').waitFor({state:'detached'});}
// Safari can reject an in-flight intercepted synthetic API request as a
// CORS error if a test replaces its document mid-request. Drain outstanding
// requests before navigating; this does not affect production app behaviour.
async function gotoFixturePage(page,url,options={}){
 await drainFixtureRequests(page);
 await page.goto(url,{...options,waitUntil:'networkidle'});
}
async function reloadFixturePage(page){
 await drainFixtureRequests(page);
 await page.reload({waitUntil:'networkidle'});
}
async function selectRoomLayoutFromSettings(page,mode){
 // Exercise the real Account navigation; personal appearance is not the shared club setting.
 await gotoFixturePage(page,BASE+'/account#settings-appearance',{waitUntil:'domcontentloaded'});
 const account=page.getByTestId('account-redesign');
 await account.locator('#settings-panel-appearance').waitFor({state:'visible'});
 assert.equal(await account.getByTestId('pkr-room-appearance').count(),0);
 await account.getByRole('button',{name:'Open club settings',exact:true}).click();
 await account.locator('#settings-panel-club').waitFor({state:'visible'});
 assert.equal(new URL(page.url()).hash,'#settings-club');
 const shared=account.getByTestId('pkr-room-appearance');
 const previousWrites=layoutWrites;
 assert.equal(await reviewAndSaveLayout(shared,mode),true);
 assert.equal(layoutWrites,previousWrites+1,'One explicit host save, not a preview write');
 assert.equal(await shared.getAttribute('data-layout'),mode);
 // Validate the new normal Home as well as the retained detailed dashboard.
 await drainFixtureRequests(page);
 await shared.getByRole('link',{name:'View dashboard',exact:true}).click();
 const home=page.getByTestId('private-club-host-home');
 await home.locator('xpath=self::*[@data-shared-layout="'+mode+'"]').waitFor({state:'visible'});
 const geometry=await home.evaluate(el=>Object.fromEntries(['game','summary','records'].map(k=>[k,el.querySelector('[data-testid="shared-layout-'+k+'"]').getBoundingClientRect().top])));
 assert(geometry.game<geometry.summary&&geometry.game<geometry.records,'Approved game hero must remain first');
 assert(mode==='live'?geometry.records<geometry.summary:geometry.summary<geometry.records,JSON.stringify(geometry));
 await gotoFixturePage(page,BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
 await page.locator('[data-testid="dual-dashboard"][data-layout="'+mode+'"]').waitFor({state:'visible'});
}

// Exercise the exact gap missed by fixtures that pre-seed an access token:
// first render of a Home Screen installation with only a saved approved device.
async function checkMobileSessionRecovery(engine,type){
 const browser=await type.launch({headless:true});
 const label=engine==='webkit'?'ios-installed':'android-installed';
 selectedLayout='live';simulateMember=false;simulateMissingSettledGames=false;layoutWrites=0;
 let context,page,allowRenew;
 const resume=new Promise(resolve=>{allowRenew=resolve;});
 let renewalStarted;
 const started=new Promise(resolve=>{renewalStarted=resolve;});
 let renewals=0;
 const problems=[];
 try{
  context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,
    colorScheme:'dark',serviceWorkers:'block',userAgent:engine==='webkit'
      ?'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      :'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'});
  await context.addInitScript(({ios,room})=>{
   if(!sessionStorage.getItem('synthetic-mobile-recovery-seeded')){
    localStorage.removeItem('pkr_token');
    localStorage.setItem('pkr_approved_device_refresh_v1','b'.repeat(64));
    localStorage.setItem('pkr_preferred_room',room);
    localStorage.setItem('pkr_push_desired_'+room,'off');
    localStorage.setItem('pkr_personal_visual_style_v1','standard');
    sessionStorage.setItem('synthetic-mobile-recovery-seeded','1');
   }
   if(ios)Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
   else{
    const original=window.matchMedia.bind(window);
    window.matchMedia=query=>{
     const result=original(query);
     if(query.trim()==='(display-mode: standalone)')Object.defineProperty(result,'matches',{configurable:true,get:()=>true});
     return result;
    };
   }
  },{ios:engine==='webkit',room:room.id});
  page=await context.newPage();page.setDefaultTimeout(18000);
  trackFixtureRequests(page,{base:BASE,api:API});
  page.on('pageerror',error=>problems.push('Client runtime error: '+error.message));
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),method=req.method();
   if(url.origin===BASE)return route.continue();
   if(url.origin!==API)return route.abort();
   try{
    let data;
    if(method==='POST'&&url.pathname==='/auth/device-session/renew'){
     assert.deepEqual(JSON.parse(req.postData()),{refresh_token:'b'.repeat(64)});
     assert.equal(req.headers().authorization,undefined,'Recovery starts without an access token');
     renewals++;renewalStarted();await resume;
     data={token:'synthetic-restored-mobile-session',refresh_token:'c'.repeat(64)};
    }else if(method==='GET'&&url.pathname==='/invitations/v1/capabilities'){
     data={enabled:true,account_rsvp:true};
    }else if(method==='GET'&&url.pathname==='/invitations/v1/my-games'){
     data={viewer_id:user.id,games:[]};
    }else if(method==='GET'&&url.pathname==='/invitations/v1/my-invitations'){
     data={viewer_id:user.id,complete:true,items:[]};
    }else{
     data=fixture(url,method,req.postData());
    }
    await route.fulfill({status:data.code==='INVITATIONS_NOT_READY'?503:data.error?404:200,
     contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true',
      'access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,PUT,POST,OPTIONS'},
     body:JSON.stringify(data)});
   }catch(error){problems.push(error.message);await route.abort().catch(()=>{});}
  });
  await page.goto(BASE+'/dashboard',{waitUntil:'domcontentloaded'});
  await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(Error('Approved device did not request renewal')),12000))]);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_token')),null);
  assert.equal(await page.locator('.pkr-primary-bottom-nav').count(),0,'No authenticated shell before sign-in');
  allowRenew();
  const home=page.getByTestId('private-club-host-home');
  await home.waitFor({state:'visible'});
  await page.waitForFunction(()=>document.documentElement.classList.contains('pkr-installed'));
  const bottom=page.locator('.pkr-primary-bottom-nav'),top=page.locator('.pkr-primary-mobile-utility');
  await bottom.waitFor({state:'visible'});
  await top.waitFor({state:'visible'});
  await top.getByRole('button',{name:'View poker clubs',exact:true}).filter({hasText:room.name}).waitFor();
  await page.waitForFunction(()=>document.documentElement.getAttribute('data-pkr-room-experience')==='live');
  assert.equal(new URL(page.url()).pathname,'/dashboard','Recovery must not depend on another route or reload');
  assert.equal(renewals,1,'One approved device renewal');
  assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_token')),'synthetic-restored-mobile-session');
  await page.waitForLoadState('networkidle',{timeout:12000});
  const assertShell=async()=>{
   for(const name of ['Home','Games','Players','Results','Payments']){
    const button=bottom.getByRole('button',{name,exact:true});
    assert.equal(await button.count(),1);
    await hitVisible(button);
    const box=await button.boundingBox();assert(box&&box.width>=44&&box.height>=44,name+' touch target too small');
   }
   await hitVisible(top.getByRole('button',{name:'Account, notifications and installation',exact:true}));
  };
  await assertShell();
  const paint=await home.locator('.v5-hero').evaluate(el=>{
   const art=el.querySelector('.v5-table-art'),b=el.getBoundingClientRect(),a=art?.getBoundingClientRect();
   return {image:getComputedStyle(el).backgroundImage,stripe:getComputedStyle(el,'::before').backgroundImage,
    contained:!!a&&a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1,
    overflow:document.documentElement.scrollWidth>innerWidth+4};
  });
  assert(paint.image.startsWith('radial-gradient(')&&!paint.image.includes('repeating-linear-gradient'),JSON.stringify(paint));
  assert.equal(paint.stripe,'none','Legacy hero stripe must not reach the refined workspace');
  assert(paint.contained&&!paint.overflow,'The feature artwork and workspace must fit the mobile viewport '+JSON.stringify(paint));
  const attention=await home.locator('.queue').evaluate(el=>{
   const q=el.getBoundingClientRect(),rows=[...el.querySelectorAll('.queue-row')];
   return rows.every((row,i)=>{const r=row.getBoundingClientRect(),copy=row.children[1],c=copy.getBoundingClientRect(),a=row.lastElementChild.getBoundingClientRect();
    return Math.abs(r.width-q.width)<=3&&r.height>=44&&copy.scrollWidth<=copy.clientWidth+2&&c.right<=a.left+1&&c.bottom<=r.bottom+1&&(i===0||r.top>=rows[i-1].getBoundingClientRect().bottom+3);
   });
  });
  assert(attention,'Mobile attention cards must be stacked and fully readable');
  await page.screenshot({path:path.join(output,label+'-recovered-home.png'),fullPage:false});
  const inbox=page.getByTestId('home-invitation-toggle');
  await inbox.waitFor({state:'visible'});
  assert.equal(await inbox.getAttribute('aria-expanded'),'false');
  assert(!await page.getByLabel('Paste invitation link',{exact:true}).isVisible(),'Invitation composer remains collapsed on Home');
  await inbox.tap();await page.getByLabel('Paste invitation link',{exact:true}).waitFor({state:'visible'});
  await inbox.tap();assert.equal(await inbox.getAttribute('aria-expanded'),'false');
  for(const [name,route,marker] of [
   ['Games','/events/'+room.id,'[data-testid="private-club-games"]'],
   ['Players','/events/'+room.id,'[data-testid="private-club-players"]'],
   ['Results','/results','[data-testid="private-club-results"]'],
   ['Payments','/payments','.hub-records'],
   ['Home','/dashboard','[data-testid="private-club-host-home"]']
  ]){
   const button=bottom.getByRole('button',{name,exact:true});
   await hitVisible(button);await button.tap();
   await page.waitForURL(url=>url.pathname===route&&(name==='Players'?url.searchParams.get('tab')==='members':true));
   await page.locator(marker).first().waitFor({state:'visible'});
   await page.waitForLoadState('networkidle',{timeout:12000});
   await page.waitForFunction(label=>[...document.querySelectorAll('.pkr-primary-bottom-nav button[aria-current="page"]')].some(b=>b.textContent.trim()===label),name);
   await assertShell();
  }
  await top.getByRole('button',{name:'Account, notifications and installation',exact:true}).tap();
  await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor({state:'visible'});
  assert.equal(new URL(page.url()).pathname,'/account');
  await assertShell();
  // Reload is useful, but must not be required to make the shell appear.
  await reloadFixturePage(page);
  await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor();
  await bottom.waitFor({state:'visible'});await assertShell();
  assert.equal(renewals,1,'A persisted recovered credential must survive reload');
  assert.equal(layoutWrites,0,'Navigation does not write shared club preferences');
  assert.deepEqual(problems,[]);
  console.log('PASS '+label+' approved-device recovery, visible touch navigation, all five destinations and Account');
 }catch(error){
  if(page&&!page.isClosed())await page.screenshot({path:path.join(output,label+'-session-recovery-failure.png'),fullPage:false}).catch(()=>{});
  throw error;
 }finally{allowRenew();await context?.close();await browser.close();}
}

async function run(){
 const errors=[];
 for(const [engine,type] of [['chromium',chromium],['webkit',webkit]])await checkMobileSessionRecovery(engine,type);
 if(process.argv.includes('--mobile-session-recovery-only'))return;
 for(const [engine,type] of [['chromium',chromium],['webkit',webkit]]){
  // The exact reviewed HTTPS staging pair stays entirely on loopback.
  // Chromium and the approved-device recovery tests retain original URLs.
  BASE=engine==='webkit'?STAGE_FRONTEND:LOCAL;
  // Keep Chromium's existing browser reuse. Give each WebKit viewport a
  // fresh process, proxy, TLS connection pool and fixture error inventory.
  // A previous context must not leave a tunnel or late failure behind.
  let sharedBrowser;
  try{
   if(engine==='chromium')sharedBrowser=await type.launch({headless:true});
   for(const [name,width,height] of engine==='webkit'?sizes.filter(x=>['phone','short-phone','landscape'].includes(x[0])):sizes){
    selectedLayout='command';layoutWrites=0;simulateMember=false;simulateMissingSettledGames=false;
    const fixtureErrors=[];
    const transport=engine==='webkit'?await startFixtureTransport({base:BASE,api:API,frontendOrigin:LOCAL,resolve:fixture,onFailure:error=>fixtureErrors.push('Synthetic HTTPS fixture error: '+error.message)}):null;
    let browser=sharedBrowser;
    try{
     if(transport)browser=await type.launch({headless:true,proxy:transport.proxy});
   // Self-signed certificate is generated fresh for the fictional loopback
   // API transport. Only that HTTPS host can traverse the closed proxy.
   const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block',...(transport?{ignoreHTTPSErrors:true}:{})});
   const countsBefore=transport?.counts();
   // Legacy Command Centre regression deliberately selects the saved original style.
   await context.addInitScript(()=>{localStorage.setItem('pkr_token','synthetic-ui-test-only');localStorage.setItem('pkr_personal_visual_style_v1','standard');});
   const page=await context.newPage();page.setDefaultTimeout(15000);
   trackFixtureRequests(page,{base:BASE,api:API,transport});
   const unexpected=[],requestEvidence=[],failureEvidence=[],requestStarts=new WeakMap();
   let transition=0,identityReadStarts=0;
   function evidence(entry){
    const record={at:Date.now(),document:page.url(),transition,...entry};
    // Preserve the first failures and their context beyond the rolling trace.
    if((entry.kind==='failed'||entry.kind==='runtime-error')&&failureEvidence.length<20)
     failureEvidence.push({failure:record,preceding:requestEvidence.slice(-18)});
    requestEvidence.push(record);
    if(requestEvidence.length>180)requestEvidence.shift();
   }
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()){transition++;evidence({kind:'document'})}});
   page.on('request',request=>{
    const u=new URL(request.url());if(u.origin!==API)return;
    if(request.method()==='GET'&&['/auth/me','/events'].includes(u.pathname))identityReadStarts++;
    const entry={path:u.pathname,method:request.method(),started:Date.now(),document:page.url(),transition};
    requestStarts.set(request,entry);
   });
   page.on('requestfailed',request=>{
    const entry=requestStarts.get(request);if(entry)evidence({kind:'failed',request:entry,failure:request.failure()?.errorText||'unknown'});
   });
   page.on('response',response=>{
    const entry=requestStarts.get(response.request());
    if(entry&&(entry.path==='/auth/me'||entry.path==='/events'))evidence({kind:'response',request:entry,status:response.status(),cors:response.headers()['access-control-allow-origin']||null});
   });
   page.on('pageerror',error=>{
    unexpected.push('Client runtime error: '+(error.stack||error.message));
    evidence({kind:'runtime-error',message:error.message});
   });
   // The closed loopback CONNECT proxy is the WebKit network boundary.
   // Do not enable Playwright routing at all for WebKit: even a selective
   // route can activate WebKit request interception for the whole context.
   // Both exact staging names terminate locally; no upstream DNS or internet.
   // Explicit home=full/room links exercise the original retained workspace.
   if(!transport){
    await context.route('**/*',async route=>{
     const req=route.request(),url=new URL(req.url());
     if(url.origin===BASE)return route.continue();
     if(url.origin!==API)return route.abort();
     try{const data=fixture(url,req.method(),req.postData());await route.fulfill({status:data.code==='INVITATIONS_NOT_READY'?503:data.error?404:200,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,PUT,POST,OPTIONS'},body:JSON.stringify(data)});}
     catch(error){unexpected.push(error.message);await route.abort();}
    });
   }
   try{
    await gotoFixturePage(page,BASE+'/insights',{waitUntil:'domcontentloaded'});
    await page.locator('[data-testid="current-outstanding"]').filter({hasText:'$100'}).waitFor();
    const nav=page.locator('.pkr-universal-bottom-nav');
    const primary=width<=800?nav:page.locator('.pkr-primary-sidebar nav');
    await primary.waitFor({state:'visible'});
    for(const label of ['Home','Games','Players','Results','Payments']){
      assert.equal(await primary.getByRole('button',{name:label,exact:true}).count(),1,
        'The '+label+' primary tab must be visible on every screen');
    }
    assert.equal(await primary.getByRole('button',{name:'More'}).count(),0,
      'Primary features must not be hidden behind More');

    if(width<=800){await nav.waitFor({state:'visible'});const b=await nav.boundingBox();assert(b.y>height/2&&b.y+b.height<=height+1,'Bottom navigation is at the top or outside viewport');}
    assert.equal(await page.locator('.pkr-insights-kpis .pkr-metric-trigger').count(),5);
    for(const [index,count] of [[0,3],[1,2],[2,2],[3,2],[4,2]]){
     await page.locator('.pkr-insights-kpis .pkr-metric-trigger').nth(index).click();await loaded(page);
     assert.equal(await page.locator('.pkr-record-row').count(),count);
     assert(await page.locator('.pkr-record-dialog').evaluate(el=>el.matches(':modal')),'Record sheet must occupy the browser top layer');
     if(index===4)assert.match(await page.locator('.pkr-record-heading').innerText(),/\$100/);
     await closeSheet(page);
    }
    if(width<=700){
      const card=page.locator('.pkr-insights-player-mobile-row').first();
      const action=card.locator('button.pkr-metric-trigger');
      await action.waitFor({state:'visible'});
      await action.scrollIntoViewIfNeeded();
      const geometry=await card.evaluate(row=>{
        const button=row.querySelector('button.pkr-metric-trigger');
        const info=button?.querySelector('.pkr-insights-player-mobile-info');
        const amount=button?.querySelector('.pkr-vnext-positive,.pkr-vnext-negative');
        if(!button||!info||!amount)return {ok:false,reason:'missing name or net'};
        const a=row.getBoundingClientRect(),b=button.getBoundingClientRect();
        const n=info.getBoundingClientRect(),m=amount.getBoundingClientRect();
        const collision=n.left<m.right-2&&n.right>m.left+2&&n.top<m.bottom-2&&n.bottom>m.top+2;
        return {ok:b.width>=a.width-3&&b.height<=180&&
          n.width>=80&&m.width>20&&!collision&&
          n.left>=a.left-2&&n.right<=a.right+2&&m.left>=a.left-2&&m.right<=a.right+2,
          reason:JSON.stringify({row:a.toJSON(),button:b.toJSON(),name:n.toJSON(),net:m.toJSON(),collision})};
      });
      assert(geometry.ok,'Mobile player data must not overlap and the full card must be clickable: '+geometry.reason);
      await action.click();await loaded(page);
      assert.match(await page.locator('.pkr-record-heading').innerText(),/game history/i);
      assert.match(await page.locator('.pkr-record-heading').innerText(),/2 settled games/);
      assert.equal(await page.locator('.pkr-record-row').count(),2);
      assert.match(await page.locator('.pkr-record-row').first().innerText(),/Buy-ins.*Cash-out/);
      await closeSheet(page);
    }
    await page.locator('.pkr-insights-balance-tiles .pkr-metric-trigger').nth(0).click();await loaded(page);
    assert.equal(await page.locator('.pkr-record-row').count(),1);await page.locator('.pkr-record-row').click();await loaded(page);
    assert.equal(await page.locator('.pkr-record-row').count(),2);await page.getByRole('button',{name:'Back to breakdown'}).click();await loaded(page);await closeSheet(page);
    await page.getByLabel('Settlement reporting period').selectOption('90d');
    await page.locator('.pkr-insights-kpis .pkr-metric-trigger').nth(4).click();await loaded(page);
    assert.equal(await page.locator('.pkr-record-row').count(),1);assert.match(await page.locator('.pkr-record-heading').innerText(),/\$75/);
    await page.screenshot({path:path.join(output,engine+'-'+name+'-records.png')});await closeSheet(page);
    await page.locator('.pkr-insights-kpis .pkr-metric-trigger').nth(0).click();await loaded(page);
    await page.setViewportSize({width,height:Math.min(height,380)});await page.waitForTimeout(100);
    await hitVisible(page.getByRole('button',{name:'Close record details'}));await closeSheet(page);await page.setViewportSize({width,height});
    await gotoFixturePage(page,BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
    // Unified Home is the default; dashboard appearance lives in Account > Room settings.
    await page.locator('[data-testid="dual-dashboard"][data-layout="command"]').waitFor();
    assert.equal(await page.locator('.pkr-dual-toolbar').count(),0,'Duplicate branding toolbar must be removed');
    assert.equal(await page.locator('.pkr-dual-switcher').count(),0,'Room appearance bar belongs in Room settings');
    const settingsButton=page.locator('.pkr-home-room-settings');
    assert(await settingsButton.isVisible(),'Room settings must be accessible from Home');
    await drainFixtureRequests(page);
    await settingsButton.click();
    const settingsPanel=page.locator('#pkr-account-room-appearance');
    await settingsPanel.waitFor({state:'visible'});
    assert.equal(new URL(page.url()).hash,'#pkr-account-room-appearance','Room settings action must open the right settings section');
    const position=await settingsPanel.evaluate(panel=>{
      const r=panel.getBoundingClientRect();return {top:r.top,bottom:r.bottom,viewport:innerHeight};
    });
    assert(position.top<position.viewport-40&&position.bottom>0,
      'The Room settings anchor must be scrolled into view after async loading: '+JSON.stringify(position));
    await gotoFixturePage(page,BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
    await page.locator('[data-testid="dual-dashboard"][data-layout="command"]').waitFor({state:'visible'});
    await page.getByTestId('room-outstanding-amount').filter({hasText:'$100'}).waitFor();
    if(engine==='chromium'&&name==='phone'){
      // Regression for the real screenshot: when the old Worker and both old
      // game detail endpoints fail, $0 must not be presented as final.
      simulateMissingSettledGames=true;
      try{
        await reloadFixturePage(page);
        await page.getByTestId('room-payment-unverified').waitFor();
        assert.equal(await page.getByTestId('room-outstanding-amount').innerText(),'—',
          'Two unverified settled games must NEVER show a final $0 total');
        assert.match(await page.getByTestId('room-payment-unverified').innerText(),/2 settled games/i);
        const missing=await page.locator('.pkr-room-outstanding-footer').evaluate(footer=>{
          const b=footer.querySelector('.pkr-room-outstanding-open').getBoundingClientRect();
          const f=footer.getBoundingClientRect();
          return {w:b.width,h:b.height,footer:f.height};
        });
        assert(missing.w>145&&missing.h<80&&missing.footer<160,
          'An unverified settlement warning must never make the payment link vertical: '+JSON.stringify(missing));
        assert.match(await page.getByTestId('room-payment-unverified').innerText(),/Game settled/i,
          'Game settlement status and payment verification must be clearly distinguished');
      }finally{simulateMissingSettledGames=false;}
      await reloadFixturePage(page);
      await page.getByTestId('room-outstanding-amount').filter({hasText:'$100'}).waitFor();
    }
    const footerGeometry=await page.locator('.pkr-dual-root .pkr-room-outstanding').evaluate(card=>{
      const footer=card.querySelector('.pkr-room-outstanding-footer');
      const actions=card.querySelector('.pkr-room-outstanding-controls');
      const button=card.querySelector('.pkr-room-outstanding-open');
      const refresh=card.querySelector('.pkr-room-outstanding-refresh');
      if(!footer||!actions||!button||!refresh)return null;
      const area=card.getBoundingClientRect(),f=footer.getBoundingClientRect();
      const a=actions.getBoundingClientRect(),b=button.getBoundingClientRect();
      const r=refresh.getBoundingClientRect(),style=getComputedStyle(button);
      return {card:area.width,footer:f.height,controls:a.width,
        button:b.width,buttonHeight:b.height,refresh:r.width,
        oneCharacterColumn:b.width<110,buttonsInside:b.left>=area.left-2&&b.right<=area.right+2,
        wrapStyle:style.wordBreak};
    });
    assert(footerGeometry&&footerGeometry.footer<160&&
      !footerGeometry.oneCharacterColumn&&footerGeometry.buttonHeight<80&&
      footerGeometry.buttonsInside&&footerGeometry.controls>=footerGeometry.card-60,
      'Payment footer must stay compact and button legible on every viewport: '+JSON.stringify(footerGeometry));
    assert.equal(footerGeometry.wrapStyle,'normal','Do not force per-letter breaking in the payment action');
    assert.equal(await page.locator('.pkr-dual-root .pkr-room-outstanding-row').count(),2,
      'Command Centre must show actual pending transfers from the settled ledger');
    assert.equal(await page.getByTestId('dual-dashboard').count(),1);
    assert.equal(await page.locator('.pkr-dual-nextgame').count(),1);
    const prioritised=await page.evaluate(()=>{
      const money=document.querySelector('.pkr-dual-root .pkr-room-outstanding');
      const actions=document.querySelector('.pkr-dual-secondary-tools');
      return !!money&&!!actions&&!!(money.compareDocumentPosition(actions)&Node.DOCUMENT_POSITION_FOLLOWING);
    });
    assert(prioritised,'Outstanding payments must appear before action shortcuts');
    const dashboardTools=page.locator('[data-testid="dual-dashboard"] .pkr-dual-secondary-tools');
    assert.equal(await dashboardTools.count(),1,'Additional club tools missing from Command Centre');
    assert(await dashboardTools.getByRole('button',{name:/RSVP settings/}).isVisible(),
      'Host cannot discover RSVP settings from Home');
    assert(await dashboardTools.getByRole('button',{name:/Player invitations/}).isVisible(),
      'Host cannot discover player invitations from Home');
    await selectRoomLayoutFromSettings(page,'live');
    await page.getByTestId('dual-dashboard').locator('.pkr-dual-table-panel').waitFor();
    assert.equal(await page.locator('[data-testid="dual-dashboard"] .pkr-dual-secondary-tools').count(),1,
      'Live Poker must retain the same compact host actions as Command Centre');
    if(height>=700)await page.screenshot({path:path.join(output,engine+'-'+name+'-dual-live.png'),fullPage:false});
    assert.equal(layoutWrites,1,'Changing layout must issue one saved preference update');
    assert.equal(await page.getByTestId('dual-dashboard').getAttribute('data-layout'),'live');
    await page.waitForFunction(()=>document.documentElement.getAttribute('data-pkr-room-experience')==='live');
    // Actual compiled application: isolate display-only ticks from identity
    // verification. Preserve both data panels (including their local state).
    // This is a fresh full-dashboard document; normal 15/30/45s refreshes
    // cannot be due within the short observation after verified initial load.
    if(engine==='webkit'||name==='phone'){
      const attention=page.locator('[data-testid="home-attention"][aria-busy="false"]'),insights=page.getByTestId('home-insights');
      await attention.waitFor();await insights.waitFor();
      await insights.getByText('Checking your saved results…',{exact:true}).waitFor({state:'hidden'});
      const countdown=page.locator('.pkr-dual-countdown strong');await countdown.waitFor();
      await drainFixtureRequests(page);
      const beforeTick=await countdown.innerText(),beforeReads=identityReadStarts;
      await page.evaluate(()=>{window.__pkrTickPanels=[document.querySelector('[data-testid="home-attention"]'),document.querySelector('[data-testid="home-insights"]')]});
      await page.waitForTimeout(3200); // observe at least three actual countdown ticks
      const afterTick=await countdown.innerText(),reads=identityReadStarts-beforeReads;
      assert.notEqual(afterTick,beforeTick,'The local countdown must still advance');
      assert(await page.evaluate(()=>window.__pkrTickPanels.every((node,i)=>!!node&&node.isConnected&&node===document.querySelector(i===0?'[data-testid="home-attention"]':'[data-testid="home-insights"]'))),'Countdown ticks must preserve account-scoped panel identity');
      assert.equal(reads,0,'A countdown tick must not restart account or membership reads');
      assert.equal(await page.getByTestId('home-attention').count(),1);
      assert.equal(await page.getByTestId('home-insights').count(),1);
      console.log('PASS display-only countdown, stable account panels, no repeated identity reads',engine,name,beforeTick,afterTick);
    }
    if(engine==='chromium'&&name==='phone'){
      // The saved Live Poker appearance must apply across all five destinations
      // and Account; navigation must never reset the selected room's design.
      for(const [route,surface] of [
        ['/results?room=test-room','[data-testid="private-club-results"]'],
        ['/payments?room=test-room&paymentsScope=club','.hub-records'],
        ['/events/test-room?tab=games','[data-testid="private-club-games"]'],
        ['/events/test-room?tab=members','[data-testid="private-club-players"]'],
        ['/account#settings-club','#pkr-account-room-appearance']
      ]){
        await gotoFixturePage(page,BASE+route,{waitUntil:'domcontentloaded'});
        await page.locator(surface).first().waitFor({state:'visible',timeout:15000});
        await page.waitForFunction(()=>document.documentElement.getAttribute('data-pkr-room-experience')==='live');
        const applied=await page.locator(surface).first().evaluate(el=>{
          const style=getComputedStyle(el);
          const root=getComputedStyle(document.documentElement);
          return {border:style.borderColor,background:style.backgroundImage,
            accent:root.getPropertyValue('--pkr-ex-accent').trim()};
        });
        assert.equal(await page.locator('html').getAttribute('data-pkr-room-experience'),'live','Saved Live Poker layout missing from '+route);
        assert.equal(await page.locator('html').getAttribute('data-pkr-personal-theme'),'dark','With no saved mode, every route must consistently use official dark PKR canvas: '+route);
        assert(applied.border!=='rgba(0, 0, 0, 0)','Theme border missing from '+route);
      }
      await gotoFixturePage(page,BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
      await page.locator('[data-testid="dual-dashboard"][data-layout="live"]').waitFor();
    }
    await reloadFixturePage(page);
    await page.locator('[data-testid="dual-dashboard"][data-layout="live"]').waitFor();
    assert.equal(layoutWrites,1,'Reload must reuse the saved server layout, not write again');
    await selectRoomLayoutFromSettings(page,'command');
    await page.locator('[data-testid="dual-dashboard"][data-layout="command"]').waitFor();
    assert.equal(layoutWrites,2,'Returning to Command Centre must save exactly once');
    await page.waitForFunction(()=>document.documentElement.getAttribute('data-pkr-room-experience')==='command');
    if(height>=700)await page.screenshot({path:path.join(output,engine+'-'+name+'-dual-command.png'),fullPage:false});
    if(engine==='chromium'&&name==='phone'){
      // A regular member sees the host-selected variant but has no choice controls.
      simulateMember=true;
      await reloadFixturePage(page);
      await page.getByTestId('player-dashboard').waitFor();
      assert.equal(await page.getByTestId('dual-dashboard').count(),0,'Members now have a dedicated player dashboard');
      assert.equal(await page.getByRole('button',{name:/Live Poker/}).count(),0);
      assert.equal(await page.getByRole('button',{name:/Command Centre/}).count(),0);
      assert.equal(layoutWrites,2,'Member must not issue layout writes');
      simulateMember=false;
      await reloadFixturePage(page);
      await page.locator('[data-testid="dual-dashboard"][data-layout="command"]').waitFor();
    }
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('pkr:financial-update',{detail:{kind:'buyin',gameId:'test-game',at:Date.now()}})));
    await page.locator('.pkr-financial-notice').waitFor();await hitVisible(page.locator('.pkr-financial-notice').getByRole('button',{name:'Dismiss',exact:true}));
    if(width<=800){const a=await page.locator('.pkr-financial-notice').boundingBox(),b=await nav.boundingBox();assert(a.y+a.height<=b.y,'Notice is behind the bottom navigation');}
    await page.locator('.pkr-financial-notice').getByRole('button',{name:'Dismiss',exact:true}).click();
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('pkr:upgrade_required',{detail:{error:'Synthetic upgrade dialog test'}})));
    const upgrade=page.locator('.pkr-native-dialog');await upgrade.waitFor();assert(await upgrade.evaluate(el=>el.matches(':modal')));
    await page.screenshot({path:path.join(output,engine+'-'+name+'-action-dialog.png')});await page.keyboard.press('Escape');await upgrade.waitFor({state:'detached'});
    // Full settlement preview stays on Home. Room pages now open directly
    // to Games, Members, Standings or History instead of repeating the hub.
    await gotoFixturePage(page,BASE+'/dashboard?home=full',{waitUntil:'domcontentloaded'});
    await page.locator('[data-testid="dual-dashboard"][data-layout="command"]').waitFor();
    await page.getByTestId('room-outstanding-amount').filter({hasText:'$100'}).waitFor();
    assert.equal(await page.locator('.pkr-dual-root .pkr-room-outstanding-row').count(),2);
    if(height>=700){
      await drainFixtureRequests(page);
      await page.getByRole('button',{name:/View full payment schedule/}).click();
      await page.waitForURL(url=>url.pathname==='/payments'&&url.searchParams.get('room')==='test-room'&&url.searchParams.get('paymentsView')==='ledger'&&url.searchParams.get('payments')==='outstanding');
      // The legacy schedule URL now opens the consolidated host reconciliation workspace.
      // The saved ledger must still reconcile exactly to the two due and one paid transfers.
      const ledger=page.locator('[data-payment-section="reconciliation"]');
      await ledger.locator('.hub-records').waitFor();
      assert.equal(await ledger.getByLabel('Club',{exact:true}).inputValue(),'test-room');
      assert.equal(await ledger.getByRole('button',{name:'Club payments',exact:true}).getAttribute('aria-pressed'),'true');
      assert.equal(await ledger.getByRole('button',{name:'Reconciliation',exact:true}).getAttribute('aria-pressed'),'true');
      await ledger.locator('.hub-summary-title strong').filter({hasText:'$100'}).waitFor();
      const rows=ledger.locator('[data-payment-record]');
      const status=ledger.locator('.hub-filters').getByLabel('Status',{exact:true});
      const assertRecords=async(expected,filter)=>{
        const ids=expected.slice().sort();
        try{
          await page.waitForFunction(({ids,filter})=>{
            const root=document.querySelector('[data-payment-section="reconciliation"]');
            if(!root||root.querySelector('select[aria-label="Status"]')?.value!==filter)return false;
            const actual=[...root.querySelectorAll('[data-payment-record]')].map(el=>el.getAttribute('data-payment-record')).sort();
            return JSON.stringify(actual)===JSON.stringify(ids);
          },{ids,filter},{timeout:10000});
        }catch(error){
          const actual=await ledger.evaluate(root=>({url:location.search,filter:root.querySelector('select[aria-label="Status"]')?.value,rows:[...root.querySelectorAll('[data-payment-record]')].map(el=>({id:el.getAttribute('data-payment-record'),amount:el.querySelector('.hub-record-amount')?.textContent}))}));
          throw new Error('Payment filters must match exact saved records: '+JSON.stringify({expected:ids,filter,actual}),{cause:error});
        }
        assert.deepEqual((await rows.evaluateAll(items=>items.map(item=>item.getAttribute('data-payment-record')))).sort(),ids);
      };
      await assertRecords(['test-finished:pending','test-old:old-pending','test-finished:paid'],'all');
      await status.selectOption('owed');
      await page.waitForURL(url=>url.searchParams.get('paymentStatus')==='owed');
      await assertRecords(['test-finished:pending','test-old:old-pending'],'owed');
      assert.deepEqual((await rows.locator('.hub-record-amount').allTextContents()).sort(),['$25','$75']);
      await status.selectOption('paid');
      await page.waitForURL(url=>url.searchParams.get('paymentStatus')==='paid');
      await assertRecords(['test-finished:paid'],'paid');
      assert.deepEqual(await rows.locator('.hub-record-amount').allTextContents(),['$125']);
      if(engine==='chromium'&&name==='phone'){
        await reloadFixturePage(page);
        await ledger.locator('.hub-records').waitFor();
        await assertRecords(['test-finished:paid'],'paid');
      }
      assert.equal(await ledger.locator('.hub-notice.warning').count(),0);
      if(name==='phone'||name==='desktop'||name==='tablet')
        await page.screenshot({path:path.join(output,engine+'-'+name+'-paid-schedule.png'),fullPage:false});
    }
    await gotoFixturePage(page,BASE+'/events/test-room?tab=games',{waitUntil:'domcontentloaded'});
    await page.locator('[data-testid="private-club-games"]').waitFor({state:'visible'});
    assert.equal(await page.locator('.pkr-event .pkr-dual-root').count(),0,
      'Room Games must not duplicate the Home dashboard');
    assert.equal(await page.locator('.pkr-event-tabs').count(),0,
      'Old nested sticky room tabs must be removed');
    await gotoFixturePage(page,BASE+'/events/test-room?tab=leaderboard',{waitUntil:'domcontentloaded'});
    await page.locator('[data-pkr-v5-owned="room-standings"]').waitFor({state:'visible'});
    await gotoFixturePage(page,BASE+'/events/test-room?tab=games',{waitUntil:'domcontentloaded'});
    await page.locator('[data-testid="private-club-games"]').waitFor({state:'visible'});
    await drainFixtureRequests(page);
    await page.locator('[data-workspace="games"] [data-pkr-workspace-heading] [data-pkr-workspace-action="primary"]').click();
    await page.locator('.pkr-native-dialog').waitFor();
    assert(await page.locator('.pkr-native-dialog').evaluate(el=>el.matches(':modal')));
    await page.keyboard.press('Escape');
    await page.locator('.pkr-native-dialog').waitFor({state:'detached'});
    await gotoFixturePage(page,BASE+'/games/test-game',{waitUntil:'domcontentloaded'});await page.locator('.pkr-game-metrics .pkr-record-action').first().waitFor();
    await page.getByRole('button',{name:'View underlying records: Table seats',exact:true}).click();await loaded(page);assert.equal(await page.locator('.pkr-record-row').count(),8);await closeSheet(page);
    await page.getByRole('button',{name:'View underlying records: Confirmed RSVPs',exact:true}).click();await loaded(page);assert.equal(await page.locator('.pkr-record-row').count(),1);await closeSheet(page);
    if(engine==='chromium'&&name==='phone'){
      // The host uses PKR for up-to-date game information, not an editable
      // WhatsApp message composer. No real WhatsApp/network calls are needed.
      await gotoFixturePage(page,BASE+'/events/test-room?tab=night&game=test-game',{waitUntil:'domcontentloaded'});
      await page.getByTestId('game-night-hub').waitFor();
      await page.getByRole('heading',{name:'RSVPs & sharing',exact:true}).waitFor();
      await page.getByRole('heading',{name:'Game invitation'}).waitFor();
      await page.getByRole('button',{name:/Open live RSVP board/}).waitFor();
      await waitForInvitationDesk(page,'test-game');
      assert.equal(await page.locator('#pkr-share-text').count(),0,'Message composer must be removed');
      assert.equal(await page.getByRole('button',{name:/WhatsApp update/}).isEnabled(),true);
      assert.equal(await page.locator('.pkr-invite-stats strong').count(),4,'RSVP totals must come from PKR');
      await page.screenshot({path:path.join(output,'chromium-phone-game-night.png'),fullPage:false});
      await gotoFixturePage(page,BASE+'/results?room=test-room',{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'Club leaderboard',exact:true}).waitFor();
      await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Standings',exact:true}).click();
      await page.getByLabel('Search results by player').fill('Jordan');
      assert.equal(await page.locator('[data-pkr-results-player]').count(),1,'Results search must filter recorded players');
      await page.getByLabel('Search results by player').fill('');
      await page.getByLabel('Sort results standings').selectOption('games');
      assert.equal(await page.locator('[data-pkr-results-player]').count(),2,'Command Centre retains interactive club leaders');
      await gotoFixturePage(page,BASE+'/results?room=test-room&view=history',{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'Completed games'}).waitFor();
      await page.locator('.pkr-results-history-card').first().waitFor({state:'visible'});
      assert.equal(await page.locator('.pkr-results-history-card').count(),2,
        'Each settled game should have its own Results history card');
      const firstHistory=page.locator('.pkr-results-history-card').first();
      assert(await firstHistory.getByRole('button',{name:/View results/}).isVisible(),
        'A finished game must retain its direct results link');
      await firstHistory.locator('summary').click();
      const whatsappShare=firstHistory.getByRole('button',{name:/Share in WhatsApp/});
      try{await whatsappShare.waitFor({state:'visible',timeout:10000})}
      catch{throw new Error('Host WhatsApp sharing did not expand from the saved game card');}
      assert(await firstHistory.getByRole('button',{name:'Results image'}).isVisible(),
        'The results-image sharing action must remain available');
      assert.equal(await page.getByRole('checkbox',{name:/Include player net amounts/}).isChecked(),false);
      await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Insights'}).click();
      await page.getByRole('heading',{name:'Club insights'}).waitFor();
      assert.equal(await page.locator('.pkr-results-insight-kpi').count(),3,
        'Insights should retain the three recorded statistical totals');
      assert(await page.getByRole('group',{name:'Red and green player net result bars'}).isVisible(),
        'Player gain/loss chart must remain visible');
      assert(await page.getByRole('group',{name:'Settled games by month'}).isVisible(),
        'Saved game activity trend must remain visible');
      await page.screenshot({path:path.join(output,'chromium-phone-results-insights-unified.png'),fullPage:false});
      await gotoFixturePage(page,BASE+'/payments?room=test-room&payments=outstanding&paymentsScope=club',{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Reconciliation',exact:true}).click();
      await page.getByRole('heading',{name:'Payments',exact:true}).waitFor();
      await page.getByRole('button',{name:/Private reminder/}).first().waitFor();
      await gotoFixturePage(page,BASE+'/account#settings-notifications',{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor();
      await page.getByRole('heading',{name:'Device & club alerts',exact:true}).waitFor();
      await gotoFixturePage(page,BASE+'/events/test-room?tab=games',{waitUntil:'domcontentloaded'});
      const gamesView=page.getByTestId('private-club-games');
      await gamesView.waitFor({state:'visible',timeout:15000});
      assert(await gamesView.locator('[data-pkr-session]').first().isVisible(),'Real upcoming game must be accessible');
      await gamesView.getByRole('button',{name:'Schedule game',exact:true}).waitFor({state:'visible'});
      const extras=page.getByRole('navigation',{name:'Games sections',exact:true});
      for(const name of ['Overview','Hosting tools','Calendar','RSVPs & Sharing']){
        assert(await extras.getByRole('button',{name,exact:true}).isVisible(),'Canonical Games section unavailable: '+name);
      }
      assert.equal(await gamesView.locator('.pkr-pc-lobby-bottom-actions').count(),0,'Duplicate Games section links must be removed');
      await gamesView.getByRole('button',{name:'View game history',exact:true}).click();
      await gamesView.getByTestId('games-history-workspace').waitFor();
      assert.equal(await extras.getByRole('button',{name:'History',exact:true}).getAttribute('aria-current'),'page');
      await gotoFixturePage(page,BASE+'/games/test-game/share',{waitUntil:'domcontentloaded'});
      await page.getByTestId('game-night-hub').waitFor();
      assert.match(page.url(),/tab=night/,'Old sharing URLs must redirect to Game Night');
      await gotoFixturePage(page,BASE+'/games/test-game',{waitUntil:'domcontentloaded'});
      await page.locator('.pkr-game-metrics .pkr-record-action').first().waitFor();
    }
    assert(!/\blegacy\b/i.test(await page.locator('body').innerText()),'Obsolete status terminology visible');
    assert.equal(await page.evaluate(()=>document.body.style.overflow),'','Dialog scroll lock leaked');
    await drainFixtureRequests(page);
    if(transport){
     const countsAfter=transport.counts();
     assert(countsAfter.served>countsBefore.served&&countsAfter.preflights>countsBefore.preflights,
       'WebKit must exercise real HTTPS requests and preflights through the local fictional server');
    }
    assert.equal(layoutWrites,2,'Only the two deliberate host layout changes may be saved');
    // No WebKit CORS exception exemption. Every runtime and fixture error is fatal.
    assert.deepEqual([...unexpected,...fixtureErrors],[]);console.log('PASS',engine,name);
   }catch(error){
    console.error('BROWSER REQUEST EVIDENCE '+engine+' '+name+' '+JSON.stringify({firstFailures:failureEvidence,requests:requestEvidence,fixtureErrors,counts:transport?.counts()||null}));
    errors.push(engine+' '+name+': '+error.stack);await page.screenshot({path:path.join(output,engine+'-'+name+'-failure.png')}).catch(()=>{});
   }
   finally{await context.close();}
    }finally{
     if(transport){try{await browser?.close()}finally{await transport.close()}}
    }
   }
  }finally{await sharedBrowser?.close()}
 }
 if(errors.length)throw new Error(errors.join('\n\n'));
 console.log('PASS: synthetic Chromium and WebKit navigation, records, payments, dialogs, short viewports and popup hit tests.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
