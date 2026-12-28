'use strict';
/* Check the single approved PKR brand in actual Games/RSVP UI using synthetic records.
   No production calls, no imaginary casino imagery. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright');
const {BASE,API,room,createFixture,initialStorage,FIXED_TIME}=require('../scripts/launch-fixture.cjs');
const output=path.resolve(__dirname,'../../artifacts/pkr-official-brand');
fs.mkdirSync(output,{recursive:true});
const sizes=[{name:'small',width:320,height:700},{name:'iphone',width:430,height:932},{name:'tablet',width:768,height:1024},{name:'desktop',width:1440,height:900}];
async function runOne(browser,engine,viewport,{style='private-club',role='host',empty=false,mode='dark'}={}){
 const fixture=createFixture();fixture.state.role=role;
 const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},serviceWorkers:'block',
  reducedMotion:'reduce',locale:'en-AU',timezoneId:'Australia/Brisbane',isMobile:viewport.width<=430,hasTouch:viewport.width<=430});
 await context.addInitScript(({stored,style,mode})=>{
  for(const [key,value] of Object.entries(stored))localStorage.setItem(key,value);
  localStorage.setItem('pkr_personal_visual_style_v1',style);
  localStorage.setItem('pkr_personal_appearance_v1',mode);
  if(innerWidth<=430)Object.defineProperty(navigator,'standalone',{configurable:true,get:()=>true});
 },{stored:initialStorage,style,mode});
 const unexpected=[];
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===BASE)return route.continue();
  if(url.origin!==API)return route.abort('blockedbyclient');
  if(empty&&url.pathname==='/events/'+room.id+'/games'&&request.method()==='GET')
   return route.fulfill({status:200,contentType:'application/json',body:'[]',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'}});
  try{const data=fixture.resolve(url,request.method(),request.postData());
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data),
    headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'}});
  }catch(error){unexpected.push(error.message);return route.fulfill({status:404,contentType:'application/json',body:'{"error":"Fictional fixture unavailable"}'});}
 });
 const page=await context.newPage();page.setDefaultTimeout(20000);
 await page.clock.setFixedTime(new Date(FIXED_TIME));
 page.on('pageerror',error=>unexpected.push('Browser: '+error.message));
 try{
  await page.goto(BASE+'/events/'+room.id+'?tab=games',{waitUntil:'domcontentloaded'});
  const games=page.getByTestId('private-club-games');await games.waitFor({state:'visible'});
  const hero=games.locator('[data-pkr-v5-owned="games"] > [data-pkr-workspace-heading]');await hero.waitFor({state:'visible'});
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('html').getAttribute('data-pkr-personal-style'),'private-club','Older casino preference must not change design');
  assert.equal(await page.locator('html').getAttribute('data-pkr-personal-theme'),mode==='light'?'light':'dark','Stored colour mode must be honoured without changing the official PKR brand');
  const nav=games.locator('.pkr-ed-game-navigation button');
  assert.equal(await nav.count(),role==='host'?4:3,'One overview, RSVP and calendar navigation, with Hosting tools only for hosts');
  const visual=await page.evaluate(()=>{
   const hero=document.querySelector('[data-pkr-v5-owned="games"]>[data-pkr-workspace-heading]'),title=hero?.querySelector('h1');
   const metrics=[...document.querySelectorAll('.pkr-cf-hero-metrics button')];
   const buttons=[...document.querySelectorAll('.pkr-ed-game-navigation button,[data-workspace="games"] [data-pkr-workspace-action]')].filter(el=>{
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.display!=='none';
   });
   const art=[...document.querySelectorAll('.pkr-cf-hero-photo,.pkr-cf-tabletop,.pkr-casino-stage-art')].filter(el=>{
    const s=getComputedStyle(el),r=el.getBoundingClientRect();return s.display!=='none'&&r.width>0&&r.height>0;
   });
   return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,
    banner:hero?getComputedStyle(hero).backgroundColor:null,
    bannerImage:hero?getComputedStyle(hero).backgroundImage:null,
    heading:title?.textContent||'',
    headingFont:title?getComputedStyle(title).fontFamily:null,
    metrics:metrics.map(el=>el.innerText.trim()),
    art:art.length,
    issues:buttons.flatMap(el=>{const r=el.getBoundingClientRect();
     const tab=el.matches('.v5-owned-tabs .tab'),link=el.matches('.btn.link');
     // The refinement requires 44px header actions at every viewport;
     // preserve the original quiet-link and tab geometry outside that scope.
     const headerAction=!!el.closest('.page-head .head-actions');
     const minHeight=tab?(innerWidth<=800?44:43):headerAction?44:link?38:43;
     const minWidth=tab?parseFloat(getComputedStyle(el).fontSize)*2:44;
     return r.width<minWidth||r.height<minHeight-0.5||r.left< -2||r.right>innerWidth+2||el.scrollWidth>el.clientWidth+4||el.scrollHeight>el.clientHeight+4?
      [{name:el.textContent?.trim().slice(0,45),width:r.width,height:r.height,minHeight,minWidth,left:r.left,right:r.right}]:[];
    })};
  });
  assert(visual.documentWidth<=viewport.width+3,'Horizontal page overflow: '+JSON.stringify(visual));
  assert.equal(visual.banner,'rgba(0, 0, 0, 0)','No coloured banner: '+JSON.stringify(visual));
  assert.equal(visual.bannerImage,'none','No abstract hero image');
  assert.equal(visual.heading.trim(),'Games','Functional Games heading');
  assert(/Inter|bodyFont/i.test(visual.headingFont),'Bundled sharp typography');
  assert.equal(visual.art,0,'No casino props or illustrated poker-table scenery');
  assert.equal(visual.issues.length,0,'All Game buttons remain readable: '+JSON.stringify(visual.issues));
  assert.equal(visual.metrics.length,0,'Duplicate header counts must not return');
  assert.deepEqual(await nav.evaluateAll(items=>items.map(el=>el.getAttribute('aria-label'))),role==='host'?['Overview','RSVPs & Sharing','Calendar','Hosting tools']:['Overview','RSVPs & Sharing','Calendar']);
  assert(await games.getByRole('button',{name:'View game history',exact:true}).isVisible(),'The saved history remains discoverable on Overview');
  if(role!=='host')assert.equal(await page.getByRole('region',{name:'Hosting tools',exact:true}).count(),0,'No host tools for members');
  assert.equal(await games.locator('.pkr-ed-game-navigation>button[aria-current="page"]').count(),1,'One selected destination');
  const image=engine+'-'+viewport.name+'-'+style+'-'+role+(empty?'-empty':'')+'.png';
  await page.screenshot({path:path.join(output,image),fullPage:false});
  if(empty){
   const emptyBlock=games.locator('[data-pkr-empty-state="games"]');
   await emptyBlock.waitFor({state:'visible'});
   assert.equal(await emptyBlock.locator('img').count(),0,'Empty state should not repeat navigation branding');
   assert((await emptyBlock.locator('p').innerText()).trim().length>0,'Approved empty state gives a meaningful next step');
   assert(await emptyBlock.getByRole('heading',{name:'No upcoming games',exact:true}).isVisible(),'Clear empty-state message');
   const emptyAction=emptyBlock.getByRole('button',{name:role==='host'?'Schedule a game':'Open calendar',exact:true});
   await emptyAction.waitFor();assert(await emptyAction.isEnabled(),'The new empty state has an operable primary action');
   if(role==='host')assert(await emptyBlock.getByRole('button',{name:'Use a saved template',exact:true}).isVisible());
   else assert.equal(await emptyBlock.getByRole('button',{name:'Use a saved template',exact:true}).count(),0);
   assert(await emptyBlock.locator('svg').evaluateAll(nodes=>nodes.every(node=>node.closest('button'))),'Only functional action icons in the empty state');
   const action=role==='host'?games.locator('[data-pkr-workspace-heading] [data-pkr-workspace-action="primary"]'):games.getByRole('region',{name:'Upcoming games',exact:true}).getByRole('button',{name:'Calendar',exact:true});
   await action.waitFor({state:'visible'});
   const button=await action.evaluate(el=>({bg:getComputedStyle(el).backgroundColor,ink:getComputedStyle(el).color,height:el.getBoundingClientRect().height}));
   if(role==='host'){assert.equal(button.bg,'rgb(199, 255, 58)','Primary action uses mode-aware sage');assert.equal(button.ink,'rgb(11, 13, 20)','Primary action has readable ink');}
   else{assert.equal(button.bg,'rgba(0, 0, 0, 0)','Member calendar is a quiet secondary action');assert.equal(button.ink,mode==='light'?'rgb(51, 65, 85)':'rgb(199, 255, 58)','Member action has readable dark text');}
   if(role==='host')assert(button.height>=44&&button.height<=60,'Refined empty-state host action must have a 44–60px touch target: '+JSON.stringify(button));
   else assert(Math.abs(button.height-38)<=1,'Original quiet calendar action height: '+JSON.stringify(button));
   await action.click();
   if(role==='host')await page.getByRole('heading',{name:'Schedule a game',exact:true}).waitFor({state:'visible'});
   else await page.waitForURL(url=>url.pathname==='/schedule',{timeout:12000});
  }else{
   assert(await games.locator('[data-pkr-session]').count()>0,'Actual game record tickets must render');
   if(role==='host'){
    const manage=games.locator('[data-pkr-manage-game]').first();
    assert(await manage.locator('summary').isVisible(),'Host tools must be discoverable');
    assert.equal(await manage.evaluate(el=>el.open),false,'Secondary controls start collapsed');
    await manage.locator('summary').click();
    for(const name of ['RSVP settings','Quick seat','Cancel game'])assert(await manage.getByRole('button',{name,exact:true}).isVisible(),'Missing host action '+name);
    await manage.locator('summary').click();
    assert(await games.locator('[data-testid^="start-game-"]').first().isVisible(),'Start Game must remain primary');
    await games.locator('.pkr-ed-game-navigation button[aria-current="page"]').waitFor();
    await games.locator('[data-pkr-workspace-heading] [data-pkr-workspace-action="primary"]').click();
    await page.getByRole('heading',{name:'Schedule a game',exact:true}).waitFor({state:'visible'});
   }
  }
  assert.deepEqual(unexpected,[],'Unexpected script error / API write');
  return image;
 }finally{await context.close();}
}
async function run(){
 const outputs=[];
 const chromiumBrowser=await chromium.launch({headless:true});
 try{
  for(const viewport of sizes)outputs.push(await runOne(chromiumBrowser,'chromium',viewport));
  outputs.push(await runOne(chromiumBrowser,'chromium',sizes[1],{style:'luxe',mode:'light',role:'member',empty:true}));
  outputs.push(await runOne(chromiumBrowser,'chromium',sizes[1],{style:'tournament',empty:true}));
 }finally{await chromiumBrowser.close();}
 const webkitBrowser=await webkit.launch({headless:true});
 try{outputs.push(await runOne(webkitBrowser,'webkit',sizes[1],{style:'neon'}));}
 finally{await webkitBrowser.close();}
 console.log('PASS official PKR browser: single brand, all devices, real records and game controls, no abstract imagery; '+outputs.length+' snapshots');
}
run().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
