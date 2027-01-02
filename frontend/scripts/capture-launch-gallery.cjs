'use strict';
// Capture the real compiled PKR app. All accounts, games and payments are fictional.
const assert=require('node:assert/strict');
const {reviewAndSaveLayout}=require('../tests/shared-layout-browser-journey.cjs');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const sharp=require('sharp');
const {createHash}=require('node:crypto');
const data=require('./launch-fixture.cjs');
const {BASE,API,FIXED_TIME,room,user,upcoming,liveGame,denseGame,handGame,settled,transfersFor,createFixture,initialStorage}=data;
const OUTPUT=path.resolve(__dirname,'../../artifacts/launch-gallery');
const PUBLIC=path.resolve(__dirname,'../public/demo/launch-20261127');
const mode=process.argv[2]||'app';
fs.mkdirSync(OUTPUT,{recursive:true});
fs.mkdirSync(PUBLIC,{recursive:true});
const manifest={schema:1,sourceCommit:process.env.GITHUB_SHA||'unpublished',fixtureDate:FIXED_TIME,sampleData:true,
 description:'Actual PKR screens, rendered from the application with fictional River City Poker records. No production data or device status bars are simulated.',screens:[],boards:[],checks:[],errors:[]};
const sizes={mobile:{width:430,height:873,dpr:2,installed:true},desktop:{width:1440,height:900,dpr:1,installed:false},tablet:{width:1024,height:1366,dpr:1,installed:true}};
const BLOCKED_NOTIFICATION_GUIDANCE='Notifications are blockedOpen your device’s notification settings and allow alerts for PKR (or the browser where applicable). Return here after changing the permission.';
const html=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function contextFor(browser,size,{signedIn=true,role='host'}={}){
 const fixture=createFixture();fixture.state.role=role;
 const context=await browser.newContext({viewport:{width:size.width,height:size.height},deviceScaleFactor:size.dpr,
  isMobile:size.installed,hasTouch:size.installed,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU',timezoneId:'Australia/Brisbane'});
 // Keep the browser's genuine permission state; no push subscription is created.
 await context.addInitScript(({storage,installed,signedIn})=>{
  if(signedIn)Object.entries(storage).forEach(([key,value])=>localStorage.setItem(key,value));
  if(installed)Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
 },{storage:initialStorage,installed:size.installed,signedIn});
 const errors=[];
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===BASE)return route.continue();
  if(url.origin===API){
   try{
    let status=200,body;
    if(fixture.state.roleSurfaces&&request.method()==='GET'&&fixture.state.rejectedPath===url.pathname){status=403;body={error:'Group membership required'};}
    else if(fixture.state.roleSurfaces&&request.method()==='GET'&&fixture.state.unavailablePath===url.pathname){status=503;body={error:'Temporary fictional outage'};}
    else if(fixture.state.roleSurfaces&&url.pathname==='/events/invite/launch-invite'){status=401;body={error:'Unauthorized'};}
    else if(fixture.state.roleSurfaces&&url.pathname==='/phone-invites/launch-phone-invite'){body={event_name:room.name,masked_phone:'04•• ••• 000',role:'member',expires_at:Date.parse(FIXED_TIME)/1000+86400,approval_required:true,delivery:'manual_whatsapp'};}
    else {
     body=fixture.resolve(url,request.method(),request.postData());
     if(body?.code==='INVITATIONS_NOT_READY')status=503;
     if(fixture.state.roleSurfaces&&request.method()==='GET'&&url.pathname==='/games/'+liveGame.id){
      body={...body,players:body.players.map((p,i)=>i===0?{...p,buy_ins:6,buy_in_total:17500,cashout:20000,net:null}:i===1?{...p,cashout:0,net:null}:p)};
     }
    }
    return route.fulfill({status,contentType:'application/json',body:JSON.stringify(body),headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'}});
   }catch(error){errors.push(error.message);return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:'Unavailable fictional fixture'})});}
  }
  // Never contact live Workers, analytics, external avatars, login or payment providers.
  if(url.hostname.includes('workers.dev')||url.hostname==='mypkr.app')errors.push('Live request prevented: '+url.origin+url.pathname);
  return route.abort();
 });
 const page=await context.newPage();page.setDefaultTimeout(18000);
 await page.clock.setFixedTime(new Date(FIXED_TIME));
 page.on('pageerror',error=>errors.push(error.message));
 return {context,page,fixture,errors};
}
async function settle(page){
 await page.waitForLoadState('networkidle',{timeout:15000});
 await page.evaluate(async()=>{
  await document.fonts.ready;
  await Promise.all(Array.from(document.images,img=>{img.loading='eager';return img.decode().catch(()=>{});}));
 });
 await page.waitForTimeout(200);
}
async function top(page){await page.evaluate(()=>{document.body.scrollTop=0;window.scrollTo(0,0);});await page.waitForTimeout(200);}
async function focusSection(page,selector){
 const target=page.locator(selector).first();await target.waitFor({state:'visible'});
 await target.evaluate(element=>element.scrollIntoView({block:'start',behavior:'instant'}));
 await page.waitForTimeout(220);
}
async function snapshot(page,id,title,category,size,{fullPage=false,sourceRoute,allowedAlerts=[]}={}){
 await settle(page);
 const checks=await page.evaluate(()=>{
  const header=document.querySelector('.pkr-primary-mobile-utility');
  const rect=header?.getBoundingClientRect(),style=header?getComputedStyle(header):null;
  const hit=document.elementFromPoint(Math.floor(innerWidth/2),Math.min(innerHeight-1,Math.max(0,(rect?.top||0)+16)));
  return {viewport:{width:innerWidth,height:innerHeight},scrollWidth:document.documentElement.scrollWidth,
  bodyScrollWidth:document.body.scrollWidth,heading:document.querySelector('h1,h2')?.textContent||'',
  header:{exists:Boolean(header),rect:rect?.toJSON()||null,display:style?.display||null,visibility:style?.visibility||null,
   opacity:style?.opacity||null,zIndex:style?.zIndex||null,position:style?.position||null,
   className:header?.className||null,rootClass:document.documentElement.className,
   hitTest:{tag:hit?.tagName||null,className:typeof hit?.className==='string'?hit.className:null,insideHeader:Boolean(header&&hit&&header.contains(hit))}},
  rootScroll:document.documentElement.scrollTop,bodyScroll:document.body.scrollTop,
  visibleAlerts:Array.from(document.querySelectorAll('[role="alert"]')).filter(el=>el.getBoundingClientRect().width&&el.getBoundingClientRect().height).map(el=>el.textContent.trim()),
  brokenImages:Array.from(document.images).filter(img=>img.getBoundingClientRect().width>0&&!img.complete||img.complete&&img.naturalWidth===0&&img.getAttribute('src')).map(img=>img.getAttribute('src'))};
 });
 assert(checks.scrollWidth<=size.width+3,id+' has horizontal document overflow');
 assert(checks.bodyScrollWidth<=size.width+3,id+' has horizontal body overflow');
 // The installation screen also documents denied OS notification permission.
 // Capture that real guidance unchanged; only its exact notice is expected.
 assert.deepEqual(checks.visibleAlerts.filter(notice=>!allowedAlerts.includes(notice)),[],id+' has an unexpected visible error');
 assert.deepEqual(checks.brokenImages,[],id+' has a broken image');
 // Verify the actual settled first Home route, not just a later appearance switch.
 if(/^(mobile|tablet|desktop)-home$/.test(id)){
  const paint=await page.evaluate(()=>{
   const ticket=document.querySelector('[data-workspace="host-home"] [data-pkr-workspace-feature]'),nav=[...document.querySelectorAll('.pkr-primary-mobile-utility,.pkr-primary-sidebar')].find(el=>el.getBoundingClientRect().width>0&&getComputedStyle(el).display!=='none');
   const sample=document.createElement('span');
    sample.style.backgroundColor=innerWidth<=800?'var(--v5-bg)':'var(--v5-nav)';
    sample.style.backgroundImage='radial-gradient(ellipse at 88% 35%,#21493f 0%,#172e31 38%,#142129 72%,#101923 100%)';
    document.body.appendChild(sample);
    const expectedNav=getComputedStyle(sample).backgroundColor;
    sample.remove();
    const t=ticket&&getComputedStyle(ticket),n=nav&&getComputedStyle(nav);
    const gradientProbe=document.createElement('span');gradientProbe.style.backgroundImage='radial-gradient(ellipse at 88% 35%,#21493f 0%,#172e31 38%,#142129 72%,#101923 100%)';document.body.appendChild(gradientProbe);const expectedGradient=getComputedStyle(gradientProbe).backgroundImage;gradientProbe.remove();
    return {expectedGradient,ticket:t?.backgroundColor,ticketImage:t?.backgroundImage,ticketBorder:t?.borderTopStyle,ticketRadius:t?.borderTopLeftRadius,
      nav:n?.backgroundColor,navPosition:n?.position,navWidth:nav?.getBoundingClientRect().width,navCount:[...document.querySelectorAll('.pkr-primary-mobile-utility,.pkr-primary-sidebar')].filter(el=>el.getBoundingClientRect().width>0&&getComputedStyle(el).display!=='none').length,expectedNav};
  });
  assert.equal(await page.locator('html').getAttribute('data-pkr-personal-theme'),'dark',id+' first load must use approved dark ink by default');
   assert.equal(await page.locator('html').getAttribute('data-pkr-personal-style'),'private-club',id+' should use the approved private club default style');
   assert.equal(paint.ticket,'rgb(20, 33, 41)',id+' next-game card must use the Power Play feature surface');
   assert.equal(paint.ticketBorder,'solid',id+' next-game card needs a clear border');
   assert.equal(paint.ticketRadius,'14px',id+' next-game card must match the refined Power Play feature geometry');
   assert(paint.expectedGradient.startsWith('radial-gradient('),id+' reference gradient probe must be valid');
   assert.equal(paint.ticketImage,paint.expectedGradient,id+' refined Power Play hero background '+JSON.stringify(paint));
   assert(await page.locator('[data-workspace="host-home"] .v5-hero .v5-table-art').isVisible(),id+' approved original table illustration is required');
   assert.equal(paint.nav,size.width<=800?'rgb(11, 13, 20)':'rgb(14, 20, 32)',id+' Power Play navigation must remain opaque');
   assert.equal(paint.nav,paint.expectedNav,id+' navigation must use the canonical token');
   assert.equal(paint.navPosition,'fixed');assert.equal(paint.navCount,1);assert(size.width<=800?Math.abs(paint.navWidth-size.width)<=3:Math.abs(paint.navWidth-(size.width>=1600?238:size.width<=1100?190:218))<=2,id+' responsive navigation width');
 }
 if(/^(mobile|tablet|desktop)-(command-centre|live-dashboard)$/.test(id)){
  const layers=await page.locator('.pkr-dual-hero').evaluate(node=>['::before','::after'].map(p=>{
   const s=getComputedStyle(node,p);return {content:s.content,display:s.display,background:s.backgroundImage};
  }));
  assert(layers.every(l=>l.content==='none'&&l.display==='none'&&l.background==='none'),id+' has an overlay hiding the hero: '+JSON.stringify(layers));
  const status=await page.locator('.pkr-dual-hero .pkr-dual-status').evaluate(el=>{
   const s=getComputedStyle(el),channels=v=>(v.match(/[\d.]+/g)||[]).map(Number);
   const lum=rgb=>rgb.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
   const ink=lum(channels(s.color)),bg=lum(channels(s.backgroundColor));
   return {state:el.dataset.gameState,colour:s.color,background:s.backgroundColor,ratio:(Math.max(ink,bg)+.05)/(Math.min(ink,bg)+.05),opacity:s.opacity};
  });
  assert(status.ratio>=4.5&&status.opacity==='1',id+' dashboard game status contrast failed: '+JSON.stringify(status));
 }
 const png=path.join(OUTPUT,id+'.png');
 await page.screenshot({path:png,fullPage,animations:'disabled'});
 const info=await sharp(png).metadata();
 // WebP cannot encode a dimension above 16,383 pixels. Keep tall homepage
 // captures as the original PNG so the evidence is never scaled or cropped.
 const webImage=id+(info.width>16383||info.height>16383?'.png':'.webp');
 const webPath=path.join(PUBLIC,webImage);
 if(webImage.endsWith('.png'))fs.copyFileSync(png,webPath);
 else{
  await sharp(png).webp({quality:85,effort:6}).toFile(webPath);
  fs.copyFileSync(webPath,path.join(OUTPUT,webImage));
 }
 const screen={id,title,category,viewport:{width:size.width,height:size.height},width:info.width,height:info.height,
  image:id+'.png',webImage,publicPath:'/demo/launch-20261127/'+webImage,route:sourceRoute||new URL(page.url()).pathname+new URL(page.url()).search};
 manifest.screens.push(screen);manifest.checks.push({id,...checks,allowedAlerts});
 console.log('CAPTURE '+id+' '+info.width+'x'+info.height);
}
async function captureCase(page,size,item,errors){
 const before=errors.length;
 try{
  if(item.route){await settle(page);await page.goto(BASE+item.route,{waitUntil:'domcontentloaded'});}
  if(item.ready)await page.locator(item.ready).first().waitFor({state:'visible'});
  if(item.action)await item.action(page);
  await settle(page);
  if(item.focus)await focusSection(page,item.focus);else if(item.top!==false)await top(page);
  assert.deepEqual(errors.slice(before),[],item.id+' encountered fixture/runtime errors');
  await snapshot(page,item.id,item.title,item.category,size,{sourceRoute:item.route,allowedAlerts:item.allowedAlerts});
 }catch(error){
  manifest.errors.push(item.id+': '+error.stack);console.error('FAIL '+item.id+': '+error.message);
  await page.screenshot({path:path.join(OUTPUT,'failure-'+item.id+'.png'),fullPage:false}).catch(()=>{});
 }
}
const fullDashboard=mode=>async page=>{
 // Capture the actual server-confirmed club choice. The default is already Command Centre.
 await settle(page);
 await page.goto(BASE+'/account#settings-club',{waitUntil:'domcontentloaded'});
 const setting=page.getByTestId('pkr-room-appearance');
 await reviewAndSaveLayout(setting,mode);
 assert.equal(await setting.getAttribute('data-layout'),mode);
 await settle(page);
 await page.goto(BASE+'/dashboard?room='+room.id+'&home=full',{waitUntil:'domcontentloaded'});
 await page.locator('[data-testid="dual-dashboard"][data-layout="'+mode+'"]').waitFor({state:'visible'});
};
const openTableTools=async page=>{await page.getByRole('button',{name:'Open table controls'}).click();await page.locator('.pkr-table-tools-dialog').waitFor({state:'visible'});};
async function captureApp(browser){
 for(const [label,size] of Object.entries(sizes)){
  const {context,page,fixture,errors}=await contextFor(browser,size);
  try{
   const prefix=label+'-';
   const items=[
    {id:prefix+'home',title:'Game Night Focus (optional)',category:'Planning & club',route:'/dashboard?room='+room.id+'&home=night',ready:'[data-testid="private-club-host-home"]'},
    {id:prefix+'command-centre',title:'Full dashboard · Command Centre',category:'Dashboard layouts',route:'/dashboard?room='+room.id+'&home=full',ready:'.pkr-app.pkr-dashboard',action:fullDashboard('command')},
    {id:prefix+'live-dashboard',title:'Full dashboard · Live Poker',category:'Dashboard layouts',route:'/dashboard?room='+room.id+'&home=full',ready:'.pkr-app.pkr-dashboard',action:fullDashboard('live')},
   ];
   if(label==='mobile'||label==='desktop')items.push(
    {id:prefix+'games',title:'Game sessions',category:'Planning & club',route:'/events/'+room.id+'?tab=games',ready:'[data-testid="private-club-games"]'},
    {id:prefix+'calendar',title:'Calendar and schedule',category:'Planning & club',route:'/schedule?room='+room.id,ready:'.pkr-schedule-game'},
    {id:prefix+'game-detail',title:'Game details and host actions',category:'Planning & club',route:'/games/'+upcoming.id,ready:'[data-pkr-v5-owned="game-detail"] .summary-strip'},
    {id:prefix+'rsvp',title:'RSVP board and seat selection',category:'Planning & club',route:'/games/'+upcoming.id+'/rsvp',ready:'.pkr-guest-options'},
    {id:prefix+'sharing',title:'Live RSVPs and WhatsApp sharing',category:'Planning & club',route:'/events/'+room.id+'?tab=night&game='+upcoming.id,ready:'[data-testid="game-night-hub"] [aria-label="Live RSVP totals"]'},
    {id:prefix+'players',title:'Player profiles and membership',category:'Players & access',route:'/events/'+room.id+'?tab=members',ready:'[data-testid="member-roster"]'},
    {id:prefix+'invites',title:'Private invitations and QR tools',category:'Players & access',route:'/events/'+room.id+'?tab=members&view=invite',ready:'[data-testid="member-invite"]',focus:'[data-testid="member-invite"]'},
    {id:prefix+'approvals',title:'Host approval requests',category:'Players & access',route:'/events/'+room.id+'?tab=members&view=requests',ready:'[data-testid="member-approvals"]',focus:'[data-testid="member-approvals"]'},
    {id:prefix+'results',title:'Player standings',category:'Results & records',route:'/results?room='+room.id,ready:'[data-pkr-results-player]'},
    {id:prefix+'history',title:'Completed game history',category:'Results & records',route:'/results?room='+room.id+'&view=history',ready:'.pkr-results-history-card'},
    {id:prefix+'insights',title:'Club performance insights',category:'Results & records',route:'/results?room='+room.id+'&view=insights',ready:'.pkr-results-net-row'},
    {id:prefix+'records',title:'Underlying player records',category:'Results & records',route:'/events/'+room.id+'?tab=members',ready:'[data-pkr-member-history]',action:async page=>{
     await page.locator('[data-pkr-member-history]').first().click();
     const profile=page.locator('[data-workspace="player-profile"]');await profile.getByRole('heading',{level:1}).waitFor();
     await profile.getByRole('button',{name:'Game history',exact:true}).click();
     await profile.getByRole('button',{name:/View underlying records: .*original game history/}).click();
     await page.locator('.pkr-record-dialog .pkr-record-body[aria-busy="false"]').waitFor();
     assert.equal(await page.locator('.pkr-record-dialog .pkr-record-row').count(),12);
    },top:false},
    {id:prefix+'payments',title:'Payments overview',category:'Payments',route:'/payments?room='+room.id,ready:'.pkr-gn-payment-totals[aria-busy="false"]'},
    {id:prefix+'payment-ledger',title:'Payment ledger and tools',category:'Payments',route:'/payments?room='+room.id+'&paymentsView=ledger',ready:'.hub-reconciliation'},
    {id:prefix+'account',title:'Account and personal profile',category:'Settings & access',route:'/account#settings-my-profile',ready:'#settings-panel-my-profile'},
    {id:prefix+'notifications',title:'Club notifications and device settings',category:'Settings & access',route:'/account#settings-notifications',ready:'#settings-panel-notifications',focus:'#settings-panel-notifications'},
    {id:prefix+'install',title:'Install, reconnect and notification guidance',category:'Settings & access',route:'/install?group='+room.id,ready:'.pkr-install-vnext',allowedAlerts:label==='mobile'?[BLOCKED_NOTIFICATION_GUIDANCE]:[]}
   );
   for(const item of items)await captureCase(page,size,item,errors);
   for(const item of [
    {id:prefix+'live-table',title:'Live cash table · 9 players',category:'Live gameplay',route:'/games/'+liveGame.id+'/play',ready:'#seat9 .pkr-game-seat-card',action:async page=>page.waitForFunction(()=>document.querySelectorAll('.seat-chip.seated').length===9)},
    {id:prefix+'table-tools',title:'Table controls and view choices',category:'Live gameplay',ready:'#tableFelt',action:openTableTools,top:false},
    {id:prefix+'table-compact',title:'Compact table · names and amounts',category:'Live gameplay',action:async page=>{
      const tools=page.locator('.pkr-table-tools-dialog');
      await tools.getByRole('button',{name:'Compact table view',exact:true}).click();
      await tools.getByRole('button',{name:'Close table controls'}).click();
      await page.locator('#seat9 .pkr-game-compact-name').waitFor({state:'visible'});
    },top:false},
    {id:prefix+'player-details',title:'Player buy-ins and chip details',category:'Live gameplay',action:async page=>{await page.locator('#seat1').click();await page.locator('.side-panel.open .pkr-quick-metrics').waitFor();},top:false},
    {id:prefix+'bank-records',title:'Table bank and buy-in records',category:'Live gameplay',action:async page=>{
     await page.locator('#panelCloseBtn').click();await page.locator('#bankBar').click();
     await page.getByRole('button',{name:'View underlying records: table bank',exact:true}).click();
     await page.locator('.pkr-bank-record-sheet').waitFor();
    },top:false},
    {id:prefix+'tournament',title:'Tournament timer and blinds',category:'Live gameplay',route:'/games/'+liveGame.id+'/play',ready:'#seat9 .pkr-game-seat-card',action:async page=>{
     await openTableTools(page);await page.locator('.pkr-table-tools-dialog').getByRole('button',{name:/Tournament/}).click();
     await page.locator('#tTimerDisplay').waitFor({state:'visible'});
    },top:false},
    {id:prefix+'table-13',title:'Live table · 13 players',category:'Live gameplay',route:'/games/'+denseGame.id+'/play',ready:'#seat13 .pkr-game-seat-card',action:async page=>page.waitForFunction(()=>document.querySelectorAll('.seat-chip.seated').length===13)},
   ])await captureCase(page,size,item,errors);
   if(label==='mobile'){
    await captureCase(page,size,{id:'mobile-table-13-lower',title:'13-player table · lower seats',category:'Live gameplay',ready:'#seat13 .pkr-game-seat-card',action:async page=>{
     await page.locator('#tableArea').evaluate(element=>{element.scrollTop=element.scrollHeight;});
     await page.waitForTimeout(220);
     const lowerSeats=await page.locator('#tableArea').evaluate(element=>{
      const area=element.getBoundingClientRect();

      const scrollMax=Math.max(0,element.scrollHeight-element.clientHeight);
      const balanceVisible=number=>{
       const balance=document.querySelector('#seat'+number+' .pkr-game-seat-result')?.getBoundingClientRect();
       return !!balance&&balance.top>=area.top-1&&balance.bottom<=area.bottom+1&&balance.left>=area.left-1&&balance.right<=area.right+1;
      };
      return {scrollTop:element.scrollTop,scrollMax,visible:[7,8,9].every(balanceVisible),
       allVisible:Array.from({length:13},(_,i)=>i+1).every(balanceVisible)};
     });
     // A compact table may fit all 13 players without scrolling. Verify all
     // balances then; otherwise require real scrolling and visible lower seats.
     assert(lowerSeats.visible&&(lowerSeats.scrollMax<=1?lowerSeats.allVisible:lowerSeats.scrollTop>=lowerSeats.scrollMax-1),
      'All fitting balances, or lower balances after reaching the end, must be visible: '+JSON.stringify(lowerSeats));
     manifest.checks.push({id:'mobile-table-13-lower',...lowerSeats});
    },top:false},errors);
    await captureCase(page,size,{id:'mobile-payment-records',title:'Open payment records and confirmations',category:'Payments',route:'/payments?room='+room.id,ready:'.hub-records',action:async page=>{
     await page.getByRole('button',{name:'View underlying records: To receive',exact:true}).click();
     await page.waitForURL(url=>url.searchParams.get('paymentGroup')==='receive');
     await page.getByRole('heading',{name:'Outstanding payments',exact:true}).waitFor({state:'visible'});
     const expected=settled.flatMap(transfersFor).filter(t=>t.to===user.id&&(t.status==='owed'||t.status==='not_received')).map(t=>t.game_id+':'+t.id).sort();
     assert(expected.length>0,'Fixture must have receivable records');
     await page.waitForFunction(count=>document.querySelectorAll('[data-payment-record]').length===count,expected.length);
     assert.deepEqual((await page.locator('[data-payment-record]').evaluateAll(items=>items.map(item=>item.getAttribute('data-payment-record')))).sort(),expected);
    },top:false},errors);
    await captureCase(page,size,{id:'mobile-appearance',title:'Room appearance and layout choices',category:'Settings & access',route:'/account#settings-club',ready:'#pkr-account-room-appearance',focus:'#pkr-account-room-appearance'},errors);
    await captureCase(page,size,{id:'mobile-analysis',title:'Hand analysis and player statistics',category:'Results & records',route:'/games/'+settled[0].id+'/analysis',ready:'.pkr-analysis-player-record'},errors);
    await captureCase(page,size,{id:'mobile-shared-results',title:'Shared game results and settlements',category:'Results & records',route:'/games/results/'+settled[0].results_token,ready:'.section-header'},errors);
    await captureCase(page,size,{id:'mobile-live-spectator',title:'Player live table view',category:'Live gameplay',route:'/games/live/'+liveGame.live_token,ready:'#liveTableFelt'},errors);
    await captureCase(page,size,{id:'mobile-hand-tracker',title:'Hand tracking controls',category:'Live gameplay',route:'/games/'+handGame.id+'/play',ready:'#seat9 .pkr-game-seat-card',action:async page=>{
     await page.locator('#handTrackerBtn').waitFor({state:'visible'});await page.locator('#handTrackerBtn').click();
     await page.locator('#handTrackerSheet.open #handTrackerBody').waitFor({state:'visible'});
    },top:false},errors);
   }
   if(label==='desktop'){
    fixture.state.runningTournament=true;
    await captureCase(page,size,{id:'desktop-tournament-tv',title:'Tournament display for a shared screen',category:'Live gameplay',route:'/games/'+liveGame.id+'/tv',ready:'a[aria-label="Back to poker game"]',action:async page=>{
     await page.getByText('13:00',{exact:true}).waitFor({state:'visible'});
    }},errors);
   }
   assert(errors.length===0,'Fixture/runtime errors: '+errors.join('; '));
   manifest.checks.push({viewport:label,apiRequests:fixture.state.requests.length,simulatedWrites:fixture.state.writes});
  }catch(error){manifest.errors.push(label+': '+error.stack);}
  finally{await context.close();}
 }
 // Member and signed-out entry are separate actual application states.
 for(const [id,title,options,route,ready] of [
  ['mobile-player-home','The player’s club dashboard',{role:'member'},'/dashboard?room='+room.id,'[data-testid="private-club-player-home"]'],
  ['mobile-player-login','Member sign-in and recovery',{signedIn:false},'/mobile-login','.pkr-classic-mobile-login'],
 ]){
  const {context,page,errors}=await contextFor(browser,sizes.mobile,options);
  try{await captureCase(page,sizes.mobile,{id,title,category:'Settings & access',route,ready},errors);assert.deepEqual(errors,[]);}catch(error){manifest.errors.push(id+': '+error.stack);}finally{await context.close();}
 }
}
function galleryMarkup(screens,{boardTitle,embed=false}={}){
 return '<!doctype html><html lang="en-AU"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PKR · '+html(boardTitle||'App screenshot gallery')+'</title><style>'+ 
 '*{box-sizing:border-box}body{margin:0;background:#edf1f4;color:#14242c;font:16px Inter,system-ui,sans-serif;padding:40px}header{max-width:1440px;margin:0 auto 30px}small{font-size:13px;letter-spacing:.11em;text-transform:uppercase;font-weight:700;color:#a33d28}h1{font-size:36px;letter-spacing:-1px;margin:8px 0 12px}p{color:#64727a;line-height:1.6;max-width:900px;margin:0}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px;max-width:1440px;margin:auto}figure{margin:0;background:white;border:1px solid #dfe5e9;border-radius:16px;padding:12px;overflow:hidden}img{width:100%;height:auto;display:block;border:1px solid #dfe5e9;border-radius:8px}figcaption{font-size:16px;font-weight:650;line-height:1.4;padding:14px 3px 3px}figcaption span{display:block;font-size:12px;font-weight:400;color:#64727a;margin-top:5px}a{color:inherit;text-decoration:none}@media(max-width:900px){body{padding:20px}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}'+
 '</style><header><small>PKR · Actual app screens</small><h1>'+html(boardTitle||'Your poker night, from every angle.')+'</h1><p>Real application screens with fictional River City Poker data. Phone captures show the web app viewport; the operating system’s status bar is not part of these images.</p></header><main class="grid">'+screens.map(s=>{
  const src=embed?'data:image/png;base64,'+fs.readFileSync(path.join(OUTPUT,s.image)).toString('base64'):s.image;
  return '<figure><a href="'+(embed?'#':html(s.image))+'"><img src="'+src+'" alt="'+html(s.title)+'"></a><figcaption>'+html(s.title)+'<span>'+s.viewport.width+' × '+s.viewport.height+' viewport</span></figcaption></figure>';
 }).join('')+'</main></html>';
}
async function makeBoards(browser){
 const groups=[
  ['01-planning-and-club','Planning and your club',['mobile-home','mobile-games','mobile-calendar','mobile-rsvp','mobile-players','mobile-invites','mobile-approvals','mobile-sharing']],
  ['02-live-gameplay','At the table',['mobile-live-table','mobile-table-13','mobile-table-13-lower','mobile-table-compact','mobile-table-tools','mobile-player-details','mobile-bank-records','mobile-tournament','mobile-hand-tracker','mobile-live-spectator','mobile-game-detail']],
  ['03-results-and-payments','Results, records and payments',['mobile-results','mobile-history','mobile-insights','mobile-records','mobile-payments','mobile-payment-records','mobile-payment-ledger','mobile-shared-results']],
  ['04-settings-and-access','Account, settings and player access',['mobile-account','mobile-appearance','mobile-notifications','mobile-install','mobile-player-home','mobile-player-login','mobile-analysis']],
 ];
 const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
 try{
  for(const [id,title,ids] of groups){
   const screens=ids.map(id=>manifest.screens.find(s=>s.id===id)).filter(Boolean);
   if(!screens.length)continue;
   await page.setContent(galleryMarkup(screens,{boardTitle:title,embed:true}),{waitUntil:'load'});
   await page.evaluate(async()=>Promise.all(Array.from(document.images,img=>img.decode())));
   await page.screenshot({path:path.join(OUTPUT,id+'.png'),fullPage:true});manifest.boards.push({id,title,image:id+'.png',screens:ids});
  }
 }finally{await page.close();}
 fs.writeFileSync(path.join(OUTPUT,'index.html'),galleryMarkup(manifest.screens));
}
async function captureMemberTable(browser){
 for(const [label,size] of Object.entries({...sizes,small:{width:320,height:710,dpr:1,installed:true},landscape:{width:852,height:393,dpr:1,installed:false}})){
  for(const game of [liveGame,denseGame]){
   const {context,page,errors}=await contextFor(browser,size,{role:'member'});
   try{
    await page.goto(BASE+'/games/live/'+game.live_token,{waitUntil:'domcontentloaded'});
    await page.locator('[data-testid="pkr-member-live"] .pkr-member-seat').first().waitFor({state:'visible'});
    await page.waitForFunction(n=>document.querySelectorAll('.pkr-member-seat').length===n,game.seats);
    await settle(page);
    for(const mode of ['Auto','Full','Compact']){
     await page.getByRole('group',{name:'Table layout'}).getByRole('button',{name:mode,exact:true}).click();
     const checks=await page.evaluate(()=>{
      const cards=[...document.querySelectorAll('.pkr-member-seat')],rects=cards.map(c=>c.getBoundingClientRect());
      return {count:cards.length,overflow:Math.max(document.body.scrollWidth,document.documentElement.scrollWidth)>innerWidth+3,
       overlap:rects.some((a,i)=>rects.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)),
       clipped:cards.some(c=>c.scrollWidth>c.clientWidth+2),
       floating:document.querySelectorAll('.pkr-alert-centre:not(.pkr-alert-centre--inline),[data-pkr-inbox-slot] [data-pkr-v5-owned="inbox-button"]').length,hostControls:!!document.querySelector('#gameScreen,.game-tabs,#saveResultsBtn')};
     });
     assert.equal(checks.count,game.seats);assert.equal(checks.overflow,false,label+' '+mode+' overflow');assert.equal(checks.overlap,false,label+' '+mode+' seat overlap');assert.equal(checks.clipped,false,label+' '+mode+' card content clipped');assert.equal(checks.floating,0);assert.equal(checks.hostControls,false);
    }
    await page.getByRole('group',{name:'Table layout'}).getByRole('button',{name:'Auto',exact:true}).click();
    assert.deepEqual(errors,[]);
    await snapshot(page,'member-'+label+'-'+game.seats,'Member live table · '+game.seats+' seats','Member gameplay',size,{fullPage:true});
   }catch(e){manifest.errors.push(label+' '+game.seats+': '+e.stack);await page.screenshot({path:path.join(OUTPUT,'failure-member-'+label+'-'+game.seats+'.png')}).catch(()=>{});}
   finally{await context.close();}
  }
 }
 assert.deepEqual(manifest.errors,[]);
}

