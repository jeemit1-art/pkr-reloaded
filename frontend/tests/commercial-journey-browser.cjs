'use strict';
// Browser acceptance with fictional local API responses. No external payment,
// authentication, database, support mail or gameplay record is contacted.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict');
const {BASE,API,FIXED_TIME,room,user,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const stamp=Date.parse(FIXED_TIME)/1000;
async function run(engine,width,height){
 const browser=await engine.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width,height},serviceWorkers:'block',locale:'en-AU',timezoneId:'Australia/Brisbane'});
 const fixture=createFixture(),errors=[],writes=[];
 // Track fresh traffic, not the document's previously achieved networkidle
 // lifecycle event. Client-side transitions can start new reads afterwards.
 const pending=new Set();let lastTraffic=Date.now();
 const tracked=req=>{const origin=new URL(req.url()).origin;return origin===BASE||origin===API;};
 ctx.on('request',req=>{if(tracked(req)){pending.add(req);lastTraffic=Date.now();}});
 const finished=req=>{if(pending.delete(req))lastTraffic=Date.now();};
 ctx.on('requestfinished',finished);
 ctx.on('requestfailed',finished);
 let person={...user,plan:'trial',is_active:false,has_payment:false,billing_portal_available:false,plan_expires_at:null},role='host',empty=false;
 let reads=0;
 await ctx.addInitScript(stored=>{for(const [k,v] of Object.entries(stored))localStorage.setItem(k,v);},{...initialStorage});
 const page=await ctx.newPage();page.setDefaultTimeout(20000);
 await page.clock.setFixedTime(new Date(FIXED_TIME));
 page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),p=u.pathname,m=req.method();
  if(u.origin===BASE)return route.continue();
  if(u.origin!==API)return route.abort();
  const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS','vary':'Origin'};
  if(m==='OPTIONS')return route.fulfill({status:204,headers});
  let result,status=200;
  try{
   if(p==='/auth/me'&&m==='GET'){reads++;result={...person};}
   else if(p==='/billing/plan'&&m==='GET')result={...person,new_checkout_available:false,max_groups:1,max_seats:9};
   else if(p==='/events'&&m==='GET')result=[{...room,role,game_count:empty?0:room.game_count}];
   else if(p==='/events/'+room.id+'/games'&&empty)result=[];
   else if(p==='/events/'+room.id+'/history'&&empty)result=[];
   else if(p==='/events/'+room.id+'/leaderboard'&&empty)result=[];
   else if(p==='/billing/checkout'||p==='/billing/portal'){writes.push(m+' '+p);status=503;result={error:'Synthetic billing disabled'};}
   else {fixture.state.role=role;result=fixture.resolve(u,m,req.postData());}
  }catch{status=404;result={error:'No fictional record'};}
  return route.fulfill({status,contentType:'application/json',body:JSON.stringify(result),headers});
 });
 // In WebKit, abandoning a document while intercepted cross-origin reads
 // are pending can raise Load failed/access-control errors. Let each actual
 // screen settle before changing fixture state or navigating again. Retain
 // the existing zero page-error and no-billing-mutation assertions.
 const settle=async()=>{
  await page.waitForLoadState('domcontentloaded',{timeout:20000});
  const deadline=Date.now()+20000;
  // Require a continuous quiet window starting now, even on the same document.
  lastTraffic=Date.now();
  while(pending.size||Date.now()-lastTraffic<750){
   if(Date.now()>deadline)throw Error('Navigation barrier timed out: '+[...pending].map(req=>req.method()+' '+new URL(req.url()).pathname).join(', '));
   await new Promise(resolve=>setTimeout(resolve,50));
  }
 };
 const accountReady=async()=>{
  if(new URL(page.url()).hash==='#settings-appearance'){await page.getByTestId('personal-appearance').locator('button[aria-pressed="true"]').waitFor({state:'visible'});await page.getByRole('link',{name:'Open complete overview',exact:true}).waitFor();await settle();return;}
  const saved=page.getByTestId('pkr-room-appearance');
  await saved.locator('button[aria-pressed="true"]').waitFor({state:'visible'});
  assert.equal(await saved.getAttribute('data-room-id'),room.id,'Settings loaded the selected fictional club');
  assert.equal(await saved.getByRole('alert').count(),0,'Saved club settings must load without errors');
  await settle();
 };
 const visit=async path=>{await settle();await page.goto(BASE+path,{waitUntil:'domcontentloaded'});};
 try{
  await visit('/dashboard?upgraded=1&keep=synthetic&room='+room.id);
  const notice=page.getByTestId('billing-return');
  await notice.getByRole('heading',{name:'Subscription confirmation pending'}).waitFor();
  assert.equal(await notice.getByText('Your saved host access is active').count(),0);
  assert(reads>=2,'Return must read saved account');
  await settle();
  person={...person,plan:'pro',is_active:true,has_payment:true,billing_portal_available:true,plan_expires_at:stamp+86400};
  await notice.getByRole('button',{name:'Check saved status'}).click();
  await notice.getByRole('heading',{name:'Your saved host access is active'}).waitFor();
  await settle();
  await notice.getByRole('button',{name:'Dismiss'}).click();
  await notice.waitFor({state:'detached'});
  await page.waitForURL(url=>!url.searchParams.has('upgraded')&&!url.searchParams.has('upgrade_cancelled'));
   assert.equal(new URL(page.url()).searchParams.get('keep'),'synthetic');
   await settle();await page.reload({waitUntil:'networkidle'});
   assert.equal(new URL(page.url()).searchParams.has('upgraded'),false);
   await notice.waitFor({state:'detached'});
  // Existing failed-renewal account retains its billing path even as a free-tier host.
  await settle();person={...person,plan:'trial',is_active:false};
  await visit('/account#pkr-account-room-appearance');
  await accountReady();
  await page.getByRole('navigation',{name:'Account sections'}).getByRole('button',{name:'Subscription',exact:true}).click();
  await page.getByRole('button',{name:/Billing, invoices & cancellation/}).waitFor();
  // Explicit intent can show a plan dialog but never opens checkout automatically.
  await settle();person={...person,has_payment:false,billing_portal_available:false,plan_expires_at:null};
  await visit('/dashboard?subscribe=starter');
  const dialog=page.getByRole('dialog',{name:'Choose a PKR plan'});
  await dialog.getByText('New subscriptions are not currently available. Existing billing records remain accessible.').waitFor();
  const subscribe=dialog.getByRole('button',{name:'Subscribe →'});
  assert.equal(await subscribe.count(),2);assert.equal(await subscribe.first().isEnabled(),false);
  await dialog.getByRole('button',{name:'Maybe later'}).click();
  // Actual saved first room, no scheduled games; eligible free first game gets guide.
  await settle();person={...person,is_active:true,free_game_available:true};empty=true;
  await visit('/dashboard');
  await page.getByTestId('private-club-host-home').waitFor({state:'visible'});
  await settle();
  await require('./v5-home-navigation.cjs').openCompleteOverview(page,{beforeLeavingAccount:accountReady});
  const guide=page.getByTestId('first-game-guide');
  await guide.getByRole('button',{name:'Schedule game'}).waitFor();
  assert.equal(await guide.getByRole('button',{name:'Invite players'}).count(),1);
  await settle();
  await guide.getByRole('button',{name:'Invite players'}).click();
  await page.waitForURL('**/events/'+room.id+'?tab=members&view=invite');
  await settle();role='member';person={...person,is_active:false,free_game_available:false};
  await visit('/dashboard');
  await page.getByTestId('player-dashboard').waitFor();
  assert.equal(await page.getByTestId('first-game-guide').count(),0);
  assert.equal(await page.getByRole('button',{name:'Upgrade Now'}).count(),0);
  await visit('/support');
  await page.getByRole('heading',{name:'How can we help?'}).waitFor();
  const supportLink=page.getByRole('link',{name:'Email PKR support',exact:true});
  await supportLink.waitFor();
  assert.equal(await supportLink.getAttribute('href'),'mailto:support@mypkr.app?subject=PKR%20support');
  for(const [url,heading] of [['/terms','Terms of Service'],['/privacy','Privacy Policy'],['/responsible-use','Responsible use']]){
   await visit(url);
   await page.getByRole('heading',{name:heading,exact:true,level:1}).waitFor();
   if(url==='/responsible-use')await page.getByText('Pre-launch information:',{exact:true}).waitFor();
   else{
    await page.getByText('Indi4 Pty Ltd (ABN 81 144 078 053)',{exact:false}).first().waitFor();
    assert.equal(await page.locator('a[href^="mailto:support@mypkr.app"]').count()>0,true);
    if(url==='/privacy')await page.getByRole('heading',{name:'Information from Google sign-in',exact:true}).waitFor();
   }
   await page.getByRole('link',{name:'Account deletion',exact:true}).last().waitFor();
   const d=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
   assert(d.scroll<=d.width+4,'Legal page overflows');
  }
  await page.getByRole('link',{name:'1800 858 858',exact:true}).waitFor();
  await settle();
  assert.equal(writes.length,0,'No billing mutation is allowed');
  assert.equal(errors.length,0,errors.join('\n'));
  const dimensions=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert(dimensions.scroll<=dimensions.width+4,'Support page overflows');
  console.log('PASS '+engine.name()+' '+width+'px: pending/verified return, failed renewal, disabled checkout, first-room guide, invited player and support');
 }finally{await ctx.close();await browser.close();}
}
(async()=>{await run(chromium,390,844);await run(webkit,820,1000)})().catch(e=>{console.error(e);process.exitCode=1});
