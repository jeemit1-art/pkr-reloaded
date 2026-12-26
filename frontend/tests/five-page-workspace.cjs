'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const routes=[
 ['home','/dashboard?home=night','[data-testid="private-club-host-home"]','.pkr-no-host-hero','.pkr-app.pkr-dashboard','.pkr-app.pkr-dashboard>.pkr-content'],
 ['games','/events/'+room.id+'?tab=games','[data-testid="private-club-games"]','.pkr-ed-games>.pkr-ed-page-head','.pkr-app.pkr-event','.pkr-app.pkr-event>.pkr-content'],
 ['players','/events/'+room.id+'?tab=members','.pkr-no-members','.pkr-no-members','.pkr-app.pkr-event','.pkr-app.pkr-event>.pkr-content'],
 ['results','/results?room='+room.id,'[data-testid="private-club-results"]','.pkr-no-results','.pkr-results-page','.pkr-primary-page-inner'],
 ['payments','/payments?room='+room.id,'[data-testid="private-club-cashier"]','.pkr-no-payments-hero','.pkr-gn-payment-workspace','.pkr-gn-payments'],
 ['ledger','/payments?room='+room.id+'&paymentsView=ledger','.pkr-gn-payment-ledger .pkr-vnext-insights',null,'.pkr-gn-payment-workspace','.pkr-gn-payment-ledger']
];
const sizes=process.env.PKR_WIDTHS?process.env.PKR_WIDTHS.split(',').map(Number):[320,390,768,1440,2200];
const themes=process.env.PKR_THEMES?process.env.PKR_THEMES.split(','):['dark','light'];
const roles=process.env.PKR_ROLES?process.env.PKR_ROLES.split(','):['host','member'];
const only=process.env.PKR_ROUTE;
const out='/tmp/pkr-five-pages';fs.mkdirSync(out,{recursive:true});
const failures=[];const metrics=[];
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 for(const role of roles)for(const theme of themes)for(const width of sizes){
  const context=await browser.newContext({viewport:{width,height:width<500?873:1000},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce',locale:'en-AU',timezoneId:'Australia/Brisbane'});
  const fixture=createFixture();fixture.state.role=role;
  await context.addInitScript(({stored,theme})=>{
   Object.entries(stored).forEach(([k,v])=>localStorage.setItem(k,v));
   localStorage.setItem('pkr_personal_visual_style_v1','private-club');
   localStorage.setItem('pkr_personal_appearance_v1',theme);
  },{stored:initialStorage,theme});
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===BASE)return route.continue();
   if(url.origin!==API&&url.origin!=='http://localhost:8787')return route.abort();
   try{return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,POST,PUT,OPTIONS'},body:JSON.stringify(fixture.resolve(url,req.method(),req.postData()))})}
   catch(e){return route.fulfill({status:404,contentType:'application/json',body:'{"error":"Synthetic endpoint unavailable"}'})}
  });
  for(const [name,url,ready,hero,root,shell] of routes){
   if(only&&name!==only||role!=='host'&&name==='ledger')continue;
   const page=await context.newPage();page.setDefaultTimeout(14000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const label=role+' '+theme+' '+width+' '+name;
   try{
    await page.goto(BASE+url,{waitUntil:'domcontentloaded'});
    let marker=ready,heroSel=hero;
    if(name==='home'&&role!=='host'){marker='[data-testid="private-club-player-home"]';heroSel='.pkr-no-player-pass'}
    await page.locator(marker).first().waitFor({state:'visible'});await page.evaluate(()=>document.fonts.ready);
    await page.locator('img[src*="pkr-powerplay-"],img[src*="pkr-app-wordmark"]').evaluateAll(async images=>{await Promise.all(images.map(img=>img.decode().catch(()=>{})))});
    const m=await page.evaluate(({heroSel,root,shell})=>{
     const el=s=>document.querySelector(s),rect=e=>e?.getBoundingClientRect().toJSON(),style=e=>e&&getComputedStyle(e);
     const h=heroSel&&el(heroSel),heading=h&&h.querySelector('h1'),s=el(shell),r=el(root),side=el('.pkr-primary-sidebar:not(.pkr-clubhouse-top)'),top=el('.pkr-clubhouse-top');
     const sideRight=side&&style(side).display!=='none'?rect(side).right:0;
     const tabEls=[...document.querySelectorAll('.pkr-section-tabs>button,.pkr-members-shortcuts>button,.pkr-member-role-filters>button,.pkr-gn-payment-sections>button,.pkr-gn-payment-scope>button,.pkr-gn-payment-filters>button')].filter(e=>rect(e).width>0&&rect(e).height>0&&style(e).visibility!=='hidden');
     const brandImages=[...document.querySelectorAll('img[src*="/brand/pkr-"]')].filter(e=>rect(e).width>0&&rect(e).height>0&&style(e).visibility!=='hidden').map(e=>({src:e.getAttribute('src'),width:rect(e).width,height:rect(e).height,left:rect(e).left,right:rect(e).right,loaded:e.complete&&e.naturalWidth>0,ratio:e.naturalWidth/e.naturalHeight}));
     const brand=top&&top.querySelector('.pkr-ch-brand');
     const mark=brand&&brand.querySelector('.pkr-ch-brand-symbol');
     const navMarks=[...document.querySelectorAll('.pkr-clubhouse-top .pkr-ch-brand')].filter(e=>rect(e).width>0&&rect(e).height>0&&style(e).visibility!=='hidden');
     const retired=document.querySelectorAll('img[src*="pkr-night-mark.svg"]').length;
     const tabs=tabEls.map(e=>({label:e.textContent.trim().slice(0,35),editorial:!!e.closest('.pkr-ed-game-navigation'),selected:e.matches('.active,.is-active,[aria-current="page"],[aria-pressed="true"],[aria-selected="true"]'),font:parseFloat(style(e).fontSize),color:style(e).color,fill:style(e).webkitTextFillColor,height:rect(e).height,scroll:e.scrollWidth,w:e.clientWidth}));
     return {viewport:innerWidth,scroll:document.documentElement.scrollWidth,bodyScroll:document.body.scrollWidth,side:sideRight,header:rect(top),brand:rect(brand),mark:rect(mark),navMarks:navMarks.length,markPath:mark?.querySelector('path')?.getAttribute('d'),root:rect(r),shell:rect(s),hero:h?{width:rect(h).width,left:rect(h).left,right:rect(h).right,bg:style(h).backgroundColor,heading:style(heading)?.fontSize,font:style(heading)?.fontFamily,ink:style(heading)?.webkitTextFillColor,padding:style(h).paddingLeft}:null,tabs,brandImages,retired,theme:document.documentElement.getAttribute('data-pkr-personal-theme'),layer:style(document.documentElement).getPropertyValue('--pkr-ui-canvas').trim()};
    },{heroSel,root,shell});
    metrics.push({label,...m});
    const brightSurfaces=await page.evaluate(()=>[...document.querySelectorAll('main *, .pkr-content *, .pkr-gn-payment-workspace *')].filter(el=>{
     const c=getComputedStyle(el),r=el.getBoundingClientRect();
     return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none'&&!el.closest('.pkr-rank-chip,.pkr-avatar,.pkr-universal-avatar,.pkr-directory-avatar,.pkr-pc-results-face,[data-avatar]')&&c.backgroundColor==='rgb(16, 70, 248)';
    }).map(el=>String(el.className)));
    const issues=[];
    if(brightSurfaces.length)issues.push('Retired electric blue surface '+brightSurfaces.slice(0,5).join(', '));
    if(m.theme!==theme||!m.layer)issues.push('appearance/layer missing');
    if(m.scroll>width+4||m.bodyScroll>width+4)issues.push('document overflow '+m.scroll+'/'+m.bodyScroll);
    if(!m.root||!m.shell)issues.push('page shell missing');
    else{const workspace=m.root;if(workspace.left<m.side-3||workspace.right>width+3)issues.push('sidebar/viewport overlap');const target=Math.min(width,1420);if(workspace.width<target*.95)issues.push('workspace too narrow '+Math.round(workspace.width));if(m.shell.width<target*.85)issues.push('shell too narrow '+Math.round(m.shell.width)+'/'+target);}
    // The Players directory is intentionally a flush editorial heading, not
    // a feature masthead. Assert its actual approved surface and matching
    // text in both modes, with unchanged size and width requirements.
    if(m.hero){
     const expectedSurface='rgba(0, 0, 0, 0)';
     const expectedInk=theme==='dark'?'rgb(243, 244, 237)':'rgb(27, 42, 39)';
     if(m.hero.bg!==expectedSurface)issues.push('hero paint '+m.hero.bg+' expected '+expectedSurface);
     if(parseFloat(m.hero.heading)<32||parseFloat(m.hero.heading)>48.1)issues.push('page heading outside 32–48px hierarchy '+m.hero.heading);
     if(m.hero.ink!==expectedInk)issues.push('hero title ink '+m.hero.ink+' expected '+expectedInk);
     if(m.hero.right>width+2)issues.push('hero overflow');
     if(m.hero.width<m.shell.width*.84)issues.push('hero too narrow');
    }
    for(const tab of m.tabs){if(tab.font<12.9)issues.push('small tab '+tab.label+' '+tab.font);if(tab.height<44)issues.push('small touch target '+tab.label);if(tab.scroll>tab.w+5)issues.push('clipped tab '+tab.label);const expected=tab.selected?(theme==='dark'?'rgb(185, 235, 206)':'rgb(36, 95, 72)'):(theme==='dark'?'rgb(171, 183, 183)':'rgb(82, 100, 94)');if(tab.fill!==expected)issues.push('tab ink '+tab.label+' '+tab.fill+' expected '+expected);}
    if(m.retired)issues.push('Retired P emblem in DOM');
    const badge=m.brandImages.filter(x=>x.src.endsWith('pkr-powerplay-wordmark-badge.svg'));
    if(['home','games','players','results','payments'].includes(name)&&badge.length)issues.push('Decorative duplicate wordmark returned');
    for(const image of badge){
     if(!image.loaded||Math.abs(image.ratio-2.5)>.01)issues.push('Invalid wordmark badge asset '+image.src);
     if(Math.abs(image.width/image.height-2.5)>.08||image.width<80||image.height<32)issues.push('Distorted or undersized wordmark badge '+JSON.stringify(image));
     if(image.left< -2||image.right>width+2)issues.push('Wordmark badge overflow');
    }
    if(m.navMarks!==1)issues.push('Expected one visible Clubhouse navigation wordmark, got '+m.navMarks);
    if(!m.header||Math.abs(m.header.width-width)>3||m.header.left< -2)issues.push('Top header does not span viewport');
    if(!m.brand||m.brand.width<80||m.brand.height<30||m.brand.left< -2||m.brand.right>width+2)issues.push('Clubhouse wordmark clipped or undersized');
    if(!m.mark||m.mark.width<28||Math.abs(m.mark.width/m.mark.height-44/46)>.13||m.markPath!=='M22 1.5 42.5 23 22 44.5 1.5 23Z')issues.push('Clubhouse diamond geometry mismatch');
    if(errors.length)issues.push('page error '+errors.slice(0,1).join());
    if(issues.length){failures.push({label,issues});console.log('FAIL '+label+': '+issues.join('; '));}else console.log('PASS '+label+' root '+Math.round(m.root.width)+'px'+(m.hero?' hero '+m.hero.heading+' '+m.hero.bg:'')+' tabs '+m.tabs.length);
    if(role==='host'&&[390,1440].includes(width)&&name!=='ledger')await page.screenshot({path:out+'/'+label.replaceAll(' ','-')+'.png',animations:'disabled'}).catch(()=>{});
   }catch(e){failures.push({label,issues:[e.message.slice(0,280)]});console.log('FAIL '+label+' '+e.message.slice(0,250))}
   finally{await page.close()}
  }
  await context.close();
 }
 }finally{await browser.close()}
 fs.writeFileSync(out+'/metrics.json',JSON.stringify(metrics,null,2));fs.writeFileSync(out+'/failures.json',JSON.stringify(failures,null,2));
 console.log('SUMMARY '+metrics.length+' rendered; '+failures.length+' failed');process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e.message);process.exitCode=1});
