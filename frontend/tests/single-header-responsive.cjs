'use strict';
// Browser-only visual regression for the single responsive PKR header.
// All user, room, games and payment data is fictional and Worker API calls
// are intercepted: this script never contacts production or staging D1.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const BASE='http://127.0.0.1:3000';
const API='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const output=path.resolve(__dirname,'../../artifacts/single-header-responsive');
fs.mkdirSync(output,{recursive:true});
const now=Math.floor(Date.now()/1000);
const room={id:'synthetic-room',name:'Friday Night Poker With A Very Long Club Name',
  description:'Private synthetic club',status:'active',role:'member',host_id:'synthetic-host',
  member_count:5,game_count:1,buy_in:2500,created_at:now-90000};
const game={id:'synthetic-game',event_id:room.id,status:'scheduled',seats:9,
  scheduled_at:now+86400,location:'Fictional club',notes:'',
  created_at:now-86400,player_count:5,results_token:null,live_token:null};
const user={id:'synthetic-member',name:'Example Player',email:'player@example.invalid',
  avatar_url:null,plan:'lifetime',is_active:true,trial_active:false,trial_days_left:0,
  free_game_available:false,free_game_in_progress:false};
// Only the extended installed case needs a scrollable records dialog. These
// balanced, fictional games exercise the real record loader without API writes.
const completed=Array.from({length:12},(_,index)=>({...game,id:'synthetic-finished-'+index,
  status:'settled',scheduled_at:now-(index+1)*86400,buy_in:2500,player_count:1}));
const leaders=[{user_id:user.id,display_name:user.name,games_played:completed.length,
  games_won:0,total_net:0,biggest_win:0,biggest_loss:0,last_played:completed[0].scheduled_at}];
