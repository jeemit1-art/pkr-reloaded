'use strict';
// Actual compiled UI, synthetic authorised reads only. No network writes.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,user,upcoming,settled,playersFor,transfersFor,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='artifacts/v5-game-details';fs.mkdirSync(out,{recursive:true});
const money=s=>Number(s.replace(/[^0-9.-]/g,''));
async function run(browser,role,theme,width){
 const label=role+'-'+theme+'-'+width,fixture=createFixture();fixture.state.role=role;
 const ctx=await browser.newContext({viewport:{width,height:844},timezoneId:'Australia/Brisbane',serviceWorkers:'block',reducedMotion:'reduce'});
 const writes=[],errors=[];
 await ctx.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_appearance_v1',theme);localStorage.setItem('pkr_personal_visual_style_v1','private-club');},{storage:initialStorage,theme});
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===BASE)return route.continue();
  if(url.origin!==API)return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(req.method()!=='GET'){writes.push(url.pathname);return route.fulfill({status:403,headers,body:'Read-only verification'});}
  try{return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(fixture.resolve(url,req.method(),req.postData()))});}
  catch(e){return route.fulfill({status:404,headers,contentType:'application/json',body:JSON.stringify({error:String(e)})});}
 });
 const page=await ctx.newPage();page.setDefaultTimeout(10000);await page.clock.setFixedTime(new Date(FIXED_TIME));
 page.on('pageerror',e=>errors.push(e.message));
 const capture=async name=>{await page.evaluate(()=>document.fonts.ready);const size=await page.evaluate(()=>({screen:innerWidth,content:document.documentElement.scrollWidth}));assert(size.content<=size.screen+4,JSON.stringify(size));await page.screenshot({path:out+'/'+label+'-'+name+'.png',fullPage:true,animations:'disabled'});};
 try{
  await page.goto(BASE+'/games/'+upcoming.id);
  const detail=page.getByTestId('v5-game-detail');
  await detail.waitFor();
  assert.equal(await page.locator('[data-pkr-v5-owned="game-detail"]').count(),1,'Game Hub must have one owned page root');
  const plan=detail.getByLabel('Saved seating plan');await plan.waitFor();
  assert.equal(await plan.locator('.v5-plan-seat').count(),upcoming.seats);
  assert.equal(await plan.locator('.occupied').count(),playersFor(upcoming).length);
  assert.equal(await detail.locator('.summary-strip>*').count(),4);
  const start=detail.getByTestId('start-game-'+upcoming.id);
  if(role==='member')assert.equal(await start.count(),0);else await start.waitFor();
  await plan.getByRole('button',{name:/^Seat 1:/}).click();
  await detail.getByTestId('hub-selected-seat').waitFor();
  assert((await detail.getByTestId('hub-selected-seat').innerText()).includes(playersFor(upcoming)[0].display_name));
  await detail.getByTestId('hub-selected-seat').getByRole('button',{name:'Close',exact:true}).click();
  await detail.getByLabel('Filter RSVP responses').selectOption('maybe');
  assert.equal(await detail.locator('.hub-rsvp-row').count(),2);
  await detail.getByLabel('Filter RSVP responses').selectOption('all');
  await detail.getByLabel('Find a player').fill('no-such-fictional-player');
  assert.equal(await detail.locator('.saved-results .result-row').count(),0);
  await detail.getByLabel('Find a player').fill('');
  if(role==='member')assert.equal(await page.getByTestId('hub-management').count(),0);
  else {
    const management=detail.getByTestId('hub-management');
    await management.waitFor();
    assert.equal(await management.evaluate(el=>el.open),false,'Guarded host actions must remain collapsed inside the single page');
  }
  await capture('scheduled');
  await detail.getByRole('navigation',{name:'Scheduled game sections'}).getByRole('button',{name:'Attendance',exact:true}).click();
  const response=page.locator('[data-pkr-v5-owned="rsvp-response"]');await response.waitFor();
  await response.getByLabel('Your name').fill('Fixture player');
  await response.getByRole('button',{name:/Running late/}).click();
  const seating=response.getByLabel('Available seating');await seating.waitFor();
  assert.equal(await seating.getByRole('button').count(),upcoming.seats);
  const taken=seating.locator('button.taken');assert.equal(await taken.count(),playersFor(upcoming).length);
  for(const control of await taken.all())assert(await control.isDisabled(),'Reserved seats cannot be edited');
  const free=seating.locator('button:not(.taken)').first();await free.click();assert.equal(await seating.locator('button[aria-pressed="true"]').count(),1);
  assert(await response.getByRole('button',{name:/Confirm my RSVP/}).isEnabled());await capture('attendance-selection');
  await page.goto(BASE+'/games/'+settled[0].id);
  await detail.waitFor();const tabs=detail.getByRole('navigation',{name:'Game record sections'});await tabs.waitFor();
  assert.equal(await page.locator('[data-pkr-v5-owned="game-detail"]').count(),1);
  const shareAction=detail.getByRole('button',{name:'Share group-safe results',exact:true});
  if(role==='member')assert.equal(await shareAction.count(),0,'Members cannot open host-only group sharing');
  else {
    await shareAction.waitFor();
    assert.equal(await shareAction.count(),1,'Exactly one canonical group results action');
  }
  const totals=detail.getByLabel('Saved financial totals');await totals.waitFor();
  const amounts=await totals.locator('strong').allTextContents(),players=playersFor(settled[0]);
  assert.equal(Number(amounts[0]),players.length);
  assert.equal(money(amounts[1]),players.reduce((n,p)=>n+p.buy_in_total,0)/100);
  assert.equal(money(amounts[2]),players.reduce((n,p)=>n+p.cashout,0)/100);
  assert.equal(money(amounts[3]),settled[0].variance/100);
  assert.equal(await detail.locator('.saved-results .result-row').count(),players.length);
  await detail.getByLabel('Filter players').selectOption('positive');
  assert.equal(await detail.locator('.saved-results .result-row').count(),players.filter(p=>p.net>0).length);
  await detail.getByLabel('Filter players').selectOption('all');
  await detail.locator('.saved-results .result-row').first().click();
  await detail.getByTestId('hub-selected-player').waitFor();
  await detail.getByTestId('hub-selected-player').getByRole('button',{name:'Close',exact:true}).click();
  await capture('saved-overview');await tabs.getByRole('button',{name:'Bank records'}).click();
  assert.equal(await detail.locator('.v5-bank-row').count(),players.length);await capture('saved-bank');
  await tabs.getByRole('button',{name:'Settlements',exact:true}).click();
  const list=detail.locator('.saved-transfer-list');await list.waitFor();
  const authorised=transfersFor(settled[0]).filter(t=>role!=='member'||t.from===user.id||t.to===user.id);
  assert.equal(await list.locator('.saved-transfer-row').count(),authorised.length,'Members only see their own verified transfers');
  for(const t of authorised)assert((await list.innerText()).includes(t.from_name+' to '+t.to_name));
  if(role==='member')for(const t of transfersFor(settled[0]).filter(t=>t.from!==user.id&&t.to!==user.id))assert(!(await list.innerText()).includes(t.from_name+' to '+t.to_name),'Unrelated private transfer displayed');
  await capture('saved-transfers');await tabs.getByRole('button',{name:'Activity',exact:true}).click();await page.getByTestId('game-night-recap').waitFor();await capture('saved-activity');
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);console.log('PASS '+label+' real game details, seating, bank reconciliation and verified transfer scope');
 }finally{await ctx.close()}
}
(async()=>{const browser=await chromium.launch({headless:true}),errors=[];try{for(const role of ['host','cohost','member'])for(const [theme,width] of [['dark',390],['light',768],['dark',1440]]){try{await run(browser,role,theme,width)}catch(error){errors.push(role+'-'+theme+'-'+width+': '+error.message)}}}finally{await browser.close()}if(errors.length)throw Error(errors.join('\n'))})().catch(e=>{console.error(e);process.exitCode=1});
