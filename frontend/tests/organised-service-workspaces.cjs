'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const widths=(process.env.PKR_WIDTHS||'320,390,768,1440,2200').split(',').map(Number);
const roles=(process.env.PKR_ROLES||'host,member').split(',');
const themes=(process.env.PKR_THEMES||'dark,light').split(',');
const out='/tmp/pkr-services-tests';fs.mkdirSync(out,{recursive:true});
const areas=['my-profile','appearance','devices','notifications','profile','privacy','club'];
const cases=[];
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for(const role of roles)for(const theme of themes)for(const width of widths){
   const label=role+' '+theme+' '+width;
   const context=await browser.newContext({viewport:{width,height:width<500?873:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU',timezoneId:'Australia/Brisbane'});
   const fixture=createFixture();fixture.state.role=role;
   const resolveFixture=(url,method,body)=>{
    if(url.pathname==='/notifications/preferences')return {available:true,preferences:[{category:'game',enabled:true},{category:'payment',enabled:true}]};
    if(url.pathname==='/notifications/quiet-hours')return {available:true,quiet:null};
    return fixture.resolve(url,method,body);
   };
   await context.addInitScript(({stored,theme})=>{
    Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));
    localStorage.setItem('pkr_personal_visual_style_v1','private-club');
    localStorage.setItem('pkr_personal_appearance_v1',theme);
   },{stored:initialStorage,theme});
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===BASE)return route.continue();
    if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();
    try{return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'},body:JSON.stringify(resolveFixture(url,req.method(),req.postData()))})}
    catch(e){return route.fulfill({status:404,contentType:'application/json',body:'{"error":"Synthetic endpoint unavailable"}'})}
   });
   const page=await context.newPage();page.setDefaultTimeout(12000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const save=async name=>{if([390,1440].includes(width)&&role==='host')await page.screenshot({path:out+'/'+label.replaceAll(' ','-')+'-'+name+'.png',animations:'disabled'}).catch(()=>{});};
   async function check(name,fn){try{await fn();cases.push({label,name,pass:true});console.log('PASS '+label+' '+name)}catch(e){cases.push({label,name,pass:false,error:e.message});console.log('FAIL '+label+' '+name+': '+e.message.slice(0,700))}}
   async function fits(selector){
    const g=await page.locator(selector).first().evaluate(e=>{const r=e.getBoundingClientRect(),sidebar=document.querySelector('.pkr-primary-sidebar:not(.pkr-clubhouse-top)'),side=sidebar&&getComputedStyle(sidebar).display!=='none'?sidebar.getBoundingClientRect().right:0;return {x:r.left,right:r.right,width:r.width,viewport:innerWidth,side,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth}});
    assert(g.scroll<=width+4&&g.body<=width+4,'page overflow '+JSON.stringify(g));
    assert(g.x>=g.side-4&&g.right<=width+4&&g.width>0,'content clipped '+JSON.stringify(g));
   }
   async function area(id){
    const nav=page.getByRole('navigation',{name:'Account sections'});
    await nav.locator('button[aria-controls="settings-panel-'+id+'"]').click();
    await page.locator('#settings-panel-'+id).waitFor({state:'visible'});
    for(const other of areas.filter(x=>x!==id))assert(!(await page.locator('#settings-panel-'+other).isVisible()),'Inactive area visible '+other);
    assert.equal(await page.locator('.pkr-settings-content').getAttribute('data-active-area'),id);
    await fits('.v5-owned-account');await fits('#settings-panel-'+id);
    const palette=await page.locator('.v5-owned-account .page-head').evaluate(el=>({bg:getComputedStyle(el).backgroundColor,pad:parseFloat(getComputedStyle(el).paddingLeft)}));
    assert.equal(palette.bg,'rgba(0, 0, 0, 0)','Account heading must sit directly on the page');
    assert.equal(palette.pad,0,'Account heading should align with the settings content');
    const tab=nav.locator('button[aria-current="page"]');
    assert.equal(await tab.getAttribute('aria-controls'),'settings-panel-'+id);
    const rect=await tab.boundingBox();assert(rect&&rect.height>=44,'Settings target undersized');
   }
   try{
    await check('account navigation',async()=>{
     await page.goto(BASE+'/account',{waitUntil:'domcontentloaded'});await page.locator('.v5-owned-account').waitFor();
     await area('profile');
     await page.getByRole('heading',{name:'Subscription & entitlement'}).waitFor();
     await area('privacy');assert(await page.getByRole('link',{name:'Manage account deletion'}).isVisible());
     await save('account');
     await area('my-profile');await page.getByRole('heading',{name:'My profile',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Sign out',exact:true}).count(),1,'My profile exposes exactly one sign-out action');
     await area('appearance');await page.getByTestId('personal-appearance').waitFor();assert.equal(await page.getByTestId('pkr-room-appearance').count(),0);
     assert.equal(await page.getByTestId('host-home-settings').isVisible(),role==='host','Host settings permission mismatch');
     await save('appearance');
     await area('club');await page.getByTestId('pkr-room-appearance').waitFor();await page.getByTestId('pkr-room-appearance').locator('button[aria-pressed="true"]').waitFor();
     assert.equal(await page.getByRole('group',{name:'Poker room appearance choices'}).getByRole('button',{name:/Live Poker/}).isEnabled(),role==='host');
     await area('notifications');await page.getByRole('heading',{name:'Device & club alerts'}).waitFor();
     await page.getByRole('heading',{name:'Choose your alerts'}).waitFor();
     const advanced=page.locator('.pkr-settings-advanced');
     await advanced.locator('summary').click();await page.getByTestId('notification-style-settings').waitFor();
     await advanced.locator('summary').click();assert(!(await page.getByTestId('notification-style-settings').isVisible()));
     await save('notifications');
     await area('devices');const signOut=page.getByRole('button',{name:'Sign out',exact:true});assert.equal(await signOut.count(),1,'Security and devices exposes exactly one sign-out action');assert(await signOut.isVisible());
     await page.getByText('App updates & troubleshooting',{exact:true}).click();await page.getByTestId('app-version-settings').waitFor();
     assert(await page.getByRole('button',{name:'Check for updates',exact:true}).isVisible());
     await page.reload({waitUntil:'domcontentloaded'});await page.getByText('App updates & troubleshooting',{exact:true}).click();await page.getByTestId('app-version-settings').waitFor();
     await save('devices');
     await page.goto(BASE+'/account#pkr-account-room-appearance',{waitUntil:'domcontentloaded'});
     await page.getByTestId('pkr-room-appearance').waitFor();assert.equal(await page.locator('.pkr-settings-content').getAttribute('data-active-area'),'club');
    });
    await check('payment overview',async()=>{
     await page.goto(BASE+'/payments?room='+room.id,{waitUntil:'domcontentloaded'});
     await page.locator('.hub-records').waitFor();await fits('.hub-summary');await fits('.hub-records');
     assert.equal(await page.getByRole('button',{name:'Reconciliation',exact:true}).count(),0,'Personal view must not expose club reconciliation');
     assert.equal(await page.getByRole('button',{name:'Reconcile',exact:true}).count(),0,'No duplicate reconciliation button');
     const recordLayout=await page.locator('.hub-records').evaluate(el=>{const h=el.querySelector('.hub-record-heading'),s=el.querySelector('.hub-filters');return {headingBeforeSearch:h.getBoundingClientRect().bottom<=s.getBoundingClientRect().top+1,headingBackground:getComputedStyle(h).backgroundColor,overflow:el.scrollWidth>el.clientWidth+2};});
     assert(recordLayout.headingBeforeSearch&&!recordLayout.overflow&&recordLayout.headingBackground==='rgba(0, 0, 0, 0)',JSON.stringify(recordLayout));
     assert.equal(await page.locator('.hub-heading').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','Payments heading must sit directly on the page');
     const scope=page.getByRole('group',{name:'Payment scope'});assert.equal(await scope.count(),role==='host'?1:0);
     if(role==='host'){await scope.getByRole('button',{name:'Club payments',exact:true}).click();await scope.getByRole('button',{name:'Club payments',exact:true,pressed:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Reconciliation',exact:true}).count(),1);}
     const sections=page.getByRole('navigation',{name:'Payment sections'});
     await sections.getByRole('button',{name:'History',exact:true}).click();
     await page.getByRole('heading',{name:'Payment history',exact:true}).waitFor();
     await page.getByLabel('Status',{exact:true}).selectOption('paid');
     await page.waitForURL(url=>url.searchParams.get('paymentStatus')==='paid');
     await sections.getByRole('button',{name:'Outstanding',exact:true}).click();
     await page.getByRole('heading',{name:'Outstanding payments',exact:true}).waitFor();
     const advanced=page.locator('.hub-date-filters');await advanced.locator('summary').click();
     await advanced.getByLabel('Game date from').waitFor();await fits('.hub-records');
     await advanced.locator('summary').click();await save('payments');
    });
    if(role==='host')await check('ledger and tools',async()=>{
     await page.getByRole('navigation',{name:'Payment sections'}).getByRole('button',{name:'Reconciliation',exact:true}).click();
     const settle=page.locator('#pkr-settlement');await page.locator('.hub-reconciliation').waitFor();await settle.waitFor();await fits('#pkr-settlement');
     const balances=page.getByRole('button',{name:'Player balances',exact:true});
     assert.equal(await balances.getAttribute('aria-expanded'),'false','Optional reports should start collapsed');
     await save('ledger');await balances.click();await page.getByRole('heading',{name:'Player balances',exact:true}).waitFor();await fits('.hub-reconciliation');
     assert.equal(await page.locator('.pkr-insights-players-grid').count(),0,'Performance reports belong to Results, not the ledger');
     await balances.click();assert.equal(await balances.getAttribute('aria-expanded'),'false');
     await page.goto(BASE+'/results?room='+room.id+'&view=insights',{waitUntil:'domcontentloaded'});
     await page.getByRole('button',{name:/Detailed club reports/}).click();
     await page.getByRole('heading',{name:'Detailed club reports'}).waitFor();
     const performance=page.locator('.pkr-insights-players-grid');await performance.waitFor();await fits('.pkr-ledger-report-details');
     assert(await performance.getByRole('heading',{name:/Player performance/}).isVisible(),'Player performance must remain accessible');
    });
    if(errors.length){cases.push({label,name:'runtime',pass:false,error:errors.join('; ')});console.log('FAIL '+label+' runtime '+errors.join('; '))}
   }finally{await context.close()}
  }
 }finally{await browser.close()}
 const failed=cases.filter(x=>!x.pass);fs.writeFileSync(out+'/report.json',JSON.stringify(cases,null,2));
 console.log('SUMMARY '+cases.length+' checks; '+failed.length+' failed');
 process.exitCode=failed.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
