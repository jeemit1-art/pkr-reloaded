'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const {BASE,API,room,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const routes=[
 ['home','/dashboard?home=night','[data-testid="private-club-host-home"]','[data-workspace="host-home"] [data-pkr-workspace-heading]','.pkr-app.pkr-dashboard','.pkr-app.pkr-dashboard>.v5-owned-home-frame, .pkr-app.pkr-dashboard>.pkr-content'],
 ['games','/events/'+room.id+'?tab=games','[data-testid="private-club-games"]','[data-workspace="games"] [data-pkr-workspace-heading]','.pkr-app.pkr-event','.pkr-app.pkr-event>.v5-games-page-frame'],
 ['players','/events/'+room.id+'?tab=members','[data-testid="private-club-players"]','[data-testid="private-club-players"] [data-pkr-workspace-heading]','.pkr-app.pkr-event','.pkr-app.pkr-event>.pkr-content'],
 ['results','/results?room='+room.id,'[data-testid="private-club-results"]','[data-testid="private-club-results"] [data-pkr-workspace-heading]','.pkr-results-page','.pkr-primary-page-inner'],
 ['payments','/payments?room='+room.id,'[data-testid="private-club-cashier"]','.pkr-no-payments-hero','.pkr-gn-payment-workspace','.pkr-gn-payments'],
 ['ledger','/payments?room='+room.id+'&paymentsView=ledger','.hub-reconciliation','.hub-heading','.pkr-gn-payment-workspace','.pkr-payment-hub']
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
    if(name==='home'&&role!=='host'){marker='[data-testid="private-club-player-home"]';heroSel='[data-workspace="player-home"] [data-pkr-workspace-heading]'}
    await page.locator(marker).first().waitFor({state:'visible'});if(name==='payments'||name==='ledger')await page.locator('.hub-records').waitFor();await page.evaluate(()=>document.fonts.ready);
    await page.locator('img[src*="pkr-powerplay-"],img[src*="pkr-app-wordmark"]').evaluateAll(async images=>{await Promise.all(images.map(img=>img.decode().catch(()=>{})))});
    const m=await page.evaluate(({heroSel,root,shell})=>{
     const el=s=>document.querySelector(s),rect=e=>e?.getBoundingClientRect().toJSON(),style=e=>e&&getComputedStyle(e);
     const h=heroSel&&el(heroSel),heading=h&&h.querySelector('h1'),s=el(shell),r=el(root),side=el('.pkr-primary-sidebar'),top=[...document.querySelectorAll('.pkr-primary-mobile-utility,.pkr-primary-sidebar')].find(e=>rect(e).width>0&&style(e).display!=='none');
     const sideRight=side&&style(side).display!=='none'?rect(side).right:0;
     const tabEls=[...document.querySelectorAll('.pkr-section-tabs>button,[aria-label="Members quick actions"]>button,[aria-label="Filter members by role"]>button,.pkr-gn-payment-sections>button,.pkr-gn-payment-scope>button,.pkr-gn-payment-filters>button,.hub-tabs>button')].filter(e=>rect(e).width>0&&rect(e).height>0&&style(e).visibility!=='hidden');
     const brandImages=[...document.querySelectorAll('img[src*="/brand/pkr-"]')].filter(e=>rect(e).width>0&&rect(e).height>0&&style(e).visibility!=='hidden').map(e=>({src:e.getAttribute('src'),width:rect(e).width,height:rect(e).height,left:rect(e).left,right:rect(e).right,loaded:e.complete&&e.naturalWidth>0,ratio:e.naturalWidth/e.naturalHeight}));
     const navMarks=[...document.querySelectorAll('img.pkr-powerplay-lockup')].filter(e=>rect(e).width>0&&rect(e).height>0&&style(e).visibility!=='hidden');
     const brand=navMarks[0];
     const retired=document.querySelectorAll('img[src*="pkr-night-mark.svg"]').length;
     const tabs=tabEls.map(e=>({label:e.textContent.trim().slice(0,35),owned:!!e.closest('.v5-owned-tabs,.v5-owned-directory-tools'),segment:!!e.closest('.pkr-gn-payment-scope'),paymentTab:!!e.closest('.hub-tabs'),background:style(e).backgroundColor,editorial:!!e.closest('.pkr-ed-game-navigation'),directoryFilter:!!e.closest('.v5-owned-directory-tools'),roleFilter:!!e.closest('[aria-label="Filter members by role"]')&&!e.closest('.v5-owned-directory-tools'),referenceMemberTab:!!e.closest('.v5-players [aria-label="Members quick actions"]'),selected:e.matches('.active,.is-active,[aria-current="page"],[aria-pressed="true"],[aria-selected="true"]'),font:parseFloat(style(e).fontSize),color:style(e).color,fill:style(e).webkitTextFillColor,height:rect(e).height,scroll:e.scrollWidth,w:e.clientWidth}));
     return {viewport:innerWidth,scroll:document.documentElement.scrollWidth,bodyScroll:document.body.scrollWidth,side:sideRight,header:rect(top),brand:rect(brand),navMarks:navMarks.length,brandLoaded:!!brand&&brand.complete&&brand.naturalWidth>0,brandRatio:brand?brand.naturalWidth/brand.naturalHeight:0,root:rect(r),shell:rect(s),hero:h?{width:rect(h).width,left:rect(h).left,right:rect(h).right,bg:style(h).backgroundColor,heading:style(heading)?.fontSize,font:style(heading)?.fontFamily,ink:style(heading)?.webkitTextFillColor,padding:style(h).paddingLeft}:null,tabs,brandImages,retired,theme:document.documentElement.getAttribute('data-pkr-personal-theme'),layer:style(document.documentElement).getPropertyValue('--pkr-personal-canvas').trim()};
    },{heroSel,root,shell});
    metrics.push({label,...m});
    const brightSurfaces=await page.evaluate(()=>[...document.querySelectorAll('main *, .pkr-content *, .pkr-gn-payment-workspace *')].filter(el=>{
     const c=getComputedStyle(el),r=el.getBoundingClientRect();
     return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none'&&!el.closest('.pkr-rank-chip,.pkr-avatar,.pkr-universal-avatar,.pkr-directory-avatar,.pkr-pc-results-face,[data-avatar]')&&c.backgroundColor==='rgb(16, 70, 248)';
    }).map(el=>String(el.className)));
    const issues=[];
    if(brightSurfaces.length)issues.push('Retired electric blue surface '+brightSurfaces.slice(0,5).join(', '));
    if(m.theme!==theme||!m.layer)issues.push('appearance/layer missing');
    if(m.scroll>width+4||m.bodyScroll>width+4){
     const overflow=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>{
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&(r.right>innerWidth+4||r.left< -4||el.scrollWidth>el.clientWidth+4)&&!el.closest('svg,[aria-hidden="true"]');
     }).slice(0,20).map(el=>({element:el.tagName,cls:typeof el.className==='string'?el.className.slice(0,90):'',right:Math.round(el.getBoundingClientRect().right),width:el.clientWidth,scroll:el.scrollWidth})));
     issues.push('document overflow '+m.scroll+'/'+m.bodyScroll+' '+JSON.stringify(overflow));
    }
    if((name==='home'||name==='games')&&role==='host'&&width<=800){
     const headingAction=await page.locator(marker).locator('[data-pkr-workspace-heading]').first().evaluate(el=>{
      const a=el.querySelector('.head-actions [data-pkr-workspace-action="primary"]');
      if(!a)return null;
      const r=a.getBoundingClientRect(),h=el.getBoundingClientRect(),copy=el.firstElementChild.getBoundingClientRect();
      return {width:r.width,height:r.height,inside:r.left>=h.left-1&&r.right<=h.right+1&&r.top>=h.top-1&&r.bottom<=h.bottom+1,
       separate:r.left>=copy.right-1,contentFits:a.scrollWidth<=a.clientWidth+2};
     });
     if(!headingAction||headingAction.width<115.5||headingAction.height<44||headingAction.height>60||!headingAction.inside||!headingAction.separate||!headingAction.contentFits)
      issues.push('Host heading action must fit its own touchable 116px slot '+JSON.stringify(headingAction));
    }
    if(name==='home'&&width<=800){
     const queue=await page.locator(marker).locator('.queue').evaluate(el=>{
      const q=el.getBoundingClientRect();
      return {width:q.width,rows:[...el.querySelectorAll('.queue-row')].map(row=>{
       const r=row.getBoundingClientRect(),copy=row.children[1],c=copy.getBoundingClientRect(),arrow=row.lastElementChild.getBoundingClientRect();
       return {top:r.top,bottom:r.bottom,width:r.width,height:r.height,inside:r.left>=q.left-1&&r.right<=q.right+1,
        copyFits:copy.scrollWidth<=copy.clientWidth+2&&c.left>=r.left&&c.right<=arrow.left+1&&c.bottom<=r.bottom+1};
      })};
     });
     if(queue.rows.some((r,i)=>!r.inside||!r.copyFits||r.height<44||Math.abs(r.width-queue.width)>3||(i>0&&r.top<queue.rows[i-1].bottom+3)))
      issues.push('Mobile attention cards must be full width, stacked, readable and non-overlapping '+JSON.stringify(queue));
    }
    if(!m.root||!m.shell)issues.push('page shell missing');
    else{const workspace=m.root;const inset=name==='home'?m.shell:workspace;if(inset.left<m.side-3||inset.right>width+3)issues.push('sidebar/viewport overlap '+JSON.stringify({inset,sidebar:m.side}));const target=Math.min(width-m.side,1420);if(workspace.width<target*.95)issues.push('workspace too narrow '+Math.round(workspace.width));if(m.shell.width<target*.85)issues.push('shell too narrow '+Math.round(m.shell.width)+'/'+target);}
    // The Players directory is intentionally a flush editorial heading, not
    // a feature masthead. Assert its actual approved surface and matching
    // text in both modes, with unchanged size and width requirements.
    if(m.hero){
     const expectedSurface='rgba(0, 0, 0, 0)';
     const expectedInk=theme==='dark'?'rgb(245, 245, 239)':'rgb(18, 32, 57)';
     if(m.hero.bg!==expectedSurface)issues.push('hero paint '+m.hero.bg+' expected '+expectedSurface);
     if(parseFloat(m.hero.heading)<(width<=360?28:29)||parseFloat(m.hero.heading)>48.1)issues.push('page heading outside 29–48px hierarchy '+m.hero.heading);
     if(m.hero.ink!==expectedInk)issues.push('hero title ink '+m.hero.ink+' expected '+expectedInk);
     if(m.hero.left<m.side-3||m.hero.right>width+2)issues.push('hero overlaps navigation or viewport '+JSON.stringify(m.hero));
     if(m.hero.width<Math.min(m.shell.width,1440)*.84)issues.push('hero too narrow '+JSON.stringify({heading:m.hero.width,shell:m.shell.width}));
    }
    for(const tab of m.tabs){if(tab.paymentTab){if(tab.height<44||tab.scroll>tab.w+5||tab.font<12.9)issues.push('Payments tab geometry '+tab.label);const ink=tab.selected?(theme==='dark'?'rgb(199, 255, 58)':'rgb(51, 65, 85)'):(theme==='dark'?'rgb(165, 178, 199)':'rgb(70, 91, 119)');if(tab.fill!==ink)issues.push('Payments tab ink '+tab.label+' '+tab.fill+' expected '+ink);continue;}if(tab.segment){if(Math.abs(tab.font-11)>.2||tab.height<34||tab.scroll>tab.w+5)issues.push('Reference payment segment geometry '+tab.label);const segmentInk=tab.selected?(theme==='dark'?'rgb(245, 245, 239)':'rgb(18, 32, 57)'):(theme==='dark'?'rgb(165, 178, 199)':'rgb(70, 91, 119)');if(tab.fill!==segmentInk)issues.push('Reference payment segment ink '+tab.label);if(tab.selected&&tab.background!==(theme==='dark'?'rgb(24, 36, 58)':'rgb(233, 237, 244)'))issues.push('Reference selected payment segment fill '+tab.label);continue;}if(tab.directoryFilter?Math.abs(tab.font-11)>.2:tab.owned?Math.abs(tab.font-12)>.2:tab.font<12.9)issues.push('incorrect tab font '+tab.label+' '+tab.font);if(tab.height<(tab.owned&&width>800?43:44))issues.push('small touch target '+tab.label);if(tab.scroll>tab.w+5)issues.push('clipped tab '+tab.label);const expected=tab.selected?(theme==='dark'?'rgb(199, 255, 58)':'rgb(51, 65, 85)'):tab.roleFilter?(theme==='dark'?'rgb(245, 245, 239)':'rgb(18, 32, 57)'):(theme==='dark'?(tab.owned||tab.referenceMemberTab?'rgb(165, 178, 199)':'rgb(198, 211, 231)'):'rgb(70, 91, 119)');if(tab.fill!==expected&&!(tab.selected&&tab.fill===(theme==='dark'?'rgb(245, 245, 239)':'rgb(18, 32, 57)')))issues.push('tab ink '+tab.label+' '+tab.fill+' expected '+expected);}
    if(m.retired)issues.push('Retired P emblem in DOM');
    const badge=m.brandImages.filter(x=>x.src.endsWith('pkr-powerplay-wordmark-badge.svg'));
    if(['home','games','players','results','payments'].includes(name)&&badge.length)issues.push('Decorative duplicate wordmark returned');
    for(const image of badge){
     if(!image.loaded||Math.abs(image.ratio-2.5)>.01)issues.push('Invalid wordmark badge asset '+image.src);
     if(Math.abs(image.width/image.height-2.5)>.08||image.width<80||image.height<32)issues.push('Distorted or undersized wordmark badge '+JSON.stringify(image));
     if(image.left< -2||image.right>width+2)issues.push('Wordmark badge overflow');
    }
    if(m.navMarks!==1)issues.push('Expected one visible Clubhouse navigation wordmark, got '+m.navMarks);
    if(!m.header||m.header.left< -2||(width<=800?Math.abs(m.header.width-width)>3:m.header.width<160||m.header.width>320))issues.push('Responsive navigation width mismatch');
    if(!m.brand||Math.abs(m.brand.width-(width<=800?78:105))>2||Math.abs(m.brand.height-(width<=800?27:36))>2||m.brand.left< -2||m.brand.right>width+2)issues.push('Clubhouse wordmark clipped or undersized');
    if(!m.brandLoaded||!m.brandRatio||Math.abs(m.brand.width/m.brand.height-m.brandRatio)>.16)issues.push('Original wordmark missing or distorted '+JSON.stringify({box:m.brand,intrinsicRatio:m.brandRatio,loaded:m.brandLoaded}));
    if(errors.length)issues.push('page error '+errors.slice(0,1).join());
    if(issues.length){failures.push({label,issues});console.log('FAIL '+label+': '+issues.join('; '));}else console.log('PASS '+label+' root '+Math.round(m.root.width)+'px'+(m.hero?' hero '+m.hero.heading+' '+m.hero.bg:'')+' tabs '+m.tabs.length);
    if((role==='host'&&[320,390,1440].includes(width)&&name!=='ledger')||issues.length)await page.screenshot({path:out+'/'+label.replaceAll(' ','-')+'.png',animations:'disabled'}).catch(()=>{});
   }catch(e){failures.push({label,issues:[e.message.slice(0,280)]});console.log('FAIL '+label+' '+e.message.slice(0,250))}
   finally{await page.close()}
  }
  await context.close();
 }
 }finally{await browser.close()}
 fs.writeFileSync(out+'/metrics.json',JSON.stringify(metrics,null,2));fs.writeFileSync(out+'/failures.json',JSON.stringify(failures,null,2));
 console.log('SUMMARY '+metrics.length+' rendered; '+failures.length+' failed');process.exitCode=failures.length?1:0;
})().catch(e=>{console.error(e.message);process.exitCode=1});
