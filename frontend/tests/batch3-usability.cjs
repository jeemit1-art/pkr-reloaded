'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright');
const {fixtures,room}=require('./single-header-responsive.cjs');
const {startFixtureTransport}=require('./fixture-https-transport.cjs');
const BASE='http://127.0.0.1:3000',API='https://pkr-reloaded-worker-staging.jeemit1.workers.dev';
const out=path.resolve(__dirname,'../../artifacts/batch3-usability');fs.mkdirSync(out,{recursive:true});
async function check(engine,width,height,mode){
 const errors=[];
 const transport=engine===webkit?await startFixtureTransport({base:BASE,api:API,resolve:(url,method)=>fixtures(url,method),onFailure:e=>errors.push(e.message)}):null;
 let browser;
 try{
  browser=await engine.launch(transport?{headless:true,proxy:transport.proxy}:{headless:true});
  const context=await browser.newContext({viewport:{width,height},colorScheme:mode,serviceWorkers:'block',...(transport?{ignoreHTTPSErrors:true}:{})});
  await context.addInitScript(mode=>{localStorage.setItem('pkr_token','synthetic-only-session');localStorage.setItem('pkr_personal_visual_style_v1','standard');localStorage.setItem('pkr_personal_appearance_v1',mode)},mode);
  if(!transport)await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===BASE)return route.continue();
   if(url.origin!==API)return route.abort();
   const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const data=fixtures(url,req.method());
   await route.fulfill({status:data.error?404:200,contentType:'application/json',headers,body:JSON.stringify(data)});
  });
  const page=await context.newPage();page.setDefaultTimeout(22000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(BASE+'/schedule?room='+encodeURIComponent(room.id),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(m=>document.documentElement.dataset.pkrPersonalTheme===m,mode);
  await page.getByRole('heading',{name:'Games',exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.v5-schedule-frame .eyebrow')?.textContent?.includes('Friday Night Poker'));
  const calendar=page.getByRole('region',{name:'Scrollable month calendar'});await calendar.waitFor({state:'visible'});
  const days=calendar.getByRole('button');await days.first().waitFor({state:'visible'});
  assert((await days.count())>=28,'Saved month must render at least 28 real days');
  const geometry=await days.first().evaluate(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height}));
  assert(geometry.w>=43&&geometry.h>=44,'Calendar touch target '+JSON.stringify(geometry));
  await days.last().click();
  await page.getByRole('button',{name:/Clear selected date/}).waitFor({state:'visible'});
  await page.getByRole('button',{name:/Clear selected date/}).click();
  const strip=page.getByRole('navigation',{name:'Games sections'});await strip.waitFor();
  assert.equal(await strip.getAttribute('data-pkr-batch3-tabs'),'true');
  const tabs=strip.getByRole('button');await tabs.first().focus();await page.keyboard.press('End');
  assert(await tabs.last().evaluate(el=>document.activeElement===el),'End moves focus to final real section');
  assert(await tabs.last().evaluate(el=>{const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return r.left>=p.left-2&&r.right<=p.right+2}),'Last section fully visible');
  await page.keyboard.press('Home');assert(await tabs.first().evaluate(el=>document.activeElement===el),'Home moves focus to first section');
  await page.setViewportSize({width:height,height:width});
  await page.waitForFunction(()=>{const active=document.activeElement;if(!active?.closest('[data-pkr-batch3-tabs]'))return false;const r=active.getBoundingClientRect(),p=active.parentElement.getBoundingClientRect();return r.left>=p.left-2&&r.right<=p.right+2});
  await page.setViewportSize({width,height});
  const input=page.getByRole('searchbox',{name:'Search room, place or time'});await input.fill('fictional');assert.equal(await input.inputValue(),'fictional');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'No document-level horizontal overflow');
  await page.screenshot({path:path.join(out,engine.name()+'-'+width+'x'+height+'-'+mode+'.png'),fullPage:true});
  assert.deepEqual(errors,[]);console.log('PASS '+engine.name()+' '+width+'x'+height+' '+mode+' calendar, keyboard navigation, search and page overflow');
  await context.close();
 }finally{try{await browser?.close()}finally{await transport?.close()}}
}
(async()=>{const failures=[];for(const engine of [chromium,webkit])for(const [width,height] of [[320,700],[360,780],[390,844],[844,390],[768,1024],[1024,768]])for(const mode of ['light','dark'])try{await check(engine,width,height,mode)}catch(e){const detail=engine.name()+' '+width+'x'+height+' '+mode+': '+e.stack;failures.push(detail);console.error(detail)}assert.deepEqual(failures,[]);})().catch(e=>{console.error(e);process.exitCode=1});
