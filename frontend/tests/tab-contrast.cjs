'use strict';
// Real rendered selected-state regression: computed text colour alone misses
// brightness(0), which can turn a correctly coloured span black.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const active='.active,.is-active,[aria-current="page"],[aria-pressed="true"],[aria-selected="true"]';
const results=[];
const cases=[
 {name:'Results',path:'/results?room='+room.id,groups:[{selector:'.pkr-section-tabs',labels:['Overview','Standings','History','Insights'],strict:4}]},
 {name:'Games',path:'/events/'+room.id+'?tab=games',groups:[{selector:'.pkr-ed-game-navigation',labels:['Overview','RSVPs','Calendar','Hosting tools']}]},
 {name:'Players',path:'/events/'+room.id+'?tab=members',groups:[{selector:'[aria-label="Members quick actions"]',labels:['Directory','Invitations','Approvals']},{selector:'[aria-label="Filter members by role"]',labels:['All','Admins','Players']}]},
 {name:'Payments',path:'/payments?room='+room.id,groups:[{selector:'.hub-scope',host:true,labels:['My payments','Club payments'],strict:2},{selector:'.hub-tabs',labels:['Outstanding','Confirmations','History','Reconciliation']}]},
];
(async()=>{const browser=await chromium.launch({headless:true});
try{
 for(const role of (process.env.PKR_ROLES||'host,member').split(','))for(const theme of (process.env.PKR_THEMES||'dark,light').split(','))for(const width of (process.env.PKR_WIDTHS||'390,1440').split(',').map(Number)){
  const context=await browser.newContext({viewport:{width,height:width<500?873:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU'});
  const fixture=createFixture();fixture.state.role=role;
  await context.addInitScript(({stored,theme})=>{Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('pkr_personal_visual_style_v1','private-club');localStorage.setItem('pkr_personal_appearance_v1',theme);},{stored:initialStorage,theme});
  await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin===BASE)return route.continue();if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();const headers={'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'};const send=(body,status=200)=>route.fulfill({status,headers,contentType:'application/json',body:JSON.stringify(body)});if(req.method()==='OPTIONS')return send({});try{return send(fixture.resolve(url,req.method(),req.postData()))}catch{return send({error:'Fixture unavailable'},404)}});
  const legacyExpected=theme==='light'?'rgb(51, 65, 85)':'rgb(199, 255, 58)';
  const legacyMuted=theme==='light'?'rgb(70, 91, 119)':'rgb(198, 211, 231)';
  for(const c of cases.filter(c=>!process.env.PKR_ROUTE||process.env.PKR_ROUTE.split(',').includes(c.name.toLowerCase()))){
   const expected=c.name==='Games'?(theme==='light'?'rgb(51, 65, 85)':'rgb(199, 255, 58)'):legacyExpected;
   const muted=c.name==='Games'?(theme==='light'?'rgb(70, 91, 119)':'rgb(198, 211, 231)'):legacyMuted;
   const page=await context.newPage();page.setDefaultTimeout(8000);const label=[role,theme,width,c.name].join(' ');const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(BASE+c.path,{waitUntil:'domcontentloaded'});
    if(c.name==='Payments'){
      await page.locator('.hub-records').waitFor();
      assert.equal(await page.getByRole('button',{name:'Reconciliation',exact:true}).count(),0,'Personal scope must not expose club reconciliation');
      assert.equal(await page.getByRole('group',{name:'Payment scope'}).count(),role==='host'?1:0);
    }
    for(const g of c.groups){
     if(g.host&&role!=='host')continue;
     const nav=page.locator(g.selector).first();
     // Player directory filters are only visible on Directory.
     if(g.selector==='[aria-label="Filter members by role"]'){
      await page.locator('[aria-label="Members quick actions"]').getByRole('button',{name:'Directory',exact:true}).click();
     }
     await nav.waitFor({state:'visible'});
     const options=nav.locator(':scope > :is(button,a)');
     const count=await options.count();if(g.strict)assert.equal(count,g.strict);
     if(c.name==='Games')assert.equal(count,role==='host'?4:3,'Hosting tools are host-only; History is opened from the Overview records');
     if(c.name==='Payments'&&g.selector==='.hub-tabs')assert.equal(count,role==='host'?4:3,'Only club managers can access reconciliation');
     assert(count>0,'Empty tab group '+g.selector);
     async function check(){
      const states=await options.evaluateAll((els,active)=>els.map(el=>{
       const s=getComputedStyle(el);
       const label=el.querySelector('.pkr-pc-results-tab-label')||[...el.children].find(x=>x.tagName==='SPAN'&&!x.matches('.pkr-section-count')&&!/^\s*\d+\s*$/.test(x.textContent))||el;
       const l=getComputedStyle(label);
       let filters=[];for(let p=label;p&&p!==el.parentElement;p=p.parentElement){const f=getComputedStyle(p).filter;if(f!=='none')filters.push(f);}
       const counters=[...el.querySelectorAll('.pkr-section-count,small,span')].filter(e=>/^\s*\d+\s*$/.test(e.textContent)&&e.getBoundingClientRect().width>0).map(e=>({text:e.textContent,fill:getComputedStyle(e).webkitTextFillColor,filter:getComputedStyle(e).filter,bg:getComputedStyle(e).backgroundColor}));
       const parse=v=>(v.match(/[\d.]+/g)||[]).map(Number);
       const lum=v=>v.slice(0,3).map(n=>{const c=n/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}).reduce((n,c,i)=>n+c*[.2126,.7152,.0722][i],0);
       const contrast=(fg,bg)=>{const a=lum(parse(fg)),b=lum(parse(bg));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
       let bg='';for(let p=label;p;p=p.parentElement){const c=getComputedStyle(p).backgroundColor,v=parse(c);if(v.length===3||v[3]===1){bg=c;break;}}
       return {text:el.textContent.trim(),selected:el.matches(active),fill:s.webkitTextFillColor,labelFill:l.webkitTextFillColor,background:s.backgroundColor,contrast:bg?contrast(l.webkitTextFillColor,bg):0,buttonContrast:bg?contrast(s.webkitTextFillColor,bg):0,underline:s.borderBottomColor,underlineWidth:parseFloat(s.borderBottomWidth),underlineStyle:s.borderBottomStyle,filters,counters};
      }),active);
      assert.equal(states.filter(x=>x.selected).length,1,'Exactly one active tab '+JSON.stringify(states));
      for(const s of states){
       assert.deepEqual(s.filters,[],'A tab still has a visual filter '+JSON.stringify(s));
       assert(s.contrast>=4.5&&s.buttonContrast>=4.5,'Rendered tab text contrast '+JSON.stringify(s));
       if(s.selected){
        const inactive=states.filter(x=>!x.selected);
        if(inactive.length)assert(inactive.every(x=>x.fill!==s.fill||x.underline!==s.underline||x.background!==s.background),'Selected control must be visibly distinct '+JSON.stringify(s));
        if(g.selector==='.hub-scope')assert.equal(s.background,theme==='light'?'rgb(233, 237, 244)':'rgb(24, 36, 58)','Selected reference segment fill');
        else if(g.selector!=='[aria-label="Filter members by role"]')assert(s.underlineWidth>=2&&s.underlineStyle==='solid','Selected tab underline must actually be visible '+JSON.stringify(s));
       }
       for(const counter of s.counters)assert.equal(counter.filter,'none','Counter filter');
      }
     }
     await check();
     const labels=c.name==='Games'&&role!=='host'?g.labels.filter(name=>name!=='Hosting tools'):c.name==='Payments'&&g.selector==='.hub-tabs'&&role==='member'?g.labels.filter(name=>name!=='Reconciliation'):g.labels;
     const selectors=labels?labels.map(name=>options.filter({hasText:name}).first()):Array.from({length:count},(_,i)=>options.nth(i));
     for(const option of selectors){
      if(c.name==='Payments'||c.name==='Games'){await option.waitFor({state:'visible'});assert(await option.isEnabled(),c.name+' tab must be operable');}
      else if(!await option.isVisible()||!await option.isEnabled())continue;
      const caption=(await option.innerText()).trim();
      await option.click();
      if(c.name==='Games'&&caption.startsWith('Calendar')){
       await page.waitForURL(url=>url.pathname==='/schedule');await page.locator('.pkr-schedule-page').waitFor();
       await page.goto(BASE+c.path,{waitUntil:'domcontentloaded'});await nav.waitFor();await check();continue;
      }
      // Some groups update through URL navigation. Wait for selected state.
      await option.evaluate(e=>new Promise(resolve=>{if(e.matches('.active,.is-active,[aria-current="page"],[aria-pressed="true"],[aria-selected="true"]'))return resolve(true);let done=false;const observer=new MutationObserver(()=>{if(e.matches('.active,.is-active,[aria-current="page"],[aria-pressed="true"],[aria-selected="true"]')||!e.isConnected){done=true;observer.disconnect();resolve(true)}});observer.observe(e,{attributes:true});setTimeout(()=>{if(!done){observer.disconnect();resolve(false)}},2500)})).catch(()=>{});
      await nav.locator(':scope > :is(button,a):is('+active+')').first().waitFor({state:'visible'});
      assert(await option.evaluate((e,selector)=>e.matches(selector),active),'Clicked tab must become selected');
      await check();
      if(c.name==='Payments'&&g.selector==='.hub-scope'&&caption==='Club payments')await page.getByRole('navigation',{name:'Payment sections'}).getByRole('button',{name:'Reconciliation',exact:true}).waitFor();
      if(c.name==='Payments'&&g.selector==='.hub-tabs'&&caption==='Reconciliation')await page.locator('.hub-reconciliation').waitFor();
     }
     if(c.name==='Games'){
      await page.goto(BASE+c.path,{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'View game history',exact:true}).click();
      await page.getByTestId('games-history-workspace').waitFor();
      await nav.getByRole('button',{name:'History',exact:true}).waitFor({state:'visible'});
      assert.equal(await nav.getByRole('button',{name:'History',exact:true}).getAttribute('aria-current'),'page');
      await check();
     }
     if(g.back){await options.filter({hasText:g.back}).first().click();await page.locator('.pkr-gn-payment-filters').waitFor();}
    }
    assert.deepEqual(errors,[],'Client runtime errors');results.push({label,pass:true});console.log('PASS '+label);
   }catch(e){results.push({label,pass:false,error:e.message});console.log('FAIL '+label+' '+e.message.slice(0,700));}
   finally{await page.close()}
  }await context.close();
 }
}finally{await browser.close()}
const failed=results.filter(x=>!x.pass);require('node:fs').writeFileSync('/tmp/pkr-tab-contrast-report.json',JSON.stringify(results,null,2));console.log('SUMMARY '+results.length+' scenarios; '+failed.length+' failed');process.exitCode=failed.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1});
