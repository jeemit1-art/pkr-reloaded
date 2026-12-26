'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,upcoming,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const routes=[
 ['home','/dashboard?home=night','[data-testid="private-club-host-home"]'],
 ['games','/events/'+room.id+'?tab=games','[data-testid="private-club-games"]'],
 ['players','/events/'+room.id+'?tab=members','.pkr-no-members'],
 ['results','/results?room='+room.id,'[data-testid="private-club-results"]'],
 ['payments','/payments?room='+room.id,'[data-testid="private-club-cashier"]'],
 ['ledger','/payments?room='+room.id+'&paymentsView=ledger','.pkr-gn-payment-ledger'],
 ['calendar','/schedule?room='+room.id,'.pkr-schedule-page'],
 ['account','/account','.pkr-account-page'],
 ['game-details','/games/'+upcoming.id,'.pkr-game-detail'],
 ['install','/install','.pkr-install-vnext']
];
const out='artifacts/clubhouse-routes';fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});const errors=[];
 try{for(const theme of ['dark','light'])for(const width of [390,1440]){
 const fixture=createFixture();fixture.state.role='host';
 const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane',reducedMotion:'reduce'});
 await context.addInitScript(({storage,theme})=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme)},{storage:initialStorage,theme});
 await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();if(url.origin!==API)return route.abort();
 const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS'};
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
 if(req.method()!=='GET')return route.fulfill({status:403,headers,body:'Read-only visual review'});
 try{return route.fulfill({status:200,contentType:'application/json',headers,body:JSON.stringify(fixture.resolve(url,req.method(),req.postData()))})}catch(e){return route.fulfill({status:404,headers,contentType:'application/json',body:JSON.stringify({error:String(e)})})}});
 try{for(const [name,url,ready] of routes){const page=await context.newPage(),jsErrors=[];page.on('pageerror',e=>jsErrors.push(e.message));page.setDefaultTimeout(14000);
 const label=theme+'-'+width+'-'+name;try{await page.clock.setFixedTime(new Date(FIXED_TIME));await page.goto(BASE+url,{waitUntil:'domcontentloaded'});await page.locator(ready).first().waitFor({state:'visible'});await page.locator('.pkr-clubhouse-top').waitFor({state:'visible'});await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))});
 const m=await page.evaluate(()=>{const root=document.documentElement,header=document.querySelector('.pkr-clubhouse-top'),s=getComputedStyle(root),h=header.getBoundingClientRect();return {mode:root.dataset.pkrPersonalTheme,canvas:s.getPropertyValue('--ch-bg').trim(),accent:s.getPropertyValue('--ch-accent').trim(),width:innerWidth,scroll:root.scrollWidth,headerWidth:h.width,headerTop:h.top,headerBottom:h.bottom,headerPosition:getComputedStyle(header).position,contextTop:document.querySelector('.pkr-ch-context')?.getBoundingClientRect().top,headerPaint:getComputedStyle(header).backgroundColor,brand:!!header.querySelector('.pkr-ch-brand-symbol'),notifications:document.querySelectorAll('.pkr-alert-bell').length}});
 await page.screenshot({path:out+'/'+label+'.png',fullPage:true,animations:'disabled'});
 assert.equal(m.mode,theme);assert.equal(m.canvas.toUpperCase(),theme==='dark'?'#101416':'#F5F5EF');assert.equal(m.accent.toUpperCase(),theme==='dark'?'#B9EBCE':'#245F48');assert(m.brand);assert.equal(m.notifications,1,'One actual notification control');assert.equal(m.headerPosition,'fixed');assert(m.headerTop>=-1&&m.headerTop<=2&&m.contextTop>=m.headerBottom-1,'Header must reserve its space '+JSON.stringify(m));assert(m.scroll<=width+3,'Horizontal overflow '+JSON.stringify(m));assert(Math.abs(m.headerWidth-width)<=3,'Header width');assert.deepEqual(jsErrors,[]);
 console.log('PASS '+label,JSON.stringify(m));
 }catch(e){errors.push(label+': '+e.message);await page.screenshot({path:out+'/'+label+'-failed.png',fullPage:true}).catch(()=>{})}finally{await page.close()}}}finally{await context.close()}
 }}finally{await browser.close()}if(errors.length)throw Error(errors.join('\n'));console.log('PASS route screenshots')})().catch(e=>{console.error(e);process.exitCode=1});
