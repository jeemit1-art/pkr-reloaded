'use strict';
// Regression: the actual compiled Games and both Payments modes must consume
// available viewport width without the desktop sidebar covering their content.
// All accounts, rooms, games and transfers are synthetic, with API interception.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium,webkit}=require('playwright');
const {BASE,API,room,createFixture,initialStorage}=require('../scripts/launch-fixture.cjs');

const sizes=[390,768,1024,1280,1440,1668,2200];
const routes=[
 {name:'games',url:'/events/'+room.id+'?tab=games',root:'.pkr-app.pkr-event',shell:'.pkr-app.pkr-event > .v5-games-page-frame',ready:'[data-testid="private-club-games"]'},
 {name:'payments-overview',url:'/payments?room='+room.id,root:'.pkr-gn-payment-workspace',shell:'.pkr-gn-payment-workspace > .pkr-gn-payments',ready:'[data-testid="private-club-cashier"]'},
 {name:'payments-ledger',url:'/payments?room='+room.id+'&paymentsView=ledger',root:'.pkr-gn-payment-workspace',shell:'.pkr-gn-payment-workspace > .pkr-gn-payment-ledger',ready:'.pkr-gn-payment-ledger .pkr-vnext-insights'},
];
const out=path.resolve(__dirname,'../../artifacts/games-payments-width');
fs.mkdirSync(out,{recursive:true});

