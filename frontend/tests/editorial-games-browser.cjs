'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {BASE,API,FIXED_TIME,room,upcoming,liveGame,settled,initialStorage,createFixture}=require('../scripts/launch-fixture.cjs');
const output='artifacts/clubhouse-games';fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const role of ['host','member'])for(const theme of ['dark','light'])for(const width of [390,768,1440]){
   const fixture=createFixture();fixture.state.role=role;
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',timezoneId:'Australia/Brisbane'});
   try{
    await context.addInitScript(({storage,theme})=>{
     for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v);
     localStorage.setItem('pkr_personal_visual_style_v1','private-club');
     localStorage.setItem('pkr_personal_appearance_v1',theme);
    },{storage:initialStorage,theme});
    const page=await context.newPage();await page.clock.setFixedTime(new Date(FIXED_TIME));page.setDefaultTimeout(18000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const gameRows=[liveGame,upcoming,...settled];
    await context.route('**/*',async route=>{
     const req=route.request(),url=new URL(req.url());
     if(url.origin===BASE)return route.continue();
     if(url.origin!==API)return route.abort();
     let code=200,data;
     try{if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization','access-control-allow-methods':'GET,OPTIONS'}});
      if(req.method()!=='GET')throw Error('Unexpected write');
      data=url.pathname==='/events/'+room.id+'/games'?gameRows:fixture.resolve(url,req.method(),req.postData());
     }catch(e){code=404;data={error:String(e)};}
     await route.fulfill({status:code,contentType:'application/json',headers:{'access-control-allow-origin':BASE,'access-control-allow-credentials':'true','access-control-allow-headers':'Content-Type,Authorization'},body:JSON.stringify(data)});
    });
    await page.goto(BASE+'/events/'+room.id+'?tab=games',{waitUntil:'domcontentloaded'});
    const root=page.getByTestId('private-club-games');await root.waitFor();
    const live=root.getByRole('region',{name:'Live games',exact:true});
    const next=root.getByRole('region',{name:'Upcoming games',exact:true});
    await live.waitFor();await next.waitFor();
    assert(await live.getByRole('button',{name:role==='host'?'Open live table':liveGame.live_token?'Watch live':'View live game',exact:true}).isVisible());
    assert.equal(await root.getByRole('heading',{name:'Games',exact:true}).count(),1);
    assert.equal(await root.getByRole('navigation',{name:'Games sections'}).getByRole('button').count(),4);
    assert.equal(await root.locator('.pkr-ed-view').count(),0,'No second navigation row');
    assert.equal(await page.locator('html').getAttribute('data-pkr-personal-theme'),theme);
    assert.equal(await root.getByRole('button',{name:'Schedule game',exact:true}).count(),role==='host'?1:0);
    assert.equal(await root.locator('.pkr-no-games-hero,.pkr-cf-game-ticket,.pkr-cf-hero-metrics').count(),0);
    assert.equal(await root.getByTestId('games-history-workspace').count(),0,'No archive or statistics in Current view');
    const start=root.getByTestId('start-game-'+upcoming.id);
    assert.equal(await start.count(),role==='host'?1:0);
    if(role==='host'){
     assert(await start.isVisible());
     const manage=next.locator('.pkr-ed-manage');assert.equal(await manage.evaluate(e=>e.open),false);
     await manage.locator('summary').click();
     for(const label of ['RSVP settings','Quick seat','Cancel game','Delete'])assert(await manage.getByRole('button',{name:label,exact:true}).isVisible());
     await manage.locator('summary').click();
    }
    await page.locator('.pkr-clubhouse-top').waitFor({state:'visible'});
    await root.locator('.pkr-ch-feature-figure').evaluate(img=>img.decode());
    await page.evaluate(()=>document.fonts.ready);
    const geometry=await root.evaluate(el=>{
     const s=e=>getComputedStyle(e),box=e=>e.getBoundingClientRect(),header=el.querySelector('.pkr-ed-page-head');
     const title=header.querySelector('h1'),nav=el.querySelector('.pkr-ed-game-navigation'),action=header.querySelector('.pkr-ed-header-actions>.pkr-ed-primary');
     const feature=el.querySelector('.pkr-ch-feature'),art=feature.querySelector('img'),top=document.querySelector('.pkr-clubhouse-top'),global=document.querySelector('.pkr-ch-global-nav'),mobile=document.querySelector('.pkr-ch-mobile-nav');
     return {feature:s(feature).backgroundImage,featureRadius:s(feature).borderRadius,art:art.complete&&art.naturalWidth>0,featureHeight:box(feature).height,brand:!!top.querySelector('.pkr-ch-brand-symbol'),headerWidth:box(top).width,headerPosition:s(top).position,headerTop:box(top).top,globalNav:s(global).display,mobileNav:s(mobile).display,liveLeft:box(el.querySelector('[aria-label="Live games"]')).left,nextLeft:box(el.querySelector('[aria-label="Upcoming games"]')).left,canvas:s(el.closest('.pkr-ed-event')).backgroundColor,titleInk:s(title).webkitTextFillColor,
      tab:s(nav.querySelector('[aria-current="page"]')).webkitTextFillColor,primary:action?{bg:s(action).backgroundColor,ink:s(action).webkitTextFillColor}:null,
      page:document.documentElement.scrollWidth-innerWidth,root:el.scrollWidth-el.clientWidth,headerBg:s(header).backgroundColor,
      headerShadow:s(header).boxShadow,headerBorder:s(header).borderTopWidth,
      live:box(el.querySelector('[aria-label="Live games"]')).top,upcoming:box(el.querySelector('[aria-label="Upcoming games"]')).top,
      tapTargets:[...el.querySelectorAll('.pkr-ed-rsvp button')].map(e=>({width:box(e).width,height:box(e).height})),
      rows:[...el.querySelectorAll('.pkr-ed-session')].map(e=>({background:s(e).backgroundColor,radius:s(e).borderRadius,shadow:s(e).boxShadow,overflow:e.scrollWidth-e.clientWidth}))};
    });
    assert.equal(geometry.canvas,theme==='dark'?'rgb(16, 20, 22)':'rgb(245, 245, 239)','Actual approved Clubhouse canvas');
    assert.equal(geometry.titleInk,theme==='dark'?'rgb(243, 244, 237)':'rgb(27, 42, 39)','Actual compiled page heading');
    assert.equal(geometry.tab,theme==='dark'?'rgb(185, 235, 206)':'rgb(36, 95, 72)','Actual compiled selected tab');
    if(role==='host')assert.deepEqual(geometry.primary,theme==='dark'?{bg:'rgb(185, 235, 206)',ink:'rgb(20, 44, 35)'}:{bg:'rgb(36, 95, 72)',ink:'rgb(255, 255, 255)'});
    for(const tap of geometry.tapTargets)assert(tap.width>=44&&tap.height>=44,'RSVP controls must have 44px tap targets');
    assert(geometry.feature.includes('rgb(20, 56, 47)')&&geometry.feature.includes('rgb(28, 73, 64)'),'Approved emerald live feature');assert(geometry.art&&geometry.brand,'Exact approved vector assets must render');assert(geometry.featureHeight>=280,'Live feature must remain prominent');assert(Math.abs(geometry.headerWidth-width)<=3,'Header spans viewport');assert.equal(geometry.headerPosition,'fixed','Shared header stays fixed during real interactions');assert(geometry.headerTop>=-1&&geometry.headerTop<=2);assert(width>640?geometry.globalNav!=='none'&&geometry.mobileNav==='none':geometry.globalNav==='none'&&geometry.mobileNav!=='none','Correct responsive navigation');assert(width>1000?geometry.liveLeft<geometry.nextLeft:geometry.live<=geometry.upcoming,'Live sessions have visual precedence');
    assert(geometry.page<=3&&geometry.root<=3,'Horizontal overflow '+JSON.stringify(geometry));
    assert.equal(geometry.headerBg,'rgba(0, 0, 0, 0)');assert.equal(geometry.headerBorder,'0px');assert.equal(geometry.headerShadow,'none');
    for(const row of geometry.rows){assert.equal(row.background,'rgba(0, 0, 0, 0)');assert.equal(row.radius,'0px');assert.equal(row.shadow,'none');assert(row.overflow<=3);}
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))});
    await page.screenshot({path:output+'/'+role+'-'+theme+'-'+width+'.png',fullPage:true,animations:'disabled'});
    await root.getByRole('navigation',{name:'Games sections'}).getByRole('button',{name:'History',exact:true}).click();
    const history=root.getByTestId('games-history-workspace');await history.waitFor();
    assert.equal(await history.getByRole('region',{name:'Club activity'}).count(),0);
    await history.getByRole('button',{name:'Show attendance insights'}).click();
    assert(await history.getByRole('region',{name:'Club activity'}).isVisible());
    await history.getByRole('button',{name:'Hide attendance insights'}).click();
    assert.equal(await history.getByRole('region',{name:'Club activity'}).count(),0);
    assert.deepEqual(errors,[]);assert.equal(fixture.state.writes.length,0);
    console.log('PASS approved Clubhouse Games',role,theme,width,JSON.stringify(geometry));
   }finally{await context.close();}
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
