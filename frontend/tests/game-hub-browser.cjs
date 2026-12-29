'use strict';
// Compiled application: all requests are intercepted; no real game mutation.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,user,liveGame,playersFor,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='artifacts/game-hub';fs.mkdirSync(out,{recursive:true});
async function run(engine,role,width,theme){
 const browser=await engine.launch({headless:true}),ctx=await browser.newContext({viewport:{width,height:900},timezoneId:'Australia/Brisbane',serviceWorkers:'block',reducedMotion:'reduce'});
 const fixture=createFixture(),errors=[],writes=[];fixture.state.role=role;
 let format='cash',missing=false,failRefresh=false;
 await ctx.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_appearance_v1',theme);localStorage.setItem('pkr_personal_visual_style_v1','private-club')},{storage:initialStorage,theme});
 const page=await ctx.newPage();page.setDefaultTimeout(20000);await page.clock.setFixedTime(new Date(FIXED_TIME));page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),m=req.method();
  if(u.origin===BASE)return route.continue();if(u.origin!==API)return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS','vary':'Origin'};
  if(m==='OPTIONS')return route.fulfill({status:204,headers});
  if(m!=='GET'){writes.push(m+' '+u.pathname);return route.fulfill({status:403,headers,body:'Read-only synthetic fixture'})}
  try{
   let result=fixture.resolve(u,m,req.postData());
   if(u.pathname==='/games/'+liveGame.id){
    if(failRefresh)return route.fulfill({status:503,headers,contentType:'application/json',body:JSON.stringify({error:'Fixture unavailable'})});
    result={...result,format,players:result.players.map((p,i)=>({...p,...(missing&&i===0?{buy_in_total:null}:{})})),...(format==='tournament'?{eliminated_player_ids:[result.players[0].user_id]}:{})};
   }
   return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(result)});
  }catch{return route.fulfill({status:404,headers,contentType:'application/json',body:'{}'})}
 });
 const label=engine.name()+'-'+role+'-'+theme+'-'+width;
 const hub=page.getByTestId('game-hub'),detail=page.getByTestId('v5-game-detail');
 const capture=async name=>{await page.evaluate(()=>document.fonts.ready);const d=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));assert(d.document<=d.viewport+4,JSON.stringify(d));await page.screenshot({path:out+'/'+label+'-'+name+'.png',fullPage:true,animations:'disabled'})};
 try{
  await page.goto(BASE+'/games/'+liveGame.id);await hub.waitFor();assert.equal(await hub.getAttribute('data-state'),'live');
  const plan=hub.getByLabel('Saved seating plan');await plan.waitFor();assert.equal(await plan.getByRole('button').count(),liveGame.seats);
  if(role==='member'){await detail.getByRole('button',{name:'Watch Live Scores',exact:true}).waitFor();assert.equal(await page.getByTestId('hub-management').count(),0)}
  else{await detail.getByRole('button',{name:'Open Table',exact:true}).first().waitFor();assert.equal(await page.getByTestId('hub-management').evaluate(el=>el.open),false)}
  await plan.getByRole('button',{name:/^Seat 1:/}).click();const chosen=hub.getByTestId('hub-selected-seat');await chosen.waitFor();
  await chosen.getByRole('button',{name:playersFor(liveGame)[0].display_name,exact:true}).click();
  const person=hub.getByTestId('hub-selected-player');await person.waitFor();
  await person.getByRole('button',{name:'Close',exact:true}).click();
  await hub.getByLabel('Find a player').fill('not-a-fixture-name');assert.equal(await hub.locator('.result-row').count(),0);
  await hub.getByLabel('Find a player').fill('');assert.equal(await hub.locator('.result-row').count(),playersFor(liveGame).length);
  await hub.getByLabel('Filter players').selectOption('pending');assert.equal(await hub.locator('.result-row').count(),playersFor(liveGame).length);
  await hub.getByLabel('Filter players').selectOption('all');
  const tabs=detail.getByRole('navigation',{name:'Live game sections'});await tabs.getByRole('button',{name:'Overview',exact:true}).click();
  if(role!=='member'){
   await hub.getByTestId('hub-financials').getByText('Recorded in less out',{exact:true}).waitFor();
   const expected=playersFor(liveGame).reduce((sum,p)=>sum+p.buy_in_total,0)/100;
   const display=await hub.getByTestId('hub-financials').locator('.hub-key-values b').first().innerText();assert.equal(Number(display.replace(/[^0-9.-]/g,'')),expected);
   await capture('live');
   missing=true;await hub.getByRole('button',{name:'Refresh',exact:true}).click();
   await hub.getByTestId('hub-financials').getByText('Not recorded',{exact:true}).first().waitFor();
   assert((await hub.getByTestId('hub-financials').innerText()).includes('Missing values are not estimated.'));
   failRefresh=true;await hub.getByRole('button',{name:'Refresh',exact:true}).click();await hub.getByText(/Showing last checked records/).waitFor();failRefresh=false;
   format='tournament';missing=false;await hub.getByRole('button',{name:'Refresh',exact:true}).click();
   await hub.getByRole('heading',{name:'Tournament overview',exact:true}).waitFor();
   assert.equal(await hub.getByText('Recorded in less out',{exact:true}).count(),0);
   await capture('tournament');
  }else{assert.equal(await hub.getByText('Recorded in less out',{exact:true}).count(),0);await capture('member-live')}
  await tabs.getByRole('button',{name:'Activity',exact:true}).click();await hub.getByTestId('hub-activity').waitFor();
  assert.equal(writes.length,0);assert.deepEqual(errors,[]);console.log('PASS '+label+' live Game Hub, filters, saved seat drill-down, financial permissions and refresh');
 }finally{await ctx.close();await browser.close()}
}
(async()=>{for(const [engine,role,width,theme] of [[chromium,'host',1440,'dark'],[chromium,'cohost',390,'light'],[chromium,'member',320,'dark'],[webkit,'host',820,'light']])await run(engine,role,width,theme)})().catch(e=>{console.error(e);process.exitCode=1});