async function captureRoleSurfaces(browser){
 const viewports={...sizes,small:{width:320,height:710,dpr:1,installed:true}};
 for(const [label,size] of Object.entries(viewports)){
  for(const role of ['member','host']){
   const {context,page,fixture,errors}=await contextFor(browser,size,{role});
   fixture.state.roleSurfaces=true;
   try{
    const root='/games/'+liveGame.id;
    await page.goto(BASE+root+'/lobby',{waitUntil:'domcontentloaded'});
    const scoreboard=page.getByTestId('pkr-lobby-scoreboard');
    await scoreboard.waitFor();
    await scoreboard.getByTestId('pkr-lobby-player').first().getByText('+$25',{exact:true}).waitFor();
    await scoreboard.getByTestId('pkr-lobby-player').nth(1).getByText('-$100',{exact:true}).waitFor();
    await scoreboard.getByRole('link',{name:'Full table'}).waitFor();
    assert.equal(await scoreboard.getByRole('link',{name:'Full table'}).getAttribute('href'),'/games/live/'+liveGame.live_token);
    if(role==='member')assert.equal(await page.getByRole('button',{name:'Open Table',exact:true}).count(),0);
    await snapshot(page,'role-'+role+'-'+label+'-lobby','Verified game lobby','Role consistency',size,{fullPage:true});
    const gamePath='/games/'+liveGame.id;
    fixture.state.unavailablePath=gamePath;
    await page.getByTestId('pkr-saved-status').getByRole('button',{name:'Refresh'}).click();
    await page.getByTestId('pkr-saved-status').getByText(/last confirmed game records/).waitFor();
    assert.equal(await scoreboard.getByTestId('pkr-lobby-player').first().getByText('+$25',{exact:true}).count(),1);
    fixture.state.unavailablePath=null;
    await page.getByTestId('pkr-saved-status').getByRole('button',{name:'Refresh'}).click();
    await page.getByTestId('pkr-saved-status').getByText('Up to date',{exact:false}).waitFor();
    // The TV route must authenticate via the current approved-device API.
    const auth=[];
    page.on('request',r=>{if(r.method()==='GET'&&new URL(r.url()).pathname===root+'/tournament')auth.push(r.headers()['authorization']);});
    await page.goto(BASE+root+'/tv',{waitUntil:'domcontentloaded'});
    await page.getByTestId('pkr-tv-state').getByText('Paused',{exact:true}).waitFor();
    assert.equal(await page.getByTestId('pkr-tv-clock').innerText(),'13:00');
    assert(auth.some(x=>x==='Bearer '+initialStorage.pkr_token),'Tournament clock must use current account credentials');
    await snapshot(page,'role-'+role+'-'+label+'-tv','Paused tournament display','Role consistency',size,{fullPage:true});
    fixture.state.runningTournament=true;
    await page.getByTestId('pkr-saved-status').getByRole('button',{name:'Refresh'}).click();
    await page.getByTestId('pkr-tv-state').getByText('Running',{exact:true}).waitFor();
    fixture.state.unavailablePath=root+'/tournament';
    await page.getByTestId('pkr-saved-status').getByRole('button',{name:'Refresh'}).click();
    await page.getByText(/Clock estimate frozen/).waitFor();
    fixture.state.unavailablePath=null;
    fixture.state.rejectedPath=root+'/tournament';
    await page.getByTestId('pkr-saved-status').getByRole('button',{name:'Refresh'}).click();
    await page.getByText(/Your access could not be verified/).waitFor();
    assert.equal(await page.getByTestId('pkr-tv-clock').count(),0);
    fixture.state.rejectedPath=null;
    const resultPath='/games/results/'+settled[0].results_token;
    await page.goto(BASE+resultPath,{waitUntil:'domcontentloaded'});
    const result=page.getByTestId('pkr-shared-results');
    await result.waitFor();
    await result.getByText('Recorded buy-ins',{exact:true}).waitFor();
    assert.equal(await result.locator('.pkr-entry-brand img').getAttribute('src'),'/brand/pkr-powerplay-wordmark-compact.svg');
    if(role==='member')assert.equal(await result.getByRole('button',{name:'Mark paid',exact:true}).count(),0);
    await snapshot(page,'role-'+role+'-'+label+'-results','Shared saved results','Role consistency',size,{fullPage:true});
    fixture.state.unavailablePath=resultPath;
    await page.getByTestId('pkr-saved-status').getByRole('button',{name:'Refresh'}).click();
    await page.getByTestId('pkr-saved-status').getByText(/last confirmed results/).waitFor();
    assert.equal(await result.getByRole('button',{name:'Copy reminder',exact:true}).count(),0);
    for(const b of await result.getByRole('button',{name:/Mark paid|Confirm received|Mark sent|Mark not received/}).all())assert(await b.isDisabled());
    assert.deepEqual(errors,[]);
   }catch(error){manifest.errors.push(role+' '+label+': '+error.stack);await page.screenshot({path:path.join(OUTPUT,'failure-role-'+role+'-'+label+'.png'),fullPage:true}).catch(()=>{});}
   finally{await context.close();}
  }
  // Both private invitation methods render the same approved logo, without
  // performing a real join, login or request for host approval.
  const {context,page,fixture,errors}=await contextFor(browser,size,{signedIn:false});
  fixture.state.roleSurfaces=true;
  try{
   await page.goto(BASE+'/invite/launch-invite',{waitUntil:'domcontentloaded'});
   await page.getByRole('link',{name:'Continue with Google'}).waitFor();
   assert.equal(await page.locator('.pkr-entry-brand img').getAttribute('src'),'/brand/pkr-powerplay-wordmark-compact.svg');
   await snapshot(page,'role-'+label+'-invite','Private invitation','Role consistency',size,{fullPage:true});
   await page.goto(BASE+'/phone-invite/launch-phone-invite',{waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:room.name}).waitFor();
   assert.equal(await page.locator('.pkr-entry-brand img').getAttribute('src'),'/brand/pkr-powerplay-wordmark-compact.svg');
   await snapshot(page,'role-'+label+'-phone-invite','Host-approved invitation','Role consistency',size,{fullPage:true});
   assert.deepEqual(errors,[]);
  }catch(error){manifest.errors.push(label+' invitations: '+error.stack);}
  finally{await context.close();}
 }
 assert.deepEqual(manifest.errors,[],'Role consistency acceptance checks failed');
}

