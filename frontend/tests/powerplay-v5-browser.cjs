'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,members,initialStorage,createFixture,settled,playersFor}=require('../scripts/launch-fixture.cjs');
const out='artifacts/powerplay-v5';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true}),failures=[];
try{for(const role of ['host','member'])for(const theme of ['dark','light'])for(const width of [390,768,1440]){
 const label=role+'-'+theme+'-'+width,fixture=createFixture();fixture.state.role=role;
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane',reducedMotion:'reduce'});
 await ctx.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme)},{storage:initialStorage,theme});
 const requests=[],blocked=[];
 await ctx.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin===BASE)return route.continue();if(u.origin!==API)return route.abort();
 const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS'};
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});if(req.method()!=='GET'){blocked.push(u.pathname);return route.fulfill({status:403,headers,body:'Read-only fixture'});}
 requests.push(u.pathname);try{return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(fixture.resolve(u,req.method(),req.postData()))})}catch{return route.fulfill({status:404,headers,contentType:'application/json',body:'{}'})}});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(18000);await page.clock.setFixedTime(new Date(FIXED_TIME));
 const geometry=async()=>{const g=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert(g.scroll<=g.width+4,JSON.stringify(g));};
 try{
  await page.goto(BASE+'/results?room='+room.id,{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Club leaderboard',exact:true}).waitFor();
  await page.getByRole('button',{name:'Standings',exact:true}).click();
  const player=page.getByRole('button',{name:/Jordan Lee/}).first();await player.waitFor();await page.screenshot({path:out+'/'+label+'-results.png',fullPage:true,animations:'disabled'});await geometry();
  await player.click();const profile=page.locator('[data-workspace="player-profile"]');await profile.getByRole('heading',{name:'Jordan Lee',exact:true}).waitFor();
  const nav=profile.getByRole('navigation',{name:'Player profile sections'});
  assert.equal(await nav.getByRole('button').count(),role==='host'?4:3);
  await profile.getByRole('region',{name:'Player performance chart'}).waitFor();await geometry();
  await page.screenshot({path:out+'/'+label+'-profile.png',fullPage:true,animations:'disabled'});
  await nav.getByRole('button',{name:'Financials',exact:true}).click();
  await profile.getByRole('heading',{name:'Recorded game financials'}).waitFor();
  assert(await profile.getByRole('heading',{name:'Monthly breakdown'}).isVisible());
  assert(!((await profile.getByRole('button',{name:/^Net result/}).innerText()).includes('—')),'Verified totals must be available');
  await geometry();await page.screenshot({path:out+'/'+label+'-financials.png',fullPage:true,animations:'disabled'});
  await nav.getByRole('button',{name:'Game history',exact:true}).click();await profile.getByRole('heading',{name:'Individual game records'}).waitFor();
  const search=profile.getByLabel('Find a saved game');await search.fill('nonexistent-synthetic-game');assert(await profile.getByRole('heading',{name:'No matching games'}).isVisible());await search.fill('');
  assert(await profile.getByText('Buy-ins',{exact:true}).count()>0);
  assert.equal(await profile.getByRole('button',{name:'Export selected period CSV'}).count(),role==='host'?1:0);
  if(role==='host'){await nav.getByRole('button',{name:'Settlements',exact:true}).click();await profile.getByRole('heading',{name:'Settlement records',exact:true}).waitFor();await profile.getByRole('button',{name:'Open payment workspace'}).waitFor();await geometry();await page.screenshot({path:out+'/'+label+'-settlements.png',fullPage:true,animations:'disabled'});}
  else assert(!requests.some(x=>/settlement-ledger/.test(x)),'Other member profile must not load the private ledger');
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);assert.equal(fixture.state.writes.length,0);console.log('PASS '+label);
 }catch(e){failures.push(label+': '+e.message);await page.screenshot({path:out+'/'+label+'-failed.png',fullPage:true}).catch(()=>{});}finally{await ctx.close()}
}}finally{await browser.close()}if(failures.length)throw Error(failures.join('\n'));console.log('PASS Power Play V5 real-record profiles: 12 role/theme/viewport combinations, no writes')})().catch(e=>{console.error(e);process.exitCode=1});