// Versioned read-only synthetic report from the existing saved-game fixtures.
function reportFixture(roomId,details,url){
 const games=[...details].sort((a,b)=>a.scheduled_at-b.scheduled_at||(a.id<b.id?-1:a.id>b.id?1:0));
 const version=require('node:crypto').createHash('sha256').update(JSON.stringify(games)).digest('hex');
 const offset=Number(url.searchParams.get('offset')),requested=url.searchParams.get('version');
 if(!url.searchParams.has('offset')||!Number.isSafeInteger(offset)||offset<0||offset>games.length||offset>0&&offset===games.length||requested!==null&&requested!==version)throw Error('Invalid synthetic reporting page request');
 return {event_id:roomId,version,total_games:games.length,offset,next_offset:offset+50<games.length?offset+50:null,games:games.slice(offset,offset+50)};
}
const fixtures=(u,method,withRecords=false)=>{
 const p=u.pathname;
 if(method==='OPTIONS')return {};
 if(method==='POST'&&p==='/auth/device-session/start')return {refresh_token:'a'.repeat(64),expires_in:3888000};
 if(method!=='GET')return {error:'Unexpected synthetic API mutation: '+method+' '+p};
 // Real public capability contract, followed by the two authenticated empty lists.
 if(p==='/invitations/v1/capabilities')return {enabled:true};
 if(p==='/invitations/v1/my-games')return {viewer_id:user.id,games:[]};
 if(p==='/invitations/v1/my-invitations')return {viewer_id:user.id,complete:true,items:[]};
 if(p==='/invitations/v1/clubs/'+room.id+'/home-attendance')return {event_id:room.id,viewer_id:user.id,role:room.role,checked_at:now,complete:true,games:[{
  id:game.id,event_id:room.id,scheduled_at:game.scheduled_at,status:'scheduled',seats:game.seats,available:game.seats-1,
  choices:[{value:'19:00',label:'19:00',status:'yes'},{value:'not-coming',label:'Not coming',status:'no'}],
  answer:null,registered:true,assigned_seat:1,waitlist:null,deadline_at:null,deadline_closed:false,
  attendance:{confirmed:0,unanswered:room.member_count,declined:0,tentative:0,waitlisted:0,total:room.member_count,reserved_seats:1,unlinked:0}
 }]};
 if(p==='/notifications')return {available:false,items:[],unread:0};
 if(p==='/notifications/preferences')return {available:false,preferences:[]};
 if(p==='/notifications/quiet-hours')return {available:false,quiet:null};
 if(p==='/auth/me')return user;
 if(p==='/events')return [room];
 if(p==='/events/'+room.id)return {...room,members:[]};
 if(p==='/events/'+room.id+'/dashboard-layout')return {event_id:room.id,layout:'command',updated_at:null};
 if(p==='/events/'+room.id+'/games')return withRecords?[game,...completed]:[game];
 if(p==='/events/'+room.id+'/leaderboard')return withRecords?leaders:[];
 if(p==='/events/'+room.id+'/history')return withRecords?completed:[];
 if(p==='/events/'+room.id+'/reporting-page')return reportFixture(room.id,withRecords?completed.map(saved=>({...saved,players:[{game_id:saved.id,user_id:user.id,display_name:user.name,buy_ins:1,buy_in_total:2500,cashout:2500,net:0,seat_number:1}]})):[],u);
 if(p==='/events/'+room.id+'/settlement-ledger')return {games:[],transfers:[]};
 if(p==='/events/'+room.id+'/profiles')return {profiles:[]};
 if(p==='/events/'+room.id+'/players')return [];
 if(p==='/games/'+game.id)return {...game,players:[{game_id:game.id,user_id:user.id,display_name:user.name,seat:1,buy_in:0,cash_out:0}],rsvps:[],transfers:[]};
 if(p==='/games/'+game.id+'/rsvp-board')return {game,event:room,players:[],guests:[],options:['19:00']};
 const saved=withRecords&&completed.find(item=>p==='/games/'+item.id);
 if(saved)return {...saved,players:[{game_id:saved.id,user_id:user.id,display_name:user.name,
   buy_ins:1,buy_in_total:2500,cashout:2500,net:0,seat_number:1}],rsvps:[],transfers:[]};
 if(p==='/push/vapid-key')return {key:'synthetic-only'};
 return {error:'Unexpected synthetic API: '+method+' '+p};
};
const sizes=[
 {name:'small-phone',width:320,height:700},
 {name:'regular-phone',width:360,height:780},
 {name:'iphone',width:390,height:844},
 {name:'iphone-safe-area',width:390,height:844,safeTop:59,safeBottom:34},
 {name:'large-phone',width:430,height:932},
 {name:'phone-landscape',width:844,height:390},
 {name:'tablet',width:768,height:1024},
 {name:'tablet-landscape',width:1024,height:768},
 {name:'mobile-boundary',width:800,height:900},
 {name:'desktop-boundary',width:801,height:900},
 {name:'desktop-small',width:1100,height:800},
 {name:'desktop-large',width:1600,height:900},
 {name:'desktop',width:1440,height:900},
];
const installedSizes=[
 {name:'installed-iphone-dark',width:390,height:844,installed:true},
 {name:'installed-iphone-dark-safe-area',width:390,height:844,installed:true,safeTop:59,safeBottom:34},
 {name:'installed-iphone-native-viewport',width:430,height:873,screen:{width:430,height:932},
   installed:true,safeTop:0,safeBottom:34,containedScenario:true},
];
async function setSafeArea(page,size){
 if(size.safeTop!==undefined||size.safeBottom!==undefined)
  await page.addStyleTag({content:'html.pkr-game-night{--pkr-safe-area-top:'+(size.safeTop||0)+'px!important;--pkr-safe-area-bottom:'+(size.safeBottom||0)+'px!important}'});
}
async function stationaryRoot(page,label){
 const state=await page.evaluate(()=>{
  const root=document.documentElement,body=document.body,bounds=body.getBoundingClientRect();
  return {active:root.classList.contains('pkr-contained-scroll'),window:scrollY,
   document:document.scrollingElement?.scrollTop,root:root.scrollTop,body:body.scrollTop,
   position:getComputedStyle(body).position,overflow:getComputedStyle(body).overflowY,
   rootOverflow:getComputedStyle(root).overflowY,
   top:bounds.top,bottom:bounds.bottom,height:innerHeight,rootHeight:root.scrollHeight,
   rootClient:root.clientHeight,bodyHeight:body.clientHeight,bodyContent:body.scrollHeight};
 });
 assert(state.active,label+': installed primary pages must use contained scrolling');
 assert.equal(state.window,0,label+': window must never scroll behind native status chrome');
 assert.equal(state.document,0,label+': the document scroller must stay stationary');
 assert.equal(state.root,0,label+': the root must stay stationary');
 assert.equal(state.position,'fixed',label+': body must be a separate viewport scroller');
 assert(['hidden','clip'].includes(state.rootOverflow),label+': the document viewport must clip its contents');
 assert(Math.abs(state.top)<=1&&Math.abs(state.bottom-state.height)<=1,
  label+': scrolling content must be clipped to the CSS viewport: '+JSON.stringify(state));
 assert(state.rootHeight<=state.rootClient+1,label+': body content must not make the root scrollable: '+JSON.stringify(state));
 return state;
}
async function bodyScroll(page,amount=480,useWheel=true){
 const before=await page.evaluate(()=>document.body.scrollTop),viewport=page.viewportSize();
 // The page gutter avoids accidentally scrolling a nested RSVP panel.
 await page.mouse.move(8,viewport.height/2);
 if(useWheel)await page.mouse.wheel(0,amount);
 else{
  // Playwright mobile WebKit does not implement wheel input. Keep its mobile
  // layout checks and exercise the native body scroll API; Chromium below
  // separately exercises real wheel input at the same installed dimensions.
  await page.mouse.click(8,viewport.height/2);
  await page.evaluate(top=>document.body.scrollBy({top,behavior:'instant'}),amount);
 }
 await page.waitForFunction(value=>document.body.scrollTop>value+40,before,{timeout:5000});
 return stationaryRoot(page,useWheel?'After real wheel input':'After native body scrolling');
}
async function unobscuredAction(locator,label){
 const placement=await locator.evaluate(element=>{
  const r=element.getBoundingClientRect(),header=document.querySelector('.pkr-primary-mobile-utility').getBoundingClientRect();
  const footer=document.querySelector('.pkr-primary-bottom-nav').getBoundingClientRect();
  return {top:r.top,bottom:r.bottom,headerBottom:header.bottom,footerTop:footer.top,
   hit:element.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))};
 });
 assert(placement.top>=placement.headerBottom-1&&placement.bottom<=placement.footerTop+1&&placement.hit,
  label+' must be reachable between the fixed header and footer: '+JSON.stringify(placement));
}
async function installedNavigation(page,size,returnOffset,engineName){
 const useWheel=engineName!=='webkit';
 // Native scrolling into view must expose the final Account action without
 // signing the fictional user out or moving the document behind the status bar.
 const signOut=page.getByRole('button',{name:'Sign out',exact:true});
 await signOut.scrollIntoViewIfNeeded();await signOut.click({trial:true});
 await unobscuredAction(signOut,'The last Account action');
 const accountOffset=(await stationaryRoot(page,'Account bottom')).body;
 assert(accountOffset>100);
 await page.screenshot({path:path.join(output,engineName+'-'+size.name+'-account-bottom.png')});

 // A refresh recreates the controller. Both this entry and the page left before
 // it must retain their positions, including the simulated native safe area.
 await page.addInitScript(({top,bottom})=>{
  document.addEventListener('DOMContentLoaded',()=>{
   document.documentElement.style.setProperty('--pkr-safe-area-top',top+'px','important');
   document.documentElement.style.setProperty('--pkr-safe-area-bottom',bottom+'px','important');
  },{once:true});
 },{top:size.safeTop||0,bottom:size.safeBottom||0});
 await page.waitForLoadState('networkidle',{timeout:10000});
 await page.reload({waitUntil:'networkidle'});
 await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor();
 // Refresh can alter the Account page height. The saved last-action
 // position may clamp to the new bottom: it must still be fully accessible.
 await page.waitForFunction(offset=>{
  if(!document.documentElement.classList.contains('pkr-contained-scroll'))return false;
  const body=document.body,top=body.scrollTop;
  // Chromium can reflow its installed viewport by a few pixels on reload.
  // Exact equality is not the contract; the final action must also be unobscured.
  if(Math.abs(top-offset)<=24)return true;
  const maxTop=Math.max(0,body.scrollHeight-body.clientHeight);
  const button=Array.from(document.querySelectorAll('button')).find(el=>el.textContent?.trim()==='Sign out');
  const header=document.querySelector('.pkr-primary-mobile-utility');
  const footer=document.querySelector('.pkr-primary-bottom-nav');
  if(!button||!header||!footer)return false;
  const r=button.getBoundingClientRect(),h=header.getBoundingClientRect(),f=footer.getBoundingClientRect();
  return offset>=maxTop-160&&top>=maxTop-32&&r.top>=h.bottom-1&&r.bottom<=f.top+1;
 },accountOffset,{timeout:8000});
 await unobscuredAction(signOut,'The restored last Account action');
 await stationaryRoot(page,'Account refresh restoration');
 // Account tabs intentionally create history entries. Traverse one actual
 // URL change at a time; a second Go Back before the first SPA popstate
 // has committed can skip Dashboard and leave the application's origin.
 for(let entry=0;entry<6&&new URL(page.url()).pathname==='/account';entry++){
  const previous=page.url();
  await Promise.all([page.waitForURL(url=>url.href!==previous,{waitUntil:'domcontentloaded'}),page.evaluate(()=>history.back())]);
  const next=new URL(page.url());
  assert.equal(next.origin,BASE,'Back must not skip the originating app');
  assert(['/account','/dashboard'].includes(next.pathname),'Unexpected back destination '+next.href);
  if(next.pathname==='/account'){
   const area=(next.hash.slice(1)||'settings-my-profile').replace(/^settings-/,'settings-panel-');
   await page.waitForFunction(id=>{const active=document.querySelector('nav[aria-label="Account sections"] [aria-current="page"]');const panel=document.getElementById(id);return active?.getAttribute('aria-controls')===id&&!!panel&&!panel.hidden},area);
  }
 }
 await page.waitForURL(url=>url.pathname==='/dashboard');
 await page.getByTestId('player-dashboard').waitFor();
 await page.waitForLoadState('networkidle',{timeout:10000});
 await page.waitForFunction(offset=>Math.abs(document.body.scrollTop-offset)<=3,returnOffset,{timeout:8000});
 await stationaryRoot(page,'Back restoration');
 await page.locator('.pkr-primary-mobile-utility .pkr-primary-account').click();
 await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor();
 await page.waitForLoadState('networkidle',{timeout:10000});
 await page.waitForFunction(()=>document.body.scrollTop<=1);
 await page.getByTestId('account-redesign').getByRole('button',{name:'View poker clubs',exact:true}).click();
 await page.waitForURL(url=>url.pathname==='/dashboard'&&url.searchParams.get('home')==='full'&&url.hash==='#pkr-rooms');
 await page.getByTestId('player-dashboard').waitFor();
 await page.waitForLoadState('networkidle',{timeout:10000});
 await page.waitForFunction(()=>{
  const anchor=document.getElementById('pkr-rooms'),header=document.querySelector('.pkr-primary-mobile-utility');
  const footer=document.querySelector('.pkr-primary-bottom-nav');if(!anchor||!header||!footer)return false;
  const a=anchor.getBoundingClientRect();return location.hash==='#pkr-rooms'&&
   a.top>=header.getBoundingClientRect().bottom-1&&a.top<footer.getBoundingClientRect().top;
 },null,{timeout:8000});
 assert((await stationaryRoot(page,'Poker rooms hash anchor')).body>0);
 await page.screenshot({path:path.join(output,engineName+'-'+size.name+'-rooms-anchor.png')});

 const trigger=page.getByRole('button',{name:'View underlying records: My game history',exact:true});
 await trigger.scrollIntoViewIfNeeded();await trigger.click({trial:true});await trigger.focus();
 await unobscuredAction(trigger,'The originating records metric');
 const beforeModal=await stationaryRoot(page,'Before records dialog');
 await trigger.click();
 const dialog=page.getByRole('dialog',{name:'My game history',exact:true});
 await dialog.locator('.pkr-record-body[aria-busy="false"]').waitFor();
 assert.equal(await dialog.locator('.pkr-record-row').count(),completed.length);
 assert.equal(await dialog.locator('.pkr-record-error').count(),0);
 assert(await dialog.evaluate(element=>element.matches(':modal')&&element.contains(document.activeElement)),
  'Records must enter the native top layer and own keyboard focus');
 assert.equal((await stationaryRoot(page,'Records dialog open')).overflow,'hidden',
  'Opening a dialog must lock the body even in contained-scroll mode');
 const scrollBody=dialog.locator('.pkr-record-body'),bounds=await scrollBody.boundingBox();
 await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
 if(useWheel)await page.mouse.wheel(0,700);
 else await scrollBody.evaluate(element=>element.scrollBy({top:700,behavior:'instant'}));
 await page.waitForFunction(()=>document.querySelector('.pkr-record-body').scrollTop>0);
 assert.equal((await stationaryRoot(page,'Scrolling inside records')).body,beforeModal.body,
  'Scrolling records must not move the underlying page');
 await page.keyboard.press('Tab');
 assert(await dialog.evaluate(element=>element.contains(document.activeElement)),
  'Keyboard focus must stay inside the modal');
 await page.screenshot({path:path.join(output,engineName+'-'+size.name+'-records-modal.png')});
 await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
 assert(await trigger.evaluate(element=>document.activeElement===element),'Closing records must restore focus to the originating metric');
 const afterModal=await stationaryRoot(page,'After records close');
 assert.equal(afterModal.body,beforeModal.body,'Closing records must preserve the page position');
 assert(['auto','scroll'].includes(afterModal.overflow),'Dialog close must release body scrolling');

 // Desktop receives the exact body offset. Returning to the mobile layout
 // must retain the focused control in view without resetting to the page top.
 await page.evaluate(()=>document.body.scrollTo({top:240,behavior:'instant'}));
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const beforeBreakpoint=await stationaryRoot(page,'Before desktop breakpoint');
 await page.setViewportSize({width:1440,height:900});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('pkr-contained-scroll')&&Math.abs(scrollY-240)<=3);
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.body).position),'fixed');
 const desktopBreakpoint=await page.evaluate(()=>({window:scrollY,body:document.body.scrollTop}));
 await page.setViewportSize({width:size.width,height:size.height});
 await page.waitForFunction(()=>document.documentElement.classList.contains('pkr-contained-scroll'));
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const afterBreakpoint=await stationaryRoot(page,'Returning to installed mobile width');
 console.log('INSTALLED_BREAKPOINT '+JSON.stringify({engine:engineName,size:size.name,
  before:{window:beforeBreakpoint.window,body:beforeBreakpoint.body},desktop:desktopBreakpoint,
  after:{window:afterBreakpoint.window,body:afterBreakpoint.body}}));
 assert(afterBreakpoint.body>0,'Returning to installed mobile width must not reset the page to the top');
 assert(await trigger.evaluate(element=>document.activeElement===element),
  'Returning to installed mobile width must preserve focus on the originating metric');
 await unobscuredAction(trigger,'The focused metric after returning to installed mobile width');

 // Payment filters replace the query on every keystroke; this must neither
 // reset the body nor leave Next's search-parameter hooks behind the URL.
 await page.locator('.pkr-primary-bottom-nav').getByRole('button',{name:'Payments',exact:true}).click();
 const paymentSearch=page.getByPlaceholder('Search a player', {exact:true});
 await paymentSearch.waitFor();
 await page.waitForLoadState('networkidle',{timeout:10000});
 await bodyScroll(page,160,useWheel);
 await paymentSearch.click();
 const paymentOffset=(await stationaryRoot(page,'Before payment search')).body;
 assert(paymentOffset>40,'The payment search regression must begin below the page top');
 await paymentSearch.pressSequentially('Example',{delay:60});
 await page.waitForFunction(()=>new URLSearchParams(location.search).get('paymentSearch')==='Example');
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await paymentSearch.inputValue(),'Example','Payment query hooks must update while typing');
 assert(await paymentSearch.evaluate(element=>element===document.activeElement),'Typing must retain input focus');
 assert(Math.abs((await stationaryRoot(page,'After payment search')).body-paymentOffset)<=2,
  'Updating a payment query must preserve the current page position');

 // These links explicitly opt out of route scroll resets. Keep the clicked
 // link inside the padded scrollport so native focus need not move it first.
 for(const label of ['History','Outstanding']){
  await page.evaluate(()=>document.body.scrollTo({top:0,behavior:'instant'}));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const section=page.getByRole('navigation',{name:'Payment sections'}).getByRole('button',{name:label,exact:true});
  const target=await section.evaluate(element=>{
   const r=element.getBoundingClientRect(),body=document.body;
   const footer=document.querySelector('.pkr-primary-bottom-nav').getBoundingClientRect();
   const minimum=Math.max(3,Math.ceil(r.bottom-footer.top+12));
   const maximum=Math.floor(r.top-parseFloat(getComputedStyle(body).scrollPaddingTop)-2);
   return Math.min(maximum,Math.max(12,minimum),body.scrollHeight-body.clientHeight);
  });
  assert(target>=3,'The section link needs a measurable non-zero offset inside the padded scrollport');
  await page.evaluate(top=>document.body.scrollTo({top,behavior:'instant'}),target);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert(await section.evaluate(element=>element.getBoundingClientRect().top>=
   parseFloat(getComputedStyle(document.body).scrollPaddingTop)+2),
   'The clicked section link must stay inside the padded scrollport before navigation');
  await unobscuredAction(section,'The '+label+' section link');
  assert(Math.abs((await stationaryRoot(page,'Before payment '+label+' navigation')).body-target)<=1,
   'The section-link test must begin at its measured non-zero offset');
  await section.click();
  const sectionName=label==='History'?'history':'outstanding';
  await page.waitForURL(url=>url.searchParams.get('paymentSection')===sectionName);
  await page.locator('.pkr-gn-payment-workspace[data-payment-section="'+sectionName+'"]').waitFor();
  await page.locator('.pkr-payment-hub .hub-records').waitFor();
  await page.locator('.pkr-payment-hub .hub-metrics[aria-busy="false"]').waitFor();
  await page.waitForLoadState('networkidle',{timeout:10000});
  assert(Math.abs((await stationaryRoot(page,'Payment '+label+' navigation')).body-target)<=1,
   'Payment section links with scroll=false must preserve the current offset');
 }
 // Return through the actual app control after the query-driven payment flows.
 await page.locator('.pkr-primary-bottom-nav').getByRole('button',{name:'Home',exact:true}).click();
 await page.getByTestId('player-dashboard').waitFor();
 await page.waitForLoadState('networkidle',{timeout:10000});
 await page.waitForFunction(()=>document.body.scrollTop<=1);
 await stationaryRoot(page,'Home after payment navigation');
}
async function check(engine,size){
 const browser=await engine.launch({headless:true});
 let page=null;
 try{
  const context=await browser.newContext({
    viewport:{width:size.width,height:size.height},deviceScaleFactor:1,
    ...(size.screen?{screen:size.screen}:{}),
    serviceWorkers:'block',
    ...(size.installed?{colorScheme:'dark'}:{}),
    isMobile:(engine===webkit||size.installed)&&size.width<=430,
    hasTouch:(engine===webkit||size.installed)&&size.width<=430
  });
  await context.addInitScript(({installed})=>{
    localStorage.setItem('pkr_token','synthetic-only-session');
     // Even a saved old Classic preference must render the approved canonical PKR brand.
     localStorage.setItem('pkr_personal_visual_style_v1','standard');
    if(installed)Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
  },{installed:!!size.installed});
  page=await context.newPage();
  page.setDefaultTimeout(22000);
  const problems=[];
  page.on('pageerror',error=>problems.push('JS: '+error.message));
  await page.route('**/*.workers.dev/**',async route=>{
   const url=new URL(route.request().url()),method=route.request().method();
   if(url.origin!==API){problems.push('Unexpected Worker origin');await route.abort();return;}
   const data=fixtures(url,method,!!size.containedScenario),bad=!!data.error;
   if(bad)problems.push(data.error);
   await route.fulfill({status:bad?404:200,contentType:'application/json',
     headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true',
       'access-control-allow-headers':'Content-Type,Authorization',
       'access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS'},
     body:JSON.stringify(data)});
  });
  await page.goto(BASE+'/dashboard',{waitUntil:'domcontentloaded'});
  await page.getByTestId('player-dashboard').waitFor({state:'visible'});
  await setSafeArea(page,size);
  await page.getByTestId('private-club-player-home').locator('[data-pkr-workspace-feature]').waitFor({state:'visible'});
  const actions=page.getByTestId('private-club-player-home').getByRole('region',{name:'Needs your attention',exact:true});
  await actions.waitFor({state:'visible'});
  // The region renders before the scheduled-game request resolves. Require
  // the actual saved-game RSVP shortcut, not the temporary "Upcoming games".
  const paymentsShortcut=actions.getByRole('button',{name:/My payments/});
  const rsvpShortcut=actions.getByRole('button',{name:/Upcoming game RSVP/});
  await paymentsShortcut.waitFor({state:'visible'});
  await rsvpShortcut.waitFor({state:'visible'});
  assert.equal(await paymentsShortcut.count(),1,'Exactly one actual player payment shortcut');
  assert.equal(await rsvpShortcut.count(),1,'Exactly one actual player RSVP shortcut');
  assert(await paymentsShortcut.isVisible(),'Actual player payment shortcut');
  assert(await rsvpShortcut.isVisible(),'Actual player RSVP shortcut');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.locator('meta[name=apple-mobile-web-app-status-bar-style]').getAttribute('content'),'black','Installed app must request a dark opaque native status bar');
  if(size.installed){
    await page.waitForFunction(()=>document.documentElement.classList.contains('pkr-installed'));
    const canvas=await page.evaluate(async()=>{
      const root=getComputedStyle(document.documentElement),body=getComputedStyle(document.body);
      const manifestLink=document.querySelector('link[rel="manifest"]');
      const manifest=manifestLink?await fetch(manifestLink.href,{cache:'no-store'}).then(response=>response.json()):null;
      return {standalone:navigator.standalone,dark:matchMedia('(prefers-color-scheme: dark)').matches,
        root:root.backgroundColor,body:body.backgroundColor,rootImage:root.backgroundImage,bodyImage:body.backgroundImage,
        colourScheme:root.colorScheme,metaScheme:document.querySelector('meta[name="color-scheme"]')?.content,
        themeColours:Array.from(document.querySelectorAll('meta[name="theme-color"]')).map(meta=>meta.content.toLowerCase()),manifest};
    });
    assert.equal(canvas.standalone,true,'The installed Safari code path must be exercised');
    assert.equal(canvas.dark,true,'The phone must request dark system appearance');
    assert.equal(canvas.root,'rgb(11, 13, 20)','Approved PKR ink must extend behind native status chrome');
    assert.equal(canvas.body,'rgb(11, 13, 20)','Approved PKR body canvas must be ink');
    assert.equal(canvas.rootImage,'none');assert.equal(canvas.bodyImage,'none');
    assert.equal(canvas.colourScheme,'dark');assert.equal(canvas.metaScheme,'dark');
    assert(canvas.themeColours.length>0&&canvas.themeColours.every(value=>value==='#0b0d14'),'Every native theme-colour hint must match the dark installed status bar');
    assert.equal(canvas.manifest?.background_color?.toLowerCase(),'#0b0d14');
    assert.equal(canvas.manifest?.theme_color?.toLowerCase(),'#0b0d14');
    assert.equal(canvas.manifest?.display,'standalone');
    await page.waitForFunction(()=>document.documentElement.classList.contains('pkr-contained-scroll'));
    await stationaryRoot(page,'Installed initial view');
    if(size.screen)assert.deepEqual(await page.evaluate(()=>({width:screen.width,height:screen.height})),size.screen,
      'The installed fixture must keep native screen height distinct from CSS viewport height');
  }else{
    assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('pkr-contained-scroll')),false,
      'Ordinary browser and desktop pages must keep their existing document scrolling');
  }
  // Mobile WebKit includes its native scrollbar in clientWidth, although fixed
  // CSS boxes and hit testing exclude it. Measure the fixed viewport independently
  // of the header, so a narrow header still fails without sampling browser chrome.
  await page.evaluate(()=>{
    const probe=document.createElement('div');
    probe.id='pkr-browser-viewport-probe';probe.setAttribute('aria-hidden','true');
    probe.style.cssText='position:fixed!important;inset:0 0 auto 0!important;width:auto!important;min-width:0!important;max-width:none!important;height:1px!important;margin:0!important;padding:0!important;border:0!important;visibility:hidden!important;pointer-events:none!important';
    document.documentElement.appendChild(probe);
  });
  const geometry=await page.evaluate(()=>{
    const visible=(element)=>!!element&&getComputedStyle(element).display!=='none'&&
      element.getBoundingClientRect().width>0&&element.getBoundingClientRect().height>0;
    const primary=document.querySelector('.pkr-primary-mobile-utility');
    const sidebar=document.querySelector('.pkr-primary-sidebar');
    const old=document.querySelector('.pkr-dashboard > .nav.pkr-topbar');
    const content=document.querySelector('.pkr-dashboard > .v5-owned-home-frame,.pkr-dashboard > .pkr-content');
    const acc=document.querySelector('.pkr-primary-account');
    const client=document.querySelector('#pkr-browser-viewport-probe').getBoundingClientRect().width;
    const rect=node=>{if(!node)return null;const r=node.getBoundingClientRect();
      return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
    return {width:client,clientWidth:document.documentElement.clientWidth,innerWidth,
      visualWidth:visualViewport?.width,scrollWidth:document.documentElement.scrollWidth,
      primaryVisible:visible(primary),primary:rect(primary),position:primary?getComputedStyle(primary).position:'',
      sidebarVisible:visible(sidebar),oldVisible:visible(old),content:rect(content),
      account:rect(acc),bottomVisible:visible(document.querySelector('.pkr-primary-bottom-nav')),
      footer:rect(document.querySelector('.pkr-primary-bottom-nav')),
      clubText:acc?.getAttribute('aria-label')||'',
    };
  });
  assert(!geometry.oldVisible,'Two dashboard header bars are visible');
  assert(geometry.width>=size.width-3&&geometry.width<=size.width+1,
    'CSS viewport differs from the requested viewport beyond native scrollbar width: '+JSON.stringify(geometry));
  assert(geometry.scrollWidth<=geometry.width+3,'Page overflows horizontally: '+JSON.stringify(geometry));
  await page.screenshot({path:path.join(output,engine.name()+'-'+size.name+'.png'),fullPage:false});
  let returnOffset=0;
  if(size.width<=800){
    assert(geometry.primaryVisible,'Club/Account header not visible');
    assert(!geometry.sidebarVisible,'Desktop sidebar visible on phone/tablet');
    assert(geometry.bottomVisible,'Bottom primary navigation was removed');
    assert.equal(geometry.position,'fixed');
    assert(geometry.primary.left>=-1&&geometry.primary.right<=geometry.width+1,
      'Header extends beyond viewport');
    assert(geometry.primary.left<=1&&geometry.primary.right>=geometry.width-1,
      'Header must span the full app content width: '+JSON.stringify(geometry));
    assert(geometry.primary.top>=-1&&geometry.primary.top<=2,'Header starts outside safe viewport');
    assert(geometry.account.width>=32&&geometry.account.height>=39,'Approved 33px account avatar has its visible 40px action');
    assert(geometry.account.left>=geometry.primary.left&&geometry.account.right<=geometry.primary.right,'Account must remain completely inside the header');
    assert(geometry.content.top>=geometry.primary.bottom-1,
      'Dashboard content starts behind the club header');
    assert(geometry.clubText.includes('Account'),'Account action lost');
    if(size.installed)await bodyScroll(page,480,engine!==webkit);
    else await page.evaluate(()=>window.scrollTo({top:480,behavior:'instant'}));
    await page.waitForTimeout(150);
    const scrolled=await page.locator('.pkr-primary-mobile-utility').boundingBox();
    assert(scrolled&&scrolled.y>=-1&&scrolled.y<=2,'Fixed header moved away from the viewport top');
    assert(scrolled.x>=-1&&scrolled.x+scrolled.width<=size.width+2,'Scrolled header clipped');
    // Use the independently measured CSS viewport for the same exact covered
    // edge points in every engine, excluding only the native scrollbar strip.
    await page.waitForFunction(({safeTop})=>{
      const header=document.querySelector('.pkr-primary-mobile-utility');
      if(!header)return false;
      const r=header.getBoundingClientRect(),width=document.querySelector('#pkr-browser-viewport-probe').getBoundingClientRect().width;
      return [1,Math.max(2,safeTop/2),Math.max(2,safeTop-1),r.bottom-2].every(y=>
        [1,width/2,width-1].every(x=>header.contains(document.elementFromPoint(x,y))));
    },{safeTop:size.safeTop||0},{timeout:3000}).catch(()=>{});
    const masks=await page.evaluate(({safeTop,safeBottom})=>{
      const header=document.querySelector('.pkr-primary-mobile-utility');
      const footer=document.querySelector('.pkr-primary-bottom-nav');
      const s=getComputedStyle(header),f=getComputedStyle(footer),r=header.getBoundingClientRect(),width=document.querySelector('#pkr-browser-viewport-probe').getBoundingClientRect().width;
      const inside=(parent,x,y)=>parent.contains(document.elementFromPoint(x,y));
      const misses=[];
      [1,Math.max(2,safeTop/2),Math.max(2,safeTop-1),r.bottom-2].forEach(y=>
        [1,width/2,width-1].forEach(x=>{
          const hit=document.elementFromPoint(x,y);
          if(!header.contains(hit))misses.push({x,y,hit:hit?hit.tagName+'.'+hit.className:null,
            bounds:hit?hit.getBoundingClientRect().toJSON():null});
        }));
      return {height:r.height,paddingTop:parseFloat(s.paddingTop),accountTop:header.querySelector('.pkr-primary-account').getBoundingClientRect().top,colour:s.backgroundColor,
        image:s.backgroundImage,opacity:s.opacity,blur:s.backdropFilter,
        cap:getComputedStyle(header,'::before').backgroundColor,
        misses,viewport:{width:innerWidth,clientWidth:document.documentElement.clientWidth,fixedWidth:width,height:innerHeight,scrollY,visualTop:visualViewport?.offsetTop,visualLeft:visualViewport?.offsetLeft,scale:visualViewport?.scale},
        fullWidth:r.left<=1&&r.right>=width-1,
        // Check the top inset itself after scrolling real content beneath it.
        topCovered:[1,Math.max(2,safeTop/2),Math.max(2,safeTop-1),r.bottom-2].every(y=>
          [1,width/2,width-1].every(x=>inside(header,x,y))),
        bottomCovered:inside(footer,width/2,innerHeight-2),
        footerColour:f.backgroundColor,footerPadding:parseFloat(f.paddingBottom),footerPosition:f.position,
        footerTop:footer.getBoundingClientRect().top,footerBottom:footer.getBoundingClientRect().bottom};
    },{safeTop:size.safeTop||0,safeBottom:size.safeBottom||0});
    assert(Math.abs(masks.height-(64+(size.safeTop||0)))<=1,'Safe area must be reserved once: '+JSON.stringify(masks));
    assert(masks.paddingTop>=(size.safeTop||0)&&masks.accountTop>=(size.safeTop||0)+8,'Header controls intrude into status bar');
    assert.equal(masks.colour,'rgb(11, 13, 20)','The fixed header must use the approved V5 canvas');
    assert.equal(masks.cap,masks.colour,'Native inset cap must match the approved header');
    assert.equal(masks.image,'none');assert.equal(masks.opacity,'1');assert.equal(masks.blur,'none');
    assert(masks.fullWidth,'Scrolled header must cover the entire app content width: '+JSON.stringify(masks));
    await page.screenshot({path:path.join(output,engine.name()+'-'+size.name+'-scrolled.png'),fullPage:false});
    assert(masks.topCovered,'Scrolled content is exposed in the status-bar inset: '+JSON.stringify(masks));
    assert(masks.bottomCovered,'Scrolled content is exposed beneath bottom navigation');
    assert.equal(masks.footerColour,'rgb(14, 20, 32)','PKR bottom bar must have solid background');
    assert(masks.footerPadding>=(size.safeBottom||0),'Footer lost home-indicator clearance: '+JSON.stringify(masks));
    if(size.installed){
      assert.equal(masks.footerPosition,'fixed','Installed footer must remain fixed while the body scrolls');
      assert(Math.abs(masks.footerTop-geometry.footer.top)<=1&&Math.abs(masks.footerBottom-size.height)<=1,
        'Installed footer moved with scrolling content: '+JSON.stringify(masks));
      await stationaryRoot(page,'After fixed header/footer coverage checks');
    }
    if(size.installed)await page.waitForLoadState('networkidle',{timeout:10000});
    else await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    returnOffset=size.installed?await page.evaluate(()=>document.body.scrollTop):0;
    await page.locator('.pkr-primary-mobile-utility .pkr-primary-account').click();
  }else{
    assert(!geometry.primaryVisible&&geometry.sidebarVisible&&!geometry.bottomVisible,'Exactly one desktop sidebar must be visible');
    const side=await page.locator('.pkr-primary-sidebar').boundingBox();
    assert(side&&geometry.content.left>=side.x+side.width-1,'Desktop content starts under sidebar');
    const expectedSide=size.width>=1600?238:size.width<=1100?190:218;
    assert(Math.abs(side.width-expectedSide)<=2,'Exact reference sidebar width: '+JSON.stringify(side));
    const account=await page.locator('.pkr-primary-sidebar').getByRole('button',{name:'Account and notification settings',exact:true}).boundingBox();
    assert(account&&account.width>=44&&account.height>=44,'Account action too small');
    await page.getByRole('button',{name:'Account and notification settings',exact:true}).click();
  }
  await page.getByRole('heading',{name:'Account & settings',exact:true}).waitFor({state:'visible'});
  if(size.installed){
    await page.waitForLoadState('networkidle',{timeout:10000});
    await page.waitForFunction(()=>document.body.scrollTop<=1);
    await stationaryRoot(page,'Account navigation');
    const headingTop=await page.getByRole('heading',{name:'Account & settings',exact:true}).evaluate(element=>element.getBoundingClientRect().top);
    const headerBottom=await page.locator('.pkr-primary-mobile-utility').evaluate(element=>element.getBoundingClientRect().bottom);
    assert(headingTop>=headerBottom-1,'Account heading must start below the fixed header after navigation');
  }
  await page.getByRole('navigation',{name:'Account sections'}).getByRole('button',{name:'Security & devices',exact:true}).click();
  await page.getByRole('button',{name:'Sign out',exact:true}).waitFor({state:'visible'});
  // Ensure this is the mocked signed-in account, not a stale PWA/API response.
  assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_token')),
    'synthetic-only-session','The account navigation lost its approved session');
  await page.getByRole('navigation',{name:'Account sections'}).getByRole('button',{name:'Subscription',exact:true}).click();
  await page.getByText('Lifetime host access',{exact:true}).waitFor({state:'visible'});
  await page.getByRole('navigation',{name:'Account sections'}).getByRole('button',{name:'Security & devices',exact:true}).click();
  if(size.containedScenario)await installedNavigation(page,size,returnOffset,engine.name());
  assert.deepEqual(problems,[]);
  console.log('PASS '+engine.name()+' '+size.name+' single header, account access and overflow'+
   (size.installed?', stationary root and contained body scrolling':'')+
   (size.containedScenario?', hash/back restoration, last action, dialog focus/lock and resize migration':''));
  await context.close();
 }catch(error){
  if(page&&!page.isClosed()){
   const details=await page.evaluate(()=>({url:location.href,classes:document.documentElement.className,
    window:scrollY,root:document.documentElement.scrollTop,body:document.body.scrollTop,
    rootHeight:document.documentElement.scrollHeight,bodyHeight:document.body.scrollHeight,
    bodyBounds:document.body.getBoundingClientRect().toJSON(),
    activeElement:document.activeElement?.outerHTML.slice(0,300)})).catch(()=>null);
   console.error(engine.name()+' '+size.name+' failure geometry: '+JSON.stringify(details));
   await page.screenshot({path:path.join(output,engine.name()+'-'+size.name+'-failure.png'),fullPage:false}).catch(()=>{});
  }
  throw error;
 }finally{await browser.close();}
}
if(require.main===module)(async()=>{
  const failures=[];
  const run=async(engine,size)=>{try{await check(engine,size);}catch(error){
    const message=engine.name()+' '+size.name+': '+error.stack;
    failures.push(message);console.error(message);
  }};
  for(const size of sizes)await run(chromium,size);
  for(const size of sizes.filter(s=>['small-phone','iphone','iphone-safe-area','phone-landscape','tablet','desktop'].includes(s.name)))
    await run(webkit,size);
  for(const size of installedSizes)await run(webkit,size);
  await run(chromium,{...installedSizes[2],name:'installed-mobile-wheel-native-viewport'});
  assert.deepEqual(failures,[],'Every responsive header must cover its scrolling content');
})().catch(error=>{console.error(error);process.exitCode=1;});

module.exports={fixtures,room,game,user};
