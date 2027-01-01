'use strict';
// Render real application routes with isolated fixture APIs. The reference
// dimensions/colours are taken from the approved HTML, not the old staging UI.
// This is geometry and behaviour evidence, not a claim of pixel equality.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,liveGame,upcoming,settled,playersFor,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='artifacts/reference-v5';fs.mkdirSync(out,{recursive:true});
const expectedBuyIns=settled.flatMap(playersFor).reduce((a,p)=>a+p.buy_in_total,0);
const number=s=>Number(s.replace(/[^0-9.-]/g,''));
(async()=>{
 const browser=await chromium.launch({headless:true}),failures=[],reports=[];
 try{for(const role of ['host','member'])for(const theme of ['dark','light'])for(const width of [390,768,1440]){
  const label=role+'-'+theme+'-'+width,fixture=createFixture();fixture.state.role=role;fixture.state.invitationsEnabled=true;
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane',reducedMotion:'reduce'});
  await ctx.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme)},{storage:initialStorage,theme});
  const blocked=[];
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin===BASE)return route.continue();if(u.origin!==API)return route.abort();
   const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(req.method()!=='GET'){blocked.push(u.pathname);return route.fulfill({status:403,headers,body:'Read-only reference fixture'});}
   try{return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(fixture.resolve(u,req.method(),req.postData()))})}
   catch(e){return route.fulfill({status:404,headers,contentType:'application/json',body:JSON.stringify({error:String(e)})})}
  });
  const page=await ctx.newPage(),errors=[];page.setDefaultTimeout(18000);page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date(FIXED_TIME));
  const geometry=async()=>{const value=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(value.scroll<=value.width+4,JSON.stringify(value));};
  const snap=async name=>{await page.evaluate(()=>document.fonts.ready);await geometry();await page.screenshot({path:out+'/'+label+'-'+name+'.png',fullPage:true,animations:'disabled'});};
  const box=async s=>{const p=await page.locator(s).boundingBox();assert(p,s+' not rendered');return p};
  const compare=async(a,b,sideBySide)=>{const x=await box(a),y=await box(b);assert(sideBySide?y.x>=x.x+x.width-2&&Math.abs(y.y-x.y)<4:y.y>=x.y+x.height-4,'Reference panel arrangement mismatch '+JSON.stringify({x,y,sideBySide}));return {left:x,right:y};};
  try{
   await page.goto(BASE+'/dashboard',{waitUntil:'domcontentloaded'});
   const home=page.getByTestId(role==='host'?'private-club-host-home':'private-club-player-home');await home.waitFor();
   await home.getByRole('heading',{name:'Game night',exact:true}).waitFor();await home.locator('.v5-table-art').waitFor();
   const deviceStatus=home.getByTestId('home-notification-status');
   await deviceStatus.waitFor();
   assert.equal(await page.getByTestId('home-notification-status').count(),1,'One device status per Home');
   assert(await deviceStatus.evaluate(el=>!!el.closest('[data-testid="home-attention"]')),'Device notification status belongs inside the attention panel, not above the V5 Home heading');
   await page.evaluate(()=>document.fonts.ready);
   const nav=page.locator(width>800?'.v5-side nav':'.v5-bottomnav');await nav.waitFor();
   for(const name of ['Home','Games','Players','Results','Payments'])assert(await nav.getByRole('button',{name,exact:true}).isVisible(),name+' missing');
   const shell=await page.locator(width>800?'.v5-side':'.v5-mobile-topbar').evaluate(e=>({width:e.getBoundingClientRect().width,background:getComputedStyle(e).backgroundColor}));
   assert.equal(shell.background,width<=800?(theme==='dark'?'rgb(11, 13, 20)':'rgb(245, 243, 236)'):(theme==='dark'?'rgb(14, 20, 32)':'rgb(255, 255, 255)'),'Reference shell colour');
   if(width>800){const sideWidth=width>=1600?238:width<=1100?190:218;assert(Math.abs(shell.width-sideWidth)<=2,'Reference sidebar width');const top=await box('.v5-desktop-topbar');assert(Math.abs(top.height-72)<=2,'Reference header height');assert(Math.abs(top.x-sideWidth)<=2&&top.y>=-1&&top.y<=2&&Math.abs(top.x+top.width-width)<=3,'Reference top bar geometry');const h=await box('[data-workspace="'+(role==='host'?'host':'player')+'-home"] [data-pkr-workspace-heading]');assert(h.y>=top.y+top.height-2,'Reference desktop content must not sit behind header');}
   const controls=await page.locator(width>800?'.v5-desktop-topbar':'.v5-mobile-topbar').evaluate(header=>{const bounds=header.getBoundingClientRect();return [...header.querySelectorAll('button,select')].filter(el=>el.getBoundingClientRect().width>0).map(el=>{const r=el.getBoundingClientRect();return {name:el.getAttribute('aria-label'),inside:r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1}})});
   assert(controls.every(c=>c.inside),'Every actual header action must be inside its frame: '+JSON.stringify(controls));
   const arrangement=await compare('.v5-home-grid .v5-hero','.v5-home-grid .v5-queue',width>1100);
   if(await home.getAttribute('data-pkr-v5-owned')==='home'){
    const measure=await home.evaluate(e=>{const hero=e.querySelector('.hero'),heading=e.querySelector('.page-head');const box=x=>{const r=x.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom}};return {hero:box(hero),heading:box(heading),gap:parseFloat(getComputedStyle(e).rowGap),headActions:heading.querySelectorAll('button').length,sections:[...e.children].map(x=>x.className),owned:!!e.closest('[data-pkr-v5-owned]')};});
    assert.equal(measure.headActions,1,'Approved Home has one primary heading action');
    assert.equal(measure.gap,width<=1100?23:26,'Approved Home section gap');
    assert(Math.abs(measure.hero.y-measure.heading.bottom-measure.gap)<=2,'No inserted banners or controls between the heading and hero in normal fixture state');
    assert(measure.hero.y<=(width<=800?206:247),'Hero must remain in the approved first viewport, allowing up to 20px for different fixture text: '+JSON.stringify(measure));
    assert.equal(await home.locator('.v5-summary-strip>button').count(),4,'Both role summaries retain four real record actions');
    assert.equal(await home.getByTestId('home-payment-summary').locator('.pkr-personal-payment-strip>button').count(),3,'Separate personal payment actions do not replace club metrics');
    assert.equal(await page.locator('nav[aria-label="Host workspace shortcuts"]:visible').count(),0,'Legacy host shortcuts belong in full overview');
   }
   const heroPaint=await home.locator('.v5-hero').evaluate(el=>{const probe=document.createElement('span');probe.style.backgroundImage='radial-gradient(ellipse at 88% 35%,#21493f 0%,#172e31 38%,#142129 72%,#101923 100%)';document.body.appendChild(probe);const actual=getComputedStyle(el).backgroundImage,expected=getComputedStyle(probe).backgroundImage;probe.remove();return {actual,expected}});
   assert(heroPaint.expected.startsWith('radial-gradient('),'Approved reference gradient must parse');
   assert.equal(heroPaint.actual,heroPaint.expected,'Refined Power Play Home hero paint '+JSON.stringify(heroPaint));
   if(role==='host')assert.equal(await home.locator('.v5-summary-strip>button').count(),4);
   await page.getByRole('region',{name:'My invitations and guest games'}).waitFor();
   assert((await box('.pkr-home-invitation-inbox')).y>=(await box('.v5-home-grid')).y+(await box('.v5-home-grid')).height-2,'Invitation inbox must not displace the approved Home hero');
   await snap('home');
   await page.goto(BASE+'/events/'+room.id+'?tab=games',{waitUntil:'domcontentloaded'});
   const games=page.getByTestId('private-club-games');await games.waitFor();
   const live=games.getByTestId('session-'+liveGame.id),next=games.getByTestId('session-'+upcoming.id);await live.waitFor();await next.waitFor();
   assert(await live.locator('.v5-session-art svg').isVisible());assert(await live.getByRole('button',{name:role==='host'?'Open live table':'Watch live',exact:true}).isVisible());
   assert.equal(await next.getByTestId('start-game-'+upcoming.id).count(),role==='host'?1:0);
   const gamesGeometry=await games.evaluate(root=>{const frame=root.closest('.v5-games-page-frame'),owned=root.querySelector('.v5-owned-games'),head=owned.querySelector('.page-head'),feature=owned.querySelector('.hero');const rect=e=>e.getBoundingClientRect();const fr=rect(frame),r=rect(owned),h=rect(head),a=rect(feature),style=getComputedStyle(frame);return {frame:{x:fr.x,width:fr.width},content:{x:r.x,width:r.width},heading:h.width,feature:a.width,padding:parseFloat(style.paddingLeft),headerCount:document.querySelectorAll('.pkr-app.pkr-event>.pkr-topbar').length,font:getComputedStyle(owned).fontFamily,overflow:document.documentElement.scrollWidth-innerWidth}});
   const expectedFrame=Math.min(width-(width<=800?0:width>=1600?238:width<=1100?190:218),1440),expectedContent=expectedFrame-2*(width<=360?14:width<=800?19:width<=1100?24:width>=1600?45:35);
   assert(Math.abs(gamesGeometry.frame.width-expectedFrame)<=3,'Approved Games frame width '+JSON.stringify(gamesGeometry));
   assert(Math.abs(gamesGeometry.content.width-expectedContent)<=3,'Approved Games content width '+JSON.stringify(gamesGeometry));
   assert(Math.abs(gamesGeometry.heading-gamesGeometry.content.width)<=2&&Math.abs(gamesGeometry.feature-gamesGeometry.content.width)<=2,'Heading and feature occupy the approved full width');
   assert.equal(gamesGeometry.headerCount,0,'No duplicate club header');
   assert(gamesGeometry.overflow<=3);
   await snap('games');
   await page.goto(BASE+'/schedule?room='+room.id,{waitUntil:'domcontentloaded'});const cal=page.getByRole('region',{name:'Monthly game calendar'});await cal.waitFor();
   const calendarOrder=await cal.evaluate(el=>{const r=e=>e.getBoundingClientRect(),head=document.querySelector('.v5-schedule-frame .page-head'),tabs=document.querySelector('.v5-schedule-frame .v5-owned-tabs'),filters=document.querySelector('.pkr-schedule-toolbar');return r(head).bottom<=r(tabs).top+2&&r(tabs).bottom<=r(el).top+2&&r(el).bottom<=r(filters).top+2});assert(calendarOrder,'Approved Calendar order');assert.equal(await cal.locator('.v5-calendar-label').count(),7);const days=await cal.locator('.v5-calendar-grid>button').count();assert(days>=28&&days<=31);await cal.getByRole('button',{name:'Next month',exact:true}).click();await cal.getByRole('button',{name:'Previous month',exact:true}).click();await cal.locator('.v5-calendar-grid>button').first().click();await cal.getByRole('button',{name:/Clear selected date/}).click();await snap('calendar');
   await page.goto(BASE+'/results?room='+room.id,{waitUntil:'domcontentloaded'});
   await page.locator('[aria-label="Saved result totals"]').waitFor();await page.getByRole('heading',{name:'Club leaderboard',exact:true}).waitFor();
   await page.waitForFunction(()=>document.querySelector('[aria-label="Saved result totals"]>button:nth-child(2)>strong')?.textContent?.includes('$'));
   assert.equal(number(await page.locator('[aria-label="Saved result totals"]>button:nth-child(2)>strong').innerText()),expectedBuyIns/100,'Saved buy-in total must reconcile');
   assert.equal(await page.locator('[data-pkr-results-player="true"]').count(),5);
   await page.getByRole('button',{name:'View underlying records: Completed games',exact:true}).click();await page.getByRole('dialog').waitFor();await page.getByRole('button',{name:'Close record details'}).click();
   await page.locator('.v5-club-record-breakdown summary').click();await page.getByRole('button',{name:'View underlying records: Ranked players',exact:true}).click();await page.getByRole('dialog').waitFor();await page.getByRole('button',{name:'Close record details'}).click();await page.locator('.v5-club-record-breakdown summary').click();
   await page.locator('.v5-performance-svg:visible').waitFor();await snap('results');
   await page.getByRole('button',{name:'Standings',exact:true}).click();await page.getByRole('searchbox',{name:'Search results by player'}).fill('Jordan Lee');await page.getByRole('button',{name:/Jordan Lee/}).first().waitFor();assert.equal(await page.locator('[data-pkr-results-player="true"]').count(),1);
   await page.getByRole('button',{name:/Jordan Lee/}).first().click();await page.locator('.v5-player-profile').waitFor();await page.getByRole('heading',{name:'Jordan Lee',exact:true}).waitFor();await snap('profile');
   await page.goto(BASE+'/payments?room='+room.id,{waitUntil:'domcontentloaded'});await page.locator('.hub-summary').waitFor();await page.locator('.hub-metrics[aria-busy="false"]').waitFor();await page.locator('.hub-records').waitFor();
   const paymentOrder=await page.locator('.pkr-payment-hub').evaluate(el=>{const r=e=>e.getBoundingClientRect(),head=el.querySelector('.hub-heading'),scope=el.querySelector('.hub-context'),summary=el.querySelector('.hub-summary'),metrics=el.querySelector('.hub-metrics'),tabs=el.querySelector('.hub-tabs');return metrics.querySelectorAll('button').length===4&&r(head).bottom<=r(scope).top+2&&(innerWidth<=800?r(scope).bottom<=r(tabs).top+2&&r(tabs).bottom<=r(summary).top+2:r(scope).bottom<=r(summary).top+2&&r(summary).bottom<=r(tabs).top+2)});assert(paymentOrder,'Approved Payments order and four metrics, with mobile tabs above the balance summary');
   assert(await page.getByRole('button',{name:'View underlying records: Reported not received',exact:true}).isVisible(),'Disputed payments remain directly reviewable');
   await snap('payments');await page.getByRole('button',{name:'View ledger →',exact:true}).click();await page.getByRole('navigation',{name:'Payment sections'}).getByRole('button',{name:'History',exact:true,pressed:true}).waitFor();assert.equal(await page.locator('.pkr-vnext-insights').count(),0,'Payments must not mount Insights');
   if(role==='host'){await page.getByRole('button',{name:'Club payments',exact:true}).click();await page.getByRole('button',{name:'Reconciliation',exact:true}).click();await page.locator('[data-payment-section="reconciliation"] .hub-reconciliation').waitFor();}else{assert.equal(await page.getByRole('button',{name:'Reconciliation',exact:true}).count(),0);}
   await page.goto(BASE+'/events/'+room.id+'?tab=members',{waitUntil:'domcontentloaded'});
   await page.locator('.v5-players').waitFor();
   if(role==='host'){
    await page.getByRole('button',{name:'Invitations',exact:true}).click();
    const form=page.getByTestId('unified-invitation-centre');await form.waitFor();
    await form.getByLabel('Recipient type').selectOption('phone');assert(await form.getByLabel('Player name').isVisible());assert(await form.getByLabel('WhatsApp mobile').isVisible());
    assert(await form.getByRole('button',{name:'Create invitation',exact:true}).isDisabled(),'Empty invitation cannot be created');
    await snap('invitation-form');await form.getByRole('heading',{name:'Invitation activity'}).waitFor();await snap('invitation-centre');
    assert(await page.getByRole('button',{name:'Review phone access',exact:true}).isVisible(),'Original access recovery remains available');
   }else assert.equal(await page.getByRole('button',{name:'New player invitation',exact:true}).count(),0,'Players must not gain host invitation controls');
   assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);assert.equal(fixture.state.writes.length,0);
   reports.push({label,shell,arrangement,gamesGeometry,pass:true});console.log('PASS '+label);
  }catch(e){failures.push(label+': '+e.message);reports.push({label,error:e.message,pass:false});await page.screenshot({path:out+'/'+label+'-failed.png',fullPage:true}).catch(()=>{})}
  finally{await ctx.close()}
 }}finally{await browser.close();fs.writeFileSync(out+'/measurements.json',JSON.stringify(reports,null,2))}
 if(failures.length)throw Error(failures.join('\n'));console.log('PASS reference measurements and real-record journeys across 12 role/theme/viewport combinations');
})().catch(e=>{console.error(e);process.exitCode=1});
