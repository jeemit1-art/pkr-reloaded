'use strict';
const {openCompleteOverview}=require('./v5-home-navigation.cjs');
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,upcoming,liveGame,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='artifacts/product-rebuild';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true}),failures=[];
 try{for(const role of ['host','member'])for(const theme of ['dark','light'])for(const width of [390,768,1440]){
 const label=role+'-'+theme+'-'+width,fixture=createFixture();fixture.state.role=role;
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane',reducedMotion:'reduce'});
 await context.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme)},{storage:initialStorage,theme});
 await context.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin===BASE)return route.continue();if(u.origin!==API)return route.abort();
 const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS'};
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});if(req.method()!=='GET')return route.fulfill({status:403,headers,body:'Visual fixture is read-only'});
 try{return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(fixture.resolve(u,req.method(),req.postData()))})}catch(e){return route.fulfill({status:404,headers,contentType:'application/json',body:JSON.stringify({error:String(e)})})}});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(18000);await page.clock.setFixedTime(new Date(FIXED_TIME));
 try{
  await page.goto(BASE+'/events/'+room.id+'?tab=games',{waitUntil:'domcontentloaded'});
  const root=page.getByTestId('private-club-games');await root.waitFor();
  const live=root.getByTestId('session-'+liveGame.id),next=root.getByTestId('session-'+upcoming.id);await live.waitFor();await next.waitFor();
  assert.equal(await root.getByRole('heading',{name:'Games',exact:true}).count(),1);
  const gameNav=root.getByRole('navigation',{name:'Games sections'}),overviewLabels=role==='host'?['Overview','RSVPs & Sharing','Calendar','Hosting tools']:['Overview','RSVPs & Sharing','Calendar'];
  assert.deepEqual(await gameNav.getByRole('button').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label'))),overviewLabels);
  const nav=page.locator(width>=1100?'.pkr-persistent-nav nav':'.pkr-universal-bottom-nav');await nav.waitFor();
  for(const name of ['Home','Games','Players','Results','Payments'])assert(await nav.getByRole('button',{name,exact:true}).isVisible(),'Missing nav '+name);
  const logo=page.locator((width>=1100?'.pkr-persistent-nav .pkr-powerplay-lockup--sidebar':'.pkr-primary-mobile-utility .pkr-powerplay-lockup--mobile')+':visible');
  await logo.waitFor();assert.equal(await logo.count(),1);assert((await logo.getAttribute('src')).includes('pkr-powerplay-'));
  await logo.evaluate(e=>e.decode());await page.evaluate(()=>document.fonts.ready);
  assert(await live.getByRole('button',{name:role==='host'?'Open live table':'Watch live',exact:true}).isVisible());
  const start=next.getByTestId('start-game-'+upcoming.id);assert.equal(await start.count(),role==='host'?1:0);
  if(role==='host'){const manage=next.locator('details');await manage.locator('summary').click();for(const name of ['RSVP settings','Quick seat','Cancel game','Delete'])assert(await manage.getByRole('button',{name,exact:true}).isVisible());await manage.locator('summary').click();}
  else assert.equal(await next.locator('details').count(),0);
  const geometry=await root.evaluate((el,ids)=>{const live=el.querySelector('[data-testid="session-'+ids[0]+'"]'),next=el.querySelector('[data-testid="session-'+ids[1]+'"]'),root=document.documentElement;const s=getComputedStyle(root),b=live.getBoundingClientRect(),n=next.getBoundingClientRect();return {canvas:s.getPropertyValue('--pkr-personal-canvas').trim(),accent:s.getPropertyValue('--pkr-personal-accent').trim(),background:getComputedStyle(live).backgroundColor,liveTop:b.top,upcomingTop:n.top,scroll:root.scrollWidth,width:innerWidth,old:document.querySelectorAll('.pkr-clubhouse-top,.pkr-ch-games').length}},[liveGame.id,upcoming.id]);
  assert.equal(geometry.canvas.toUpperCase(),theme==='dark'?'#0B0D14':'#F5F3EC');assert.equal(geometry.accent.toUpperCase(),theme==='dark'?'#C7FF3A':'#334155');
  assert(await live.locator('.v5-session-art svg').isVisible(),'Featured game uses the approved illustration');assert((await live.evaluate(e=>getComputedStyle(e).backgroundImage)).includes('gradient'),'Featured game uses the reference hero background');assert(geometry.liveTop<geometry.upcomingTop,'Live session must appear first');assert(geometry.scroll<=width+3,'Page overflow '+JSON.stringify(geometry));assert.equal(geometry.old,0);
  await page.screenshot({path:out+'/'+label+'-games.png',fullPage:true,animations:'disabled'});
  await root.getByRole('button',{name:'View game history',exact:true}).click();await root.getByTestId('games-history-workspace').waitFor();
  await gameNav.getByRole('button',{name:'History',exact:true}).waitFor();
  assert.deepEqual(await gameNav.getByRole('button').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label'))),[...overviewLabels,'History']);
  assert.equal(await gameNav.getByRole('button',{name:'History',exact:true}).getAttribute('aria-current'),'page');
  await page.screenshot({path:out+'/'+label+'-history.png',fullPage:true,animations:'disabled'});
  await gameNav.getByRole('button',{name:'Overview',exact:true}).click();await next.waitFor();
  assert.deepEqual(await gameNav.getByRole('button').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label'))),overviewLabels);
  await page.goto(BASE+'/dashboard',{waitUntil:'domcontentloaded'});const home=page.getByTestId(role==='host'?'private-club-host-home':'private-club-player-home');await home.waitFor();
  assert.equal(await home.getByRole('heading',{name:'Game night',exact:true}).count(),1);assert.equal(await page.locator('.pkr-privateclub-original-host,.gn-player-next').count(),0,'No duplicate schedule implementation');
  await openCompleteOverview(page);
  if(role==='host'){await page.getByTestId('dual-dashboard').waitFor();await page.getByRole('button',{name:'Back to Home overview',exact:true}).click();await home.waitFor();}else{await page.getByTestId('my-session-record').waitFor();assert(await page.getByRole('region',{name:'My settlement payments'}).isVisible());await page.locator('.pkr-primary-sidebar:visible nav,.pkr-primary-bottom-nav:visible').getByRole('button',{name:'Home',exact:true}).click();await home.waitFor();}
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),'Home overflow');
  await page.screenshot({path:out+'/'+label+'-home.png',fullPage:true,animations:'disabled'});
  assert.deepEqual(errors,[]);console.log('PASS '+label,JSON.stringify(geometry));
 }catch(e){failures.push(label+': '+e.message);await page.screenshot({path:out+'/'+label+'-failed.png',fullPage:true}).catch(()=>{})}finally{await context.close()}
 }}finally{await browser.close()}if(failures.length)throw Error(failures.join('\n'));console.log('PASS production-brand shell, actual Home/Games/history, host/member access and layout')})().catch(e=>{console.error(e);process.exitCode=1});