// The committed V2 product tour is deliberately independent of the fresh
// retained legacy-route capture above. Require the reviewed V2 pack, never
// silently fall back to earlier screenshots if a file or manifest is invalid.
const V2_BASE='/demo/production-v2/';
const V2_DIR=path.resolve(__dirname,'../public/demo/production-v2');
const V2_FILES=['desktop-home','mobile-home','desktop-live-table','mobile-live-table',
 'mobile-rsvp','mobile-tournament','mobile-players','mobile-results','mobile-payments',
 'mobile-records','mobile-account','mobile-appearance','desktop-command-centre','desktop-live-dashboard'].map(n=>n+'.webp');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
async function verifyV2MarketingPack(request){
 const pack=JSON.parse(fs.readFileSync(path.join(V2_DIR,'manifest.json'),'utf8'));
 assert.equal(pack.schema,1);
 assert.equal(pack.ready,true,'Reviewed V2 gallery must be available; do not accept fallback');
 assert.equal(pack.sampleData,true,'Only fictional product-tour data is permitted');
 assert.match(pack.sourceCommit,/^[a-f0-9]{40}$/);
 assert(Array.isArray(pack.files));
 assert.deepEqual(pack.files.map(f=>f.name).sort(),[...V2_FILES].sort(),'Exact reviewed gallery inventory');
 const expected=new Map();
 for(const row of pack.files){
  assert.match(row.sha256,/^[a-f0-9]{64}$/);
  const mobile=row.name.startsWith('mobile-'),width=mobile?430:1440,height=mobile?873:900;
  assert.equal(row.width,width);assert.equal(row.height,height);
  const bytes=fs.readFileSync(path.join(V2_DIR,row.name));
  assert.equal(sha256(bytes),row.sha256,'Committed gallery digest '+row.name);
  const info=await sharp(bytes).metadata();
  assert.equal(info.format,'webp');assert.equal(info.width,width);assert.equal(info.height,height);
  const res=await request.get(BASE+V2_BASE+row.name,{maxRedirects:0});
  assert.equal(res.status(),200,'Published gallery asset '+row.name);
  assert.match(res.headers()['content-type']||'',/image\/webp/);
  assert.equal(sha256(await res.body()),row.sha256,'Served reviewed gallery digest '+row.name);
  expected.set(row.name,{width,height});
 }
 manifest.checks.push({id:'verified-v2-marketing-pack',sourceCommit:pack.sourceCommit,files:expected.size,sampleData:true});
 console.log('PASS reviewed V2 gallery manifest, fourteen exact hashes, geometry and served bytes '+pack.sourceCommit);
 return expected;
}
async function assertV2Image(locator,expected,name){
 const image=await locator.evaluate(img=>({ready:img.complete&&img.naturalWidth>100,src:img.currentSrc,width:img.naturalWidth,height:img.naturalHeight}));
 const url=new URL(image.src);
 assert.equal(url.origin,BASE,'Product screenshot must stay on the isolated app');
 assert(url.pathname.startsWith(V2_BASE),'No stale product screenshot: '+url.pathname);
 const file=url.pathname.slice(V2_BASE.length),size=expected.get(file);
 assert(size&&image.ready,'Missing or undecoded reviewed asset: '+url.pathname);
 assert.equal(image.width,size.width);assert.equal(image.height,size.height);
 if(name)assert.equal(file,name,'Correct role/viewport tour image');
}