async function verify(engine){
 const browser=await engine.launch({headless:true});
 try{
  for(const width of sizes){
   const context=await browser.newContext({viewport:{width,height:930},serviceWorkers:'block'});
   const errors=[],fixture=createFixture();
   await context.addInitScript(storage=>{
    Object.entries(storage).forEach(([key,value])=>localStorage.setItem(key,value));
   },initialStorage);
   // Route at context level so separate pages use identical fixtures
   // without racing an earlier Next.js RSC fetch in WebKit.
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===BASE)return route.continue();
    if(url.origin===API){
     try{
      const value=fixture.resolve(url,req.method(),req.postData());
      return route.fulfill({status:200,contentType:'application/json',
       headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true',
        'access-control-allow-headers':'Content-Type,Authorization',
        'access-control-allow-methods':'GET,POST,PUT,OPTIONS'},
       body:JSON.stringify(value)});
     }catch(e){
      errors.push('Unexpected synthetic API: '+req.method()+' '+url.pathname+': '+e.message);
      return route.fulfill({status:404,contentType:'application/json',body:'{"error":"Synthetic endpoint unavailable"}'});
     }
    }
    // The existing room-sharing view loads a QR-code library from a CDN.
    // Block it in the isolated test without recording that expected block as
    // a layout or data-access failure. Reject every other external request.
    if(url.origin==='https://cdnjs.cloudflare.com'&&url.pathname==='/ajax/libs/qrcodejs/1.0.0/qrcode.min.js')
     return route.abort();
    if(url.protocol==='https:'||url.protocol==='http:')
     errors.push('External request blocked: '+url.origin+url.pathname);
    return route.abort();
   });
   for(const test of routes){
    // Use a fresh page per view: WebKit can report an aborted Next.js RSC
    // prefetch on navigation between the Payments queries as a page error.
    const page=await context.newPage();
    page.setDefaultTimeout(17000);
    page.on('pageerror',e=>errors.push('JS: '+e.message));
    const before=errors.length;
    await page.goto(BASE+test.url,{waitUntil:'domcontentloaded'});
    await page.locator(test.ready).first().waitFor({state:'visible'});
    await page.waitForTimeout(180);
    const metric=await page.evaluate(({root,shell,name})=>{
     const bounds=selector=>{
      const element=document.querySelector(selector);
      return element?.getBoundingClientRect().toJSON()||null;
     };
     const rect=bounds(root),inner=bounds(shell),sidebar=document.querySelector('.pkr-primary-sidebar:not(.pkr-clubhouse-top)');
     const sidebarBox=sidebar&&getComputedStyle(sidebar).display!=='none'?
      sidebar.getBoundingClientRect().toJSON():null;
     const section=name==='payments-overview'?bounds('.pkr-gn-payment-sections'):null;
     const cards=name==='games'?document.querySelector('[data-pkr-scheduled-list]'):
      name==='payments-overview'?document.querySelector('.pkr-gn-payment-list'):null;
     const grid=cards?getComputedStyle(cards).gridTemplateColumns:'';
     return {viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      bodyScroll:document.body.scrollWidth,root:rect,shell:inner,sidebar:sidebarBox,header:innerWidth<1100?bounds('.pkr-primary-mobile-utility'):null,
      section,grid,cardCount:cards?.children.length||0,cardListWidth:cards?.getBoundingClientRect().width||0,
      cardRows:cards?[...cards.children].map(card=>{const box=card.getBoundingClientRect();return {width:box.width,left:box.left,right:box.right,scroll:card.scrollWidth,client:card.clientWidth}}):[]};
    },test);
    assert(metric.root&&metric.shell,'Missing '+test.name+' page structure at '+width);
    if(width<1100)assert(metric.header&&metric.header.top>=-1&&metric.header.right>=width-3&&metric.root.top>=metric.header.bottom-1,'Content overlaps top navigation '+JSON.stringify(metric));else assert(metric.sidebar&&metric.root.left>=metric.sidebar.right-3,'Content overlaps desktop navigation '+JSON.stringify(metric));
    const available=metric.viewport-(metric.sidebar?.right||0);
    assert(metric.scrollWidth<=metric.viewport+4&&metric.bodyScroll<=metric.viewport+4,
     'Horizontal overflow in '+test.name+' '+engine.name()+' '+width+': '+JSON.stringify(metric));
    assert(metric.root.left>=((metric.sidebar?.right||0)-3),
     'Page starts under desktop sidebar in '+test.name+' '+width+': '+JSON.stringify(metric));
    assert(metric.root.right<=metric.viewport+3,
     'Page exceeds right edge in '+test.name+' '+width+': '+JSON.stringify(metric));
    assert(metric.root.width>=available*.96,
     'Page fails to fill available viewport in '+test.name+' '+width+': '+JSON.stringify(metric));
    assert(metric.shell.width>=Math.min(metric.root.width,1420)*.94,
     'Inner page is still capped in '+test.name+' '+width+': '+JSON.stringify(metric));
    assert(metric.shell.left>=metric.root.left-2&&metric.shell.right<=metric.root.right+2,
     'Inner page misaligned in '+test.name+' '+width+': '+JSON.stringify(metric));
    if(metric.section){
     assert(metric.section.width>=Math.min(metric.root.width,1420)*.82,
      'Payments section navigation is still a narrow column: '+JSON.stringify(metric));
    }
    if(test.name==='payments-overview'&&width>=1440&&metric.cardCount>0&&metric.grid){
     // Approved V5 replaces the old multi-card overview with full-width ledger rows.
     // Keep the original full-width requirement and additionally verify every row.
     assert.equal(metric.grid.split(' ').filter(Boolean).length,1,'Reference uses a single ledger column');
     assert(metric.cardListWidth>=Math.min(metric.shell.width,1420)*.80,'Ledger must use available desktop width');
     assert(metric.cardRows.every(row=>row.width>=metric.cardListWidth*.95&&row.left>=metric.root.left-2&&row.right<=metric.root.right+2&&row.scroll<=row.client+4),'Each payment record must fill its row without clipping: '+JSON.stringify(metric));
    }
    // A 768px tablet has enough room for two usable ticket cards; phones remain single-column.
    if(width<=600&&metric.grid&&metric.cardCount>0){
     assert(metric.grid.split(' ').filter(Boolean).length<=1,
      'Small '+test.name+' should retain a single card column: '+JSON.stringify(metric));
    }
    assert.deepEqual(errors.slice(before),[],
     'Synthetic requests or runtime errors in '+test.name+' '+engine.name()+' '+width);
    if(engine===chromium&&(width===390||width===1440||width===2200))
     await page.screenshot({path:path.join(out,width+'-'+test.name+'.png'),animations:'disabled'});
    console.log('PASS '+engine.name()+' '+width+'px '+test.name+
     ': '+Math.round(metric.shell.width)+'px content / '+Math.round(available)+'px available');
    await page.close();
   }
   await context.close();
  }
 }finally{await browser.close();}
}
(async()=>{for(const engine of [chromium,webkit])await verify(engine)})()
 .catch(e=>{console.error(e);process.exitCode=1});
