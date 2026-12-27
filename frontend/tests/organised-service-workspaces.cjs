'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const widths=(process.env.PKR_WIDTHS||'320,390,768,1440,2200').split(',').map(Number);
const roles=(process.env.PKR_ROLES||'host,member').split(',');
const themes=(process.env.PKR_THEMES||'dark,light').split(',');
const out='/tmp/pkr-services-tests';fs.mkdirSync(out,{recursive:true});
const areas=['appearance','devices','notifications','profile','privacy'];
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
     await area('appearance');await page.getByTestId('personal-appearance').waitFor();await page.getByTestId('pkr-room-appearance').waitFor();
     assert.equal(await page.getByTestId('host-home-settings').isVisible(),role==='host','Host settings permission mismatch');
     await save('appearance');
     await area('notifications');await page.getByRole('heading',{name:'Notifications for this club'}).waitFor();
     await page.getByRole('heading',{name:'Choose your alerts'}).waitFor();
     const advanced=page.locator('.pkr-settings-advanced');
     await advanced.locator('summary').click();await page.getByTestId('notification-style-settings').waitFor();
     await advanced.locator('summary').click();assert(!(await page.getByTestId('notification-style-settings').isVisible()));
     await save('notifications');
     await area('devices');assert(await page.getByRole('button',{name:'Sign out',exact:true}).isVisible());await page.getByTestId('app-version-settings').waitFor();
     assert(await page.getByRole('button',{name:'Check for updates',exact:true}).isVisible());
     await page.reload({waitUntil:'domcontentloaded'});await page.getByTestId('app-version-settings').waitFor();
     await save('devices');
     await page.goto(BASE+'/account#pkr-account-room-appearance',{waitUntil:'domcontentloaded'});
     await page.getByTestId('pkr-room-appearance').waitFor();assert.equal(await page.locator('.pkr-settings-content').getAttribute('data-active-area'),'appearance');
    });
    await check('payment overview',async()=>{
     await page.goto(BASE+'/payments?room='+room.id,{waitUntil:'domcontentloaded'});
     await page.locator('.pkr-payment-balance-panel').waitFor();await page.locator('.pkr-payment-record-panel').waitFor();
     await page.locator('.pkr-gn-payment-search-tools').waitFor();await fits('.pkr-payment-balance-panel');await fits('.pkr-payment-record-panel');
     assert.equal(await page.getByRole('button',{name:'Reconciliation',exact:true}).count(),1,'One reconciliation entry on overview');
     assert.equal(await page.getByRole('button',{name:'Reconcile',exact:true}).count(),0,'No duplicate reconciliation button');
     const recordLayout=await page.locator('[data-pkr-v5-owned="payment-records"]').evaluate(el=>{const h=el.querySelector('.pkr-gn-payment-list-heading'),s=el.querySelector('.pkr-gn-payment-search-tools');return {headingBeforeSearch:h.getBoundingClientRect().bottom<=s.getBoundingClientRect().top+1,headingBackground:getComputedStyle(h).backgroundColor,overflow:el.scrollWidth>el.clientWidth+2};});
     assert(recordLayout.headingBeforeSearch&&!recordLayout.overflow&&recordLayout.headingBackground==='rgba(0, 0, 0, 0)',JSON.stringify(recordLayout));
     const utilities=page.locator('.v5-payment-tools-disclosure');assert.equal(await utilities.evaluate(el=>el.open),false,'Optional tools start collapsed');await utilities.locator('summary').click();assert(await utilities.getByRole('button',{name:'Ledger & tools',exact:true}).isVisible());await utilities.locator('summary').click();
     assert.equal(await page.locator('.pkr-no-payments-hero').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','Payments heading must sit directly on the page');
     const scope=page.getByRole('group',{name:'Payment view'});assert.equal(await scope.count(),role==='host'?1:0);
     if(role==='host'){await scope.getByRole('button',{name:'Club payments',exact:true}).click();await scope.locator('button[aria-pressed="true"]').filter({hasText:'Club'}).waitFor()}
     const filters=page.getByRole('group',{name:'Payment records'});
     await filters.getByRole('button',{name:'Ledger',exact:true}).click();
     await page.getByLabel('Status',{exact:true}).selectOption('paid');
     await page.getByRole('heading',{name:'Payment history',exact:true}).waitFor();
     await filters.getByRole('button',{name:'Balances',exact:true}).click();
     const advanced=page.locator('.pkr-gn-payment-advanced-filters');await advanced.locator('summary').click();
     await advanced.getByLabel('Game date from').waitFor();await fits('.pkr-payment-record-panel');
     await advanced.locator('summary').click();await save('payments');
    });
    if(role==='host')await check('ledger and tools',async()=>{
     await page.getByRole('button',{name:'Reconciliation',exact:true}).click();
     const settle=page.locator('#pkr-settlement');await settle.waitFor();
     const reports=page.locator('.pkr-ledger-report-details');await reports.waitFor();
     assert(!(await reports.evaluate(e=>e.open)),'Optional reports should start collapsed');
     await fits('#pkr-settlement');
     assert(await page.getByRole('group',{name:'Filter settlement payment schedule'}).isVisible());
     await save('ledger');await reports.locator('summary').click();
     await reports.locator('.pkr-insights-balance-summary').waitFor();await fits('.pkr-ledger-report-details');
     assert.equal(await reports.locator('.pkr-insights-players-grid').count(),0,'Performance reports belong to Results, not the ledger');
     await reports.locator('summary').click();
     await page.getByRole('button',{name:/Results & history/}).click();
     await page.getByRole('navigation',{name:'Results sections'}).getByRole('button',{name:'Insights',exact:true}).click();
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