async function captureMarketing(browser){
 // Capture the real Next OpenGraph route as evidence as well. On the first
 // bootstrap build its source images may not exist yet; the subsequent build
 // with committed launch assets must render the screenshot composition.
 const request=await browser.newContext({serviceWorkers:'block'});
 let expected;
 try{
  expected=await verifyV2MarketingPack(request.request);
  const response=await request.request.get(BASE+'/opengraph-image');
  assert(response.ok(),'The social preview route must return successfully');
  assert.match(response.headers()['content-type']||'',/image\/png/,'The social preview must be a PNG');
  const bytes=await response.body(),info=await sharp(bytes).metadata();
  assert.equal(info.width,1200,'Social preview width');assert.equal(info.height,630,'Social preview height');
  assert(bytes.length>5000,'Social preview must contain a rendered graphic');
  fs.writeFileSync(path.join(OUTPUT,'homepage-social-preview.png'),bytes);
  manifest.checks.push({id:'homepage-social-preview',width:info.width,height:info.height,bytes:bytes.length,route:'/opengraph-image'});
 }catch(error){manifest.errors.push('Social preview / V2 gallery: '+error.stack);}
 finally{await request.close();}
 if(!expected)return;
 for(const [label,size] of Object.entries(sizes).filter(([label])=>label!=='tablet')){
  const {context,page,errors}=await contextFor(browser,size,{signedIn:false});
  try{
   await page.goto(BASE+'/',{waitUntil:'domcontentloaded'});await page.locator('.pkr-l2-hero').waitFor();
   await settle(page);
   const images=page.locator('img[src^="/demo/production-v2/"]');
   assert(await images.count()>=8,'Homepage must show the reviewed redesigned app screenshots');
   assert.equal(await page.locator('img[src^="/demo/launch-20261127/"]').count(),0,'No earlier gallery substitution');
   for(const image of await images.all())await assertV2Image(image,expected);
   const tabs=page.getByRole('tablist',{name:'PKR app features'});
   const expectedTabs=['Home','Live poker table','Invites & RSVPs','Tournaments','Players','Results & records','Payments','Your setup'];
   const tabFiles=[label==='mobile'?'mobile-home.webp':'desktop-home.webp',label==='mobile'?'mobile-live-table.webp':'desktop-live-table.webp','mobile-rsvp.webp','mobile-tournament.webp','mobile-players.webp','mobile-results.webp','mobile-payments.webp','mobile-appearance.webp'];
   assert.deepEqual((await tabs.getByRole('tab').allTextContents()).map(t=>t.trim()),expectedTabs,'Exact eight-feature tour');
   for(let i=0;i<expectedTabs.length;i++){
    const tab=tabs.getByRole('tab').nth(i);await tab.click();await settle(page);
    assert.equal(await tab.getAttribute('aria-selected'),'true');
    const image=page.locator('#pkr-tour-panel picture img');
    assert(await image.isVisible(),'Selected tour screenshot must be visible');
    await assertV2Image(image,expected,tabFiles[i]);
    const zoom=page.locator('#pkr-tour-panel').getByRole('button',{name:/Enlarge screenshot:/});
    await zoom.click();
    const dialog=page.getByRole('dialog');await dialog.waitFor();
    await dialog.locator('img').evaluate(img=>img.decode());
    await assertV2Image(dialog.locator('img'),expected,tabFiles[i]);
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement?.matches('#pkr-tour-panel button.pkr-tour-visual'));
    assert(await zoom.evaluate(el=>el===document.activeElement),'Closing preview must restore focus');
   }
   // Establish a selected, focused starting tab before the keyboard journey.
   // In an installed/mobile touch context, focus and React updates need not
   // complete synchronously with a synthetic key press.
   const homeTab=tabs.getByRole('tab',{name:'Home',exact:true});
   const tableTab=tabs.getByRole('tab',{name:'Live poker table',exact:true});
   await homeTab.click();
   await homeTab.and(page.locator('[aria-selected="true"]')).waitFor({state:'visible'});
   await homeTab.focus();
   await page.waitForFunction(()=>document.activeElement?.id==='pkr-tour-tab-dashboard');
   await page.keyboard.press('ArrowRight');
   await tableTab.and(page.locator('[aria-selected="true"]')).waitFor({state:'visible'});
   await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-selected')==='true'&&document.activeElement?.getAttribute('role')==='tab'&&document.activeElement?.textContent?.trim()==='Live poker table');
   assert.equal(await homeTab.getAttribute('aria-selected'),'false');
   assert.equal(await tableTab.getAttribute('tabindex'),'0');
   await page.locator('#pkr-tour-panel picture img').evaluate(img=>img.decode());
   await assertV2Image(page.locator('#pkr-tour-panel picture img'),expected,tabFiles[1]);
   console.log('PASS reviewed V2 homepage, eight decoded viewport images, zoom and keyboard '+label);
   await tabs.getByRole('tab').first().click();await top(page);
   await snapshot(page,label+'-homepage','Launch homepage','Public website',size,{fullPage:true});
   assert.deepEqual(errors,[]);
  }catch(error){manifest.errors.push(label+' homepage: '+error.stack);await page.screenshot({path:path.join(OUTPUT,'failure-'+label+'-homepage.png'),fullPage:true}).catch(()=>{});}
  finally{await context.close();}
 }
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  if(mode==='app'){await captureApp(browser);await makeBoards(browser);}
  else if(mode==='member-live')await captureMemberTable(browser);
  else if(mode==='role-surfaces')await captureRoleSurfaces(browser);
  else if(mode==='marketing')await captureMarketing(browser);
  else throw Error('Unknown capture mode: '+mode);
 }finally{await browser.close();}
 fs.writeFileSync(path.join(OUTPUT,'manifest-'+mode+'.json'),JSON.stringify(manifest,null,2));
 if(mode==='app')fs.writeFileSync(path.join(PUBLIC,'manifest.json'),JSON.stringify({schema:1,sourceCommit:manifest.sourceCommit,fixtureDate:FIXED_TIME,sampleData:true,screens:manifest.screens},null,2));
 assert.deepEqual(manifest.errors,[],'Every requested app screen must capture successfully');
 console.log('PASS: '+manifest.screens.length+' actual PKR '+mode+' screenshots; '+manifest.boards.length+' overview boards.');
})().catch(error=>{console.error(error);process.exitCode=1;});
