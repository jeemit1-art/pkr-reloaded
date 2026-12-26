'use strict';
/* Only fictional local routes. No real game, payment or API mutation. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {BASE,API,room,upcoming,initialStorage,createFixture,FIXED_TIME}=require('../scripts/launch-fixture.cjs');
const target='/games/'+upcoming.id;
async function scenario(browser,{surface,role='host',status='scheduled',action='start',width=390}){
 const fixture=createFixture();fixture.state.role=role;
 let savedStatus=status,posts=0;
 const errors=[],unexpected=[];
 const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',timezoneId:'Australia/Brisbane'});
 await context.addInitScript(stored=>{for(const [k,v] of Object.entries(stored))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_visual_style_v1','private-club');},initialStorage);
 const page=await context.newPage();page.setDefaultTimeout(18000);await page.clock.setFixedTime(new Date(FIXED_TIME));
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname,method=req.method();
  if(url.origin===BASE)return route.continue();
  if(url.origin!==API)return route.abort();
  let data,code=200;
  try{
   if(method==='POST'&&p===target+'/start'){
    posts++;
    const body=JSON.parse(req.postData()||'{}');
    if(role==='member')throw Error('Player must not initiate a start');
    if(action==='failure'){code=409;data={error:'Server could not start the game'};}
    else if(action==='password'&&body.password!=='fixture-password'){code=401;data={error:'Wrong password'};}
    else{savedStatus='active';data={ok:true};}
   }else{
    data=fixture.resolve(url,method,req.postData());
    if(method==='GET'&&p===target)data={...data,status:savedStatus};
    if(method==='GET'&&p===target+'/rsvp-board')data={...data,game:{...data.game,status:savedStatus}};
    if(method==='GET'&&p==='/events/'+room.id+'/games')data=data.map(g=>g.id===upcoming.id?{...g,status:savedStatus}:g);
   }
  }catch(e){unexpected.push(String(e));code=404;data={error:'No synthetic fixture'};}
  await route.fulfill({status:code,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'},body:JSON.stringify(data)});
 });
 try{
  await page.goto(BASE+surface,{waitUntil:'domcontentloaded'});
  const control=page.locator('[data-testid="start-game-'+upcoming.id+'"]:visible');
  if(role==='member'||!['scheduled','lobby'].includes(status)){
   if(surface.endsWith('/rsvp'))await page.getByRole('heading',{name:room.name,exact:true}).waitFor();
   else await page.locator('.pkr-cf-game-ticket').first().waitFor();
   await page.waitForResponse(r=>r.url().endsWith('/events/'+room.id)&&r.status()===200,{timeout:3000}).catch(()=>{});
   assert.equal(await control.count(),0,'Non-host or closed game exposes start');
   assert.equal(posts,0);
  }else{
   await control.waitFor({state:'visible'});
   assert.equal(posts,0,'Opening a screen must not start a game');
   await control.click();
   if(action==='password'){
    await page.getByLabel('Game password',{exact:true}).fill('fixture-password');
    assert.equal(await page.evaluate(()=>localStorage.getItem('pkr_token')),initialStorage.pkr_token,'Game password challenge must not clear login');
    await control.click();
   }
   if(action==='failure'){
    await page.getByRole('alert').filter({hasText:'Server could not start the game'}).waitFor();
    assert.equal(new URL(page.url()).pathname,new URL(BASE+surface).pathname);
    assert.equal(savedStatus,status);
   }else{
    await page.waitForURL(url=>url.pathname===target+'/play');
    assert.equal(savedStatus,'active');
   }
   assert.equal(posts,action==='password'?2:1);
  }
  assert(!unexpected.some(e=>/Forbidden fixture mutation|Player must not initiate/.test(e)),unexpected.join('\n'));
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS',role,status,surface,action);
 }finally{await context.close();}
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const club='/events/'+room.id+'?tab=games';
  const night='/events/'+room.id+'?tab=night&game='+upcoming.id;
  for(const surface of [club,night,target+'/rsvp',target,target+'/lobby','/schedule?room='+room.id])await scenario(browser,{surface});
  await scenario(browser,{surface:target+'/rsvp',role:'cohost',status:'lobby'});
  await scenario(browser,{surface:target+'/rsvp',role:'member'});
  await scenario(browser,{surface:club,role:'member'});
  await scenario(browser,{surface:target+'/rsvp',status:'settled'});
  await scenario(browser,{surface:target+'/rsvp',action:'failure'});
  await scenario(browser,{surface:target,action:'password',width:1440});
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
