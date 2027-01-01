'use strict';
// Compiled web UI, fictional notifications and read receipts only.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,user,upcoming,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const {trackFixtureRequests,drainFixtureRequests}=require('./fixture-request-drain.cjs');
const out='artifacts/v5-account';fs.mkdirSync(out,{recursive:true});
async function scenario(browser,role,theme,width,engine){
 const label=engine+'-'+role+'-'+theme+'-'+width,fixture=createFixture();fixture.state.role=role;
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane',reducedMotion:'reduce'});
 const notices=[
  {id:'synthetic-game-alert',event_id:room.id,category:'game',kind:'game_scheduled',title:'Upcoming game',body:'Check attendance and seating',target:'/games/'+upcoming.id,created_at:Math.floor(FIXED_TIME/1000),read_at:null,actioned_at:null},
  {id:'synthetic-payment-alert',event_id:room.id,category:'payment',kind:'payment_due',title:'Settlement records',body:'Open the saved payment workspace',target:'/payments?room='+room.id,created_at:Math.floor(FIXED_TIME/1000)-100,read_at:null,actioned_at:null}
 ];
 const writes=[],errors=[],profileWrites=[],settingWrites=[];let registered=false;const pushReads=[];
 let savedPreferences=[{category:'game',enabled:true},{category:'payment',enabled:true}],savedQuiet=null,losePreferenceReply=false;
 let deletionUnavailable=true,deletionWrites=0,savedDeletion=null;
 let ownProfile={profile_key:'member:'+user.id,screen_name:'Alex at the table',avatar_data:null,avatar_emoji:null,phone:null,preferred_contact:'none',private_notes:role==='host'||role==='cohost'?'Existing private note':null,updated_at:123};
 await ctx.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_appearance_v1',theme);localStorage.setItem('pkr_personal_visual_style_v1','private-club');},{storage:initialStorage,theme});
 await ctx.addInitScript(()=>{let permission='default',visible=true;window.fixtureDevice={setPermission:v=>{permission=v},visibility:v=>{visible=v;document.dispatchEvent(new Event('visibilitychange'))},requests:0};Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visible?'visible':'hidden'});if(!window.Notification)window.Notification=function(){};Object.defineProperty(Notification,'permission',{configurable:true,get:()=>permission});Notification.requestPermission=async()=>{window.fixtureDevice.requests++;return permission};if(!window.PushManager)window.PushManager=function(){};const registration={active:{state:'activated',scriptURL:location.origin+'/sw.js'},pushManager:{getSubscription:async()=>permission==='granted'?{endpoint:'https://push.example.invalid/qa-subscription'}:null}};if(navigator.serviceWorker)Object.defineProperty(navigator.serviceWorker,'getRegistration',{configurable:true,value:async()=>registration})});
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method();
  if(url.origin===BASE)return route.continue();if(url.origin!==API)return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,PUT,POST,PATCH,OPTIONS'};
  const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
  if(method==='OPTIONS')return send({});
  if(url.pathname==='/auth/account/deletion'&&method==='GET')return deletionUnavailable?send({error:'Synthetic privacy status unavailable'},503):send({request:savedDeletion});
  if(url.pathname==='/auth/account/deletion'&&method==='POST'){assert.deepEqual(req.postDataJSON(),{confirm:'DELETE MY ACCOUNT'});deletionWrites++;savedDeletion={id:'synthetic-deletion-request',status:'requested',requested_at:100,updated_at:100};return route.abort()}
  if(url.pathname==='/events/'+room.id+'/subscribe-status'&&method==='POST'){const body=req.postDataJSON();assert.equal(body.endpoint,'https://push.example.invalid/qa-subscription');pushReads.push(registered);return send({subscribed:registered})}
  if(url.pathname==='/notifications'&&method==='GET')return send({available:true,items:notices,unread:notices.filter(n=>!n.read_at).length});
  if(url.pathname==='/notifications/preferences'&&method==='GET')return send({available:true,preferences:savedPreferences});
  if(url.pathname==='/notifications/quiet-hours'&&method==='GET')return send({available:true,quiet:savedQuiet});
  if(url.pathname==='/notifications/preferences'&&method==='PUT'){const body=req.postDataJSON();assert.equal(body.event_id,room.id);settingWrites.push(body);savedPreferences=savedPreferences.map(p=>p.category===body.category?{...p,enabled:body.enabled}:p);if(losePreferenceReply){losePreferenceReply=false;return route.abort()}return send({ok:true})}
  if(url.pathname==='/notifications/quiet-hours'&&method==='PUT'){const body=req.postDataJSON();assert.equal(body.event_id,room.id);settingWrites.push(body);savedQuiet=body.enabled?{start_hour:body.start_hour,end_hour:body.end_hour,timezone:body.timezone}:null;return send({ok:true})}
  if(url.pathname==='/events/'+room.id+'/profiles'){
   if(method==='GET')return send({profiles:[ownProfile]});
   if(method==='PUT'){const data=JSON.parse(req.postData()||'{}');profileWrites.push(data);if(data.profile_key!==ownProfile.profile_key||data.expected_updated_at!==ownProfile.updated_at||data.private_notes!==ownProfile.private_notes)return send({error:'Invalid identity, revision or host-note change'},409);ownProfile={...ownProfile,...data,updated_at:124};return send({ok:true,profile:ownProfile});}
  }
  if(method!=='GET'){
   const id=notices.find(n=>url.pathname.startsWith('/notifications/'+n.id+'/')||url.pathname==='/notifications/'+n.id);
   const body=JSON.parse(req.postData()||'{}');const action=body.action||url.pathname.split('/').at(-1);
   if(id&&['read','actioned'].includes(action)){writes.push({id:id.id,action});id.read_at=100;if(action==='actioned')id.actioned_at=100;return send({ok:true});}
   writes.push({unexpected:method+' '+url.pathname});return send({error:'Read only synthetic fixture'},403);
  }
  try{return send(fixture.resolve(url,method,req.postData()))}catch(e){return send({error:String(e)},404)}
 });
 // Playwright's clock is installed on the browser context, not on each page.
 // Reinstalling it on a newly created blank WebKit document can evaluate an
 // uninitialised __pwClock controller. All real documents inherit its init script.
 async function freshPage(){const next=await ctx.newPage();trackFixtureRequests(next,{base:BASE,api:API});next.setDefaultTimeout(12000);next.on('pageerror',e=>errors.push(e.message));return next}
 let page=await freshPage();
 await page.clock.setFixedTime(new Date(FIXED_TIME));
 const verifyFixtureClock=async()=>assert.equal(await page.evaluate(()=>Date.now()),new Date(FIXED_TIME).getTime(),'Context fixture clock must persist across document replacement');
 const capture=async name=>{await page.evaluate(()=>document.fonts.ready);const geo=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(geo.scroll<=geo.width+4,JSON.stringify(geo));await page.screenshot({path:out+'/'+label+'-'+name+'.png',fullPage:true,animations:'disabled'});};
 try{
  await page.goto(BASE+'/dashboard?workspace=legacy');
  await verifyFixtureClock();
  const status=page.getByTestId('home-notification-status');await status.waitFor();await status.getByRole('button',{name:'Not now',exact:true}).click();await status.waitFor({state:'detached'});
  await page.evaluate(()=>{history.pushState(history.state,'',location.pathname+location.search+'#qa-tab');history.replaceState(history.state,'',location.pathname+location.search);});assert.equal(await status.count(),0);
  await page.evaluate(()=>{window.fixtureDevice.visibility(false);window.fixtureDevice.visibility(true)});await status.waitFor();
  await page.evaluate(()=>window.fixtureDevice.setPermission('granted'));registered=true;await page.evaluate(()=>window.dispatchEvent(new Event('pkr:push-changed')));await page.getByTestId('home-notification-status').filter({hasText:'Notifications enabled · Manage'}).waitFor();assert.equal(await status.getByRole('button',{name:'Not now',exact:true}).count(),0);assert.equal(await page.evaluate(()=>window.fixtureDevice.requests),0);assert(pushReads.includes(true));await capture('D14-enabled');
  registered=false;await page.evaluate(()=>window.dispatchEvent(new Event('pkr:push-changed')));await status.getByRole('button',{name:'Not now',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.fixtureDevice.requests),0);await capture('N07-registration-off');console.log('PASS D14 N07 legacy notification registration, dismissed visit, foreground restore and no permission request '+label);
  await status.getByRole('link').click();
  await page.waitForURL(u=>u.pathname==='/account'&&u.searchParams.get('room')===room.id&&u.hash==='#settings-notifications');
  const account=page.locator('[data-pkr-v5-owned="account"]');await account.waitFor();
  const nav=account.getByRole('navigation',{name:'Account sections'});
  await account.getByRole('heading',{name:'Notification preferences',exact:true}).waitFor();
  await nav.getByRole('button',{name:'My profile',exact:true}).click();
  assert.deepEqual(await nav.getByRole('button').allTextContents(),['My profile','Appearance','Security & devices','Notifications','Subscription','Privacy & support',role==='member'?'My club':'Club settings']);
  assert(await account.getByRole('heading',{name:user.name,exact:true}).isVisible());
  const tabsFit=await nav.evaluate(el=>{const r=el.getBoundingClientRect();return [...el.querySelectorAll('button')].every(b=>{const x=b.getBoundingClientRect();return x.left>=r.left-1&&x.right<=r.right+1&&x.height>=44})});assert(tabsFit,'Every account section must be visible, not horizontally clipped');
  await account.getByText('Alex at the table',{exact:true}).waitFor();
  const paint=await account.locator('button.pa-primary:visible').evaluateAll(buttons=>buttons.map(b=>({label:b.textContent,colour:getComputedStyle(b).color,fill:getComputedStyle(b).webkitTextFillColor,background:getComputedStyle(b).backgroundColor})));assert(paint.length>=2);for(const b of paint){assert.equal(b.background,'rgb(199, 255, 58)',b.label);assert.equal(b.colour,'rgb(11, 13, 20)',b.label);assert.equal(b.fill,'rgb(11, 13, 20)',b.label)}
  await capture('my-profile');
  assert(await account.getByRole('button',{name:'View my poker record',exact:true}).isVisible());
  assert(await account.getByRole('button',{name:'My settlements',exact:true}).isVisible());
  await account.getByRole('button',{name:'Edit club player details',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Edit my club player details'});await editor.waitFor();
  assert.equal(await editor.getByText('Host notes',{exact:false}).count(),0,'Personal editor must never expose host notes');
  await editor.getByLabel('Screen name').fill('Alex verified nickname');await editor.getByRole('button',{name:'Save profile',exact:true}).click();
  await account.getByText('Alex verified nickname',{exact:true}).waitFor();assert.equal(profileWrites.length,1);assert.equal(profileWrites[0].profile_key,'member:'+user.id);assert.equal(profileWrites[0].expected_updated_at,123);assert.equal(profileWrites[0].private_notes,role==='member'?null:'Existing private note');
  await nav.getByRole('button',{name:'Appearance',exact:true}).click();
  assert.equal(await account.getByTestId('pkr-room-appearance').count(),0,'Personal appearance must not contain a shared layout write');
  const appearance=account.getByTestId('personal-appearance');await appearance.waitFor();assert.equal(await appearance.locator('img:visible').count(),0);assert.equal(await appearance.getByRole('group',{name:'PKR colour mode'}).getByRole('button').count(),3);
  await capture('appearance');
  await nav.getByRole('button',{name:role==='member'?'My club':'Club settings',exact:true}).click();
  const shared=account.getByTestId('pkr-room-appearance');await shared.locator('button[aria-pressed="true"]').waitFor();
  assert.equal(await account.getByTestId('personal-appearance').count(),0);
  for(const button of await shared.getByRole('group',{name:'Poker room appearance choices'}).getByRole('button').all())assert.equal(await button.isEnabled(),role==='host');
  assert.equal(await account.getByRole('heading',{name:'Host administration',exact:true}).count(),role==='member'?0:1);await capture('club');
  const bell=page.locator('[data-pkr-inbox-slot="'+(width>=801?'desktop':'mobile')+'"] button');await bell.waitFor();
  assert.equal(await page.locator('[data-pkr-v5-owned="inbox-button"]').count(),1);
  const bellBox=await bell.boundingBox(),header=await page.locator(width>=801?'.v5-desktop-topbar':'.v5-mobile-topbar').boundingBox();
  assert(bellBox.x>=header.x&&bellBox.x+bellBox.width<=header.x+header.width&&bellBox.y>=header.y-1&&bellBox.y+bellBox.height<=header.y+header.height+1,'Inbox control must remain inside the real visible header');
  await nav.getByRole('button',{name:'Security & devices',exact:true}).click();await capture('security');await account.getByText('App updates & troubleshooting',{exact:true}).click();await account.getByTestId('app-version-settings').waitFor();await capture('security-advanced');
  await nav.getByRole('button',{name:'Subscription',exact:true}).click();await account.getByRole('heading',{name:'Subscription & entitlement'}).waitFor();await capture('subscription');
  await nav.getByRole('button',{name:'Privacy & support',exact:true}).click();assert(await account.getByRole('link',{name:'Manage account deletion'}).isVisible());await capture('privacy');
  await nav.getByRole('button',{name:'Notifications',exact:true}).click();await account.getByRole('heading',{name:'Notification preferences',exact:true}).waitFor();assert.equal(await account.getByText('Member notification setup',{exact:true}).count(),0);await capture('notification-preferences');
  assert.deepEqual(writes,[],'Reading settings must not change financial, push or account state');assert.deepEqual(settingWrites,[]);
  const alerts=account.locator('.pkr-notification-preferences');await alerts.waitFor();
  const gameSetting=alerts.getByRole('checkbox',{name:'Game schedules, changes and reminders',exact:true});await gameSetting.waitFor();
  losePreferenceReply=true;await gameSetting.click();await alerts.getByText('Saved and verified.',{exact:true}).waitFor();
  assert.equal(await gameSetting.isChecked(),false);assert.equal(settingWrites.length,1);
  await gameSetting.click();await alerts.getByText('Saved and verified.',{exact:true}).waitFor();assert.equal(await gameSetting.isChecked(),true);assert.equal(settingWrites.length,2);
  await alerts.getByLabel('Quiet hours start',{exact:true}).selectOption('21');await alerts.getByLabel('Quiet hours end',{exact:true}).selectOption('7');
  await alerts.getByRole('checkbox',{name:'Enable quiet hours',exact:true}).click();await alerts.getByText('Saved and verified.',{exact:true}).waitFor();assert.equal(savedQuiet.start_hour,21);assert.equal(savedQuiet.end_hour,7);
  await alerts.getByRole('checkbox',{name:'Enable quiet hours',exact:true}).click();await alerts.getByText('Saved and verified.',{exact:true}).waitFor();assert.equal(savedQuiet,null);assert.equal(settingWrites.length,4);
  assert.deepEqual(writes,[],'Setting changes must not touch other records');
  await bell.click();await page.waitForURL('**/account/notifications');
  const inbox=page.locator('[data-pkr-v5-owned="notification-inbox"]');await inbox.getByText('Upcoming game',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-pkr-v5-owned="inbox-button"]').count(),0,'No duplicate inbox controller');
  assert.equal(await inbox.locator('.notification-row').count(),2);await capture('inbox');
  await inbox.locator('.notification-row').filter({hasText:'Upcoming game'}).getByRole('button',{name:'Mark read'}).click();
  await inbox.getByRole('button',{name:'Unread',exact:true}).click();
  await inbox.getByText('Upcoming game',{exact:true}).waitFor({state:'hidden'});assert.equal(await inbox.locator('.notification-row').count(),1);
  await inbox.locator('.notification-row').getByRole('button',{name:'Archive alert'}).click();
  await inbox.getByRole('button',{name:'To action',exact:true}).click();await inbox.getByText('Settlement records',{exact:true}).waitFor({state:'hidden'});
  assert.deepEqual(writes,[{id:'synthetic-game-alert',action:'read'},{id:'synthetic-payment-alert',action:'actioned'}]);
  await inbox.getByRole('button',{name:'Notification preferences',exact:true}).click();await page.waitForURL('**/account#settings-notifications');await account.getByRole('heading',{name:'Notification preferences',exact:true}).waitFor();
  if((role==='host'&&engine==='chromium'&&width===320)||(role==='member'&&engine==='webkit')){
   // Complete the original notification journey and drain every outstanding
   // synthetic request before replacing its document. The separate privacy
   // page keeps the same authorised role, fixture, storage and error log.
   await drainFixtureRequests(page);assert.deepEqual(errors,[]);
   await page.close();page=await freshPage();
   await page.goto(BASE+'/account/deletion',{waitUntil:'domcontentloaded'});await verifyFixtureClock();const privacy=page.getByTestId('account-deletion');
   await privacy.getByText('Saved deletion status unavailable. Refresh before submitting a request.',{exact:true}).waitFor();
   assert.equal(await privacy.getByRole('button',{name:'Request account deletion',exact:true}).count(),0);assert.equal(await privacy.getByText('No deletion request is currently recorded.',{exact:true}).count(),0);assert.equal(deletionWrites,0);
   deletionUnavailable=false;await privacy.getByRole('button',{name:'Refresh status',exact:true}).click();
   await privacy.getByText('No deletion request is currently recorded.',{exact:true}).waitFor();const submit=privacy.getByRole('button',{name:'Request account deletion',exact:true});assert(await submit.isDisabled());
   await privacy.getByRole('checkbox').focus();await page.keyboard.press('Space');assert(await submit.isEnabled());
   await page.setViewportSize({width:320,height:350});await submit.click();
   await privacy.getByText('Deletion request recorded. This is not confirmation of completed deletion.',{exact:true}).waitFor();await privacy.getByText('Current request: requested',{exact:true}).waitFor();
   assert.equal(deletionWrites,1);assert.equal(await submit.count(),0);assert(await privacy.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
   await privacy.getByRole('button',{name:'Refresh status',exact:true}).click();await privacy.getByText('Current request: requested',{exact:true}).waitFor();assert.equal(deletionWrites,1);await capture('deletion-verified-synthetic');await drainFixtureRequests(page);
  }
  assert.deepEqual(errors,[]);console.log('PASS '+label+' account sections, header inbox, real fixture receipts and private settings routes');
 }catch(e){await page.screenshot({path:out+'/'+label+'-failed.png',fullPage:true}).catch(()=>{});throw e}
 finally{await ctx.close()}
}
(async()=>{const fail=[];for(const [name,engine,cases] of [['chromium',chromium,[['host','dark',1440],['member','light',390],['cohost','light',820],['host','dark',320]]],['webkit',webkit,[['host','light',390],['member','dark',320],['cohost','dark',1440]]]]){const browser=await engine.launch({headless:true});try{for(const [role,theme,width] of cases){try{await scenario(browser,role,theme,width,name)}catch(e){fail.push(name+'-'+role+'-'+theme+'-'+width+': '+e.message)}}}finally{await browser.close()}}if(fail.length)throw Error(fail.join('\n'))})().catch(e=>{console.error(e);process.exitCode=1});
