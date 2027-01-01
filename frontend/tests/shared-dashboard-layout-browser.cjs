'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit}=require('playwright');
const {reviewAndSaveLayout}=require('./shared-layout-browser-journey.cjs');
const {trackFixtureRequests,drainFixtureRequests}=require('./fixture-request-drain.cjs');
const {BASE,API,FIXED_TIME,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='artifacts/shared-dashboard-layout';fs.mkdirSync(out,{recursive:true});
async function run(engine,width,role){
 const browser=await engine.launch({headless:true}),fixture=createFixture(),errors=[],bad=[];
 fixture.state.role=role;let loseLayoutReply=role==='host';
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 await context.addInitScript(storage=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_home_view:v2','night');},initialStorage);
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method();
  if(url.origin===BASE)return route.continue();if(url.origin!==API)return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
  const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
  if(method==='OPTIONS')return send({});
  if(method==='PUT'&&url.pathname==='/events/'+room.id+'/dashboard-layout'&&role!=='host'){bad.push('unauthorised layout write');return send({error:'Forbidden'},403)}
  if(method!=='GET'&&!(method==='PUT'&&url.pathname==='/events/'+room.id+'/dashboard-layout')&&!(method==='POST'&&url.pathname==='/auth/device-session/start')){bad.push(method+' '+url.pathname);return send({error:'Unexpected write'},403)}
  try{const value=fixture.resolve(url,method,req.postData());if(loseLayoutReply&&method==='PUT'&&url.pathname==='/events/'+room.id+'/dashboard-layout'){loseLayoutReply=false;return route.abort()}return send(value)}catch(e){return send({error:String(e)},404)}
 });
 const page=await context.newPage();trackFixtureRequests(page,{base:BASE,api:API});page.setDefaultTimeout(20000);await page.clock.setFixedTime(new Date(FIXED_TIME));page.on('pageerror',e=>errors.push(e.message));
 const home=page.getByTestId(role==='member'?'private-club-player-home':'private-club-host-home');
 async function check(mode){
  await home.waitFor();await home.locator('xpath=self::*[@data-shared-layout="'+mode+'"]').waitFor();
  const geometry=await home.evaluate(el=>({summary:el.querySelector('[data-testid="shared-layout-summary"]').getBoundingClientRect().top,game:el.querySelector('[data-testid="shared-layout-game"]').getBoundingClientRect().top,records:el.querySelector('[data-testid="shared-layout-records"]').getBoundingClientRect().top,width:innerWidth,scroll:document.documentElement.scrollWidth,queues:[...el.querySelectorAll('.queue-row')].map(x=>x.innerText)}));
  assert(geometry.game<geometry.summary&&geometry.game<geometry.records,'Approved game hero must precede the summaries and records '+JSON.stringify(geometry));assert(mode==='command'?geometry.summary<geometry.records:geometry.records<geometry.summary,JSON.stringify(geometry));assert(geometry.scroll<=geometry.width+4);
  assert.equal(await home.getByTestId('shared-layout-summary').count(),1);
  if(mode==='live')assert.match(geometry.queues[0],/RSVP|Upcoming games/);
  await page.screenshot({path:out+'/'+engine.name()+'-'+role+'-'+width+'-'+mode+'.png',fullPage:true,animations:'disabled'});
 }
 try{
  await page.goto(BASE+'/account#settings-club');
  const settings=page.getByTestId('pkr-room-appearance'),options=settings.getByRole('group',{name:'Poker room appearance choices'});
  await options.locator('button[aria-pressed="true"]').waitFor();
  const command=options.getByRole('button',{name:/Command Centre/}),live=options.getByRole('button',{name:/Live Poker/});
  if(role==='host'){
   await live.click();const preview=settings.getByRole('region',{name:'Dashboard layout preview'});await preview.getByText('Unsaved preview: Live Poker',{exact:true}).waitFor();
   assert.equal(fixture.state.writes.length,0,'Preview never changes saved club layout');assert.equal(await settings.getAttribute('data-layout'),'command');
   assert.deepEqual(await preview.locator('li>span:last-child').allTextContents(),['Current or next game and attendance actions','Upcoming games and latest results','Club overview and personal payment summaries']);
   await preview.getByRole('button',{name:'Cancel preview',exact:true}).click();assert.equal(fixture.state.writes.length,0);assert.equal(await command.getAttribute('aria-pressed'),'true');
   assert.equal(await reviewAndSaveLayout(settings,'live'),true);
   assert.equal(fixture.state.writes.length,1);assert.equal(await live.getAttribute('aria-pressed'),'true');
   await drainFixtureRequests(page);await settings.getByRole('link',{name:'View dashboard'}).click();await check('live');
   await drainFixtureRequests(page);await page.reload();await check('live');
   await drainFixtureRequests(page);await page.goto(BASE+'/account#settings-club');assert.equal(await reviewAndSaveLayout(settings,'command'),true);
   await drainFixtureRequests(page);await settings.getByRole('link',{name:'View dashboard'}).click();await check('command');
   assert.equal(fixture.state.writes.length,2);
  }else{
   assert.equal(await command.isEnabled(),false);assert.equal(await live.isEnabled(),false);assert.equal(await settings.getByRole('button',{name:'Save shared layout',exact:true}).count(),0);await settings.getByRole('region',{name:'Dashboard layout preview'}).getByText('Current layout: Command Centre',{exact:true}).waitFor();
   await settings.getByRole('link',{name:'View dashboard'}).click();await check('command');
   fixture.state.layout='live';await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await check('live');
   assert.equal(fixture.state.writes.length,0);
  }
  assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_home_view:v2')),'night');
  assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);
  console.log('PASS '+engine.name()+' '+role+' '+width+' confirmed layout, real Home order and role permissions');
 }finally{await context.close();await browser.close()}
}
(async()=>{for(const [engine,width,role] of [[chromium,1440,'host'],[webkit,390,'host'],[chromium,390,'member'],[webkit,820,'cohost']])await run(engine,width,role)})().catch(e=>{console.error(e);process.exitCode=1});
