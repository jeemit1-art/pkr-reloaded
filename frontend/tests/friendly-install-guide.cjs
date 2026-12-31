'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const out='/tmp/pkr-install-guide-tests';fs.mkdirSync(out,{recursive:true});
const safari='Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const android='Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36';
const desktop='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
const matrix=[
 {name:'guest-ios-safari',ua:safari,width:390,platform:'ios'},
 {name:'guest-ios-whatsapp',ua:safari+' WhatsApp/2.26',width:320,platform:'ios',copy:true},
 {name:'guest-android',ua:android,width:390,platform:'android'},
 {name:'guest-android-whatsapp',ua:android+' WhatsApp/2.26',width:430,platform:'android',copy:true},
 {name:'guest-desktop',ua:desktop,width:1440,platform:'desktop'},
 {name:'signed-ios-browser',ua:safari,width:390,platform:'ios',signed:true,transfer:true},
 {name:'signed-android-browser',ua:android,width:430,platform:'android',signed:true,theme:'light'},
 {name:'signed-tablet',ua:safari,width:768,platform:'ios',signed:true,theme:'light'},
 {name:'signed-desktop',ua:desktop,width:1440,platform:'desktop',signed:true},
 {name:'installed-guest',ua:safari,width:390,platform:'ios',installed:true},
 {name:'installed-blocked',ua:safari,width:390,platform:'ios',installed:true,signed:true,permission:'denied'},
 {name:'installed-registered',ua:safari,width:390,platform:'ios',installed:true,signed:true,permission:'granted',registered:true},
 {name:'installed-wrong-club',ua:android,width:430,platform:'android',installed:true,signed:true,permission:'granted',wrongClub:true,theme:'light'},
 {name:'installed-membership-error',ua:safari,width:390,platform:'ios',installed:true,signed:true,permission:'granted',roomError:true},
];
(async()=>{
 const browser=await chromium.launch({headless:true});
 const failures=[];
 try{
  for(const c of matrix){
   const ctx=await browser.newContext({viewport:{width:c.width,height:c.width<700?873:1000},userAgent:c.ua,deviceScaleFactor:1,serviceWorkers:'block',locale:'en-AU',reducedMotion:'reduce',permissions:['clipboard-read','clipboard-write']});
   const fixture=createFixture();const requests=[];
   let registered=Boolean(c.registered);
   await ctx.addInitScript(({cfg,stored})=>{
    if(cfg.signed)Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));
    else {localStorage.removeItem('pkr_token');localStorage.removeItem('pkr_approved_device_refresh_v1');}
    localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',cfg.theme||'dark');
    if(cfg.installed)Object.defineProperty(navigator,'standalone',{value:true,configurable:true});
    if(cfg.permission){
     const FakeNotification=function(){};
     Object.defineProperty(FakeNotification,'permission',{value:cfg.permission,configurable:true});
     FakeNotification.requestPermission=async()=>cfg.permission;
     Object.defineProperty(window,'Notification',{value:FakeNotification,configurable:true});
    }
    if(cfg.registered&&navigator.serviceWorker){
     const sub={endpoint:'https://fixture.invalid/push',toJSON(){return {endpoint:this.endpoint}},options:{}};
     const reg={active:{state:'activated',scriptURL:location.origin+'/sw.js'},pushManager:{getSubscription:async()=>sub},addEventListener(){},removeEventListener(){},update:async()=>{}};
     Object.defineProperty(navigator.serviceWorker,'getRegistration',{value:async()=>reg,configurable:true});
     Object.defineProperty(navigator.serviceWorker,'register',{value:async()=>reg,configurable:true});
    }
   },{cfg:c,stored:initialStorage});
   await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===BASE)return route.continue();
    if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();
    requests.push(req.method()+' '+url.pathname);
    const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};
    const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});
    if(req.method()==='OPTIONS')return send({});
    if(c.roomError&&url.pathname==='/events')return send({error:'Fixture membership service unavailable'},500);
    if(url.pathname==='/auth/transfer/start')return send({code:'ABCDEFGH23456789',expires_in:300});
    if(url.pathname==='/events/'+room.id+'/subscribe-status'&&req.method()==='POST'){
     const input=JSON.parse(req.postData()||'{}');return send({subscribed:registered&&input.endpoint==='https://fixture.invalid/push'});
    }
    if(url.pathname==='/events/'+room.id+'/test-push'&&req.method()==='POST'){
     const input=JSON.parse(req.postData()||'{}');
     if(!registered||input.endpoint!=='https://fixture.invalid/push')return send({error:'Unregistered synthetic device'},403);
     return send({accepted:true,meaning:'push_service_accepted_not_device_received'});
    }
    try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Synthetic endpoint unavailable'},404)}
   });
   const page=await ctx.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    const id=c.wrongClub?'not-an-authorised-club':room.id;
    await page.goto(BASE+'/install?group='+id,{waitUntil:'domcontentloaded'});
    const guide=page.getByTestId('friendly-install-guide');
    await page.locator('[data-testid="friendly-install-guide"][data-platform="'+c.platform+'"]').waitFor();
    const steps=guide.locator('.pkr-setup-step');
    assert.equal(await steps.count(),3,'Exactly three setup steps');
    await page.getByRole('heading',{name:'Device setup',exact:true}).waitFor();
    if(c.signed&&!c.wrongClub&&!c.roomError)await page.locator('.pkr-setup-club-name').filter({hasText:room.name}).waitFor();
    if(!c.signed)assert(await guide.getByText('This setup link does not grant club membership.',{exact:false}).isVisible());
    if(c.wrongClub)await guide.getByText('This account does not have verified access to the club in this link.',{exact:false}).waitFor();
    if(c.roomError)await guide.getByRole('button',{name:'Retry club check'}).waitFor();
    if(c.copy){
     const urlInput=guide.getByLabel('Setup URL to copy');
     await urlInput.waitFor();assert((await urlInput.inputValue()).includes('?group='+room.id));
     await guide.getByRole('button',{name:'Copy setup link'}).click();
     await guide.getByRole('button',{name:'Link copied',exact:false}).waitFor();
    }
    if(c.installed)await guide.getByRole('heading',{name:'PKR is installed',exact:true}).waitFor();
    else if(c.platform==='ios')assert(await guide.getByText('Tap Add',{exact:true}).isVisible());
    else if(c.platform==='android')assert(await guide.getByText('Open the three-dot menu (⋮)',{exact:true}).isVisible());
    else assert(await guide.getByText('Install if offered',{exact:true}).isVisible());
    if(c.transfer){
     await guide.getByRole('button',{name:'Generate 5-minute transfer code'}).click();
     await guide.locator('.pkr-guided-transfer').filter({hasText:'ABCD EFGH 2345 6789'}).waitFor();
     await guide.getByRole('button',{name:'Copy code',exact:true}).click();
     assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'ABCDEFGH23456789');
    }
    if(c.installed&&!c.signed)await guide.getByText('Connect your approved club first',{exact:true}).waitFor();
    if(c.permission==='denied')await guide.getByText('Notifications are blocked',{exact:true}).waitFor();
    if(c.registered){
     await guide.getByRole('heading',{name:'PKR is installed and connected'}).waitFor();
     assert(!(await guide.getByRole('button',{name:'I received the notification ✓',exact:true}).isVisible()));
     await guide.getByRole('button',{name:'Send a real test notification'}).click();
     const confirm=guide.getByRole('button',{name:'I received the notification ✓',exact:true});
     await confirm.waitFor();await confirm.click();
     await guide.getByRole('heading',{name:'You’re all set!'}).waitFor();
    }else assert.equal(await guide.getByRole('heading',{name:'You’re all set!'}).count(),0);
    if(c.wrongClub){
     assert(!(await guide.getByRole('button',{name:'Enable notifications'}).isVisible()));
     assert(!requests.some(x=>x.includes('/events/not-an-authorised-club/subscribe')),'Unauthorised club must not initiate push registration');
     await guide.locator('#pkr-setup-room').selectOption(room.id);
     await guide.locator('.pkr-setup-club-name').filter({hasText:room.name}).waitFor();
     assert(new URL(page.url()).searchParams.get('group')===room.id);
    }
    const faq=guide.locator('.pkr-setup-help details').first();await faq.locator('summary').click();assert(await faq.evaluate(el=>el.open));
    const g=await guide.evaluate(el=>{const r=el.getBoundingClientRect(),s=el.querySelector('.pkr-setup-shell').getBoundingClientRect(),side=document.querySelector('.pkr-primary-sidebar:not(.pkr-clubhouse-top)'),sr=side&&getComputedStyle(side).display!=='none'?side.getBoundingClientRect().right:0;return {x:r.left,right:r.right,w:r.width,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth,shellLeft:s.left,shellRight:s.right,side:sr}});
    assert(g.scroll<=c.width+4&&g.body<=c.width+4,'Page overflow '+JSON.stringify(g));
    assert(g.shellRight<=c.width+4&&g.shellLeft>=g.side-4&&g.w>0,'Content overlapped sidebar '+JSON.stringify(g));
    const appearance=await guide.evaluate(el=>{
     const style=selector=>getComputedStyle(el.querySelector(selector));
     const hero=style('.pkr-setup-hero'),benefit=style('.pkr-setup-benefits>div'),number=style('.pkr-setup-number'),title=style('.pkr-setup-step-title'),panel=style('.pkr-setup-panel');
     const callout=el.querySelector('.pkr-setup-callout');
     const brightSurfaces=[...el.querySelectorAll('*')].filter(node=>{
       if(node.closest('.pkr-setup-device-preview'))return false;
       const css=getComputedStyle(node),r=node.getBoundingClientRect();
       return r.width>0&&r.height>0&&css.visibility!=='hidden'&&css.display!=='none'&&css.backgroundColor==='rgb(16, 70, 248)';
     }).map(node=>String(node.className));
     return {hero:hero.backgroundColor,heroPad:parseFloat(hero.paddingLeft),heroGap:parseFloat(hero.marginBottom),benefitPad:parseFloat(benefit.paddingLeft),stepBackground:number.backgroundColor,stepGap:parseFloat(title.marginBottom),panel:panel.backgroundColor,calloutPad:callout?parseFloat(getComputedStyle(callout).paddingLeft):null,brightSurfaces};
    });
    assert.equal(appearance.hero,'rgb(24, 36, 58)','Hero must use Power Play navy');
    assert(appearance.heroPad>=18,'Hero padding must be retained '+JSON.stringify(appearance));
    assert(appearance.heroGap>=14&&appearance.benefitPad>=12&&appearance.stepGap>=16,'Section spacing must survive legacy resets '+JSON.stringify(appearance));
    assert(appearance.calloutPad===null||appearance.calloutPad>=16,'Callout padding must survive legacy resets');
    assert.equal(appearance.stepBackground,c.theme==='light'?'rgb(233, 237, 244)':'rgb(24, 36, 58)','Step marker must use shared field surface');
    assert.equal(appearance.panel,c.theme==='light'?'rgb(255, 255, 255)':'rgb(21, 29, 46)','Panel palette must match Home');
    assert.deepEqual(appearance.brightSurfaces,[],'Electric-blue UI surfaces should not remain');
    assert.deepEqual(errors,[],'Client runtime errors');
    await page.evaluate(()=>{document.documentElement.scrollTop=0;document.body.scrollTop=0;window.scrollTo(0,0)});
    await page.screenshot({path:out+'/'+c.name+'.png',fullPage:true,animations:'disabled'}).catch(()=>{});
    console.log('PASS '+c.name+' '+JSON.stringify({layout:g,appearance}));
   }catch(e){failures.push(c.name+': '+e.message);console.log('FAIL '+c.name+' '+e.message.slice(0,600));}
   finally{await ctx.close()}
  }
 }finally{await browser.close()}
 console.log('SUMMARY '+matrix.length+' checks; '+failures.length+' failed');fs.writeFileSync(out+'/report.json',JSON.stringify(failures,null,2));process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
